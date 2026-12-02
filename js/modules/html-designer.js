import { state } from '../core/state.js';
import { $ } from '../utils/dom.js';
import { loadScript } from '../utils/files.js';

let currentTarget = 'slip'; // 'slip' or 'manifest'

export const DEFAULT_SLIP = `
<div style="font-family: Helvetica, sans-serif; padding: 40px;">
  <h1>PACKING SLIP</h1>
  <p>Paste your pdf2htmlEX code here.</p>
  <img src="{{__BARCODE__}}" style="width: 100%;" />
</div>`;

export const DEFAULT_MANIFEST = `
<div style="font-family: Helvetica, sans-serif; padding: 40px;">
  <h2>BATCH MANIFEST SUMMARY</h2>
  <table style="width: 100%; border-collapse: collapse;">
    {{#items}}
    <tr>
      <td style="border: 1px solid #ccc; padding: 10px; text-align: center;">
        <p>Label #{{__ROW_NUMBER__}}</p>
        <img src="{{__BARCODE__}}" style="width: 100%; max-height: 50px;" />
        <p>{{__TRACKING__}}</p>
      </td>
    </tr>
    {{/items}}
  </table>
</div>`;

export function initHtmlDesigner() {
  $('#openHtmlEditorBtn')?.addEventListener('click', openEditor);
  
  document.querySelectorAll('[data-html-close]').forEach(el => {
    el.addEventListener('click', () => $('#htmlEditorModal').classList.add('hidden'));
  });

  $('#htmlEditorTarget')?.addEventListener('change', (e) => {
    currentTarget = e.target.value;
    loadTargetHtml();
  });

  $('#htmlCodeArea')?.addEventListener('input', updatePreview);
  $('#saveHtmlBtn')?.addEventListener('click', saveHtml);
}

function openEditor() {
  if (!state.map.activeTemplateId) {
    alert("Please select or save a template first.");
    return;
  }
  $('#htmlEditorModal').classList.remove('hidden');
  $('#htmlEditorTarget').value = currentTarget;
  loadTargetHtml();
}

function loadTargetHtml() {
  const tpl = state.map.loadedTemplates.find(t => t.name === state.map.activeTemplateId || t.id === state.map.activeTemplateId);
  let html = '';
  
  if (tpl) {
    if (currentTarget === 'slip') html = tpl.fields?._slipHtml || DEFAULT_SLIP;
    else html = tpl.fields?._manifestHtml || DEFAULT_MANIFEST;
  }
  
  $('#htmlCodeArea').value = html.trim();
  updatePreview();
}

function saveHtml() {
  const tpl = state.map.loadedTemplates.find(t => t.name === state.map.activeTemplateId || t.id === state.map.activeTemplateId);
  if (!tpl) {
    alert("Please save the template first before saving HTML.");
    return;
  }
  
  if (!tpl.fields) tpl.fields = [];
  if (!state.map.fields) state.map.fields = [];
  
  const code = $('#htmlCodeArea').value;
  if (currentTarget === 'slip') {
    tpl.fields._slipHtml = code;
    state.map.fields._slipHtml = code;
  } else {
    tpl.fields._manifestHtml = code;
    state.map.fields._manifestHtml = code;
  }

  const btn = $('#saveHtmlBtn');
  const originalText = btn.innerHTML;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  btn.disabled = true;

  import('./template-manager.js').then(async (mod) => {
    const success = await mod.updateExistingTemplate(); 
    btn.innerHTML = originalText;
    btn.disabled = false;
    
    if (success) {
      alert("✅ HTML Template saved to database successfully!");
    } else {
      alert("❌ Failed to save to database. Check the console for errors.");
    }
  });
}

function generateDummyBarcode(tracking) {
  try {
    const canvas = document.createElement('canvas');
    window.bwipjs.toCanvas(canvas, {
      bcid: 'code128',
      text: tracking,
      scale: 2,
      height: 10,
      includetext: false,
      paddingwidth: 0,
      paddingheight: 0
    });
    return canvas.toDataURL('image/png');
  } catch (e) {
    return '';
  }
}

function getSampleRow() {
  if (state.fill.excelSources && state.fill.excelSources[0]?.rows.length > 0) {
    const realRow = state.fill.excelSources[0].rows[0];
    if (!realRow.__BARCODE__) {
      realRow.__BARCODE__ = generateDummyBarcode(realRow.__TRACKING__ || '9202090395221507983336');
    }
    return realRow;
  }
  
  return {
    __ROW_NUMBER__: '1', __TOTAL_ROWS__: '100', __TRACKING__: '9202090395221507983336',
    from_name: 'KEVIN MAI', from_address: '7303 BREEN DR', from_city: 'HOUSTON', from_state: 'TX', from_postcode: '77086',
    to_name: 'ALBINA PIODOS', to_address: '400 E GARDEN ST', to_city: 'MILAN', to_state: 'MO', to_postcode: '63556',
    __BARCODE__: generateDummyBarcode('9202090395221507983336')
  };
}

function compileHtml(template, row, isPreview = false) {
  let html = template;
  
  if (html.includes('{{#items}}')) {
    const parts = html.split('{{#items}}');
    const before = parts[0];
    const rest = parts[1].split('{{/items}}');
    const inner = rest[0];
    const after = rest[1] || '';

    let itemsHtml = '';
    if (isPreview) {
      for (let i = 0; i < 4; i++) {
        const r = { ...row, __ROW_NUMBER__: i + 1 };
        itemsHtml += replaceVariables(inner, r);
      }
    } else {
      itemsHtml += replaceVariables(inner, row);
    }
    html = before + itemsHtml + after;
  } else {
    html = replaceVariables(html, row);
  }

  return html;
}

function formatTracking(raw) { 
  if (!raw) return ''; 
  const digits = String(raw).replace(/\s+/g, ''); 
  const groups = digits.match(/.{1,4}/g); 
  return groups ? groups.join(' ') : digits; 
}

function replaceVariables(html, row) {
  return html.replace(/\{\{(.*?)\}\}/g, (match, key) => {
    const k = key.trim();
    if (k === '__TRACKING__') return formatTracking(row.__TRACKING__);
    if (k === '__TRACKING_RAW__') return String(row.__TRACKING__ || '');
    if (row[k] !== undefined && row[k] !== null) return String(row[k]);
    return ''; 
  });
}

function updatePreview() {
  const code = $('#htmlCodeArea').value;
  const iframe = $('#htmlPreviewFrame');
  if (!iframe) return;
  
  const row = getSampleRow();
  const compiled = compileHtml(code, row, true);
  
  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html>
      <head><style>body { margin: 0; padding: 20px; }</style></head>
      <body>${compiled}</body>
    </html>
  `);
  doc.close();
}

// ---------------------------------------------------------
// NEW PDF ENGINE: html-to-image + jsPDF
// ---------------------------------------------------------

async function renderPdfWithImageEngine(htmlString) {
  // Load the new libraries
  if (!window.htmlToImage) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/html-to-image/1.11.11/html-to-image.min.js');
  if (!window.jspdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');

  return new Promise(async (resolve, reject) => {
    // 1. Create an isolated iframe
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '816px'; // 8.5 inches at 96dpi
    iframe.style.height = '1056px'; // 11 inches at 96dpi
    iframe.style.border = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    
    // 2. Inject the HTML. 
    doc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <style>
            body { margin: 0; padding: 0; background: white; font-family: sans-serif; }
            img { max-width: 100%; }
          </style>
        </head>
        <body>${htmlString}</body>
      </html>
    `);
    doc.close();

    // 3. Wait for all images (barcodes) to load
    const images = doc.querySelectorAll('img');
    const imagePromises = Array.from(images).map(img => {
      if (img.complete) return Promise.resolve();
      return new Promise(res => { img.onload = res; img.onerror = res; });
    });

    await Promise.all(imagePromises);
    
    // Small delay to ensure layout settles
    setTimeout(async () => {
      try {
        const element = doc.body;
        
        // 4. Convert HTML to a high-res PNG
        const dataUrl = await window.htmlToImage.toPng(element, {
          pixelRatio: 2,
          width: 816,
          backgroundColor: '#ffffff'
        });

        // 5. Put the image into a PDF
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'px',
          format: [816, 1056] // Standard US Letter in pixels
        });

        pdf.addImage(dataUrl, 'PNG', 0, 0, 816, 1056);
        
        // Get the PDF as ArrayBuffer
        const pdfArrayBuffer = pdf.output('arraybuffer');
        
        document.body.removeChild(iframe);
        resolve(pdfArrayBuffer);
      } catch (err) {
        document.body.removeChild(iframe);
        reject(err);
      }
    }, 300);
  });
}

export async function generateSlipPdf(template, row) {
  const htmlStr = template.fields?._slipHtml || DEFAULT_SLIP;
  const compiled = compileHtml(htmlStr, row, false);
  return await renderPdfWithImageEngine(compiled);
}

export async function generateManifestPdf(template, allRows) {
  const htmlStr = template.fields?._manifestHtml || DEFAULT_MANIFEST;
  
  let finalHtml = htmlStr;
  if (finalHtml.includes('{{#items}}')) {
    const parts = finalHtml.split('{{#items}}');
    const before = parts[0];
    const rest = parts[1].split('{{/items}}');
    const inner = rest[0];
    const after = rest[1] || '';
    
    let itemsHtml = '';
    allRows.forEach(row => {
      itemsHtml += replaceVariables(inner, row);
    });
    finalHtml = before + itemsHtml + after;
  }

  return await renderPdfWithImageEngine(finalHtml);
}