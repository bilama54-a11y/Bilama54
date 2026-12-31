/* HoopNet — lecture d'image (OCR) 100 % locale.
 *
 * Le moteur Tesseract.js et le modèle français sont ceux embarqués dans
 * ./vendor/tesseract/ : la capture ne quitte jamais l'appareil,
 * aucune clé, aucun service externe. Les fichiers lourds ne sont chargés
 * dès l'installation du service worker, puis réutilisés hors ligne.
 *
 * Les tests d'interface injectent `window.__hoopnetOcr` (chaîne de texte)
 * pour éviter de télécharger le moteur.
 */

const BASE = new URL('./vendor/tesseract/', import.meta.url).href;

let enginePromise = null;
let worker = null;
let progressSink = null;

const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
  10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
]);

export function ocrSupported() {
  return typeof window !== 'undefined' && typeof Worker !== 'undefined';
}

export function simdSupported() {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_PROBE);
  } catch {
    return false;
  }
}

export function coreFilePath() {
  return `${BASE}core/tesseract-core-${simdSupported() ? 'simd-' : ''}lstm.wasm.js`;
}

async function loadWorker(onProgress) {
  progressSink = onProgress;
  if (worker) return worker;
  if (!enginePromise) {
    enginePromise = import('./vendor/tesseract/tesseract.esm.min.js')
      .then(async module => {
        const engine = typeof module.createWorker === 'function' ? module : module.default;
        if (!engine || typeof engine.createWorker !== 'function') {
          throw new Error('moteur de lecture introuvable');
        }
        return engine.createWorker('fra', 1, {
          workerPath: `${BASE}worker.min.js`,
          corePath: coreFilePath(),
          langPath: `${BASE}lang`,
          logger: message => {
            if (!progressSink) return;
            if (message.status === 'loading tesseract core') progressSink({ phase: 'moteur', ratio: 0.1 });
            else if (message.status === 'loading language traineddata') progressSink({ phase: 'modèle français', ratio: 0.25 + (message.progress || 0) * 0.5 });
            else if (message.status === 'initializing api') progressSink({ phase: 'préparation', ratio: 0.8 });
            else if (message.status === 'recognizing text') progressSink({ phase: 'lecture', ratio: 0.85 + (message.progress || 0) * 0.15 });
          }
        });
      })
      .catch(error => { enginePromise = null; throw error; });
  }
  worker = await enginePromise;
  return worker;
}

/** Agrandit, normalise et augmente le contraste avant lecture. */
export async function prepareImage(source, { width = 1600, contrast = 1.45 } = {}) {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return source;
  const bitmap = await createImageBitmap(source);
  const ratio = Math.max(1, width / bitmap.width);
  const w = Math.round(bitmap.width * ratio);
  const h = Math.round(bitmap.height * ratio);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  const data = image.data;
  const pixels = w * h;
  const gray = new Float32Array(pixels);
  let total = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const value = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    gray[p] = value;
    total += value;
  }
  const dark = (total / pixels) < 118;
  for (let p = 0; p < pixels; p += 1) {
    let value = dark ? 255 - gray[p] : gray[p];
    value = (value - 128) * contrast + 128;
    value = value < 0 ? 0 : value > 255 ? 255 : value;
    const i = p * 4;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export async function readImage(image, { onProgress, psm = '6' } = {}) {
  if (typeof window !== 'undefined' && typeof window.__hoopnetOcr === 'string') {
    onProgress?.({ phase: 'lecture', ratio: 1 });
    return { text: window.__hoopnetOcr, stub: true };
  }
  if (!ocrSupported()) throw new Error('OCR indisponible dans ce navigateur');
  const instance = await loadWorker(onProgress);
  onProgress?.({ phase: 'préparation de l’image', ratio: 0.82 });
  let prepared = image;
  try { prepared = await prepareImage(image); } catch { prepared = image; }
  try {
    await instance.setParameters({ tessedit_pageseg_mode: String(psm), preserve_interword_spaces: '1' });
  } catch { /* paramètres facultatifs */ }
  onProgress?.({ phase: 'lecture', ratio: 0.85 });
  const result = await instance.recognize(prepared);
  onProgress?.({ phase: 'lecture', ratio: 1 });
  return { text: result?.data?.text || '', stub: false };
}

export async function releaseOcr() {
  if (!worker) return;
  const current = worker;
  worker = null;
  enginePromise = null;
  await current.terminate().catch(() => undefined);
}
