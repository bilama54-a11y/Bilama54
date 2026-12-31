# HoopNet — Vainqueur Net NBA

HoopNet est une PWA française dans [`hoopnet/`](../hoopnet/). Elle compare deux équipes NBA A et B avec les mêmes six conditions pour les affiches ESPN, le duel manuel et la capture Sofascore.

## Règle exacte

Pour chaque équipe, sur la saison en cours :

- `P = PF / GP` : points marqués par match ;
- `PE = PA / GP` : points encaissés par match ;
- `T = P + PE = (PF + PA) / GP`.

Le domicile et l’extérieur sont indifférents. Pour un candidat `A` face à `B`, les six conditions sont :

1. `T_A < T_B` ;
2. `T_A < 228` ;
3. `PE_A < PE_B` ;
4. `PE_A ≤ 111.5` ;
5. `T_B > 228` ;
6. `PE_B ≥ 114.5`.

Le moteur teste les deux sens. Si les six conditions sont réunies dans l’un des sens, le verdict est **VERT** et désigne l’équipe candidat (`A` ou `B`). Sinon, il est **ROUGE** avec la mention **« Pas de vainqueur Net »**. Les comparaisons utilisent des fractions entières et des seuils doublés (`456`, `223`, `229`) pour éviter les erreurs d’arrondi aux bornes.

Ce modèle est descriptif, non calibré sur les cotes ; il ne garantit aucun gain. Réservé aux adultes, jouez responsable.

## Données ESPN et mise à jour

Le collecteur `scripts/update_hoopnet_data.py` utilise uniquement la bibliothèque standard Python et les endpoints publics ESPN, sans clé :

- `https://site.api.espn.com/apis/v2/sports/basketball/nba/standings` pour les 30 franchises ;
- `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=...` pour les affiches et résultats.

Les tricodes ESPN différents de la NBA sont normalisés (`PHO→PHX`, `BRK→BKN`, `CHO→CHA`, `WSH→WAS`, `GS→GSW`, `NO→NOP`, `NY→NYK`, `SA→SAS`, `UTAH→UTA`). Les totaux exacts `pointsFor`/`pointsAgainst` sont préférés ; si ESPN ne les fournit pas, les moyennes sont multipliées par `GP`. La collecte essaie une plage de dates puis se replie jour par jour si la plage est vide ou illisible. Les résultats publiés sont limités à sept jours ; les affiches couvrent 14 jours.

Le workflow [`.github/workflows/update-hoopnet-data.yml`](../.github/workflows/update-hoopnet-data.yml) collecte toutes les six heures, valide le JSON, régénère `hoopnet/fallback.js`, committe l’instantané sur `main` et publie la PWA sur `gh-pages`. L’application recharge les données à l’ouverture, toutes les dix minutes, au retour de l’onglet et au retour du réseau. En cas d’indisponibilité, elle utilise le cache local puis l’instantané embarqué.

```sh
python3 scripts/update_hoopnet_data.py --require-data
python3 scripts/build_hoopnet_fallback.py
python3 scripts/build_hoopnet_fallback.py --check
```

La collecte locale nécessite un accès réseau à ESPN. Le fichier `data/nba-hoopnet.json` est l’instantané publié ; il ne faut pas le confondre avec une collecte en direct réussie.

## Capture Sofascore et OCR local

L’onglet **Capture** accepte une image PNG, JPG ou WEBP, par sélection, glisser-déposer ou collage. Tesseract.js, son worker, son wasm et le modèle français sont embarqués dans `hoopnet/vendor/tesseract/` ; aucune image n’est envoyée à un serveur et aucune clé n’est nécessaire.

Le parseur reconnaît notamment les blocs `Points per game` / `Points conceded`, `PPG` / `OPPG`, les lignes inline et les décimales avec point ou virgule. Les noms et les quatre valeurs sont affichés dans un tableau modifiable. Le verdict n’utilise que les valeurs corrigées ; le texte OCR est consultable dans « Texte réellement lu par l’OCR ». En cas de doute, « Saisir à la main » permet de choisir deux équipes et de renseigner P/PE.

```sh
python3 -m http.server 8000
# puis ouvrir http://localhost:8000/hoopnet/
```

## Journal et rétention

Le journal est stocké uniquement dans le `localStorage` du navigateur. Chaque rencontre archivée conserve son verdict, son résultat ESPN lorsqu’il est disponible, ses statistiques et sa date d’archivage. Les résultats ESPN complètent automatiquement les entrées déjà archivées ; retirer ou vider une entrée ne la réarchive pas au rechargement.

Les entrées sont purgées dès que leur archivage a plus de sept jours. La purge a lieu à l’ouverture, au retour de l’onglet et chaque heure. Les exports JSON et CSV permettent de conserver une copie avant suppression. Le journal ne quitte pas l’appareil.

## Tests

```sh
node tests/hoopnet/test.mjs
python3 -m unittest tests.test_hoopnet_collector
python3 -m py_compile scripts/update_hoopnet_data.py scripts/build_hoopnet_fallback.py scripts/generate_hoopnet_icons.py
```

Les tests couvrent les six conditions dans les deux sens, les bornes exactes, les formats OCR, les alias ESPN, le repli jour par jour et la purge du journal. Les icônes sont régénérées sans dépendance avec :

```sh
python3 scripts/generate_hoopnet_icons.py
```

Adresse de publication après exécution du workflow : **https://bilama54-a11y.github.io/Bilama54/hoopnet/**.
