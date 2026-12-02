import { $ } from '../utils/dom.js';
import { state } from '../core/state.js';
import { activateTemplate, saveTemplateAsNew, updateExistingTemplate, removeTemplateFromRegistry } from './template-manager.js';

export function initChatUI({ onProcess }) {
  const chatInput = $('#chatInput');
  const sendBtn = $('#chatSendBtn');

  sendBtn?.addEventListener('click', handleSend);
  
  chatInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  $('#resetMapChatBtn')?.addEventListener('click', resetChat);
  document.addEventListener('chat-reset', resetChat);

  document.addEventListener('chat-pdf-uploaded', () => showTemplateMenu());
  document.addEventListener('chat-excel-uploaded', () => showTemplateMenu());
  
  document.addEventListener('template-saving', (e) => {
    botType(e.detail.message || "Saving...");
  });

  document.addEventListener('template-saved', (e) => {
    const msg = e.detail?.message || "✅ Template saved successfully!";
    botType(msg).then(showTemplateMenu);
  });

  document.addEventListener('template-error', (e) => {
    botType(`❌ ${e.detail.message}`).then(showTemplateMenu);
  });

  document.addEventListener('switch-to-map', (e) => {
    const text = e.detail.text;
    const container = $('#chatMessages');
    if (container) container.innerHTML = '';
    
    botType('<i class="fas fa-hand-sparkles" style="color: var(--primary); margin-right: 6px;"></i> Hi there! I\'m your mapping assistant. What would you like to do today?').then(() => {
      userSay(text);
      botType("Opening the mapping interface...").then(() => {
        setTimeout(showMainMenu, 400);
      });
    });
  });

  setTimeout(() => {
    if ($('#chatMessages').children.length === 0) {
      resetChat();
    }
  }, 500);

  function resetChat() {
    const container = $('#chatMessages');
    if (container) container.innerHTML = '';
    
    const isFullChat = document.getElementById('mapLayout').classList.contains('full-chat-mode');
    
    botType('<i class="fas fa-hand-sparkles" style="color: var(--primary); margin-right: 6px;"></i> Hi there! I\'m your mapping assistant. What would you like to do today?').then(() => {
      if (!isFullChat) {
        showMainMenu();
      }
    });
  }

  function handleSend() {
    const input = $('#chatInput');
    const text = input.value.trim();
    if (!text) return;

    const lower = text.toLowerCase();
    const isFullChat = document.getElementById('mapLayout').classList.contains('full-chat-mode');

    if (lower.includes('log me out') || lower.includes('logout')) {
      userSay(text);
      input.value = '';
      botType("Logging you out...").then(() => {
        document.dispatchEvent(new CustomEvent('logout-request'));
      });
      return;
    }

    if (lower.includes('create')) {
      input.value = '';
      $('#chatMessages').innerHTML = ''; 
      
      botType('<i class="fas fa-hand-sparkles" style="color: var(--primary); margin-right: 6px;"></i> Hi there! I\'m your mapping assistant. What would you like to do today?').then(() => {
        userSay(text);
        botType("Switching to the Create tab...").then(() => {
          setTimeout(() => {
            document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
            document.getElementById('tabBtnFill').classList.add('active');
            document.getElementById('panel-fill').classList.add('active');
            
            document.getElementById('mapLayout').classList.add('full-chat-mode');
            document.getElementById('backToChatBtn').style.display = 'none';

            document.dispatchEvent(new CustomEvent('switch-to-create', { detail: { text } }));
          }, 400);
        });
      });
      return;
    }

    userSay(text);
    input.value = '';

    if (isFullChat) {
      if (lower.includes('map')) {
        botType("Opening the mapping interface...").then(() => {
          document.getElementById('mapLayout').classList.remove('full-chat-mode');
          document.getElementById('backToChatBtn').style.display = 'inline-flex';
          setTimeout(() => {
            showMainMenu();
          }, 500);
        });
        return;
      }
      botType("The chat board is under maintenance.");
    } else {
      if (lower.includes('process') || lower.includes('generate')) {
        botType("Got it. Processing your data now... I'll let you know when it's done.").then(() => {
          if (onProcess) onProcess();
        });
      } else {
        botType("I didn't quite catch that. Please use the options provided.");
      }
    }
  }

  function showMainMenu() {
    addQuickReplies([
      { label: "Template Options", action: "menu_template", icon: "fa-layer-group" },
      { label: "System Settings", action: "menu_settings", icon: "fa-sliders" }
    ]);
  }

  function showTemplateMenu() {
    botType("Template Options. What would you like to do?").then(() => {
      const hasPdf = !!state.map.pdfBytes;
      const hasTpl = !!state.map.activeTemplateId;
      
      const replies = [];

      if (hasPdf || hasTpl) {
        replies.push({ label: "Save as New Template", action: "save_template", icon: "fa-cloud-arrow-up" });
        
        if (hasTpl) {
          replies.push({ label: "Update Template", action: "update_template", icon: "fa-pen-nib" });
          replies.push({ label: "Delete Template", action: "delete_template", icon: "fa-trash-can" });
        }
        
        replies.push({ label: "Change PDF", action: "upload_pdf", icon: "fa-file-arrow-up" });
      } else {
        replies.push({ label: "Select Template", action: "select_template", icon: "fa-folder-tree" });
        replies.push({ label: "Upload PDF", action: "upload_pdf", icon: "fa-file-pdf" });
      }

      replies.push({ label: "Import Template (JSON)", action: "upload_tpl_json", icon: "fa-file-code" });
      replies.push({ label: "Upload Excel (Hints)", action: "upload_excel", icon: "fa-file-excel" });
      replies.push({ label: "Back", action: "menu_main", icon: "fa-arrow-left" });

      addQuickReplies(replies);
    });
  }

  function showSettingsMenu() {
    botType("System Settings. What would you like to do?").then(() => {
      addQuickReplies([
        { label: "API Settings", action: "api_settings", icon: "fa-key" },
        { label: "Manage Users", action: "manage_users", icon: "fa-users-gear" },
        { label: "Assign Trackings", action: "assign_trackings", icon: "fa-share-nodes" },
        { label: "Back", action: "menu_main", icon: "fa-arrow-left" }
      ]);
    });
  }

  function showTemplateList() {
    const templates = state.map.loadedTemplates;
    if (!templates || templates.length === 0) {
      botType("No templates found. Please upload a PDF and save as a new template first.").then(showTemplateMenu);
      return;
    }
    
    botType("Select a template to load:").then(() => {
      const container = $('#chatMessages');
      const wrap = document.createElement('div');
      wrap.className = 'quick-replies';
      
      // SAFE: Group by Category
      const grouped = {};
      templates.forEach(t => {
        const cat = t.category || 'Uncategorized';
        if (!grouped[cat]) grouped[cat] = [];
        grouped[cat].push(t);
      });

      Object.keys(grouped).sort().forEach(cat => {
        const header = document.createElement('div');
        header.style.cssText = 'margin-top: 12px; margin-bottom: 4px; font-size: 0.75rem; font-weight: 800; color: #6366f1; text-transform: uppercase; letter-spacing: 0.05em;';
        header.innerText = cat;
        wrap.appendChild(header);

        grouped[cat].forEach(t => {
          const btn = document.createElement('button');
          btn.className = 'quick-reply-btn';
          btn.innerHTML = `<i class="fas fa-file-invoice"></i> <span>${t.name}</span>`;
          btn.onclick = async () => {
            userSay(`Loading: ${t.name}`);
            await activateTemplate(t.id);
            botType(`✅ Template "${t.name}" loaded successfully!`).then(showTemplateMenu);
          };
          wrap.appendChild(btn);
        });
      });

      const backBtn = document.createElement('button');
      backBtn.className = 'quick-reply-btn';
      backBtn.style.marginTop = '10px';
      backBtn.innerHTML = `<i class="fas fa-arrow-left"></i> <span>Back</span>`;
      backBtn.onclick = () => showTemplateMenu();
      wrap.appendChild(backBtn);
      
      container.appendChild(wrap);
      container.scrollTop = container.scrollHeight;
    });
  }

  function addQuickReplies(replies) {
    const container = $('#chatMessages');
    const wrap = document.createElement('div');
    wrap.className = 'quick-replies';
    
    replies.forEach(r => {
      const btn = document.createElement('button');
      btn.className = 'quick-reply-btn';
      btn.innerHTML = `<i class="fas ${r.icon || 'fa-angle-right'}"></i> <span>${r.label}</span>`;
      
      btn.onclick = () => {
        if (r.action === 'menu_main') showMainMenu();
        else if (r.action === 'menu_template') showTemplateMenu();
        else if (r.action === 'menu_settings') showSettingsMenu();
        else if (r.action === 'select_template') showTemplateList();
        else if (r.action === 'upload_pdf') {
          $('#pdfUploadMap').click();
          userSay("I want to upload/change the PDF template.");
        } 
        else if (r.action === 'upload_excel') {
          $('#excelUploadMap').click();
          userSay("I want to upload an Excel file for hints.");
        }
        else if (r.action === 'upload_tpl_json') {
          const fileInput = document.getElementById('templateUpload');
          if (fileInput) { fileInput.value = ''; fileInput.click(); }
          userSay("I want to import a template JSON file.");
        }
        else if (r.action === 'save_template') saveTemplateAsNew(); 
        else if (r.action === 'update_template') updateExistingTemplate(); 
        else if (r.action === 'delete_template') {
          const id = state.map.activeTemplateId;
          if (id) removeTemplateFromRegistry(id);
        }
        else if (r.action === 'api_settings') $('#shipOpenSettings')?.click(); 
        else if (r.action === 'manage_users') $('#openUserModalBtn')?.click(); 
        else if (r.action === 'assign_trackings') $('#openAssignTrackingBtn')?.click(); 
      };
      wrap.appendChild(btn);
    });
    
    container.appendChild(wrap);
    container.scrollTop = container.scrollHeight;
  }
}

export function addMessage(text, sender = 'bot') {
  const container = $('#chatMessages');
  if (!container) return;
  
  const msg = document.createElement('div');
  msg.className = `msg ${sender}`;
  msg.innerHTML = text;
  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
}

export function botSay(text) { addMessage(text, 'bot'); }
export function userSay(text) { addMessage(text, 'user'); }
export function systemSay(text) { addMessage(text, 'system'); }

async function botType(text) {
  const container = $('#chatMessages');
  if (!container) return;
  const indicator = document.createElement('div');
  indicator.className = 'typing-indicator';
  indicator.innerHTML = '<div class="typing-dot"></div><div class="typing-dot"></div><div class="typing-dot"></div>';
  container.appendChild(indicator);
  container.scrollTop = container.scrollHeight;

  return new Promise(resolve => {
    setTimeout(() => {
      indicator.remove();
      botSay(text);
      resolve();
    }, 600 + Math.random() * 400); 
  });
}