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

## Les règles

Pour chaque équipe, par match :

- **MA** = buts marqués par A ; **EA** = buts encaissés par A
- **MB** = buts marqués par B ; **EB** = buts encaissés par B

Calculs :

- **C** (moyenne de buts attendus du match) = `(MA + EB)/2 + (MB + EA)/2`
- **D** (moyenne de buts du championnat) = total des buts marqués ÷ nombre de matchs joués (≈ 2,8)

| Verdict | Conditions (les deux doivent être vraies) |
|---|---|
| **OVER 1,5** | `C > D` **et** `MA + MB > C` |
| **UNDER 3,5** | `C < D` **et** `EA + EB < 2,4` |
| **AUCUN PARI** | sinon |

Les comparaisons sont strictes (égalité = condition non remplie). Le seuil 2,4 de la règle UNDER est
fixe, comme indiqué dans la demande.

### Hypothèses de lecture

- La formule de C est lue comme `(MA+EB)/2 + (MB+EA)/2`, moyenne des deux croisements. La parenthèse
  de la demande était ambiguë ; la lecture littérale `MA+EB + (MB+EA)/2` ne serait pas symétrique.
- D est exprimée en buts **par match** (≈ 2,8), donc sur la même échelle que C (somme de deux demi-termes).

Sur les 165 affiches de la saison 2026-27 : **65 signaux, dont 38 OVER 1,5 et 27 UNDER 3,5**.

## Données et mise à jour

- `data/xgmatch-europe.json` : championnats, équipes (GF, GA, MJ) et affiches à venir (14 jours).
- Régénéré toutes les 6 h par `.github/workflows/update-xgmatch-data.yml`, qui publie aussi `/xgmatch/` sur gh-pages.
- Hors-ligne : `xgmatch/fallback.js` (instantané embarqué) et le service worker.
- Les fixtures n'ont pas d'horaire de coup d'envoi à la seconde ni de cotes ; l'application n'utilise que
  date, heure et journée.

## Limites

Modèle descriptif, fondé sur les moyennes de la saison en cours. Il ne garantit aucun gain. Jouez responsable.
