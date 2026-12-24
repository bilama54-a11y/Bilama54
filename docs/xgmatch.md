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

Notations (par équipe, par match) : **BM** = buts marqués (GF/MJ), **BE** = buts encaissés (GA/MJ),
**E** = (BM + BE) / 2.

- **Moyenne du championnat** : `μ_champ` = moyenne des E de toutes les équipes du championnat
  (égale à Σ buts marqués ÷ Σ matchs joués).
- **Moyenne de buts attendus du match** : `MA = (E_A + E_B) / 2`

| Verdict | Conditions (les deux doivent être vraies) |
|---|---|
| **OVER 1,5** | `MA > μ_champ` **et** `BM_A + BM_B > MA` |
| **UNDER 3,5** | `MA < μ_champ` **et** `BE_A + BE_B < MA` |
| **AUCUN PARI** | sinon |

Si les deux conditions OVER sont réunies, on joue OVER 1,5. Les comparaisons sont strictes
(égalité = condition non remplie).

### Point d'attention : échelle

`MA` et `μ_champ` sont des moyennes **par équipe** (≈ 1,44 buts). Les sommes `BM_A + BM_B` et
`BE_A + BE_B` sont des totaux **à deux équipes** (≈ 2,88 buts). Comparées telles quelles, la condition
OVER est presque toujours vraie et la condition UNDER presque jamais.

Sur les 165 affiches de la saison 2026-27 : **78 OVER 1,5 et 0 UNDER 3,5** avec la règle telle quelle.
Si l'on compare la demi-somme `(BM_A + BM_B)/2` et `(BE_A + BE_B)/2` à `MA`, on obtient 38 OVER 1,5
et 40 UNDER 3,5. Cette variante n'est pas encore implémentée : elle attend la décision de l'utilisateur.

## Données et mise à jour

- `data/xgmatch-europe.json` : championnats, équipes (GF, GA, MJ) et affiches à venir (14 jours).
- Régénéré toutes les 6 h par `.github/workflows/update-xgmatch-data.yml`, qui publie aussi `/xgmatch/` sur gh-pages.
- Hors-ligne : `xgmatch/fallback.js` (instantané embarqué) et le service worker.
- Les fixtures n'ont pas d'horaire de coup d'envoi à la seconde ni de cotes ; l'application n'utilise que
  date, heure et journée.

## Limites

Modèle descriptif, fondé sur les moyennes de la saison en cours. Il ne garantit aucun gain. Jouez responsable.
