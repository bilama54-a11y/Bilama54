/* DominaRadar — lecture d'image (OCR) 100 % locale.
 *
 * Tesseract.js est embarqué dans `./vendor/tesseract/` : l'image ne quitte jamais
 * l'appareil, aucun serveur, aucune clé. Les fichiers lourds (moteur WASM + modèle
 * français) ne partent qu'à la première capture, puis restent en cache.
 *
 * Les tests d'interface injectent `window.__dominaOcr` (chaîne de texte) pour
 * éviter de télécharger le moteur ; ce module n'est jamais appelé hors navigateur.
 */

const BASE = new URL('./vendor/tesseract/', import.meta.url).href;

let enginePromise = null;
let worker = null;
let progressSink = null;

export function ocrSupported() {
  return typeof window !== 'undefined' && typeof Worker !== 'undefined';
}

export function ocrProgress(value) {
  if (typeof progressSink === 'function') progressSink(value);
}

/* Petit module WebAssembly qui n'est valide que si le navigateur gère la SIMD :
   sert à choisir le bon binaire (tesseract.js-core n'en publie pas de « relaxed »). */
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
  10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
]);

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
        /* le bundle ESM n'expose qu'un export par défaut : on accepte les deux formes */
        const engine = typeof module.createWorker === 'function' ? module : module.default;
        if (!engine || typeof engine.createWorker !== 'function') {
          throw new Error('moteur de lecture introuvable');
        }
        const created = await engine.createWorker('fra', 1, {
          workerPath: `${BASE}worker.min.js`,
          /* fichier explicite : le worker choisirait sinon une variante « relaxedsimd »
             que tesseract.js-core ne publie pas. */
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
        return created;
      })
      .catch(error => {
        enginePromise = null;
        throw error;
      });
  }
  worker = await enginePromise;
  return worker;
}

/* Prépare l'image avant lecture : agrandissement, niveaux de gris, inversion
   des thèmes sombres, contraste. Sans cela, une capture FotMob sombre et dense
   donne un texte inutilisable (logos, notes en petits caractères). */
export async function prepareImage(source, { width = 1600, contrast = 1.45 } = {}) {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return source;
  const bitmap = await createImageBitmap(source);
  const ratio = Math.max(1, width / bitmap.width);
  const w = Math.round(bitmap.width * ratio);
  const h = Math.round(bitmap.height * ratio);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, w, h);
  const image = context.getImageData(0, 0, w, h);
  const data = image.data;
  const pixels = w * h;
  const gray = new Float32Array(pixels);
  let total = 0;
  for (let index = 0, pixel = 0; index < data.length; index += 4, pixel += 1) {
    const value = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
    gray[pixel] = value;
    total += value;
  }
  const dark = (total / pixels) < 118;
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    let value = dark ? 255 - gray[pixel] : gray[pixel];
    value = (value - 128) * contrast + 128;
    value = value < 0 ? 0 : value > 255 ? 255 : value;
    const index = pixel * 4;
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
    data[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Lit une image et renvoie le texte reconnu.
 * @param {File|Blob|string} image
 * @param {{onProgress?: (value: {phase: string, ratio: number}) => void}} options
 * @returns {Promise<{text: string, stub: boolean}>}
 */
export async function readImage(image, { onProgress, psm = '6' } = {}) {
  if (typeof window !== 'undefined' && typeof window.__dominaOcr === 'string') {
    onProgress?.({ phase: 'lecture', ratio: 1 });
    return { text: window.__dominaOcr, stub: true };
  }
  if (!ocrSupported()) throw new Error('OCR indisponible dans ce navigateur');
  const instance = await loadWorker(onProgress);
  onProgress?.({ phase: 'préparation de l’image', ratio: 0.82 });
  let prepared = image;
  try {
    prepared = await prepareImage(image);
  } catch {
    prepared = image;
  }
  try {
    /* PSM 6 : un bloc de texte homogène — c'est la forme d'une liste de
       confrontations, et c'est ce qui lit le mieux les captures denses. */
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
