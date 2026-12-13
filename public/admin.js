let me, live, editing = null;
const openQR = new Set();
const TABS = { live: '📊 Dashboard', menu: '🍔 Menu', info: '🏪 Restaurant detail', qr: '▦ Table QR', reviews: '⭐ Reviews' };
const money = n => me.info.currency + Number(n).toLocaleString('en-IN');

function tab(t) {
  for (const k in TABS) $('#s-' + k).hidden = k !== t;
  $('#nav').innerHTML = Object.entries(TABS).map(([k, v]) => `<button class="${k === t ? '' : 'ghost'}" data-tab="${k}">${v}</button>`).join('');
}
async function load() {
  try { me = await api('/owner/me'); } catch (e) { if (e.status === 401) location.href = '/'; throw e; }
  $('#rname').textContent = me.info.name; $('#site').href = '/r/' + me.slug;
  renderItems(); renderQR();
}
function fillInfo() {
  const f = $('#infoForm');
  for (const [k, v] of Object.entries(me.info)) if (f.elements[k]) f.elements[k].value = v;
}
function renderItems() {
  $('#items').innerHTML = me.items.map(i => `<div class="card"><div class="row" style="flex-wrap:nowrap">${thumb(i)}
    <div class="grow"><b>${esc(i.name)}</b><div class="mute">${esc(i.category)} · ${money(i.price)}</div><div class="mute">${i.stock ? 'In stock' : 'Out of stock'}</div></div>
    <button class="switch ${i.stock ? 'on' : ''}" data-stock="${i.id}" aria-label="Stock"></button></div>
    <div class="row" style="margin-top:10px"><button class="small ghost" data-edit="${i.id}">Edit</button><button class="small ghost" data-del="${i.id}">Delete</button></div></div>`).join('')
    || '<p class="mute">Abhi koi item nahi. Upar se pehla item jodein.</p>';
}
function renderQR() {
  $('#localWarn').hidden = !['localhost', '127.0.0.1'].includes(location.hostname);
  $('#qrs').innerHTML = me.tableKeys.map((k, i) => {
    const link = `${location.origin}/r/${me.slug}?t=${i + 1}&k=${k}`, qr = qrcode(0, 'M');
    qr.addData(link); qr.make();
    return `<div class="qr"><b>${esc(me.info.name)}</b><br><img src="${qr.createDataURL(6, 12)}" alt="Table ${i + 1} QR"><br><b>TABLE ${i + 1}</b><br><small>Scan to order</small>
      <br><a class="noprint" href="${esc(link)}" target="_blank" style="color:#8a5a00;font-size:12px">Test link kholein</a></div>`;
  }).join('');
}
async function refresh() {
  live = await api('/owner/live');
  const s = live.stats;
  $('#stats').innerHTML = [[s.orders, 'Aaj ke orders'], [s.busy, 'Busy tables'], [money(s.sales), 'Aaj ki sales'], [s.items, 'Menu items']]
    .map(([v, l]) => `<div class="card stat"><b>${v}</b><span class="mute">${l}</span></div>`).join('');
  $('#calls').innerHTML = live.calls.map(c => `<div class="card row between"><b>🛎 Table ${c.tbl} · ${esc(c.reason)}</b><button class="small green" data-call="${c.id}">Done</button></div>`).join('') || '<p class="mute">Koi call nahi.</p>';
  const tables = {};
  live.active.filter(o => !o.paid).forEach(o => (tables[o.tbl] ||= []).push(o));
  $('#bills').innerHTML = Object.entries(tables).map(([t, list]) => `<div class="receipt"><b>Table ${t}</b><hr>
    ${list.map(o => `<div class="row between"><span>#${o.no} ${o.lines.map(l => `${l.qty}× ${esc(l.name)}`).join(', ')}</span><span>${money(o.total)}</span></div>
      <small>${o.status}${o.method ? ' · payment: ' + o.method : ''}</small><br>
      <button class="small green" data-paid="${o.id}">Paise mil gaye ✓</button> <button class="small" data-cancel="${o.id}">Cancel order</button>`).join('<hr>')}
    <hr><div class="row between"><b>TOTAL</b><b>${money(list.reduce((a, o) => a + o.total, 0).toFixed(2))}</b></div>
    ${live.payBills[t] ? `<button class="small" data-billqr="${t}">▦ Bill ka UPI QR dikhayein</button>${openQR.has(t) ? `<div style="text-align:center"><img src="${qrImage(live.payBills[t].link)}" alt="UPI QR" style="width:100%;max-width:220px"><br><b>₹${live.payBills[t].amount}</b><br><small>${esc(live.payBills[t].upi)}</small></div>` : ''}` : ''}</div>`).join('') || '<p class="mute">Koi bill pending nahi.</p>';
  const max = Math.max(1, ...live.week.map(d => d.sales));
  $('#bars').innerHTML = live.week.map(d => `<div style="height:${(d.sales / max) * 100}%" title="${money(d.sales)}"></div>`).join('');
  $('#barLabels').innerHTML = live.week.map(d => `<span>${new Date(d.day).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</span>`).join('');
  $('#report').href = `https://wa.me/${me.info.whatsapp}?text=` + encodeURIComponent(`${me.info.name} - aaj ki report\nOrders: ${s.orders}\nSales (paid): ${money(s.sales)}`);
  $('#waState').textContent = live.waOn ? `Naye order ka automatic alert +${me.info.whatsapp} par jayega.` : 'Automatic alert abhi band hai (website admin ko WhatsApp API jodni hogi).';
  $('#reviews').innerHTML = live.reviews.map(r => `<div class="card"><b style="color:var(--accent)">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</b>
    <div>${esc(r.comment)}</div><div class="mute">${esc(r.tags)} · Table ${r.tbl} · ${new Date(r.created).toLocaleDateString('en-IN')}</div></div>`).join('') || '<p class="mute">Abhi koi review nahi.</p>';
}
function resetItem() { editing = null; $('#itemForm').reset(); $('#itemTitle').textContent = 'Naya item jodein'; $('#cancelEdit').hidden = true; }

document.addEventListener('click', async e => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if (d.tab) tab(d.tab);
  if (d.stock) { const i = me.items.find(x => x.id == d.stock); await api('/owner/items/' + i.id, 'PATCH', { stock: !i.stock }); await load(); }
  if (d.edit) {
    const i = me.items.find(x => x.id == d.edit), f = $('#itemForm'); resetItem(); editing = i.id;
    for (const k of ['name', 'price', 'category', 'descr', 'emoji']) f.elements[k].value = i[k];
    f.elements.veg.checked = !!i.veg; $('#itemTitle').textContent = 'Item edit karein'; $('#cancelEdit').hidden = false; f.scrollIntoView({ behavior: 'smooth' });
  }
  if (d.del && confirm('Item delete karein?')) { await api('/owner/items/' + d.del, 'DELETE'); await load(); }
  if (d.billqr) { openQR.has(d.billqr) ? openQR.delete(d.billqr) : openQR.add(d.billqr); await refresh(); }
  if (d.call) { await api('/owner/calls/' + d.call, 'PATCH'); await refresh(); }
  if (d.paid) { await api('/owner/orders/' + d.paid, 'PATCH', { paid: true }); await refresh(); }
  if (d.cancel && confirm('Order cancel karein?')) { await api('/owner/orders/' + d.cancel, 'PATCH', { status: 'cancelled' }); await refresh(); }
});
$('#cancelEdit').onclick = resetItem;
$('#itemForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target, body = Object.fromEntries(new FormData(f));
  body.veg = f.elements.veg.checked; body.image = await shrink(f.elements.photo.files[0]); delete body.photo;
  await api('/owner/items' + (editing ? '/' + editing : ''), editing ? 'PUT' : 'POST', body);
  resetItem(); await load(); toast('Item save ho gaya');
};
$('#infoForm').onsubmit = async e => {
  e.preventDefault(); const f = e.target, body = Object.fromEntries(new FormData(f));
  delete body.logoFile; delete body.coverFile;
  if (f.elements.logoFile.files[0]) body.logo = await shrink(f.elements.logoFile.files[0], 250);
  if (f.elements.coverFile.files[0]) body.cover = await shrink(f.elements.coverFile.files[0], 1100);
  await api('/owner/info', 'PUT', body); await load(); fillInfo(); toast('Details save ho gayi');
};
$('#logout').onclick = async () => { await api('/logout', 'POST'); location.href = '/'; };
function gate(m) {
  document.querySelectorAll('section,nav,header a,#install').forEach(e => (e.hidden = true));
  const [icon, title, msg] = {
    pending: ['⏳', 'Approval ka intezaar', 'Aapka restaurant TableQR team ki jaanch mein hai. Approve hote hi dashboard, menu aur QR khul jayenge. Ye page apne aap update ho jayega.'],
    rejected: ['❌', 'Request approve nahi hui', 'Admin ne aapki request approve nahi ki. Zyada jaankari ke liye TableQR team se sampark karein.'],
    suspended: ['⏸', 'Account abhi band hai', 'Aapka account admin ne roka hua hai. Kripya TableQR team se sampark karein.'],
  }[m.status] || ['⏳', 'Intezaar', ''];
  $('#rname').textContent = m.name; $('#gIcon').textContent = icon; $('#gTitle').textContent = title; $('#gMsg').textContent = msg; $('#gate').hidden = false;
  setInterval(async () => { try { if ((await api('/owner/me')).status === 'approved') location.reload(); } catch {} }, 10000);
}
(async () => {
  let m; try { m = await api('/owner/me'); } catch (e) { if (e.status === 401) location.href = '/'; throw e; }
  if (m.status !== 'approved') return gate(m);
  await load(); fillInfo(); tab(me.items.length ? 'live' : 'info'); await refresh();
  setInterval(() => refresh().catch(e => { if (e.status === 403) location.reload(); }), 5000);
})();
