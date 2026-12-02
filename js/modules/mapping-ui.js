import { state, getAllTemplateFields } from '../core/state.js';
import { EVENTS, on } from '../core/events.js';
import { $, escapeHtml } from '../utils/dom.js';
import { getMergedRows } from './excel-loader.js';

export function renderMappingTable() {
  const area = $('#mappingArea');
  if (!area) return;
  const fields = getAllTemplateFields();

  if (fields.length === 0) {
    area.innerHTML = `
      <div class="empty-state">
        <i class="fas fa-diagram-project"></i>
        <div>Load at least one template to see the layout preview</div>
      </div>`;
    updateGenerateButtons();
    return;
  }

  const mergedRows = getMergedRows();
  const idx = parseInt($('#fillRowIndex')?.value, 10) || 0;
  const sample = mergedRows[idx] || {};

  let html = `
    <div class="hint" style="margin-bottom:14px;">
      <i class="fas fa-info-circle"></i>
      Mapping is configured in the <b>Map Fields</b> tab (type + columns per field).
      This preview shows what will be printed for the selected row.
    </div>
    <table class="mapping-table">
      <thead>
        <tr>
          <th style="width:22%;">Field</th>
          <th style="width:12%;">Type</th>
          <th style="width:36%;">Sources</th>
          <th style="width:30%;">Resolved value (row ${idx})</th>
        </tr>
      </thead>
      <tbody>`;

  fields.forEach(field => {
    let typeLabel = '📝 Text';
    if (field.type === 'white-mask') typeLabel = '⬜ White mask';
    if (field.type === 'created-date') typeLabel = '🕒 Created date';

    let sourcesHtml = '—';
    let resolvedHtml = '—';

    if (field.type === 'text') {
      const cols = field.columns || [];
      sourcesHtml = cols.length ? cols.map(escapeHtml).join(' + ') : '<i>no columns</i>';
      const parts = cols.map(c => sample[c] ?? '').filter(Boolean);
      resolvedHtml = parts.length ? escapeHtml(parts.join(' ')) : '<span style="color:#cbd5e1;">(empty)</span>';
    } else if (field.type === 'created-date') {
      sourcesHtml = `auto · ${escapeHtml(field.dateFormat || 'DD/MM/YYYY')}`;
      resolvedHtml = '<i style="color:#94a3b8;">(current date at generation)</i>';
    } else if (field.type === 'white-mask') {
      sourcesHtml = 'covers underlying content';
      resolvedHtml = '<span style="color:#cbd5e1;">—</span>';
    }

    html += `
      <tr>
        <td>
          <strong>${escapeHtml(field.name)}</strong><br>
          <span style="color:#94a3b8; font-size:.72rem;">[${escapeHtml(field.templateName)}] · p${(field.page||0)+1}</span>
        </td>
        <td>${typeLabel}</td>
        <td>${sourcesHtml}</td>
        <td style="color:#1e4f8a;">${resolvedHtml}</td>
      </tr>`;
  });

  html += '</tbody></table>';
  area.innerHTML = html;
  updateGenerateButtons();
}

export function updateFillPreview() {
  renderMappingTable();
  const mergedRows = getMergedRows();
  const idx = parseInt($('#fillRowIndex')?.value, 10);
  const maxEl = $('#fillRowMax');
  if (maxEl) {
    maxEl.textContent = mergedRows.length ? `max: ${mergedRows.length - 1}` : '';
  }
  if (!isNaN(idx) && mergedRows.length > 0) {
    const clamped = Math.max(0, Math.min(idx, mergedRows.length - 1));
    if (clamped !== idx) $('#fillRowIndex').value = clamped;
  }
}

export function updateGenerateButtons() {
  const f = state.fill;
  const fields = getAllTemplateFields();
  const needsExcel = fields.some(x => x.type === 'text');
  const hasExcel = getMergedRows().length > 0;

  const readySingle = f.pdfBytes && fields.length > 0 && (!needsExcel || hasExcel);
  const readyAll = readySingle && hasExcel;

  if ($('#generateSingleBtn')) $('#generateSingleBtn').disabled = !readySingle;
  if ($('#generateAllBtn')) $('#generateAllBtn').disabled = !readyAll;
}

export function initMappingUi() {
  $('#fillRowIndex')?.addEventListener('input', updateFillPreview);
  on(EVENTS.EXCEL_CHANGED, () => updateFillPreview());
  on(EVENTS.TEMPLATE_LOADED, () => updateFillPreview());
  on(EVENTS.PDF_FILL_LOADED, () => updateGenerateButtons());
}