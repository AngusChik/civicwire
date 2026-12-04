const scope = new URL(self.registration.scope);
const cachePrefix = 'civicwire-shell:' + scope.pathname + ':';
const cacheName = cachePrefix + 'v1';
const shell = new Set([
  './', 'dashboard.css', 'dashboard.mjs', 'delivery.mjs',
  'coverage.svg', 'area-picker.mjs', 'coverage.mjs', 'geo.mjs', 'places-ca.mjs', 'places-attribution.txt', 'canada-basemap.json',
  'civicwire-icon.svg', 'civicwire.webmanifest', 'instrument-sans.ttf', 'civicwire-192.png', 'civicwire-512.png',
].map(file => new URL(file, scope).href));
const entryPaths = new Set(['./', 'dashboard.html', 'index.html'].map(file => new URL(file, scope).pathname));
const legacyRootCaches = scope.pathname === '/' ? ['civicwire-shell-v1','civicwire-shell-v2'] : [];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...shell])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key !== cacheName && (key.startsWith(cachePrefix) || legacyRootCaches.includes(key)))
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== scope.origin) return;
  const cacheKey = entryPaths.has(url.pathname) ? scope.href : url.origin + url.pathname;
  if (!shell.has(cacheKey)) return;
  event.respondWith(fetch(event.request).then(async response => {
    if (response.ok && !response.redirected) {
      const cache = await caches.open(cacheName);
      await cache.put(cacheKey, response.clone());
    }
    return response;
  }).catch(async () => (await (await caches.open(cacheName)).match(cacheKey)) || Response.error()));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const alertUrl = new URL('?view=alerts', scope);
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients => {
    const client = clients.find(item => {
      const url = new URL(item.url);
      return url.origin === scope.origin && entryPaths.has(url.pathname);
    });
    if (client) {
      await client.focus();
      client.postMessage({type:'open-alert-history'});
      return;
    }
    return self.clients.openWindow(alertUrl.href);
  }));
});
