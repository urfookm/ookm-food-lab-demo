const CACHE='ookm-food-mock-v3'; const FILES=['./','./index.html','./style.css','./manifest.webmanifest','./icon.svg','./src/app.mjs','./src/core.mjs','./src/exif.mjs','./src/runtime.mjs'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ookm-food-mock-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.startsWith(new URL(self.registration.scope).pathname))return;e.respondWith(caches.match(e.request).then(v=>v||fetch(e.request)));});
