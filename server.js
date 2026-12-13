// Smart QR restaurant platform - Node 22.13+, koi external package nahi chahiye.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const TZ_MIN = Number(process.env.TZ_OFFSET_MIN || 330); // India = +330
const PROD = process.env.NODE_ENV === 'production';
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS restaurants(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  info TEXT NOT NULL, secret TEXT NOT NULL, next_order INTEGER NOT NULL DEFAULT 101);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, rid INTEGER NOT NULL REFERENCES restaurants(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS admin_sessions(token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY, rid INTEGER NOT NULL REFERENCES restaurants(id), name TEXT NOT NULL, descr TEXT,
  category TEXT, price REAL NOT NULL, emoji TEXT, image TEXT, veg INTEGER DEFAULT 1, stock INTEGER DEFAULT 1, ver INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, rid INTEGER NOT NULL REFERENCES restaurants(id), no INTEGER NOT NULL, tbl INTEGER NOT NULL,
  guest TEXT NOT NULL, lines TEXT NOT NULL, note TEXT, subtotal REAL, tax REAL, total REAL,
  status TEXT DEFAULT 'new', paid INTEGER DEFAULT 0, method TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY, rid INTEGER NOT NULL, tbl INTEGER NOT NULL, reason TEXT, done INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY, rid INTEGER NOT NULL, tbl INTEGER, stars INTEGER, tags TEXT, comment TEXT, created INTEGER);
CREATE INDEX IF NOT EXISTS i_orders_guest ON orders(rid,tbl,guest,created);
CREATE INDEX IF NOT EXISTS i_orders_status ON orders(rid,status,created);
CREATE INDEX IF NOT EXISTS i_items_rid ON items(rid);
CREATE INDEX IF NOT EXISTS i_calls_rid ON calls(rid,done);
CREATE INDEX IF NOT EXISTS i_reviews_rid ON reviews(rid,created);
`);
const stmts = new Map(); // har query ek hi baar compile hoti hai
const prep = sql => stmts.get(sql) || (stmts.set(sql, db.prepare(sql)), stmts.get(sql));
const q = (sql, ...a) => prep(sql).all(...a);
const one = (sql, ...a) => prep(sql).get(...a);
const run = (sql, ...a) => prep(sql).run(...a);
// Purane database ko upgrade: jo restaurants pehle se chal rahe the wo 'approved' rahenge, naye 'pending' se shuru honge.
if (!q('PRAGMA table_info(restaurants)').some(c => c.name === 'status'))
  db.exec("ALTER TABLE restaurants ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'; ALTER TABLE restaurants ADD COLUMN created INTEGER NOT NULL DEFAULT 0; UPDATE restaurants SET status='approved';");
const adminOn = !!(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);

class Err extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const num = (v, min, max) => { const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw new Err(400, 'Galat number'); return n; };
const round = n => Math.round(n * 100) / 100;
const IMG = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const image = v => { if (!v) return ''; if (v.length > 600000 || !IMG.test(v)) throw new Err(400, 'Photo bahut badi ya galat hai'); return v; };
const url = v => { const s = str(v, 400); return /^https?:\/\//i.test(s) ? s : ''; };

const scrypt = (p, salt) => new Promise((res, rej) => crypto.scrypt(p, salt, 64, (e, k) => (e ? rej(e) : res(k))));
const hashPass = async (p, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + (await scrypt(p, salt)).toString('hex');
const checkPass = async (p, stored) => crypto.timingSafeEqual(Buffer.from(await hashPass(p, stored.split(':')[0])), Buffer.from(stored));
const tableKey = (r, n) => crypto.createHmac('sha256', r.secret).update('table:' + n).digest('hex').slice(0, 10);

const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => now - t < ms);
  if (list.length >= max) throw new Err(429, 'Bahut zyada requests, thodi der baad try karein');
  list.push(now); hits.set(key, list);
}
setInterval(() => { hits.clear(); run('DELETE FROM sessions WHERE expires<?', Date.now()); run('DELETE FROM admin_sessions WHERE expires<?', Date.now()); }, 3600e3).unref();

const dayStart = (back = 0) => { const off = TZ_MIN * 60000; return Math.floor((Date.now() + off) / 864e5) * 864e5 - off - back * 864e5; };

function waNumber(v) {
  let n = String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (n.length === 10) n = '91' + n; // India ka 10 digit number
  if (n.length < 11 || n.length > 15) throw new Err(400, 'Sahi WhatsApp number daalein (10 digit)');
  return n;
}
function upiId(v) {
  const s = str(v, 100);
  if (s && !/^[\w.\-]{2,}@[a-zA-Z][a-zA-Z0-9.\-]+$/.test(s)) throw new Err(400, 'UPI ID galat hai (jaise: naam@bank)');
  return s;
}
// Bill ka UPI link: payee = restaurant ki UPI ID, amount = server par nikala hua bill
function upiPay(info, tbl, orders) {
  if (!info.upi || info.currency !== '₹' || !orders.length) return null;
  const amount = round(orders.reduce((s, o) => s + o.total, 0)).toFixed(2);
  if (!(amount > 0)) return null;
  const enc = encodeURIComponent, note = `Bill T${tbl} ${orders.map(o => '#' + o.no).join(' ')}`.slice(0, 50);
  return { amount, note, upi: info.upi, link: `upi://pay?pa=${info.upi}&pn=${enc(info.name)}&am=${amount}&cu=INR&tn=${enc(note)}` };
}

// Automatic WhatsApp alert (WhatsApp Cloud API). Settings na ho to kuch nahi bhejta.
const WA = process.env;
const waOn = !!(WA.WA_TOKEN && WA.WA_PHONE_ID && WA.WA_TEMPLATE && WA.WA_API_VERSION);
async function waAlert(to, values) {
  if (!waOn || !to) return;
  try {
    const res = await fetch(`${WA.WA_API_URL || 'https://graph.facebook.com'}/${WA.WA_API_VERSION}/${WA.WA_PHONE_ID}/messages`, {
      method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${WA.WA_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: WA.WA_TEMPLATE,
        language: { code: WA.WA_LANG || 'en' }, components: [{ type: 'body', parameters: values.map(v => ({ type: 'text', text: String(v) })) }] } }),
    });
    if (!res.ok) console.error('WhatsApp alert fail:', res.status, (await res.text()).slice(0, 300));
  } catch (e) { console.error('WhatsApp alert fail:', e.message); }
}

function cleanInfo(b, old = {}) {
  const has = k => (k in b ? b[k] : old[k]);
  return {
    name: str(has('name'), 80) || 'My Restaurant', tagline: str(has('tagline'), 120), about: str(has('about'), 800),
    address: str(has('address'), 300), phone: str(has('phone'), 20), whatsapp: waNumber(has('whatsapp')),
    hours: str(has('hours'), 120), currency: str(has('currency'), 4) || '₹', tax: num(has('tax') ?? 5, 0, 50),
    tables: Math.round(num(has('tables') ?? 6, 1, 200)), prep: str(has('prep'), 20) || '15–20 min',
    wifiName: str(has('wifiName'), 60), wifiPass: str(has('wifiPass'), 60), mapUrl: url(has('mapUrl')),
    reviewUrl: url(has('reviewUrl')), upi: upiId(has('upi')), instagram: url(has('instagram')),
    color: /^#[0-9a-f]{6}$/i.test(has('color')) ? has('color') : '#f8b021',
    logo: image(has('logo')), cover: image(has('cover')),
  };
}

const orderOut = o => ({ id: o.id, no: o.no, tbl: o.tbl, lines: JSON.parse(o.lines), note: o.note, subtotal: o.subtotal, tax: o.tax,
  total: o.total, status: o.status, paid: !!o.paid, method: o.method, created: o.created });
const itemsOut = rid => q('SELECT id,name,descr,category,price,emoji,veg,stock,ver,length(image)>0 AS img FROM items WHERE rid=? ORDER BY category,id', rid);

// Restaurant ki row memory mein rakhte hain (badi photos wali row bar-bar parse na ho). Badalne par turant saaf.
const rcache = new Map();
const dropCache = () => rcache.clear();
const bySlug = slug => {
  const hit = rcache.get(slug); if (hit && hit.until > Date.now()) return hit.r;
  const r = one('SELECT * FROM restaurants WHERE slug=?', slug); if (!r) throw new Err(404, 'Restaurant nahi mila');
  if (r.status !== 'approved') throw new Err(404, 'Ye restaurant abhi active nahi hai');
  r.info = JSON.parse(r.info); rcache.set(slug, { r, until: Date.now() + 60e3 }); return r;
};
function atTable(r, t, k) {
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > r.info.tables || k !== tableKey(r, n)) throw new Err(403, 'Table ka QR dobara scan karein');
  return n;
}
const guestId = v => { if (!/^[a-f0-9]{32}$/.test(v || '')) throw new Err(400, 'Page refresh karein'); return v; };

function startSession(res, rid) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?,?)', token, rid, Date.now() + 30 * 864e5);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${PROD ? '; Secure' : ''}`);
}
const sid = req => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1] || '';
function owner(req, allowPending = false) {
  const r = one('SELECT r.* FROM sessions s JOIN restaurants r ON r.id=s.rid WHERE s.token=? AND s.expires>?', sid(req), Date.now());
  if (!r) throw new Err(401, 'Login karein');
  r.info = JSON.parse(r.info);
  if (r.status !== 'approved' && !allowPending) throw new Err(403, 'Aapka restaurant abhi admin se approve nahi hua');
  return r;
}

function itemFields(b) {
  const name = str(b.name, 80); if (!name) throw new Err(400, 'Item ka naam likhein');
  return [name, str(b.descr, 160), str(b.category, 40) || 'Menu', round(num(b.price, 0, 1000000)), str(b.emoji, 8) || '🍽️', b.veg ? 1 : 0];
}

async function api(req, res, p, body, params) {
  const m = req.method, ip = (process.env.TRUST_PROXY && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
  let x;

  // ---- account ----
  if (m === 'POST' && p === '/api/signup') {
    limit('signup' + ip, 10, 3600e3);
    const email = str(body.email, 120).toLowerCase(), pass = String(body.password || '');
    const name = str(body.name, 80), city = str(body.city, 120);
    if (!/^\S+@\S+\.\S+$/.test(email) || pass.length < 8 || !name || city.length < 2) throw new Err(400, 'Naam, shehar, sahi email aur 8+ akshar ka password chahiye');
    if (one('SELECT 1 FROM restaurants WHERE email=?', email)) throw new Err(409, 'Is email se account pehle se hai');
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'restaurant';
    let slug = base; for (let i = 2; one('SELECT 1 FROM restaurants WHERE slug=?', slug); i++) slug = `${base}-${i}`;
    const ph = await hashPass(pass);
    const rid = run('INSERT INTO restaurants(email,pass,slug,info,secret,status,created) VALUES(?,?,?,?,?,\'pending\',?)', email, ph, slug,
      JSON.stringify(cleanInfo({ name, whatsapp: body.whatsapp, address: city })), crypto.randomBytes(24).toString('hex'), Date.now()).lastInsertRowid;
    startSession(res, rid); return { ok: true };
  }
  if (m === 'POST' && p === '/api/login') {
    limit('login' + ip, 15, 900e3);
    const r = one('SELECT * FROM restaurants WHERE email=?', str(body.email, 120).toLowerCase());
    if (!r || !(await checkPass(String(body.password || ''), r.pass))) throw new Err(401, 'Email ya password galat hai');
    startSession(res, r.id); return { ok: true };
  }
  if (m === 'POST' && p === '/api/logout') { run('DELETE FROM sessions WHERE token=?', sid(req)); return { ok: true }; }

  // ---- platform admin ----
  if (p.startsWith('/api/admin/')) {
    const ap = p.slice('/api/admin'.length), cookie = /(?:^|;\s*)asid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1] || '';
    if (m === 'POST' && ap === '/login') {
      limit('alogin' + ip, 10, 900e3);
      if (!adminOn) throw new Err(503, 'Admin login set nahi hai (ADMIN_EMAIL aur ADMIN_PASSWORD settings daalein)');
      const h = s => crypto.createHash('sha256').update(String(s ?? '')).digest();
      const ok = crypto.timingSafeEqual(h(str(body.email, 120).toLowerCase()), h(process.env.ADMIN_EMAIL.trim().toLowerCase()))
        & crypto.timingSafeEqual(h(body.password), h(process.env.ADMIN_PASSWORD));
      if (!ok) throw new Err(401, 'Email ya password galat hai');
      const token = crypto.randomBytes(32).toString('hex');
      run('INSERT INTO admin_sessions VALUES(?,?)', token, Date.now() + 7 * 864e5);
      res.setHeader('Set-Cookie', `asid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${PROD ? '; Secure' : ''}`);
      return { ok: true };
    }
    if (!one('SELECT 1 FROM admin_sessions WHERE token=? AND expires>?', cookie, Date.now())) throw new Err(401, 'Admin login karein');
    if (m === 'POST' && ap === '/logout') { run('DELETE FROM admin_sessions WHERE token=?', cookie); return { ok: true }; }
    if (m === 'GET' && ap === '/restaurants')
      return { restaurants: q('SELECT id,slug,email,status,created,info,(SELECT count(*) FROM orders o WHERE o.rid=restaurants.id) AS orders FROM restaurants ORDER BY created DESC, id DESC')
        .map(({ info, ...r }) => { const i = JSON.parse(info); return { ...r, name: i.name, whatsapp: i.whatsapp, city: i.address }; }) };
    if (m === 'PATCH' && (x = /^\/restaurants\/(\d+)$/.exec(ap))) {
      if (!['pending', 'approved', 'rejected', 'suspended'].includes(body.status)) throw new Err(400, 'Galat status');
      run('UPDATE restaurants SET status=? WHERE id=?', body.status, Number(x[1])); dropCache(); return { ok: true };
    }
    throw new Err(404, 'Nahi mila');
  }

  // ---- owner ----
  if (p.startsWith('/api/owner/')) {
    const r = owner(req, p === '/api/owner/me'), path_ = p.slice('/api/owner'.length);
    if (m === 'GET' && path_ === '/me' && r.status !== 'approved') return { status: r.status, name: r.info.name };
    if (m === 'GET' && path_ === '/me') return { status: r.status, slug: r.slug, info: r.info, items: itemsOut(r.id),
      tableKeys: Array.from({ length: r.info.tables }, (_, i) => tableKey(r, i + 1)) };
    if (m === 'PUT' && path_ === '/info') { run('UPDATE restaurants SET info=? WHERE id=?', JSON.stringify(cleanInfo(body, r.info)), r.id); dropCache(); return { ok: true }; }
    if (m === 'POST' && path_ === '/items') {
      if (one('SELECT count(*) c FROM items WHERE rid=?', r.id).c >= 500) throw new Err(400, 'Maximum 500 items');
      run('INSERT INTO items(rid,name,descr,category,price,emoji,veg,image) VALUES(?,?,?,?,?,?,?,?)', r.id, ...itemFields(body), image(body.image)); return { ok: true };
    }
    if ((x = /^\/items\/(\d+)$/.exec(path_))) {
      const id = Number(x[1]);
      if (m === 'PUT') {
        run('UPDATE items SET name=?,descr=?,category=?,price=?,emoji=?,veg=? WHERE id=? AND rid=?', ...itemFields(body), id, r.id);
        if (body.image) run('UPDATE items SET image=?,ver=ver+1 WHERE id=? AND rid=?', image(body.image), id, r.id);
        return { ok: true };
      }
      if (m === 'PATCH') { run('UPDATE items SET stock=? WHERE id=? AND rid=?', body.stock ? 1 : 0, id, r.id); return { ok: true }; }
      if (m === 'DELETE') { run('DELETE FROM items WHERE id=? AND rid=?', id, r.id); return { ok: true }; }
    }
    if (m === 'GET' && path_ === '/live') {
      const active = q("SELECT * FROM orders WHERE rid=? AND status!='cancelled' AND (paid=0 OR status!='served') ORDER BY created", r.id).map(orderOut);
      const today = q("SELECT total,paid FROM orders WHERE rid=? AND status!='cancelled' AND created>=?", r.id, dayStart());
      const week = Array.from({ length: 7 }, (_, i) => {
        const from = dayStart(6 - i);
        return { day: from + TZ_MIN * 60000, sales: round(one('SELECT coalesce(sum(total),0) s FROM orders WHERE rid=? AND paid=1 AND created>=? AND created<?', r.id, from, from + 864e5).s) };
      });
      const payBills = {};
      for (const t of new Set(active.filter(o => !o.paid).map(o => o.tbl))) payBills[t] = upiPay(r.info, t, active.filter(o => !o.paid && o.tbl === t));
      return {
        payBills, waOn, active, week, calls: q('SELECT * FROM calls WHERE rid=? AND done=0 ORDER BY created', r.id),
        stats: { orders: today.length, busy: new Set(active.filter(o => !o.paid).map(o => o.tbl)).size,
          sales: round(today.filter(o => o.paid).reduce((s, o) => s + o.total, 0)), items: one('SELECT count(*) c FROM items WHERE rid=?', r.id).c },
        reviews: q('SELECT * FROM reviews WHERE rid=? ORDER BY created DESC LIMIT 30', r.id),
      };
    }
    if (m === 'PATCH' && (x = /^\/orders\/(\d+)$/.exec(path_))) {
      const id = Number(x[1]);
      if (['new', 'preparing', 'ready', 'served', 'cancelled'].includes(body.status)) run('UPDATE orders SET status=? WHERE id=? AND rid=?', body.status, id, r.id);
      if (body.paid === true) run('UPDATE orders SET paid=1 WHERE id=? AND rid=?', id, r.id);
      return { ok: true };
    }
    if (m === 'PATCH' && (x = /^\/calls\/(\d+)$/.exec(path_))) { run('UPDATE calls SET done=1 WHERE id=? AND rid=?', Number(x[1]), r.id); return { ok: true }; }
  }

  // ---- customer ----
  if ((x = /^\/api\/r\/([a-z0-9-]+)(\/\w+)?$/.exec(p))) {
    const r = bySlug(x[1]), action = x[2] || '';
    if (m === 'GET' && !action) {
      const { wifiName, wifiPass, logo, cover, ...pub } = r.info;
      for (const [k, v] of [['logo', logo], ['cover', cover]])
        if (v) pub[k] = `/brand/${r.slug}/${k}?v=${crypto.createHash('md5').update(v.length + v.slice(-24)).digest('hex').slice(0, 8)}`;
      let table = null;
      if (params.get('t')) { table = atTable(r, params.get('t'), params.get('k')); Object.assign(pub, { wifiName, wifiPass }); }
      return { info: pub, items: itemsOut(r.id), table };
    }
    const src = m === 'GET' ? Object.fromEntries(params) : body;
    const tbl = atTable(r, src.t, src.k), guest = guestId(src.guest);
    if (m === 'GET' && action === '/mine') {
      const orders = q('SELECT * FROM orders WHERE rid=? AND tbl=? AND guest=? AND created>? ORDER BY created DESC', r.id, tbl, guest, Date.now() - 12 * 3600e3).map(orderOut);
      return { orders, pay: upiPay(r.info, tbl, orders.filter(o => !o.paid && o.status !== 'cancelled')) };
    }
    if (m === 'POST' && action === '/order') {
      limit('order' + guest, 8, 600e3); limit('orderip' + ip, 100, 600e3);
      if (!Array.isArray(body.cart) || !body.cart.length || body.cart.length > 50) throw new Err(400, 'Cart khali hai');
      const lines = body.cart.map(c => {
        const it = one('SELECT * FROM items WHERE id=? AND rid=?', Number(c.id) || 0, r.id);
        if (!it || !it.stock) throw new Err(409, `${it?.name || 'Item'} abhi available nahi hai`);
        const qty = Math.round(num(c.qty, 1, 50));
        return { name: it.name, price: it.price, qty };
      });
      const subtotal = round(lines.reduce((s, l) => s + l.price * l.qty, 0)), tax = round(subtotal * r.info.tax / 100);
      const no = one('UPDATE restaurants SET next_order=next_order+1 WHERE id=? RETURNING next_order-1 AS no', r.id).no;
      run('INSERT INTO orders(rid,no,tbl,guest,lines,note,subtotal,tax,total,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
        r.id, no, tbl, guest, JSON.stringify(lines), str(body.note), subtotal, tax, round(subtotal + tax), Date.now());
      waAlert(r.info.whatsapp, [no, tbl, r.info.currency + round(subtotal + tax)]); // order ko rokta nahi
      return { ok: true, no };
    }
    if (m === 'POST' && action === '/call') {
      limit('call' + guest, 5, 600e3);
      if (!one('SELECT 1 FROM calls WHERE rid=? AND tbl=? AND done=0', r.id, tbl))
        run('INSERT INTO calls(rid,tbl,reason,created) VALUES(?,?,?,?)', r.id, tbl, str(body.reason, 60) || 'Waiter', Date.now());
      return { ok: true };
    }
    if (m === 'POST' && action === '/pay') {
      if (!['Online', 'Cash', 'Counter'].includes(body.method)) throw new Err(400, 'Payment tareeka chunein');
      run("UPDATE orders SET method=? WHERE rid=? AND tbl=? AND guest=? AND paid=0 AND status!='cancelled'", body.method, r.id, tbl, guest);
      return { ok: true };
    }
    if (m === 'POST' && action === '/review') {
      limit('review' + guest, 2, 3600e3);
      const tags = Array.isArray(body.tags) ? body.tags.slice(0, 5).map(t => str(t, 30)).join(', ') : '';
      run('INSERT INTO reviews(rid,tbl,stars,tags,comment,created) VALUES(?,?,?,?,?,?)', r.id, tbl, Math.round(num(body.stars, 1, 5)), tags, str(body.comment, 500), Date.now());
      return { ok: true };
    }
  }
  throw new Err(404, 'Nahi mila');
}

const zlib = require('node:zlib');
const PUB = path.join(__dirname, 'public');
const GZ = /^(text|application\/(json|javascript|manifest))/;
function send(req, res, code, type, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const h = { 'Content-Type': type, Vary: 'Accept-Encoding', ...headers };
  if (buf.length > 1024 && GZ.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    h['Content-Encoding'] = 'gzip'; return (res.writeHead(code, h), res.end(zlib.gzipSync(buf, { level: 4 })));
  }
  res.writeHead(code, h); res.end(buf);
}
const files = new Map(); // static files memory mein, badalne par apne aap dobara padhi jati hain
function staticFile(full) {
  const m = fs.statSync(full).mtimeMs; let c = files.get(full);
  if (!c || c.m !== m) {
    const buf = fs.readFileSync(full);
    c = { m, buf, gz: zlib.gzipSync(buf, { level: 9 }), etag: '"' + crypto.createHash('md5').update(buf).digest('hex') + '"' }; files.set(full, c);
  }
  return c;
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/manifest+json', '.png': 'image/png' };
const PAGES = { '/': 'index.html', '/admin': 'admin.html', '/kitchen': 'kitchen.html', '/superadmin': 'superadmin.html' };

http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    let x;
    if (p.startsWith('/api/')) {
      let body = {};
      if (req.method !== 'GET') {
        // JSON-only: doosri website se form bhej kar action nahi chalaya ja sakta
        if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new Err(415, 'JSON chahiye');
        const chunks = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > 1.5e6) throw new Err(413, 'Data bahut bada hai'); chunks.push(c); }
        try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}; } catch { throw new Err(400, 'Galat data'); }
      }
      const out = await api(req, res, p, body, u.searchParams);
      return send(req, res, 200, 'application/json', JSON.stringify(out), { 'Cache-Control': 'no-store' });
    }
    if ((x = /^\/img\/(\d+)$/.exec(p))) {
      const it = one('SELECT image FROM items WHERE id=?', Number(x[1]));
      if (!it?.image) throw new Err(404, 'Photo nahi');
      const [head, data] = it.image.split(',');
      res.writeHead(200, { 'Content-Type': head.slice(5, head.indexOf(';')), 'Cache-Control': 'public, max-age=86400' });
      return res.end(Buffer.from(data, 'base64'));
    }
    if (p === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if ((x = /^\/brand\/([a-z0-9-]+)\/(logo|cover)$/.exec(p))) {
      const r = bySlug(x[1]), v = r.info[x[2]];
      if (!v) throw new Err(404, 'Photo nahi');
      const [head, data] = v.split(',');
      res.writeHead(200, { 'Content-Type': head.slice(5, head.indexOf(';')), 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(Buffer.from(data, 'base64'));
    }
    const file = /^\/r\/[a-z0-9-]+$/.test(p) ? 'r.html' : PAGES[p] || path.basename(p);
    const full = path.join(PUB, file);
    if (!TYPES[path.extname(file)] || !fs.existsSync(full)) throw new Err(404, 'Page nahi mila');
    const c = staticFile(full), isPng = path.extname(file) === '.png';
    if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, { ETag: c.etag }); return res.end(); }
    const type = TYPES[path.extname(file)] + (isPng ? '' : '; charset=utf-8');
    const gz = !isPng && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: c.etag, Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
    return res.end(gz ? c.gz : c.buf);
  } catch (e) {
    if (!(e instanceof Err)) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(e instanceof Err ? e.code : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e instanceof Err ? e.message : 'Server error' }));
  }
}).listen(PORT, () => console.log(`Website chal rahi hai: http://localhost:${PORT}`));
