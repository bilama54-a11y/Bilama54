# HoopRadar 2 — même NBA, rang de l'utilisateur

**https://bilama54-a11y.github.io/Bilama54/hoopradar2/** — version comparée de
[HoopRadar](hoopradar.md) (V1), dans [`hoopradar2/`](../hoopradar2/) avec son **APK Android**
[`android-hoopradar2/`](../android-hoopradar2/). Les deux versions partagent les mêmes
données (`data/nba-hoopradar.json`, collecte officielle NBA toutes les 6 h) et les mêmes
affiches ; seule la lecture du « rang » change. La V1 reste en ligne inchangée — l'idée est
de comparer les résultats des deux lectures sur les mêmes matchs.

## La différence avec la V1 : qu'est-ce que « le rang » ?

Sur les captures manuscrites, chaque équipe est annotée avec un seul rang, porté à côté
de son total : Spurs « 221,3 **(2-)** », Rockets « 227,2 **(2+)** », 76ers « 222,7 **(14-)** ».
Ce rang est le **rang de vocation** de l'équipe :

- **offensive** (T > moyenne NBA) → rang d'attaque, noté **(x+)** ;
- **défensive** (T < moyenne NBA) → rang de défense, noté **(x-)**.

La V1 affichait à côté du total un classement ligue du total lui-même (les Spurs y sont
« (6-) », les Rockets « (22-) ») : ce n'est pas le rang des captures. La V2 affiche le rang
de vocation à côté du total, exactement comme les annotations manuscrites.

Conséquence sur les verdicts : dans le cas défensif, la capture Spurs/Nets dit « on joue la
victoire de l'équipe ayant le **plus petit total et le rang le plus petit** ». En V1, le
gagnant est le plus petit total, point. En V2, le gagnant doit cumuler **les deux** :
plus petit total **et** plus petit rang (de défense). Si les deux critères désignent deux
équipes différentes, la V2 déclare le match **non jouable**.

Exemple réel du 25/12/2026 — **Knicks / Spurs** : les Knicks ont le plus petit total
(216,5 contre 221,3) mais le rang de défense 3, quand les Spurs ont le rang 2. → V1 :
victoire Knicks. **V2 : non jouable** (discordance). C'est le type de divergence que la
parallèle des deux versions permet d'observer.

## Règles V2 (`hoopradar2/engine.mjs`)

Pour chaque équipe : **P** = points marqués/match, **PE** = points encaissés/match,
**T = P+PE**, moyenne NBA = moyenne des T des 30 équipes.

- 🟢 **OVER jouable** : les deux équipes ont **T > moyenne NBA** et un **rang < 16**
  (rang de vocation = rang d'attaque, les deux équipes étant offensives) → Over vs ligne
  du bookmaker. *Identique à la V1.*
- 🔵 **VICTOIRE jouable (défensive)** : les deux équipes ont **T < moyenne NBA** et la
  même équipe a **à la fois le plus petit total et le plus petit rang (de défense)** →
  victoire de cette équipe. Discordance → **non jouable**. *Diffère de la V1.*
- 🔵 **VICTOIRE jouable (cas mixte)** : une offensive contre une défensive → victoire de
  l'équipe au **plus grand total** si son **rang ≤ 12**, sinon non jouable.
  *Identique à la V1 (déjà fondée sur le rang de vocation).*
- Verdict exact : **OVER** / **VICTOIRE** / **NON JOUABLE**. Tout match hors configuration
  est déclaré non jouable.

Les comparaisons restent exactes sur les compteurs entiers (fractions PF+PA/GP, produits
croisés), sans arrondi. Les trois exemples des captures (Spurs/Nets concordants,
Bulls/Heat, Rockets/76ers) donnent le même verdict qu'en V1 ; le test discordant réel
(Knicks/Spurs) verrouille la divergence. `tests/hoopradar2-engine.test.mjs` : 21 tests.

## Données et application

Données strictement partagées avec la V1 (`data/nba-hoopradar.json`, instantanés
`hoopradar/fallback.js` et `hoopradar2/fallback.js` régénérés par le même workflow de
collecte toutes les 6 h). Interface identique (Signaux / Matchs / Classements / Duel /
Journal / Install), heures en UTC, stockage local distinct (`hr2_*`) pour ne pas mélanger
les journaux des deux versions.

## Installation & développement

```sh
python3 scripts/build_hoopradar2_fallback.py
node --test tests/hoopradar2-engine.test.mjs     # 21 tests
python3 -m http.server 8000                      # puis http://localhost:8000/hoopradar2/
```

- **PWA** : `https://bilama54-a11y.github.io/Bilama54/hoopradar2/` (publiée par
  `update-hoopradar-data.yml` sur `gh-pages`, reconstruite par le workflow central
  « Site permanent »).
- **APK** : workflow `build-apk-hoopradar2.yml` → artifact du run, release
  `apk-hoopradar2-v1.0.0`, branche `apk-dist-hoopradar2`. Debug signé, comme les autres
  APK du dépôt — application distincte de la V1, installable en parallèle.

## Limites

Modèle **descriptif** fondé sur les moyennes de saison, reprenant fidèlement la lecture
« rang de vocation » des captures. Aucune calibration prédictive, aucune garantie de gain —
jouez responsable, réservé aux adultes.
