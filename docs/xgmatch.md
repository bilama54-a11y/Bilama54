# XGMatch — détection des matchs « buts attendus » (2026-27)

**XGMatch** détecte **automatiquement** les affiches à venir qui respectent deux conditions,
et permet de **choisir manuellement** un match (championnat → équipe A → équipe B) pour obtenir le verdict.

- PWA : **https://bilama54-a11y.github.io/Bilama54/xgmatch/**
- APK Android : Release `apk-xgmatch-v1.0.0` et branche `apk-dist-xgmatch`
- Code : [`xgmatch/`](../xgmatch) (interface + moteur), [`android-xgmatch/`](../android-xgmatch)
  (coquille WebView), [`scripts/update_xgmatch_data.py`](../scripts/update_xgmatch_data.py) (collecteur),
  [`tests/xgmatch-engine.test.mjs`](../tests/xgmatch-engine.test.mjs) (10 tests)

## Couverture : 21 championnats

| Division | Championnats |
|---|---|
| D1 (15) | Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Eredivisie, Primeira Liga, Pro League, Süper Lig, Chance Liga, Super League (Grèce), Bundesliga (Autriche), Ekstraklasa, Premier Liga (Russie), Super League (Suisse) |
| D2 (6) | Championship (Angleterre), 2. Bundesliga (Allemagne), Liga 2 (Espagne), Ligue 2 (France), Serie B (Italie), **Eerste Divisie (Pays-Bas)** |

## Les règles

Notations : **BM** = buts marqués par match, **BE** = buts encaissés par match (GF/MJ et GA/MJ).

- **Buts attendus du match** : `λ = (BM_A + BE_B)/2 + (BM_B + BE_A)/2`
- **Moyenne du championnat** : `μ_champ = 2 × μ`, avec `μ = Σ buts marqués ÷ Σ matchs joués` (par équipe et par match)

| Verdict | Conditions (les deux doivent être vraies) |
|---|---|
| **OVER 1,5** | `λ > μ_champ` **et** `BM_A + BM_B > λ` |
| **UNDER 3,5** | `λ < μ_champ` **et** `BE_A + BE_B < λ` |
| **AUCUN PARI** | sinon |

Si les deux conditions OVER sont réunies, on joue OVER 1,5. Les deux branches sont mutuellement
exclusives. Les comparaisons sont strictes (égalité = condition non remplie).

### Point d'interprétation

`λ` est un nombre de buts **par match** (≈ 2,8 dans ce jeu de données), alors que `μ` est un nombre de buts
**par équipe** (≈ 1,4). Comparer `λ` directement à `μ` rendrait la règle quasi toujours vraie. La référence
retenue est donc la moyenne de buts **par match** du championnat, `2μ`. Cette correspondance est à valider
avant usage réel.

## Données et mise à jour

- `data/xgmatch-europe.json` : championnats, équipes (GF, GA, MJ) et affiches à venir (14 jours).
- Régénéré toutes les 6 h par `.github/workflows/update-xgmatch-data.yml`, qui publie aussi `/xgmatch/` sur gh-pages.
- Hors-ligne : `xgmatch/fallback.js` (instantané embarqué) et le service worker.
- Les fixtures n'ont pas d'horaire de coup d'envoi à la seconde ni de cotes ; l'application n'utilise que
  date, heure et journée.

## Limites

Modèle descriptif, fondé sur les moyennes de la saison en cours. Il ne garantit aucun gain. Jouez responsable.
