import { $ } from '../utils/dom.js';
import { downloadMergedPdfOnly, refreshTemplateDropdown } from './fill-flow.js';
import { addManualTrackings, undoCurrentBatch, getStats as getTrackingStats, openTrackingPanel } from './tracking-pool.js';
import { state } from '../core/state.js';
import { getMergedRows } from './excel-loader.js';

let context = 'start'; 

export function initFillChat() {
  const input = $('#fillChatInput');
  const send = $('#fillChatSendBtn');

  send?.addEventListener('click', handleSend);
  
  input?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSend();
    }
  });

  $('#resetFillChatBtn')?.addEventListener('click', resetChat);

  document.addEventListener('switch-to-create', (e) => {
    const text = e.detail.text;
    const container = $('#fillChatMessages');
    if (container) container.innerHTML = '';
    
    botType('<i class="fas fa-hand-sparkles" style="color: var(--emerald); margin-right: 6px;"></i> Welcome to the Create Assistant!').then(() => {
      userSay(text);
      checkCurrentState();
    });
  });

  $('#fillCsvUpload').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      userSay(`📊 Uploaded: ${file.name}`);
    }
  });

  document.addEventListener('csv-loaded', (e) => {
    const rowsCount = e.detail.count;
    const cols = e.detail.cols.slice(0, 4).join(', ');
    
    botType(`Got it! I loaded <b>${rowsCount}</b> rows of data. I can see columns like: <i>${cols}...</i>`).then(() => {
      if (state.fill.templates.length > 0) {
        botType("You already have a template selected. Would you like to process this data now?").then(() => {
          addQuickReplies([
            { label: "Yes, Process Now", action: 'process', icon: "fa-bolt" },
            { label: "Change Template", action: 'select_tpl', icon: "fa-file-signature" }
          ]);
        });
      } else {
        botType("Now, let's pick a template so I know how to print these labels.").then(() => {
          addQuickReplies([{ label: "Select Template", action: 'select_tpl', icon: "fa-file-signature" }]);
        });
      }
    });
  });

  setTimeout(() => {
    if ($('#fillChatMessages').children.length === 0) {
      resetChat();
    }
  }, 500);
}

function startProcessing(force = false) {
  const rows = getMergedRows();
  
  if (state.fill.templates.length === 0) {
    botType("Hold on! I see your data, but you haven't selected a template yet. I need a template to know how to format the labels.").then(() => {
      addQuickReplies([{ label: "Select Template", action: 'select_tpl', icon: "fa-file-signature" }]);
    });
    return;
  }

  if (rows.length === 0) {
    botType("I'm ready to print, but I don't see any data! Please upload a CSV file first.").then(() => {
      addQuickReplies([{ label: "Upload CSV", action: 'upload_csv', icon: "fa-file-csv" }]);
    });
    return;
  }

  const tStats = getTrackingStats();
  
  if (!force) {
    if (tStats.available === 0) {
      botType(`⚠️ <b>Wait a second!</b> You want to generate ${rows.length} labels, but you have <b>0 trackings available</b> in your active pool.`).then(() => {
        botType("Please go to 'Manage Trackings' to upload some, or ask an Admin to assign trackings to your account.").then(() => {
          addQuickReplies([{ label: "Manage Trackings", action: 'manage_trackings', icon: "fa-truck-fast" }]);
        });
      });
      return;
    }
    
    if (tStats.available < rows.length) {
      botType(`⚠️ <b>Heads up:</b> You have ${rows.length} rows, but only <b>${tStats.available} trackings available</b>. I will only be able to process ${tStats.available} labels.`).then(() => {
        addQuickReplies([
          { label: "Process What I Have", action: 'force_process', icon: "fa-play" },
          { label: "Cancel", action: 'reset', icon: "fa-xmark" }
        ]);
      });
      return;
    }
  }

  if (force && tStats.available < rows.length) {
    botType(`Processing with the ${tStats.available} trackings we have available...`).then(() => {
      $('#shipProcessBtn').click();
    });
  } else {
    botType(`Perfect! You have ${rows.length} rows and ${tStats.available} trackings available. Starting the batch now...`).then(() => {
      $('#shipProcessBtn').click();
    });
  }
}

function checkCurrentState() {
  const rows = getMergedRows();
  const hasTpl = state.fill.templates.length > 0;

  if (hasTpl && rows.length > 0) {
    botType(`Welcome back! I still have your <b>${rows.length} rows</b> and the <b>${state.fill.templates[0].name}</b> template loaded. Ready to process?`).then(() => {
      addQuickReplies([
        { label: "Process Now", action: 'process', icon: "fa-bolt" },
        { label: "Start Over", action: 'reset', icon: "fa-rotate-left" }
      ]);
    });
  } else if (hasTpl) {
    botType(`Welcome back! The <b>${state.fill.templates[0].name}</b> template is loaded. Now just upload your CSV data.`).then(() => {
      addQuickReplies([{ label: "Upload CSV", action: 'upload_csv', icon: "fa-file-csv" }]);
    });
  } else if (rows.length > 0) {
    botType(`Welcome back! I see you uploaded <b>${rows.length} rows</b>, but we still need to pick a template.`).then(() => {
      addQuickReplies([{ label: "Select Template", action: 'select_tpl', icon: "fa-file-signature" }]);
    });
  } else {
    showStartOptions();
  }
}

function resetChat() {
  context = 'start';
  const container = $('#fillChatMessages');
  if (container) container.innerHTML = '';
  botType('<i class="fas fa-hand-sparkles" style="color: var(--emerald); margin-right: 6px;"></i> Welcome to the Create Assistant! What would you like to do?').then(() => {
    showStartOptions();
  });
}

async function handleSend() {
  const input = $('#fillChatInput');
  const text = input.value.trim();
  if (!text) return;

  const lower = text.toLowerCase();

  if (lower.includes('map')) {
    input.value = '';
    const container = $('#fillChatMessages');
    if (container) container.innerHTML = ''; 
    
    botType('<i class="fas fa-hand-sparkles" style="color: var(--emerald); margin-right: 6px;"></i> Welcome to the Create Assistant!').then(() => {
      userSay(text);
      botType("Switching to the Admin Map interface...").then(() => {
        setTimeout(() => {
          document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
          document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
          document.getElementById('tabBtnMap').classList.add('active');
          document.getElementById('panel-map').classList.add('active');
          
          document.getElementById('mapLayout').classList.remove('full-chat-mode');
          document.getElementById('backToChatBtn').style.display = 'inline-flex';

          document.dispatchEvent(new CustomEvent('switch-to-map', { detail: { text } }));
        }, 400);
      });
    });
    return;
  }

  userSay(text);
  input.value = '';

  if (context === 'manage_tracking') {
    const res = await addManualTrackings(text);
    if (res.success) {
      botType(`✅ Added ${res.added} tracking(s) to active pool.`).then(() => {
        if (res.skipped > 0) botType(`⚠️ Skipped ${res.skipped} (used or duplicate).`);
        openTrackingPanel();
      });
    } else {
      if (res.skipped > 0) botType(`⚠️ All ${res.skipped} tracking(s) were skipped (already used).`);
      else botType("❌ No valid tracking numbers found.");
    }
    return;
  }

  if (lower.includes('reset') || lower.includes('start over')) resetChat();
  else if (lower.includes('process') || lower.includes('generate')) startProcessing(false);
  else if (lower.includes('help')) botType("I can help you manage trackings, select templates, and generate labels. Just use the buttons below!").then(showStartOptions);
  else botType("I didn't quite catch that. Try asking me to 'process', 'reset', or use the buttons below.");
}

function showStartOptions() {
  context = 'start';
  addQuickReplies([
    { label: "Manage Trackings", action: 'manage_trackings', icon: "fa-truck-fast" },
    { label: "Start Creating", action: 'select_tpl', icon: "fa-rocket" }
  ]);
}

function showTemplateOptions() {
  botType("Please select a template:").then(async () => {
    await refreshTemplateDropdown(); 
    
    const container = $('#fillChatMessages');
    const wrap = document.createElement('div');
    wrap.className = 'quick-replies';

    const options = Array.from($('#fillTemplateSelect').options).filter(o => o.value !== '');
    
    if (options.length === 0) {
      botType("No templates found. Please create one in the Admin tab first.").then(showStartOptions);
      return;
    }

    options.forEach(opt => {
      const btn = document.createElement('button');
      btn.className = 'quick-reply-btn';
      btn.innerHTML = `<i class="fas fa-file-invoice"></i> <span>${opt.text}</span>`;
      btn.onclick = () => {
        $('#fillTemplateSelect').value = opt.value;
        $('#fillTemplateSelect').dispatchEvent(new Event('change'));
        userSay(`Selected: ${opt.text}`);
        
        const tSelect = $('#trackingSeriesSelect');
        const tKeys = tSelect ? Array.from(tSelect.options).map(o => o.value).filter(Boolean) : [];

        if (tKeys.length > 1) {
          showTrackingSeriesSelect(tKeys);
        } else {
          if (tKeys.length === 1) {
            $('#trackingSeriesSelect').value = tKeys[0];
            $('#trackingSeriesSelect').dispatchEvent(new Event('change'));
          }
          promptCsvUpload();
        }
      };
      wrap.appendChild(btn);
    });

    const backBtn = document.createElement('button');
    backBtn.className = 'quick-reply-btn';
    backBtn.innerHTML = `<i class="fas fa-arrow-left"></i> <span>Back</span>`;
    backBtn.onclick = () => showStartOptions();
    wrap.appendChild(backBtn);

    container.appendChild(wrap);
    container.scrollTop = container.scrollHeight;
  });
}

function showTrackingSeriesSelect(keys) {
  botType("I see multiple tracking series. Which tracking series should we use for this batch?").then(() => {
    const container = $('#fillChatMessages');
    const wrap = document.createElement('div');
    wrap.className = 'quick-replies';

    keys.forEach(k => {
      const btn = document.createElement('button');
      btn.className = 'quick-reply-btn';
      btn.innerHTML = `<i class="fas fa-boxes-stacked"></i> <span>Series ${k}</span>`;
      btn.onclick = () => {
        $('#trackingSeriesSelect').value = k;
        $('#trackingSeriesSelect').dispatchEvent(new Event('change'));
        userSay(`Using tracking series ${k}`);
        promptCsvUpload();
      };
      wrap.appendChild(btn);
    });
    
    container.appendChild(wrap);
    container.scrollTop = container.scrollHeight;
  });
}

function promptCsvUpload() {
  botType("Template selected! Now please upload your CSV data.").then(() => {
    addQuickReplies([{ label: "Upload CSV Data", action: 'upload_csv', icon: "fa-file-csv" }]);
  });
}

function manageTrackings() {
  context = 'manage_tracking';
  botType("Manage Trackings: You can paste tracking numbers here (one per line), or choose an option below.").then(() => {
    // We trigger the panel to open directly
    document.dispatchEvent(new CustomEvent('open-tracking-panel'));
    
    addQuickReplies([
      { label: "Back to Chat", action: 'back', icon: "fa-arrow-left" }
    ]);
  });
}

function showDoneOptions() {
  botType("✅ Processing Complete! Your files are ready. Please use the download buttons on the right side of the screen.").then(() => {
    addQuickReplies([
      { label: "Start Over", action: 'reset', icon: "fa-house" }
    ]);
  });
}

function addQuickReplies(replies) {
  const container = $('#fillChatMessages');
  const wrap = document.createElement('div');
  wrap.className = 'quick-replies';
  
  replies.forEach(r => {
    const btn = document.createElement('button');
    btn.className = 'quick-reply-btn';
    btn.innerHTML = `<i class="fas ${r.icon || 'fa-angle-right'}"></i> <span>${r.label}</span>`;
    btn.onclick = async () => {
      if (r.action !== 'back' && r.action !== 'reset' && r.action !== 'undo_batch') userSay(r.label);

      if (r.action === 'manage_trackings') manageTrackings();
      else if (r.action === 'select_tpl') showTemplateOptions();
      else if (r.action === 'upload_csv') $('#fillCsvUpload').click();
      else if (r.action === 'process') startProcessing(false);
      else if (r.action === 'force_process') startProcessing(true);
      
      else if (r.action === 'reset') resetChat();
      else if (r.action === 'back') showStartOptions();
    };
    wrap.appendChild(btn);
  });
  
  container.appendChild(wrap);
  container.scrollTop = container.scrollHeight;
}

function addMessage(text, sender = 'bot') {
  const container = $('#fillChatMessages');
  if (!container) return;
  const msg = document.createElement('div');
  msg.className = `msg ${sender}`;
  msg.innerHTML = text;
  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
}

function botSay(text) { addMessage(text, 'bot'); }
function userSay(text) { addMessage(text, 'user'); }

async function botType(text) {
  const container = $('#fillChatMessages');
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

document.addEventListener('process-complete', (e) => {
  if (e.detail.tracked > 0) showDoneOptions();
});