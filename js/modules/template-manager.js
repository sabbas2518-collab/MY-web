import { state } from '../core/state.js';
import { emit, EVENTS } from '../core/events.js';
import { $, escapeHtml } from '../utils/dom.js';
import { getToken } from '../core/auth.js';

let isUpdatingDropdown = false; 

export async function refreshTemplateRegistry() {
  try {
    const token = await getToken();
    if (!token) return;
    
    const res = await fetch('/api/templates', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    
    if (!res.ok) throw new Error('Failed to fetch templates');
    
    const tpls = await res.json();
    
    state.map.loadedTemplates = tpls.map(t => {
      let fieldsArr = Array.isArray(t.fields) ? t.fields : (t.fields?._array || t.fields?.list || []);
      if (t.fields) {
        fieldsArr._slipHtml = t.fields._slipHtml;
        fieldsArr._manifestHtml = t.fields._manifestHtml;
      }
      return {
        id: t.id, 
        name: t.name, 
        fields: fieldsArr, 
        pages: t.pages || [], 
        pdfBlob: t.pdf_blob, 
        category: t.category || 'Uncategorized', // SAFE: Fallback for old templates
        savedAt: t.updated_at
      };
    });
    
    renderTemplateRegistry();
    const { refreshFillUI } = await import('./fill-flow.js');
    if (refreshFillUI) refreshFillUI();
  } catch (err) {
    console.error(err);
  }
}

function buildRecord(id, name, category) {
  const m = state.map;
  const pdfBase64 = new Promise((res) => { 
    const reader = new FileReader(); 
    reader.onloadend = () => res(reader.result); 
    reader.readAsDataURL(new Blob([m.pdfBytes], { type: 'application/pdf' })); 
  });

  return new Promise(async (resolve) => {
    const pagesInfo = [];
    for (let i = 0; i < m.totalPages; i++) { 
      const p = await m.pdfDoc.getPage(i + 1); 
      const vp = p.getViewport({ scale: 1 }); 
      pagesInfo.push({ width: vp.width, height: vp.height }); 
    }

    const fieldsArray = m.fields.map(f => ({
      name: f.name, page: f.page, x: +f.x.toFixed(2), y: +f.y.toFixed(2), w: +f.w.toFixed(2), h: +f.h.toFixed(2),
      fontSize: f.fontSize || 11, bold: !!f.bold, italic: !!f.italic, rotation: f.rotation || 0, 
      type: f.type || 'text', align: f.align || 'left',
      columns: f.columns || [], prefix: f.prefix || '', suffix: f.suffix || '', dateFormat: f.dateFormat || 'DD/MM/YYYY',
      dateFormatLocked: f.dateFormatLocked !== false, template: f.template || '', condition: f.condition || null,
      isConditional: !!f.isConditional, group: f.group || '', stripComma: !!f.stripComma,
      maxLength: f.maxLength || 0, onlyDigits: !!f.onlyDigits, imageData: f.imageData || null, imageFormat: f.imageFormat || 'png',
      imageName: f.imageName || '', routingSource: f.routingSource || '', zipColumn: f.zipColumn || '', zipLength: f.zipLength || 5,
      borderWidth: f.borderWidth || 0, borderColor: f.borderColor || '#000000', borderRadius: f.borderRadius || 0,
      bgColor: f.bgColor || '#ffffff', bgOpacity: f.bgOpacity || '100', underline: !!f.underline, underlineColor: f.underlineColor || '#000000',
      headerText: f.headerText || '', headerBold: !!f.headerBold, headerItalic: !!f.headerItalic, headerUnderline: !!f.headerUnderline,
      manifestCols: f.manifestCols || 2, manifestMaxItems: f.manifestMaxItems || 10, minLength: f.minLength || 0
    }));

    const fieldsPayload = {
      list: fieldsArray,
      _slipHtml: m.fields._slipHtml || null,
      _manifestHtml: m.fields._manifestHtml || null
    };

    resolve({
      id: id,
      name: name,
      category: category, 
      fields: fieldsPayload,
      pages: pagesInfo, 
      pdfBlob: await pdfBase64
    });
  });
}

export async function saveTemplateAsNew() {
  const m = state.map;
  if (!m.pdfDoc || !m.pdfBytes) { document.dispatchEvent(new CustomEvent('template-error', { detail: { message: 'Load a PDF first.' } })); return; }
  
  const name = prompt('Save template as:', 'template_' + Date.now()); 
  if (!name) return;

  const category = prompt('Enter category (e.g., USPS, UPS, Custom):', 'Default'); 
  if (category === null) return; // SAFE: User clicked cancel

  try {
    document.dispatchEvent(new CustomEvent('template-saving', { detail: { message: `Saving "${name}"...` } }));
    const record = await buildRecord(null, name, category);
    const token = await getToken();

    const res = await fetch('/api/templates', { 
      method: 'POST', 
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }, 
      body: JSON.stringify(record) 
    });
    
    if (!res.ok) throw new Error(await res.text());
    
    await refreshTemplateRegistry();
    state.map.activeTemplateId = name; 
    renderTemplateRegistry(); 
    document.dispatchEvent(new CustomEvent('template-saved', { detail: { message: `Saved "${name}" successfully in category "${category}"!` } })); 
  } catch (err) { 
    document.dispatchEvent(new CustomEvent('template-error', { detail: { message: 'Save failed: ' + err.message } }));
  }
}

export async function updateExistingTemplate() {
  const m = state.map;
  if (!m.pdfDoc || !m.pdfBytes) { document.dispatchEvent(new CustomEvent('template-error', { detail: { message: 'Load a PDF first.' } })); return; }
  
  const existing = m.loadedTemplates.find(t => t.name === m.activeTemplateId || t.id === m.activeTemplateId);
  if (!existing) { document.dispatchEvent(new CustomEvent('template-error', { detail: { message: 'No template selected to update.' } })); return; }

  const category = prompt('Update category (e.g., USPS, UPS, Custom):', existing.category); 
  if (category === null) return; // SAFE: User clicked cancel

  try {
    const name = existing.name;
    document.dispatchEvent(new CustomEvent('template-saving', { detail: { message: `Updating "${name}"...` } }));
    const record = await buildRecord(existing.id, name, category);
    const token = await getToken();

    const res = await fetch('/api/templates', { 
      method: 'POST', 
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }, 
      body: JSON.stringify(record) 
    });
    
    if (!res.ok) throw new Error(await res.text());
    
    await refreshTemplateRegistry();
    document.dispatchEvent(new CustomEvent('template-saved', { detail: { message: `Updated "${name}" successfully!` } })); 
  } catch (err) { 
    document.dispatchEvent(new CustomEvent('template-error', { detail: { message: 'Update failed: ' + err.message } }));
  }
}

export async function removeTemplateFromRegistry(id) {
  if (!confirm('Delete this template?')) return;
  try {
    const tpl = state.map.loadedTemplates.find(t => t.id === id || t.name === id);
    const name = tpl ? tpl.name : id;
    const token = await getToken();

    const res = await fetch(`/api/templates?name=${encodeURIComponent(name)}`, { 
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    
    if (!res.ok) throw new Error(await res.text());
    
    state.map.loadedTemplates = state.map.loadedTemplates.filter(t => t.id !== id && t.name !== name);
    if (state.map.activeTemplateId === id || state.map.activeTemplateId === name) state.map.activeTemplateId = null;
    
    renderTemplateRegistry();
    document.dispatchEvent(new CustomEvent('template-saved', { detail: { message: 'Template deleted.' } }));
  } catch (err) {
    document.dispatchEvent(new CustomEvent('template-error', { detail: { message: 'Delete failed: ' + err.message } }));
  }
}

export async function activateTemplate(id) {
  const tpl = state.map.loadedTemplates.find(t => t.id === id || t.name === id); 
  if (!tpl) return;
  
  state.map.activeTemplateId = tpl.name;
  
  state.map.fields = (tpl.fields || []).map((f, i) => ({
    id: 'f' + (++state.map.fieldCounter), 
    name: f.name || ('field_' + i), page: f.page || 0, x: f.x, y: f.y, w: f.w, h: f.h,
    fontSize: f.fontSize || 11, bold: !!f.bold, italic: !!f.italic, rotation: f.rotation || 0, 
    type: f.type || 'text', align: f.align || 'left',
    columns: f.columns || [], prefix: f.prefix || '', suffix: f.suffix || '', dateFormat: f.dateFormat || 'DD/MM/YYYY',
    dateFormatLocked: f.dateFormatLocked !== false, template: f.template || '', condition: f.condition || null,
    isConditional: !!f.isConditional, group: f.group || '', stripComma: !!f.stripComma,
    maxLength: f.maxLength || 0, onlyDigits: !!f.onlyDigits, imageData: f.imageData || null, imageFormat: f.imageFormat || 'png',
    imageName: f.imageName || '', routingSource: f.routingSource || '', zipColumn: f.zipColumn || '', zipLength: f.zipLength || 5,
    borderWidth: f.borderWidth || 0, borderColor: f.borderColor || '#000000', borderRadius: f.borderRadius || 0,
    bgColor: f.bgColor || '#ffffff', bgOpacity: f.bgOpacity || '100', underline: !!f.underline, underlineColor: f.underlineColor || '#000000',
    headerText: f.headerText || '', headerBold: !!f.headerBold, headerItalic: !!f.headerItalic, headerUnderline: !!f.headerUnderline,
    manifestCols: f.manifestCols || 2, manifestMaxItems: f.manifestMaxItems || 10, minLength: f.minLength || 0
  }));
  
  state.map.fields._slipHtml = tpl.fields?._slipHtml;
  state.map.fields._manifestHtml = tpl.fields?._manifestHtml;

  state.map.selectedFieldId = null;
  renderTemplateRegistry(); 

  if (tpl.pdfBlob) {
    try {
      const b64 = tpl.pdfBlob.split(',')[1]; 
      const binary = atob(b64); 
      const bytes = new Uint8Array(binary.length); 
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); 
      
      state.map.pdfBytes = bytes.buffer; 
      state.map.pdfDoc = await pdfjsLib.getDocument({ data: state.map.pdfBytes.slice(0) }).promise; 
      state.map.totalPages = state.map.pdfDoc.numPages; 
      state.map.currentPage = 0;
      
      const { renderMapPage } = await import('./pdf-canvas.js'); 
      await renderMapPage();
    } catch (err) {
      console.error('Failed to load PDF from template:', err);
    }
  } else {
    state.map.pdfBytes = null;
    state.map.pdfDoc = null;
    const { renderMapPage } = await import('./pdf-canvas.js'); 
    renderMapPage(); 
  }
  
  emit(EVENTS.TEMPLATE_LOADED, { template: tpl });
  const { renderAllFields } = await import('./field-editor.js'); 
  renderAllFields();
}

export function renderTemplateRegistry() {
  const sel = $('#templateRegistrySelect'); 
  if (!sel) return;
  
  // SAFE: Group templates by category
  const grouped = {};
  state.map.loadedTemplates.forEach(t => {
    const cat = t.category || 'Uncategorized';
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(t);
  });

  let html = '<option value="">— No template selected —</option>';
  
  Object.keys(grouped).sort().forEach(cat => {
    html += `<optgroup label="${escapeHtml(cat)}">`;
    grouped[cat].forEach(t => {
      html += `<option value="${t.name}" ${state.map.activeTemplateId === t.name ? 'selected' : ''}>${escapeHtml(t.name)}</option>`;
    });
    html += `</optgroup>`;
  });

  isUpdatingDropdown = true; 
  sel.innerHTML = html;
  isUpdatingDropdown = false; 
    
  const update = $('#updateTemplateBtn'); 
  const rm = $('#removeTemplateBtn');
  const htmlBtn = $('#openHtmlEditorBtn');

  if (update) update.disabled = !state.map.activeTemplateId; 
  if (rm) rm.disabled = !state.map.activeTemplateId;
  
  if (htmlBtn) {
    htmlBtn.style.display = state.map.activeTemplateId ? 'inline-flex' : 'none';
  }
}

export function initTemplateManager() {
  $('#shipOpenSettings')?.addEventListener('click', () => { $('#shipSettingsModal').classList.remove('hidden'); });
  $('#shipSaveSettings')?.addEventListener('click', () => { $('#shipSettingsModal').classList.add('hidden'); });
  document.querySelectorAll('[data-ship-close]').forEach(el => { el.addEventListener('click', () => $('#shipSettingsModal').classList.add('hidden')); });

  $('#saveTemplateBtn')?.addEventListener('click', saveTemplateAsNew); 
  $('#updateTemplateBtn')?.addEventListener('click', updateExistingTemplate);
  
  $('#templateRegistrySelect')?.addEventListener('change', async (e) => {
    if (isUpdatingDropdown) return; 
    if (e.target.value) await activateTemplate(e.target.value);
    else { 
      state.map.activeTemplateId = null; 
      state.map.fields = []; 
      renderTemplateRegistry(); 
    }
  });
  
  $('#removeTemplateBtn')?.addEventListener('click', async () => {
    const id = state.map.activeTemplateId; 
    if (!id) return;
    await removeTemplateFromRegistry(id); 
    state.map.fields = []; 
    renderTemplateRegistry();
  });

  $('#templateUpload')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      try {
        document.dispatchEvent(new CustomEvent('template-saving', { detail: { message: `Importing ${f.name}...` } }));
        const text = await f.text();
        const tpl = JSON.parse(text);
        
        if (!tpl.fields) throw new Error('Invalid template: missing fields');
        
        tpl.name = tpl.name || f.name.replace(/\.json$/i, '');
        
        const token = await getToken();
        const res = await fetch('/api/templates', { 
          method: 'POST', 
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }, 
          body: JSON.stringify(tpl) 
        });
        if (!res.ok) throw new Error(await res.text());
        
        document.dispatchEvent(new CustomEvent('template-saved', { detail: { message: `Imported "${tpl.name}" successfully.` } }));
      } catch (err) {
        document.dispatchEvent(new CustomEvent('template-error', { detail: { message: `Import failed: ${err.message}` } }));
      }
    }
    await refreshTemplateRegistry();
    e.target.value = '';
  });

  refreshTemplateRegistry();
}