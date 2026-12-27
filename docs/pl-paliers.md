# PL Paliers 2026-27 — le modèle Over/Under par seuils

Application Android (PWA) qui applique le modèle Over/Under **à seuils absolus** à la Premier League
2026-27, sans aucun classement ni répartition 50/30/20.

- **URL** : https://bilama54-a11y.github.io/Bilama54/paliers/
- **Fichiers** : `paliers/index.html` (app), `paliers/sw.js`, `paliers/manifest.webmanifest`, `paliers/icon*`
- **Données** : `data/pl-2026-27.json` (le même flux FPL/ESPN que l'app PL par rangs, rafraîchi toutes les 6 h)
- **Déploiement** : `.github/workflows/update-pl-data.yml` publie l'app sur `gh-pages` à chaque mise à jour

---

## 1. Les seuils

Aucun rang : chaque équipe est jugée sur ses **moyennes par match**.

### Face offensive — buts marqués (`BM/m`)

| Palier | Condition | Points | Sens |
|---|---|---|---|
| **P1** | `BM/m ≥ 1,40` | **+1** | OVER |
| **P2** | `1,00 ≤ BM/m < 1,40` | **0** | neutre |
| **P3** | `BM/m < 1,00` | **−1** | UNDER |

### Face défensive — buts encaissés (`BE/m`), logique inverse

| Palier | Condition | Points | Sens |
|---|---|---|---|
| **P1** | `BE/m ≤ 1,00` | **−1** | UNDER |
| **P2** | `1,00 < BE/m < 1,40` | **0** | neutre |
| **P3** | `BE/m ≥ 1,40` | **+1** | OVER |

> Les bornes 1,00 et 1,40 encadrent la moyenne réelle du championnat (2,75 buts/match en 2026-27, soit
> 1,375 but par équipe et par match) : au-dessus de 1,40 une attaque est réellement productive, en dessous
> de 1,00 elle est stérile. La zone 1,00–1,39 est volontairement neutre (pas de trou de barème).

### Score global

```
Score = Off_Dom + Déf_Dom + Off_Ext + Déf_Ext     (de −4 à +4)
```

| Score | Verdict |
|---|---|
| `+2 … +4` | 🔴 **OVER 2.5 FORT** (2 unités) |
| `+1` | 🟠 **OVER 2.5 LÉGER** (1 unité) |
| `0` | 🟡 **NEUTRE — No Bet** |
| `−1` | 🔵 **UNDER 2.5 LÉGER** (1 unité) |
| `−2 … −4` | 🔵 **UNDER 2.5 FORT** (2 unités) |

### Projection de buts

```
Projection = ((BM_Dom + BE_Ext) + (BM_Ext + BE_Dom)) / 2
```

Le mode **Global** utilise les moyennes globales ; le mode **Split Dom/Ext** utilise les splits
(4 matchs à domicile / 4 à l'extérieur pour la C1, 5-6 en PL) et applique **les mêmes seuils**.

---

## 2. L'app en 4 étapes

1. **Paliers & Seuils** — tableau des 20 clubs : `J · BM/m · Pal. · BE/m · Pal. · ±` avec badges
   `P1 +1`, `P2 0`, `P3 −1` colorés, tri par performance offensive décroissante, bascule Global /
   Domicile / Extérieur, moyenne de buts du championnat, prochains matchs en 1 tap.
2. **Analyseur Dom vs Ext** — les 4 briques, chacune affichant **la valeur, le palier et le seuil franchi**
   (ex. `1,55 · P1 (≥ 1,40)`).
3. **Score Global & Verdict** — jauge −4 → +4, verdict couleur, projection vs moyenne, puis
   projection vs ligne & cote (P(OVER) Poisson, edge, Kelly ¼).
4. **Journal_Paris** — paris enregistrés localement, règlement Gagné/Perdu/Push, winrate, ROI,
   export CSV (colonne `Modele` = « Seuils 1,40 / 1,00 ») et JSON.

---

## 3. Différences avec le modèle par rangs (`/`)

| | Modèle par rangs | **PL Paliers** |
|---|---|---|
| Découpage | rangs 1-10 / 11-16 / 17-20 (50/30/20) | seuils `1,40` / `1,00` |
| Équipes par palier | fixe (10 / 6 / 4) | variable (7 / 11 / 2 actuellement) |
| Sensible à la concurrence | oui (un rang dépend des autres) | non (valeur intrinsèque) |
| Début de saison | bruit des petits échantillons | plus stable |

Exemple mesuré (J11, mode global) : **Arsenal–Man City** sort `+1 OVER léger` avec les seuils
(1,55 et 2,00 en attaque compensés par 0,64 et 1,27 en défense), là où le modèle par rangs sortait `0`.

> ⚠️ En mode split, les seuils absolus favorisent l'OVER à domicile (moyenne 1,58 but/équipe) et
> l'UNDER à l'extérieur (1,17). Le mode **Global** reste la référence.

---

## 4. Installation Android & synchro

1. Ouvrir **https://bilama54-a11y.github.io/Bilama54/paliers/** dans Chrome.
2. **⋮ → « Installer l'application »** → icône **Paliers** sur l'écran d'accueil (mode standalone).
3. La synchro se fait **automatiquement** : à l'ouverture, au retour au premier plan, sur l'événement
   `online`, toutes les 10 minutes et via le bouton **Sync**.
   - JSON publié (FPL officiel) → `./data/pl-2026-27.json`, puis `../data/…`, puis raw.githubusercontent.
   - Fusion **ESPN live** si elle a une journée d'avance (garde-fous : ΣGF = ΣGA, 1,5–4,5 buts/match).
   - Hors-ligne : dernier instantané en cache + instantané embarqué pour le premier lancement.

---

## 5. Maintenance

```bash
python3 scripts/update_pl_data.py     # régénère data/pl-2026-27.json (FPL → secours ESPN)
python3 -m http.server 8000           # aperçu local : /paliers/
```

- Changer les seuils : constante `SEUILS` en tête du moteur dans `paliers/index.html`
  (`{ off: { p1: 1.40, p2min: 1.00 }, def: { p1: 1.00, p3: 1.40 } }`).
- Les libellés de paliers sont dans `LBL_PALIER` (usage : infobulles du tableau).
- Le workflow `update-pl-data.yml` publie `/paliers/` en même temps que l'app PL à chaque exécution.

---

## 6. Module 🥅 Cages (cages inviolées)

La fusion avec l'ancienne app « PL Cages » (supprimée) ajoute la **stratégie cages inviolées** :

1. **Moyenne du championnat** = cages inviolées de toute la PL ÷ matchs joués
   (72 ÷ 129 = **0,558** CS/match au 3 décembre 2026).
2. **Confrontation** = somme des CS/m des deux équipes, chaque équipe étant mesurée là où elle joue
   (domicile pour le recevant, extérieur pour le visiteur).
3. **Verdict** (sens corrigé le 04/12/2026, audit empirique) : somme `>` moyenne → **Under 3.5 buts** · somme `<` moyenne → **Over 1.5 buts** ·
   égalité → no bet.

Dans l'app :

- **onglet 🥅 Cages** : tableau CS / CS/m par club (Global / Domicile / Extérieur) avec la moyenne
  du championnat en évidence et la comparaison `vs moy.` (▲ au-dessus, ▼ en dessous), plus les
  verdicts de tous les prochains matchs (1 tap = chargé dans l'analyseur en stratégie cages) ;
- **analyseur** : segment `📐 Paliers O/U 2.5` / `🥅 Cages U3.5/O1.5`. En mode cages, les briques
  affichent CS/m Dom, CS/m Ext, la Somme et la Moyenne PL ; le verdict utilise la jauge
  `0 → moy. PL → max` ; la ligne de pari passe automatiquement à 3.5 (Under) ou 1.5 (Over) et la
  projection Poisson + EV + Kelly ¼ s'appliquent à cette ligne. Le verdict de l'**autre stratégie**
  est toujours affiché en **contrôle croisé** ;
- **Journal_Paris** : chaque pari porte un badge `📐 Paliers` ou `🥅 Cages` (paris cages : somme et
  moyenne stockées ; export CSV avec colonne `Strategie`).

Données : champs `cs` (total) et `cs` des splits `home`/`away` + `totalCleanSheets` dans
`data/pl-2026-27.json`, calculés par `scripts/update_pl_data.py` depuis l'API Fantasy Premier League
(vérification `cs = cs_dom + cs_ext`). La fusion ESPN live met à jour classement et calendrier mais
**pas les cages inviolées** (non exposées par ESPN) : elles restent celles du dernier instantané FPL ;
la moyenne est recalculée sur les matchs joués les plus récents (2 × Σcs ÷ Σmp).

Un instantané sans champs `cs` (ancien cache) dégrade proprement : le module affiche
« Cages inviolées indisponibles » et l'analyseur reste utilisable en stratégie paliers.

### APK Android

L'app est empaquetée en APK (WebView) par `.github/workflows/build-apk.yml` — voir le README,
section « APK Android ».



---

## 7. Extension aux 15 meilleures D1 et analyse 1X2 (2026-27)

L'app `/paliers/` suit désormais les **mêmes 15 championnats** que l'app Over/Under racine (liste `TOP15` d'`orientation/engine.mjs`).

- **Données** : `data/top10-europe.json`, rafraîchi toutes les 6 h par `update-top10-data.yml`, copié dans `paliers/data/` par ce workflow. L'ESPN live propre à la PL n'est plus utilisé.
- **Sélecteur de championnat** (onglets Paliers et Analyse) : tous les calculs (paliers, moyenne, cages, 1X2) portent sur le championnat choisi. Le choix est mémorisé.
- **Seuils absolus inchangés** : attaque `≥ 1,40` → `+1`, `1,00–1,39` → `0`, `< 1,00` → `−1` ; défense en miroir. Ils s'appliquent identiquement aux 15 ligues.
- **Module cages** : moyenne = cages inviolées du championnat ÷ matchs joués, calculée **par championnat** (ex. Ligue 1 ≈ 0,48 CS/match, Eredivisie ≈ 0,37).
- **Analyse 1X2 — équilibre + Poisson** (même règle que l'app racine et Orientation) : équipe la plus équilibrée → `1X` (si elle reçoit) ou `X2` (si elle se déplace), écart `< 0,03` → No Bet ; probabilités Poisson P(1), P(X), P(2), cotes justes, edge et Kelly ¼ sur la cote 1X/X2 saisie.
- **Journal** : paris Paliers/Cages (`type: "OU"`) et 1X2 (`type: "1X2"`), avec le championnat dans les exports CSV/JSON (`journal_paris_eu15_2026-27`).
- **Hors-ligne** : instantané embarqué des 15 championnats ; l'APK Android charge l'app en ligne et n'utilise son instantané `assets/www` qu'après recompilation.
