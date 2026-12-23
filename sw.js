const CACHE_NAME = 'sonicforge-pro-v3.1.5';
const ASSETS = [
  './',
  './index.html',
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
  './app.js',
  './manifest.json',
  './manifest-windows.json',
  './manifest-mobile.json',
  './icon.png'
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
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
