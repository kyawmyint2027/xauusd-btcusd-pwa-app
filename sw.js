/* Offline app shell. Price requests (other origins) are never cached. */
// bump V here and every ?v= in index.html together on each release
const V = '19', CACHE = 'demo-trader-' + V;
const FILES = ['./', 'index.html', 'style.css?v=' + V, 'app.js?v=' + V, 'engine.js?v=' + V, 'indicators.js?v=' + V, 'data.js?v=' + V, 'timeframes.js?v=' + V, 'signals.js?v=' + V, 'news.js?v=' + V, 'notes.js?v=' + V, 'chart.js?v=' + V,
  'vendor/lightweight-charts.standalone.production.js?v=' + V, 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('demo-trader-') && n !== CACHE).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
// notifications sent by push/worker.js while the app is closed or the screen is locked
self.addEventListener('push', e => {
  let m = {};
  try { m = e.data.json(); } catch (err) { m = {}; }
  e.waitUntil(self.registration.showNotification(m.title || 'Demo Trader', { body: m.body || '', tag: m.tag, icon: 'icons/icon-180.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // network first so updates reach the phone; cache when offline
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
