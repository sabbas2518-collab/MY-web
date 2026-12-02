import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const supabaseAdmin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const ALLOWED_ORIGINS = ['http://localhost:3000', 'http://localhost:5173', 'https://your-domain.vercel.app'];

const templateSchema = z.object({
  name: z.string().min(1).max(100),
  fields: z.any(),
  pages: z.array(z.any()),
  pdfBlob: z.string().min(10),
  category: z.string().optional() // SAFE: Optional so older versions don't crash
});

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token provided' });

  const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !user) return res.status(401).json({ error: 'Unauthorized' });

  const supabaseUser = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } }
  });

  const userEmail = user.email;

  if (req.method === 'GET') {
    try {
      const { data, error } = await supabaseUser.from('templates').select('*').eq('user_email', userEmail);
      if (error) throw error;
      return res.status(200).json(data);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  if (req.method === 'POST') {
    const parsed = templateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid template payload', details: parsed.error.issues });
    }

    const template = parsed.data;
    try {
      const { error } = await supabaseUser.from('templates').upsert({
        user_email: userEmail,
        name: template.name,
        fields: template.fields,
        pages: template.pages,
        pdf_blob: template.pdfBlob,
        category: template.category || 'Uncategorized', // SAFE: Fallback
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_email, name' });
      
      if (error) throw error;
      return res.status(200).json({ success: true });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  if (req.method === 'DELETE') {
    const { name } = req.query;
    if (!name) return res.status(400).json({ error: 'Template name required' });

    try {
      const { error } = await supabaseUser.from('templates').delete().eq('user_email', userEmail).eq('name', name);
      if (error) throw error;
      return res.status(200).json({ success: true });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
}