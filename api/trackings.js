import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const supabaseAdmin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

// 1. CORS ALLOWLIST (Added 5173 for Vite)
const ALLOWED_ORIGINS = ['http://localhost:3000', 'http://localhost:5173', 'https://tags-agency.store'];

// 2. ZOD SCHEMAS
const seriesSchema = z.record(
  z.string(), 
  z.object({
    all: z.array(z.string()),
    used: z.record(z.string(), z.boolean()),
    history: z.array(z.string())
  })
);

const postSchema = z.object({
  series: seriesSchema,
  activeSeries: z.string().optional()
});

const deleteSchema = z.object({
  tracking_number: z.string().min(5)
});

export default async function handler(req, res) {
  // CORS Setup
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
      const { data, error } = await supabaseUser
        .from('trackings')
        .select('*')
        .eq('user_email', userEmail)
        .range(0, 49999);
      if (error) throw error;

      const series = {};
      data.forEach(row => {
        if (!series[row.series]) series[row.series] = { all: [], used: {}, history: [], currentBatch: [] };
        if (row.status === 'history') {
          series[row.series].history.push(row.tracking_number);
        } else {
          series[row.series].all.push(row.tracking_number);
          if (row.status === 'used') {
            series[row.series].used[row.tracking_number] = true;
            series[row.series].history.push(row.tracking_number);
          }
        }
      });

      return res.status(200).json({ series, activeSeries: Object.keys(series)[0] || '' });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  if (req.method === 'POST') {
    const parsed = postSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid payload', details: parsed.error.issues });
    }

    const { series } = parsed.data;
    try {
      const rowsToUpsert = [];
      
      for (const [seriesName, data] of Object.entries(series)) {
        (data.all || []).forEach(trk => {
          rowsToUpsert.push({
            user_email: userEmail,
            series: seriesName,
            tracking_number: trk,
            status: data.used?.[trk] ? 'used' : 'available'
          });
        });

        (data.history || []).forEach(trk => {
          if (!(data.all || []).includes(trk)) {
            rowsToUpsert.push({
              user_email: userEmail,
              series: seriesName,
              tracking_number: trk,
              status: 'history'
            });
          }
        });
      }

      if (rowsToUpsert.length > 0) {
        const chunkSize = 2000;
        for (let i = 0; i < rowsToUpsert.length; i += chunkSize) {
          const chunk = rowsToUpsert.slice(i, i + chunkSize);
          const { error: insError } = await supabaseUser
            .from('trackings')
            .upsert(chunk, { onConflict: 'user_email, tracking_number' });
          if (insError) throw insError;
        }
      }

      return res.status(200).json({ success: true });
    } catch (error) {
      console.error("Trackings Save Error:", error);
      return res.status(500).json({ error: error.message });
    }
  }

  if (req.method === 'DELETE') {
    const parsed = deleteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid payload', details: parsed.error.issues });
    }

    const { tracking_number } = parsed.data;

    try {
      const { error } = await supabaseUser
        .from('trackings')
        .delete()
        .eq('user_email', userEmail)
        .eq('tracking_number', tracking_number);
      
      if (error) throw error;
      return res.status(200).json({ success: true });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
}