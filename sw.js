const CACHE = 'local-ai-v1';
const CDN = 'https://cdn.jsdelivr.net/npm/@wllama/wllama@3.1.0/esm/';
const FILES = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon.png', CDN + 'index.js', CDN + 'wasm/wllama.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const url = e.request.url, lib = url.startsWith(CDN);
  if (e.request.method !== 'GET' || (!lib && new URL(url).origin !== location.origin)) return;
  const net = () => fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  });
  e.respondWith(lib ? caches.match(e.request).then(h => h || net()) : net().catch(() => caches.match(e.request)));
});
