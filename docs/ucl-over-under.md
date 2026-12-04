# UCL Over/Under & Cages 2026-27 — mode d'emploi

Version Ligue des Champions du modèle Over/Under « tiers » : les **36 clubs de la League Phase**
sont classés par rythme offensif et défensif, puis un score global de `−4` à `+4` décide du verdict.
L'app embarque aussi le **module 🥅 Cages inviolées** avec filtre **⭐ Top 10 UEFA** (coefficients),
étendu à la C1 depuis la Premier League.

- **URL** : https://bilama54-a11y.github.io/Bilama54/ucl/
- **App** : `ucl/index.html` · `ucl/manifest.webmanifest` · `ucl/sw.js`
- **Données** : `data/ucl-2026-27.json` (36 clubs, J5, cages inviolées incluses) · **collecteur** : `scripts/update_ucl_data.py`
- **Automatisation** : `.github/workflows/update-ucl-data.yml` (toutes les 6 h + à la demande)
- Version Premier League (20 clubs) : https://bilama54-a11y.github.io/Bilama54/paliers/

---

## 1. Le format qui change tout

La League Phase 2026-27 compte **36 clubs** et **8 matchs par club** (4 à domicile, 4 à l'extérieur),
contre des adversaires tous différents. Conséquences pour le modèle :

| Premier League (20 clubs) | Champions League (36 clubs) |
|---|---|
| 34-38 matchs par club | **8 matchs** par club |
| 50 / 30 / 20 % = **10 / 6 / 4** | 50 / 30 / 20 % = **18 / 11 / 7** |
| moyennes très stables | moyennes **très volatiles** (1 à 4 matchs par côté) |

L'app affiche donc systématiquement **l'échantillon** (`m dom.` / `m ext.`) sur chaque brique et
signale le mode global comme plus fiable tant que les splits ne sont pas mûrs.

---

## 2. Le modèle

### Tiers (calculés sur des moyennes par match, jamais sur des totaux)

| Rang | Tier | Attaque (BM/m) | Défense (BE/m, #1 = meilleure) |
|---|---|---|---|
| `#1 – #18` | Tier 1 | **+1** (OVER) | **−1** (UNDER) |
| `#19 – #29` | Tier 2 | **0** | **0** |
| `#30 – #36` | Tier 3 | **−1** (UNDER) | **+1** (OVER) |

Les bornes sont génériques (`50 %` puis `30 %` de l'effectif) : le même code produit `10 / 6 / 4`
pour 20 clubs et `18 / 11 / 7` pour 36.

### Score global

```
Score = Off_Dom + Déf_Dom + Off_Ext + Déf_Ext     (−4 … +4)
```

| Score | Couleur | Verdict |
|---|---|---|
| `+2 … +4` | 🔴 | **OVER [ligne] FORT** — 2 unités |
| `+1` | 🟠 | **OVER [ligne] LÉGER** — 1 unité max |
| `0` | 🟡 | **NEUTRE** — No Bet |
| `−1` | 🔵 clair | **UNDER [ligne] LÉGER** — 1 unité max |
| `−2 … −4` | 🔵 | **UNDER [ligne] FORT** — 2 unités |

Le libellé reprend la ligne choisie (`3,5` par défaut en C1).

### Ligne par défaut : 3,5 et non 2,5

La League Phase 2026-27 tourne à **≈ 4,0 buts/match** (291 buts en 72 matchs après la J4) :
une ligne à 2,5 serait mécaniquement « OVER ». L'app propose donc :

- **2,5 / 3,5 / 4,5** en un tap,
- **Auto** : ligne arrondie au demi-point le plus proche de la moyenne C1 courante (ici `4,0`).

### Projection de buts

```
Projection = ((BM_Dom + BE_Ext) + (BM_Ext + BE_Dom)) / 2
```

- **Mode Global** : moyennes globales (recommandé en C1 avec 8 matchs).
- **Mode Split Dom/Ext** : 4 matchs à domicile / 4 à l'extérieur (précis mais fragile).
- Le total est modélisé par une loi de **Poisson** → `P(OVER)`, `P implicite = 1/cote`,
  `edge = P × cote − 1`, mise **Kelly ¼**.

### Module 🥅 Cages inviolées (référence = League Phase)

Même stratégie que la PL Paliers & Cages, transposée à la C1 :

1. **Moyenne de la League Phase** = cages inviolées de toute la C1 ÷ matchs joués
   (37 ÷ 90 = **0,411 CS/match** à J5).
2. **Somme des CS/m** des deux équipes d'une confrontation : CS/m **domicile** du recevant +
   CS/m **extérieur** du visiteur.
3. **Verdict** (sens corrigé le 04/12/2026, audit empirique) : somme `>` moyenne → **Under 3.5 buts** · somme `<` moyenne → **Over 1.5 buts** ·
   égalité → **No Bet**. L'analyseur applique la règle dans les deux sens
   (sélecteur 📊 Tiers O/U / 🥅 Cages) avec contrôle croisé du verdict de l'autre stratégie,
   Poisson vs la ligne du verdict (3,5 ou 1,5), edge et Kelly ¼.

Le tableau cages se filtre en trois vues :

- **⭐ Top 10 UEFA** — coefficients des clubs au 26/11/2026 : Bayern 147,5 · Real Madrid 144,5 ·
  PSG 132 · Liverpool 130 · Inter 127 · Man City 125,5 · Arsenal 119 · Barça 113,25 ·
  Leverkusen 105 · Atlético 104,75. **9/10 participent à la League Phase** ; Bayer Leverkusen
  (hors League Phase cette saison) apparaît grisée à sa place officielle (9e).
- **Top 10 LP** — les 10 premiers du classement League Phase, triés par CS/m.
- **36 clubs** — toute la compétition, tri CS/m décroissant.

Les affiches à venir portent leur verdict cages (badge `U3.5` / `O1.5` + somme) et les membres du
Top 10 UEFA sont marqués ⭐ ; un tap charge le match dans l'analyseur en stratégie cages.

---

## 3. Les 5 étapes de l'app

1. **Classements & Tiers** — les 36 clubs triés par place, avec BM/m, BE/m, rangs, tiers et
   **zones de qualification C1** (1-8 : 8es directs · 9-24 : barrages · 25-36 : éliminés) ;
   bascule Global / Domicile / Extérieur ; matchs à venir **par journée (J6 → J8)**.
2. **🥅 Cages inviolées** — tableau CS/m filtrable (⭐ Top 10 UEFA / Top 10 LP / 36 clubs),
   Global / Domicile / Extérieur, moyenne de la League Phase en brique d'en-tête,
   verdicts cages des prochains matchs.
3. **Analyseur Dom vs Ext** — les 4 briques avec rang, tier et **nombre de matchs** de l'échantillon
   (stratégie 📊 Tiers) ou CS/m dom + ext, somme et moyenne C1 (stratégie 🥅 Cages).
4. **Score Global & Verdict** — jauge (−4 → +4 en tiers, somme CS/m en cages), verdict couleur,
   projection vs moyenne C1, ligne / cote / mise → edge, P(OVER/UNDER), Kelly.
5. **Journal_Paris** — paris persistants (badge 📊/🥅 par pari), règlement Gagné/Perdu/Push,
   **winrate, ROI**, export **CSV/JSON** (colonne `Strategie`).

---

## 4. Mise à jour automatique

### GitHub Actions (serveur, toutes les 6 h)

`scripts/update_ucl_data.py` interroge l'API publique **ESPN** (sans clé) :

1. `…/soccer/uefa.champions/standings` → classement officiel, totaux par club ;
2. `…/soccer/uefa.champions/scoreboard?dates=…` (fenêtres de 12 jours sur toute la phase de ligue)
   → **tous les résultats match par match**, agrégés pour reconstruire les **splits Domicile/Extérieur
   exacts** et compter les **cages inviolées** (total + par côté) ;
3. les affiches déjà jouées sont retirées du calendrier ; les nouvelles sont ajoutées.

Contrôles bloquants avant publication : 36 clubs, `mp = home.mp + away.mp`, `ΣGF = ΣGA`,
`cs = cs_dom + cs_ext`, `totalCleanSheets = ΣCS`, `ΣCS ≤ ΣMP`, moyenne CS/match plausible
(< 1,5). Si les splits ne peuvent pas être reconstruits, ils sont estimés et marqués
`splitsEstimated: true` (les cages sont alors extrapolées proportionnellement aux matchs joués ;
l'app affiche un avertissement et conseille le mode Global).

Le JSON est commité sur `main` puis **publié sur `gh-pages` dans `/ucl/`** ; GitHub Pages redéploie seul.

### Synchronisation directe sur le téléphone

À l'ouverture, au retour au premier plan, sur l'événement `online`, toutes les 10 min et via le
bouton **Sync** : `./data/ucl-2026-27.json` (puis `../data/…`, puis `raw.githubusercontent.com`) et
**fusion ESPN live** si la compétition a une journée d'avance (garde-fous : ΣGF = ΣGA, 1,2–6 buts/match).
Cache `localStorage` + **instantané embarqué** dans le HTML pour le premier lancement hors-ligne.

Le service worker `ucl/sw.js` est en **network-first** sur les données et les pages : jamais de stats
périmées quand Internet est disponible.

---

## 5. Installation Android

1. Ouvrir **https://bilama54-a11y.github.io/Bilama54/ucl/**
2. Chrome **⋮ → « Installer l'application »**
3. Icône **UCL O/U Cages** (anneau doré, étoiles) à côté de l'icône **PL Paliers & Cages**.

Les deux apps sont indépendantes : journaux, réglages et caches séparés.

---

## 6. Maintenance

```bash
python3 scripts/update_ucl_data.py     # régénère data/ucl-2026-27.json
python3 -m http.server 8000            # puis http://localhost:8000/ucl/
```

- **Forcer une mise à jour** : Actions → « UCL 2026-27 — stats auto + publication PWA » → *Run workflow*.
- **Saison suivante** : aucune saisie manuelle, le script lit le classement ESPN de la saison en cours
  (vérifier simplement que `WINDOW_START` / `WINDOW_END` couvrent bien la phase de ligue).
- Les deux workflows (PL et UCL) partagent le groupe de concurrence `gh-pages-deploy` : ils ne
  publient jamais en même temps.

---

## 7. Limites connues

- **8 matchs seulement** : un tier peut basculer d'un match à l'autre ; le score 0 doit souvent
  rester un No Bet.
- En split, certains clubs n'ont que **1 ou 2 matchs** d'un côté : l'échantillon est affiché pour
  éviter les fausses certitudes.
- ESPN fournit les totaux officiels ; les splits sont reconstruits depuis les feuilles de match
  (légères différences possibles en cas de match reporté/annulé). Si l'app fusionne une journée
  ESPN live avant le commit du collecteur, les cages inviolées sont extrapolées proportionnellement
  aux matchs joués, d'où l'avertissement « splits estimés ».
- Poisson suppose l'indépendance des buts : la cote du bookmaker reste l'arbitre final.
