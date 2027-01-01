# Bilama54
Parieur sportif

## Cages Over 1.5 — « Over 1.5 but » selon 3 conditions (open-matchday auto)

**https://bilama54-a11y.github.io/Bilama54/cages-over15/** — application PWA dans **[`cages-over15/`](cages-over15/)**.
Mêmes 22 championnats, mêmes fonctions que Vainqueur Net (affiches à venir, « Mon duel », capture FotMob,
journal 7 jours, mise à jour automatique), avec la règle suivante : pour une affiche A – B, si
**BM/m(A) > 1,4**, **BM/m(B) > 1,4** et **X + Y < Z** (X, Y = cages inviolées par match de A et B ;
Z = cages inviolées par match du championnat), verdict **vert** « Over 1.5 but » ; sinon **rouge** « Pas de pari ».
Les cages inviolées viennent des scores match par match d'open-matchday (ESPN ne les publie pas).

```sh
python3 scripts/update_cages_over15_data.py       # collecte open-matchday (réseau requis)
python3 scripts/build_cages_over15_fallback.py    # instantané hors-ligne
node --test tests/cages-over15-engine.test.mjs tests/cages-over15-capture.test.mjs
python3 tests/test_cages_over15_collector.py
```

Méthode, exemple chiffré, interprétation de X/Y/Z et limites : **[`docs/cages-over15.md`](docs/cages-over15.md)**.
Aucune garantie de gain, 18+.

## Vainqueur Net — verdict 1X / X2 selon 6 conditions (ESPN auto)

**https://bilama54-a11y.github.io/Bilama54/vainqueur-net/** — application PWA dans **[`vainqueur-net/`](vainqueur-net/)**.
Pour une affiche A – B, avec BM/m = marqués, BE/m = encaissés, T = BM/m + BE/m et
moyenne du championnat = **2μ** (μ = ΣBM ÷ Σ matchs joués des équipes), elle cherche une équipe **W**
telle que : **T(W) < T(adversaire)**, **T(W) < 2μ**, **BE(W) < BE(adversaire)**,
**BE(W) ≤ 1,2**, **T(adversaire) > 2μ** et **BE(adversaire) ≥ 1,7**. Si les six conditions
sont réunies, verdict **vert** « Vainqueur Net : <équipe> » et l'on joue sa **victoire ou le match nul**
(**1X** si elle reçoit, **X2** si elle se déplace) ; sinon verdict **rouge** « Pas de vainqueur Net ».
Comparaisons exactes sur les compteurs entiers, jamais sur des moyennes arrondies.

**Couverture** : les 20 meilleurs championnats d'Europe **+ Championship, League One et League Two**
anglaises (22 ligues : Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Eredivisie, Primeira Liga,
Pro League, Süper Lig, Chance Liga, Super League GR/SUI, Bundesliga AUT, Ekstraklasa, Premier Liga RUS,
Championship, League One, League Two, 2. Bundesliga, Liga 2, Ligue 2, Serie B), alimentée **automatiquement
toutes les 6 h depuis l'API publique ESPN** (gratuite, sans clé — repli sur l'instantané précédent si ESPN
est injoignable), plus un bouton « ESPN direct » qui recharge une ligue dans le navigateur.

**Capture FotMob** : tu déposes une capture ; l'OCR **100 % local** (Tesseract embarqué, aucune image
envoyée) retrouve ligue et équipes dans les données ESPN, montre le texte réellement lu, laisse toujours
corriger, puis rend le verdict vert/rouge. **Mon duel** permet aussi de choisir deux équipes à la main
et d'appliquer les mêmes six conditions.

**Journal** : les rencontres évaluées (affiches, duel, capture) sont archivées avec leur verdict pendant
**7 jours** ; au-delà, elles sont **supprimées automatiquement** (purge à chaque ouverture). Saisie du
score final d'un verdict vert (bilan gagné/perdu, le nul du vainqueur net comptant comme gagné),
export JSON/CSV avant la purge.

```sh
python3 scripts/update_vainqueurnet_data.py     # collecte ESPN réelle (réseau requis)
python3 scripts/build_vainqueurnet_fallback.py  # instantané hors-ligne
python3 -m http.server 8000                      # puis http://localhost:8000/vainqueur-net/
node --test tests/vainqueurnet-engine.test.mjs tests/vainqueurnet-capture.test.mjs
python3 -m unittest tests.test_vainqueurnet_collector
```

**APK Android** : [`android-vainqueurnet/`](android-vainqueurnet/) (coquille WebView, même modèle que GoalRadar) —
chaque build sur `main` publie l'APK (debug signé) sur la release **apk-vainqueurnet-v1.0.0** et sur la branche
`apk-dist-vainqueurnet` (téléchargement direct du fichier `VainqueurNet-22championnats-2026-27.apk`),
avec repli hors-ligne embarqué (22 ligues + OCR de capture).

Méthode, exemple chiffré, couverture ESPN, schéma JSON et limites : **[`docs/vainqueur-net.md`](docs/vainqueur-net.md)**.
Aucune garantie de gain, 18+.

## DominaRadar — domination H2H + écart au classement

**https://bilama54-a11y.github.io/Bilama54/domination/** — application PWA dans **[`domination/`](domination/)**.
Elle repère les affiches où une équipe domine son adversaire **d'un écart d'au moins 4 victoires en
face-à-face, dont 2 sur les dernières confrontations**, **et** le devance d'**au moins 10 points au
classement**. Si les deux conditions désignent la **même équipe**, le signal est **victoire ou match nul**
(**1X** si elle reçoit, **X2** si elle se déplace) ; si elles désignent deux équipes différentes, c'est
un **conflit** et aucun pari n'est proposé. Tous les seuils sont visibles et modifiables.

**Ma confrontation** : tu choisis d'abord le **championnat**, puis deux équipes de cette division (38 championnats), l'app applique les mêmes
deux conditions sur les données réelles — classement actuel et confrontations déjà jouées — et rend un
verdict (éligible / conflit / non éligible). La confrontation n'a pas besoin d'être au calendrier.

**Capture** : tu déposes une capture d'écran (FotMob, FlashScore…) ; l'OCR embarqué la lit **sur ton
appareil** (aucune image envoyée, aucune clé), après préparation de l'image et deux lectures
complémentaires. L'app affiche un tableau **toujours corrigeable** (et « Saisir à la main » si la
lecture échoue), montre le texte réellement lu, préremplit le classement depuis l'instantané publié,
puis applique les mêmes deux conditions.

Aucun quota : l'app affiche **tous les matchs éligibles** du jour (ceux qui valident les deux conditions) et
rien d'autre ; s'il n'y en a aucun, elle l'écrit. Les autres matchs n'apparaissent que dans le bloc
« Écarts du jour », marqués non éligibles — jamais de match ajouté pour faire un compte. Une section
« Matchs éligibles sur la fenêtre » liste aussi tout ce qui est éligible sur les 7 jours collectés.

Couverture : divisions inférieures d'Europe (Angleterre D1→D5, Écosse D1→D4, 2. Bundesliga, Serie B,
LaLiga 2, Ligue 2…), D1 d'Autriche, Danemark, Finlande, Irlande, Norvège, Pologne, Roumanie, Russie, Suède,
Suisse, États-Unis, Argentine, Brésil, Mexique, Japon, Chine via **football-data.co.uk** (résultats, gratuit,
sans clé — **38 championnats**, face-à-face sur 8 saisons), calendrier de 37 d'entre eux via **open-matchday** (GitHub, gratuit) ;
divisions anglaises basses D6/D7 (National League North/South, Isthmian, Northern Premier, Southern
Premier Central/South) servies entièrement par **open-matchday** (résultats + calendrier, saison en cours) ; Afrique (Égypte, Maroc, Tunisie, Afrique du Sud, Algérie, Nigéria, Côte d'Ivoire) et Asie
(Arabie saoudite, Corée, Qatar, Émirats, Iran, Inde) via **API-Football** (secret optionnel
`API_FOOTBALL_KEY`). Les ligues non couvertes sont listées avec leur statut, aucun match n'est inventé.

```sh
python3 scripts/build_domination_fallback.py     # démonstration embarquée (fictive, étiquetée)
python3 scripts/update_domination_data.py        # collecte réelle (réseau requis)
python3 scripts/serve_domination.py --port 8000  # puis http://localhost:8000/domination/
node --test tests/domination-engine.test.mjs
python3 -m unittest tests.test_domination_collector
```

Méthode, éligibilité, couverture, schéma JSON et limites : **[`docs/domination.md`](docs/domination.md)**.
Aucune garantie de gain, 18+.

## MatchLab — nouvelle application d’analyse football

**Adresse permanente (après déploiement) : https://bilama54-a11y.github.io/Bilama54/matchlab/**

Application indépendante dans **[`matchlab/`](matchlab/)**, avec interface française mobile/ordinateur,
statistiques des captures Toulouse–Rennes, comparaison de **12 marchés** (Over/Under, X1/X2,
V1/V2, handicaps 0 et −1,5 pour chaque équipe), comparaison à une cote et journal local exportable.

```sh
python3 scripts/serve_matchlab.py --port 8000
```

Ouvrir **http://localhost:8000**. Le nouveau mode par défaut lit des **données réelles gratuites** :
OpenLigaDB sans clé pour Bundesliga / Premier League, avec une couverture communautaire à vérifier.
La publication GitHub Actions collecte un instantané toutes les 6 heures ; GitHub Pages le sert sans
serveur payant. Football-Data.org peut élargir la couverture avec le secret optionnel
`FOOTBALL_DATA_TOKEN`. La démonstration reste distincte et explicitement fictive.
Un mode **Mes fichiers CSV · privé** permet aussi de charger localement jusqu’à sept CSV
(F1, E0, SP1, I1, D1, P1, N1 : France, Angleterre, Espagne, Italie, Allemagne, Portugal, Pays-Bas)
sans publier les fichiers : résultats, xG, tirs, corners, fautes et cartons selon les colonnes.
Pour une affiche future saisie manuellement, les moyennes sont descriptives ; les projections
restent basées sur les buts. Respecter les droits du fournisseur, sans redistribuer ses données.
Les fichiers ne persistent pas après rechargement ; seuls les exports/journaux explicitement
créés peuvent être conservés sur l’appareil.

Les statistiques avancées absentes restent N/D ; les projections sont suspendues si les données
sont périmées ou insuffisantes. Aucune garantie de gain.

Pour effectuer une collecte locale réelle (connexion au fournisseur nécessaire) :

```sh
python3 scripts/update_matchlab_free.py --require-data
python3 scripts/serve_matchlab.py --port 8000
```

**Transparence :** les historiques de démonstration sont fictifs. Le match 3–2 des captures est une
référence terminée, jamais un pronostic. Le modèle initial utilise les buts historiques ; les statistiques
avancées restent descriptives et les valeurs non couvertes sont indiquées N/D. Modèle non calibré,
aucune garantie de gain, réservé aux adultes.

Installation, couverture réelle, fonctionnement et tests : **[`docs/matchlab.md`](docs/matchlab.md)**.

### Scanner attaque–défense : trois conditions, sans score de similarité

La page **`matchlab/similarity.html`** conserve son adresse mais remplace le filtre ≥ 85 %.
Les classements de saison donnent attaque = BM/MJ, défense = BE/MJ et **μ = ΣBM/ΣMJ**.
Pour A, l’équipe qui encaisse le moins, et B, son adversaire : **défense A > μ**,
**attaque B ≥ défense A**, **μ < attaque A < attaque B**. Aucun autre critère sportif.
Verdicts Conforme / Non conforme / Données insuffisantes ; détail des calculs et filtres UTC.

Collecte automatique centralisée : OpenLigaDB sans clé pour PL/Bundesliga ; Football-Data.org
et API-Football en option selon les clés, saisons, forfaits et droits de publication. Dix
championnats configurés, mais pas de promesse de dix ligues gratuites sans clé. Classements
non disponibles ou périmés signalés ; aucune simulation publiée comme un relevé réel.

```sh
python3 scripts/update_matchlab_goals.py --require-data
```

Calculateur manuel de capture et import privé JSON v2 disponibles. Les notes FotMob, possession,
forme, confrontations, cages inviolées et ancien score de similarité sont abandonnés dans ce
scanner. La référence Toulouse–Rennes n’est complètement vérifiable que si μ < 1,5 ; le résultat
3–2 ne prouve pas une capacité prédictive. Méthode et installation :
**[`docs/matchlab-similarity.md`](docs/matchlab-similarity.md)**.

### Orientation Europe — buts vs μ & équilibre (15 D1)

**https://bilama54-a11y.github.io/Bilama54/orientation/** — application PWA dans **[`orientation/`](orientation/)**,
sur le même principe d'auto-mise à jour que `top10/`. Elle analyse les **15 meilleurs championnats D1 européens**
en comparant chaque équipe à **μ = Σ buts marqués ÷ Σ matchs joués** (buts / équipe / match) de **son**
championnat (`2μ` = moyenne de buts par match de la ligue) : majorité des 4 faces sous μ et projection
Poisson `λ < 2μ` → **Under 3,5** · au-dessus → **Over 2,5** · sinon **No Bet**. Elle désigne aussi
**l'équipe la plus équilibrée** (`min((BM/m − μ)/μ, (μ − BE/m)/μ)`) comme la mieux placée pour
**gagner ou faire match nul (1X / X2)**, avec cotes justes, edge, Kelly ¼ et `Journal_Paris`.
Le moteur est issu de l'analyse **Braga – Académico** (Primeira Liga : μ = 1,386 ; 4 faces sous μ → Under 3,5 ;
Braga le plus équilibré → 1X). Contrôles croisés split Dom/Ext et cages inviolées ; cotes saisies manuellement.
Méthode, exemple chiffré et limites : **[`docs/orientation-europe.md`](docs/orientation-europe.md)**.

```sh
python3 scripts/build_orientation_fallback.py
python3 -m http.server 8000     # puis http://localhost:8000/orientation/
node --test tests/orientation-engine.test.mjs
```

## GoalRadar — matchs prolifiques en buts (20 championnats)

**https://bilama54-a11y.github.io/Bilama54/goalradar/** — application PWA dans **[`goalradar/`](goalradar/)**,
nom retenu pour sa promesse : un **radar** qui repère les matchs **prolifiques**. Elle couvre les
**15 grands championnats D1 européens + Championship + 2. Bundesliga + Liga 2 + Ligue 2 + Serie B**
(20 championnats) et applique deux règles exactes sur les moyennes **par équipe et par match**, avec
**μ = Σ buts marqués ÷ Σ matchs joués** du championnat comme référence :

- 🔵 **OVER 1,5** : `BM/m(A) > μ` **et** `BM/m(B) > μ`, **et exactement une** équipe avec `BE/m ≥ 1,6` **tandis que l'autre a `BE/m ≤ 1,3`** ;
- 🟢 **UNDER 1,5** : `BE/m(A) < 1,3` **et** `BE/m(B) < 1,3`, **et au moins une** équipe avec `BM/m < 1` ;
- ⏸ **NO BET** sinon (règles mutuellement exclusives, comparaisons exactes sans arrondi).

Affiches sur 14 jours, contexte Poisson (λ, cotes justes, Kelly ¼) indicatif, journal local
exportable, mise à jour **automatique toutes les 6 h** + à chaque lancement de l'APK.
Méthode, seuils exacts et limites : **[`docs/goalradar.md`](docs/goalradar.md)**.

```sh
python3 scripts/update_goalradar_data.py
python3 scripts/build_goalradar_fallback.py
node --test tests/goalradar-engine.test.mjs     # 22 tests
python3 -m http.server 8000                     # puis http://localhost:8000/goalradar/
```

## GoalDuel — duel Over/Under manuel (version duo)

**https://bilama54-a11y.github.io/Bilama54/goalduel/** — application PWA dans **[`goalduel/`](goalduel/)**,
la **version analyse manuelle** de GoalRadar : tu choisis le championnat puis les **deux équipes**
(A reçoit, B visite) et tu touches **« Analyser »** → même verdict (OVER 1,5 / UNDER 1,5 / NO BET),
mêmes critères (moteur copié à l'identique, parité vérifiée par tests), mêmes 20 championnats et
**mêmes données** (`data/goalradar-europe.json`, collecte 6 h partagée). Nouveau logo **duel**
(deux arcs cyan ↔ violet), stockage local distinct (`gd_*`), onglets Signaux / Matchs / Ligues /
Journal / Install conservés. Doc : **[`docs/goalduel.md`](docs/goalduel.md)**.

```sh
python3 scripts/build_goalduel_fallback.py
node --test tests/goalduel-engine.test.mjs      # parité des verdicts + règles
python3 -m http.server 8000                     # puis http://localhost:8000/goalduel/
```

## HoopRadar — analyse NBA (P / PE / P+PE)

**https://bilama54-a11y.github.io/Bilama54/hoopradar/** — application PWA dans **[`hoopradar/`](hoopradar/)**
(+ APK Android [`android-hoopradar/`](android-hoopradar/)) qui applique la configuration des captures
**Spurs/Nets** et **Bulls/Heat** aux 30 équipes NBA : **P** = points marqués/match, **PE** = points encaissés/match,
**T = P+PE**, moyenne NBA = moyenne des T. 🟢 **OVER jouable** si les deux totaux dépassent la moyenne NBA
**et** les rangs d'attaque sont < 16 (vs ligne du bookmaker) ; 🔵 **VICTOIRE jouable** si les deux totaux sont
sous la moyenne NBA → victoire de l'équipe au plus petit total ; 🔵 cas mixte (une offensive, une défensive) → victoire du **plus grand total si son rang ≤ 12** (sinon non jouable, capture Rockets/76ers) ; sinon **NON JOUABLE**. Affiches à venir
détectées automatiquement (7/14 jours, heures UTC), classements offensif/défensif, **duel manuel**
(sélection des deux équipes), journal local exportable, mise à jour **automatique dès connexion**
(données régénérées toutes les 6 h depuis le site officiel NBA — `stats.nba.com`/CDN, replis
Basketball-Reference/ESPN). Méthode, exemples chiffrés des captures et limites : **[`docs/hoopradar.md`](docs/hoopradar.md)**.

```sh
python3 scripts/update_hoopradar_data.py
python3 scripts/build_hoopradar_fallback.py
node --test tests/hoopradar-engine.test.mjs     # 19 tests (dont les trois captures)
python3 -m http.server 8000                     # puis http://localhost:8000/hoopradar/
```

## HoopRadar 2 — même NBA, rang de l'utilisateur

**https://bilama54-a11y.github.io/Bilama54/hoopradar2/** — version comparée de HoopRadar, dans **[`hoopradar2/`](hoopradar2/)**
(+ APK [`android-hoopradar2/`](android-hoopradar2/)), qui applique votre définition du **rang** : le rang d'une équipe est son
**rang de vocation** (attaque si offensive, défense si défensive), celui annoté à côté des totaux sur vos captures.
Différence unique avec la V1 : dans le cas défensif, la victoire n'est jouable que si **plus petit total ET plus petit rang**
désignent la **même équipe** (sinon NON JOUABLE) — la V1 joue le plus petit total dans tous les cas. Over (< 16) et cas mixte
(plus grand total si rang ≤ 12) sont identiques. Mêmes données (`data/nba-hoopradar.json`, collecte 6 h partagée).
Doc : **[`docs/hoopradar2.md`](docs/hoopradar2.md)**.

```sh
python3 scripts/build_hoopradar2_fallback.py
node --test tests/hoopradar2-engine.test.mjs    # tests V2 (dont l'exemple discordant Knicks/Spurs)
python3 -m http.server 8000                     # puis http://localhost:8000/hoopradar2/
```

## HoopDom — signal « domicile » NBA

**https://bilama54-a11y.github.io/Bilama54/hoopdom/** — application PWA dans **[`hoopdom/`](hoopdom/)**
qui détecte le **signal « domicile »** issu de la vérification de l'hypothèse
([`analyses/2026-12-30_hypothese-domicile-t227-rangdef.md`](analyses/2026-12-30_hypothese-domicile-t227-rangdef.md)) :
sur 75 482 matchs (1946→2025), l'hypothèse de départ (> 75 %) n'est **pas
vérifiée** (69,3 %), et aucun des 864 variantes testées n'atteint 75 % — la plus
proche est la **variante stricte** : **T domicile < 227**, **rang défensif
domicile < 13**, **écart de rang défensif ≥ 8**, et un **visiteur à T < 220**
(ou **T ≥ 228 avec rang défensif ≥ 21**) → **73,2 %** historique (n = 10 577,
union des profils visiteur). Quand le signal est vrai, le **domicile** est l'équipe la
mieux placée pour gagner ; sinon, aucun signal. Affiches à venir détectées
automatiquement (7/14 jours, heures UTC), classements défensif/offensif, **duel
manuel** (sélection des deux équipes), **mode proximité** (matchs à 3/4
conditions, filtrables et notables au journal pour le bilan), journal local
exportable, mise à jour **automatique dès connexion** (données régénérées toutes
les 6 h, mêmes sources que HoopRadar). Méthode et limites :
**[`docs/hoopdom.md`](docs/hoopdom.md)**.

```sh
python3 scripts/update_hoopdom_data.py
python3 scripts/build_hoopdom_fallback.py
node --test tests/hoopdom-engine.test.mjs     # 16 tests (seuils et bornes du signal)
python3 -m http.server 8000                   # puis http://localhost:8000/hoopdom/
```

## Apps en ligne (Android / PWA)

**https://bilama54-a11y.github.io/Bilama54/ucl/** — **UCL Over/Under & Cages 2026-27** 🏆🥅
League Phase (36 clubs, 8 journées) : tiers 50/30/20 = 18/11/7, zones de qualification C1,
score global −4 à +4, projection de buts (ligne adaptative 2,5 / 3,5 / 4,5 / auto) **+ module 🥅 Cages
inviolées avec filtre ⭐ Top 10 UEFA (coefficients)** : moyenne League Phase (37 ÷ 90 = **0,411** CS/match
à J5) vs somme des CS/m des deux équipes → somme > moyenne : Under 3.5 · somme < : Over 1.5 (sens corrigé le 04/12), contrôle croisé avec les tiers,
`Journal_Paris` (badge 📊/🥅).
Installable sur Android, fonctionne hors-ligne. Doc : [`docs/ucl-over-under.md`](docs/ucl-over-under.md)

**https://bilama54-a11y.github.io/Bilama54/paliers/** — **Paliers & Cages Europe 15 D1 2026-27** 📐🥅 *(15 championnats, 1X2)*
Deux stratégies dans une seule app, avec **contrôle croisé** dans l'analyseur :
- 📐 **Paliers** (Over/Under **à seuils absolus**) : attaque `≥ 1,40` but/match → `+1` OVER · `1,00–1,39` → `0` ·
`< 1,00` → `−1` ; défense en miroir (`≤ 1,00` → `−1`, `≥ 1,40` → `+1`). Score global −4 à +4 → Over/Under 2.5.
- 🥅 **Cages** (stratégie **cages inviolées**) : moyenne du championnat (CS/match = 72 ÷ 130 = **0,554** au 04/12) vs
somme des CS/m des deux équipes d'une confrontation → somme **>** moyenne → **Under 3.5** ·
somme **<** moyenne → **Over 1.5** (sens corrigé le 04/12, audit empirique).
Projection Poisson vs ligne/cote, EV, Kelly ¼ et `Journal_Paris` (badge 📐/🥅 par pari).
Doc : [`docs/pl-paliers.md`](docs/pl-paliers.md)

**https://bilama54-a11y.github.io/Bilama54/top10/** — **Top 10 Europe — Cages + Équilibre 2026-27** 🌍🥅⚖️
La stratégie cages appliquée aux **10 meilleurs clubs européens (coefficients UEFA)** sur leurs matchs de
**championnat** (PL, LaLiga, Serie A, Bundesliga, L1) : somme CS/m vs **moyenne de leur championnat** →
somme > moyenne : Under 3.5 · somme < : Over 1.5 (sens corrigé le 04/12, audit empirique), **fusionnée avec le module ⚖️ Équilibre d'Orientation** (faces BM/BE vs μ → équipe la plus équilibrée → 1X / X2),
verdicts automatiques des affiches à venir (adversaires inclus), analyseur Poisson/EV/Kelly
et `Journal_Paris` unifié (badges 🥅 / ⚖️). Doc : [`docs/top10-europe.md`](docs/top10-europe.md)

**https://bilama54-a11y.github.io/Bilama54/domination/** — **DominaRadar** ⚔️
Domination H2H (≥ 4 victoires d'écart, dont 2 récentes) **+** écart de classement (≥ 10 points) →
**victoire ou match nul** de l'équipe dominante, sinon conflit = no bet. Europe (divisions inférieures
incluses), Asie, Afrique, Amérique latine. Doc : [`docs/domination.md`](docs/domination.md)

**https://bilama54-a11y.github.io/Bilama54/h2h/** — **H2H Scanner 2026-27** 🎯
Registre face-à-face : taux H2H ≥ 50 % + cotes 1X2 FootyStats → **victoire sèche** si la value dépasse
10 points ; **favori à l'extérieur entre 50 % et 60 %** → **Over 1.5**. Signaux automatiques, calculateur
manuel, journal (winrate/ROI). Doc : [`docs/h2h-scanner.md`](docs/h2h-scanner.md)

**https://bilama54-a11y.github.io/Bilama54/** — **PL Over/Under 2026-27**
20 clubs de Premier League : tiers 10/6/4, analyseur Dom vs Ext, verdict couleur + projection vs
ligne/cote, `Journal_Paris`. Doc : [`docs/pl-over-under.md`](docs/pl-over-under.md)

Les apps sont indépendantes (icônes, journaux et caches séparés) et **mettent à jour leurs
statistiques automatiquement** dès que le téléphone retrouve Internet.

## Outils

- **[`domination/index.html`](domination/index.html)** — **DominaRadar** (déployé sur `/domination/`) :
  écart H2H ≥ 4 victoires dont 2 récentes + écart de classement ≥ 10 points → 1X / X2, liste des
  matchs éligibles par jour et sur la fenêtre, étude d'une confrontation saisie à la main, lecture d'une
  capture d'écran avec OCR local, calculateur manuel, journal local, couverture par ligue et statut de collecte.
  Doc : [`docs/domination.md`](docs/domination.md).
- **[`h2h/index.html`](h2h/index.html)** — **H2H Scanner** : règles R1 (victoire sèche +10 pts de value
  sur un H2H ≥ 50 %) et R2 (Over 1.5 si le favori extérieur est coté 50-60 %), collecteur FootyStats.
- **[`orientation/index.html`](orientation/index.html)** — **Orientation Europe — buts vs μ & équilibre**
  (déployé sur `/orientation/`) : 15 championnats D1, comparaison des 4 faces BM/BE à μ par ligue →
  Over 2,5 / Under 3,5 / No Bet, équipe la plus équilibrée → 1X / X2, analyseur Poisson/EV/Kelly et
  `Journal_Paris`. Doc : [`docs/orientation-europe.md`](docs/orientation-europe.md).
- **[`top10/index.html`](top10/index.html)** — **Top 10 Europe — Cages + Équilibre 2026-27** (déployé sur `/top10/`) :
  les 10 meilleurs clubs européens (coefficients UEFA) en championnat, CS/m vs **moyenne de leur
  championnat** (16 championnats via open-matchday) → somme > moyenne : Under 3.5 · somme < : Over 1.5,
  + module **⚖️ Équilibre** (BM/BE vs μ → 1X / X2), verdicts automatiques des affiches à venir,
  analyseur Poisson/EV/Kelly, `Journal_Paris` unifié. Doc : [`docs/top10-europe.md`](docs/top10-europe.md).
- **[`top10-classic/index.html`](top10-classic/index.html)** — **Top 10 Cages — MODÈLE ANCIEN** (déployé sur `/top10-classic/`) :
  version comparative **cages seules** conservant la règle d'avant audit (somme < moyenne → Under 3.5 · somme > → Over 1.5) :
  mêmes données que `/top10/`, verdicts opposés, design bordeaux/or + bandeau « MODÈLE ANCIEN », stockage `t10c_*` isolé,
  APK séparé `com.bilama54.top10classic` installable à côté de l'app corrigée.
- **[`top10-classic-equilibre/index.html`](top10-classic-equilibre/index.html)** — **Top 10 Europe — Règles CS & Forme (R1–R4)** (déployé sur `/top10-classic-equilibre/`) :
  affichage épuré ne conservant que les **4 règles R1–R4** (CS bruts + projection → U3.5 / O1.5,
  forme `LL`/`WW` & écart CS `≥ 5` + rapport `BM/m ÷ BE/m > 0,6` → 1X / X2, signal `✦`, sinon `NO BET`) ; ancien modèle cages et module
  ⚖️ Équilibre (μ) biffés, l'ancienne version cages seules restant disponible dans `/top10-classic/` :
  design bordeaux/or, stockage `t10ce_*` isolé, journal unifié avec colonne `Strategie`,
  APK séparé `com.bilama54.top10classicequilibre` (v1.3.0), sélecteur de championnat en 1er dans l'analyseur.
- **[`paliers/index.html`](paliers/index.html)** — **Paliers & Cages Europe 15 D1** (sélecteur de championnat, analyse 1X2 équilibre + Poisson) : modèle à seuils absolus
  (1,40 / 1,00) + module cages inviolées (somme CS/m vs 0,554 CS/match → somme > moyenne : U3.5 · somme < : O1.5),
  verdicts automatiques par journée, projection Poisson, EV/Kelly, `Journal_Paris`.
- **[`ucl/index.html`](ucl/index.html)** — **UCL Over/Under & Cages 2026-27** (déployé sur `/ucl/`) :
  36 clubs de la League Phase, tiers 18/11/7, analyseur Dom vs Ext, verdict couleur + projection
  vs ligne/cote, module 🥅 cages inviolées (somme CS/m vs 0,411 CS/match League Phase → somme > moyenne :
  U3.5 · somme < : O1.5) avec filtre ⭐ Top 10 UEFA, `Journal_Paris` (ROI, winrate, export CSV/JSON),
  matchs à venir par journée (J6→J8).
- **[`pl/index.html`](pl/index.html)** — **Over/Under Europe 15 D1 2026-27** (déployé à la racine du site ; ex-« PL Over/Under », sélecteur de 15 championnats + analyse 1X2 équilibre + Poisson) :
  15 D1 (sélecteur de championnat), tiers 50/30/20 par ligue, analyseur Dom vs Ext, analyse 1X2 (équilibre + Poisson), `Journal_Paris`.
- **[`index.html`](index.html)** — PPG Lab (NBA) : calculateur de PPG (global / domicile / extérieur / last 5-6-10), heatmap 5 couleurs et filtre « PPG + cote ». Doc : [`docs/ppg-lab.md`](docs/ppg-lab.md)
- [`analyses/`](analyses) — analyses ponctuelles produites depuis FootyStats.

## Automatisation des données

| Compétition | Collecteur | Workflow | Fréquence | Source |
|---|---|---|---|---|
| Premier League (20 clubs) | [`scripts/update_pl_data.py`](scripts/update_pl_data.py) | [`update-pl-data.yml`](.github/workflows/update-pl-data.yml) | toutes les 6 h | Fantasy Premier League (splits exacts), secours ESPN |
| Top 10 Europe (16 championnats) + Orientation (15 D1) | [`scripts/update_top10_data.py`](scripts/update_top10_data.py) + [`scripts/build_orientation_fallback.py`](scripts/build_orientation_fallback.py) | [`update-top10-data.yml`](.github/workflows/update-top10-data.yml) | toutes les 6 h | open-matchday (GitHub, quotidien), secours football-data.co.uk + miroir CSV |
| Champions League (36 clubs) | [`scripts/update_ucl_data.py`](scripts/update_ucl_data.py) | [`update-ucl-data.yml`](.github/workflows/update-ucl-data.yml) | toutes les 6 h | ESPN (résultats agrégés match par match) |
| DominaRadar (Europe D1→D5, Amérique latine, Asie, Afrique) | [`scripts/update_domination_data.py`](scripts/update_domination_data.py) + [`scripts/build_domination_fallback.py`](scripts/build_domination_fallback.py) | [`update-domination-data.yml`](.github/workflows/update-domination-data.yml) | toutes les 6 h | football-data.co.uk (gratuit) + API-Football (clé optionnelle) |
| GoalRadar + GoalDuel (20 championnats D1 + D2, données partagées) | [`scripts/update_goalradar_data.py`](scripts/update_goalradar_data.py) + [`scripts/build_goalradar_fallback.py`](scripts/build_goalradar_fallback.py) + [`scripts/build_goalduel_fallback.py`](scripts/build_goalduel_fallback.py) | [`update-goalradar-data.yml`](.github/workflows/update-goalradar-data.yml) | toutes les 6 h | open-matchday (GitHub, quotidien), secours football-data.co.uk + miroir CSV |

Chaque exécution valide le JSON (nombre de clubs, `mp = dom + ext`, `ΣGF = ΣGA`, `cs = cs_dom + cs_ext`),
commite sur `main`
puis publie la PWA et les données sur `gh-pages` (racine pour la PL, `/paliers/` et `/ucl/` pour
les autres apps). Les workflows partagent des groupes de concurrence dédiés : ils ne publient jamais en
même temps.

## APK Android

**[`android-orientation/`](android-orientation)** — coquille WebView qui empaquette **Orientation Europe 15 D1** (`com.bilama54.orientation`) :

- charge `https://bilama54-a11y.github.io/Bilama54/orientation/` (plein écran, sans barre d'URL),
  service worker + stockage DOM activés → `Journal_Paris` persistant, MAJ auto toutes les 6 h ;
- **repli hors-ligne embarqué** : `assets/www/` (copié depuis `orientation/` au build) avec
  `engine.mjs`, `fallback.js` (15 ligues) et `data/top10-europe.json` ;
- construit par [`build-apk-orientation.yml`](.github/workflows/build-apk-orientation.yml)
  (`workflow_dispatch` ou push sur `main`) : APK debug signé `Orientation-Europe-15D1-2026-27.apk`,
  publié comme **artifact** (`apk-orientation-15d1`), en **Release** (`apk-orientation-v1.0.0`)
  et sur la branche `apk-dist-orientation` (`git show apk-dist-orientation:Orientation-Europe-15D1-2026-27.apk`).

**[`android-goalradar/`](android-goalradar)** — coquille WebView qui empaquette **GoalRadar 20 championnats** (`com.bilama54.goalradar`) :

- charge `https://bilama54-a11y.github.io/Bilama54/goalradar/` à chaque lancement →
  **mise à jour automatique dès connexion** (PWA + données toujours fraîches), service worker +
  stockage DOM activés → journal persistant ;
- **repli hors-ligne embarqué** : `assets/www/` (copié depuis `goalradar/` au build) avec
  `engine.mjs`, `fallback.js` (20 ligues) et `data/goalradar-europe.json` ;
- construit par [`build-apk-goalradar.yml`](.github/workflows/build-apk-goalradar.yml)
  (`workflow_dispatch` ou push sur `main`) : APK debug signé `GoalRadar-20championnats-2026-27.apk`,
  publié comme **artifact** (`apk-goalradar`), en **Release** (`apk-goalradar-v1.0.0`)
  et sur la branche `apk-dist-goalradar` (`git show apk-dist-goalradar:GoalRadar-20championnats-2026-27.apk`).

**[`android-goalduel/`](android-goalduel)** — coquille WebView qui empaquette **GoalDuel** (`com.bilama54.goalduel`) :

- charge `https://bilama54-a11y.github.io/Bilama54/goalduel/` à chaque lancement →
  **mise à jour automatique dès connexion**, repli hors-ligne embarqué (20 ligues) ;
- construit par [`build-apk-goalduel.yml`](.github/workflows/build-apk-goalduel.yml) :
  APK debug signé `GoalDuel-duel-manuel-2026-27.apk`, artifact `apk-goalduel`,
  Release `apk-goalduel-v1.0.0`, branche `apk-dist-goalduel`.

**[`android/`](android)** — coquille WebView qui empaquette la PWA **Paliers & Cages Europe 15 D1** :

- charge `https://bilama54-a11y.github.io/Bilama54/paliers/` (plein écran, sans barre d'URL),
  avec service worker activé → fonctionne hors-ligne après le premier lancement ;
- **repli hors-ligne embarqué** : si le réseau est indisponible au démarrage, l'app embarquée
  (`assets/www/`, copiée depuis `paliers/` au build) s'affiche avec le dernier instantané ;
- stockage DOM activé → `Journal_Paris` persistant sur l'appareil ;
- construit par [`build-apk.yml`](.github/workflows/build-apk.yml) (`workflow_dispatch` ou push sur
  `main`) : APK debug signé, publié comme **artifact** (`apk-paliers-cages`), en **Release**
  (`apk-v1.0.0`) et sur la branche `apk-dist` (fichier unique, `git show apk-dist:PL-Paliers-Cages-2026-27.apk`).

> Installation : télécharger l'APK (Release GitHub ou artifact) → autoriser « Installer des applis
> inconnues » pour le navigateur/fichier → installer. Signé en clé debug : une mise à jour avec une
> signature différente peut demander une désinstallation/réinstallation.

> Le site publié conserve l'ancien dashboard NBA sous `/dashboard-nba.html` et l'app foot 20 ligues sous `/foot.html`.

## XGMatch — conditions « buts attendus » (21 championnats, 2026-27)

**https://bilama54-a11y.github.io/Bilama54/xgmatch/** — PWA dans **[`xgmatch/`](xgmatch/)** et coquille
Android dans **[`android-xgmatch/`](android-xgmatch/)**. Détection automatique des affiches à venir
(OVER 1,5 / UNDER 3,5) et sélection manuelle championnat → équipe A → équipe B.

- Collecteur : `python3 scripts/update_xgmatch_data.py` puis `python3 scripts/build_xgmatch_fallback.py`
- Tests : `node --test tests/xgmatch-engine.test.mjs`
- Règles, couverture et limites : **[`docs/xgmatch.md`](docs/xgmatch.md)**

## HoopNet — Vainqueur Net NBA

**PWA française dans [`hoopnet/`](hoopnet/)** : pour chaque équipe, `P = PF/GP`, `PE = PA/GP` et `T = P+PE`.
Elle teste les six conditions de la règle dans les deux sens sur les affiches ESPN, le duel manuel et une capture Sofascore lue localement par OCR. Le tableau des équipes et des moyennes reste corrigeable avant le verdict. Le journal local conserve les rencontres et résultats **7 jours**, avec purge automatique et exports JSON/CSV.

- Collecte gratuite ESPN et publication automatique toutes les 6 h : [`.github/workflows/update-hoopnet-data.yml`](.github/workflows/update-hoopnet-data.yml)
- Tests : `node tests/hoopnet/test.mjs` et `python3 -m unittest tests.test_hoopnet_collector`
- Méthode, installation et limites : **[`docs/hoopnet.md`](docs/hoopnet.md)**

Adresse après publication : **https://bilama54-a11y.github.io/Bilama54/hoopnet/**. Modèle descriptif, non calibré, aucune garantie de gain — 18+.
