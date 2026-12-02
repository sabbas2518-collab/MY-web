import { $, escapeHtml } from '../utils/dom.js';
import { getToken } from '../core/auth.js';

const DB_KEY = 'tracking_pool_v7';
let state = { fileName: '', activeSeries: '', series: {} };
let currentView = 'active'; 

function getActive() {
  if (!state.activeSeries || !state.series[state.activeSeries]) return { all: [], used: {}, history: [], currentBatch: [] };
  return state.series[state.activeSeries];
}

function ensureSeriesStructure(s) {
  if (!s.all) s.all = [];
  if (!s.used) s.used = {};
  if (!s.history) s.history = [];
  if (!s.currentBatch) s.currentBatch = [];
}

export async function syncWithServer() {
  try {
    const token = await getToken();
    if (!token) return;
    const res = await fetch('/api/trackings', { headers: { 'Authorization': `Bearer ${token}` } });
    if (res.ok) {
      const data = await res.json();
      if (data && data.series) {
        state.series = data.series;
        
        if (!state.activeSeries || !state.series[state.activeSeries]) {
          state.activeSeries = data.activeSeries || Object.keys(state.series)[0] || '';
        }

        Object.values(state.series).forEach(ensureSeriesStructure);
        saveLocal(); refreshUI(); renderSeriesDropdown();
      }
    }
  } catch (e) { console.warn('Server sync failed', e); }
}

export async function pushToServer() {
  if (Object.keys(state.series).length === 0) return;
  try {
    const token = await getToken();
    if (!token) return;
    const res = await fetch('/api/trackings', { 
      method: 'POST', 
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }, 
      body: JSON.stringify({ series: state.series, activeSeries: state.activeSeries })
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(errText);
    }
  } catch (e) { 
    console.error('🚨 Server push failed!', e); 
    alert("⚠️ Network Error: Could not save trackings to the database! Please check your connection and try again.");
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(DB_KEY); 
    if (raw) { 
      const parsed = JSON.parse(raw); 
      state = { ...state, ...parsed }; 
      Object.values(state.series || {}).forEach(ensureSeriesStructure); 
    }
  } catch (e) { console.warn(e); }
}

export function saveLocal() { 
  try { localStorage.setItem(DB_KEY, JSON.stringify(state)); } catch (e) {} 
}

export function getStats() {
  const active = getActive(); 
  const total = active.all.length; 
  const used = Object.keys(active.used).length; 
  return { total, used, available: total - used };
}

export function assignNext() {
  const active = getActive(); 
  const usedSet = new Set(Object.keys(active.used));
  for (const num of active.all) { 
    if (!usedSet.has(num)) return num; 
  }
  return null;
}

export async function startNewBatch(silent = false) { 
  getActive().currentBatch = []; 
  saveLocal(); 
  if (!silent) await pushToServer(); 
}

export async function markUsed(tracking, silent = false) {
  if (!tracking) return;
  const active = getActive();
  active.used[tracking] = true; 
  if (!active.history.includes(tracking)) active.history.push(tracking); 
  if (!active.currentBatch.includes(tracking)) active.currentBatch.push(tracking);
  saveLocal(); refreshUI(); 
  if (!silent) await pushToServer();
}

export async function undoCurrentBatch() {
  const active = getActive();
  if (active.currentBatch.length === 0) return 'No trackings found for the current batch.';
  for (const trk of active.currentBatch) { 
    delete active.used[trk]; 
    active.history = active.history.filter(t => t !== trk); 
  }
  active.currentBatch = [];
  saveLocal(); refreshUI(); renderManageList(); await pushToServer();
  return 'Batch undone. Trackings are available again.';
}

export async function deleteTracking(tracking, seriesPrefix = null) {
  if (!confirm(`Permanently delete tracking ${tracking}?`)) return;
  const prefix = seriesPrefix || state.activeSeries; 
  const s = state.series[prefix]; 
  if (!s) return;
  
  s.all = s.all.filter(t => t !== tracking); 
  delete s.used[tracking]; 
  s.history = s.history.filter(t => t !== tracking); 
  s.currentBatch = s.currentBatch.filter(t => t !== tracking);
  
  saveLocal(); refreshUI(); renderManageList(); 

  try {
    const token = await getToken();
    if (token) {
      await fetch('/api/trackings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ tracking_number: tracking })
      });
    }
  } catch(e) { console.error('Failed to delete from server', e); }

  await pushToServer();
}

export async function updateTracking(oldTrk, newTrk) {
  if (!oldTrk || !newTrk || oldTrk === newTrk) return;
  const active = getActive(); 
  if (active.all.includes(newTrk)) { alert('Tracking exists.'); return; }
  
  const idx = active.all.indexOf(oldTrk); 
  if (idx !== -1) active.all[idx] = newTrk;
  
  if (active.used[oldTrk]) { 
    active.used[newTrk] = true; 
    delete active.used[oldTrk]; 
  }
  
  const histIdx = active.history.indexOf(oldTrk); 
  if (histIdx !== -1) active.history[histIdx] = newTrk;
  
  const batchIdx = active.currentBatch.indexOf(oldTrk); 
  if (batchIdx !== -1) active.currentBatch[batchIdx] = newTrk;
  
  saveLocal(); refreshUI(); renderManageList(); await pushToServer();
}

function addToSeries(trk) {
  if (trk.length < 4) return false;
  const prefix = trk.slice(0, 4);
  if (!state.series[prefix]) state.series[prefix] = { all: [], used: {}, history: [], currentBatch: [] };
  
  const s = state.series[prefix]; 
  const usedSet = new Set([...Object.keys(s.used), ...s.history]);
  
  if (!s.all.includes(trk) && !usedSet.has(trk)) { 
    s.all.push(trk); 
    return true; 
  }
  return false;
}

export async function addManualTrackings(text) {
  const lines = text.split(/[\s,]+/).map(l => l.replace(/[^a-zA-Z0-9]/g, '').trim()).filter(Boolean);
  let added = 0, skipped = 0;
  
  for (const trk of lines) { 
    if (trk.length >= 5) { 
      if (addToSeries(trk)) added++; 
      else skipped++; 
    } 
  }
  
  if (added > 0) {
    saveLocal(); renderSeriesDropdown(); refreshUI(); renderManageList(); await pushToServer();
    return { success: true, added, skipped };
  }
  return { success: false, added: 0, skipped };
}

export async function removeUsed() {
  const active = getActive();
  if (!confirm(`Move all USED tracking numbers from "${state.activeSeries}" to History?`)) return;
  
  const usedTrackings = active.all.filter(trk => active.used[trk]);
  
  usedTrackings.forEach(trk => {
    if (!active.history.includes(trk)) {
      active.history.push(trk);
    }
  });
  
  active.all = active.all.filter(trk => !active.used[trk]); 
  active.used = {};
  
  saveLocal(); refreshUI(); renderManageList(); await pushToServer();
}

export async function resetUsage() {
  const active = getActive();
  if (!confirm(`Mark ALL tracking numbers in this series as UNUSED?`)) return;
  active.used = {};
  saveLocal(); refreshUI(); renderManageList(); await pushToServer();
}

export async function parseTrackingFile(file) {
  const buf = await file.arrayBuffer(); const wb = XLSX.read(buf, { type: 'array' });
  if (!wb.SheetNames.length) throw new Error('No sheets in file');
  const sheet = wb.Sheets[wb.SheetNames[0]]; const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (rows.length === 0) throw new Error('File is empty');
  const headers = (rows[0] || []).map(h => String(h || '').trim()); const numCols = Math.max(...rows.map(r => r.length)); const columns = [];
  for (let c = 0; c < numCols; c++) {
    const colData = []; let sample = '';
    for (let r = 0; r < rows.length; r++) {
      const val = String(rows[r][c] || '').replace(/[^a-zA-Z0-9]/g, '').trim();
      if (val.length >= 5) { if (!sample) sample = val.slice(0, 4); colData.push(val); }
    }
    if (colData.length > 0) columns.push({ index: c, name: headers[c] || `Column ${c + 1}`, sample, data: colData });
  }
  if (columns.length === 0) throw new Error('No valid tracking numbers found.');
  return { columns, fileName: file.name };
}

export async function processImportedColumn(numbers, fileName) {
  let added = 0, skipped = 0;
  for (const trk of numbers) { if (addToSeries(trk)) added++; else skipped++; }
  state.fileName = fileName || '';
  saveLocal(); renderSeriesDropdown(); refreshUI(); renderManageList(); await pushToServer(); 
  if (skipped > 0) alert(`Added ${added} trackings.\nSkipped ${skipped} already used or in history.`);
  else alert(`Added ${added} trackings.`);
}

export function renderSeriesDropdown() {
  const sel = $('#trackingSeriesSelect'); 
  const wrap = $('#trackingSeriesTopWrap'); 
  if (!sel || !wrap) return;
  const keys = Object.keys(state.series).sort();
  
  if (keys.length === 0) { wrap.style.display = 'none'; sel.innerHTML = ''; return; }
  
  wrap.style.display = 'flex';
  if (!state.activeSeries || !state.series[state.activeSeries]) state.activeSeries = keys[0];
  sel.innerHTML = keys.map(k => `<option value="${k}" ${k === state.activeSeries ? 'selected' : ''}>${k}</option>`).join('');
}

function getAllHistory() {
  const allHist = [];
  Object.keys(state.series).forEach(prefix => { 
    if (state.series[prefix].history) {
      state.series[prefix].history.forEach(trk => allHist.push({ trk, prefix }));
    }
  });
  return allHist;
}

export function refreshUI() {
  const stats = getStats(); 
  const globalHist = getAllHistory();
  
  if ($('#tpsUsed')) $('#tpsUsed').textContent = stats.used;
  if ($('#tpsAvailable')) $('#tpsAvailable').textContent = stats.available;
  if ($('#trackingPoolProgress')) { 
    const pct = stats.total > 0 ? Math.round((stats.used / stats.total) * 100) : 0; 
    $('#trackingPoolProgress').style.width = pct + '%'; 
  }
  if ($('#trackingPoolManage')) $('#trackingPoolManage').disabled = (stats.total === 0 && globalHist.length === 0);
  if ($('#trackingPoolReset')) $('#trackingPoolReset').disabled = stats.used === 0;
  if ($('#trackingUndoBatch')) $('#trackingUndoBatch').disabled = getActive().currentBatch.length === 0;

  if ($('#trackingPanelCount')) {
    $('#trackingPanelCount').textContent = `${stats.available} Available / ${stats.total} Total`;
  }
}

export function renderManageList() {
  const wrap = $('#trackingManageList'); if (!wrap) return;
  const search = ($('#trackingSearchInput')?.value || '').toLowerCase(); const active = getActive();
  
  if (currentView === 'history') {
    $('#trackingSearchWrap').style.display = 'block'; 
    const globalHist = getAllHistory().filter(h => h.trk.toLowerCase().includes(search));
    if (globalHist.length === 0) { wrap.innerHTML = '<div class="hint" style="text-align:center; padding:20px;">No history found.</div>'; return; }
    wrap.innerHTML = '';
    globalHist.reverse().forEach(item => {
      const row = document.createElement('div'); row.className = 'tracking-row';
      row.innerHTML = `<div><div class="tracking-num" style="font-weight:bold;">${escapeHtml(item.trk)}</div><div class="hint" style="font-size:0.7rem;">Series: ${item.prefix}</div></div>`;
      const rightSide = document.createElement('div'); rightSide.style.cssText = 'display:flex; gap:6px;';
      const delBtn = document.createElement('button'); delBtn.className = 'btn btn-soft btn-sm'; delBtn.style.color = 'var(--rose)';
      delBtn.innerHTML = '<i class="fas fa-trash-can"></i>';
      delBtn.onclick = () => { 
        if(confirm('Permanently delete this tracking from history?')) { 
          state.series[item.prefix].history = state.series[item.prefix].history.filter(t => t !== item.trk); 
          saveLocal(); renderManageList(); pushToServer(); 
        } 
      };
      rightSide.appendChild(delBtn); row.appendChild(rightSide); wrap.appendChild(row);
    });
    return;
  }

  $('#trackingSearchWrap').style.display = 'block';
  if (active.all.length === 0) { wrap.innerHTML = '<div class="empty-state" style="height:100px;"><i class="fas fa-inbox"></i><div>No trackings in active pool</div></div>'; return; }
  const filtered = active.all.filter(t => t.toLowerCase().includes(search));
  if (filtered.length === 0) { wrap.innerHTML = '<div class="hint" style="text-align:center;">No matches.</div>'; return; }
  wrap.innerHTML = '';
  filtered.forEach(t => {
    const isUsed = !!active.used[t]; const row = document.createElement('div'); row.className = 'tracking-row';
    row.innerHTML = `<span class="tracking-num">${t}</span>`;
    const rightSide = document.createElement('div'); rightSide.style.cssText = 'display:flex; gap:6px;';
    if (isUsed) rightSide.innerHTML = '<span class="tracking-status used">Used</span>'; else rightSide.innerHTML = '<span class="tracking-status avail">Available</span>';
    
    const editBtn = document.createElement('button'); editBtn.className = 'btn btn-soft btn-sm'; editBtn.innerHTML = '<i class="fas fa-pen"></i>';
    editBtn.onclick = () => { const nt = prompt('Edit:', t); if (nt) updateTracking(t, nt.trim()); };
    const delBtn = document.createElement('button'); delBtn.className = 'btn btn-soft btn-sm'; delBtn.style.color = 'var(--rose)'; delBtn.innerHTML = '<i class="fas fa-trash"></i>';
    delBtn.onclick = () => deleteTracking(t);
    rightSide.appendChild(editBtn); rightSide.appendChild(delBtn); row.appendChild(rightSide); wrap.appendChild(row);
  });
}

// --- GLOBAL FUNCTION (Moved outside so openTrackingPanel can see it) ---
function updateTabStyle() {
  const tabActive = document.getElementById('tabActiveTrackings'); 
  const tabHistory = document.getElementById('tabHistoryTrackings');
  if (!tabActive || !tabHistory) return;
  
  if (currentView === 'active') { 
    tabActive.style.borderBottom = '2px solid var(--primary)'; 
    tabActive.style.color = 'var(--primary)'; 
    tabHistory.style.borderBottom = 'none'; 
    tabHistory.style.color = 'inherit'; 
  } else { 
    tabHistory.style.borderBottom = '2px solid var(--primary)'; 
    tabHistory.style.color = 'var(--primary)'; 
    tabActive.style.borderBottom = 'none'; 
    tabActive.style.color = 'inherit'; 
  }
}

export function openTrackingPanel() {
  document.getElementById('fillChatSidebar').style.display = 'none';
  document.getElementById('trackingPanel').style.display = 'flex';
  
  const searchInput = document.getElementById('trackingSearchInput');
  if (searchInput) searchInput.value = '';
  currentView = 'active'; 
  updateTabStyle(); 
  renderManageList(); 
}

export async function initTrackingPool() {
  loadState(); await syncWithServer(); renderSeriesDropdown(); refreshUI();
  
  const upload = document.getElementById('trackingExcelUpload');
  const modalUpload = document.getElementById('modalTrackingUpload');
  const seriesSelect = document.getElementById('trackingSeriesSelect');

  $('#btnAddManualTracking')?.addEventListener('click', async () => { 
    const text = $('#manualTrackingInput')?.value || ''; 
    if (text.trim()) { await addManualTrackings(text); $('#manualTrackingInput').value = ''; } 
  });

  const handleUpload = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { 
      const { columns, fileName } = await parseTrackingFile(file); 
      await processImportedColumn(columns[0].data, fileName); 
    } catch (err) { alert(err.message); }
    e.target.value = '';
  };

  if (upload) upload.addEventListener('change', handleUpload);
  if (modalUpload) modalUpload.addEventListener('change', handleUpload);

  if (seriesSelect) {
    seriesSelect.addEventListener('change', async (e) => { 
      state.activeSeries = e.target.value; 
      saveLocal(); 
      refreshUI(); 
      renderManageList(); 
      
      const { refreshFillUI } = await import('./fill-flow.js');
      if (refreshFillUI) refreshFillUI();
    });
  }

  document.getElementById('trackingPoolReset')?.addEventListener('click', removeUsed);
  document.getElementById('modalTrackingRemoveUsed')?.addEventListener('click', removeUsed);
  document.getElementById('modalTrackingMarkUnused')?.addEventListener('click', resetUsage);
  document.getElementById('trackingUndoBatch')?.addEventListener('click', undoCurrentBatch);
  
  document.getElementById('closeTrackingPanelBtn')?.addEventListener('click', () => {
    document.getElementById('trackingPanel').style.display = 'none';
    document.getElementById('fillChatSidebar').style.display = 'flex';
  });

  document.addEventListener('open-tracking-panel', openTrackingPanel);

  document.getElementById('tabActiveTrackings')?.addEventListener('click', () => { 
    currentView = 'active'; updateTabStyle(); renderManageList(); 
  });
  
  document.getElementById('tabHistoryTrackings')?.addEventListener('click', () => { 
    currentView = 'history'; updateTabStyle(); renderManageList(); 
  });

  const searchInput = document.getElementById('trackingSearchInput');
  if (searchInput) searchInput.addEventListener('input', renderManageList);
}