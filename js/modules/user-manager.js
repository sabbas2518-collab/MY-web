import { getToken, isAdmin } from '../core/auth.js';
import { $, escapeHtml } from '../utils/dom.js';

export function initUserManager() {
  if (!isAdmin()) return;

  $('#openUserModalBtn')?.addEventListener('click', openModal);
  document.querySelectorAll('[data-user-close]').forEach(el => {
    el.addEventListener('click', () => $('#userModal').classList.add('hidden'));
  });
  $('#createUserBtn')?.addEventListener('click', createUser);

  // Assign Tracking Logic
  $('#openAssignTrackingBtn')?.addEventListener('click', openAssignModal);
  document.querySelectorAll('[data-assign-close]').forEach(el => {
    el.addEventListener('click', () => $('#assignTrackingModal').classList.add('hidden'));
  });

  $('#assignTrackingFile')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      $('#assignFileLabel').textContent = file.name;
      checkAssignReady();
    }
  });

  $('#assignTrackingUser')?.addEventListener('change', checkAssignReady);
  $('#btnSubmitAssign')?.addEventListener('click', submitAssignTrackings);
}

function checkAssignReady() {
  const user = $('#assignTrackingUser').value;
  const file = $('#assignTrackingFile').files[0];
  $('#btnSubmitAssign').disabled = !(user && file);
}

async function openAssignModal() {
  $('#assignTrackingModal').classList.remove('hidden');
  $('#assignTrackingUser').innerHTML = '<option value="">Loading users...</option>';
  $('#assignFileLabel').textContent = 'Choose File...';
  $('#assignTrackingFile').value = '';
  $('#btnSubmitAssign').disabled = true;

  try {
    const res = await fetch('/api/users', { headers: { 'Authorization': `Bearer ${getToken()}` } });
    if (!res.ok) throw new Error('Failed to load users');
    const users = await res.json();
    
    $('#assignTrackingUser').innerHTML = '<option value="">— Select a user —</option>' + 
      users.filter(u => u.role !== 'admin').map(u => `<option value="${u.username}">${u.username}</option>`).join('');
  } catch (e) {
    $('#assignTrackingUser').innerHTML = '<option value="">Error loading users</option>';
  }
}

async function submitAssignTrackings() {
  const targetUser = $('#assignTrackingUser').value;
  const file = $('#assignTrackingFile').files[0];
  if (!targetUser || !file) return;

  const btn = $('#btnSubmitAssign');
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Assigning...';
  btn.disabled = true;

  try {
    // 1. Read the Excel file
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    
    // Extract all valid trackings from the first column
    const newTrackings = [];
    for (let r = 0; r < rows.length; r++) {
      const val = String(rows[r][0] || '').replace(/[^a-zA-Z0-9]/g, '').trim();
      if (val.length >= 5) newTrackings.push(val);
    }
    
    if (newTrackings.length === 0) throw new Error('No valid trackings found in file');

    // 2. Fetch target user's existing data
    const resGet = await fetch(`/api/trackings?targetUser=${targetUser}`, {
      headers: { 'Authorization': `Bearer ${getToken()}` }
    });
    let userData = { series: {}, activeSeries: '' };
    if (resGet.ok) userData = await resGet.json();

    // 3. Merge new trackings
    if (!userData.series) userData.series = {};
    
    let addedCount = 0;
    newTrackings.forEach(trk => {
      const prefix = trk.slice(0, 4);
      if (!userData.series[prefix]) {
        userData.series[prefix] = { all: [], used: {}, history: [], currentBatch: [] };
      }
      const s = userData.series[prefix];
      const usedSet = new Set([...Object.keys(s.used), ...s.history]);
      
      if (!s.all.includes(trk) && !usedSet.has(trk)) {
        s.all.push(trk);
        addedCount++;
      }
    });

    if (!userData.activeSeries) {
      userData.activeSeries = Object.keys(userData.series)[0] || '';
    }

    // 4. Save back to server
    userData.targetUser = targetUser; // Tells API to write to target user's file
    
    const resPost = await fetch('/api/trackings', {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getToken()}` 
      },
      body: JSON.stringify(userData)
    });

    if (!resPost.ok) throw new Error('Failed to save trackings');

    alert(`Successfully assigned ${addedCount} new trackings to ${targetUser}!`);
    $('#assignTrackingModal').classList.add('hidden');
    
  } catch (err) {
    alert('Error: ' + err.message);
  } finally {
    btn.innerHTML = 'Assign';
    btn.disabled = false;
  }
}

// --- Existing User Logic ---
function openModal() {
  $('#userModal').classList.remove('hidden');
  loadUsers();
}

async function loadUsers() {
  const list = $('#userList');
  list.innerHTML = '<div class="hint">Loading...</div>';
  try {
    const res = await fetch('/api/users', {
      headers: { 'Authorization': `Bearer ${getToken()}` }
    });
    if (!res.ok) throw new Error('Failed to load');
    const users = await res.json();
    
    list.innerHTML = '';
    users.forEach(u => {
      const row = document.createElement('div'); row.className = 'tracking-row';
      row.innerHTML = `
        <div>
          <div style="font-weight:bold;">${escapeHtml(u.username)}</div>
          <div class="hint">${u.role}</div>
        </div>
      `;
      if (u.username !== 'admin') {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn btn-soft btn-sm'; delBtn.style.color = 'var(--rose)';
        delBtn.innerHTML = '<i class="fas fa-trash-can"></i>';
        delBtn.addEventListener('click', () => deleteUser(u.username));
        row.appendChild(delBtn);
      }
      list.appendChild(row);
    });
  } catch (e) {
    list.innerHTML = `<div class="hint" style="color:red;">Error loading users: ${e.message}</div>`;
  }
}

async function createUser() {
  const username = $('#newUsername').value.trim();
  const password = $('#newPassword').value.trim();
  const role = $('#newRole').value;

  if (!username || !password) return alert('Username and password required');

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` },
      body: JSON.stringify({ username, password, role })
    });
    if (!res.ok) throw new Error(await res.text());
    
    $('#newUsername').value = '';
    $('#newPassword').value = '';
    loadUsers();
  } catch (e) {
    alert('Failed to create user: ' + e.message);
  }
}

async function deleteUser(username) {
  if (!confirm(`Delete user ${username}?`)) return;
  try {
    await fetch(`/api/users?username=${username}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${getToken()}` }
    });
    loadUsers();
  } catch (e) {
    alert('Failed to delete user');
  }
}