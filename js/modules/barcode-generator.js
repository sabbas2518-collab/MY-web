const GS = '\x1d';

export function buildBarcodePayload(tracking, toPostcode) { return `420${String(toPostcode || '').trim()}${String(tracking || '').trim()}`; }
export function buildQRPayload(tracking, toPostcode) { return `${GS}420${String(toPostcode || '').trim()}${GS}${String(tracking || '').trim()}`; }
export function buildPDF417Payload(tracking, routing = '') { const trk = String(tracking || '').trim(); const rt = String(routing || '').trim(); return `v063S${GS} < ${rt ? trk + ' ' + rt : trk}>${GS}`; }

export function buildPDF417TrackingPayload(tracking) {
  return String(tracking || '').trim();
}

export function generatePDF417TrackingDataURL(tracking) {
  const payload = buildPDF417TrackingPayload(tracking);
  return new Promise((resolve, reject) => {
    if (typeof bwipjs === 'undefined') return reject(new Error('bwip-js not loaded'));
    if (!payload) return reject(new Error('Empty tracking value'));
    try {
      const canvas = document.createElement('canvas');
      bwipjs.toCanvas(canvas, {
        bcid: 'pdf417',
        text: payload,
        scale: 3,
        eclevel: 5,
        includetext: false,
        paddingwidth: 0,
        paddingheight: 0,
        backgroundcolor: 'FFFFFF',
        // NOTE: no fixed columns/rows — see "why" below
      });
      resolve(canvas.toDataURL('image/png'));
    } catch (err) { reject(err); }
  });
}
export function generateBarcodeDataURL(tracking, toPostcode) {
  const payload = buildBarcodePayload(tracking, toPostcode);
  return new Promise((resolve, reject) => {
    if (typeof bwipjs === 'undefined') return reject(new Error('bwip-js not loaded'));
    try {
      const canvas = document.createElement('canvas');
      bwipjs.toCanvas(canvas, { bcid: 'code128', text: payload, scale: 5, height: 20, includetext: false, paddingwidth: 0, paddingheight: 0, backgroundcolor: 'FFFFFF' });
      resolve(canvas.toDataURL('image/png'));
    } catch (err) { reject(err); }
  });
}

export function generateQRDataURL(tracking, toPostcode) {
  const payload = buildQRPayload(tracking, toPostcode);
  return new Promise((resolve, reject) => {
    if (typeof bwipjs === 'undefined') return reject(new Error('bwip-js not loaded'));
    try {
      const canvas = document.createElement('canvas');
      bwipjs.toCanvas(canvas, { bcid: 'datamatrix', text: payload, scale: 4, padding: 0, backgroundcolor: 'FFFFFF' });
      resolve(canvas.toDataURL('image/png'));
    } catch (err) { reject(err); }
  });
}

export function generatePDF417DataURL(tracking, routing = '') {
  const payload = buildPDF417Payload(tracking, routing);
  return new Promise((resolve, reject) => {
    if (typeof bwipjs === 'undefined') return reject(new Error('bwip-js not loaded'));
    try {
      const canvas = document.createElement('canvas');
      bwipjs.toCanvas(canvas, { bcid: 'pdf417', text: payload, scale: 3, columns: 8, rows: 10, eclevel: 5, includetext: false, paddingwidth: 0, paddingheight: 0, backgroundcolor: 'FFFFFF' });
      resolve(canvas.toDataURL('image/png'));
    } catch (err) { reject(err); }
  });
}

export async function generateBarcodeAndQR(tracking, toPostcode, opts = {}) {
  const needBarcode = opts.needBarcode !== false; const needQR = opts.needQR !== false;
  const [barcode, qr] = await Promise.all([
    needBarcode ? generateBarcodeDataURL(tracking, toPostcode).catch(() => null) : Promise.resolve(null),
    needQR ? generateQRDataURL(tracking, toPostcode).catch(() => null) : Promise.resolve(null)
  ]);
  return { barcode, qr };
}