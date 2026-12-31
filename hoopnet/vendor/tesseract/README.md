# Moteur de lecture de captures HoopNet (OCR local)

Fichiers embarqués pour que l’onglet **Capture** de HoopNet lise une image **dans le
navigateur** : aucune photo n’est envoyée à un serveur, aucun compte, aucune clé.

| Fichier | Origine | Licence |
|---|---|---|
| `tesseract.esm.min.js` (7.0.0) | [tesseract.js](https://github.com/naptha/tesseract.js) | Apache-2.0 |
| `worker.min.js` (7.0.0) | tesseract.js | Apache-2.0 |
| `core/tesseract-core-{simd-,}lstm.wasm.js` (6.1.2) | [tesseract.js-core](https://github.com/naptha/tesseract.js-core) | Apache-2.0 |
| `lang/fra.traineddata.gz` (tessdata `4.0.0_best_int`) | [tessdata](https://github.com/tesseract-ocr/tessdata) | Apache-2.0 |

## Poids et chargement

* Total embarqué : **≈ 8,5 Mo**. Le service worker les précharge au premier chargement
  (les deux variantes du cœur sont incluses) ; une lecture utilise environ **4,7 Mo** de
  ressources (bundle, worker, un binaire cœur et modèle français).
* `corePath` pointe sur un **fichier** : le worker choisit ainsi la variante SIMD ou non
  publiable sans dépendre d’un CDN.
* Les `.wasm` séparés ne sont pas nécessaires : les fichiers `.wasm.js` contiennent déjà le
  binaire en base64.
* Les chemins `workerPath`, `corePath` et `langPath` sont fournis par `hoopnet/ocr.mjs`.
  Le service worker met ces ressources en cache pour permettre la lecture hors ligne après
  le premier chargement.
* Le classement linguistique `fra` suffit pour les noms de clubs et les dates françaises.

## Mise à jour

Remplacer les fichiers depuis `npm pack tesseract.js tesseract.js-core @tesseract.js-data/fra`
en conservant cette arborescence, puis incrémenter `VERSION` dans `hoopnet/sw.js`.
Les licences sont conservées dans les fichiers `LICENSE-*` de ce dossier.
