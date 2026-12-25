const CACHE='astra-v1';
const CDN='https://cdn.jsdelivr.net/npm/three@0.128.0/';
const FILES=['./index.html','./manifest.webmanifest','./icon.svg',CDN+'build/three.min.js',CDN+'examples/js/controls/OrbitControls.js',CDN+'examples/js/controls/TransformControls.js',CDN+'examples/js/exporters/OBJExporter.js'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)))});
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 e.respondWith(fetch(e.request).then(r=>{
  if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}
  return r;
 }).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./index.html'))));
});
