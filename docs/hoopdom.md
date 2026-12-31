# HoopDom — signal « domicile » NBA

**https://bilama54-a11y.github.io/Bilama54/hoopdom/** — application PWA dans
[`hoopdom/`](../hoopdom/) qui détecte le **signal « domicile »** : quand
l'équipe qui reçoit remplit les critères de l'hypothèse vérifiée dans
[`analyses/2026-12-30_hypothese-domicile-t227-rangdef.md`](../analyses/2026-12-30_hypothese-domicile-t227-rangdef.md),
elle est désignée comme **l'équipe la mieux placée pour gagner**.

## L'hypothèse et sa vérification

Hypothèse de départ : « En NBA, lorsque l'équipe qui reçoit a un total
P+PE < 227, un rang défensif < 17 et un rang défensif inférieur à celui de
l'équipe visiteuse, l'équipe qui reçoit gagne dans plus de 75 % des cas. »

Vérification sur **75 482 matchs** (1946→2025, archive FiveThirtyeight),
stats recalculées à chaque match sur la saison en cours :
**69,3 %** sur 1947-2025, **64,1 %** sur 2020-2025 — le seuil de 75 % n'est
jamais atteint. Le balayage de **864 variantes**
(`scripts/verify_hypothese_variantes.py`) montre qu'aucune combinaison
n'atteint 75 % ; la plus proche est la **variante stricte** ci-dessous,
qui ressort à **74,0 %** sur 1947-2025 (n = 9 045), 71,3 % sur 2000-2025,
70,9 % sur 2010-2025. C'est cette variante que l'application implémente
(seuil de rang défensif relevé de < 5 à < 13 sur demande : quasi même taux,
deux fois plus de matchs).

**Union (option C, sur demande)** : le profil visiteur accepte deux cas —
T visiteur < 220 (profil bas) **OU** (T visiteur ≥ 228 **ET** rang défensif
visiteur ≥ 21) (profil haut + mauvaise défense). Cette union ressort à
**73,2 %** sur 1947-2025 (n = 10 577), 70,8 % sur 2000-2025 : quasi le taux
de la variante stricte, avec davantage de matchs (notamment des signaux sur
le snapshot actuel où le profil bas seul n'en donne aucun).

## Les règles du signal (`hoopdom/engine.mjs`)

Pour chaque équipe (saison en cours) :

- **P** = points marqués par match (PF / GP) ;
- **PE** = points encaissés par match (PA / GP) ;
- **T = P + PE** (le « total ») ;
- **rang défensif** = rang de compétition sur PE croissant (1 + nombre
  d'équipes strictement meilleures ; 1- = meilleure défense), même
  convention que `hoopradar/engine.mjs`.

Le **signal est vrai** si les **4 conditions** sont réunies :

| Condition | Seuil | Constante |
|---|---|---|
| T domicile | < 227 | `T_HOME_LIMIT` |
| Rang défensif domicile | < 13 (top 12) | `DEF_RANK_LIMIT` |
| Écart de rang défensif | ≥ 8 | `MIN_RANK_GAP` |
| Profil visiteur | T < 220 **OU** (T ≥ 228 **ET** rang déf. ≥ 21) | `T_AWAY_LIMIT` / `T_AWAY_HIGH_MIN` + `AWAY_RANK_DEF_MIN` |

Quand le signal est vrai, **l'équipe la mieux placée pour gagner est le
domicile**. Sinon : **aucun signal**, pas de pick — le match ne respecte
pas la configuration.

Les comparaisons sont faites sur les **compteurs entiers** (produits
croisés), sans arrondi — même exigence que HoopRadar.

### Mode proximité (matchs à 3/4)

L'onglet **Proximité** liste les affiches des 14 prochains jours qui
remplissent **3 des 4 conditions** : le **domicile** serait le pick si la
condition manquante était remplie. Les pastilles filtrent par condition
manquante (T domicile ≥ 227, profil visiteur non rempli, rang déf. domicile
≥ 13, écart < 8), et chaque carte peut être notée au journal (marquée
« PROXIMITÉ ») pour le bilan.

## Données

`data/nba-hoopdom.json` (30 équipes : `gp`, `pf`, `pa`, `w`, `l` ; affiches :
`homeId`, `awayId`, `date`, `time` **UTC**), régénéré toutes les 6 h par
`scripts/update_hoopdom_data.py` avec la même cascade de sources que
HoopRadar (NBA officiel `stats.nba.com`/CDN, replis Basketball-Reference/ESPN —
logique réutilisée depuis `scripts/update_hoopradar_data.py`).

## Application

Onglets : **Signaux** (matchs avec signal sur les 14 prochains jours),
**Matchs** (toutes les affiches avec leur statut signal / sans signal et le
détail des 4 conditions), **Classements** (P, PE, T et rangs des 30 équipes,
tri défense/attaque/total), **Duel** (sélection manuelle des deux équipes →
même évaluation), **Journal** (local, exports JSON/CSV), **Install**
(installation PWA). Les heures affichées sont en **UTC**.

Auto-mise à jour : le service worker sert les données **réseau d'abord** et
l'app se resynchronise à chaque retour au premier plan (si l'instantané a
plus de 10 min) ; données régénérées toutes les 6 h par GitHub Actions.

## Installation & développement

```sh
python3 scripts/update_hoopdom_data.py       # collecte réelle (réseau nécessaire)
python3 scripts/build_hoopdom_fallback.py    # instantané hors-ligne
node --test tests/hoopdom-engine.test.mjs    # 12 tests (seuils et bornes du signal)
python3 -m http.server 8000                    # puis http://localhost:8000/hoopdom/
```

## Limites

- Le signal reste **sélectif** (4 conditions) : l'onglet Signaux peut être
  vide sur une fenêtre donnée — c'est normal, hors critères on ne joue pas.
  Le Duel permet toujours d'évaluer une confrontation précise.
- Le taux de 73,2 % (union) est une **moyenne historique** (1947-2025) ; sur
  la période récente il est plus faible (~70 %). Un taux de réussite ne
  signifie pas un pari rentable sans tenir compte des cotes du bookmaker.
- Les rangs sont calculés sur le snapshot de la saison en cours ; en début
  de saison (peu de matchs joués) ils sont plus bruités.
