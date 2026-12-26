const CACHE_NAME = 'listsync-shell-v1';
const SHELL_ASSETS = ['/', '/index.html', '/manifest.json', '/icon.svg', '/icon-192.png', '/icon-512.png'];

const isDevPath = (p) => p.startsWith('/@') || p.startsWith('/src/') || p.startsWith('/node_modules/');

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('listsync-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || isDevPath(url.pathname)) {
    return;
  }

  const isNav = request.mode === 'navigate';
  const cacheKey = isNav ? '/index.html' : request;

  // Network-first for shell navigation and static assets, falling back to cache offline.
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(cacheKey, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = isNav
          ? (await caches.match('/index.html')) || (await caches.match('/'))
          : await caches.match(request);
        if (cached) return cached;
        return isNav
          ? new Response('Offline. Please reconnect to load ListSync.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
          : new Response('', { status: 504, statusText: 'Offline' });
      })
  );
});
