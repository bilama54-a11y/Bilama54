# Over / Under · NBA & Euroligue

Application web statique (sans installation) : `index.html` + modules ES.

- **Mise à jour automatique** : données chargées à l'ouverture, au retour de la connexion (`online`) et toutes les 30 min.
- **Hors ligne** : le dernier instantané est conservé dans le navigateur (localStorage).
- **Sources gratuites, sans clé** :
  - NBA : ESPN (classement `site.api.espn.com/apis/v2/.../nba/standings` + calendrier par équipe pour les moyennes domicile/extérieur).
  - Euroligue : API officielle `api-live.euroleague.net` (classement de saison ; pas de séparation domicile/extérieur, donc moyenne de saison).
  - ESPN ne couvre pas l'Euroligue ; ces API sont non officielles et peuvent changer.
- **Oppositions** : choisir l'équipe A (reçoit) et l'équipe B (se déplace). Les 8 valeurs se remplissent ; chaque case reste modifiable à la main.
- **C** = total moyen d'un match = 2 × moyenne des points marqués par équipe, calculé automatiquement.
- **Rangs** : 1 = plus de points marqués (X+/Y+) ou moins de points encaissés (X-/Y-).

## Règle
- OVER : total estimé `(Am+Ae+Bm+Be)/2` > C, **et** X+ + Y+ < 24, **et** X- + Y- > 24.
- UNDER : total < C, **et** X+ + Y+ > 24, **et** X- + Y- < 24.
- Sinon : aucun signal. Le seuil 24 est réglable.

## Tests
```sh
node --test tests/overunder-engine.test.mjs tests/overunder-data.test.mjs
```

## Lancer
```sh
cd overunder && python3 -m http.server 8080
```
Ouvrir http://localhost:8080. Le navigateur doit pouvoir joindre les API ESPN et Euroligue (CORS).
