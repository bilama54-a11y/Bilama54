# PL Cages 2026-27 — la stratégie « cages inviolées »

Application Android (PWA) qui applique la stratégie **cages inviolées** (clean sheets) à la
Premier League 2026-27 :

1. **Moyenne du championnat** : nombre de fois où les cages ont été gardées inviolées,
   ramené par match.
2. **Pour une confrontation donnée** : somme des cages inviolées des deux équipes
   (par match : domicile pour le club à domicile, extérieur pour le visiteur).
3. **Verdict** :
   - Somme **<** à la moyenne du championnat → **jouer Under 3.5 buts** (les deux gardiennes
     ferment leurs cages plus souvent que la norme : match fermé attendu) ;
   - Somme **>** à la moyenne du championnat → **jouer Over 1.5 buts** (cages ouvertes plus
     souvent que la norme : buts attendus) ;
   - égalité exacte → **no bet**.

- **URL** : https://bilama54-a11y.github.io/Bilama54/cages/
- **Fichiers** : `cages/index.html` (app), `cages/sw.js`, `cages/manifest.webmanifest`, `cages/icon*`
- **Données** : `data/pl-2026-27.json` (le même flux FPL/ESPN que les apps PL, rafraîchi toutes
  les 6 h). Les cages inviolées sont calculées par `scripts/update_pl_data.py` depuis l'API
  officielle Fantasy Premier League : champs `cs` (total), `cs` dans les splits `home`/`away`,
  et `totalCleanSheets` (somme du championnat).
- **Déploiement** : `.github/workflows/update-pl-data.yml` publie l'app sur `gh-pages` à chaque
  mise à jour.

---

## 1. Moyenne du championnat

```
Moyenne PL = total des cages inviolées ÷ total des matchs joués
```

Valeur au 3 décembre 2026 (J13, 129 matchs joués) :

```
Moyenne PL = 72 ÷ 129 = 0,558 cage inviolée par match
```

Deux lectures utiles : chaque match produit en moyenne **0,56** cage inviolée (0, 1 ou 2 selon
le score), et une équipe moyenne ferme sa cage dans **~28 %** de ses matchs (72 CS sur
258 matchs d'équipe). La moyenne 0,558 est la référence du comparatif confrontation.

## 2. Somme d'une confrontation

```
Somme = CS/m domicile de l'équipe à domicile + CS/m extérieur de l'équipe visiteuse
```

Chaque équipe est mesurée **là où elle joue** : le club recevant sur ses matchs à domicile,
le visiteur sur ses matchs à l'extérieur (mode Split ; le mode Global du tableau utilise les
moyennes toutes situations). Exemples avec les données J13 :

| Confrontation (J14) | Somme des CS/m | Moyenne PL | Verdict |
|---|---|---|---|
| Chelsea (1 CS/7 dom) vs Liverpool (2 CS/6 ext) | **0,48** | 0,558 | 🔵 **UNDER 3.5** |
| Brentford (4 CS/7 dom) vs Man City (2 CS/6 ext) | **0,90** | 0,558 | 🔴 **OVER 1.5** |
| Man Utd (0 CS/6 dom) vs Coventry (1 CS/6 ext) | **0,17** | 0,558 | 🔵 **UNDER 3.5** |

Sur la journée 14, la stratégie donne **5 × Under 3.5** et **5 × Over 1.5**.

## 3. Pourquoi ces lignes ?

- **Under 3.5** : quand les deux défenses ferment plus souvent que la moyenne, le match
  attendu est pauvre en buts — la ligne 3.5 offre une marge (0-0, 1-0, 1-1, 2-0, 2-1…).
- **Over 1.5** : quand les cages sont ouvertes plus souvent que la moyenne, au moins une
  équipe marque typiquement deux fois ou les deux marquent — la ligne 1.5 reste jouable
  même sur un match à 2-0 ou 1-1.

L'app ajoute (indicatif, à ne pas confondre avec le signal principal) :
- une **projection de buts** classique `((BE_dom + BM_ext) + (BE_ext + BM_dom)) / 2` ;
- une **probabilité estimée** et l'**EV** (`cote × p − 1`) pour arbitrer la mise ;
- un **Journal_Paris** (localStorage) avec winrate / P&L / ROI et exports CSV/JSON.

## 4. À propos des CS en direct

L'instantané embarqué et le fichier `data/pl-2026-27.json` sont recalculés toutes les 6 h
depuis l'API **Fantasy Premier League** (splits domicile/extérieur exacts). La fusion
temps réel **ESPN** met à jour le classement et le calendrier entre deux rafraîchissements,
mais **pas les cages inviolées** (ESPN ne les expose pas) : celles-ci restent celles du
dernier instantané FPL — la moyenne du championnat affichée est recalculée sur les matchs
joués les plus récents. Un match de la nuit peut donc mettre ~6 h à modifier les CS.

## 5. Hors-ligne

Installable sur Android (PWA, service worker `cages-v1`) : le dernier instantané est mis en
cache et l'app démarre même sans Internet. Les paris sont stockés uniquement sur l'appareil
(`localStorage`, clé `cages_journal_v1`) — exporter régulièrement (CSV/JSON).

## 6. Limites connues

- Un CS par équipe est compté par match : la moyenne PL (0,56) est **inférieure à 1** ;
  la somme de deux équipes moyennes (~0,56) reste inférieure à 1 — la comparaison
  `<` / `>` reste cohérente mais des sommes très faibles (deux équipes fermées) donnent
  mécaniquement Under.
- L'égalité exacte = **no bet** (rare avec deux décimales).
- La stratégie ignore les compos, blessures et enjeux : c'est un filtre statistique,
  à combiner avec l'analyse de l'H2H Scanner et des Paliers.
