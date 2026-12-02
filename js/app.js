import { state } from './core/state.js';
import { initTemplateManager } from './modules/template-manager.js';
import { initFieldEditor } from './modules/field-editor.js';
import { initMappingUi } from './modules/mapping-ui.js';
import { initFillFlow } from './modules/fill-flow.js';
import { initHtmlDesigner } from './modules/html-designer.js'; 
import { loadMapPdf, zoomIn, zoomOut, resetZoom, setMapZoom, renderMapPage } from './modules/pdf-canvas.js'; 
import { addExcelSource, renderExcelSources } from './modules/excel-loader.js';
import { showStatus } from './utils/status.js';
import { $ } from './utils/dom.js';
import { isAuthenticated, login, logout, isAdmin, isSessionExpired, getSessionExpiryTime } from './core/auth.js'; 
import { initUserManager } from './modules/user-manager.js';
import { initChatUI, botSay, userSay } from './modules/chat-ui.js';
import { initFillChat } from './modules/fill-chat.js'; 
import './features/index.js';

document.addEventListener('DOMContentLoaded', async () => {
  const loginScreen = $('#loginScreen');
  const appContent = $('.app');

  if (isAuthenticated() && isSessionExpired()) {
    alert("Your session has expired (24-hour limit). Please log in again.");
    logout();
    return;
  }

  if (!isAuthenticated()) {
    loginScreen.style.display = 'flex';
    appContent.style.display = 'none';
    $('#loginForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      const user = $('#loginUser').value.trim();
      const pass = $('#loginPass').value.trim();
      const originalText = btn.innerHTML;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Auth...';
      btn.disabled = true;
      const success = await login(user, pass);
      if (success) {
        $('#loginError').style.display = 'none';
        window.location.reload();
      } else {
        $('#loginError').style.display = 'block';
        btn.innerHTML = originalText;
        btn.disabled = false;
      }
    });
    return;
  }

  if (loginScreen) loginScreen.remove();
  appContent.style.display = 'flex';

  // (Keep the rest of the app.js logic exactly as it was before Vite: Session timer, Network monitor, initTemplateManager, etc.)
  
  const countdownEl = document.getElementById('sessionCountdown');
  function updateSessionTimer() {
    if (!countdownEl) return;
    const expiryTime = getSessionExpiryTime();
    if (!expiryTime) { countdownEl.innerHTML = `<i class="fas fa-clock"></i> No Limit`; return; }
    const now = Date.now();
    const timeLeft = expiryTime - now;
    if (timeLeft <= 0) { alert("Your 24-hour session limit has been reached. You have been logged out."); logout(); return; }
    const hours = Math.floor(timeLeft / (1000 * 60 * 60));
    const minutes = Math.floor((timeLeft % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((timeLeft % (1000 * 60)) / 1000);
    const pad = (n) => String(n).padStart(2, '0');
    countdownEl.innerHTML = `<i class="fas fa-clock"></i> Auto-logout: ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    if (hours < 1) { countdownEl.classList.add('warning'); } else { countdownEl.classList.remove('warning'); }
  }
  updateSessionTimer();
  setInterval(updateSessionTimer, 1000);

  function initNetworkMonitor() {
    const badge = document.getElementById('networkStatusBadge');
    const text = document.getElementById('networkText');
    if (!badge || !text) return;
    const updateStatus = (isOnline) => {
      if (isOnline) { badge.className = 'status-pill pill-network online'; text.innerText = 'Network: Good'; }
      else { badge.className = 'status-pill pill-network offline'; text.innerText = 'Network: Offline'; }
    };
    window.addEventListener('online', () => updateStatus(true));
    window.addEventListener('offline', () => updateStatus(false));
    updateStatus(navigator.onLine);
    setInterval(async () => {
       if(!navigator.onLine) return updateStatus(false);
       try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 5000);
          const res = await fetch('/api/zone', { method: 'OPTIONS', signal: controller.signal });
          clearTimeout(timeoutId);
          updateStatus(res.ok);
       } catch(e) { updateStatus(false); }
    }, 15000); 
  }

  if (!isAdmin()) {
    $('#tabBtnMap').style.display = 'none';
    $('#tabBtnFill').classList.add('active');
    $('#panel-map').classList.remove('active');
    $('#panel-fill').classList.add('active');
  } else {
    initTemplateManager();
    initFieldEditor();
    initMappingUi();
    initUserManager();
    initHtmlDesigner();
  }

  initNetworkMonitor();

  $('#backToChatBtn')?.addEventListener('click', () => {
    $('#backToChatBtn').style.display = 'none';
    document.getElementById('mapLayout').classList.add('full-chat-mode');
    document.dispatchEvent(new CustomEvent('chat-reset'));
  });

  document.addEventListener('logout-request', () => { logout(); });

  const tabs = document.querySelectorAll('.tab');
  const panels = document.querySelectorAll('.panel');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      panels.forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`panel-${tab.dataset.tab}`).classList.add('active');
    });
  });

  initChatUI({ onProcess: () => { $('#tabBtnFill').click(); setTimeout(() => $('#shipProcessBtn').click(), 500); } });
  initFillChat(); 

  $('#pdfUploadMap')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const keepFields = state.map.fields.length > 0;
    const msg = keepFields ? "I see you already have fields mapped. I'll swap the background PDF and keep your fields exactly where they are." : "Loading PDF...";
    userSay(`📄 ${file.name}`);
    botSay(msg);
    try {
      await loadMapPdf(file, keepFields);
      botSay(`✅ PDF "${file.name}" loaded successfully!`);
      $('#saveTemplateBtn').disabled = false;
      document.dispatchEvent(new CustomEvent('chat-pdf-uploaded'));
    } catch (err) { botSay(`❌ Error loading PDF: ${err.message}`); }
  });

  $('#excelUploadMap')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if(files.length === 0) return;
    userSay(`📊 ${files.map(f=>f.name).join(', ')}`);
    botSay("Reading Excel files for column hints...");
    for (const f of files) {
      try { await addExcelSource(f); } catch (err) { console.error(err); }
    }
    renderExcelSources();
    document.dispatchEvent(new CustomEvent('map-excel-updated'));
    botSay(`✅ Added ${files.length} Excel file(s). Available columns updated in the map editor.`);
    document.dispatchEvent(new CustomEvent('chat-excel-uploaded'));
    e.target.value = '';
  });

  $('#zoomInBtn')?.addEventListener('click', zoomIn);
  $('#zoomOutBtn')?.addEventListener('click', zoomOut);
  $('#zoomResetBtn')?.addEventListener('click', resetZoom);
  $('#zoomSelect')?.addEventListener('change', (e) => setMapZoom(parseFloat(e.target.value)));

  $('#prevPage')?.addEventListener('click', () => { if (state.map.currentPage > 0) { state.map.currentPage--; renderMapPage(); } });
  $('#nextPage')?.addEventListener('click', () => { if (state.map.currentPage < state.map.totalPages - 1) { state.map.currentPage++; renderMapPage(); } });

  await initFillFlow();
  console.log('[app] All modules initialized successfully.');
});