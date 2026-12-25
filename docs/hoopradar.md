# HoopRadar — analyse NBA (P / PE / P+PE)

**https://bilama54-a11y.github.io/Bilama54/hoopradar/** — application PWA dans
[`hoopradar/`](../hoopradar/), avec son **APK Android** ([`android-hoopradar/`](../android-hoopradar/),
wrapper WebView comme les autres apps du dépôt). Elle applique la configuration
des deux captures manuscrites (Spurs/Nets et Bulls/Heat) aux 30 équipes NBA :
détection automatique des affiches à venir, classements offensif/défensif,
sélection manuelle de deux équipes (« Duel »), journal local exportable, et
**mise à jour automatique dès la connexion** (service worker réseau d'abord +
données régénérées toutes les 6 h par GitHub Actions).

## La configuration (transcription des captures)

Pour chaque équipe, sur la saison en cours :

- **P** = points marqués par match ;
- **PE** = points encaissés par match ;
- **T = P + PE** (le « total ») ;
- **moyenne NBA** = moyenne des T des 30 équipes ;
- rangs : **(x+)** = rang d'attaque (P décroissant, 1+ = meilleure attaque),
  **(x-)** = rang de défense (PE croissant, 1- = moins de points encaissés).

### Capture 1 — cas défensif (Spurs / Nets)

> Spurs : P = 115,6 (6+), PE = 105,7 (2-), T = 221,3 ·
> Nets : P = 109,8 (23+), PE = 114,2 (20-), T = 224,0 ·
> « Spurs et Nets sont < moyenne NBA… plutôt à vocation défensive… dans ce cas
> de figure on joue **Victoire pour l'équipe ayant le plus petit total et le
> rang le plus petit** » → ici les **Spurs** (221,3).

### Capture 2 — cas Over (Bulls / Heat)

> Bulls : P = 115,9 (5+), PE = 118,9 (29-), T = 234,8 ·
> Heat : P = 118,5 (1+), PE = 116,8 (24-), T = 234,8 (somme recopiée ; 235,3 au calcul) ·
> « si les 2 équipes ont une somme P+PE > moyenne NBA et un **rang < 16**,
> alors on joue **Over** par rapport à la ligne du bookmaker ».

### Règles implémentées (`hoopradar/engine.mjs`)

- 🟢 **OVER jouable** : les deux équipes ont **T > moyenne NBA** **et** un
  **rang d'attaque < 16** (constante `ATTACK_RANK_LIMIT = 16`, borne stricte).
  L'app affiche en plus un **total projeté indicatif** (moyenne des attaques et
  défenses croisées) pour comparer à la ligne du bookmaker — elle ne décide rien.
- 🔵 **VICTOIRE jouable** : les deux équipes ont **T < moyenne NBA**
  (vocation défensive) → victoire de l'équipe au **plus petit total**
  (comparaison exacte des fractions PF+PA/GP ; égalité parfaite → non jouable).
- ⏸ **NON JOUABLE** : tout le reste (totaux mixtes, total égal à la moyenne,
  rang d'attaque ≥ 16 dans le cas Over, égalité des totaux). *Tout match qui ne
  respecte pas cette configuration est déclaré non jouable.*

Les comparaisons sont faites sur les **compteurs entiers** (Σ points / matchs
joués, produits croisés), sans arrondi — même exigence que GoalRadar. Les deux
exemples des captures sont verrouillés par des tests
(`tests/hoopradar-engine.test.mjs`, 15 tests) : rangs annotés reproduits à
l'identique (Spurs 6+/2-, Nets 23+/20-, Bulls 5+/29-, Heat 1+/24-) et verdicts
correspondants.

> **Interprétation du « rang < 16 »** : dans la capture Bulls/Heat, les annotations
> « (5+) < 16 » et « (1+) < 16 » désignent les **rangs d'attaque**, c'est donc le
> rang d'attaque qui doit être < 16. La « vocation » affichée (offensive/défensive)
> est déduite du total T comparé à la moyenne NBA. Si une autre lecture est
> souhaitée, il suffit d'ajuster `ATTACK_RANK_LIMIT` / les conditions dans
> `engine.mjs` — les tests des captures protègent les deux exemples.

## Données

`data/nba-hoopradar.json` (30 équipes : `gp`, `pf`, `pa`, `w`, `l` ; affiches :
`homeId`, `awayId`, `date`, `time` **UTC**), régénéré toutes les 6 h par
`scripts/update_hoopradar_data.py` avec une cascade de sources :

1. **officiel NBA** : `stats.nba.com` (`LeagueDashTeamStats` Base + Opponent)
   pour les équipes, CDN `cdn.nba.com` (`scheduleLeagueV2.json`) pour les affiches ;
2. replis : Basketball-Reference (classement PS/G · PA/G et calendriers par mois,
   heures ET → UTC), puis API publique ESPN (scoreboard) pour les affiches.

Si toutes les sources échouent, le fichier précédent est conservé. L'instantané
initial (25/12/2026) vient de Basketball-Reference, dont les chiffres PS/G et
PA/G correspondent exactement à ceux des captures (source NBA.com).

## Application

Onglets : **Signaux** (matchs jouables des 14 prochains jours, filtres
Over/Victoire/tous, échantillons solides ≥ 8 matchs), **Matchs** (toutes les
affiches à venir avec leur verdict), **Classements** (P, PE, T et rangs des
30 équipes, tri attaque/défense/total), **Duel** (sélection manuelle des deux
équipes → même verdict), **Journal** (local, exports JSON/CSV), **Install**
(installation PWA). Les heures affichées sont en **UTC**.

Auto-mise à jour : le service worker sert les données **réseau d'abord** et
l'app se resynchronise à chaque retour au premier plan (si l'instantané a plus
de 10 min) ; l'APK recharge la PWA en ligne à chaque lancement, avec repli sur
l'app embarquée hors ligne.

## Installation & développement

```sh
python3 scripts/update_hoopradar_data.py       # collecte réelle (réseau nécessaire)
python3 scripts/build_hoopradar_fallback.py    # instantané hors-ligne
node --test tests/hoopradar-engine.test.mjs    # 15 tests (dont les captures)
python3 -m http.server 8000                    # puis http://localhost:8000/hoopradar/
```

- **PWA** : `https://bilama54-a11y.github.io/Bilama54/hoopradar/` (après merge sur `main`,
  le workflow `update-hoopradar-data.yml` publie toutes les 6 h sur `gh-pages`, et le workflow
  central « Site permanent » — qui reconstruit l'artefact GitHub Pages — est déclenché par
  le push sur `hoopradar/**` et après chaque collecte HoopRadar réussie).
- **APK** : workflow `build-apk-hoopradar.yml` → artifact du run, release
  `apk-hoopradar-v1.0.0` et branche `apk-dist-hoopradar` (téléchargement direct).
  Debug signé, comme les autres APK du dépôt.

## Limites

Modèle **descriptif** fondé sur les moyennes de saison (pas de forme récente,
pas de domicile/extérieur, pas de blessures) : il reproduit fidèlement la
configuration des captures, sans calibration prédictive. Aucune garantie de
gain — jouez responsable, réservé aux adultes.
