/* Service Worker Cages Over 1.5 — mise à jour auto à chaque ouverture :
   données réseau d'abord (repli cache), assets en cache-first rafraîchis en arrière-plan.
   Le moteur OCR (vendor/) n'est pas précaché : il se charge à la première capture
   puis reste en cache runtime comme les autres assets. */
const VERSION = 'cages-over15-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.mjs',
  './engine.mjs',
  './capture.mjs',
  './ocr.mjs',
  './fallback.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];
const DATA_RE = /(cages-over15-europe\.json|data\.json)$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  // Données : réseau d'abord → mise à jour auto ; repli sur le cache hors connexion.
  if (DATA_RE.test(url.pathname)) {
    e.respondWith(
      fetch(e.request)
        .then(r => {
          const copy = r.clone();
          caches.open(VERSION).then(c => c.put(e.request, copy));
          return r;
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }

  // Assets : cache d'abord (rapide), rafraîchissement en arrière-plan.
  e.respondWith(
    caches.match(e.request).then(hit => {
      const network = fetch(e.request).then(r => {
        if (r && r.ok) {
          const copy = r.clone();
          caches.open(VERSION).then(c => c.put(e.request, copy));
        }
        return r;
      }).catch(() => hit || new Response('', { status: 504 }));
      return hit || network;
    })
  );
});
