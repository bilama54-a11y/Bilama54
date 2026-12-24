# XGMatch — détection des matchs « buts attendus » (2026-27)

**XGMatch** détecte **automatiquement** les affiches à venir qui respectent deux conditions,
et permet de **choisir manuellement** un match (championnat → équipe A → équipe B) pour obtenir le verdict.

- PWA : **https://bilama54-a11y.github.io/Bilama54/xgmatch/**
- APK Android : Release `apk-xgmatch-v1.0.0` et branche `apk-dist-xgmatch`
- Code : [`xgmatch/`](../xgmatch) (interface + moteur), [`android-xgmatch/`](../android-xgmatch)
  (coquille WebView), [`scripts/update_xgmatch_data.py`](../scripts/update_xgmatch_data.py) (collecteur),
  [`tests/xgmatch-engine.test.mjs`](../tests/xgmatch-engine.test.mjs) (12 tests)

## Couverture : 21 championnats

| Division | Championnats |
|---|---|
| D1 (15) | Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Eredivisie, Primeira Liga, Pro League, Süper Lig, Chance Liga, Super League (Grèce), Bundesliga (Autriche), Ekstraklasa, Premier Liga (Russie), Super League (Suisse) |
| D2 (6) | Championship (Angleterre), 2. Bundesliga (Allemagne), Liga 2 (Espagne), Ligue 2 (France), Serie B (Italie), **Eerste Divisie (Pays-Bas)** |

## Les règles (V2)

Pour chaque équipe, par match :

- **MA** = buts marqués par A ; **EA** = buts encaissés par A
- **MB** = buts marqués par B ; **EB** = buts encaissés par B

Calculs :

- **C** (moyenne de buts attendus du match) = `(MA + EB)/2 + (MB + EA)/2`
- **D** (moyenne de buts du championnat) = total des buts marqués ÷ nombre de matchs joués (≈ 2,8)

| Verdict | Conditions (toutes doivent être vraies) |
|---|---|
| **OVER 1,5** | `C > D` · `MA + MB > C` · `MA > D/2` · `MB > D/2` · (`EA > D/2` **ou** `EB > D/2`) |
| **UNDER 3,5** | `C < D` · `EA + EB < 2,4` · `EA < 1,3` · `EB < 1,3` · (`MA < 1,3` **ou** `MB < 1,3`) |
| **AUCUN PARI** | sinon |

Les comparaisons sont strictes (égalité = condition non remplie).

Les conditions V1 (`C > D`, `MA + MB > C`, `C < D`, `EA + EB < 2,4`) ont été conservées ; les
conditions V2 (`D/2`, `1,3`) s'y ajoutent. Les deux doivent être vraies.

### Hypothèses de lecture

- La formule de C est lue comme `(MA+EB)/2 + (MB+EA)/2`, moyenne des deux croisements.
- D est exprimée en buts **par match** (≈ 2,8), sur la même échelle que C.

Sur les 165 affiches de la saison 2026-27 : **12 signaux, dont 5 OVER 1,5 et 7 UNDER 3,5** (V2).

## Données et mise à jour

- `data/xgmatch-europe.json` : championnats, équipes (GF, GA, MJ) et affiches à venir (14 jours).
- Régénéré toutes les 6 h par `.github/workflows/update-xgmatch-data.yml`, qui publie aussi `/xgmatch/` sur gh-pages.
- Hors-ligne : `xgmatch/fallback.js` (instantané embarqué) et le service worker.
- Mise à jour automatique : le service worker prend toujours la version en ligne quand il y a du réseau (réseau d'abord, cache seulement hors connexion). La page se recharge une fois quand une nouvelle version est activée.
- Les fixtures n'ont pas d'horaire de coup d'envoi à la seconde ni de cotes ; l'application n'utilise que
  date, heure et journée.

## Limites

Modèle descriptif, fondé sur les moyennes de la saison en cours. Il ne garantit aucun gain. Jouez responsable.
