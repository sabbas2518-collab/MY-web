import bwipjs from 'bwip-js';
import { z } from 'zod';

const ALLOWED_ORIGINS = ['http://localhost:3000', 'http://localhost:5173', 'https://tags-agency.store'];

const barcodeSchema = z.object({
  items: z.array(z.object({
    text: z.string(),
    zip: z.string(),
    type: z.enum(['barcode', 'qr', 'pdf417'])
  })).min(1).max(50)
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

  const parsed = barcodeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid barcode payload', details: parsed.error.issues });
  }

  try {
    const { items } = parsed.data;

    const results = await Promise.all(items.map(async (item) => {
      const tracking = item.text || '123456';
      const zip = item.zip || '00000';
      
      let bcid = 'code128';
      let text = tracking;
      let options = {};

      if (item.type === 'qr') {
        bcid = 'datamatrix'; 
        text = `420${zip}${tracking}`;
        options = { bcid, text, scale: 4, padding: 0, backgroundcolor: 'FFFFFF' };
      } else if (item.type === 'pdf417') {
        bcid = 'pdf417';
        text = tracking;
        options = { bcid, text, scale: 3, eclevel: 5, includetext: false, paddingwidth: 0, paddingheight: 0, backgroundcolor: 'FFFFFF' };
      } else {
        text = `420${zip}${tracking}`;
        options = { bcid, text, scale: 5, height: 20, includetext: false, paddingwidth: 0, paddingheight: 0, backgroundcolor: 'FFFFFF' };
      }

      try {
        const png = await bwipjs.toBuffer(options);
        return `data:image/png;base64,${png.toString('base64')}`;
      } catch (err) {
        return null; 
      }
    }));

    return res.status(200).json({ success: true, images: results });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}