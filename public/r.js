const slug = location.pathname.split('/')[2], params = new URLSearchParams(location.search);
const t = params.get('t'), k = params.get('k');
let guest = '';
try { guest = localStorage.getItem('guest') || ''; } catch {}
if (!guest) { guest = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem('guest', guest); } catch {} }
let pay = null, billHtml = '', data, cart = {}, cat = 'All', orders = [], stars = 0, tags = new Set(), reviewed = false;
const money = n => data.info.currency + Number(n).toLocaleString('en-IN');
const post = (action, body) => api(`/r/${slug}/${action}`, 'POST', { t, k, guest, ...body });

async function load() {
  data = await api(`/r/${slug}` + (t ? `?t=${encodeURIComponent(t)}&k=${encodeURIComponent(k)}` : ''));
  renderMenu(); renderCart();
}
function renderPage() {
  const i = data.info; document.title = i.name;
  document.documentElement.style.setProperty('--accent', i.color);
  if (i.cover) $('#cover').style.backgroundImage = `url("${i.cover}")`;
  $('#head').innerHTML = `<div class="row">${i.logo ? `<img class="thumb" src="${esc(i.logo)}" alt="">` : ''}<div class="grow"><h1 style="font-size:28px">${esc(i.name)}</h1><div class="mute">${esc(i.tagline)}</div></div>
    ${data.table ? `<span class="pill">TABLE ${data.table}</span>` : ''}</div>`;
  if (data.table) {
    $('#services').innerHTML = `<h2>One tap services</h2><div class="card row between"><div>🛎 <b>Call a waiter</b></div><button id="call">Tap</button></div>
      ${i.wifiName ? `<div class="card row between" style="margin-top:10px"><div class="grow">📶 <b>${esc(i.wifiName)}</b><div class="mute">Password: ${esc(i.wifiPass)}</div></div><button class="small ghost" id="copy">Copy</button></div>` : ''}`;
    renderReview();
  }
  const link = (href, label) => href ? `<a class="btn ghost" href="${esc(href)}" target="_blank" rel="noopener">${label}</a>` : '';
  $('#about').innerHTML = `<h2>About us</h2><div class="card"><p>${esc(i.about)}</p>${i.address ? `<p>📍 ${esc(i.address)}</p>` : ''}${i.hours ? `<p>🕒 ${esc(i.hours)}</p>` : ''}
    <div class="row" style="margin-top:10px">${i.phone ? `<a class="btn" href="tel:${esc(i.phone)}">📞 Call</a>` : ''}${link(i.whatsapp && 'https://wa.me/' + i.whatsapp, '💬 WhatsApp')}${link(i.mapUrl, '🗺 Directions')}${link(i.instagram, '📸 Instagram')}</div></div>`;
}
function renderMenu() {
  const cats = ['All', ...new Set(data.items.map(i => i.category))];
  $('#cats').innerHTML = cats.map(c => `<button class="small ${c === cat ? '' : 'ghost'}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  $('#menu').innerHTML = data.items.filter(i => cat === 'All' || i.category === cat).map(i => {
    if (!i.stock) delete cart[i.id];
    const n = cart[i.id] || 0;
    const control = !i.stock ? '<span class="mute">Sold out</span>' : !data.table ? ''
      : n ? `<button class="small ghost" data-minus="${i.id}">−</button><b>${n}</b><button class="small" data-plus="${i.id}">+</button>` : `<button class="small" data-plus="${i.id}" aria-label="Add">+</button>`;
    return `<div class="card row" style="margin-bottom:10px;flex-wrap:nowrap;${i.stock ? '' : 'opacity:.55'}">${thumb(i)}<div class="grow"><b>${i.veg ? '🟢' : '🔴'} ${esc(i.name)}</b><div class="mute">${esc(i.descr)}</div><b>${money(i.price)}</b></div><div class="row" style="flex-wrap:nowrap;gap:8px">${control}</div></div>`;
  }).join('') || '<p class="mute">Menu jaldi aa raha hai.</p>';
}
function renderCart() {
  const lines = Object.entries(cart).map(([id, n]) => [data.items.find(i => i.id == id), n]).filter(([i]) => i);
  $('#cartBar').hidden = !lines.length;
  $('#cartInfo').textContent = `${lines.reduce((a, [, n]) => a + n, 0)} items · ${money(lines.reduce((a, [i, n]) => a + i.price * n, 0))}`;
}
function renderOrders() {
  const STEPS = ['new', 'preparing', 'ready', 'served'], LABEL = ['Received', 'Preparing', 'Ready', 'Served'];
  $('#orders').innerHTML = orders.filter(o => !o.paid || o.status !== 'served').map(o => `<div class="card" style="margin-top:14px"><div class="row between"><b>Order #${o.no}</b>
    <span class="mute">${o.status === 'cancelled' ? 'Cancelled' : 'Andazan ' + esc(data.info.prep)}</span></div>
    ${o.status === 'cancelled' ? '' : `<div class="steps">${LABEL.map((l, i) => `<span class="${i <= STEPS.indexOf(o.status) ? 'on' : ''}">${l}</span>`).join('')}</div>`}</div>`).join('');

  renderBill();
}
function renderBill() {
  const due = orders.filter(o => !o.paid && o.status !== 'cancelled');
  let html = '';
  if (!due.length) {
    if (orders.some(o => o.paid)) html = '<div class="card" style="margin-top:20px;text-align:center;color:var(--green)"><b>✓ PAID — Dhanyavaad!</b></div>';
  } else {
    const sum = key => Math.round(due.reduce((a, o) => a + o[key], 0) * 100) / 100, method = due.every(o => o.method === due[0].method) ? due[0].method : null;
    html = `<h2>Your bill</h2><div class="receipt">${due.flatMap(o => o.lines).map(l => `<div class="row between"><span>${l.qty}× ${esc(l.name)}</span><span>${money(l.qty * l.price)}</span></div>`).join('')}
      <hr><div class="row between"><span>Subtotal</span><span>${money(sum('subtotal'))}</span></div><div class="row between"><span>Tax</span><span>${money(sum('tax'))}</span></div>
      <div class="row between"><b>TOTAL</b><b>${money(sum('total'))}</b></div></div>
      <div class="row" style="margin-top:10px">${['Online', 'Cash', 'Counter'].filter(m => m !== 'Online' || pay).map(m => `<button class="${method === m ? '' : 'ghost'}" data-pay="${m}">${m === 'Online' ? 'UPI QR' : m}</button>`).join('')}</div>`;
    if (method === 'Online' && pay) {
      const qr = qrImage(pay.link);
      const msg = `Namaste, maine Table ${data.table} ka bill ₹${pay.amount} UPI se pay kiya hai (${pay.note}). Screenshot bhej raha/rahi hoon.`;
      html += `<div class="qr" style="margin-top:12px"><b>${esc(data.info.name)}</b><br><img src="${qr}" alt="Bill ka UPI QR"><br><b style="font-size:22px">₹${pay.amount}</b><br><small>${esc(pay.upi)}<br>${esc(pay.note)}</small></div>
        <div class="row" style="margin-top:10px;justify-content:center"><a class="btn ghost" href="${qr}" download="bill-qr.gif">⬇ QR save karein</a><button class="ghost" id="copyUpi">UPI ID copy</button><a class="btn" href="${esc(pay.link)}">UPI app kholein</a></div>
        <p class="mute">Dusre phone se QR scan karein, ya QR save karke apne UPI app mein gallery se kholein. App button fail ho to QR use karein. Pay karne se pehle naam aur amount check karein.</p>
        ${data.info.whatsapp ? `<a class="btn green" style="background:var(--green)" target="_blank" rel="noopener" href="https://wa.me/${esc(data.info.whatsapp)}?text=${encodeURIComponent(msg)}">💬 Restaurant ko WhatsApp par batayein</a>` : ''}`;
    } else if (method) html += '<p class="mute">Staff ko bata diya gaya hai.</p>';
  }
  if (html !== billHtml) $('#bill').innerHTML = billHtml = html;
}
function renderReview() {
  const url = data.info.reviewUrl;
  const google = url ? `<a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener" style="margin-top:10px">G · Review us on Google →</a>` : '';
  if (reviewed) { $('#review').innerHTML = `<div class="card" style="margin-top:20px;text-align:center"><b>Review ke liye shukriya!</b><br>${google}</div>`; return; }
  const comment = $('#comment')?.value || '';
  $('#review').innerHTML = `<h2>How was your meal?</h2><div class="card" style="text-align:center"><div class="stars">${[1, 2, 3, 4, 5].map(n => `<button class="${n <= stars ? 'on' : ''}" data-star="${n}" aria-label="${n} star">★</button>`).join('')}</div>
    <div class="row" style="justify-content:center">${['Tasty food', 'Fast service', 'Great ambience'].map(x => `<button class="small ${tags.has(x) ? '' : 'ghost'}" data-tag="${x}">${x}</button>`).join('')}</div>
    <textarea id="comment" rows="2" maxlength="500" placeholder="Kuch likhna chahein?" style="margin:10px 0">${esc(comment)}</textarea><button id="submitReview" ${stars ? '' : 'disabled'}>Submit</button><br>${google}</div>`;
}
async function poll() { if (data?.table) { ({ orders, pay } = await api(`/r/${slug}/mine?t=${t}&k=${k}&guest=${guest}`)); renderOrders(); } }

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.cat) { cat = d.cat; renderMenu(); }
  if (d.plus) { cart[d.plus] = Math.min(50, (cart[d.plus] || 0) + 1); renderMenu(); renderCart(); }
  if (d.minus) { if (--cart[d.minus] <= 0) delete cart[d.minus]; renderMenu(); renderCart(); }
  if (b.id === 'send') {
    b.disabled = true;
    try {
      const r = await post('order', { cart: Object.entries(cart).map(([id, qty]) => ({ id, qty })), note: $('#note').value });
      cart = {}; $('#note').value = ''; renderMenu(); renderCart(); await poll(); toast(`Order confirmed #${r.no}`); scrollTo({ top: 0, behavior: 'smooth' });
    } finally { b.disabled = false; }
  }
  if (b.id === 'call') { await post('call', {}); b.textContent = 'Sent ✓'; b.className = 'green'; toast('Waiter ko bata diya'); }
  if (b.id === 'copy') { await navigator.clipboard.writeText(data.info.wifiPass); b.textContent = 'Copied ✓'; }
  if (b.id === 'copyUpi') { await navigator.clipboard.writeText(pay.upi); toast('UPI ID copy ho gayi'); }
  if (d.pay) { await post('pay', { method: d.pay }); await poll(); }
  if (d.star) { stars = Number(d.star); renderReview(); }
  if (d.tag) { tags.has(d.tag) ? tags.delete(d.tag) : tags.add(d.tag); renderReview(); }
  if (b.id === 'submitReview') { await post('review', { stars, tags: [...tags], comment: $('#comment').value }); reviewed = true; renderReview(); }
});
(async () => {
  try { await load(); } catch (e) { $('#head').innerHTML = `<h2>${esc(e.message)}</h2>`; return; }
  renderPage(); await poll();
  // Order chal raha ho to har 4 sec, warna har 15 sec. Tab chhupa ho to kuch nahi.
  let last = Date.now();
  const active = () => orders.some(o => !o.paid && o.status !== 'cancelled');
  setInterval(() => { if (!document.hidden && Date.now() - last >= (active() ? 4000 : 15000) - 100) { last = Date.now(); poll().catch(() => {}); } }, 1000);
  setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60000);
})();
