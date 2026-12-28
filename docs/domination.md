# DominaRadar — domination H2H + écart au classement

**Adresse permanente (après déploiement) : https://bilama54-a11y.github.io/Bilama54/domination/**

Application PWA indépendante dans **[`domination/`](../domination/)** : elle repère les matchs où une
équipe domine son adversaire en face-à-face **et** au classement, puis propose **victoire ou match nul**
(1X / X2) en faveur de cette équipe. Couverture visée : divisions inférieures d’Europe, D1 d’Asie,
d’Afrique et d’Amérique latine.

```sh
python3 scripts/build_domination_fallback.py     # démonstration embarquée
python3 scripts/update_domination_data.py        # collecte réelle (réseau requis)
python3 scripts/serve_domination.py --port 8000  # puis http://localhost:8000/domination/
node --test tests/domination-engine.test.mjs     # 28 tests du moteur
python3 -m unittest tests.test_domination_collector   # 19 tests du collecteur
```

## 1. La règle, exactement

Pour une affiche **A – B** (même championnat) :

| Condition | Seuil par défaut | Détail |
|---|---|---|
| **Face-à-face dominant** | écart ≥ **4** victoires | sur l’ensemble des confrontations directes connues |
| **dont victoires récentes** | **2** victoires minimum | dans les **5** dernières confrontations |
| **Écart au classement** | ≥ **10** points | les deux équipes ont joué ≥ **5** matchs |

* Les deux conditions sont **obligatoires**.
* Le **dominateur** doit être **la même équipe** dans les deux conditions. Si le face-à-face désigne A
  et le classement B, le match est un **conflit** : aucun pari n’est proposé.
* Signal final : **1X** si le dominateur reçoit, **X2** s’il se déplace.
* Si moins de **4** confrontations sont connues, la condition est déclarée **non évaluable** — jamais
  « validée par défaut ».
* Tous les seuils sont modifiables dans l’onglet **Méthode** (stockage local, valeurs par défaut
  ci-dessus).

Le moteur (`domination/engine.mjs`) est pur et déterministe : chaque verdict est recalculé dans le
navigateur à partir des rencontres et du classement publiés. Un match ne peut pas être « conforme »
parce qu’un score de confiance est élevé.

### Indice de domination

Score 0–100 qui **trie** les signaux, sans valeur décisionnelle :

```
score = 100 × (0,40 × min(écartH2H, 8)/8
             + 0,20 × min(victoiresRécentes, 3)/3
             + 0,32 × min(écartPoints, 20)/20
             + 0,08 × (0,5×min(confrontations, 8)/8 + 0,5×min(totalMatchsJoués, 30)/30))
```

### Cote juste (indicative)

Deux lois de Poisson indépendantes, λ = moyenne (attaque de l’équipe, défense de l’adversaire) sur la
saison, puis P(1X) et P(X2). Estimation **descriptive**, sans avantage du terrain, sans calibration :
elle ne constitue pas un conseil de mise et ne prouve aucun « edge ».

## 2. Aucun quota : seuls les matchs éligibles sont affichés

L’application n’a **pas d’objectif de nombre** à remplir : elle affiche **tous les matchs éligibles**
de la journée, c’est-à-dire ceux qui valident les deux conditions, et rien d’autre.

* Si trois matchs sont éligibles, trois sont affichés ; s’il n’y en a aucun, l’écran l’écrit
  (« Aucun match éligible ce jour ») sans proposer de pari.
* Un match non conforme n’est **jamais** ajouté pour atteindre un compte : il ne peut apparaître que
  dans le bloc **« Écarts du jour — non éligibles »**, explicitement marqué comme tel.
* La section **« Matchs éligibles sur la fenêtre »** liste, jour par jour, tout ce qui est éligible
  dans la fenêtre collectée (7 jours par défaut) ; un clic ouvre la journée correspondante.

## 3. Étudier une confrontation saisie à la main

L’onglet **Ma confrontation** applique **exactement** les mêmes conditions à une affiche de ton choix,
même si elle ne figure pas au calendrier :

1. tu choisis l’équipe qui reçoit, puis celle qui se déplace (liste des 38 championnats collectés) ;
2. l’app reconstruit le face-à-face et le classement des deux équipes, puis rend le verdict
   (éligible / conflit / non éligible) avec les deux conditions chiffrées et les raisons d’un refus.

Données publiées pour cela, par championnat, dans `leagues[].squad` de l’instantané :

* `teams` — le classement courant (`id`, `name`, `rank`, `points`, `played`, `gf`, `ga`) ;
* `pairs` — pour chaque paire réellement rencontrée : `[i, j, victoires_i, victoires_j, nuls,
  "HDA…", dernière_date]`, avec `i < j` (indices de `teams`) et les lettres vues de l’équipe `i`
  (`H` = victoire de `i`, `A` = victoire de `j`, `D` = nul), la plus récente en tête.

Aucune donnée n’est inventée : une paire jamais rencontrée donne un face-à-face vide, donc
« non évaluable ». Deux équipes de championnats différents sont refusées (l’écart de points n’aurait
aucun sens). Les championnats couverts seulement par API-Football (clé absente) ne proposent pas de
squad tant que la clé n’est pas fournie.

## 3 bis. Lire une capture d’écran

Onglet **Capture** : on choisit une ou plusieurs images, l’application en extrait les confrontations,
les affiche dans un tableau **modifiable**, puis applique les mêmes conditions que partout.

* **Tout se passe sur l’appareil.** L’OCR est [Tesseract.js](https://github.com/naptha/tesseract.js)
  embarqué dans `domination/vendor/tesseract/` (Apache-2.0) : aucune image n’est envoyée, aucun
  serveur, aucune clé. Le moteur (≈ 4,7 Mo la première fois, modèle français inclus) n’est téléchargé
  qu’à la première capture, puis conservé par le service worker.
* **L’image est préparée avant lecture** (`prepareImage`) : agrandissement à 1 600 px, niveaux de gris,
  inversion des thèmes sombres (captures FotMob), contraste. Sans cela, une liste dense avec logos
  donne un texte inexploitable.
* **Deux lectures, la meilleure gagne.** Mode bloc (PSM 6) d’abord, qui lit bien les noms ; si moins de
  trois lignes se rattachent aux deux équipes, second passage en texte épars (PSM 11), qui rattrape les
  lignes encombrées de logos. La lecture retenue est celle qui rattache le plus de confrontations.
* **Le bruit est écarté** : en-têtes (« Matchs précédents (11) », « Équipe vs équipe », « Victoires 9 »),
  intitulés de compétition, artefacts de logos (« [= », « Ve) », « @) »), dates prises pour des scores
  (`2021-10-30`), bilans à trois nombres (`9 - 2 - 0`) et scores invraisemblables (`14-40`).
* **Les deux équipes sont déduites de la fréquence**, pas de la première ligne — souvent un en-tête.
* **Rien n’est deviné sans contrôle.** La lecture produit un tableau *date · recevant · score ·
  visiteur* que l’on corrige (noms, scores, lignes manquantes) avant de cliquer sur
  « Calculer le verdict ». Les en-têtes de compétition (« NATIONAL LEAGUE NORTH »), les dates
  françaises et les mises en page verticales sont écartés ou recomposés.
* **Le classement vient de l’instantané publié** quand les deux clubs y figurent : les points et les
  matchs joués sont préremplis et restent modifiables. Sinon, il faut les saisir — sans eux, la
  condition classement reste **non évaluable** et l’application le dit.
* **Traçabilité.** La carte de verdict rappelle que les données viennent d’une capture corrigée à la
  main, donc hors collecte automatique : ni vérifiées, ni archivées.
* **Jamais bloquant.** Le tableau de correction est **toujours** affiché, même sans capture ; « Saisir
  à la main » ajoute une ligne vide ; un bloc « Texte lu sur l’image » repliable montre ce que l’OCR a
  réellement lu, pour comprendre un échec. Dépôt par sélection de fichier, glisser-déposer ou collage (Ctrl+V).
* Module pur testé hors navigateur : `domination/capture.mjs` (`parseCaptureText`,
  `captureOutcomes`, `buildCaptureMatch`, `findCaptureContext`).

## 4. Écrans

* **Signaux** — navigation par journée (fuseau local), nombre de matchs éligibles du jour, cartes de
  signal :
  classement des deux équipes, bilan H2H avec l’écart et les victoires récentes, pari 1X/X2, indice,
  cote juste, détail des confrontations, ajout au journal.
* **Ma confrontation** — étude d’une affiche choisie à la main, en deux temps : on choisit d’abord le
  **championnat**, et les deux listes d’équipes se limitent à cette division (24 clubs au lieu de
  plusieurs centaines).
* **Capture** — lire une capture d’écran (FotMob, FlashScore…) et en tirer un verdict (voir section 3 bis).
* **Scanner** — toutes les affiches de la journée avec leur verdict (conforme / conflit / partiel /
  données insuffisantes), recherche, filtres par championnat et par verdict, et **calculateur manuel**
  (saisie libre des victoires H2H, des victoires récentes, des points et des matchs joués).
* **Couverture** — chaque championnat configuré avec son statut : `collecté`, `aucune affiche dans la
  fenêtre`, `clé API absente`, `source indisponible`. Import possible d’un instantané JSON local
  (jamais envoyé).
* **Méthode** — seuils exacts, formules, limites, réglage des seuils, jeu responsable.
* **Journal** — paris ajoutés, résultats (en attente / gagné / perdu / annulé), export CSV, stockage
  local uniquement.

## 5. Couverture réelle

### football-data.co.uk — gratuit, sans clé

* un CSV par championnat et par saison — **résultats** : le classement (3 / 1 / 0) est reconstruit sur la
  saison en cours, les confrontations directes sur les **8 dernières saisons** (`--seasons`, 8 par défaut).
  Les archives sont les mêmes URLs (`mmz4281/<saison>/<division>.csv`) : aucune source supplémentaire. Les lignes sans score de ces CSV
  servent aussi d'affiches de secours. Les fichiers pays qui mélangent deux divisions (Mexique, Russie…)
  sont ramenés à leur division principale : sans cela, le classement croiserait deux échelons.

### open-matchday — divisions anglaises basses (D6/D7), gratuit

Six divisions anglaises absentes de football-data.co.uk sont couvertes **entièrement** par
open-matchday (résultats **et** calendrier) : National League North, National League South,
Isthmian Premier Division, Northern Premier League, Southern Premier Central, Southern Premier South.

* Le classement est reconstruit à partir des résultats publiés — mais open-matchday ne conserve que
  **la saison en cours** (couverture démarrée fin octobre 2026) : le `detail` de chaque ligue indique
  la date du premier résultat, et le classement porte donc sur l'échantillon réellement disponible.
* Conséquence assumée : le face-à-face de ces divisions compte souvent 0 à 2 rencontres, donc la
  condition « au moins 4 confrontations » n'est pas encore évaluable. L'application l'écrit
  (« données insuffisantes ») au lieu de valider une condition qu'elle ne peut pas juger.
* Les horaires de ces divisions sont ceux d'open-matchday, à ±1 h : ils n'entrent dans aucun critère.

### open-matchday — calendrier, gratuit (dépôt GitHub)

`https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/<LIGUE>/fixtures_2627.csv`
fournit le **calendrier complet** de 37 des 38 championnats collectés par football-data (Angleterre D1→D5, Écosse D1→D4,
Allemagne, Italie, Espagne, France D1/D2, Pays-Bas, Belgique, Portugal, Turquie, Grèce, Autriche, Danemark,
Finlande, Norvège, Pologne, Roumanie, Russie, Suède, Suisse, États-Unis, Argentine, Brésil, Mexique, Japon,
Chine — l'Irlande n'a pas de dossier dans le dépôt). C'est la source principale des affiches du jour : le `fixtures.csv` de
football-data.co.uk ne couvre qu'un horizon très court et parfois deux divisions seulement.

Les noms d'équipes diffèrent entre les deux sources : ils sont rapprochés du classement collecté
(normalisation accents/translittération, alias connus comme « Man City »/« Manchester City » ou
« FC Copenhagen »/« FC København », inclusion des jetons significatifs, puis similarité ≥ 0,88 avec un
candidat **unique**). Une affiche dont une équipe n'est pas reconnue est **ignorée** — jamais devinée.
La provenance de chaque affiche est visible (`football-data.co.uk+open-matchday`).

| Zone | Championnats |
|---|---|
| Angleterre | Premier League, **Championship, League One, League Two, National League** |
| Écosse | Premiership, **Championship, League One, League Two** |
| Allemagne | Bundesliga, **2. Bundesliga** |
| Italie | Serie A, **Serie B** |
| Espagne | LaLiga, **LaLiga 2** |
| France | Ligue 1, **Ligue 2** |
| Autres | Eredivisie, Pro League (Belgique), Primeira Liga, Süper Lig, Super League (Grèce) |
| Amérique latine | **Argentine**, **Brésil**, **Mexique** (D1) |
| Asie | **Japon (J1)**, **Chine (CSL)** (D1) |

### API-Football / API-Sports — optionnel, clé `API_FOOTBALL_KEY`

Nécessaire pour l’**Afrique** et plusieurs championnats d’**Asie** (identifiants résolus par nom puis
mis en cache dans `.cache/domination/api-leagues.json`) :

| Confédération | Championnats |
|---|---|
| CAF | Égypte, Maroc (Botola), Tunisie, Afrique du Sud (PSL), Algérie, Nigéria (NPFL), Côte d’Ivoire |
| AFC | Arabie saoudite, Corée du Sud (K League 1), Qatar, Émirats, Iran, Inde |
| CONMEBOL | Colombie, Chili, Pérou, Équateur, Uruguay, Paraguay |

Sans clé, ces championnats apparaissent avec le statut **« clé API absente »** : l’application ne
fabrique aucune affiche pour eux. Le forfait gratuit d’API-Football est limité en requêtes :
`--max-api-calls` (80 par défaut) protège le quota ; les appels de résolution de ligue sont mis en
cache entre deux exécutions.

### Démonstration

`domination/fallback.js` contient une **démonstration** (20 championnats, 3 jours, 33 affiches) dont
les classements, confrontations et affiches sont **générés**. Elle sert uniquement à montrer le
fonctionnement quand aucune donnée réelle n’est disponible ; le bandeau et les étiquettes `SIMULÉ` le
rappellent, et le collecteur refuse de publier une simulation en mode réel.

## 6. Collecte et publication

```sh
# Europe + Argentine/Brésil/Mexique/Japon/Chine (gratuit)
python3 scripts/update_domination_data.py --days 3 --out data/domination.json

# Avec l’Afrique et l’Asie (clé API-Football)
API_FOOTBALL_KEY=… python3 scripts/update_domination_data.py --days 3

# Contrôle avant publication
python3 scripts/update_domination_data.py --require-data --dry-run

# Régénérer la démonstration embarquée (hors-ligne)
python3 scripts/build_domination_fallback.py --days 3
```

Le workflow [`.github/workflows/update-domination-data.yml`](../.github/workflows/update-domination-data.yml)
collecte toutes les 6 h, valide le JSON, le commite sur `main` puis publie `/domination/` sur
`gh-pages` (application + `data/domination.json`). Le secret `API_FOOTBALL_KEY` est **optionnel** :
sans lui, la collecte gratuite continue et les ligues africaines/asiatiques restent signalées comme
non couvertes.

### Validation

`validate_snapshot()` refuse de publier :

* une affiche sans coup d’envoi, sans équipe ou avec plus de 12 confrontations ;
* une simulation (`simulated: true`) en mode `live` ;
* une démonstration non marquée comme simulée ;
* toute chaîne ressemblant à une clé API dans les données (`x-apisports-key`, `apiKey`, …).

## 7. Schéma de `data/domination.json`

```jsonc
{
  "schemaVersion": 1,
  "mode": "live",                     // ou "demo"
  "status": "ok",
  "updatedAt": "2026-12-28T06:00:00Z",
  "window": { "days": 3, "from": "2026-12-28", "to": "2026-12-30" },
  "criteriaDefaults": { "h2hGapMin": 4, "recentWindow": 5, "recentWinsMin": 2,
                        "minMeetings": 4, "pointsGapMin": 10, "minPlayed": 5 },
  "providers": [{ "id": "football-data.co.uk", "status": "ok" }],
  "leagues": [{ "id": "eng.2", "name": "Championship", "country": "Angleterre",
                "confederation": "UEFA", "tier": "D2", "status": "ok",
                "statusLabel": "collecté", "matches": 12, "detail": "520 résultats · 12 affiches" }],
  "matches": [{
    "id": "eng.2:leicestercity-plymouthargyle:2026-12-28",
    "kickoff": "2026-12-28T15:00:00Z",
    "timeKnown": true,
    "league": { "id": "eng.2", "name": "Championship", "country": "Angleterre",
                "confederation": "UEFA", "tier": "D2" },
    "home": { "id": "leicestercity", "name": "Leicester City" },
    "away": { "id": "plymouthargyle", "name": "Plymouth Argyle" },
    "standings": {
      "home": { "rank": 1, "points": 48, "played": 24, "won": 14, "drawn": 6, "lost": 4, "gf": 44, "ga": 22 },
      "away": { "rank": 22, "points": 17, "played": 24, "won": 4, "drawn": 5, "lost": 15, "gf": 21, "ga": 45 }
    },
    "h2h": { "meetings": [{ "date": "2026-04-12", "homeId": "leicestercity",
                            "awayId": "plymouthargyle", "homeGoals": 2, "awayGoals": 0 }] },
    "provider": "football-data.co.uk",
    "simulated": false
  }],
  "warnings": []
}
```

Notes de lecture :

* les rencontres sont **brutes** (`homeId`, `awayId`, buts) : l’orientation domicile/extérieur de
  l’affiche est recalculée par le moteur, y compris quand le match s’est joué chez l’adversaire ;
* `timeKnown: false` signale un horaire de repli (15:00 heure locale de la source) quand la source ne
  publie pas l’heure — affiché avec un astérisque ;
* les points de classement sont reconstruits (3 / 1 / 0) : forfaits et pénalités ne sont pas connus de
  ces sources.

## 8. Limites et transparence

* **Aucune garantie de gain.** Un écart de 10 points et un H2H favorable ne garantissent ni la
  victoire ni le nul ; le pari « double chance » réduit le risque, il ne l’annule pas.
* Effectifs, entraîneurs et enjeux changent : un H2H de plusieurs saisons reste indicatif.
* Les classements reconstruits peuvent différer des classements officiels (pénalités, play-offs,
  matchs annulés).
* Les divisions inférieures ont des calendriers irréguliers ; le seuil « matchs joués ≥ 5 » limite le
  biais des premières journées, sans le supprimer.
* L’application ne diffuse aucune cote de bookmaker : la « cote juste » est un calcul interne, à
  comparer vous-même.
* 18+. Le jeu peut créer une dépendance : fixez une limite avant de parier.

## 9. Tests

| Fichier | Contenu |
|---|---|
| [`tests/domination-engine.test.mjs`](../tests/domination-engine.test.mjs) | 33 tests : seuils, H2H inversé, fenêtre récente, conflits, matchs éligibles (sans quota), étude manuelle d’une paire, tri, Poisson, CSV, calculateur manuel |
| [`tests/domination-capture.test.mjs`](../tests/domination-capture.test.mjs) | 17 tests : similarité des noms, dates françaises/numériques/ISO, scores (tiret, demi-cadratin, deux-points), mise en page verticale, en-têtes de compétition écartés, comptage dans les deux sens, capture FotMob 9-2-0 → `1X`, classement repris de l’instantané, moteur OCR réellement branché (export par défaut + binaire présent), nettoyage des noms et artefacts de logo, en-têtes écartés, dates et bilans non pris pour des scores, texte OCR réel d’une capture FotMob sombre → 4 lignes propres et `1X`, déduction des équipes par fréquence |
| [`tests/browser/domination.cjs`](../tests/browser/domination.cjs) | Navigateur réel (Chromium portable) : filtre par championnat dans « Ma confrontation », OCR sur une capture sombre fabriquée pour le test, correction, saisie manuelle, verdict — sans erreur JS |
| [`tests/test_domination_collector.py`](../tests/test_domination_collector.py) | 41 tests : parsing CSV (formats « main » et « new »), fuseau Europe/London, classement, H2H, classes publiées (`squad`), collecte simulée football-data + API-Football, validation, démonstration |

```sh
node --test tests/domination-engine.test.mjs tests/domination-capture.test.mjs
python3 -m unittest tests.test_domination_collector
DOMINATION_PORTABLE_CHROMIUM=1 npm test --prefix tests/browser   # navigateur réel
```
