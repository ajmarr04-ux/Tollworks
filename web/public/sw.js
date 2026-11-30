const CACHE_NAME = 'tollworks-v1-m6';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './audio/striker_tick.wav',
  './audio/chute_chime.wav',
  './audio/bell_great_c.wav',
  './audio/bell_great_d.wav',
  './audio/bell_great_e.wav',
  './audio/bell_great_g.wav',
  './audio/bell_great_a.wav',
  './audio/bell_secondary_c.wav',
  './audio/bell_secondary_d.wav',
  './audio/bell_secondary_e.wav',
  './audio/bell_secondary_g.wav',
  './audio/bell_secondary_a.wav',
  './audio/ping_c.wav',
  './audio/ping_d.wav',
  './audio/ping_e.wav',
  './audio/ping_g.wav',
  './audio/ping_a.wav'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigations so deploys take effect immediately, falling back to cache offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return resp;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Cache-first for immutable JS/CSS/audio/icon assets, populating cache on miss
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((resp) => {
        if (resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return resp;
      });
    })
  );
});
