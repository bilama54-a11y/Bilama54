# MatchLab — scanner attaque–défense v2

Page : `matchlab/similarity.html`, accessible depuis **Scanner attaque–défense** dans MatchLab.
L’URL historique est conservée, mais **le modèle de similarité ≥ 85 % a été remplacé**.
Aucune note, possession, forme, cote, cage inviolée ou confrontation n’entre dans le filtre.

## Les trois conditions de l’utilisateur

A est l’équipe qui encaisse le moins ; B est son adversaire. Sur le classement global de la
même saison et du même championnat (domicile + extérieur) :

- attaque = buts marqués / matchs joués ;
- défense = buts encaissés / matchs joués ;
- **μ = Σ buts marqués de toutes les équipes / Σ matchs joués de toutes les équipes**.

Il s’agit de la moyenne **par équipe et par match**, pas du total par rencontre. La somme des
MJ compte deux participations par rencontre. Ne pas faire une moyenne non pondérée des
moyennes d’équipes qui ont joué des nombres de matchs différents.

Une affiche est **Conforme** si et seulement si :

1. **Défense A > μ** ;
2. **Attaque B ≥ défense A** ;
3. **μ < attaque A < attaque B**.

Les égalités échouent pour `>`/`<`, mais sont admises pour `≥`. Aucune marge, note de
ressemblance ou probabilité n’est ajoutée. Les comparaisons des classements utilisent les
produits croisés des compteurs entiers, sans arrondir les moyennes. Affichage à trois décimales.
En cas de défenses égales, les deux équipes sont des minima : les deux affectations sont testées.
Cela n’ajoute pas une condition de défense strictement différente. Aucune taille minimale
d’échantillon sportif n’est imposée ; MJ = 0 rend cependant la moyenne indéfinie.

## Référence historique

Capture Toulouse–Rennes, Ligue 1, saison affichée 2026/2027 :

| Équipe | Attaque | Défense |
|---|---:|---:|
| Toulouse | 1,5 | 1,5 |
| Rennes | 2,0 | 2,1 |

A = Toulouse, B = Rennes. La configuration n’est complètement vérifiable que si **μ < 1,5**.
La capture ne donne ni μ ni la période exacte des moyennes. Ne pas affirmer une validation
complète par rapport au championnat. Le résultat 3–2 est déclaré par l’utilisateur, pas
vérifié indépendamment et exclu du calcul. Un seul exemple ne valide pas une prédiction.
Les anciens classements de similarité des captures ne sont pas les verdicts de ce modèle.

## Collecte automatique

```sh
python3 scripts/update_matchlab_goals.py --require-data
python3 scripts/serve_matchlab.py --port 8000
```

Ouvrir `/similarity.html` sur le serveur local. Le collecteur Python standard écrit
`.cache/matchlab-goals/goals.json`, ignoré par Git. Le serveur le sert sur `/data/goals.json`
après liste blanche des champs. Le fichier versionné `matchlab/data/goals.json` est
volontairement vide de données sportives, avec les dix ligues marquées indisponibles :
aucun jeu de test ou jeu de démonstration n’est publié comme un relevé réel.

### Sources et périmètre

| Source | Accès | Adaptateurs |
|---|---|---|
| OpenLigaDB | Sans clé, communautaire | Premier League et Bundesliga |
| Football-Data.org | `FOOTBALL_DATA_TOKEN`, accès saison/compétition selon offre | Angleterre, Espagne, Italie, Allemagne, France, Portugal, Pays-Bas |
| API-Football / API-Sports | `API_FOOTBALL_KEY`, forfait/quota/saison à vérifier | Les sept précédents + Belgique, Turquie, Grèce |

Ordre par championnat : API-Football si configuré, Football-Data.org si configuré et pris en
charge, puis OpenLigaDB si disponible. Aucun mélange des classements et calendriers entre
fournisseurs au sein d’une ligue. Aucun scraping HTML, CSV Football-Data.co.uk, miroir non
licencié ou reprise du fichier Top10 existant. Les collecteurs/journaux des autres apps ne
changent pas. La couverture des **dix ligues gratuites sans clé n’est pas promise**.

Le collecteur utilise les endpoints standings + fixtures (API-Football), standings + matches
(Football-Data.org) ou getbltable + getmatchdata (OpenLigaDB). Les classements sont la base
du calcul ; les scores du calendrier servent uniquement à vérifier leur concordance. Les
réponses paginées incomplètes, les groupes/phases non globaux, les saisons différentes,
les doublons et les compteurs impossibles sont rejetés. Tous les MJ/BM/BE sont contrôlés
contre les résultats terminés du même calendrier. Une réponse partielle n’est pas zéro.

Les requêtes à clé de chaque fournisseur sont espacées d’au moins 6,5 secondes. Sans clé, seulement
quatre appels OpenLigaDB par collecte. Avec API-Football, normalement vingt appels pour dix
ligues avant éventuels replis. Ces nombres ne garantissent pas le quota ni le droit d’accès.
Les endpoints à clé sont testés par réponses simulées ; un test authentifié réel nécessite
un secret configuré, jamais un envoi de clé dans la conversation.

### Droits et attribution

- OpenLigaDB : [source](https://www.openligadb.de/), [ODbL 1.0](https://www.openligadb.de/lizenz).
  L’attribution est affichée par ligue et conservée dans le fichier ; les données dérivées
  OpenLigaDB restent soumises à ODbL 1.0 et à ses obligations applicables.
- Football-Data.org : « Football data provided by the Football-Data.org API » ;
  [conditions](https://www.football-data.org/terms).
- API-Football / API-Sports : [conditions](https://www.api-football.com/terms).
  Vérifier le droit de publication/redistribution et l’offre avant d’activer une clé sur un site public.

Aucune permission de republication n’est déduite de la simple présence d’une clé. En cas de
résiliation d’une source ou de retrait des droits, supprimer son cache de collecte et republier
sans sa clé, conformément à ses conditions. Les secrets restent dans les variables du serveur
ou les secrets GitHub Actions, jamais dans le navigateur, les URLs de requête, les journaux
publics, les commits ou le JSON publié.

## Publication et fraîcheur

Le workflow `deploy-matchlab-pages.yml` collecte ce fichier en plus du fichier gratuit existant.
Il passe `--goals-data .cache/matchlab-goals/goals.json` au constructeur Pages. Le site déjà
publié et ses autres applications sont préservés. Planification toutes les six heures environ,
pas une promesse temps réel. Les secrets optionnels se configurent dans les secrets Actions du
dépôt, pas dans le code ou la conversation. La publication passe uniquement par `main`.

**Actualiser**, le retour en ligne et la relecture périodique (15 minutes) chargent le dernier
fichier publié ; ils ne déclenchent pas un appel distant par visiteur. Les dates des relevés
par ligue sont conservées. Une collecte qui échoue conserve éventuellement un ancien relevé
avec sa date originale et son statut `cached`, mais ne le valide pas pour de nouvelles sélections.

Les verdicts sont suspendus si les données sont incohérentes, incomplètes, futures ou vieilles
de plus de 48 h, si un résultat est en cours/manquant, ou si le calendrier indique qu’un match
intermédiaire a commencé depuis le relevé. Cette dernière vérification porte sur la ligue entière :
une rencontre d’autres équipes peut modifier μ. Le navigateur réévalue le temps chaque minute.
Il faut alors attendre une nouvelle collecte centrale. Le classement actuel n’autorise aucun
backtest d’une affiche passée. Les filtres et les heures des affiches sont en UTC.

Ces contrôles sont des contrôles de **qualité de données**, pas de nouvelles conditions
sportives. La cohérence interne ne certifie ni l’exhaustivité externe ni la fraîcheur éditoriale
d’un fournisseur. Les rencontres à plus de 14 jours ne sont pas publiées par ce collecteur.

## Calcul personnel et import local

Le calculateur manuel accepte quatre moyennes et μ. Il est clairement descriptif et ne
prétend pas authentifier un match futur ou la fraîcheur d’une capture.

L’import JSON v2 attend une structure :

```json
{
  "schemaVersion": 2,
  "model": "attack-defense",
  "updatedAt": null,
  "leagues": [{
    "id": "fra.1",
    "season": "2026-2027",
    "sourceId": "personal",
    "collectedAt": null,
    "status": "ready",
    "complete": false,
    "basis": "season-total",
    "issues": [],
    "standings": [{"id": "equipe-1", "name": "", "played": null, "gf": null, "ga": null}],
    "fixtures": [{"id": "match-1", "homeId": "equipe-1", "awayId": "equipe-2", "kickoff": null, "status": "NS"}]
  }]
}
```

Ce modèle vide est **non classable**, pas une simulation. Ajouter **toutes** les équipes du
classement et les affiches, remplir la date ISO UTC du relevé et celles des rencontres, puis
déclarer `complete: true` uniquement pour un classement réellement complet. Les identifiants
relient calendrier et classement sans correspondance approximative des noms. Une importation
ne certifie pas cette complétude et est toujours réétiquetée « personnel non authentifié ».
2 Mo, dix ligues et mille rencontres par ligue maximum ; lecture locale, sans stockage
persistant ni envoi des fichiers. L’ancien format de similarité v1 est refusé explicitement.

## Tests

```sh
node --test tests/matchlab-*.test.mjs
python3 -m unittest discover -s tests -p 'test_matchlab*.py'
npm ci --ignore-scripts --prefix tests/browser
node tests/browser/similarity.cjs
MATCHLAB_PORTABLE_CHROMIUM=1 npm test --prefix tests/browser
```

Tests de μ pondérée, des trois relations et des frontières exactes, des orientations/égalités,
des sources et saisons, de la fraîcheur et des résultats intermédiaires, des normalisations,
du repli et de l’absence de secrets. Tests navigateur avec réponses de test séparées : formulaire,
filtres, état vide, import, pannes, injection HTML, mobile/ordinateur, axe et erreurs JavaScript.
Le job réseau `free-source-check` exige en plus une collecte réelle sans clé et publie une notice
avec la couverture effective. Aucun test technique n’est une validation de performance prédictive.
