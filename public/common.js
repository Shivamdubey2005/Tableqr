const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, { method, headers: body || method !== 'GET' ? { 'Content-Type': 'application/json' } : {},
    body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Kuch gadbad hui'); e.status = res.status; throw e; }
  return data;
}
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.style.display = 'none'), 2600);
}
window.addEventListener('unhandledrejection', e => toast(e.reason?.message || 'Error'));
// Photo ko chhota karke bhejna
async function shrink(file, max = 700) {
  if (!file) return '';
  const img = await createImageBitmap(file), s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = img.width * s; c.height = img.height * s;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.78);
}
function qrImage(text) { const qr = qrcode(0, 'M'); qr.addData(unescape(encodeURIComponent(text))); qr.make(); return qr.createDataURL(6, 24); }
const thumb = i => i.img ? `<img class="thumb" src="/img/${i.id}?v=${i.ver}" alt="">` : `<span class="thumb">${esc(i.emoji)}</span>`;

// App install (PWA)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
let installEv; const box = document.getElementById('install');
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEv = e; if (box) box.hidden = false; });
if (box) {
  const ios = /iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone;
  if (ios) { box.hidden = false; box.onclick = () => alert('iPhone: Safari mein Share button dabayein, phir "Add to Home Screen" chunein.'); }
  else box.onclick = async () => { if (installEv) { installEv.prompt(); installEv = null; box.hidden = true; } };
}
