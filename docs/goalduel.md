# GoalDuel — duel Over/Under manuel (2026-27)

**GoalDuel** est la **version duo** de [GoalRadar](goalradar.md) : mêmes 20 championnats,
mêmes données, **mêmes deux règles** — mais c'est toi qui choisis les équipes.

- PWA : **https://bilama54-a11y.github.io/Bilama54/goalduel/**
- APK Android : Release [`apk-goalduel-v1.0.0`](https://github.com/bilama54-a11y/Bilama54/releases)
  et branche `apk-dist-goalduel`
- Code : [`goalduel/`](goalduel) (copie autonome de `goalradar/` + onglet Analyse),
  [`android-goalduel/`](android-goalduel), [`scripts/build_goalduel_fallback.py`](scripts/build_goalduel_fallback.py)

## Ce qui change par rapport à GoalRadar

| | GoalRadar | **GoalDuel** |
|---|---|---|
| Onglet d'accueil | Signaux (affiches à venir) | **Analyse** : championnat → équipe A → équipe B → bouton **« Analyser »** |
| Sélection | automatique (calendrier 14 j) | **manuelle** (toutes les équipes des 20 ligues, même hors affiches) |
| Verdict | OVER 1,5 / UNDER 1,5 / NO BET | **identique** (moteur copié à l'identique) |
| Logo | radar + ballon | **deux arcs en duel** (cyan ↔ violet) + ballon |
| Stockage local | `gr_*` | `gd_*` (indépendant sur le même domaine) |
| Données | `data/goalradar-europe.json` | **le même fichier** (collecte 6 h partagée) |

## Les deux règles (inchangées — voir la source)

1. **OVER 1,5** : `BM/m(A) > μ` **et** `BM/m(B) > μ`, **exactement une** équipe avec
   `BE/m ≥ 1,6` **et l'autre** avec `BE/m ≤ 1,3` ;
2. **UNDER 1,5** : `BE/m(A) < 1,3` **et** `BE/m(B) < 1,3`, **et** au moins une équipe
   avec `BM/m < 1` ;
3. sinon **NO BET**.

μ = Σ buts marqués ÷ Σ matchs joués du championnat ; comparaisons exactes sur
compteurs entiers. Le verdict est **mutuellement exclusif** (l'OVER exige une équipe
`BE ≥ 1,6`, l'UNDER impose `BE < 1,3` aux deux). Détail complet, seuils et limites :
[`docs/goalradar.md`](goalradar.md) (l'unique référence des critères).

## Analyseur manuel

- choisis un **championnat** (20 au choix) puis les **deux équipes** (A reçoit, B visite) ;
- touche **« Analyser »** → carte verdict : conditions détaillées vs μ, encaissés,
  λ Poisson, `P(Over/Under 1,5)`, cote juste, Kelly ¼, badge échantillon < 8 matchs ;
- bouton **＋ Journal** (stocké sur l'appareil, export CSV/JSON) ;
- alertes intégrées : deux équipes identiques refusées, échantillon faible signalé.

## Automatisation

- **Données** : même collecteur que GoalRadar ([`update-goalradar-data.yml`](../.github/workflows/update-goalradar-data.yml),
  toutes les 6 h) — le workflow régénère aussi `goalduel/fallback.js` et publie
  `/goalduel/` sur `gh-pages` ;
- **Site** : le « Site permanent » se déclenche sur `goalduel/**` et après chaque
  collecte GoalRadar ([`deploy-matchlab-pages.yml`](../.github/workflows/deploy-matchlab-pages.yml)) ;
- **APK** : [`build-apk-goalduel.yml`](../.github/workflows/build-apk-goalduel.yml)
  (artifact `apk-goalduel`, Release `apk-goalduel-v1.0.0`, branche `apk-dist-goalduel`) ;
- l'app charge la PWA en ligne à chaque lancement → **mise à jour automatique dès
  connexion** ; repli hors-ligne embarqué (instantané 20 ligues).

## Reproduire localement

```sh
python3 scripts/update_goalradar_data.py        # données partagées
python3 scripts/build_goalduel_fallback.py      # instantané GoalDuel
node --test tests/goalduel-engine.test.mjs      # parité des verdicts + règles
python3 -m http.server 8000                     # http://localhost:8000/goalduel/
node tests/browser/goalduel-ui.cjs              # smoke test analyseur (Playwright)
```

## Limites

Identiques à GoalRadar : modèle descriptif des moyennes de la saison, non calibré,
aucune garantie de gain. L'analyse manuelle ne change pas les règles — elle te donne
seulement la main sur le duel à étudier. **Jouez responsable.**
