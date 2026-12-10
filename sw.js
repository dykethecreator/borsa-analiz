// Service worker: cache-first app shell for offline start. Market APIs are never cached here
// (DataEngine owns data freshness); cross-origin requests pass straight through.
const VERSION = 'borsa-shell-v1.2.0';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/config.js',
  'js/storage.js',
  'js/cache.js',
  'js/net.js',
  'js/symbols.js',
  'js/dataEngine.js',
  'js/ui/dom.js',
  'js/ui/analysisView.js',
  'js/ui/chart.js',
  'js/ui/whatifView.js',
  'js/ui/detailView.js',
  'js/ui/listView.js',
  'js/ui/portfolioView.js',
  'js/ui/correlationView.js',
  'js/ui/settingsView.js',
  'js/portfolio.js',
  'js/analytics/index.js',
  'js/analytics/indicators.js',
  'js/analytics/volatility.js',
  'js/analytics/levels.js',
  'js/analytics/regime.js',
  'js/analytics/correlation.js',
  'js/analytics/whatif.js',
  'js/providers/normalize.js',
  'js/providers/yahoo.js',
  'js/providers/twelvedata.js',
  'js/providers/alphavantage.js',
  'js/providers/finnhub.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // APIs: network only
  if (url.pathname.includes('/yproxy/')) return;                          // local dev proxy
  // Network-first with a short timeout: code updates show up on the very next open,
  // and the cached shell still starts the app offline or on a bad connection.
  event.respondWith(caches.open(VERSION).then(async (cache) => {
    const network = fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
    } catch { /* offline: fall through to cache */ }
    const cached = await cache.match(req, { ignoreSearch: true });
    return cached || network;
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) =>
    list.length ? list[0].focus() : self.clients.openWindow('./')));
});
