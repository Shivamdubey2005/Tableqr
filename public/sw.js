// Sirf app-shell cache; /api kabhi cache nahi hota (orders hamesha live).
const C='tableqr-v1', SHELL=['/style.css','/common.js','/qrcode.js','/icon-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname.startsWith('/img/'))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok&&SHELL.includes(u.pathname))caches.open(C).then(c=>c.put(e.request,r.clone()));return r})
    .catch(()=>caches.match(e.request).then(r=>r||new Response('Internet nahi hai. Connection check karein.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}}))));
});
