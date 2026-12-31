# Moteur de lecture de captures (OCR local)

Fichiers embarqués pour que l'onglet **Capture** de DominaRadar lise une image **dans le
navigateur** : aucune photo n'est envoyée à un serveur, aucun compte, aucune clé.

| Fichier | Origine | Licence |
|---|---|---|
| `tesseract.esm.min.js` (7.0.0) | [tesseract.js](https://github.com/naptha/tesseract.js) | Apache-2.0 |
| `worker.min.js` (7.0.0) | tesseract.js | Apache-2.0 |
| `core/tesseract-core-{simd-,}lstm.wasm{,.js}` (6.1.2) | [tesseract.js-core](https://github.com/naptha/tesseract.js-core) | Apache-2.0 |
| `lang/fra.traineddata.gz` (tessdata `4.0.0_best_int`) | [tessdata](https://github.com/tesseract-ocr/tessdata) | Apache-2.0 |

## Poids et chargement

* Total embarqué : **≈ 8,5 Mo**. Le téléchargement réel est de **≈ 4,7 Mo une seule fois**
  (bundle 62 Ko, worker 109 Ko, un seul binaire cœur 3,8 Mo, modèle français 0,7 Mo). Le binaire
  est choisi par `domination/ocr.mjs` selon la prise en charge de la SIMD : un navigateur ancien
  télécharge la variante `tesseract-core-lstm.wasm.js` au lieu de `…-simd-lstm…`.
* `corePath` pointe volontairement sur un **fichier** : le worker choisirait sinon une variante
  `tesseract-core-relaxedsimd-lstm.wasm.js` que tesseract.js-core ne publie pas.
* Les `.wasm` séparés ne sont pas embarqués : les fichiers `.wasm.js` contiennent déjà le binaire
  en base64.
* Rien n'est préchargé au démarrage : les fichiers partent à la première capture, puis le
  service worker les garde en cache.
* Le classement linguistique `fra` suffit pour les noms de clubs et les dates françaises ;
  aucun autre modèle n'est nécessaire.

## Mise à jour

Remplacer les fichiers depuis `npm pack tesseract.js tesseract.js-core @tesseract.js-data/fra`
en conservant cette arborescence, puis incrémenter `VERSION` dans `domination/sw.js`.
