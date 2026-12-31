/* Service Worker XGMatch — mise à jour automatique.
 * Réseau d'abord pour tout l'app (HTML, CSS, JS, données) : chaque ouverture en ligne
 * récupère la dernière version. Repli sur le cache uniquement hors connexion.
 * Une nouvelle version s'active immédiatement ; les pages ouvertes sont rechargées
 * par app.mjs (message « xgmatch-updated »). */
const VERSION = 'xgmatch-v3';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.mjs',
  './engine.mjs',
  './fallback.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(clients => clients.forEach(c => c.postMessage({ type: 'xgmatch-updated', version: VERSION })))
  );
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'xgmatch-skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(r => {
        if (r && r.ok) {
          const copy = r.clone();
          caches.open(VERSION).then(c => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request).then(hit => hit || new Response('', { status: 504 })))
  );
});
