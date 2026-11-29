// Lets GoofCall install as an app and open instantly. App files are fetched fresh when online
// (so updates show up right away) and served from the cache when the network is slow or down.
const CACHE = 'goofcall-v6';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'filters.js', 'config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/favicon-64.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'goofcall-meta').map(k => caches.delete(k))))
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

// ---------- notifications ----------

// A push has no content of its own: ask the doorbell service what's waiting, then show it.
self.addEventListener('push', e => e.waitUntil(onPush()));

async function readMeta() {
  try {
    const res = await (await caches.open('goofcall-meta')).match(new URL('__meta', self.registration.scope).href);
    return res ? await res.json() : null;
  } catch { return null; }
}

async function onPush() {
  const meta = await readMeta();
  let item = null;
  if (meta?.pushUrl) {
    try {
      const res = await fetch(meta.pushUrl.replace(/\/$/, '') + '/peek', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: meta.name, token: meta.token }),
      });
      item = (await res.json()).items?.pop() || null;
    } catch {}
  }
  const base = { icon: 'icons/icon-192.png', badge: 'icons/favicon-64.png', renotify: true };
  const from = typeof item?.from === 'string' ? item.from : '';
  if (item?.kind === 'call') {
    return self.registration.showNotification(`📞 ${from} is calling you`, {
      ...base, body: 'Tap to join the call', tag: `call-${from.toLowerCase()}`,
      requireInteraction: true, vibrate: [400, 200, 400, 200, 400, 200, 400],
      actions: [{ action: 'join', title: 'Join' }, { action: 'decline', title: 'Decline' }],
      data: { url: `./?answer=${encodeURIComponent(from)}&room=${encodeURIComponent(item.room || '')}` },
    });
  }
  if (item?.kind === 'msg') {
    return self.registration.showNotification(`💬 ${from}`, {
      ...base, body: String(item.text || '').slice(0, 140), tag: `msg-${from.toLowerCase()}`,
      data: { url: `./?chat=${encodeURIComponent(from)}` },
    });
  }
  return self.registration.showNotification('GoofCall', { ...base, body: 'You have something new 👀', tag: 'goofcall', data: { url: './' } });
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  if (e.action === 'decline') return;
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope)) {
        w.postMessage({ type: 'open', url });
        return w.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});
