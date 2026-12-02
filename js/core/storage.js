import { put, getAll, remove, clear } from './db.js';
function uid(prefix = '') { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

export async function saveExcelToDB(source, meta = {}) {
  const id = uid('xls_');
  await put('excel', { id, name: source.name || 'data.xlsx', columns: source.columns || [], rows: source.rows || [], createdAt: new Date().toISOString(), ...meta });
}
export async function listExcelFromDB() { const list = await getAll('excel'); return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')); }
export async function deleteExcelFromDB(id) { return await remove('excel', id); }

export async function saveOutputToDB(blob, meta = {}) {
  const id = uid('out_');
  await put('outputs', { id, name: meta.name || ('output_' + id + '.pdf'), size: blob.size, blob, rowIndex: meta.rowIndex ?? null, createdAt: new Date().toISOString() });
}
export async function listOutputsFromDB() { const list = await getAll('outputs'); return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')); }
export async function deleteOutputFromDB(id) { return await remove('outputs', id); }

export async function saveSetting(key, value) { return await put('settings', { key, value }); }
export async function getSetting(key, fallback = null) { const list = await getAll('settings'); const rec = list.find(x => x.key === key); return rec ? rec.value : fallback; }