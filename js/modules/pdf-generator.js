import { state, getAllTemplateFields } from '../core/state.js';
import { runHook } from '../core/features.js';

const { PDFDocument, rgb, StandardFonts } = PDFLib;

function formatDate(date, fmt) {
  const pad = n => String(n).padStart(2, '0'); 
  const M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return String(fmt || 'DD/MM/YYYY')
    .replace(/YYYY/g, date.getFullYear())
    .replace(/MMM/g, M[date.getMonth()])
    .replace(/MM/g, pad(date.getMonth() + 1))
    .replace(/DD/g, pad(date.getDate()))
    .replace(/HH/g, pad(date.getHours()))
    .replace(/mm/g, pad(date.getMinutes()))
    .replace(/ss/g, pad(date.getSeconds()));
}

function formatTracking(raw) { 
  if (!raw) return ''; 
  const digits = String(raw).replace(/\s+/g, ''); 
  const groups = digits.match(/.{1,4}/g); 
  return groups ? groups.join(' ') : digits; 
}

function dataURLToUint8Array(dataURL) { 
  const base64 = dataURL.split(',')[1] || ''; 
  const binary = atob(base64); 
  const bytes = new Uint8Array(binary.length); 
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); 
  return bytes; 
}

function applyTransforms(v, ctx) { 
  const hooks = runHook('transformValue', { value: v }, ctx); 
  for (const h of hooks) if (typeof h.result === 'string') v = h.result; 
  return v; 
}

function detectImageType(dataUrl) { 
  if (!dataUrl) return 'unknown'; 
  if (dataUrl.startsWith('data:image/png')) return 'png'; 
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) return 'jpg'; 
  return 'unknown'; 
}

export function clearRasterCache() {}

function resolveRawValue(field, row, runStamp) {
  if (field.type === 'image' || field.type === 'barcode' || field.type === 'qr' || field.type === 'pdf417') return '';
  
  if (field.type === 'created-date') { 
    const key = `d_${field.dateFormat}`; 
    if (!runStamp[key]) runStamp[key] = formatDate(new Date(), field.dateFormat); 
    return runStamp[key]; 
  }
  
  const cols = field.columns || []; 
  const parts = [];
  
  for (const c of cols) {
    if (c === '__NEWLINE__') {
      parts.push('\n');
      continue;
    }

    const subCols = c.split('/');
    const subValues = [];
    
    for (const sc of subCols) {
      const colName = sc.trim();
      if (!colName) continue;

      if ((colName.startsWith('"') && colName.endsWith('"')) || (colName.startsWith("'") && colName.endsWith("'"))) {
        subValues.push(colName.slice(1, -1));
        continue;
      }

      let v;
      if (colName === '__TRACKING__' || colName === '__TRACKING_FORMATTED__') v = formatTracking(row?.__TRACKING__);
      else if (colName === '__TRACKING_RAW__') v = row?.__TRACKING__ ? String(row.__TRACKING__) : '';
      else if (colName === '__SERIAL__') v = row?.__SERIAL__ || '';
      else if (colName === '__ZONE__') v = row?.__ZONE__ || '';
      else if (colName === '__ROW_NUMBER__') v = row?.__ROW_NUMBER__ || '';
      else if (colName === '__TOTAL_ROWS__') v = row?.__TOTAL_ROWS__ || '';
      else if (colName === '__ROUTING__') v = row?.__ROUTING__ || '';
      else v = row?.[colName];
      
      if (v === undefined || v === null || v === '') continue;
      
      let s = String(v).trim();
      
      const globalRule = state.fill.columnRules?.[colName];
      if (globalRule) {
        if (globalRule.min && s.length < globalRule.min) s = s.padStart(globalRule.min, '0');
        if (globalRule.max && s.length > globalRule.max) s = s.substring(0, globalRule.max);
      }

      if (field.onlyDigits) {
        if (/[^0-9]/.test(s)) {
          throw new Error(`[Row ${row?.__ROW_NUMBER__ || '?'}] Field "${field.name}" requires digits only, but found: "${s}"`);
        }
      }

      if (field.stripComma) s = s.replace(/,/g, '');
      
      if (s !== '') subValues.push(s);
    }
    
    if (subValues.length > 0) {
       parts.push(subValues.join(' / '));
    }
  }
  
  return parts.join(' ').replace(/\s*\n\s*/g, '\n');
}

function resolveFinalText(field, row, runStamp) { 
  let raw = resolveRawValue(field, row, runStamp); 
  if (!raw) return ''; 
  raw = applyTransforms(raw, { row }); 
  let finalText = (field.prefix || '') + raw + (field.suffix || '');
  
  finalText = finalText.replace(/[^\x00-\xFF]/g, ''); 
  
  return finalText;
}

function isFieldHidden(field, row, runStamp) {
  if (!field.isConditional) return false;
  if (field.type === 'image' || field.type === 'barcode' || field.type === 'qr' || field.type === 'pdf417') {
    const col = (field.columns || [])[0]; 
    if (!col) return false;
    const v = (col === '__TRACKING__' || col === '__TRACKING_FORMATTED__' || col === '__TRACKING_RAW__') ? row?.__TRACKING__ : row?.[col];
    return v === undefined || v === null || String(v).trim() === '';
  }
  return !resolveRawValue(field, row, runStamp);
}

function wrapText(text, maxWidth, font, fontSize) {
  const rawLines = String(text).split('\n');
  const finalLines = [];
  
  for (const rawLine of rawLines) {
    const words = rawLine.split(' ');
    let currentLine = '';
    
    for (let i = 0; i < words.length; i++) {
      let word = words[i];
      
      while (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let breakIdx = word.length - 1;
        while (breakIdx > 0 && font.widthOfTextAtSize(word.substring(0, breakIdx), fontSize) > maxWidth) {
          breakIdx--;
        }
        if (breakIdx === 0) break;
        if (currentLine) {
          finalLines.push(currentLine);
          currentLine = '';
        }
        finalLines.push(word.substring(0, breakIdx));
        word = word.substring(breakIdx);
      }

      const testLine = currentLine ? currentLine + ' ' + word : word;
      const testWidth = font.widthOfTextAtSize(testLine, fontSize);
      
      if (testWidth > maxWidth && currentLine) {
        finalLines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) finalLines.push(currentLine);
  }
  return finalLines;
}

function drawAlignedText(page, text, field, fonts, fontSize, dy) {
  let font = fonts.regular;
  if (field.bold) font = fonts.bold;
  if (field.italic) font = fonts.italic || fonts.regular; 
  
  const padding = 2; 
  const boxX = field.x; 
  const boxW = field.w; 
  const boxY = field.y + dy; 
  const boxH = field.h;

  const lines = wrapText(text, boxW - padding * 2, font, fontSize);
  const lineHeight = fontSize * 1.2;
  
  let currentY = boxY + boxH - padding - fontSize;
  if (currentY < boxY + padding) currentY = boxY + padding;

  lines.forEach((line) => {
    const textW = font.widthOfTextAtSize(line, fontSize);
    let x = boxX + padding;
    if (field.align === 'center') x = boxX + (boxW - textW) / 2;
    else if (field.align === 'right') x = boxX + boxW - padding - textW;
    
    page.drawText(line, { x, y: currentY, size: fontSize, font, color: rgb(0, 0, 0) });

    if (field.underline) {
      page.drawLine({ start: { x, y: currentY - 2 }, end: { x: x + textW, y: currentY - 2 }, thickness: fontSize * 0.05, color: rgb(0, 0, 0) });
    }
    
    currentY -= lineHeight;
  });
}

async function drawImageData(page, dataUrl, field, pdfDoc, dy) {
  if (!dataUrl) return;
  const detected = detectImageType(dataUrl); 
  if (detected !== 'png' && detected !== 'jpg') return;
  let img; 
  try { 
    const bytes = dataURLToUint8Array(dataUrl); 
    img = detected === 'jpg' ? await pdfDoc.embedJpg(bytes) : await pdfDoc.embedPng(bytes); 
  } catch { return; }

  const boxW = field.w; 
  const boxH = field.h; 
  const boxX = field.x; 
  const boxY = field.y + dy;
  
  page.drawImage(img, { x: boxX, y: boxY, width: boxW, height: boxH });
}

export async function fillPdfForRow(rows, runStamp = {}, overrideTemplate = null) {
  if (!Array.isArray(rows)) rows = [rows];
  const mainRow = rows[0];
  
  const template = overrideTemplate || state.fill.templates[0];
  if (!template) throw new Error('No template provided to generate PDF.');
  
  const pdfBytes = template.pdfBytes || state.fill.pdfBytes;
  const fields = overrideTemplate ? template.fields : getAllTemplateFields();

  const hiddenIds = new Set(); 
  fields.forEach(f => { if (isFieldHidden(f, mainRow, runStamp)) hiddenIds.add(f.id); });
  
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const fonts = { 
    regular: await pdfDoc.embedFont(StandardFonts.Helvetica), 
    bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
    italic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique)
  };
  
  const pages = pdfDoc.getPages();
  
  for (const field of fields) {
    if (hiddenIds.has(field.id)) continue;
    const p = pages[field.page || 0]; 
    if (!p) continue;
    
    const dy = 0;

    try {
      if (field.type === 'image') await drawImageData(p, field.imageData, field, pdfDoc, dy);
      else if (field.type === 'barcode') await drawImageData(p, mainRow?.__BARCODE__, field, pdfDoc, dy);
      else if (field.type === 'qr') await drawImageData(p, mainRow?.__QR__, field, pdfDoc, dy);
      else if (field.type === 'pdf417') await drawImageData(p, mainRow?.__PDF417__, field, pdfDoc, dy);
      else { 
        const text = resolveFinalText(field, mainRow, runStamp); 
        if (text) drawAlignedText(p, text, field, fonts, field.fontSize || 11, dy); 
      }
    } catch (err) {
      console.warn(`Skipping field "${field.name}" due to error:`, err);
    }
  }
  
  return await pdfDoc.save();
}