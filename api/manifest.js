export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { rows } = req.body;

    // Send to the new Python endpoint
    const pythonResponse = await fetch('http://localhost:5001/api/generate-pack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows })
    });

    if (!pythonResponse.ok) {
      throw new Error("Python Pack generation failed");
    }

    const pdfArrayBuffer = await pythonResponse.arrayBuffer();
    const pdfBuffer = Buffer.from(pdfArrayBuffer);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="Batch_Pack.pdf"');
    return res.status(200).send(pdfBuffer);

  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: error.message });
  }
}