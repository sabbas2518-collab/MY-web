import jwt from 'jsonwebtoken';
import { list } from '@vercel/blob';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { username, password } = req.body;
  
  let JWT_SECRET = 'fallback_secret_for_local';
  let accounts = [];
  
  if (process.env.AUTH_CONFIG) {
    try {
      const config = JSON.parse(process.env.AUTH_CONFIG);
      JWT_SECRET = config.secret || JWT_SECRET;
      accounts = config.accounts || [];
    } catch (e) {}
  }

  // 1. Check ENV variables first (Master Admin)
  let account = accounts.find(a => a.user === username && a.pass === password);
  let role = account?.isTest ? 'test' : 'admin';

  // 2. Check dynamic users file
  if (!account) {
    try {
      const { blobs } = await list({ prefix: 'users/' });
      if (blobs.length > 0) {
        const response = await fetch(blobs[0].url);
        const users = await response.json();
        const found = users.find(u => u.username === username && u.password === password);
        if (found) {
          account = found;
          role = found.role;
        }
      }
    } catch (e) { console.error('Failed to check dynamic users', e); }
  }

  if (account) {
    const token = jwt.sign(
      { user: username, role: role, isTest: role === 'test' }, 
      JWT_SECRET, 
      { expiresIn: '24h' }
    );
    return res.status(200).json({ token, role, user: username, isTest: role === 'test' });
  }

  return res.status(401).json({ error: 'Invalid username or password' });
}