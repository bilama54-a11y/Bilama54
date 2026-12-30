# Hypothèse « domicile T < 227 + rang défensif » — vérification

**Hypothèse testée :** « En NBA, lorsque l'équipe qui reçoit a un total
points marqués + points encaissés inférieur à 227 et un rang défensif inférieur
à 17 et inférieur à celui de l'équipe visiteuse, l'équipe qui reçoit gagne dans
plus de 75 % des cas. »

**Verdict : ❌ non vérifiée.** Le taux réel est de **69,3 %** sur 1947-2025
(19 209 victoires / 27 737 matchs qualifiés), et seulement **64,1 %** sur
2020-2025. Le seuil de 75 % n'est jamais atteint, ni globalement, ni sur
aucune période récente — et **aucune des 864 variantes testées** (seuil de
total, rang défensif, écart de rang) ne l'atteint non plus : le maximum est
**74,3 %**. Le signal est toutefois réel : la condition fait gagner environ
**+6 à +9 points** par rapport au taux de victoire à domicile de référence.

---

## 1. Données et méthode

- **Source :** `nba_elo.csv`, archive FiveThirtyEight / Neil Paine
  (github.com/Neil-Paine-1/NBA-elo), **75 482 matchs** de 1946-11-01 au
  2025-04-13 (saisons 1947→2025), scores et statut domicile/extérieur.
- **Script reproductible :** `scripts/verify_hypothese_domicile.py`
  (téléchargement automatique des données si absentes).
- **Filtres :** saison régulière uniquement (playoffs et matchs neutres
  exclus ; 0 match nul dans les données).
- **Stats à chaud :** pour chaque match, P/G et PE/G de chaque équipe sont
  recalculés sur les matchs **déjà joués dans la saison** — aucune
  anticipation sur la fin de saison. `T = P/G + PE/G`.
- **Rang défensif :** rang de compétition sur PE/G croissant
  (1 + nombre d'équipes strictement meilleures), même convention que
  `hoopradar/engine.mjs`. « Rang < 17 » = parmi les 16 meilleures défenses.

## 2. Résultats — taux de victoire du domicile

| Période | Baseline (tous matchs) | Hypothèse (T<227, rangDef<17, rangDef<visiteur) |
|---|---|---|
| 1947-1979 | 62,9 % | **69,0 %** (5 227/7 577) |
| 1980-1999 | 63,0 % | **71,8 %** (6 074/8 465) — meilleure période |
| 2000-2009 | 60,5 % | **69,1 %** (3 286/4 758) |
| 2010-2019 | 59,0 % | **67,8 %** (3 157/4 653) |
| 2020-2025 | 55,3 % | **64,1 %** (1 465/2 284) |
| **Total 1947-2025** | 61,1 % | **69,3 %** (19 209/27 737), IC 95 % : 68,7–69,8 % |
| **Total 2000-2025** | 58,8 % | **67,6 %** (7 908/11 695), IC 95 % : 66,8–68,5 % |

Intervalle de confiance à 95 % (proportion) : la borne haute est à
**69,8 %** sur l'ensemble de l'histoire et à **68,5 %** sur 2000-2025 —
très en dessous des 75 % revendiqués.

## 3. Robustesse

| Variante | Taux |
|---|---|
| Rang ≤ 17 (au lieu de < 17) | 69,0 % |
| Playoffs inclus | 69,1 % |
| Rang < 12 (seuil du cas mixte de la méthode) | 70,0 % |

Aucune variante ne rapproche le résultat de 75 %.

## 4. Détail par saison (2000-2025)

Une seule saison dépasse 75 % : **2009 (76,5 %)**. Les autres oscillent entre
61,3 % (2017) et 73,6 % (2000). Sur les cinq dernières saisons complètes :
2021 : 61,9 % · 2022 : 66,5 % · 2023 : 65,1 % · 2024 : 62,0 % · 2025 : 61,7 %.

## 5. Lecture

- **Le sens de l'hypothèse est juste** : domicile + petit total + meilleure
  défense que le visiteur est bien un signal favorable (+6 à +9 points vs
  baseline). C'est cohérent avec l'idée de la méthode (vocation défensive,
  matchs serrés où l'avantage du terrain pèse davantage).
- **Le chiffre de 75 % est surestimé** : il correspond au mieux à quelques
  saisons isolées (2009, 1951, 1964), pas à la règle générale.
- **Le signal s'efface** : 71,8 % (1980-1999) → 64,1 % (2020-2025), alors que
  la baseline domicile tombe à 55,3 %. L'avantage du terrain a reculé ces
  dernières années, et la condition n'a pas suivi.
- **Seuil 227 dépendant de l'ère** : le total moyen de la ligue a varié de
  135 (1947) à 237 (1962) et vaut ~227 en 2023-2025. Le seuil de 227 est
  calibré pour l'ère actuelle ; sur les décennies antérieures il est peu
  (voire pas) discriminant.

## 6. Variantes testées (balayage systémique)

Script : `scripts/verify_hypothese_variantes.py`. **216 combinaisons × 4
périodes = 864 cellules** : T_domicile < 227/220/210 × T_visiteur libre/< 227/
< 220 × rangDef_domicile < 17/12/10/8/5/libre × écart de rang ≥ 0/3/5/8.

**Aucune cellule n'atteint 75 %.** Meilleure combinaison par période
(effectif ≥ 150) :

| Période | Meilleur taux | Combinaison | n |
|---|---|---|---|
| 1947-2025 | **74,3 %** | T_dom<227, T_vis<220, rangDef<5, écart≥8 | 4 241 |
| 2000-2025 | 72,4 % | idem | 2 246 |
| 2010-2025 | 71,0 % | T_dom<227, T_vis<227, rangDef<5, écart≥8 | 1 420 |
| 2020-2025 | 73,1 % | idem | 320 |

Effet marginal de chaque resserrement (période 1947-2025, conditions de base
sinon inchangées) :

| Resserrement | Taux | Gain |
|---|---|---|
| Base (rangDef<17) | 69,3 % | — |
| rangDef < 5 | 70,6 % | +1,3 |
| T_visiteur < 220 | 70,4 % | +1,1 |
| écart de rang ≥ 5 | 71,0 % | +1,7 |
| écart de rang ≥ 8 | 72,1 % | +2,8 |
| tout empilé (meilleur) | 74,3 % | +5,0 |

Chaque condition supplémentaire améliore le taux, mais avec des rendements
décroissants et des effectifs qui fondent : le plafond de cette famille de
règles se situe autour de **70-74 %**, jamais 75 %. Sur la période récente
(2020-2025), même les conditions les plus strictes plafonnent à ~73 % sur un
petit échantillon (n = 320).

> **Ajustement de l'application (30/12/2026)** : l'app HoopDom déployée utilise
> le seuil de rang défensif **< 13** (au lieu de < 5), sur demande — quasi même
> taux mais deux fois plus de matchs : **74,0 %** sur 1947-2025 (n = 9 045),
> 71,3 % sur 2000-2025, 70,9 % sur 2010-2025, 72,0 % sur 2020-2025 (n = 225).

## 7. Limites

- Les rangs sont recalculés match par match sur la saison en cours : en début
  de saison (peu de matchs joués) ils sont bruités. Le filtre « ≥ 10 matchs
  joués par chaque équipe » donne un résultat quasi identique (68,0 % sur
  2000-2025).
- Les données s'arrêtent au 13 avril 2025 (fin de saison 2024-25) ; la
  saison 2025-26 et l'instantané 2026-27 du dépôt ne sont pas couverts.
- Le backtest mesure une corrélation historique, pas une cote : un taux de
  69 % ne signifie pas un pari rentable sans tenir compte des cotes du
  bookmaker.
