# GoalRadar — détection des matchs prolifiques en buts (2026-27)

**GoalRadar** (littéralement « radar des buts ») est l'application qui repère les matchs
**prolifiques en buts** dans **20 championnats européens** et donne un verdict simple :
**OVER 1,5**, **UNDER 1,5** ou **NO BET** (rien à jouer).

- PWA : **https://bilama54-a11y.github.io/Bilama54/goalradar/**
- APK Android : Release [`apk-goalradar-v1.0.0`](https://github.com/bilama54-a11y/Bilama54/releases)
  et branche `apk-dist-goalradar`
- Code : [`goalradar/`](goalradar) (interface + moteur), [`android-goalradar/`](android-goalradar)
  (coquille WebView), [`scripts/update_goalradar_data.py`](scripts/update_goalradar_data.py)
  (collecteur 20 ligues), [`tests/goalradar-engine.test.mjs`](tests/goalradar-engine.test.mjs)
  (19 tests du moteur)

## Couverture (NB de la demande)

| # | Championnat | Pays | Division |
|---|---|---|---|
| 1 | Premier League | Angleterre | D1 |
| 2 | LaLiga | Espagne | D1 |
| 3 | Serie A | Italie | D1 |
| 4 | Bundesliga | Allemagne | D1 |
| 5 | Ligue 1 | France | D1 |
| 6 | Eredivisie | Pays-Bas | D1 |
| 7 | Primeira Liga | Portugal | D1 |
| 8 | Pro League | Belgique | D1 |
| 9 | Süper Lig | Turquie | D1 |
| 10 | Chance Liga | Tchéquie | D1 |
| 11 | Super League | Grèce | D1 |
| 12 | Bundesliga | Autriche | D1 |
| 13 | Ekstraklasa | Pologne | D1 |
| 14 | Premier Liga | Russie | D1 |
| 15 | Super League | Suisse | D1 |
| 16 | **Championship** | Angleterre | **D2** |
| 17 | **2. Bundesliga** | Allemagne | **D2** |
| 18 | **Liga 2 (Segunda División)** | Espagne | **D2** |
| 19 | **Ligue 2** | France | **D2** |
| 20 | **Serie B** | Italie | **D2** |

## La référence : μ du championnat

Comme dans Orientation Europe, **μ** est la moyenne de buts **par équipe et par match**
du championnat de l'affiche :

```
μ = Σ buts marqués de toutes les équipes ÷ Σ matchs joués de toutes les équipes
  = Σ BM ÷ Σ MJ          (soit buts par match ÷ 2)
```

Exemple (saison 2026-27, données du 23/12/2026) : Premier League μ ≈ 1,416 ·
Bundesliga μ ≈ 1,750 · Serie B μ ≈ 1,344. Les comparaisons équipe vs μ sont faites
**exactement sur les compteurs entiers** (`BM_A × ΣMJ > ΣBM × mp_A`), sans arrondi des moyennes.

## Les deux règles (verbatim de la demande)

Soient A (domicile) et B (extérieur), toutes deux dans le même championnat, avec :

- **BM/m** = buts marqués par match = `GF ÷ MP`
- **BE/m** = buts encaissés par match = `GA ÷ MP`

### 🔵 OVER 1,5

> « Équipe A et équipe B ont une moyenne de buts **supérieure à la moyenne de leur
> championnat**. **Une seule des deux équipes** a une moyenne de buts encaissés
> **supérieure ou égale à 1,6**, **et l'autre** est **inférieure ou égale à 1,3**.
> Si ok, on joue over 1.5. »
> *(Formulation rectifiée par la demande : « exactement une équipe ≥ 1,6 et l'autre ≤ 1,3 »
> remplace l'ancienne condition « au plus une équipe ≥ 1,6 ».)*

1. `BM/m(A) > μ` **et** `BM/m(B) > μ` ;
2. **exactement une** des deux équipes a `BE/m ≥ 1,6` **et l'autre** a `BE/m ≤ 1,3`
   (zéro équipe ≥ 1,6, deux équipes ≥ 1,6, ou une seconde équipe entre 1,3 et 1,6 :
   dans tous ces cas le signal est annulé) ;
3. → **OVER 1,5**.

### 🟢 UNDER 1,5

> « Pour jouer under, A et B doivent encaisser **toutes deux moins de 1,3 but par match**
> et **au moins une équipe** marque **moins de 1 but par match**. »

1. `BE/m(A) < 1,3` **et** `BE/m(B) < 1,3` ;
2. `BM/m(A) < 1` **ou** `BM/m(B) < 1` (au moins une attaque stérile) ;
3. → **UNDER 1,5**.

### ⏸ NO BET

Dans tous les autres cas : **aucun signal**, rien à jouer. Les deux règles sont
**mutuellement exclusives** : l'OVER exige une équipe avec `BE/m ≥ 1,6` alors que
l'UNDER impose `BE/m < 1,3` aux **deux** équipes — une équipe ≥ 1,6 ne peut pas être
< 1,3. (Et dans les 20 ligues couvertes μ > 1,3, `BM/m > μ` interdit aussi
`BM/m < 1`.)

### Limites de seuils (comparaisons exactes)

| Seuil | Comparaison exacte (compteurs) |
|---|---|
| `BE/m ≥ 1,6` (perméable) | `GA × 10 ≥ 16 × MP` — 1,6 pile **compte** |
| `BE/m < 1,3` (solide, UNDER) | `GA × 10 < 13 × MP` — 1,3 pile **ne passe pas** |
| `BE/m ≤ 1,3` (autre équipe, OVER) | `GA × 10 ≤ 13 × MP` — 1,3 pile **passe** |
| `BM/m < 1` (stérile) | `GF < MP` — 1 pile **ne passe pas** |
| `BM/m > μ` | `GF × ΣMJ > ΣBM × MP` — égalité **ne passe pas** |

## Contexte Poisson (indicatif, ne change pas le verdict)

λ domicile = `(BM/m(A) + BE/m(B)) · ½` · λ extérieur = `(BM/m(B) + BE/m(A)) · ½` ;
loi de Poisson sur le total → `P(Over 1,5)`, `P(Under 1,5)`, cotes justes `1/P`,
Kelly ¼ à cote saisie (1,90 par défaut). Le verdict final reste celui des règles ci-dessus.

## Données et mise à jour automatique

Cascade de sources par championnat (saison 2026/27), **open-matchday en premier**
(résultats + affiches + journées, libellés homogènes), secours football-data.co.uk puis
miroir GitHub des CSV football-data :

1. toutes les **6 h**, [`update-goalradar-data.yml`](.github/workflows/update-goalradar-data.yml)
   relance [`scripts/update_goalradar_data.py`](scripts/update_goalradar_data.py) :
   régénère [`data/goalradar-europe.json`](data/goalradar-europe.json)
   (clubs, ligues, affiches sur 14 jours) et l'instantané hors-ligne
   [`goalradar/fallback.js`](goalradar/fallback.js), valide (20 ligues, `mp = dom + ext`,
   cages cohérentes, μ dans [0,5 ; 3]), commite sur `main` puis publie sur `gh-pages`
   (`/goalradar/` + `/data/goalradar-europe.json`) ;
2. l'**APK** charge la PWA en ligne à chaque lancement → l'app est à jour **dès qu'elle est
   connectée** (l'interface, le moteur et les données sont toujours la dernière version) ;
   le service worker rafraîchit les données en réseau d'abord ;
3. sans réseau : repli sur l'instantané embarqué (`assets/www/`, 20 ligues).

## Reproduire localement

```sh
python3 scripts/update_goalradar_data.py        # collecte des 20 championnats
python3 scripts/build_goalradar_fallback.py     # instantané hors-ligne
node --test tests/goalradar-engine.test.mjs     # 19 tests des règles
python3 -m http.server 8000                     # http://localhost:8000/goalradar/
node tests/browser/goalradar-ui.cjs             # smoke test navigateur (Playwright)
```

## Limites

Modèle **descriptif** sur les moyennes de la saison en cours : pas de calibration
d'actualisation, pas de prise en compte de blessures/motivations/coupes, μ qui bouge
à chaque journée. Une règle à seuils fixes peut sérialiser des séries de faux signaux ;
les probabilités Poisson sont indicatives. **Aucune garantie de gain — jouez responsable.**
