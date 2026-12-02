import zipcodes from 'zipcodes';
import { z } from 'zod';

const ALLOWED_ORIGINS = ['http://localhost:3000', 'http://localhost:5173', 'https://tags-agency.store'];

const zoneSchema = z.object({
  fromZip: z.string().regex(/^\d{5}$/),
  toZip: z.string().regex(/^\d{5}$/)
});

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const parsed = zoneSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid 5-digit ZIPs required' });
  }

  const { fromZip, toZip } = parsed.data;

  try {
    const originLoc = zipcodes.lookup(fromZip);
    const destLoc = zipcodes.lookup(toZip);

    if (!originLoc || !destLoc) {
      return res.status(200).json({ zone: 'N/A' });
    }

    if (['AK','HI','PR'].includes(originLoc.state) || ['AK','HI','PR'].includes(destLoc.state)) {
      return res.status(200).json({ zone: '9' });
    }

    const R = 3958.8;
    const dLat = (destLoc.latitude - originLoc.latitude) * Math.PI / 180;
    const dLon = (destLoc.longitude - originLoc.longitude) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(originLoc.latitude * Math.PI / 180) * Math.cos(destLoc.latitude * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    const dist = R * c;

    let zone = 8;
    if (dist <= 50) zone = 1;
    else if (dist <= 150) zone = 2;
    else if (dist <= 300) zone = 3;
    else if (dist <= 600) zone = 4;
    else if (dist <= 1000) zone = 5;
    else if (dist <= 1400) zone = 6;
    else if (dist <= 1800) zone = 7;
    
    return res.status(200).json({ zone: zone.toString() });

  } catch (error) {
    return res.status(500).json({ error: 'Internal server error calculating zone' });
  }
}