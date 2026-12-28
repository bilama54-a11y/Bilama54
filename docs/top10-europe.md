# Top 10 Europe — Cages inviolées + Équilibre en championnat 2026-27

La stratégie **cages inviolées** (née avec la PL Paliers & Cages), fusionnée avec le module
**⚖️ Équilibre** issu de [`Orientation Europe`](orientation-europe.md), appliquée aux **10 meilleurs clubs
européens** — classement des **coefficients UEFA au 26/11/2026** — mais sur leurs matchs de
**championnat** (Premier League, LaLiga, Serie A, Bundesliga, Ligue 1). La référence de chaque
confrontation est la **moyenne du championnat du match**, pas une moyenne européenne.
Les références et les affiches couvrent **16 championnats européens** : les 5 ci-dessus +
Süper Lig (Turquie), Pro League (Belgique), Primeira Liga (Portugal), Eredivisie (Pays-Bas),
Super League (Grèce), Allsvenskan (Suède), Bundesliga (Autriche), Ekstraklasa (Pologne),
Premier Liga (Russie), Super League (Suisse), Chance Liga (Tchéquie).

- **URL** : https://bilama54-a11y.github.io/Bilama54/top10/
- **App** : `top10/index.html` · `top10/manifest.webmanifest` · `top10/sw.js`
- **Données** : `data/top10-europe.json` (10 clubs du top 10 + **toutes** les équipes des 16
  championnats, ~270 équipes, pour les verdicts d'affiches) · **collecteur** : `scripts/update_top10_data.py`
- **Automatisation** : `.github/workflows/update-top10-data.yml` (toutes les 6 h + à la demande)
- Apps sœurs : PL Paliers & Cages (`/paliers/`) · UCL Over/Under & Cages (`/ucl/`)

---

## 1. Le Top 10 UEFA (coefficients des clubs, 26/11/2026)

| # | Club | Championnat | Coefficient |
|---|---|---|---|
| 1 | Bayern München | Bundesliga | 147,5 |
| 2 | Real Madrid | LaLiga | 144,5 |
| 3 | Paris Saint-Germain | Ligue 1 | 132 |
| 4 | Liverpool | Premier League | 130 |
| 5 | Inter | Serie A | 127 |
| 6 | Manchester City | Premier League | 125,5 |
| 7 | Arsenal | Premier League | 119 |
| 8 | Barcelona | LaLiga | 113,25 |
| 9 | Bayer Leverkusen | Bundesliga | 105 |
| 10 | Atlético | LaLiga | 104,75 |

Le tableau de l'app liste ces 10 clubs avec leurs cages inviolées **en championnat** et leur
position **vs la moyenne de leur propre championnat** (▲ au-dessus, ▼ en dessous, `=` pile dessus).

---

## 2. La stratégie (règle cages, référence par championnat)

1. **Moyenne du championnat** : cages inviolées de **toute la ligue** ÷ matchs joués
   (`ΣCS ÷ matchs`). Chaque championnat a sa référence (styles, calendriers et niveaux diffèrent) :
   l'app affiche les 5 moyennes dans la carte « 📏 Moyennes par championnat ».
2. **Somme des CS/m** des deux équipes d'une confrontation :
   CS/m **domicile** du recevant + CS/m **extérieur** du visiteur.
3. **Verdict** (sens corrigé le 04/12/2026 après audit empirique — 362 matchs réels,
   3 ligues, évaluation sans lookahead : la règle corrigée gagne +10 pts de réussite) :
   - somme `>` moyenne du championnat → **Under 3.5 buts** (défenses qui gardent leur cage
     plus souvent que la norme de la ligue → match fermé attendu) ;
   - somme `<` moyenne du championnat → **Over 1.5 buts** (défenses qui ne gardent jamais
     ou peu → match ouvert attendu) ;
   - égalité → **No bet**.

Un match entre deux clubs de **ligues différentes** n'est pas évaluable : l'analyseur affiche
« NON ÉVALUABLE » (une seule moyenne ne peut pas servir de référence aux deux équipes).

## 2 bis. Module ⚖️ Équilibre (fusion avec Orientation Europe)

Même référence de championnat, mais sur les buts : `μ = Σ buts marqués de toutes les équipes ÷ Σ matchs joués de toutes les équipes` (buts / équipe / match ; `2μ` = buts/match de la ligue). Comparaison exacte sur compteurs entiers, sans arrondi.

Pour chaque équipe :

```
rAtt     = (BM/m − μ) / μ        attaque relative
rDef     = (μ − BE/m) / μ        défense relative (positif = meilleure que la norme)
équilibre = min(rAtt, rDef)      la plus faible des deux faces (« talon d'Achille »)
```

L'équipe dont l'**équilibre** est le plus élevé est désignée « la mieux placée pour gagner ou faire
match nul » : **1X** si elle reçoit, **X2** si elle se déplace ; si l'écart est `< 0,03`, aucun
dégagement n'est affiché. Les probabilités `1 / X / 2`, `1X` et `X2` sont calculées par deux lois
de Poisson indépendantes (`λ_dom = (BM_dom + BE_ext)/2`, `λ_ext = (BM_ext + BE_dom)/2`).

Dans l'app :
- tableau **Clubs** : colonne `Équil.` triable visuellement, carte des moyennes avec `μ` et `2μ` ;
- onglet **Matchs** : second badge `1X` / `X2` à côté du badge cages `U3.5` / `O1.5` ;
- **Analyseur** : verdict ⚖️ Équilibre avec contrôle croisé du verdict 🥅 Cages, P(1)/P(N)/P(2),
  cote juste, edge et Kelly ¼ ; deux paris indépendants (cages + équilibre) ;
- **Journal_Paris** : les deux stratégies cohabitent avec badge `🥅 Cages` / `⚖️ Équilibre`,
  winrate/ROI communs et export CSV/JSON incluant la colonne `Strategie`.

Modèles descriptifs non calibrés, cotes saisies manuellement, aucune garantie de gain.

---

## 3. Les 4 onglets de l'app

1. **⭐ Clubs** — tableau du top 10 (rang coefficient, club + ligue, J, CS, CS/m, ▲/▼ vs moyenne,
   BE/m), bascule Global / Domicile / Extérieur, **filtre par championnat** (les ~270 équipes du
   championnat choisi apparaissent alors, triées par CS/m, avec les ⭐ du top 10) ; carte des
   **16 moyennes de championnat**.
2. **📅 Matchs** — affiches à venir des **16 championnats sur 14 jours**, groupées par date,
   avec **filtre championnat** et **badge verdict** (`U3.5 0,60` / `O1.5 0,40` / `=`) : la somme
   inclut l'**adversaire** (hors top 10 compris) grâce à l'export de toutes les équipes. Un tap
   charge le match dans l'analyseur.
3. **⚖️ Analyse** — sélection recevant/visiteur (top 10 en premier, ⭐), 4 briques
   (CS/m dom, CS/m ext, somme, moyenne du championnat), jauge avec repère « moy. », verdict couleur,
   projection de buts, **Poisson vs la ligne du verdict** (3,5 ou 1,5), edge, Kelly ¼, cote/mise.
4. **📒 Journal** — paris persistants (badge 🥅 Cages, championnat mémorisé), règlement
   Gagné/Perdu/Nul, **winrate, ROI**, export **CSV/JSON**.

Installable Android/PWA (icône « Top 10 Cages »), fonctionne hors-ligne : instantané local +
cache service worker (`t10-v3`), réseau d'abord sur les données.

---

## 4. Données et mise à jour automatique

`scripts/update_top10_data.py` utilise une **cascade de sources par championnat** :

1. **open-matchday** (dépôt GitHub mis à jour quotidiennement, `oladeeayo/open-matchday`) :
   résultats + affiches à venir + **numéro de journée** (gw → `J14`), libellés d'équipes
   homogènes par ligue (`FC Bayern München`, `Atlético de Madrid`, `Paris Saint-Germain`…) —
   source primaire ;
2. **football-data.co.uk** (CSV saison `mmz4281/2627/{E0,SP1,I1,D1,F1}.csv`) : résultats
   (+ affiches si présentes) — secours ;
3. **miroir GitHub** des CSV football-data (`Char2mant/futbol-veri-aynasi`, sync quotidien) :
   résultats uniquement — dernier recours.

Les affiches proviennent **toujours de la même source que les résultats** (les libellés
d'équipes diffèrent d'une source à l'autre). Couverture : **16 championnats**. Les 5 « cœur » (PL, LaLiga, Serie A, Bundesliga, Ligue 1)
accueillent les 10 clubs du top 10 et sont **obligatoires** (échec si toutes leurs sources
échouent) ; les 11 autres sont **optionnels** : si toutes leurs sources échouent, ils sont
omis avec un `[WARN]` et l'app reste publiée avec les championnats disponibles.

Les affiches publiées = celles des 16 championnats dans la **fenêtre glissante de 14 jours**
(~250 affiches), groupées par date, avec les numéros de journée quand la source les fournit.

Le collecteur :

1. agrège **toutes les équipes** de chaque ligue (matchs, buts, **cages inviolées** totales et par
   côté domicile/extérieur, forme) → moyenne CS/match du championnat ;
2. isole les 10 clubs du top 10 (correspondance par libellés, les deux conventions de noms sont
   couvertes) ;
3. conserve les affiches à venir dont les deux équipes sont résolubles (les **deux**
   identifiants sont portés, adversaire inclus) ;
4. déduplique les matchs, valide chaque source et marque la source utilisée par ligue
   (`leagues[*].source`).

**Validation croisée** (04/12/2026) : les CS, splits et matchs joués des 10 clubs calculés depuis
open-matchday sont **identiques** au recalcul indépendant depuis les CSV football-data ; la
moyenne Premier League (0,5538 CS/match, 72 CS en 130 matchs) concorde avec l'app PL ; les ΣCS
des 5 nouvelles ligues à secours fd (Turquie 66, Belgique 64, Portugal 62, Pays-Bas 38,
Grèce 50) concordent aussi avec le miroir.

Contrôles bloquants avant publication : 10 clubs rangés 1→10, `mp = dom + ext`,
`cs = cs_dom + cs_ext`, ≥ 240 équipes exportées, moyenne de chaque championnat plausible
(0,05–1,3 CS/match), ≥ 10 affiches à venir exploitables avec identifiants connus,
≥ 14 championnats collectés (5 cœur obligatoires).

Le JSON est commité sur `main` puis publié sur `gh-pages` dans `/top10/` (groupe de concurrence
`deploy-top10`, aucune collision avec les workflows PL/UCL/H2H). Un **instantané embarqué**
(`FALLBACK_DATA` dans le HTML) sert au premier lancement hors-ligne ; il est régénéré après
chaque mise à jour des sources.

## 4 bis. Version comparative — « modèle ancien » (`/top10-classic/`)

Après l'audit du 04/12/2026 (règle inversée), l'**ancienne règle** est conservée dans une app
jumelle pour comparaison A/B : [`/top10-classic/`](https://bilama54-a11y.github.io/Bilama54/top10-classic/).

- **Mêmes données** (le même `top10-europe.json` est publié dans `/top10-classic/data/`) ;
  seuls les **verdicts diffèrent** (somme `<` moyenne → Under 3.5 · somme `>` moyenne → Over 1.5).
- **Design distinct** : palette bordeaux/or, bandeau permanent « ⚠️ MODÈLE ANCIEN », icône rétro.
- **Stockage isolé** (`t10c_*`) : journal et préférences ne se mélangent jamais avec l'app corrigée.
- PWA séparée (manifest `top10-classic`, cache SW `t10c-v1`) + **APK séparé**
  (`com.bilama54.top10classic`, installable à côté de l'app corrigée, branche `apk-dist-top10-classic`).

Objectif : suivre les deux modèles en parallèle (journal gagné/perdu) pour comparer leurs
performances réelles sur la saison.

## 4 ter. App Règles CS & Forme (`/top10-classic-equilibre/`) — R1–R4 uniquement

L'ancienne version **cages seules** reste intacte dans `/top10-classic/` ; l'app corrigée reste
dans `/top10/`. L'app issue de la fusion est désormais **épurée** : tous les éléments de l'ancien
modèle (bandeau « MODÈLE ANCIEN », sélecteur Global/Domicile/Extérieur, tableau à 8 colonnes
« Top 10 UEFA », carte « Moyennes par championnat », notes ①②, jauge, contrôle croisé,
pari cages ancien, module ⚖️ Équilibre à `μ`) ont été **biffés** de
[`/top10-classic-equilibre/`](https://bilama54-a11y.github.io/Bilama54/top10-classic-equilibre/)
(« Top 10 Europe — Règles CS & Forme (R1–R4) »).

Avec `cs` = total des cleansheets de la saison, `BM/m = gf / mp`, `proj = goalsProjection(H, A)`
et `form` = 5 derniers résultats (`LL` = 2 défaites de suite, `WW` = 2 victoires de suite) :

| Règle | Condition | Verdict |
| --- | --- | --- |
| **R1** | `cs_H + cs_A > 12` **et** `proj ≤ 2,5` | **Under 3.5** |
| **R2** | `cs_H + cs_A < 7` **et** `proj ≥ 3` | **Over 1.5** |
| **R3** | une équipe `LL` et l'adversaire `WW` | **1X / X2** pour l'équipe à `WW` |
| **R4** | `|cs_H − cs_A| ≥ 5` **et** `BM/m (club au CS haut) ÷ BE/m (club au CS bas) > 0,6` | **1X / X2** pour le club au CS le plus élevé |

R3 est prioritaire sur R4. Les badges activés portent un `✦`, l'analyse détaille la condition
exacte, et le journal enregistre la règle (`R1`–`R4`) avec `Strategie` = `Cages` ou `Forme/CS`.
**Aucune autre règle** : si aucune condition n'est remplie, l'app affiche `NO BET`.
Les probabilités 1X2 affichées dans l'analyseur restent calculées par deux lois de Poisson
indépendantes (formatrices, sans déclencher de pari).

- **Affichage épuré** : tableau Clubs à 7 colonnes (`#`, `Club`, `J`, `CS`, `BM/m`, `BE/m`, `Forme`),
  une seule ligne par affiche, deux encarts de paris (`R1/R2` et `R3/R4`), 4 onglets visibles.
- **Choix des équipes dans l'analyseur** : séquence « 1 · Championnat (filtre des équipes) →
  2 · Domicile (recevant) → 3 · Extérieur (visiteur) » ; les listes déroulantes ne contiennent que les
  équipes du championnat sélectionné (`analyseLeague` mémorisé dans `t10ce_prefs_v1`), et un tap sur une
  affiche présélectionne automatiquement son championnat.
- **Identité distincte** : palette bordeaux/or, manifest
  `/Bilama54/top10-classic-equilibre/` (nom court « CS & Forme »), cache SW `t10ce-v6`,
  APK `v1.3.0` (`versionCode 6`).
- **Stockage isolé** (`t10ce_*`) : aucun partage avec l'ancienne version cages seules (`t10c_*`)
  ni avec l'app corrigée (`t10_*`).
- **APK séparé** `Top10-Europe-Cages-Ancien-Equilibre-2026-27.apk`
  (`com.bilama54.top10classicequilibre`, release `apk-top10-classic-equilibre-v1.0.0`,
  branche `apk-dist-top10-classic-equilibre`), installable à côté des deux autres apps.

---

## 5. Maintenance

```bash
python3 scripts/update_top10_data.py    # régénère data/top10-europe.json
python3 -m http.server 8000             # puis http://localhost:8000/top10/
```

- **Forcer une mise à jour** : Actions → « Top 10 Europe — cages championnats + publication PWA »
  → *Run workflow*.
- **Saison suivante** : changer `SEASON` (`2627`) et la fenêtre de dates dans
  `scripts/update_top10_data.py` ; vérifier les libellés CSV des 10 clubs si les noms changent.

---

## 6. Limites connues

- Les affiches proviennent du calendrier de la source : un report/annulation reste présent
  jusqu'à correction de la source ; les cages d'un match annulé ne sont pas comptées
  (score absent).
- Début de saison : les moyennes par championnat sont volatiles (l'échantillon J est affiché) ;
  la règle reste la même mais la référence bouge d'une journée à l'autre.
- Les matchs de coupes nationales ou d'Europe ne sont **pas** inclus : seuls les matchs de
  championnat alimentent les moyennes et les verdicts.
- Si open-matchday est indisponible, le secours football-data.co.uk ne fournit pas toujours les
  numéros de journée (les affiches restent groupées par date).
