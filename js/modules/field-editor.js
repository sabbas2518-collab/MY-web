import { state } from '../core/state.js';
import { emit, EVENTS } from '../core/events.js';
import { $, escapeHtml } from '../utils/dom.js';

let editingFieldId = null;
let livePreviewTimeout = null;
let dateFormatUnlocked = false;

// Pro Features State
let clipboardField = null;
let historyStack = [];
let historyIndex = -1;
let isRestoringHistory = false;

const PT_PER_MM = 72 / 25.4;
const MM_PER_PT = 25.4 / 72;

const SPECIAL_COLUMNS = [
  '__TRACKING__', '__TRACKING_RAW__', '__TRACKING_FORMATTED__',
  '__SERIAL__', '__ZONE__', '__LABEL_ID__', '__COST__', '__PDF_LINK__',
  '__BARCODE__', '__QR__', '__PDF417__', '__ROUTING__',
  '__ROW_NUMBER__', '__TOTAL_ROWS__'
];

function setVal(sel, v)   { const el = $(sel); if (el) el.value = v; }
function setText(sel, v)  { const el = $(sel); if (el) el.textContent = v; }
function setChecked(sel, v) { const el = $(sel); if (el) el.checked = !!v; }
function getVal(sel, fb = '')   { const el = $(sel); return el ? el.value : fb; }
function getChecked(sel)  { const el = $(sel); return el ? !!el.checked : false; }
function toggleClass(sel, cls, add) {
  const el = $(sel); if (!el) return;
  if (add) el.classList.remove(cls); else el.classList.add(cls);
}

const ptToMm = pt => pt * MM_PER_PT;
const mmToPt = mm => mm * PT_PER_MM;

function triggerLiveUpdate() {
  clearTimeout(livePreviewTimeout);
  livePreviewTimeout = setTimeout(() => {
    saveFieldFromModal(true);
  }, 200);
}

// --- HISTORY STACK (UNDO / REDO) ---
function pushHistory() {
  if (isRestoringHistory) return;
  historyStack = historyStack.slice(0, historyIndex + 1);
  historyStack.push(JSON.stringify(state.map.fields));
  historyIndex = historyStack.length - 1;
  updateUndoRedoButtons();
}

function undo() {
  if (historyIndex > 0) {
    historyIndex--;
    isRestoringHistory = true;
    state.map.fields = JSON.parse(historyStack[historyIndex]);
    renderAllFields();
    isRestoringHistory = false;
    updateUndoRedoButtons();
  }
}

function redo() {
  if (historyIndex < historyStack.length - 1) {
    historyIndex++;
    isRestoringHistory = true;
    state.map.fields = JSON.parse(historyStack[historyIndex]);
    renderAllFields();
    isRestoringHistory = false;
    updateUndoRedoButtons();
  }
}

function updateUndoRedoButtons() {
  const undoBtn = $('#undoBtn');
  const redoBtn = $('#redoBtn');
  if (undoBtn) undoBtn.disabled = historyIndex <= 0;
  if (redoBtn) redoBtn.disabled = historyIndex >= historyStack.length - 1;
}

// --- COLUMNS & UI ---
function gatherAvailableColumns() {
  const set = new Set();
  (state.map?.availableColumns || []).forEach(c => set.add(c));
  (state.map?.excelSources || []).forEach(s => (s.columns || []).forEach(c => set.add(c)));
  (state.fill?.mergedColumns || []).forEach(c => set.add(c));
  (state.fill?.excelSources || []).forEach(s => (s.columns || []).forEach(c => set.add(c)));
  (state.map?.fields || []).forEach(f => (f.columns || []).forEach(c => set.add(c)));
  SPECIAL_COLUMNS.forEach(c => set.add(c));
  return Array.from(set).filter(Boolean).sort();
}

function refreshColumnSuggestions() {
  const all = gatherAvailableColumns();
  const picker = $('#fmColumnPicker');
  if (picker) {
    const current = picker.value;
    picker.innerHTML = '<option value="">+ Add column…</option>' + 
      '<option value="__NEWLINE__" style="font-weight:bold; color:#6366f1;">--- Line Break (New Line) ---</option>' +
      all.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (current && all.includes(current)) picker.value = current;
  }
  const hint = all.length ? `${all.length} column(s): ${all.join(', ')}` : 'No columns yet.';
  document.querySelectorAll('.fm-col-hint').forEach(el => { el.textContent = hint; });
}

export function renderAllFields() {
  const overlay = $('#fieldsOverlay');
  if (!overlay) return;
  overlay.innerHTML = '';

  const m = state.map;
  const fieldsOnPage = m.fields.filter(f => f.page === m.currentPage);
  fieldsOnPage.forEach(f => overlay.appendChild(createFieldElement(f)));

  renderFieldsSidebar();
  renderFieldQuickSelect();

  const saveBtn = $('#saveTemplateBtn');
  if (saveBtn) saveBtn.disabled = m.fields.length === 0;

  emit(EVENTS.FIELDS_CHANGED, { fields: m.fields });
}

function createFieldElement(f) {
  const wrap = $('#mapCanvasWrap');
  if (!wrap) return document.createElement('div');
  const H = wrap.clientHeight;
  const scale = state.map.scale;

  const screenX = f.x * scale;
  const screenY = H - (f.y + f.h) * scale;
  const screenW = f.w * scale;
  const screenH = f.h * scale;

  const el = document.createElement('div');
  let cls = 'field-box';
  if (f.type === 'created-date') cls += ' field-created-date';
  if (f.type === 'image') cls += ' field-image';
  if (f.type === 'barcode') cls += ' field-barcode';
  if (f.type === 'qr') cls += ' field-qr';
  if (f.type === 'pdf417') cls += ' field-pdf417';
  
  el.className = cls + (f.id === state.map.selectedFieldId ? ' selected' : '');
  el.dataset.id = f.id;
  el.style.left = screenX + 'px';
  el.style.top = screenY + 'px';
  el.style.width = screenW + 'px';
  el.style.height = screenH + 'px';
  el.style.fontSize = Math.max(9, Math.min(14, f.fontSize * scale * 0.75)) + 'px';
  el.style.fontWeight = f.bold ? '700' : '600';
  if (f.italic) el.style.fontStyle = 'italic';
  el.textContent = shortLabel(f);
  el.title = fullLabel(f);

  if (f.type === 'image' && f.imageData) {
    el.style.backgroundImage = `url(${f.imageData})`;
    el.style.backgroundSize = 'contain';
    el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundPosition = 'center';
    el.style.color = 'transparent';
    el.textContent = f.name || 'image';
    el.style.textShadow = '0 0 4px rgba(255,255,255,.9)';
  }

  const handle = document.createElement('div');
  handle.className = 'resize-handle';
  el.appendChild(handle);

  el.addEventListener('mousedown', (e) => {
    if (e.target === handle) return;
    e.stopPropagation();
    
    const wasSelected = state.map.selectedFieldId === f.id;
    state.map.selectedFieldId = f.id;
    
    document.querySelectorAll('.field-box').forEach(box => box.classList.remove('selected'));
    el.classList.add('selected');
    renderFieldsSidebar(); 
    renderFieldQuickSelect();
    openPropertiesPanel(f.id);

    const sx = e.clientX, sy = e.clientY;
    const sl = parseFloat(el.style.left), st = parseFloat(el.style.top);
    let moved = false;

    const mv = (ev) => {
      moved = true;
      let newLeft = sl + ev.clientX - sx;
      let newTop  = st + ev.clientY - sy;

      const gridMm = parseFloat(document.getElementById('gridSizeSelect')?.value || '0');
      if (gridMm > 0 && document.getElementById('gridSnapToggle')?.checked) {
        const gridPx = gridMm * PT_PER_MM * scale;
        newLeft = Math.round(newLeft / gridPx) * gridPx;
        newTop  = Math.round(newTop  / gridPx) * gridPx;
      }

      el.style.left = newLeft + 'px';
      el.style.top  = newTop + 'px';
      showGuides(el, f, H);
    };
    const up = () => {
      document.removeEventListener('mousemove', mv);
      document.removeEventListener('mouseup', up);
      clearGuides();
      
      if (moved) {
        f.x = parseFloat(el.style.left) / scale;
        f.y = (H - parseFloat(el.style.top) - screenH) / scale;
        pushHistory();
      }
      
      if (editingFieldId === f.id) {
        setVal('#fmX', ptToMm(f.x).toFixed(1));
        setVal('#fmY', ptToMm(f.y).toFixed(1));
      }
    };
    document.addEventListener('mousemove', mv);
    document.addEventListener('mouseup', up);
  });

  handle.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    const sw = parseFloat(el.style.width), sh = parseFloat(el.style.height);
    
    const mv = (ev) => {
      let newW = Math.max(20, sw + ev.clientX - sx);
      let newH = Math.max(14, sh + ev.clientY - sy);

      const gridMm = parseFloat(document.getElementById('gridSizeSelect')?.value || '0');
      if (gridMm > 0 && document.getElementById('gridSnapToggle')?.checked) {
        const gridPx = gridMm * PT_PER_MM * scale;
        newW = Math.round(newW / gridPx) * gridPx;
        newH = Math.round(newH / gridPx) * gridPx;
      }

      el.style.width  = newW + 'px';
      el.style.height = newH + 'px';
    };
    const up = () => {
      document.removeEventListener('mousemove', mv);
      document.removeEventListener('mouseup', up);
      f.w = parseFloat(el.style.width) / scale;
      f.h = parseFloat(el.style.height) / scale;
      pushHistory();
      
      if (editingFieldId === f.id) {
        setVal('#fmWidthMm', ptToMm(f.w).toFixed(1));
        setVal('#fmHeightMm', ptToMm(f.h).toFixed(1));
      }
    };
    document.addEventListener('mousemove', mv);
    document.addEventListener('mouseup', up);
  });

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    state.map.selectedFieldId = f.id;
    document.querySelectorAll('.field-box').forEach(box => box.classList.remove('selected'));
    el.classList.add('selected');
    renderFieldsSidebar(); 
    renderFieldQuickSelect();
    openPropertiesPanel(f.id);
  });
  
  el.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    openPropertiesPanel(f.id);
  });

  return el;
}

function showGuides(activeEl, activeField, wrapHeight) {
  clearGuides();
  const overlay = document.getElementById('fieldsOverlay');
  const tol = 5;

  const aLeft = parseFloat(activeEl.style.left);
  const aTop = parseFloat(activeEl.style.top);
  const aRight = aLeft + parseFloat(activeEl.style.width);
  const aBottom = aTop + parseFloat(activeEl.style.height);

  state.map.fields.forEach(other => {
    if (other.id === activeField.id || other.page !== activeField.page) return;
    
    const oLeft = other.x * state.map.scale;
    const oTop = wrapHeight - (other.y + other.h) * state.map.scale;
    const oRight = oLeft + other.w * state.map.scale;
    const oBottom = oTop + other.h * state.map.scale;

    if (Math.abs(aLeft - oLeft) < tol) createGuide('v', oLeft);
    if (Math.abs(aRight - oRight) < tol) createGuide('v', oRight);
    if (Math.abs(aTop - oTop) < tol) createGuide('h', oTop);
    if (Math.abs(aBottom - oBottom) < tol) createGuide('h', oBottom);
  });
}

function createGuide(type, pos) {
  const line = document.createElement('div');
  line.className = `align-guide align-guide-${type}`;
  if (type === 'v') line.style.left = pos + 'px';
  if (type === 'h') line.style.top = pos + 'px';
  document.getElementById('fieldsOverlay').appendChild(line);
}

function clearGuides() {
  document.querySelectorAll('.align-guide').forEach(el => el.remove());
}

function shortLabel(f) {
  if (f.type === 'created-date') return `🕒 ${f.name}`;
  if (f.type === 'image') return `🖼️ ${f.name}`;
  if (f.type === 'barcode') return `📊 ${f.name}`;
  if (f.type === 'qr') return `🔳 ${f.name}`;
  if (f.type === 'pdf417') return `📋 ${f.name}`;
  return `📝 ${f.name}`;
}

function fullLabel(f) {
  const bits = [];
  if (f.type === 'created-date') bits.push(`date ${f.dateFormat || ''}`);
  else if (f.type === 'image') bits.push(f.imageData ? 'image loaded' : 'no image');
  else if (f.type === 'barcode' || f.type === 'qr') bits.push(`ZIP: ${f.zipColumn || 'auto'}`);
  else if (f.type === 'pdf417') bits.push('auto PDF417');
  else bits.push((f.columns || []).join(' + ') || 'no columns');

  if (f.bold) bits.push('bold');
  if (f.italic) bits.push('italic');
  if (f.underline) bits.push('underline');
  if (f.stripComma) bits.push('no-commas');
  if (f.onlyDigits) bits.push('digits');
  
  bits.push(`${ptToMm(f.w).toFixed(1)}×${ptToMm(f.h).toFixed(1)}mm`);
  return `${f.name} · ${bits.join(' · ')}`;
}

export function addFieldAtScreenPosition(wrap, screenX, screenY) {
  const scale = state.map.scale;
  const pdfX = screenX / scale;
  const pdfY = (wrap.clientHeight - screenY) / scale - 14;

  state.map.fieldCounter++;
  const f = {
    id: 'f' + Date.now(), name: 'field_' + state.map.fieldCounter,
    page: state.map.currentPage, x: pdfX, y: pdfY, w: mmToPt(50), h: mmToPt(6),
    fontSize: 11, bold: false, italic: false, underline: false, type: 'text', align: 'left',
    columns: [], prefix: '', suffix: '', stripComma: false, onlyDigits: false,
    dateFormat: 'DD/MM/YYYY', dateFormatLocked: false,
    imageData: null, imageFormat: 'png', imageName: '', routingSource: '', zipColumn: '', zipLength: 5
  };
  state.map.fields.push(f);
  state.map.selectedFieldId = f.id;
  renderAllFields();
  openPropertiesPanel(f.id);
  pushHistory();
}

export function duplicateField(fieldId) {
  const f = state.map.fields.find(x => x.id === fieldId);
  if (!f) return;
  state.map.fieldCounter++;
  const clone = { ...f, id: 'f' + Date.now(), name: f.name + '_copy', x: f.x + 10, y: f.y - 10 };
  state.map.fields.push(clone);
  state.map.selectedFieldId = clone.id;
  renderAllFields();
  openPropertiesPanel(clone.id);
  pushHistory();
}

export function attachKeyboardControls() {
  $('#undoBtn')?.addEventListener('click', undo);
  $('#redoBtn')?.addEventListener('click', redo);

  document.addEventListener('keydown', (e) => {
    if (!$('#panel-map')?.classList.contains('active')) return;
    if (['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)) return;
    if (document.getElementById('propertiesPanel').style.display === 'flex' && e.key !== 'Escape') return;

    // Undo / Redo Global
    if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }

    // Copy / Paste
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      const id = state.map.selectedFieldId;
      if (id) { clipboardField = JSON.parse(JSON.stringify(state.map.fields.find(x => x.id === id))); }
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'v') {
      if (clipboardField) {
        state.map.fieldCounter++;
        const clone = { ...clipboardField, id: 'f' + Date.now(), name: clipboardField.name + '_copy', x: clipboardField.x + 15, y: clipboardField.y - 15 };
        state.map.fields.push(clone);
        state.map.selectedFieldId = clone.id;
        renderAllFields();
        openPropertiesPanel(clone.id);
        pushHistory();
      }
      return;
    }

    const id = state.map.selectedFieldId;
    if (!id) return;
    const f = state.map.fields.find(x => x.id === id);
    if (!f) return;

    const k = e.key;
    const mult = (e.shiftKey || e.ctrlKey) ? 10 : 1;

    if (k === 'Escape') {
      closePropertiesPanel();
    }

    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      state.map.fields = state.map.fields.filter(x => x.id !== id);
      state.map.selectedFieldId = null;
      renderAllFields();
      pushHistory();
      return;
    }
    if (e.altKey && k.startsWith('Arrow')) {
      e.preventDefault();
      if (k === 'ArrowUp')   f.fontSize = Math.min(72, f.fontSize + 0.5);
      if (k === 'ArrowDown') f.fontSize = Math.max(4,  f.fontSize - 0.5);
      renderAllFields(); return;
    }
    if (e.ctrlKey && !e.shiftKey && !e.altKey && k.startsWith('Arrow')) {
      e.preventDefault();
      if (k === 'ArrowRight') f.w += 5 * mult;
      if (k === 'ArrowLeft')  f.w = Math.max(10, f.w - 5 * mult);
      if (k === 'ArrowDown')  f.h += 2 * mult;
      if (k === 'ArrowUp')    f.h = Math.max(8, f.h - 2 * mult);
      renderAllFields(); return;
    }
    if (k.startsWith('Arrow')) {
      e.preventDefault();
      if (k === 'ArrowUp')    f.y += mult;
      if (k === 'ArrowDown')  f.y -= mult;
      if (k === 'ArrowLeft')  f.x -= mult;
      if (k === 'ArrowRight') f.x += mult;
      renderAllFields();
    }
  });
}

function renderFieldsSidebar() {
  const list = $('#fieldsList');
  if (!list) return;
  const fieldsOnPage = state.map.fields.filter(f => f.page === state.map.currentPage);
  const countEl = $('#fieldCount');
  if (countEl) countEl.textContent = fieldsOnPage.length;

  if (fieldsOnPage.length === 0) {
    list.innerHTML = '<div class="hint">No fields yet. Click the PDF to add one.</div>';
    return;
  }

  list.innerHTML = '';
  // Reverse to show top-most (last in array) at the top of the list
  [...fieldsOnPage].reverse().forEach(f => {
    const item = document.createElement('div');
    item.className = 'field-item' + (f.id === state.map.selectedFieldId ? ' selected' : '');
    item.innerHTML = `
      <div class="field-item-head">
        <span class="field-item-label" style="${f.bold ? 'font-weight:800;' : ''}${f.italic ? 'font-style:italic;' : ''}">${escapeHtml(shortLabel(f))}</span>
        <span style="font-size:.7rem; color:#94a3b8; margin-right:6px;">${f.fontSize}pt${f.bold ? ' · B' : ''}</span>
        <button class="icon-btn dup" title="Duplicate"><i class="fas fa-copy"></i></button>
        <button class="icon-btn edit" title="Edit"><i class="fas fa-pen"></i></button>
        <button class="icon-btn del" title="Delete"><i class="fas fa-trash-can"></i></button>
      </div>
      <div class="field-item-sub">${escapeHtml(fullLabel(f))}</div>
    `;
    item.addEventListener('click', () => {
      state.map.selectedFieldId = f.id;
      renderAllFields();
      openPropertiesPanel(f.id);
    });
    item.querySelector('.dup').addEventListener('click', (e) => { e.stopPropagation(); duplicateField(f.id); });
    item.querySelector('.edit').addEventListener('click', (e) => { e.stopPropagation(); openPropertiesPanel(f.id); });
    item.querySelector('.del').addEventListener('click', (e) => {
      e.stopPropagation();
      state.map.fields = state.map.fields.filter(x => x.id !== f.id);
      if (state.map.selectedFieldId === f.id) state.map.selectedFieldId = null;
      renderAllFields();
      pushHistory();
    });
    list.appendChild(item);
  });
}

export function renderFieldQuickSelect() {
  const group = $('#fieldQuickSelectGroup');
  const menu = $('#fieldQuickSelectMenu');
  if (!group || !menu) return;

  const fieldsOnPage = state.map.fields.filter(f => f.page === state.map.currentPage);
  
  if (fieldsOnPage.length === 0) {
    group.style.display = 'none';
    return;
  }
  
  group.style.display = 'inline-flex';
  
  menu.innerHTML = fieldsOnPage.map(f => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px 12px; border-bottom: 1px solid #eee;">
      <span class="fqs-edit" data-id="${f.id}" style="font-size:0.8rem; font-weight:600; cursor:pointer; flex:1;">
         ${escapeHtml(f.name)} <span style="color:#94a3b8; font-weight:400; font-size:0.7rem;">(${f.type})</span>
      </span>
      <div style="display:flex; gap:6px;">
         <button class="fqs-edit" data-id="${f.id}" style="background:none; border:none; cursor:pointer; color:#6366f1;" title="Edit"><i class="fas fa-pen"></i></button>
         <button class="fqs-del" data-id="${f.id}" style="background:none; border:none; cursor:pointer; color:#e11d48;" title="Delete"><i class="fas fa-trash"></i></button>
      </div>
    </div>
  `).join('');

  menu.querySelectorAll('.fqs-edit').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = el.dataset.id;
      state.map.selectedFieldId = id;
      renderAllFields();
      openPropertiesPanel(id);
      menu.style.display = 'none';
    });
  });

  menu.querySelectorAll('.fqs-del').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = el.dataset.id;
      if (!confirm('Delete this field?')) return;
      state.map.fields = state.map.fields.filter(x => x.id !== id);
      if (state.map.selectedFieldId === id) state.map.selectedFieldId = null;
      renderAllFields();
      pushHistory();
    });
  });
}

export function initFieldQuickSelect() {
  const btn = $('#fieldQuickSelectBtn');
  const menu = $('#fieldQuickSelectMenu');
  
  if (btn && menu) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
    });
    
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#fieldQuickSelectGroup')) {
        menu.style.display = 'none';
      }
    });
  }
}

export function openPropertiesPanel(fieldId) {
  const f = state.map.fields.find(x => x.id === fieldId);
  if (!f) return;

  editingFieldId = fieldId;
  window.__editingFieldId = fieldId;
  dateFormatUnlocked = false;

  document.getElementById('mapChatSidebar').style.display = 'none';
  document.getElementById('propertiesPanel').style.display = 'flex';

  setText('#propFieldType', f.type.toUpperCase());
  setVal('#fmName', f.name || '');
  setVal('#fmType', f.type || 'text');
  setVal('#fmAlign', f.align || 'left');
  setFontSize(f.fontSize || 11);
  
  setVal('#fmX', ptToMm(f.x).toFixed(1));
  setVal('#fmY', ptToMm(f.y).toFixed(1));
  setVal('#fmWidthMm', ptToMm(f.w).toFixed(1));
  setVal('#fmHeightMm', ptToMm(f.h).toFixed(1));

  setChecked('#fmBold', !!f.bold);
  setChecked('#fmItalic', !!f.italic);
  setChecked('#fmUnderline', !!f.underline);

  setVal('#fmColumns', (f.columns || []).join(', '));
  setVal('#fmPrefix', f.prefix || '');
  setVal('#fmSuffix', f.suffix || '');
  setChecked('#fmStripComma', f.stripComma);
  setChecked('#fmOnlyDigits', f.onlyDigits);

  updateImagePreview(f);
  refreshColumnSuggestions();
  updateModalSections();
}

export function closePropertiesPanel() {
  document.getElementById('propertiesPanel').style.display = 'none';
  document.getElementById('mapChatSidebar').style.display = 'flex';
  
  if (editingFieldId) {
    state.map.selectedFieldId = null;
    renderAllFields();
  }
  
  editingFieldId = null;
  window.__editingFieldId = null;
  dateFormatUnlocked = false;
}

function setFontSize(value) {
  const v = Math.max(4, Math.min(72, Number(value) || 11));
  const number = $('#fmFontSize');
  if (number) number.value = v;
}

function updateModalSections() {
  const type = getVal('#fmType', 'text');

  document.querySelectorAll('.fm-section').forEach(s => s.classList.add('hidden'));

  toggleClass('#fmSectionName', 'hidden', true);
  toggleClass('#fmSectionGeometry', 'hidden', true);

  if (type === 'text') {
    toggleClass('#fmSectionText', 'hidden', true);
    toggleClass('#fmSectionAffix', 'hidden', true);
  }
  if (type === 'created-date') {
    toggleClass('#fmSectionDate', 'hidden', true);
    toggleClass('#fmSectionAffix', 'hidden', true);
  }
  if (type === 'image') {
    toggleClass('#fmSectionImage', 'hidden', true);
    toggleClass('#fmSectionText', 'hidden', true);
  }
  if (type === 'barcode' || type === 'qr') {
    toggleClass('#fmSectionText', 'hidden', true);
    toggleClass('#fmSectionZip', 'hidden', true); 
  }
  if (type === 'pdf417') {
    toggleClass('#fmSectionRouting', 'hidden', true);
    toggleClass('#fmSectionText', 'hidden', true);
  }
}

function updateImagePreview(f) {
  const wrap = $('#fmImagePreviewWrap');
  const img = $('#fmImagePreview');
  if (!wrap || !img) return;
  if (f.imageData) {
    img.src = f.imageData;
    wrap.style.display = 'flex';
  } else {
    wrap.style.display = 'none';
    img.removeAttribute('src');
  }
}

function saveFieldFromModal(silent = false) {
  const f = state.map.fields.find(x => x.id === editingFieldId);
  if (!f) return;

  f.name = (getVal('#fmName') || f.name).trim();
  f.type = getVal('#fmType', 'text');
  f.align = getVal('#fmAlign', 'left');
  f.fontSize = parseFloat(getVal('#fmFontSize', '11')) || 11;

  const xMm = parseFloat(getVal('#fmX', ''));
  const yMm = parseFloat(getVal('#fmY', ''));
  if (!isNaN(xMm)) f.x = mmToPt(xMm);
  if (!isNaN(yMm)) f.y = mmToPt(yMm);

  const wMm = parseFloat(getVal('#fmWidthMm', ''));
  const hMm = parseFloat(getVal('#fmHeightMm', ''));
  if (!isNaN(wMm) && wMm > 0) f.w = mmToPt(wMm);
  if (!isNaN(hMm) && hMm > 0) f.h = mmToPt(hMm);

  f.bold = getChecked('#fmBold');
  f.italic = getChecked('#fmItalic');
  f.underline = getChecked('#fmUnderline');

  const colsRaw = getVal('#fmColumns', '');
  f.columns = colsRaw.split(',').map(s => s.trim()).filter(Boolean);

  f.prefix = getVal('#fmPrefix', '');
  f.suffix = getVal('#fmSuffix', '');
  f.stripComma = getChecked('#fmStripComma');
  f.onlyDigits = getChecked('#fmOnlyDigits');

  if (!silent) {
    closePropertiesPanel();
    pushHistory();
  }
  renderAllFields();
}

function initFieldPanel() {
  document.getElementById('closePropertiesBtn')?.addEventListener('click', closePropertiesPanel);

  document.getElementById('propertiesPanel').addEventListener('input', (e) => {
    if (e.target.id === 'fmColumnPicker' || e.target.id === 'fmSizePreset') return;
    triggerLiveUpdate();
  });

  document.querySelector('#fmType')?.addEventListener('change', () => {
    updateModalSections();
    triggerLiveUpdate();
  });

  $('#fmSizePreset')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val) return;
    const [w, h] = val.split(',');
    setVal('#fmWidthMm', w);
    setVal('#fmHeightMm', h);
    triggerLiveUpdate();
    e.target.value = ''; // reset
  });

  // Z-ORDER LOGIC
  $('#fmBringFront')?.addEventListener('click', () => {
    const idx = state.map.fields.findIndex(x => x.id === editingFieldId);
    if (idx > -1) {
      const [f] = state.map.fields.splice(idx, 1);
      state.map.fields.push(f);
      renderAllFields();
      pushHistory();
    }
  });

  $('#fmSendBack')?.addEventListener('click', () => {
    const idx = state.map.fields.findIndex(x => x.id === editingFieldId);
    if (idx > -1) {
      const [f] = state.map.fields.splice(idx, 1);
      state.map.fields.unshift(f);
      renderAllFields();
      pushHistory();
    }
  });

  $('#fmColumnPicker')?.addEventListener('change', (e) => {
    const col = e.target.value;
    if (!col) return;
    const inp = $('#fmColumns');
    if (!inp) return;
    
    const cur = inp.value.split(',').map(s => s.trim()).filter(Boolean);

    if (col === '__NEWLINE__') {
      cur.push('__NEWLINE__');
    } else if (!cur.includes(col)) {
      cur.push(col);
    }
    
    inp.value = cur.join(', ');

    if (col === '__TRACKING__' || col === '__TRACKING_FORMATTED__') {
      const b = $('#fmBold');
      if (b) b.checked = true;
    }

    e.target.value = '';
    inp.focus();
    triggerLiveUpdate();
  });
}

export function initFieldEditor() {
  attachKeyboardControls();
  initFieldPanel();
  initFieldQuickSelect(); 

  document.addEventListener('click', (e) => {
    const wrap = $('#mapCanvasWrap');
    if (!wrap) return;
    if (!wrap.contains(e.target)) return;
    if (e.target.closest('.field-box')) return;

    const rect = wrap.getBoundingClientRect();
    addFieldAtScreenPosition(wrap, e.clientX - rect.left, e.clientY - rect.top);
  });

  document.addEventListener('map-excel-updated', () => {
    refreshColumnSuggestions();
    renderFieldsSidebar();
    renderFieldQuickSelect();
  });

  document.addEventListener('excel-changed-render', () => {
    refreshColumnSuggestions();
  });
}