import { put, list, del } from '@vercel/blob';
import jwt from 'jsonwebtoken';

function verifyToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.split(' ')[1];
  
  let JWT_SECRET = 'fallback_secret_for_local';
  if (process.env.AUTH_CONFIG) {
    try { JWT_SECRET = JSON.parse(process.env.AUTH_CONFIG).secret || JWT_SECRET; } catch (e) {}
  }
  try { return jwt.verify(token, JWT_SECRET); } catch (err) { return null; }
}

const getUsersFile = async () => {
  const { blobs } = await list({ prefix: 'users/' });
  if (blobs.length === 0) return [];
  const res = await fetch(blobs[0].url);
  return await res.json();
};

const saveUsersFile = async (users) => {
  await put('users/accounts.json', JSON.stringify(users), {
    access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json'
  });
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const user = verifyToken(req);
  if (!user || user.role !== 'admin') return res.status(403).json({ error: 'Forbidden: Admin access required' });

  try {
    if (req.method === 'GET') {
      const users = await getUsersFile();
      // Remove passwords before sending
      const safeUsers = users.map(u => ({ username: u.username, role: u.role }));
      return res.status(200).json(safeUsers);
    }

    if (req.method === 'POST') {
      const { username, password, role } = req.body;
      if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
      
      let users = await getUsersFile();
      if (users.find(u => u.username === username)) {
        return res.status(400).json({ error: 'User already exists' });
      }
      
      users.push({ username, password, role: role || 'user' });
      await saveUsersFile(users);
      return res.status(200).json({ success: true });
    }

    if (req.method === 'DELETE') {
      const { username } = req.query;
      if (!username) return res.status(400).json({ error: 'Missing username' });
      
      let users = await getUsersFile();
      users = users.filter(u => u.username !== username);
      await saveUsersFile(users);
      return res.status(200).json({ success: true });
    }
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}