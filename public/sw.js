// Network first, so updates arrive straight away; the saved copy only covers a dropped signal.
const CACHE = 'peoplehunt-1';
const SHELL = ['/', '/style.css', '/app.js', '/contours.svg', '/icon.svg', '/vendor/leaflet.js', '/vendor/leaflet.css', '/vendor/qrcode.js', '/vendor/national-park-latin-wght-normal.woff2'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request).then((r) => r || Response.error())));
});
