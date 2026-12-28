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

## 2. Le quota : au moins 5 matchs par jour, sans tricher

La demande est de **5 matchs minimum par jour**, en fonction du nombre d’affiches disponibles.
L’application affiche un objectif calculé ainsi :

```
objectif du jour = min(5 ; nombre de matchs analysés)
```

Dès qu’une journée compte 5 affiches, l’objectif est donc bien de **5 signaux conformes** ; en dessous,
elle ne peut pas proposer plus de matchs qu’il n’en existe.

* Tous les signaux **conformes** sont toujours affichés, même au-delà de l’objectif.
* Si l’objectif n’est **pas** atteint, l’application l’écrit, indique le déficit, propose d’ouvrir les
  jours suivants et affiche les matchs les plus proches dans un bloc **« Écarts du jour — non
  conformes »** : ils ne sont jamais comptés comme signaux.
* Aucun match n’est ajouté artificiellement pour faire le compte : le quota est un **objectif de
  lecture**, pas une obligation de résultat.

## 3. Écrans

* **Signaux** — navigation par journée (fuseau local), objectif du jour, cartes de signal :
  classement des deux équipes, bilan H2H avec l’écart et les victoires récentes, pari 1X/X2, indice,
  cote juste, détail des confrontations, ajout au journal.
* **Scanner** — toutes les affiches de la journée avec leur verdict (conforme / conflit / partiel /
  données insuffisantes), recherche, filtres par championnat et par verdict, et **calculateur manuel**
  (saisie libre des victoires H2H, des victoires récentes, des points et des matchs joués).
* **Couverture** — chaque championnat configuré avec son statut : `collecté`, `aucune affiche dans la
  fenêtre`, `clé API absente`, `source indisponible`. Import possible d’un instantané JSON local
  (jamais envoyé).
* **Méthode** — seuils exacts, formules, limites, réglage des seuils, jeu responsable.
* **Journal** — paris ajoutés, résultats (en attente / gagné / perdu / annulé), export CSV, stockage
  local uniquement.

## 4. Couverture réelle

### football-data.co.uk — gratuit, sans clé

* un CSV par championnat et par saison — **résultats** : le classement (3 / 1 / 0) et les confrontations
  directes (3 saisons) sont reconstruits à partir de ces résultats. Les lignes sans score de ces CSV
  servent aussi d'affiches de secours. Les fichiers pays qui mélangent deux divisions (Mexique, Russie…)
  sont ramenés à leur division principale : sans cela, le classement croiserait deux échelons.

### open-matchday — calendrier, gratuit (dépôt GitHub)

`https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/<LIGUE>/fixtures_2627.csv`
fournit le **calendrier complet** de 37 des 38 championnats collectés (Angleterre D1→D5, Écosse D1→D4,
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

## 5. Collecte et publication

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

## 6. Schéma de `data/domination.json`

```jsonc
{
  "schemaVersion": 1,
  "mode": "live",                     // ou "demo"
  "status": "ok",
  "updatedAt": "2026-12-28T06:00:00Z",
  "window": { "days": 3, "from": "2026-12-28", "to": "2026-12-30" },
  "criteriaDefaults": { "h2hGapMin": 4, "recentWindow": 5, "recentWinsMin": 2,
                        "minMeetings": 4, "pointsGapMin": 10, "minPlayed": 5, "dailyQuota": 5 },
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

## 7. Limites et transparence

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

## 8. Tests

| Fichier | Contenu |
|---|---|
| [`tests/domination-engine.test.mjs`](../tests/domination-engine.test.mjs) | 28 tests : seuils, H2H inversé, fenêtre récente, conflits, quota adaptatif, tri, Poisson, CSV, calculateur manuel |
| [`tests/test_domination_collector.py`](../tests/test_domination_collector.py) | 19 tests : parsing CSV (formats « main » et « new »), fuseau Europe/London, classement, H2H, collecte simulée football-data + API-Football, validation, démonstration (≥ 5 signaux par jour) |

```sh
node --test tests/domination-engine.test.mjs
python3 -m unittest tests.test_domination_collector
```
