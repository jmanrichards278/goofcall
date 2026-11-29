// Lets GoofCall install as an app and open instantly. App files are fetched fresh when online
// (so updates show up right away) and served from the cache when the network is slow or down.
const CACHE = 'goofcall-v2';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'filters.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/favicon-64.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Versioned CDN files and the face model never change: cache first.
  const immutable = url.hostname === 'cdn.jsdelivr.net' || url.pathname.endsWith('.task');
  if (immutable) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
  } else if (url.origin === location.origin) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
  }
});
