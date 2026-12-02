export function showStatus(el, msg, type = 'ok') {
  if (!el) return;
  el.style.display = 'flex';
  el.className = 'status' + (type === 'err' ? ' err' : type === 'info' ? ' info' : '');
  el.innerHTML = `<i class="fas ${type === 'err' ? 'fa-triangle-exclamation' : type === 'info' ? 'fa-circle-info' : 'fa-circle-check'}"></i> ${msg}`;
}