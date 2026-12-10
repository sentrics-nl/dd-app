// Service worker: app-schil offline beschikbaar (op het dak is vaak geen bereik).
// Planning (data/) en inleveren (api/) gaan altijd via het netwerk; de app bewaart zelf een kopie.
const CACHE = 'dd-app-0.3.2';
const SCHIL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'standaard.json',
  'js/app.js', 'js/config.js', 'js/check.js', 'js/opslag.js', 'js/bron.js', 'js/fotos.js', 'js/invoer.js',
  'icons/icoon-192.png', 'icons/icoon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SCHIL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\/(data|api)\//.test(url.pathname)) return;
  // netwerk eerst (altijd de nieuwste versie), cache als er geen bereik is
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const k = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, k)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
