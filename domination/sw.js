/* Service Worker DominaRadar — coquille de l'application en « réseau d'abord »
   (repli cache), ressources lourdes (moteur OCR, icônes) en cache d'abord.

   Objectif : une nouvelle version publiée doit être visible au rechargement
   suivant, même si le navigateur garde d'anciens fichiers en cache HTTP. */
const VERSION = 'dominaradar-v7';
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
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];
const DATA_RE = /domination(?:-demo)?\.json$/;
const FRESH_EXT = /\.(?:mjs|js|css|html|webmanifest)$/;

/* Préchargement volontairement « réseau pur » : `cache: 'reload'` contourne le
   cache HTTP du navigateur. Sans cela, une nouvelle version pouvait être mise
   en cache… avec les anciens fichiers. */
async function precache() {
  const cache = await caches.open(VERSION);
  await Promise.all(ASSETS.map(async asset => {
    try {
      const response = await fetch(new Request(asset, { cache: 'reload' }));
      if (response && response.ok) await cache.put(asset, response);
    } catch {
      /* hors ligne : on conserve ce qui existe déjà */
    }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== VERSION).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function wantsFresh(request) {
  if (request.mode === 'navigate') return true;
  if (FRESH_EXT.test(new URL(request.url).pathname)) return true;
  return DATA_RE.test(new URL(request.url).pathname);
}

async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => undefined);
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await caches.match('./index.html');
      if (shell) return shell;
    }
    return Response.error();
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) {
    const copy = response.clone();
    caches.open(VERSION).then(cache => cache.put(request, copy)).catch(() => undefined);
  }
  return response;
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(wantsFresh(event.request) ? networkFirst(event.request) : cacheFirst(event.request));
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'force-update') return;
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
    await self.skipWaiting();
  })());
});
