/* HoopNet — PWA locale. Les données et le code sont réseau d'abord ;
   le moteur OCR et les icônes sont en cache d'abord pour un usage hors ligne. */
const VERSION = 'hoopnet-v1';
const ASSETS = [
  './', './index.html', './style.css', './app.mjs', './engine.mjs',
  './capture.mjs', './ocr.mjs', './journal.mjs', './fallback.js',
  './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png',
  './apple-touch-icon.png',
  '../data/nba-hoopnet.json',
  './vendor/tesseract/tesseract.esm.min.js',
  './vendor/tesseract/worker.min.js',
  './vendor/tesseract/core/tesseract-core-lstm.wasm.js',
  './vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js',
  './vendor/tesseract/lang/fra.traineddata.gz'
];
const DATA_RE = /nba-hoopnet\.json$/;
const FRESH_EXT = /\.(?:mjs|js|css|html|webmanifest)$/;

async function precache() {
  const cache = await caches.open(VERSION);
  /* Une ressource absente ne doit pas empêcher l'installation de la coquille. */
  await Promise.all(ASSETS.map(async asset => {
    try {
      const response = await fetch(new Request(asset, {cache: 'reload'}));
      if (response && response.ok) await cache.put(asset, response);
    } catch { /* hors ligne ou instantané pas encore publié */ }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('hoopnet-') && key !== VERSION)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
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
    const cache = await caches.open(VERSION);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  const pathname = url.pathname;
  const isVendor = pathname.includes('/vendor/tesseract/');
  const fresh = !isVendor && (event.request.mode === 'navigate'
    || DATA_RE.test(pathname) || FRESH_EXT.test(pathname));
  event.respondWith(fresh ? networkFirst(event.request) : cacheFirst(event.request));
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'force-update') return;
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('hoopnet-'))
      .map(key => caches.delete(key)));
    await self.skipWaiting();
  })());
});
