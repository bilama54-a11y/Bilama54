# H2H × Forme Récente — Application Web PWA

Application web installable (PWA) dans [`h2h-form/`](../h2h-form/) qui utilise les **confrontations directes (H2H)** comme donnée de base et les **pondère avec la forme récente** des 5 derniers matchs.

## Modèle de pondération

- **H2H (base)** : 65 % par défaut (réglable de **50 % à 85 %** via le curseur).
  - Lissage de Laplace (`α = 0,5`) : `P_h2h(i) = (nb_i + 0,5) / (N_h2h + 1,5)`
- **Forme récente (5 derniers matchs)** : 35 % par défaut (15 % à 50 %).
  - Basée sur les points/match récents avec un bonus domicile (`+0,35 pt/m`).
- **Combinaison finale** : `P_final = w_h2h × P_h2h + (1 − w_h2h) × P_form`
- **Projection de buts** : moyenne pondérée entre les buts/match du H2H et les moyennes récentes (BM + BE).
- **Value & Kelly ¼** : calculés automatiquement lorsque les cotes 1X2 sont renseignées.

## Mise à jour automatique & sources gratuites

1. **Collecteur Python** : `scripts/update_h2h_form_data.py` interroge **OpenLigaDB** (API gratuite sans clé) et bascule sur la base locale (`data/pl-2026-27.json`) en cas d'indisponibilité réseau.
2. **Automatisation GitHub Actions** : `.github/workflows/update-h2h-form-data.yml` met à jour `data/h2h-form.json` toutes les **6 heures**.
3. **Synchronisation navigateur** : la PWA écoute l'événement `online` et relance un `fetch` dès que l'utilisateur retrouve une connexion Internet (avec cache local hors-ligne via Service Worker + `localStorage`).

## Lancer en local

```sh
python3 scripts/update_h2h_form_data.py --out data/h2h-form.json
python3 -m http.server 8080 --bind 0.0.0.0
```

Puis ouvrir **http://localhost:8080/h2h-form/**.
