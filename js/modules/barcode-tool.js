/* ==================================================================
   Quick Barcode Tool & API Settings Modal
   ================================================================== */

import { fetchBarcodeV2, getApiConfig, saveApiConfig } from './shipping-api.js';
import { $, escapeHtml } from '../utils/dom.js';
import { downloadBlob } from '../utils/files.js';

const STORAGE_KEY = 'barcode_v2_creds';

let lastDataUrl = null;
let lastTracking = '';

/* ==================================================================
   Saved credentials
   ================================================================== */
function loadSavedCreds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveCreds(user, key) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ user, key }));
}

function clearCreds() {
  localStorage.removeItem(STORAGE_KEY);
}

/* ==================================================================
   UI helpers
   ================================================================== */
function setStatus(msg, type = 'ok') {
  const el = $('#bcvStatus');
  if (!el) return;
  if (!msg) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  el.className = 'status' + (type === 'err' ? ' err' : type === 'info' ? ' info' : '');
  el.innerHTML = `<i class="fas ${
    type === 'err' ? 'fa-triangle-exclamation' :
    type === 'info' ? 'fa-circle-info' : 'fa-circle-check'
  }"></i> ${msg}`;
}

function updateRequestPreview() {
  const el = $('#bcvRequestPreview');
  if (!el) return;

  const cfg = getApiConfig();
  const base = (cfg.barcodeV2Base || 'http://15.235.185.225/api').replace(/\/+$/, '');
  const user = $('#bcvUser').value.trim() || 'YOUR_USER';
  const key = $('#bcvKey').value.trim() ? '***' + $('#bcvKey').value.trim().slice(-4) : 'YOUR_KEY';
  const zip = $('#bcvZip').value.trim() || 'ZIP';
  const tracking = $('#bcvTracking').value.trim() || 'TRACKING';

  const path = `/barcodev2.php?user_name=${encodeURIComponent(user)}&api_key=${encodeURIComponent(key)}&zip=${encodeURIComponent(zip)}&tracking=${encodeURIComponent(tracking)}`;
  const full = base + path;

  const proxy = cfg.proxyUrl || '';
  if (proxy) {
    el.innerHTML = `
      <div><b>Via proxy:</b></div>
      <code style="word-break:break-all; font-size:.72rem;">${proxy}?url=${encodeURIComponent(full)}</code>
      <div class="hint" style="margin-top:6px;">Direct target: <code>${full}</code></div>`;
  } else {
    el.innerHTML = `
      <code style="word-break:break-all; font-size:.72rem;">${full}</code>`;
    if (location.protocol === 'https:' && base.startsWith('http://')) {
      el.innerHTML += `
        <div style="margin-top:8px; color:#e11d48; font-size:.78rem;">
          <i class="fas fa-triangle-exclamation"></i>
          <b>Mixed content warning:</b> this page is HTTPS but the API is HTTP. Browsers
          will block the request unless you use a proxy that upgrades to HTTPS.
        </div>`;
    }
  }
}

function showPreview(dataUrl) {
  const stage = $('#bcvPreviewStage');
  if (!stage) return;
  stage.innerHTML = `
    <div style="display:flex; flex-direction:column; align-items:center; gap:14px;">
      <div style="background:white; padding:20px; border-radius:12px; box-shadow:0 8px 24px rgba(0,0,0,.10); max-width:90%;">
        <img src="${dataUrl}" alt="barcode" style="display:block; max-width:100%; image-rendering:pixelated;">
      </div>
      <div class="hint">Right-click → Save Image As, or use the <b>Download PNG</b> button.</div>
    </div>`;
}

function resetPreview() {
  const stage = $('#bcvPreviewStage');
  if (!stage) return;
  stage.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon"><i class="fas fa-barcode"></i></div>
      <div class="empty-title">No barcode yet</div>
      <div class="empty-sub">Enter credentials and a tracking number to fetch the barcode.</div>
    </div>`;
}

/* ==================================================================
   Actions
   ================================================================== */
async function fetchNow() {
  const user = $('#bcvUser').value.trim();
  const key = $('#bcvKey').value.trim();
  const zip = $('#bcvZip').value.trim();
  const tracking = $('#bcvTracking').value.trim();

  if (!user)     return setStatus('User name is required.', 'err');
  if (!key)      return setStatus('API key is required.', 'err');
  if (!zip)      return setStatus('ZIP code is required.', 'err');
  if (!tracking) return setStatus('Tracking number is required.', 'err');

  setStatus('Fetching barcode…', 'info');
  $('#bcvFetchBtn').disabled = true;
  $('#bcvDownloadBtn').disabled = true;

  try {
    const dataUrl = await fetchBarcodeV2({ userName: user, apiKey: key, zip, tracking });

    if (!dataUrl) {
      setStatus('Server returned no barcode image.', 'err');
      return;
    }

    lastDataUrl = dataUrl;
    lastTracking = tracking;
    showPreview(dataUrl);
    $('#bcvDownloadBtn').disabled = false;

    const sizeKB = Math.round((dataUrl.split(',')[1]?.length || 0) * 0.75 / 1024);
    setStatus(`Barcode fetched · ~${sizeKB} KB`, 'ok');

    if ($('#bcvRemember').checked) saveCreds(user, key);
    else clearCreds();
  } catch (err) {
    console.error(err);
    setStatus('Failed: ' + err.message, 'err');
    resetPreview();
  } finally {
    $('#bcvFetchBtn').disabled = false;
  }
}

function downloadNow() {
  if (!lastDataUrl) return;

  const [meta, b64] = lastDataUrl.split(',');
  const mime = /:(.*?);/.exec(meta)?.[1] || 'image/png';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const blob = new Blob([bytes], { type: mime });
  const ext = mime.includes('jpeg') ? 'jpg' : 'png';
  const filename = `barcode_${lastTracking || Date.now()}.${ext}`;
  downloadBlob(blob, filename);
  setStatus(`Saved ${filename}`, 'ok');
}

function clearForm() {
  $('#bcvZip').value = '';
  $('#bcvTracking').value = '';
  lastDataUrl = null;
  lastTracking = '';
  $('#bcvDownloadBtn').disabled = true;
  setStatus(null);
  resetPreview();
  updateRequestPreview();
}

/* ==================================================================
   API Settings Modal Logic
   ================================================================== */
function loadApiConfigIntoUI() {
  const cfg = getApiConfig();
  if ($('#shipUspsCarrierId')) $('#shipUspsCarrierId').value = cfg.uspsCarrierId || '';
  if ($('#shipBaseUrl')) $('#shipBaseUrl').value = cfg.baseUrl || '';
  if ($('#shipUserName')) $('#shipUserName').value = cfg.userName || '';
  if ($('#shipApiKey')) $('#shipApiKey').value = cfg.apiKey || '';
  if ($('#shipBarcodeV2Base')) $('#shipBarcodeV2Base').value = cfg.barcodeV2Base || 'http://15.235.185.225/api';
  if ($('#shipShipStationKey')) $('#shipShipStationKey').value = cfg.shipStationKey || '';
  if ($('#shipProxyUrl')) $('#shipProxyUrl').value = cfg.proxyUrl || '';
}

function openShipSettings() {
  loadApiConfigIntoUI();
  $('#shipSettingsModal').classList.remove('hidden');
}

function saveShipSettings() {
  saveApiConfig({
  baseUrl: ($('#shipBaseUrl')?.value || '').trim() || 'https://shippinglabels.online/api',
  barcodeV2Base: ($('#shipBarcodeV2Base')?.value || '').trim() || 'http://15.235.185.225/api',
  shipStationKey: ($('#shipShipStationKey')?.value || '').trim(),
  userName: ($('#shipUserName')?.value || '').trim(),
  apiKey: ($('#shipApiKey')?.value || '').trim(),
  proxyUrl: ($('#shipProxyUrl')?.value || '').trim(),
  uspsCarrierId: ($('#shipUspsCarrierId')?.value || '').trim(),  // ← add
});

  $('#shipSettingsModal').classList.add('hidden');
  updateRequestPreview();
}

/* ==================================================================
   Init
   ================================================================== */
export function initBarcodeTool() {
  const saved = loadSavedCreds();
  if (saved) {
    if ($('#bcvUser')) $('#bcvUser').value = saved.user || '';
    if ($('#bcvKey')) $('#bcvKey').value = saved.key || '';
    if ($('#bcvRemember')) $('#bcvRemember').checked = true;
  } else {
    const cfg = getApiConfig();
    if ($('#bcvUser')) $('#bcvUser').value = cfg.userName || '';
    if ($('#bcvKey')) $('#bcvKey').value = cfg.apiKey || '';
  }

  // Barcode tab buttons
  $('#bcvFetchBtn')?.addEventListener('click', fetchNow);
  $('#bcvDownloadBtn')?.addEventListener('click', downloadNow);
  $('#bcvClearBtn')?.addEventListener('click', clearInputs);

  // Settings modal buttons
  $('#shipOpenSettings')?.addEventListener('click', openShipSettings);
  $('#shipSaveSettings')?.addEventListener('click', saveShipSettings);
  
  document.querySelectorAll('[data-ship-close]').forEach(el => {
    el.addEventListener('click', () => $('#shipSettingsModal').classList.add('hidden'));
  });

  // Live updates
  ['#bcvUser', '#bcvKey', '#bcvZip', '#bcvTracking'].forEach(sel => {
    document.querySelector(sel)?.addEventListener('input', updateRequestPreview);
  });

  document.querySelectorAll('#panel-barcode input').forEach(inp => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') fetchNow();
    });
  });

  $('#bcvRemember')?.addEventListener('change', (e) => {
    if (!e.target.checked) clearCreds();
  });

  updateRequestPreview();
}

// Helper function name fix from the previous version
function clearInputs() {
  clearForm();
}