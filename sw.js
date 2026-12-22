/* 劲塑 12 · offline-first service worker (scope: /jingsu12/) */
const CACHE = 'jingsu12-v4';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './content.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/favicon-64.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      // Only clean caches that belong to this app. Never touch qingying28 or other apps on the same origin.
      .then(keys => Promise.all(keys.filter(key => key.indexOf('jingsu12-') === 0 && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/jingsu12/') === -1 && self.location.pathname.indexOf('/jingsu12/') !== -1) return;

  // content.json is network-first so remote edits show up on the next open;
  // the cached copy keeps the app usable offline.
  if (url.pathname.endsWith('/content.json')) {
    const contentUrl = new URL('./content.json', self.location.href).href;
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(contentUrl, copy));
        }
        return response;
      }).catch(() => caches.match(contentUrl))
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then(cached => cached || fetch(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
