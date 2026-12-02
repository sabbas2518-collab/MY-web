export const state = {
  map: {
    pdfBytes: null, pdfDoc: null, currentPage: 0, totalPages: 0, scale: 1.5, minScale: 0.5, maxScale: 4.0,
    fields: [], selectedFieldId: null, fieldCounter: 0,
    loadedTemplates: [], activeTemplateId: null, availableColumns: [], excelSources: [],
  },
  fill: {
    pdfBytes: null, templates: [], templateCounter: 0,
    excelSources: [], mergedColumns: [], options: { uppercase: true, includeExcel: true },
  },
};

const listeners = new Set();
export function onStateChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function notify() { listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } }); }

export function getAllTemplateFields() {
  const out = [];
  state.fill.templates.forEach(tpl => { tpl.fields.forEach(f => out.push({ ...f, templateId: tpl.id, templateName: tpl.name })); });
  return out;
}

export function resetMapState() {
  state.map.pdfBytes = null; state.map.pdfDoc = null; state.map.currentPage = 0; state.map.totalPages = 0; state.map.scale = 1.5;
  state.map.fields = []; state.map.selectedFieldId = null; state.map.fieldCounter = 0; state.map.activeTemplateId = null;
  state.map.availableColumns = []; state.map.excelSources = [];
  notify();
}

export function resetFillState() {
  state.fill.pdfBytes = null; state.fill.templates = []; state.fill.templateCounter = 0; state.fill.excelSources = []; state.fill.mergedColumns = [];
  notify();
}