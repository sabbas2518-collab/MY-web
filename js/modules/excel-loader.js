import { state } from '../core/state.js';
import { emit, EVENTS } from '../core/events.js';
import { $, escapeHtml } from '../utils/dom.js';
import { saveExcelToDB } from '../core/storage.js';

export function readExcelFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = new Uint8Array(ev.target.result);
        const wb = XLSX.read(data, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (rows.length < 2) throw new Error('Needs header row + at least one data row');
        const columns = rows[0].map(h => String(h).trim()).filter(Boolean);
        const dataRows = rows.slice(1).filter(r => r.some(c => c !== '' && c !== undefined && c !== null)).map(r => {
          const obj = {}; columns.forEach((col, i) => obj[col] = r[i] !== undefined ? String(r[i]) : ''); return obj;
        });
        resolve({ name: file.name, columns, rows: dataRows });
      } catch (err) { reject(err); }
    };
    reader.onerror = reject; reader.readAsArrayBuffer(file);
  });
}

export async function addExcelSource(file) {
  const src = await readExcelFile(file);
  state.fill.excelSources.push(src); rebuildMergedColumns();
  try { await saveExcelToDB(src); } catch (e) { console.warn(e); }
  emit(EVENTS.EXCEL_CHANGED, { sources: state.fill.excelSources });
}

export function removeExcelSource(index) {
  state.fill.excelSources.splice(index, 1); rebuildMergedColumns();
  emit(EVENTS.EXCEL_CHANGED, { sources: state.fill.excelSources });
}

export function rebuildMergedColumns() {
  const seen = new Set(); const cols = [];
  state.fill.excelSources.forEach(s => { s.columns.forEach(c => { if (!seen.has(c)) { seen.add(c); cols.push(c); } }); });
  state.fill.mergedColumns = cols;
}

export function getMergedRows() {
  const sources = state.fill.excelSources; if (sources.length === 0) return [];
  const maxRows = Math.max(...sources.map(s => s.rows.length)); const merged = [];
  for (let i = 0; i < maxRows; i++) {
    const row = {}; sources.forEach(s => { const r = s.rows[i]; if (r) Object.assign(row, r); }); merged.push(row);
  }
  return merged;
}

export function renderExcelSources() {
  const listEl = $('#excelList'); const summary = $('#excelSummary'); if (!listEl) return;
  const sources = state.fill.excelSources;
  if (sources.length === 0) { listEl.innerHTML = ''; if (summary) summary.style.display = 'none'; return; }
  listEl.innerHTML = '';
  sources.forEach((s, i) => {
    const item = document.createElement('div'); item.className = 'excel-item';
    item.innerHTML = `<span><i class="fas fa-file-excel"></i> ${escapeHtml(s.name)} <span style="color:#059669; font-size:.72rem;">(${s.rows.length} rows)</span></span>`;
    const rm = document.createElement('button'); rm.className = 'rm'; rm.innerHTML = '<i class="fas fa-xmark"></i>';
    rm.addEventListener('click', () => removeExcelSource(i)); item.appendChild(rm); listEl.appendChild(item);
  });
  const merged = getMergedRows();
  if (summary) { summary.style.display = 'block'; summary.innerHTML = `${sources.length} file(s) · ${state.fill.mergedColumns.length} column(s) · ${merged.length} row(s)`; }
}

export function initExcelLoader() { /* Legacy */ }