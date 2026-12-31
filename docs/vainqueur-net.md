# Vainqueur Net — verdict victoire ou match nul (1X / X2)

Application PWA dans [`vainqueur-net/`](../vainqueur-net/), publiée sur
**https://bilama54-a11y.github.io/Bilama54/vainqueur-net/**.

Elle évalue chaque affiche A – B d'un championnat avec **six conditions**
sur les moyennes de saison (buts marqués / encaissés par match) :

- 🟢 **vert — « Vainqueur Net : <équipe> »** : les six conditions sont réunies
  pour une équipe ; on joue sa **victoire ou le match nul** (`1X` si elle reçoit,
  `X2` si elle se déplace) ;
- 🔴 **rouge — « Pas de vainqueur Net »** : sinon, aucun pari n'est proposé.

Aucune garantie de gain, réservé aux adultes.

## Définitions

Pour une équipe ayant joué `MJ` matchs, avec `BM` buts marqués et `BE` buts encaissés :

- **BM/m** = BM ÷ MJ, **BE/m** = BE ÷ MJ ;
- **T** = BM/m + BE/m (« le total » buts marqués + encaissés par match) ;
- **μ** = Σ BM de toutes les équipes du championnat ÷ Σ MJ de toutes les équipes
  (buts par équipe et par match) ;
- **moyenne du championnat** = moyenne des T des équipes du championnat.
  Chaque rencontre comptant pour deux participations, ΣBM = ΣBE, donc cette
  moyenne vaut **2μ**. C'est la référence utilisée pour les comparaisons de totaux.

Toutes les comparaisons sont faites sur les **compteurs entiers** (produits
croisés : par ex. BE ≤ 1,2 ⟺ `BE×10 ≤ 12×MJ`), jamais sur des moyennes arrondies :
une équipe à 37 encaissés en 30 matchs (1,233…) échoue, même si l'affichage à
une décimale indiquerait « 1,2 ».

## Les 6 conditions

On cherche une équipe **W** (le vainqueur net) face à son adversaire **O** :

1. **T(W) < T(O)** — le total de W est inférieur à celui de son adversaire ;
2. **T(W) < 2μ** — le total de W est inférieur à la moyenne du championnat ;
3. **BE(W) < BE(O)** — W a une meilleure performance défensive que O ;
4. **BE(W) ≤ 1,2** ;
5. **T(O) > 2μ** — le total de O est supérieur à la moyenne du championnat ;
6. **BE(O) ≥ 1,7**.

Au plus une candidate peut passer : la condition 1 est antisymétrique (T(W) < T(O)
et T(O) < T(W) sont incompatibles) — il n'y a jamais deux vainqueurs nets sur
une affiche. Quand aucune ne passe, l'app affiche le candidat le plus proche
(nombre de conditions remplies) pour expliquer l'échec, sans proposer de pari.

### Exemple chiffré (données réelles de l'instantané)

**Watford – Queens Park Rangers** (Championship, 2μ = 2,83) :

| Équipe | MJ | BM/m | BE/m | T |
|---|---|---|---|---|
| Watford | 23 | 1,13 | 1,83 | 2,96 |
| Queens Park Rangers | 23 | 1,39 | 1,17 | 2,57 |

Pour QPR (W) face à Watford (O) : T 2,57 < 2,96 ✓ · 2,57 < 2,83 ✓ ·
BE 1,17 < 1,83 ✓ · 1,17 ≤ 1,2 ✓ · T(O) 2,96 > 2,83 ✓ · BE(O) 1,83 ≥ 1,7 ✓ →
**vert : Vainqueur Net QPR, on joue X2** (victoire ou nul de l'extérieur).

## Couverture — 22 championnats

Les 20 meilleurs championnats d'Europe, plus la Championship, la League One et
la League Two anglaises (les championnats nommément cités — Serie A, 2. Bundesliga,
Liga 2, Ligue 1 — font déjà partie des 20 meilleurs et sont dédoublonnés par slug ESPN) :

| Pays | Championnats |
|---|---|
| Angleterre | Premier League (D1), Championship (D2), League One (D3), League Two (D4) |
| Espagne | LaLiga (D1), Liga 2 (D2) |
| Italie | Serie A (D1), Serie B (D2) |
| Allemagne | Bundesliga (D1), 2. Bundesliga (D2) |
| France | Ligue 1 (D1), Ligue 2 (D2) |
| Pays-Bas, Portugal, Belgique, Turquie, Tchéquie, Grèce, Autriche, Pologne, Russie, Suisse | Eredivisie, Primeira Liga, Pro League, Süper Lig, Chance Liga, Super League (Grèce), Bundesliga Autriche, Ekstraklasa, Premier Liga (Russie), Super League Suisse (D1) |

## Source ESPN et mise à jour automatique

Source unique : **l'API publique ESPN** (`site.web.api.espn.com`), gratuite et
sans clé — la même source que l'application UCL du dépôt.

- `.github/workflows/update-vainqueurnet-data.yml` tourne **toutes les 6 heures**
  (cron `35 */6 * * *`) et à la demande :
  1. `scripts/update_vainqueurnet_data.py` lit, pour chaque slug ESPN (`eng.1`, `eng.3`, `ger.2`…),
     le endpoint `/apis/v2/sports/soccer/<slug>/standings` (totaux BM/BE/MJ/classement)
     et le endpoint `/apis/site/v2/sports/soccer/<slug>/scoreboard` (affiches à venir sur 14 jours) ;
  2. il écrit `data/vainqueurnet-europe.json`, régénère l'instantané hors-ligne
     `vainqueur-net/fallback.js` (`scripts/build_vainqueurnet_fallback.py`),
     commit sur `main` et publie l'app sur la branche `gh-pages` sous `/vainqueur-net/`.
- L'app charge l'instantané publié à chaque ouverture (réseau d'abord, cache puis
  repli embarqué) : **aucune action de l'utilisateur n'est requise**.
- Bouton **« ⟳ ESPN direct »** (onglet « Mon duel ») : recharge la ligue choisie
  directement depuis l'API ESPN dans le navigateur (utile entre deux publications).
  Si le navigateur ou le réseau refuse l'appel (CORS), l'instantané publié est conservé
  et un message l'indique — rien n'est inventé.
- **Résilience** : si ESPN est injoignable pour un championnat lors d'une collecte,
  les données précédemment publiées de ce championnat sont conservées et marquées
  « repli » dans le champ source ; le site ne se vide jamais sur un échec ponctuel.
  Les identifiants d'équipes sont stables entre collectes (correspondance par
  identifiant ESPN, à défaut par nom normalisé).
- L'instantané initial du dépôt a été constitué des replis existants
  (open-matchday via GoalRadar ; football-data.co.uk via DominaRadar pour
  League One/League Two) ; la première exécution du workflow le remplace
  intégralement par les données ESPN.

Le moteur de règles n'utilise que les totaux de saison (BM, BE, MJ) et μ :
aucun split domicile/extérieur n'est requis, la collecte est donc légère
(1 appel classements + 3 fenêtres de calendrier par ligue).

## Fonctions de l'app

- **Verdicts** : toutes les affiches à venir (7/14 jours, filtre par ligue) évaluées
  automatiquement, badge vert/rouge, détail des 6 conditions dépliable,
  bouton « Ajouter au journal ». Filtre « Vainqueurs nets uniquement ».
- **Mon duel** : championnat + deux équipes → verdict en grand (vert/rouge),
  tableau des moyennes et checklist des 6 conditions ; inverser A/B ; ESPN direct.
- **Capture FotMob** : dépôt d'une capture (glisser-déposer ou sélecteur) ; OCR
  100 % local (Tesseract.js embarqué dans `vainqueur-net/vendor/`, modèle français —
  l'image ne quitte jamais l'appareil, aucune clé) ; le parseur
  (`vainqueur-net/capture.mjs`) retrouve ligue et équipes dans les données ESPN
  (tolérance aux fautes d'OCR), affiche le texte réellement lu, et laisse toujours
  corriger les sélections avant l'analyse (« Saisir à la main » si la lecture échoue).
  Le verdict d'une capture est archivé automatiquement au journal.
- **Journal** : archive les rencontres évaluées (affiches, duel, capture) avec leur
  verdict, pendant **7 jours**. Passé ce délai, les entrées sont **supprimées
  automatiquement** (purge à chaque ouverture et à chaque ajout — fonction pure
  `purgeJournal` du moteur, testée). Saisie du score final d'un verdict vert →
  résultat gagné/perdu (1X/X2 : le nul du vainqueur net compte comme gagné),
  bilan, suppression unitaire, **export JSON/CSV** avant la purge.
  Le journal est local à l'appareil (`localStorage`, clé `vn_journal_v1`).
- **Ligues** : μ, 2μ, nombre de clubs et matchs joués par championnat, source.
- **Install** : règles, couverture, installation PWA.

## Schéma JSON (`data/vainqueurnet-europe.json`)

```jsonc
{
  "season": "2026-27",
  "updatedAt": "2026-12-31T07:20:13Z",
  "source": "ESPN — …",
  "reference": { "winnerConcededMax": 1.2, "opponentConcededMin": 1.7, "meanT": "2μ…" },
  "leagues": { "eng.1": { "id": "eng.1", "name": "Premier League", "country": "Angleterre",
                          "tier": "D1", "teamsCount": 20, "matchesPlayed": 170,
                          "totalGoals": 475, "mu": 1.3971, "source": "ESPN" } },
  "teams": [ { "id": "arsenal", "league": "eng.1", "espnId": "359", "name": "Arsenal",
               "mp": 17, "w": 9, "d": 4, "l": 4, "gf": 33, "ga": 14, "pts": 31 } ],
  "fixtures": [ { "id": "…", "date": "2027-01-01", "time": "16:00", "league": "eng.2",
                  "home": "Watford", "away": "Queens Park Rangers",
                  "homeId": "watford", "awayId": "queens-park-rangers" } ]
}
```

## APK Android

[`android-vainqueurnet/`](../android-vainqueurnet/) est une coquille WebView (aucune dépendance externe,
même modèle que GoalRadar) : au lancement elle charge l'URL GitHub Pages de l'app (mise à jour automatique),
avec repli sur les assets embarqués hors-ligne (app + instantané 22 ligues + moteur OCR).
Le workflow `.github/workflows/build-apk-vainqueurnet.yml` (manuel ou push sur `main`) lance les tests,
prépare `assets/www`, construit `VainqueurNet-22championnats-2026-27.apk` (debug signé) et, sur `main`
uniquement, le publie en pièce jointe de la release **apk-vainqueurnet-v1.0.0** et sur la branche
orpheline **`apk-dist-vainqueurnet`** (fichier directement téléchargeable).

## Commandes

```sh
python3 scripts/update_vainqueurnet_data.py     # collecte ESPN réelle (réseau requis)
python3 scripts/build_vainqueurnet_fallback.py  # régénère vainqueur-net/fallback.js
python3 -m http.server 8000                      # puis http://localhost:8000/vainqueur-net/
node --test tests/vainqueurnet-engine.test.mjs tests/vainqueurnet-capture.test.mjs
python3 -m unittest tests.test_vainqueurnet_collector
```

## Limites

- L'endpoint ESPN utilisé est public mais **non officiel** : il peut changer ou
  être momentanément indisponible (le repli sur l'instantané précédent couvre ce cas).
- Les règles comparent les **totaux de saison** des deux équipes (domicile et
  extérieur confondus), exactement comme énoncé ; aucun filtre de forme récente
  ou domicile/extérieur n'est appliqué.
- Une affiche dont une équipe n'a joué aucun match, ou une ligue sans données
  cohérentes (ΣBM ≠ ΣBE), rend un verdict rouge « Pas de vainqueur Net » motivé
  par des données insuffisantes — jamais de vainqueur inventé.
- L'OCR d'une capture FotMob dense peut mal lire un nom : le tableau est toujours
  corrigeable avant l'analyse, et le texte lu est montré tel quel.
- **Comparaison avec FotMob** : FotMob affiche ses moyennes à **1 décimale**,
  l'app calcule en exact à 2 décimales sur les mêmes totaux ESPN — d'où des
  écarts apparents (ex. Hull City–Leeds, 31/12/2026 : 23 buts en 18 matchs =
  1,28 affiché ici contre « 1,3 » chez FotMob ; Leeds 14 encaissés en 18 matchs
  = 0,78 contre « 0,8 »). Chaque verdict affiche donc les totaux bruts
  (marqués / encaissés / matchs joués) pour permettre le rapprochement ligne à ligne.
- Le journal est conservé **sur l'appareil** pendant 7 jours puis purgé :
  exporte-le avant ce délai pour garder l'historique.
- Modèle descriptif non calibré : aucune garantie de gain, 18+.
