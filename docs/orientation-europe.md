# Orientation Europe 2026-27 — buts vs μ & équilibre (15 D1)

Application PWA indépendante dans **[`orientation/`](../orientation/)**, sur le même modèle
d'auto-publication que [`top10/`](top10-europe.md).

- **URL (après déploiement)** : https://bilama54-a11y.github.io/Bilama54/orientation/
- **Données** : `data/top10-europe.json` (collecte toutes les 6 h par
  [`scripts/update_top10_data.py`](../scripts/update_top10_data.py) : open-matchday →
  football-data.co.uk → miroir GitHub), filtrées sur **15 championnats D1 européens**
- **Instantané hors-ligne** : `orientation/fallback.js`, régénéré à chaque collecte par
  [`scripts/build_orientation_fallback.py`](../scripts/build_orientation_fallback.py)
- **Workflow** : [`.github/workflows/update-top10-data.yml`](../.github/workflows/update-top10-data.yml)
  (publie `/top10/`, `/top10-classic/` et `/orientation/` en même temps, groupe de concurrence `deploy-top10`)

```sh
python3 scripts/build_orientation_fallback.py
python3 -m http.server 8000     # puis http://localhost:8000/orientation/
```

## 1. Les 15 championnats

Ordre indicatif des 15 meilleures D1 couvertes par la source (les 16 ligues du collecteur,
hors Allsvenskan / Suède), modifiable dans `TOP15` (`orientation/engine.mjs`) :

Angleterre, Espagne, Italie, Allemagne, France, Pays-Bas, Portugal, Belgique, Turquie,
Tchéquie, Grèce, Autriche, Pologne, Russie, Suisse.

## 2. Le moteur : comparaison à μ (issu de l'analyse Braga – Académico)

Pour chaque championnat, sur **toutes** les équipes et les matchs joués de la saison :

```
μ             = Σ buts marqués de toutes les équipes ÷ Σ matchs joués de toutes les équipes
2μ            = moyenne de buts par match du championnat
BM/m, BE/m    = buts marqués / encaissés par match d'une équipe
```

`μ` est une moyenne **par équipe et par match** (chaque rencontre compte deux participations).
Les comparaisons `BM/m ≷ μ` et `BE/m ≷ μ` sont faites sur les **compteurs entiers** par
produits croisés (`gf × ΣMJ ≷ ΣGF × mp`), sans arrondir les moyennes, comme dans
[`docs/matchlab-similarity.md`](matchlab-similarity.md).

### Profil d'une équipe (4 cadrans)

| BM/m vs μ | BE/m vs μ | Profil | Lecture |
|---|---|---|---|
| `>` | `<` | **DOMINANTE** | attaque au-dessus + défense au-dessus de la norme |
| `>` | `>` | **OUVERTE** | marque et encaisse beaucoup → matchs à buts |
| `<` | `<` | **FERMÉE** | peu de buts des deux côtés → matchs serrés |
| `<` | `>` | **SUBIE** | attaque stérile + défense perméable |

### Orientation probable du match

On compare les **4 faces** de l'affiche (BM/m et BE/m de chaque équipe) à `μ`, puis la
projection Poisson `λ = ((BM_dom + BE_ext) + (BM_ext + BE_dom)) / 2` à `2μ` :

- majorité de faces `< μ` **et** `λ < 2μ` → **UNDER 3,5 buts** (match fermé) ;
- majorité de faces `> μ` **et** `λ > 2μ` → **OVER 2,5 buts** (match ouvert) ;
- sinon → **NEUTRE — No Bet** (signaux contraires ou projection sur la moyenne).

Force du signal : `fort` si `|Δ faces| ≥ 3` et `|λ − 2μ| ≥ 0,25`, sinon `léger`.
L'analyseur affiche en **contrôle croisé** la projection split Dom/Ext et la somme des
cages inviolées (`CS/m dom + CS/m ext` vs moyenne CS/m du championnat → Under 3,5 / Over 1,5,
règle auditée le 04/12/2026).

### Équipe la plus équilibrée → gagner ou faire match nul (1X / X2)

```
rAtt     = (BM/m − μ) / μ        (attaque relative)
rDef     = (μ − BE/m) / μ        (défense relative, positif = meilleure que la norme)
équilibre = min(rAtt, rDef)      (la plus faible des deux faces : le talon d'Achille)
```

L'équipe dont l'**équilibre** est le plus élevé est la mieux placée pour ne pas perdre :
**1X** si elle reçoit, **X2** si elle se déplace ; si l'écart est `< 0,03`, aucun dégagement
n'est affiché. Les probabilités `1 / X / 2`, `1X`, `X2` sont calculées par deux lois de
Poisson indépendantes (`λ_dom = (BM_dom + BE_ext)/2`, `λ_ext = (BM_ext + BE_dom)/2`,
tronquées à 30 buts), comme dans [`matchlab/model.mjs`](../matchlab/model.mjs).

### Cotes, edge et mise

L'application **ne collecte pas les cotes bookmakers** : elle affiche la **cote juste**
(`1 / P`) et calcule, à partir de la cote saisie par l'utilisateur :

```
edge     = P × cote − 1
Kelly ¼  = max(0, ((P × (cote − 1) − (1 − P)) / (cote − 1)) / 4)
```

Deux paris peuvent être enregistrés par affiche (orientation + équilibre) dans un journal
`localStorage` avec winrate, ROI et export CSV/JSON.

## 3. Exemple de référence : SC Braga – Académico (Primeira Liga, J16)

Primeira Liga : 366 buts / 264 participations → `μ = 1,386`, `2μ = 2,773`.

| Équipe | BM/m | BE/m | vs μ | Profil | Équilibre |
|---|---:|---:|---|---|---:|
| SC Braga | 1,357 | 1,214 | ▼ / ▼ | FERMÉE | −0,021 |
| Académico | 1,286 | 1,357 | ▼ / ▼ | FERMÉE | −0,073 |

4 faces sous `μ`, `λ = 2,607 < 2,773` → **UNDER 3,5** (`P = 73,4 %`, cote juste 1,36) ;
Braga étant la plus équilibrée → **1X** (`P(1X) = 65,7 %`, cote juste 1,52). Contrôle cages : `3/6 + 2/7 =
0,786 > 0,530` → Under 3,5. Contrôle split : `λ = 2,774 ≈ 2μ` → prudence.

## 4. Onglets et installation

1. **📊 Clubs** — profil des équipes triées par équilibre, bascule Global/Domicile/Extérieur,
   sélecteur des 15 ligues, carte des moyennes (`2μ`, `μ`, CS/m).
2. **📅 Matchs** — affiches sur 14 jours, filtres championnat et orientation, badge
   `OVER 2,5` / `UNDER 3,5` / `NEUTRE` + badge `1X` / `X2` · 1 tap → analyse.
3. **⚖️ Analyse** — 4 faces vs μ, jauge λ vs `2μ`, verdict orientation, verdict équilibre,
   contrôles split/cages, cotes justes, edge, Kelly ¼, enregistrement des paris.
4. **📒 Journal** — paris persistants, règlement G/P/N, winrate, ROI, export CSV/JSON.
5. **⬇️ Installer** — PWA installable (Android/Chrome), hors-ligne via `fallback.js` + service worker `ori-v1`.

## 4 bis. APK Android (installation « une bonne fois »)

**[`android-orientation/`](../android-orientation/)** empaquette la PWA dans une coquille WebView
(`com.bilama54.orientation`, icône dédiée, plein écran) :

- charge l'URL publiée `https://bilama54-a11y.github.io/Bilama54/orientation/` → mises à jour
  automatiques toutes les 6 h sans réinstaller l'APK ;
- service worker + stockage DOM activés → journal et préférences persistants sur l'appareil ;
- **repli hors-ligne embarqué** (`assets/www/`) : modules JS, `fallback.js` (15 ligues) et
  `data/top10-europe.json` copiés au build, accessibles depuis `file:///android_asset/www/`
  (`allowFileAccessFromFileURLs` + `allowUniversalAccessFromFileURLs` activés pour les modules ES).

Construit par [`.github/workflows/build-apk-orientation.yml`](../.github/workflows/build-apk-orientation.yml) :
APK debug signé `Orientation-Europe-15D1-2026-27.apk`, disponible en **Release GitHub**
(`apk-orientation-v1.0.0`), en **artifact** (`apk-orientation-15d1`) et sur la branche
`apk-dist-orientation` :

```
https://github.com/bilama54-a11y/Bilama54/raw/apk-dist-orientation/Orientation-Europe-15D1-2026-27.apk
```

Installation : télécharger l'APK → autoriser « Installer des applis inconnues » pour le
navigateur/fichier → installer. Signé en clé debug : une mise à jour avec une signature
différente peut demander une désinstallation/réinstallation (mais l'app se met à jour
elle-même via GitHub Pages, sans nouvelle installation).

## 5. Limites connues

- Modèle **descriptif, non calibré, sans backtest validé ni cotes automatiques** : aucune
  garantie de gain, réservé aux adultes.
- Début de saison : `μ` et les moyennes d'équipe sont volatils ; l'échantillon `J` est affiché
  et un avertissement signale les équipes à `< 8` matchs joués.
- Les splits Dom/Ext reposent sur peu de matchs et biaisent les seuils absolus vers l'OVER à
  domicile (cf. [`docs/pl-paliers.md`](pl-paliers.md)) : **le mode Global reste la référence**.
- Le classement des 15 ligues est une configuration (`TOP15`), pas une promesse de coefficient UEFA à jour.
- Les affiches proviennent du calendrier de la source : un report/annulation persiste jusqu'à
  correction de la source ; seuls les matchs de championnat alimentent les calculs.

## 6. Tests

```sh
node --test tests/orientation-engine.test.mjs
python3 scripts/build_orientation_fallback.py --check
```
