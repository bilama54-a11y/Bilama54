# MatchLab — Analyse football pré-match

Application ajoutée dans `matchlab/`, indépendante des applications PL, UCL, H2H et Top10. Elle ne modifie ni leurs données, ni leurs journaux, ni leurs publications.

## Accès permanent

**https://bilama54-a11y.github.io/Bilama54/matchlab/** — adresse publique conservée,
publiée par `deploy-matchlab-pages.yml` après fusion sur `main`.

La publication utilise un artifact GitHub Pages, pas le serveur temporaire d’Arena. La construction
lit une archive de `gh-pages`, conserve la page d’accueil et toutes les applications existantes,
puis ajoute seulement les fichiers publics de `matchlab/`. Elle ne pousse sur aucune autre branche.
Les collecteurs existants continuent à mettre à jour leurs fichiers sur `gh-pages` ; leur réussite
déclenche une nouvelle publication complète pour conserver leurs dernières données.

Le dépôt doit utiliser la source Pages **GitHub Actions** et autoriser `main` à déployer dans
l’environnement `github-pages`. Le workflow n’exécute pas les fichiers de l’archive téléchargée.
Les publications Pages sont sérialisées pour éviter les déploiements concurrents.
Si la source est encore configurée sur `gh-pages` (publication historique), le workflow prépare
l’artifact mais suspend le déploiement sans toucher au site existant. Son résumé indique les
réglages à effectuer. La connexion Arena ne dispose pas nécessairement du droit de les modifier.

## Scanner attaque–défense (v2)

La page **`similarity.html`**, liée dans MatchLab, applique maintenant uniquement les trois
relations attaque–défense définies par l’utilisateur, calculées sur les classements complets.
**L’ancien score de similarité ≥ 85 % a été supprimé de ce scanner.** Collecte centralisée des
classements/calendriers (couverture dépendante des sources et clés), calculateur personnel et
import privé JSON v2. Aucune modification du modèle probabiliste, des journaux ou des imports
CSV de l’application principale. Voir [le modèle, les sources et les limites](matchlab-similarity.md).

## Démarrer

Python 3.10+ suffit ; aucune dépendance Python externe :

```sh
python3 scripts/serve_matchlab.py --port 8000
```

Ouvrir `http://localhost:8000`. Le serveur écoute sur `0.0.0.0`, accepte le domaine de prévisualisation et sert seulement le dossier `matchlab/`. Aucun appel navigateur à `localhost` n’est codé en dur : les requêtes API sont relatives à l’origine du site (`/api/…`).

Le mode par défaut est **Données gratuites réelles**. Le fichier versionné `matchlab/data/free.json`
est volontairement vide : aucune simulation n’y est déguisée. La collecte réelle l’alimente lors de
la publication. La démonstration est disponible séparément dans le sélecteur Source.

## Import personnel CSV, sans abonnement

Depuis la page Analyse, cliquer sur **Importer mes CSV gratuitement**, puis choisir de 1 à 7 CSV
de la même saison : F1 (Ligue 1), E0 (Premier League), SP1 (LaLiga), I1 (Serie A),
D1 (Bundesliga), P1 (Primeira Liga) et N1 (Eredivisie). Une nouvelle sélection remplace
le lot précédent : sélectionner ensemble tous les fichiers à utiliser. Le mode **Mes fichiers CSV · privé**
est également accessible dans le sélecteur Source. Pas de compte, clé ou service de conversion.

- Lecture locale avec `File.text()`, sans envoi réseau, backend, stockage persistant ou publication.
  Recharger la page ou fermer l’onglet retire les fichiers de la mémoire : il faut les sélectionner
  de nouveau. Le bouton Retirer les fichiers efface le jeu de données local, pas le journal.
- Les CSV de l’utilisateur ne sont jamais copiés dans `matchlab/data/`, versionnés, envoyés en CI,
  intégrés à l’artifact Pages ou mélangés avec les données OpenLigaDB / Football-Data.org.
- Le journal et les exports sont des actions volontaires distinctes : ils peuvent conserver des
  noms d’équipes, moyennes et historiques importés. Ils restent sous la responsabilité de
  l’utilisateur et doivent être gardés pour son usage personnel. Le mode privé n’accorde aucune
  autorisation de redistribution : respecter les conditions du fournisseur, notamment les
  restrictions Football-Data.co.uk sur les produits commerciaux, certains usages automatisés/IA
  et la republication. Aucune permission générale n’est déduite du téléchargement manuel.

### Contenu et contrôles

Le parseur prend en charge UTF-8/BOM, virgule ou point-virgule, CRLF et guillemets CSV, avec une
limite de sept fichiers de 2 Mo chacun et 20 000 lignes chacun. En-têtes uniques, dates réelles
JJ/MM/AAAA, division F1/E0/SP1/I1/D1/P1/N1, équipes distinctes, scores finaux entiers de 0 à 20, cohérence FTR si
présent. Les scores absents ne deviennent pas zéro ; un conflit de doublons ou un mélange de
saisons annule l’import entier. Les doublons identiques sont ignorés. Aucun HTML ou code issu
ultérieurement des cellules n’est exécuté ; les noms sont échappés à l’affichage. Un CSV mal formé
ne remplace pas le dernier import valide. Les noms de championnats viennent du même registre
que le parseur. Les historiques et moyennes sont strictement séparés par championnat, même
si deux équipes ont le même nom dans différents CSV. Les options Portugal/Pays-Bas du filtre
général sont réservées au mode CSV : elles n’activent aucun nouveau collecteur automatique.

Les colonnes HxG/AxG, HS/AS, HST/AST, HF/AF, HC/AC, HY/AY et HR/AR alimentent respectivement
xG, tirs, tirs cadrés, fautes, corners, jaunes et rouges. Une valeur statistique absente ou invalide
reste N/D et son absence est comptée. Les autres colonnes (dont les cotes) sont ignorées. Les
statistiques d’un match terminé sont affichées comme telles, sans recommandations.

Pour une affiche future, sélectionner le championnat et deux équipes, saisir le coup d’envoi
**en UTC**, vérifier le calendrier et l’absence de résultats récents manquants, puis confirmer.
Cette affiche est une saisie personnelle, non authentifiée par un fournisseur. Les moyennes de
chaque indicateur portent sur les dix derniers matchs valides connus de l’équipe, avec `n` propre
à chaque indicateur ; les valeurs de l’équipe à l’extérieur sont correctement réorientées.
Les xG restent descriptifs : **le modèle des 12 marchés utilise toujours uniquement les buts**.

L’heure et le fuseau du CSV ne sont pas vérifiés ; les dates sont donc traitées à la journée et
les heures ignorées, sans leur attribuer artificiellement le fuseau UTC. L’historique d’une affiche
exclut les résultats d’aujourd’hui UTC et les résultats postérieurs. Si une équipe a un résultat
daté d’aujourd’hui, l’étude est suspendue jusqu’au lendemain UTC. Une date passée, un horizon
supérieur à 14 jours, une saison différente, une confirmation absente, moins de six matchs par
équipe, un dernier résultat absent ou vieux de plus de 14 jours, ou un import vieux de plus de
48 h bloquent les projections. **Réimporter un vieux fichier ne prouve pas son actualité.** Même
confirmée, l’exhaustivité de l’historique n’est pas vérifiée automatiquement. Ces contrôles ne
valident ni les données de la source ni la fiabilité prédictive du modèle.

### Vérification avec les fichiers transmis le 4 décembre 2026

Test local, fichiers non incorporés au dépôt : F1.csv contient 108 matchs / 18 équipes, du
21 août au 29 novembre 2026 ; E0.csv contient 130 matchs / 20 équipes, du 21 août au
3 décembre 2026. Les sept paires d’indicateurs ci-dessus sont toutes renseignées et valides
sur les 238 lignes. Aucun doublon détecté. Il s’agit d’une validation de structure et de présence,
pas d’une certification des chiffres ou de l’exhaustivité des résultats.

### Extension aux sept championnats

Les sept fichiers transmis ont été lus ensemble localement le 4 décembre 2026 : **841 matchs**,
zéro doublon et zéro valeur absente/invalide parmi les sept paires d’indicateurs prises en charge.
Répartition : F1 108, E0 130, SP1 141, I1 130, D1 99, P1 107 et N1 126. Les derniers résultats
sont datés respectivement des 29 novembre, 3 décembre, 2 décembre, 30 novembre, 29 novembre,
30 novembre et 29 novembre. Les données brutes ne font pas partie du dépôt. Les tests techniques
de calcul par championnat ne certifient pas les chiffres source, l’exhaustivité du lot ou les pronostics.

## Collecte gratuite sans serveur permanent

```sh
python3 scripts/update_matchlab_free.py --require-data
python3 scripts/serve_matchlab.py --port 8000
```

Le serveur local lit `.cache/matchlab-free/free.json`, après suppression des champs internes.
Le constructeur Pages publie ce même sous-ensemble via `--free-data`. La collecte est centralisée,
pas répétée pour chaque visiteur. Deux appels par collecte sans clé. Aucun appel fournisseur
n’est exécuté par le navigateur. **Actualiser** relit le dernier fichier déjà publié, sans forcer
une nouvelle collecte distante. Filtres de date et de championnat locaux, dates en UTC.

### Sources et qualité vérifiées le 4 décembre 2026

- **OpenLigaDB**, sans clé : adaptateur Bundesliga (`bl1`) et Premier League (`pl`). Calendrier,
  scores à 90 minutes, historiques par équipe. Source communautaire sans garantie éditoriale,
  de disponibilité ou d’exhaustivité. Les réponses réelles de saison ont été consultées ; le test
  réseau du workflow permet de vérifier l’exécution complète depuis GitHub Actions.
  [API](https://api.openligadb.de/index.html), [licence](https://www.openligadb.de/lizenz),
  [conditions](https://www.openligadb.de/nutzungsbedingungen).
- **Football-Data.org**, optionnel : compte gratuit et secret Actions `FOOTBALL_DATA_TOKEN`.
  Offre annoncée : 12 compétitions, 10 appels/minute, scores différés. L’adaptateur couvre
  Ligue 1, PL, LaLiga, Serie A, Bundesliga et Champions League selon l’accès effectif de la clé.
  Pas de test authentifié sans clé. [Offre](https://www.football-data.org/pricing),
  [couverture](https://www.football-data.org/coverage), [conditions](https://www.football-data.org/about).
  Attribution : « Football data provided by the Football-Data.org API ». Les conditions du fournisseur
  s’appliquent, notamment à la conservation après résiliation : retirer cette source du cache et
  republier sans clé si le compte est résilié.
- Les autres pistes ne servent **pas** à alimenter automatiquement cette version : StatsBomb
  propose des compétitions historiques sélectionnées, pas un calendrier actuel complet ;
  Football-Data.co.uk impose des restrictions d’usage automatisé ; TheSportsDB a des limites de
  résultats ; la fraîcheur des dépôts communautaires Openfootball n’est pas garantie.

Les sous-ensembles OpenLigaDB publiés dans `free.json` (y compris les historiques transformés)
sont mis à disposition sous **ODbL 1.0**, avec attribution et lien dans `sources.openligadb`.
La même licence s’applique à leurs adaptations publiques ; elle ne concède pas de droits sur les
logos, qui ne sont pas repris. Les autres sources conservent leurs conditions propres. Le code
applicatif n’est pas présenté comme une base de données sous ODbL.

### Résultat du test réel de référence

Le [run GitHub Actions 47423375578](https://github.com/bilama54-a11y/Bilama54/actions/runs/47423375578)
a réussi le **4 décembre 2026 à 20:55 UTC**, sans aucune clé : **40 affiches réelles**, dont
**38 non bloquées** par les contrôles du modèle. Détail : PL 21 affiches / 20 analysables,
Bundesliga 19 / 18. Derniers résultats connus : PL 3 décembre, Bundesliga 29 novembre.
Ces nombres décrivent cet instantané, pas une promesse de couverture future ni un taux de réussite.
Football-Data.org n’a pas été testé avec authentification. Les 14 tests Node, 26 tests Python et
le navigateur (5 largeurs, axe sans violation) ont également réussi ; le site composé a été testé
sous le préfixe `/matchlab/` en préservant l’archive réelle des applications déjà publiées.

### Automatisation, sécurité et pannes

`deploy-matchlab-pages.yml` tente une collecte toutes les 6 heures (`43 */6 * * *`), à chaque
déploiement et après les collecteurs existants. Les schedules Actions peuvent être retardés ou
désactivés après inactivité du dépôt. Le JSON interne est conservé dans le cache Actions pour
restaurer les ligues si le fournisseur est en panne. L’horodatage **par ligue et par match** n’est
jamais remis à neuf lors d’une restauration ; `updatedAt` du fichier ne signifie pas que toutes
les sources ont réussi. L’interface et le modèle utilisent `collectedAt` du match. Le cache Actions
est un secours, pas un stockage garanti : sans cache exploitable, un état indisponible explicite
est publié, jamais une démo à la place. La liste publique exclut les bundles internes de matchs.

La clé facultative est lue uniquement dans l’environnement de l’étape de collecte, jamais incluse
dans les logs, le cache, le code client ou le JSON. Définir le secret depuis les réglages Actions
du dépôt, sans communiquer sa valeur à l’agent. Les appels Football-Data.org sont espacés d’au
moins 6,5 secondes. Les erreurs publiques sont fixes et ne contiennent pas de réponse brute.

Les historiques comprennent jusqu’à 10 résultats FT, avant le match **et** la collecte, de la même
saison et de la même compétition. Pas de mélange de fournisseurs dans une ligue. Moins de 6
résultats par équipe, ligne source invalide, score non vérifié, match passé sans résultat depuis
plus de 3 heures, dernier résultat vieux de plus de 30 jours ou collecte vieille de plus de 48 heures
bloquent les projections. Un coup d’envoi incertain reste TBD. Les matchs terminés restent
consultables sans recommandations. Les 12 marchés utilisent les buts historiques uniquement.
**xG, tirs, possession, passes, duels et cotes ne sont pas collectés gratuitement ici** et restent N/D.

Les pushs sur une branche de travail testent aussi réellement les sources sans clé. Pour relancer : lancer manuellement le workflow **MatchLab — tests**.
Le job `free-source-check` échoue si aucune ligue ne peut être actualisée et conserve son JSON
public 3 jours comme artifact. Le nombre de projections non bloquées est rapporté distinctement
du nombre d’affiches ; une réponse réseau 200 ne garantit pas un historique exploitable.

### Option avancée : collecte API-Football avec serveur personnel

Sur un hébergement ayant accès à `https://v3.football.api-sports.io`, définir **côté serveur** la variable `API_FOOTBALL_KEY`, puis redémarrer le serveur. Ne pas saisir cette clé dans une conversation, un fichier versionné ou le navigateur. Utiliser le gestionnaire de secrets de l’hébergeur, ou une saisie locale masquée :

```sh
read -r -s -p 'Clé API-Football : ' API_FOOTBALL_KEY; echo
export API_FOOTBALL_KEY
python3 scripts/serve_matchlab.py --port 8000
```

Dans l’interface, choisir **API-Football**, un championnat et une date UTC. Championnats pris en charge : Ligue 1, Premier League, LaLiga, Serie A, Bundesliga et Champions League.

Le forfait API-Football doit autoriser la saison et les endpoints demandés. Les données avancées dépendent de la couverture effective. Une clé détectée ne signifie pas que son quota ou sa validité ont été vérifiés.

**L’environnement Arena de cette session n’autorise pas les connexions sortantes vers API-Sports.** Le collecteur est testé avec des réponses simulées ; aucune collecte de production n’a été effectuée ici. L’aperçu tourne donc en démonstration.

## Fonctionnement de la collecte

- `GET /api/health` : présence de la configuration, jamais la clé.
- `GET /api/fixtures?date=2026-12-05&league=61` : affiches de la journée, filtrées par compétition. La date est validée, sans déduire arbitrairement une saison pour les ligues à calendrier différent.
- `GET /api/analysis?id=<identifiant>` : fiche du match, puis résultats précédents des deux équipes et statistiques avancées.
- Historique : jusqu’à **10 matchs terminés**, même saison et championnat, dans les 240 jours antérieurs. Seules les rencontres **strictement antérieures au coup d’envoi** sont retenues.
- Statistiques descriptives : jusqu’aux **6 derniers matchs** par équipe. Chaque valeur est une moyenne des seules observations disponibles, avec son effectif `n`. Les moyennes ne représentent pas les statistiques du futur match.
- Pour un match déjà terminé, seules ses statistiques finales sont affichées, sans projection.
- Liste actualisée toutes les **15 minutes**, seulement si l’onglet est visible et la vue d’analyse ouverte. Les détails de l’affiche sélectionnée sont alors rechargés. Un rafraîchissement manuel reste disponible.
- Cache serveur de **15 minutes**, dans `.cache/matchlab/`, exclu des instantanés et de Git. Ni clé ni en-tête d’authentification dans le cache.
- Budget maximum avant cache : 1 appel pour une liste, jusqu’à 15 pour l’analyse d’un match (1 fiche, 2 historiques, 12 statistiques). Une panne de statistiques avancées ne fabrique pas de valeurs ; les éventuelles données partielles sont signalées.

Ce n’est **pas** un flux temps réel et aucun démon ne collecte si le serveur est arrêté ou si personne n’utilise l’interface. Le mode d’analyse est exclusivement pré-match.

### Sécurité d’hébergement

Le serveur Python fourni est un serveur de développement/personnel, pas un serveur de production exposé sans contrôle. Avant une publication publique : utiliser HTTPS, un reverse proxy, une authentification et une limitation de débit pour protéger le quota API. Chaque visiteur d’un serveur non protégé pourrait déclencher des appels facturés au propriétaire de la clé. Les origines étrangères ne reçoivent pas d’autorisation CORS.

Sur GitHub Pages ou un simple hébergement statique, `matchlab/` fonctionne **en démonstration uniquement**. Il faut un backend de même origine pour les données réelles ; ne jamais contourner cela en embarquant une clé dans JavaScript. La publication permanente de démonstration est prise en charge par le nouveau workflow Pages, sans modifier les collecteurs existants.

## Indicateurs des captures

L’interface reprend les rubriques suivantes :

- **Essentiel** : possession, xG, tirs, tirs cadrés, touches dans la surface, grosses occasions, occasions manquées, passes réussies, fautes, hors-jeu, corners.
- **Tirs** : hors cadre, cadrés, bloqués, montants, dans/hors surface.
- **xG** : total, action de jeu, coups de pied arrêtés, pénalty, xGOT.
- **Passes** : total, réussies, propres/moitié adverse, longues, centres, touches.
- **Défense** : tacles, interceptions, blocages, dégagements, arrêts.
- **Duels** : total, sol, aériens, dribbles.
- **Zones d’attaque** : trois couloirs si réellement disponibles.

L’adaptateur API-Football standard remplit possession, total de tirs, tirs cadrés/hors cadre/bloqués/dans/hors surface, passes totales/réussies, fautes, hors-jeu, corners, arrêts et xG quand ils existent. **Tous les autres indicateurs restent `N/D`**, pas zéro. Ils nécessitent un fournisseur/adaptateur plus détaillé pour être collectés automatiquement. Les positions exactes de tirs ne sont pas inventées et ne sont pas dessinées.

### Référence Toulouse–Rennes

Les valeurs du match **3–2** fournies par l’utilisateur sont retranscrites dans `matchlab/data/demo.json`, entrée `capture`. Date non fournie, aucune date réelle déduite. Les zones **34/24/42 %** et **28/29/43 %** sont celles des captures.

L’entrée est marquée terminée et ne peut jamais produire un pronostic. Les trois autres affiches sont des **simulations**, avec historiques entièrement fictifs, même si les noms des clubs sont réels. Leur calendrier ne représente pas un calendrier officiel. Les mentions « simulation » figurent sur les affiches, probabilités, recommandations et exports du journal.

## Modèle et marchés

Version `poisson-gfga-v1`, pédagogique, **non calibrée et sans backtest**.

```text
λ1 = (moyenne GF équipe 1 + moyenne GA équipe 2) / 2
λ2 = (moyenne GF équipe 2 + moyenne GA équipe 1) / 2
```

Les moyennes utilisent les derniers résultats de championnat, tous lieux confondus. Pas de correction domicile implicite. Chaque λ est borné à `[0,2 ; 5]` ; les Poisson indépendantes sont évaluées jusqu’à 60 buts (masse résiduelle négligeable dans cette plage).

**Seuls les buts historiques alimentent les probabilités dans cette version.** Les statistiques avancées des captures servent à la lecture descriptive ; elles ne sont pas artificiellement combinées dans un « score IA ». Un modèle exploitant xG, tirs, duels et autres variables demanderait une base historique riche et une validation hors échantillon avant de prétendre améliorer les prédictions.

Douze marchés sont calculés :

| Marché | Condition de gain |
|---|---|
| Over 1.5 | total ≥ 2 |
| Over 2.5 | total ≥ 3 |
| Under 2.5 | total ≤ 2 |
| Under 3.5 | total ≤ 3 |
| X1 | domicile ou nul |
| X2 | extérieur ou nul |
| V1 / V2 | victoire de l’équipe choisie |
| Handicap (0), équipe 1 ou 2 | victoire ; nul remboursé |
| Handicap (−1.5), équipe 1 ou 2 | victoire par au moins 2 buts |

Le scénario mis en avant est le plus probable parmi les marchés sans remboursement. Ce **n’est pas** le marché le plus rentable : sans cotes, on ne peut pas établir de valeur. Les probabilités, même élevées, ne constituent pas une « confiance » validée.

Une cote décimale saisie manuellement permet de calculer :

```text
EV = P(gain) × (cote − 1) − P(perte)
cote d’équilibre = (1 − P(remboursement)) / P(gain)
```

Une EV négative ou nulle invite à s’abstenir selon le modèle. Une EV positive reste théorique et peut être trompeuse si le modèle est mal calibré. Les cotes ne sont pas collectées automatiquement. L’application ne place aucun pari et ne conseille pas de montant.

Blocage automatique pour un statut différent de `NS`, un coup d’envoi passé, moins de 6 résultats valides par équipe, une date invalide ou une collecte vieille de plus de 48 h. Vérification toutes les minutes dans une page ouverte. La simulation a une exception explicite à l’heure de coup d’envoi pour rester utilisable comme illustration, mais pas aux règles d’historique et de statut.

## Journal et confidentialité

Journal `localStorage` sous la clé `matchlab-journal-v1`, limité à 500 entrées. Il conserve la cote saisie, la probabilité, l’EV, la projection, la taille de l’échantillon, la source, l’horodatage et le caractère simulé. Suppression individuelle et export JSON disponibles. Export JSON de l’analyse complète également disponible.

Pas de synchronisation, pas d’authentification utilisateur ni de placement de pari. Le stockage peut être bloqué en navigation privée ; un message l’indique alors. Le journal ne règle pas automatiquement les résultats et ne prétend pas mesurer une performance réalisée.

## Tests

```sh
node --test tests/matchlab-*.test.mjs
python3 -m unittest discover -s tests -p 'test_matchlab*.py' -v
```

Tests du modèle : normalisation de Poisson, formules analytiques Over/Under, compléments, handicaps, remboursement, cotes d’équilibre et EV, absence de fuite temporelle, nulls, échantillon minimal, fraîcheur et refus des matchs terminés.

Tests Python sans réseau (y compris préservation du site publié et rejet des traversées de chemins) : normalisation des statistiques, couverture partielle, filtrage des résultats, statistiques finales, validation des routes et absence de clé dans la réponse de santé.

Tests navigateur facultatifs (Node.js et téléchargement Chromium nécessaires) :

```sh
npm ci --prefix tests/browser
(cd tests/browser && npx playwright install chromium)
npm test --prefix tests/browser
# En CI Linux x64 : Chromium et bibliothèques viennent des paquets npm verrouillés.
MATCHLAB_PORTABLE_CHROMIUM=1 npm test --prefix tests/browser
```

Ce test démarre et arrête son propre serveur sur le port 8001. Pour réutiliser un serveur existant,
définir `MATCHLAB_URL`. Les appels fournisseur de ce test sont simulés. Il vérifie également les
contrôles axe sur la vue d’ensemble et les débordements à 320, 390, 768, 1024 et 1440 px.

Le workflow `test-matchlab.yml` exécute ces tests sans secret. Les interactions ont également été vérifiées dans Chromium sur grand écran et à 390 px : navigation, affiches, cotes, persistance du journal, captures, absence de clé et absence de débordement horizontal.

## Avertissement

Réservé aux adultes. Aucun gain garanti. Ne jamais financer une mise par une dette ou chercher à récupérer des pertes. Une analyse statistique ne supprime pas le risque financier.
