# Cages Over 1.5 — « Over 1.5 but » selon 3 conditions

Application PWA dans [`cages-over15/`](../cages-over15/) (publication : `/cages-over15/`).
Même périmètre et mêmes fonctions que [Vainqueur Net](vainqueur-net.md) (22 championnats, verdicts des
affiches à venir, « Mon duel », capture FotMob par OCR local, journal 7 jours, mise à jour automatique),
mais avec une autre règle de décision.

## 1. La règle

Pour une affiche **A (domicile) – B (extérieur)** du même championnat :

| # | Condition | Sens |
|---|-----------|------|
| 1 | **BM/m(A) > 1,4** | A marque strictement plus de 1,4 but par match |
| 2 | **BM/m(B) > 1,4** | B marque strictement plus de 1,4 but par match |
| 3 | **X + Y < Z** | X = cages inviolées par match de A, Y = de B, Z = cages inviolées par match du championnat |

- **BM/m** = buts marqués ÷ matchs joués.
- **X** = cages inviolées de A ÷ matchs joués de A ; **Y** = idem pour B.
- **Z** = Σ cages inviolées de **toutes** les équipes du championnat ÷ matchs joués du championnat
  (chaque match compte pour deux participations, donc Z est le nombre moyen de cages inviolées *par match*).

Si les trois conditions sont réunies : verdict **vert** « Over 1.5 but » → on joue **Over 1,5 but** dans ce match.
Sinon : verdict **rouge** « Pas de pari ».

### Interprétation retenue

La demande parle de « X fois », « Y fois » et d'un « nombre moyen de fois par match » pour Z.
Pour que la comparaison `X + Y < Z` ait un sens, X, Y et Z doivent être exprimés **dans la même unité**.
L'app retient donc **X et Y en cages inviolées par match** (et non en total de saison) et **Z en cages
inviolées par match**, toutes équipes confondues. C'est la convention déjà utilisée dans le dépôt
(`docs/top10-europe.md`, `docs/pl-paliers.md`) : « ΣCS ÷ matchs joués ». Comparer des totaux de saison
(ex. 4 cages) à une moyenne par match (ex. 0,55) n'aurait pas de sens.

Les deux équipes étant comparées à la moyenne du **même** championnat, Z ne vaut pas la moyenne
« par équipe » (≈ 0,28) mais la moyenne « par match » (≈ 0,55 en Premier League) : X + Y est la somme
des deux rythmes d'équipe, à comparer à la moyenne du match.

### Exactitude

Toutes les comparaisons sont faites en **entiers** (produits croisés), sans arrondi :

- `BM/m(A) > 1,4` ⟺ `gf(A) × 10 > 14 × mp(A)` (idem B) ;
- `X + Y < Z` ⟺ `(cs(A)·mp(B) + cs(B)·mp(A)) × Σmp < 2 × Σcs × mp(A) × mp(B)`,
  où `Σmp` = somme des matchs joués de toutes les équipes (= 2 × matchs du championnat).

Une égalité (`X + Y = Z`, ou `BM/m = 1,4` exactement) **n'est pas** un « Over 1.5 but ».

## 2. Exemple réel (instantané du 1er janvier 2027)

**Chelsea – Newcastle** (Premier League, 3 janvier 2027) :

- Chelsea : 18 matchs, 37 buts marqués → BM/m = 2,06 > 1,4 ✓ ; 4 cages inviolées → X = 4/18 = 0,222
- Newcastle : 18 matchs, 28 buts marqués → BM/m = 1,56 > 1,4 ✓ ; 4 cages inviolées → Y = 4/18 = 0,222
- Premier League : 99 cages inviolées ÷ 180 matchs → Z = 0,550
- X + Y = 0,444 < 0,550 ✓ → **Over 1.5 but**

## 3. Données

- **Source** : [open-matchday](https://github.com/oladeeayo/open-matchday) (dépôt GitHub, mis à jour chaque jour),
  résultats match par match de la saison 2026/27 (`results_2627.csv`) et affiches à venir (`fixtures_2627.csv`).
- **Pourquoi pas ESPN** : l'API ESPN publique (utilisée par Vainqueur Net) ne publie pas les cages inviolées ;
  les scores match par match d'open-matchday permettent de les calculer : une équipe a une cage inviolée
  quand elle encaisse 0 but (`ga == 0`). Les splits domicile/extérieur (`cs_home`, `cs_away`) sont aussi calculés
  et contrôlés (`cs = cs_home + cs_away`).
- **Couverture** : les 22 championnats de Vainqueur Net (Premier League → Super League suisse, voir
  `LEAGUES` dans `cages-over15/engine.mjs`).
- **Collecte** : `scripts/update_cages_over15_data.py` → `data/cages-over15-europe.json`, exécuté toutes les
  6 h par `.github/workflows/update-cages-over15-data.yml`. Un championnat qui échoue garde son instantané
  précédent (repli signalé dans `reference.staleLeagues`).
- **Instantané hors-ligne** : `scripts/build_cages_over15_fallback.py` → `cages-over15/fallback.js`.

## 4. Journal et limites

- Journal conservé **7 jours** sur l'appareil, purge automatique à l'ouverture (comme Vainqueur Net).
  Le bilan d'un « Over 1.5 but » est **gagné** si le total de buts du match est strictement supérieur à 1,5.
- Modèle **descriptif, non calibré** : la règle n'a pas été validée par un backtest sur des résultats de paris.
  Aucune garantie de gain. Réservé aux adultes (18+), jouez responsable.
- Les cages inviolées d'une saison en cours sont sensibles au calendrier (peu de matchs joués en début de saison).
- À l'instant de la collecte, 27 affiches sur 239 évaluées donnaient « Over 1.5 but » (instantané du 1er janvier 2027).

## 5. Tests et commandes

```sh
python3 scripts/update_cages_over15_data.py       # collecte open-matchday (réseau requis)
python3 scripts/build_cages_over15_fallback.py    # instantané hors-ligne
python3 -m http.server 8000                       # puis http://localhost:8000/cages-over15/
node --test tests/cages-over15-engine.test.mjs tests/cages-over15-capture.test.mjs
python3 tests/test_cages_over15_collector.py
```
