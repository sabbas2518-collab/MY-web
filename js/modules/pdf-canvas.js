import { state, notify } from '../core/state.js';
import { emit, EVENTS } from '../core/events.js';
import { $ } from '../utils/dom.js';

// Safely initialize the worker
if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

export async function renderMapPage() {
  const m = state.map; 
  if (!m.pdfDoc) return;
  
  const page = await m.pdfDoc.getPage(m.currentPage + 1);
  const viewport = page.getViewport({ scale: m.scale });
  const canvasArea = $('#canvasArea'); 
  if (!canvasArea) return;
  
  canvasArea.innerHTML = '';

  const wrap = document.createElement('div');
  wrap.className = 'canvas-container'; 
  wrap.id = 'mapCanvasWrap';
  wrap.style.width = viewport.width + 'px'; 
  wrap.style.height = viewport.height + 'px';
  wrap.dataset.pdfWidth = viewport.width / m.scale; 
  wrap.dataset.pdfHeight = viewport.height / m.scale;

  const canvas = document.createElement('canvas');
  canvas.width = viewport.width; 
  canvas.height = viewport.height; 
  wrap.appendChild(canvas);

  const overlay = document.createElement('div');
  overlay.className = 'fields-overlay'; 
  overlay.id = 'fieldsOverlay'; 
  wrap.appendChild(overlay);
  canvasArea.appendChild(wrap);

  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;

  if ($('#currentPage')) $('#currentPage').textContent = m.currentPage + 1;
  if ($('#prevPage')) $('#prevPage').disabled = m.currentPage === 0;
  if ($('#nextPage')) $('#nextPage').disabled = m.currentPage >= m.totalPages - 1;
  if ($('#pageInfo')) $('#pageInfo').textContent = `Page ${m.currentPage + 1} / ${m.totalPages}`;
  
  emit(EVENTS.PAGE_CHANGED, { page: m.currentPage });
  notify();
}

// FIXED: Added keepFields parameter
export async function loadMapPdf(file, keepFields = false) {
  const bytes = await file.arrayBuffer();
  state.map.pdfBytes = bytes;
  state.map.pdfDoc = await window.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  state.map.totalPages = state.map.pdfDoc.numPages;
  state.map.currentPage = 0; 
  
  if (!keepFields) {
    state.map.fields = [];
    state.map.selectedFieldId = null; 
    state.map.fieldCounter = 0;
  }
  
  emit(EVENTS.PDF_MAP_LOADED, { file, state: state.map });
  await renderMapPage();
}

export async function loadFillPdf(file) {
  const bytes = await file.arrayBuffer();
  state.fill.pdfBytes = bytes;
  emit(EVENTS.PDF_FILL_LOADED, { file, state: state.fill });
  notify();
}

export async function setMapZoom(newScale) {
  const m = state.map; 
  if (!m.pdfDoc) return;
  
  const clamped = Math.max(m.minScale ?? 0.5, Math.min(m.maxScale ?? 4.0, +newScale.toFixed(2)));
  if (clamped === m.scale) return;
  
  m.scale = clamped; 
  await renderMapPage();
  
  if ($('#zoomLabel')) $('#zoomLabel').textContent = Math.round(clamped * 100) + '%';
  
  emit(EVENTS.PAGE_CHANGED, { page: m.currentPage, scale: m.scale, reason: 'zoom' });
  notify();
}

export async function zoomIn() { 
  await setMapZoom(state.map.scale + 0.25); 
}

export async function zoomOut() { 
  await setMapZoom(state.map.scale - 0.25); 
}

export async function resetZoom() { 
  await setMapZoom(1.5); 
}