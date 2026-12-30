/* Offline app shell. Price requests (other origins) are never cached. */
const CACHE = 'demo-trader-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'engine.js', 'indicators.js', 'data.js', 'timeframes.js', 'signals.js', 'chart.js',
  'vendor/lightweight-charts.standalone.production.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('demo-trader-') && n !== CACHE).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // network first so updates reach the phone; cache when offline
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
