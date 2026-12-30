#!/usr/bin/env python3
"""
Vérification de l'hypothèse HoopRadar :

« En NBA, lorsque l'équipe qui reçoit a un total P+PE < 227, un rang défensif
  < 17 et un rang défensif inférieur à celui de l'équipe visiteuse,
  l'équipe qui reçoit gagne dans plus de 75 % des cas. »

Méthode
-------
- Données : nba_elo.csv (archive FiveThirtyEight / Neil Paine, 1946→2025),
  un match par ligne avec scores et statut domicile/extérieur. Téléchargé
  automatiquement depuis GitHub (codeload) si absent.
- Saison régulière uniquement (playoffs et matchs neutres exclus).
- Pour chaque match, les stats P/G et PE/G de chaque équipe sont recalculées
  sur les matchs DÉJÀ JOUÉS dans la saison (aucun biais de anticipation) :
  T = P/G + PE/G, rang défensif = rang de compétition sur PE/G croissant
  (1 + nombre d'équipes strictement meilleures), même convention que
  hoopradar/engine.mjs.
- Conditions : T_domicile < 227, rangDef_domicile < 17, rangDef_domicile <
  rangDef_visiteur. On mesure ensuite le taux de victoire du domicile.

Usage
-----
    python3 scripts/verify_hypothese_domicile.py [chemin/vers/nba_elo.csv]
"""
import csv
import io
import math
import sys
import tarfile
import tempfile
import urllib.request
from collections import defaultdict
from pathlib import Path

T_LIMIT = 227.0
DEF_RANK_LIMIT = 17          # rang < 17 => top 16
SOURCE = 'https://codeload.github.com/Neil-Paine-1/NBA-elo/tar.gz/refs/heads/main'


def load_csv(path=None):
    """Retourne la liste des matchs (une ligne par match, côté domicile)."""
    if path is None:
        cache = Path(__file__).resolve().parent.parent / '.cache'
        cache.mkdir(exist_ok=True)            # .cache/ est gitignoré
        path = cache / 'nba_elo.csv'
    if not Path(path).exists():
        print(f'Téléchargement de {SOURCE} …')
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / 'nba-elo.tar.gz'
            urllib.request.urlretrieve(SOURCE, archive)
            with tarfile.open(archive) as tf:
                member = next(m for m in tf.getmembers() if m.name.endswith('/nba_elo.csv'))
                data = tf.extractfile(member).read().decode('utf-8')
        Path(path).write_text(data, encoding='utf-8')
    games = []
    with open(path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            if row['is_home'] != '1':
                continue                      # chaque match figure deux fois
            if row['neutral'] == '1':
                continue
            games.append({
                'date': row['date'],
                'season': int(row['season']),
                'home': row['team1'], 'away': row['team2'],
                'hs': int(row['score1']), 'as_': int(row['score2']),
                'playoff': row['playoff'] == 'TRUE',
            })
    games.sort(key=lambda g: (g['date'], g['home'], g['away']))
    return games


def backtest(games, rank_limit=DEF_RANK_LIMIT, strict=True, regular_only=True):
    """Renvoie la liste des matchs qualifiés (dicts avec 'season' et 'win')."""
    stats = defaultdict(lambda: {'pf': 0, 'pa': 0, 'gp': 0})
    cur_season = None
    hits = []
    for g in games:
        if g['season'] != cur_season:
            stats.clear()                     # stats remises à zéro chaque saison
            cur_season = g['season']
        ap = {tid: (stats[tid]['pf'] / stats[tid]['gp'],
                    stats[tid]['pa'] / stats[tid]['gp'])
              for tid in stats if stats[tid]['gp'] > 0}
        if g['home'] in ap and g['away'] in ap:
            h_pg, h_pag = ap[g['home']]
            a_pag = ap[g['away']][1]
            T = h_pg + h_pag
            dr_h = 1 + sum(1 for p in ap.values() if p[1] < h_pag)
            dr_a = 1 + sum(1 for p in ap.values() if p[1] < a_pag)
            ok_rank = (dr_h < rank_limit) if strict else (dr_h <= rank_limit)
            if T < T_LIMIT and ok_rank and dr_h < dr_a:
                hits.append({'season': g['season'], 'playoff': g['playoff'],
                             'win': g['hs'] > g['as_']})
        # mise à jour APRÈS le match : les stats sont celles « entrant dans le match »
        stats[g['home']]['pf'] += g['hs']; stats[g['home']]['pa'] += g['as_']; stats[g['home']]['gp'] += 1
        stats[g['away']]['pf'] += g['as_']; stats[g['away']]['pa'] += g['hs']; stats[g['away']]['gp'] += 1
    if regular_only:
        hits = [h for h in hits if not h['playoff']]
    return hits


def rate(hits, label):
    n = len(hits)
    if n == 0:
        print(f'  {label}: aucun match qualifié')
        return
    w = sum(1 for h in hits if h['win'])
    p = w / n
    se = math.sqrt(p * (1 - p) / n)
    print(f'  {label}: {w}/{n} = {p*100:.1f} %  (IC 95 % : {100*(p-1.96*se):.1f}–{100*(p+1.96*se):.1f} %)')


def baseline(games, label):
    sel = [g for g in games if not g['playoff']]
    w = sum(1 for g in sel if g['hs'] > g['as_'])
    print(f'  {label}: {w}/{len(sel)} = {w/len(sel)*100:.1f} %')


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else None
    games = load_csv(path)
    ties = sum(1 for g in games if g['hs'] == g['as_'])
    print(f'{len(games)} matchs (1946→2025), {ties} matchs nuls dans les données')
    print()

    print('=== BASELINE — taux de victoire à domicile, tous matchs réguliers ===')
    for lo, hi, lab in [(1947, 1979, '1947-1979'), (1980, 1999, '1980-1999'),
                        (2000, 2009, '2000-2009'), (2010, 2019, '2010-2019'),
                        (2020, 2025, '2020-2025')]:
        baseline([g for g in games if lo <= g['season'] <= hi], lab)
    print()

    hits = backtest(games)
    print('=== HYPOTHÈSE — T<227 ET rangDef<17 ET rangDef<rangDef visiteur ===')
    for lo, hi, lab in [(1947, 1979, '1947-1979'), (1980, 1999, '1980-1999'),
                        (2000, 2009, '2000-2009'), (2010, 2019, '2010-2019'),
                        (2020, 2025, '2020-2025')]:
        rate([h for h in hits if lo <= h['season'] <= hi], lab)
    rate(hits, 'TOTAL 1947-2025')
    rate([h for h in hits if h['season'] >= 2000], 'TOTAL 2000-2025')
    rate([h for h in hits if h['season'] >= 2010], 'TOTAL 2010-2025')
    print()

    print('=== ROBUSTESSE ===')
    rate(backtest(games, strict=False), 'variante rang <= 17 (au lieu de < 17)')
    rate(backtest(games, regular_only=False), 'playoffs inclus')
    rate(backtest(games, rank_limit=12), 'variante rang < 12 (comme le cas mixte de la méthode)')
    print()

    print('=== DÉTAIL PAR SAISON (2000-2025) ===')
    by_season = defaultdict(list)
    for h in hits:
        if h['season'] >= 2000:
            by_season[h['season']].append(h)
    for season in sorted(by_season):
        rate(by_season[season], str(season))


if __name__ == '__main__':
    main()
