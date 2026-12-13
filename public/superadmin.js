let list = [], tabName = 'pending';
const LABEL = { pending: '⏳ Pending', approved: '✅ Approved', rejected: '❌ Rejected', suspended: '⏸ Suspended' };
const BTN = { pending: [['approved', 'Approve ✓', 'green'], ['rejected', 'Reject', 'ghost']], approved: [['suspended', 'Suspend', 'ghost']],
  rejected: [['approved', 'Approve ✓', 'green']], suspended: [['approved', 'Re-activate', 'green']] };
function show(loggedIn) { $('#login').hidden = loggedIn; $('#panel').hidden = !loggedIn; }
async function load() {
  try { list = (await api('/admin/restaurants')).restaurants; } catch (e) { if (e.status === 401) { show(false); return; } throw e; }
  show(true); render();
}
function render() {
  $('#nav').innerHTML = Object.entries(LABEL).map(([k, v]) => `<button class="${k === tabName ? '' : 'ghost'}" data-tab="${k}">${v} (${list.filter(r => r.status === k).length})</button>`).join('');
  $('#list').innerHTML = list.filter(r => r.status === tabName).map(r => `<div class="card"><b>${esc(r.name)}</b>
    <div class="mute">📍 ${esc(r.city) || '-'}</div><div class="mute">✉️ ${esc(r.email)}</div>
    <div class="mute">💬 ${r.whatsapp ? `<a href="https://wa.me/${esc(r.whatsapp)}" target="_blank" rel="noopener">+${esc(r.whatsapp)}</a>` : '-'}</div>
    <div class="mute">🕒 ${r.created ? new Date(r.created).toLocaleString('en-IN') : 'purana account'} · ${r.orders} orders</div>
    ${r.status === 'approved' ? `<div class="mute"><a href="/r/${esc(r.slug)}" target="_blank">Website dekhein</a></div>` : ''}
    <div class="row" style="margin-top:10px">${BTN[r.status].map(([st, label, cls]) => `<button class="small ${cls}" data-id="${r.id}" data-st="${st}">${label}</button>`).join('')}</div></div>`).join('')
    || '<p class="mute">Is list mein koi restaurant nahi.</p>';
}
document.addEventListener('click', async e => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if (d.tab) { tabName = d.tab; render(); }
  if (d.st) {
    const r = list.find(x => x.id == d.id);
    if (['rejected', 'suspended'].includes(d.st) && !confirm(`${r.name} ko ${d.st === 'rejected' ? 'reject' : 'suspend'} karein?`)) return;
    await api('/admin/restaurants/' + d.id, 'PATCH', { status: d.st }); await load(); toast('Ho gaya');
  }
});
$('#lf').onsubmit = async e => { e.preventDefault(); await api('/admin/login', 'POST', Object.fromEntries(new FormData(e.target))); await load(); };
$('#logout').onclick = async () => { await api('/admin/logout', 'POST'); show(false); };
load(); setInterval(() => { if (!$('#panel').hidden) load().catch(() => {}); }, 15000);
