const CACHE_NAME = 'sonicforge-pro-v3.2.7';
const ASSETS = [
  './',
  './index.html',
  './studio.html',
  './showcase.css',
  './showcase.js',
  './styles.css',
  './themes-v3.css',
  './lame.min.js',
  './encoders.js',
  './dsp.js',
  './dj-console.js',
  './player.js',
  './master-rack.js',
  './studio-tools.js',
  './pwa-device.js',
  './onboarding.js',
  './feedback.js',
  './error-tracker.js',
  './app.js',
  './manifest.json',
  './manifest-windows.json',
  './manifest-mobile.json',
  './icon.png',
  './icon-192x192.png',
  './apple-touch-icon.png',
  './favicon.svg',
  './favicon.ico',
  './favicon-16x16.png',
  './favicon-32x32.png',
  './pix-qrcode.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const req = e.request;
  if (req.url.startsWith(self.location.origin)) {
    // Network-first for app assets so PWA always picks up fixes, falling back to cache offline
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }
  e.respondWith(caches.match(req).then((cached) => cached || fetch(req)));
});
