import { state } from '../core/state.js';
import { addExcelSource, getMergedRows, renderExcelSources } from './excel-loader.js';
import { fillPdfForRow, clearRasterCache } from './pdf-generator.js';
import { $, escapeHtml } from '../utils/dom.js';
import { showStatus } from '../utils/status.js';
import { downloadBlob, loadScript } from '../utils/files.js';
import {
  initTrackingPool, getStats as getTrackingStats, startNewBatch,
  assignNext as assignNextTracking, markUsed as markTrackingUsed, refreshUI as refreshTrackingUI,
  pushToServer as pushTrackings, 
  syncWithServer as syncTrackingPool 
} from './tracking-pool.js';
import { getShipStationZone } from './shipping-api.js';
import { getToken } from '../core/auth.js';
import { generateSlipPdf } from './html-designer.js';

const { PDFDocument } = PDFLib;
let processing = false;
let processedRows = null; 
let localTemplatesCache = []; 

const chunkArray = (arr, size) => arr.length ? [arr.slice(0, size), ...chunkArray(arr.slice(size), size)] : [];

function padZip(val) {
  if (val === undefined || val === null) return '';
  let str = String(val).trim();
  if (str.includes('-')) str = str.split('-')[0];
  str = str.replace(/[^0-9]/g, '');
  if (!str) return '';
  return str.padStart(5, '0').slice(0, 5);
}

async function getTemplates() {
  if (localTemplatesCache.length > 0) { fetchLatestTemplates(); return localTemplatesCache; }
  try {
    const token = await getToken();
    if (!token) return [];
    const res = await fetch(`/api/templates`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (!res.ok) throw new Error('Unauthorized');
    const tpls = await res.json();
    localTemplatesCache = tpls.map(t => {
      let fieldsArr = [];
      if (t.fields) {
        fieldsArr = Array.isArray(t.fields) ? t.fields : (t.fields.list || []);
        fieldsArr._slipHtml = t.fields._slipHtml;
        fieldsArr._manifestHtml = t.fields._manifestHtml;
      }
      return { id: t.id, name: t.name, fields: fieldsArr, pages: t.pages || [], pdfBlob: t.pdf_blob };
    });
    return localTemplatesCache;
  } catch (err) { return []; }
}

async function fetchLatestTemplates() {
  try {
    const token = await getToken();
    if (!token) return;
    const res = await fetch(`/api/templates`, { headers: { 'Authorization': `Bearer ${token}` } });
    if (res.ok) {
      const tpls = await res.json();
      localTemplatesCache = tpls.map(t => {
        let fieldsArr = [];
        if (t.fields) {
          fieldsArr = Array.isArray(t.fields) ? t.fields : (t.fields.list || []);
          fieldsArr._slipHtml = t.fields._slipHtml;
          fieldsArr._manifestHtml = t.fields._manifestHtml;
        }
        return { id: t.id, name: t.name, fields: fieldsArr, pages: t.pages || [], pdfBlob: t.pdf_blob };
      });
    }
  } catch (e) {}
}

function setStage(stageName) {
  document.getElementById('stageEmpty').style.display = 'none';
  document.getElementById('stagePreview').style.display = 'none';
  document.getElementById('stageProcessing').style.display = 'none';
  document.getElementById('stageDownloads').style.display = 'none';

  if (stageName === 'empty') document.getElementById('stageEmpty').style.display = 'flex';
  if (stageName === 'preview') document.getElementById('stagePreview').style.display = 'block';
  if (stageName === 'processing') document.getElementById('stageProcessing').style.display = 'block';
  if (stageName === 'downloads') document.getElementById('stageDownloads').style.display = 'block';
}

export async function initFillFlow() {
  await initTrackingPool();
  await refreshTemplateDropdown();

  $('#fillTemplateSelect')?.addEventListener('change', onTemplateSelect);
  $('#fillCsvUpload')?.addEventListener('change', onCsvUpload);
  $('#fillGenerateBtn')?.addEventListener('click', generateAll);
  $('#fillPreviewBtn')?.addEventListener('click', previewOne);
  $('#fillResetBtn')?.addEventListener('click', resetFillFlow);
  $('#shipProcessBtn')?.addEventListener('click', () => processShipments(true));

  $('#dlZipBtn')?.addEventListener('click', generateAll);
  $('#dlPdfBtn')?.addEventListener('click', downloadMergedPdfOnly);
  $('#dlSlipsBtn')?.addEventListener('click', downloadSlipsOnly);
  $('#dlManifestBtn')?.addEventListener('click', downloadManifestOnly);
  $('#dlExcelBtn')?.addEventListener('click', downloadExcelOnly);
  $('#startNewBatchBtn')?.addEventListener('click', resetFillFlow);

  updateUI();
}

export async function refreshTemplateDropdown() {
  const selMain = $('#fillTemplateSelect'); 
  if (!selMain) return;
  try {
    const tpls = await getTemplates();
    const options = tpls.map(t => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join('');
    selMain.innerHTML = '<option value="">— Choose a template —</option>' + options;
  } catch (err) { selMain.innerHTML = '<option value="">— Error —</option>'; }
}

async function onTemplateSelect(e) {
  const id = e.target.value; 
  if (!id) { state.fill.pdfBytes = null; state.fill.templates = []; setStage('empty'); updateUI(); return; }
  
  const tpls = await getTemplates(); 
  const tpl = tpls.find(t => t.id === id || t.name === id); 
  if (!tpl) return;
  
  if (tpl.pdfBlob) {
    const b64 = tpl.pdfBlob.split(',')[1]; const binary = atob(b64); const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    state.fill.pdfBytes = bytes.buffer; clearRasterCache();
  } else { state.fill.pdfBytes = null; }
  
  state.fill.templates = [{ id: tpl.id, name: tpl.name, fields: tpl.fields || [], pages: tpl.pages || [] }];
  document.getElementById('studioTemplateName').textContent = tpl.name;
  
  updateUI(); renderLivePreview(); setStage('preview');
}

function parseCSV(text) {
  const rows = []; let cur = []; let field = ''; let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; } else field += c; }
    else { if (c === '"') inQuotes = true; else if (c === ',') { cur.push(field); field = ''; } else if (c === '\n') { cur.push(field); rows.push(cur); cur = []; field = ''; } else if (c === '\r') { } else field += c; }
  }
  if (field !== '' || cur.length) { cur.push(field); rows.push(cur); }
  return rows.filter(r => r.length > 0 && r.some(x => String(x).trim() !== ''));
}

async function readCSV(file) {
  const text = await file.text(); const rows = parseCSV(text);
  if (rows.length < 2) throw new Error('CSV needs a header row + at least one data row');
  const columns = rows[0].map(h => String(h).trim());
  const data = rows.slice(1).map(r => { const obj = {}; columns.forEach((c, i) => obj[c] = r[i] !== undefined ? String(r[i]) : ''); return obj; });
  return { name: file.name, columns, rows: data };
}

async function onCsvUpload(e) {
  const file = e.target.files[0]; if (!file) return;
  let csv; 
  try { csv = await readCSV(file); } catch (err) { showStatus($('#fillStatus'), 'CSV error: ' + err.message, 'err'); e.target.value = ''; return; }
  
  state.fill.excelSources = [csv]; 
  state.fill.mergedColumns = [...csv.columns]; 
  processedRows = null; 
  renderExcelSources(); updateUI(); renderLivePreview(); setStage('preview'); e.target.value = '';
  
  document.dispatchEvent(new CustomEvent('csv-loaded', { detail: { count: csv.rows.length, cols: csv.columns } }));
}

async function renderLivePreview() {
  if (!state.fill.templates.length || !state.fill.pdfBytes) { setStage('empty'); return; }

  const canvas = document.getElementById('previewCanvas');
  const overlay = document.getElementById('previewOverlay');
  overlay.innerHTML = '';

  try {
    const pdfDoc = await window.pdfjsLib.getDocument({ data: state.fill.pdfBytes.slice(0) }).promise;
    const page = await pdfDoc.getPage(1);
    const containerWidth = document.getElementById('createStage').clientWidth - 100;
    const viewport = page.getViewport({ scale: 1 });
    const scale = Math.min(1.5, containerWidth / viewport.width);
    const scaledViewport = page.getViewport({ scale });

    canvas.width = scaledViewport.width; canvas.height = scaledViewport.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;

    const rows = getMergedRows();
    const row = rows.length > 0 ? rows[0] : {}; 
    let nextTracking = row.__TRACKING__;
    if (!nextTracking) { const nextTrk = assignNextTracking(); nextTracking = nextTrk || 'PREVIEW123456'; }
    if (!row.__TRACKING__) row.__TRACKING__ = nextTracking;

    const fields = state.fill.templates[0].fields.filter(f => f.page === 0 || f.page === undefined);
    
    for (const field of fields) {
      const fX = Number(field.x) || 10; const fY = Number(field.y) || 10;
      const fW = Number(field.w) || 100; const fH = Number(field.h) || 20;

      if (field.type === 'barcode' || field.type === 'qr' || field.type === 'pdf417') {
        let dataUrl = '';
        const zipCol = field.zipColumn || 'to_postcode';
        const toZip = padZip(row[zipCol] || '00000') || '00000';
        
        try {
          let bcid = field.type === 'qr' ? 'datamatrix' : field.type;
          let text = field.type === 'qr' ? `420${toZip}${nextTracking}` : (field.type === 'barcode' ? `420${toZip}${nextTracking}` : nextTracking);
          
          let options = {};
          if (field.type === 'qr') options = { bcid, text, scale: 4, padding: 0, backgroundcolor: 'FFFFFF' };
          else if (field.type === 'pdf417') options = { bcid, text, scale: 3, eclevel: 5, includetext: false, paddingwidth: 0, paddingheight: 0, backgroundcolor: 'FFFFFF' };
          else options = { bcid, text, scale: 5, height: 20, includetext: false, paddingwidth: 0, paddingheight: 0, backgroundcolor: 'FFFFFF' };

          const canvasTemp = document.createElement('canvas');
          window.bwipjs.toCanvas(canvasTemp, options);
          dataUrl = canvasTemp.toDataURL('image/png');
        } catch(e) {}

        if (dataUrl) {
          const img = document.createElement('img'); img.src = dataUrl; img.className = 'preview-image';
          img.style.position = 'absolute'; img.style.left = `${fX * scale}px`; img.style.top = `${(viewport.height - fY - fH) * scale}px`;
          img.style.width = `${fW * scale}px`; img.style.height = `${fH * scale}px`;
          overlay.appendChild(img);
        }
        continue;
      }

      let text = '';
      if (field.type === 'created-date') {
         text = new Date().toLocaleDateString(); 
      } else {
         const cols = field.columns || [];
         const parts = cols.map(c => {
            if (c === '__NEWLINE__') return '\n';
            if (c === '__TRACKING__') return nextTracking;
            if (c === '__ZONE__') return 'ZONE';
            return row[c] || '';
         }).filter(Boolean);
         text = (field.prefix || '') + parts.join(' ') + (field.suffix || '');
      }

      if (text) {
        const div = document.createElement('div'); div.className = 'preview-field'; div.innerText = text.replace(/\s*\n\s*/g, '\n');
        div.style.whiteSpace = 'pre-wrap'; div.style.position = 'absolute'; div.style.left = `${fX * scale}px`; div.style.top = `${(viewport.height - fY - fH) * scale}px`;
        div.style.width = `${fW * scale}px`; div.style.height = `${fH * scale}px`; div.style.fontSize = `${(field.fontSize || 11) * scale}px`;
        div.style.fontFamily = 'Helvetica, Arial, sans-serif'; div.style.fontWeight = field.bold ? 'bold' : 'normal';
        div.style.fontStyle = field.italic ? 'italic' : 'normal';
        div.style.display = 'flex'; div.style.flexDirection = 'column'; div.style.justifyContent = 'flex-start'; 
        div.style.alignItems = field.align === 'center' ? 'center' : (field.align === 'right' ? 'flex-end' : 'flex-start'); 
        div.style.paddingTop = '2px'; div.style.lineHeight = '1.1'; div.style.wordBreak = 'break-word'; div.style.overflow = 'hidden';
        div.style.color = '#000000';
        overlay.appendChild(div);
      }
    }
  } catch (err) { console.error('Preview failed', err); }
}

function getRowValue(row, key) {
  if (!row || !key) return '';
  if (row[key] !== undefined) return String(row[key]).trim();
  const cleanKey = key.trim().toLowerCase();
  for (const k in row) { if (k.trim().toLowerCase() === cleanKey) return String(row[k]).trim(); }
  return '';
}

async function processShipments(manual = false) {
  if (processing) return;
  const rows = getMergedRows(); 
  if (rows.length === 0) { showStatus($('#fillStatus'), 'No rows to process.', 'err'); return; }
  if (state.fill.templates.length === 0) { showStatus($('#fillStatus'), 'Please select a template first.', 'err'); return; }
  
  const tStats = getTrackingStats();
  if (tStats.available === 0) {
    alert("🚨 Batch Aborted!\n\nThe series you selected has 0 trackings available. Please switch to a different series or upload more trackings.");
    return;
  }

  processing = true;
  setStage('processing');
  
  const log = document.getElementById('studioLog');
  const progressBar = document.getElementById('studioProgressBar');
  const statusText = document.getElementById('processingStatusText');
  
  if (log) log.innerHTML = '<div>Initializing batch...</div>';
  
  if (statusText) statusText.innerHTML = "Syncing with database...";
  
  const originalSeries = state.activeSeries;
  await syncTrackingPool(); 
  state.activeSeries = originalSeries;

  await startNewBatch(true);
  
  rows.forEach((r, i) => { 
    r.__TRACKING__ = undefined; 
    r.__BARCODE__ = undefined; 
    r.__ZONE__ = undefined; 
    r.__ROW_NUMBER__ = i + 1; 
    r.__TOTAL_ROWS__ = rows.length; 
    
    Object.keys(r).forEach(key => {
      const lower = key.toLowerCase();
      if (lower.includes('zip') || lower.includes('postcode') || lower.includes('postal')) {
        let val = String(r[key]).trim();
        if (/^\d+(\.0+)?$/.test(val)) {
          val = val.replace(/\.0+$/, '');
          if (val.length > 0 && val.length < 5) {
            r[key] = val.padStart(5, '0');
          } else {
            r[key] = val; 
          }
        }
      }
    });
  });

  const barcodeFields = state.fill.templates[0]?.fields.filter(f => f.type === 'barcode' || f.type === 'qr' || f.type === 'pdf417') || [];
  const zipCol = barcodeFields[0]?.zipColumn || 'to_postcode';
  
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]; 
    if (progressBar) progressBar.style.width = `${Math.round((i / rows.length) * 20)}%`;
    if (!row.__TRACKING__) { 
      const tracking = assignNextTracking();
      if (tracking) { 
        row.__TRACKING__ = tracking; 
        await markTrackingUsed(tracking, true);
        writeBackToSources(i, { __TRACKING__: tracking }); 
      }
    }
  }
  
  if (statusText) statusText.innerHTML = "Saving trackings to database...";
  refreshTrackingUI();
  await pushTrackings();

  if (statusText) statusText.innerHTML = "Fetching barcodes from server...";
  const rowChunks = chunkArray(rows, 20); 
  
  for (const type of ['barcode', 'qr', 'pdf417']) {
    if (!barcodeFields.some(f => f.type === type)) continue;
    const fieldForType = barcodeFields.find(f => f.type === type);
    const zCol = fieldForType?.zipColumn || 'to_postcode';

    for (const chunk of rowChunks) {
      const items = chunk.map(row => ({
        text: row.__TRACKING__ || '',
        zip: padZip(row[zCol] || '') || '00000',
        type: type
      }));

      try {
        const res = await fetch('/api/barcodes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
        const data = await res.json();
        if (data.success && data.images) {
          chunk.forEach((row, idx) => {
            if (type === 'barcode') row.__BARCODE__ = data.images[idx];
            if (type === 'qr') row.__QR__ = data.images[idx];
            if (type === 'pdf417') row.__PDF417__ = data.images[idx];
          });
        }
      } catch (err) { console.warn(`Barcode API failed for ${type}`, err); }
    }
  }

  const needsZone = state.fill.templates[0]?.fields.some(f => (f.columns || []).includes('__ZONE__'));
  
  if (needsZone) {
    if (statusText) statusText.innerHTML = "Calculating zones...";
    const zonePromises = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      let toZip = padZip(getRowValue(row, zipCol));
      let fromZip = padZip(getRowValue(row, 'from_postcode'));
      
      if (fromZip && toZip) {
        zonePromises.push(
          getShipStationZone(fromZip, toZip).then(zone => {
            row.__ZONE__ = zone; writeBackToSources(i, { __ZONE__: zone });
            if (log) log.innerHTML += `<div style="color:#059669;">Zone for row ${i+1}: ${zone}</div>`;
          })
        );
      }
    }
    await Promise.all(zonePromises); 
  }
  
  if (progressBar) progressBar.style.width = `60%`;

  if (statusText) statusText.innerHTML = "Generating PDFs...";
  let generated = 0;
  const rowChunksForPdf = chunkArray(rows, 5); 

  for (const chunk of rowChunksForPdf) {
    await Promise.all(chunk.map(async (row) => {
      try { await new Promise(r => setTimeout(r, 0)); generated++; } catch (err) { }
    }));
    if (progressBar) progressBar.style.width = `${60 + Math.round((generated / rows.length) * 40)}%`;
    if (statusText) statusText.innerHTML = `Generated <b>${generated}</b> of <b>${rows.length}</b> items...`;
  }

  await new Promise(r => setTimeout(r, 500));

  processedRows = rows; 
  const hasManifest = document.getElementById('chkGenerateManifest')?.checked;
  
  document.getElementById('dlSlipsBtn').style.display = hasManifest ? 'inline-flex' : 'none';
  document.getElementById('dlManifestBtn').style.display = hasManifest ? 'inline-flex' : 'none';
  document.getElementById('dlZipBtn').innerHTML = hasManifest ? '<i class="fas fa-file-archive"></i> Download ZIP (Labels + Slips + Manifest)' : '<i class="fas fa-file-archive"></i> Download ZIP (Labels)';

  processing = false; 
  refreshTrackingUI(); updateUI();
  setStage('downloads');
  
  const summary = document.getElementById('downloadSummaryText');
  if (summary) summary.innerHTML = `Successfully generated <b>${rows.length}</b> items.`;
  
  document.dispatchEvent(new CustomEvent('process-complete', { detail: { tracked: rows.length } }));
}

async function generateAll() {
  const rows = processedRows || getMergedRows(); 
  if (rows.length === 0) { alert('No data to download.'); return; }
  const tplName = state.fill.templates[0]?.name || 'output';
  const hasManifest = document.getElementById('chkGenerateManifest')?.checked;
  
  const btn = document.getElementById('dlZipBtn');
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Zipping... (Please wait)'; }
  
  try {
    if (!window.JSZip) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js');
    if (!window.XLSX) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
    const zip = new JSZip(); 
    let mergedDoc = await PDFDocument.create();
    let mergedSlipsDoc = await PDFDocument.create();
    const chunks = chunkArray(rows, 10);
    
    for (const chunk of chunks) {
      await Promise.all(chunk.map(async (row) => {
        let labelBytes = await fillPdfForRow(row, {}, { fields: state.fill.templates[0].fields, pdfBytes: state.fill.pdfBytes });
        const doc = await PDFDocument.load(labelBytes, { ignoreEncryption: true });
        const pages = await mergedDoc.copyPages(doc, doc.getPageIndices());
        pages.forEach(p => mergedDoc.addPage(p));
        
        zip.file(`${String(row.__ROW_NUMBER__).padStart(4, '0')}_${row.__TRACKING__}.pdf`, labelBytes);

        if (hasManifest) {
          const slipBytes = await generateSlipPdf(state.fill.templates[0], row);
          const slipDoc = await PDFDocument.load(slipBytes);
          const slipPages = await mergedSlipsDoc.copyPages(slipDoc, slipDoc.getPageIndices());
          slipPages.forEach(p => mergedSlipsDoc.addPage(p));
        }
      }));
    }
    
    zip.file('Merged_Labels.pdf', await mergedDoc.save());

    if (hasManifest) {
      zip.file('Merged_Slips.pdf', await mergedSlipsDoc.save());
    }

    const headers = [...state.fill.mergedColumns, 'Tracking_Number', 'Zone'];
    const aoa = [headers];
    rows.forEach(row => {
      aoa.push(headers.map(h => {
        if (h === 'Tracking_Number') return row.__TRACKING__ || '';
        if (h === 'Zone') return row.__ZONE__ || '';
        return row[h] !== undefined ? row[h] : '';
      }));
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Processed Data');
    zip.file('processed_data.xlsx', XLSX.write(wb, { bookType: 'xlsx', type: 'array' }));
    
    const blob = await zip.generateAsync({ type: 'blob' }); 
    downloadBlob(blob, `${tplName}_Batch_${Date.now()}.zip`); 
  } catch (err) { console.error(err); alert("Download failed: " + err.message); } finally {
    if(btn) { btn.disabled = false; btn.innerHTML = hasManifest ? '<i class="fas fa-file-archive"></i> Download ZIP (Labels + Slips + Manifest)' : '<i class="fas fa-file-archive"></i> Download ZIP (Labels)'; }
  }
}

export async function downloadMergedPdfOnly() {
  const rows = processedRows || getMergedRows(); if (rows.length === 0) return false;
  const btn = document.getElementById('dlPdfBtn');
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ...'; }
  try {
    const mergedDoc = await PDFDocument.create(); const runStamp = {};
    for (let i = 0; i < rows.length; i++) {
      const labelBytes = await fillPdfForRow(rows[i], runStamp, { fields: state.fill.templates[0].fields, pdfBytes: state.fill.pdfBytes });
      const doc = await PDFDocument.load(labelBytes, { ignoreEncryption: true });
      const pages = await mergedDoc.copyPages(doc, doc.getPageIndices());
      pages.forEach(p => mergedDoc.addPage(p));
    }
    const tplName = state.fill.templates[0]?.name || 'output';
    downloadBlob(await mergedDoc.save(), `${tplName}_Merged_Labels.pdf`);
  } catch (err) { console.error(err); } finally {
    if(btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-file-pdf"></i> Merged Labels'; }
  }
}

async function downloadSlipsOnly() {
  const rows = processedRows || getMergedRows(); if (rows.length === 0) return;
  const btn = document.getElementById('dlSlipsBtn');
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ...'; }
  try {
    const mergedSlipsDoc = await PDFDocument.create();
    for (const row of rows) {
      const slipBytes = await generateSlipPdf(state.fill.templates[0], row);
      const slipDoc = await PDFDocument.load(slipBytes);
      const slipPages = await mergedSlipsDoc.copyPages(slipDoc, slipDoc.getPageIndices());
      slipPages.forEach(p => mergedSlipsDoc.addPage(p));
    }
    const tplName = state.fill.templates[0]?.name || 'output';
    downloadBlob(await mergedSlipsDoc.save(), `${tplName}_Merged_Slips.pdf`);
  } catch (err) { console.error(err); alert("Slip download failed: " + err.message); } finally {
    if(btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-file-invoice"></i> Merged Slips'; }
  }
}

// ---------------------------------------------------------
// NEW: PYTHON / WEASYPRINT MANIFEST GENERATOR
// ---------------------------------------------------------
async function downloadManifestOnly() {
  const rows = processedRows || getMergedRows(); 
  if (rows.length === 0) return;
  
  const btn = document.getElementById('dlManifestBtn');
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ...'; }
  
  try {
    // Send to Node backend which forwards to Python
    const response = await fetch('/api/manifest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows })
    });

    if (!response.ok) throw new Error("Failed to generate manifest");
    
    const blob = await response.blob();
    const tplName = state.fill.templates[0]?.name || 'output';
    downloadBlob(blob, `${tplName}_Manifest.pdf`);
    
  } catch (err) { 
    console.error(err); 
    alert("Manifest download failed: " + err.message); 
  } finally {
    if(btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-list"></i> Manifest'; }
  }
}

async function downloadExcelOnly() {
  const rows = processedRows || getMergedRows(); if (rows.length === 0) return;
  const btn = document.getElementById('dlExcelBtn');
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ...'; }
  try {
    if (!window.XLSX) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
    const headers = [...state.fill.mergedColumns, 'Tracking_Number', 'Zone'];
    const aoa = [headers];
    rows.forEach(row => {
      aoa.push(headers.map(h => {
        if (h === 'Tracking_Number') return row.__TRACKING__ || '';
        if (h === 'Zone') return row.__ZONE__ || '';
        return row[h] !== undefined ? row[h] : '';
      }));
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Processed Data');
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    downloadBlob(new Blob([wbout], { type: 'application/octet-stream' }), `processed_data_${Date.now()}.xlsx`);
  } catch (err) { console.error(err); } finally {
    if(btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-file-excel"></i> Excel Data'; }
  }
}

async function previewOne() {
  const idx = parseInt($('#fillRowIndex')?.value, 10) || 0; 
  const rows = processedRows || getMergedRows();
  if (idx < 0 || idx >= rows.length) return;
  if (!state.fill.pdfBytes) return;
  try { const bytes = await fillPdfForRow(rows[idx], {}); downloadBlob(bytes, `preview.pdf`); } catch (err) { alert(err.message); }
}

function resetFillFlow() {
  state.fill.pdfBytes = null; state.fill.templates = []; state.fill.excelSources = []; state.fill.mergedColumns = [];
  processedRows = null; 
  document.getElementById('studioTemplateName').textContent = 'No Template Selected';
  setStage('empty'); renderExcelSources(); updateUI();
}

export function refreshFillUI() { updateUI(); }

function updateUI() {
  const hasTemplate = state.fill.templates.length > 0;
  const rows = getMergedRows(); 
  const hasData = rows.length > 0; 
  const rowCount = rows.length;

  const tStats = getTrackingStats(); 
  const available = tStats.available;

  if ($('#fillGenerateBtn')) $('#fillGenerateBtn').disabled = !(hasTemplate && hasData); 
  if ($('#fillPreviewBtn')) $('#fillPreviewBtn').disabled = !(hasTemplate && hasData);
  if ($('#shipProcessBtn')) $('#shipProcessBtn').disabled = !hasData; 
  
  const studioRows = document.getElementById('studioRowCount');
  if (studioRows) studioRows.innerHTML = `<i class="fas fa-layer-group"></i> ${rowCount} Rows`;

  const badge = document.getElementById('trackingStatsBadge');
  if (badge) {
    badge.innerHTML = `<i class="fas fa-truck-fast"></i> ${available} Available`;
    
    if (available === 0) {
      badge.className = 'status-pill pill-trackings danger';
      badge.title = "You have 0 trackings. Please upload more.";
    } else if (available < rowCount && rowCount > 0) {
      badge.className = 'status-pill pill-trackings warn';
      badge.title = `Warning: You only have ${available} trackings, but ${rowCount} rows of data.`;
    } else {
      badge.className = 'status-pill pill-trackings ok';
      badge.title = `You have enough trackings for this batch.`;
    }
  }
}

function writeBackToSources(rowIndex, enriched) {
  const sources = state.fill.excelSources || [];
  for (const src of sources) { if (src.rows && src.rows[rowIndex]) Object.assign(src.rows[rowIndex], enriched); }
}