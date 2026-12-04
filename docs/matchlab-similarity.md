# Référence Toulouse–Rennes : recherche de configurations ≥ 85 %

Accès depuis MatchLab : **Référence 3–2 · similarité ≥ 85 %**, ou `matchlab/similarity.html`.
Le constructeur Pages inclut cette page après fusion et déploiement ; les modifications locales
ne signifient pas que le site public est déjà actualisé.

## Mémoire durable

`matchlab/similarity.mjs` conserve la référence `toulouse-rennes-3-2-v1`, transcrite le
4 décembre 2026 depuis `Screenshot_20261204-230115.png` :

| Indicateur | Toulouse (colonne gauche) | Rennes (colonne droite) |
|---|---:|---:|
| Note FotMob | 6,89 | 6,88 |
| Buts marqués / match | 1,5 | 2,0 |
| Buts encaissés / match | 1,5 | 2,1 |
| Possession moyenne | 49,2 % | 52,2 % |
| Cages inviolées (nombre) | 2 | 2 |
| Forme de gauche à droite (W victoire / D nul / L défaite) | L W D W L | D L D L L |

H2H : **12 / 6 / 13**, total **31**. Compétition affichée : Ligue 1 2026/2027.
Résultat **3–2 déclaré par l’utilisateur**, pas vérifié indépendamment et absent des critères.
Date du match, orientation domicile/extérieur, nombre de rencontres et fenêtre des moyennes
ne sont pas établis par la capture. Ne pas mélanger cette référence avec les statistiques
après-match 3–2 déjà présentes dans la démonstration de MatchLab.

## Périmètre de travail

Dix premières divisions : Angleterre, Espagne, Italie, Allemagne, France, Portugal, Pays-Bas,
Belgique, Turquie et Grèce. C’est une convention explicite, pas un classement UEFA certifié.
Le registre `leagues` peut être modifié après confirmation du périmètre souhaité.
Aucun fournisseur offrant tous les indicateurs sur les dix ligues n’est actuellement branché
sur ce scanner. Il n’annonce donc pas de sélections réelles sans relevés fournis.

## Utilisation

1. Saisir une affiche future et ses indicateurs pré-match dans le formulaire, ou importer un
   tableau JSON de relevés autorisés (2 Mo / 2 000 affiches maximum).
2. Dates/heures en UTC, statut `NS`, source non vide et relevé datant de moins de 48 h.
3. Déclarer la comparabilité des bases : même type de moyennes, compétition, période,
   note FotMob, nombre de cages inviolées et ordre de forme. Comme la fenêtre de la référence
   reste inconnue, cette déclaration ne peut pas être une certification objective.
4. Lire les critères et leur disponibilité. Un seul critère manquant empêche toute sélection,
   même si les autres sont très ressemblants. Une donnée absente n’est jamais zéro.

L’import JSON est lu dans le navigateur, sans réseau ni stockage persistant. Le modèle vide
se télécharge dans la page. Format d’un élément :

```json
{
  "leagueId": "fra.1",
  "home": "",
  "away": "",
  "kickoff": "",
  "collectedAt": "",
  "source": "",
  "status": "NS",
  "comparableBasisConfirmed": false,
  "stats": {
    "rating": [null, null],
    "goalsFor": [null, null],
    "goalsAgainst": [null, null],
    "possession": [null, null],
    "cleanSheets": [null, null]
  },
  "form": [[], []],
  "h2h": [null, null, null]
}
```

Les paires sont domicile/extérieur. H2H = victoires domicile / nuls / victoires extérieur.
Chaque série de forme contient cinq chaînes `W`, `D` ou `L` dans l’ordre comparable à la
capture. Dates ISO UTC, par exemple au format `AAAA-MM-JJTHH:mm:ssZ`. Le fichier contient
un **tableau** de ces objets. Le modèle vide est volontairement non classable.

## Score exploratoire v1

| Critère | Poids | Tolérance d’écart pour une similarité nulle |
|---|---:|---:|
| Buts marqués | 25 % | 2 buts / match |
| Buts encaissés | 25 % | 2 buts / match |
| Note FotMob | 10 % | 1 point |
| Possession | 10 % | 20 points de pourcentage |
| Cages inviolées | 10 % | 5 cages |
| Forme | 10 % | Résultats identiques position par position |
| H2H | 10 % | Distance entre proportions V/N/V |

Pour les nombres : `max(0, 1 − |candidat − référence| / tolérance)`, moyenné sur les deux
équipes, multiplié par le poids. Forme : part d’égalités sur dix positions. H2H :
`1 − somme(|part_candidat − part_référence|) / 2`. Les deux orientations sont comparées,
la meilleure est indiquée ; formes et H2H sont réorientés ensemble. Aucune recherche de
ressemblance sur le résultat final. Pas de renormalisation sur les indicateurs disponibles.
Seuil **≥ 85 sans arrondi préalable**. Tous les critères et contrôles sont nécessaires.

Les pondérations/tolérances sont des choix initiaux non calibrés. Le relevé et sa date sont
déclaratifs, non authentifiés. Modifier sa date ne rend pas les statistiques fraîches. Aucune
probabilité de 3–2, de BTTS ou d’Over n’est déduite du score. Un cas sélectionné après son
résultat n’établit pas une relation prédictive ; il faudra un échantillon pré-match indépendant.
Aucun changement aux projections Poisson, aux collecteurs et aux journaux existants.

## Tests

```sh
node --test tests/matchlab-*.test.mjs
python3 -m unittest discover -s tests -p 'test_matchlab_*.py'
# Serveur déjà démarré sur le port 8000 :
npm ci --ignore-scripts --prefix tests/browser
node tests/browser/similarity.cjs
```

Tests du seuil exact, orientation, référence, poids, absences/invalides, fraîcheur, matchs
commencés, périmètre, tri et limites. Navigateur : formulaire et import, protection HTML,
mobile/ordinateur, axe et erreurs JavaScript. Le constructeur Pages teste la présence des
nouveaux fichiers publics. Ces tests techniques ne valident pas la méthode prédictive.
