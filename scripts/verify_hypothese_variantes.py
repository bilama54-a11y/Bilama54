#!/usr/bin/env python3
"""
Balayage de variantes de l'hypothèse HoopRadar « domicile » :

  base : T_domicile < 227, rangDef_domicile < 17, rangDef_domicile < rangDef_visiteur

Variantes testées :
  - T_domicile < 227 / 220 / 210
  - T_visiteur < 227 / 220 (ou aucune condition)
  - rangDef_domicile < 17 / 12 / 10 / 8 / 5 (ou aucune limite : 30)
  - écart minimal de rang défensif (rangDef_visiteur - rangDef_domicile) >= 0/3/5/8

Pour chaque combinaison : taux de victoire du domicile, effectif et IC 95 %,
sur plusieurs périodes. Les stats sont recalculées à chaque match sur la
saison en cours (même méthode que verify_hypothese_domicile.py).

Usage
-----
    python3 scripts/verify_hypothese_variantes.py [chemin/vers/nba_elo.csv]
"""
import csv
import math
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verify_hypothese_domicile import load_csv  # noqa: E402

ERAS = [(1947, 2025, '1947-2025'), (2000, 2025, '2000-2025'),
        (2010, 2025, '2010-2025'), (2020, 2025, '2020-2025')]


def game_records(games):
    """Une passe : pour chaque match, T et rangs défensifs des deux équipes."""
    stats = defaultdict(lambda: {'pf': 0, 'pa': 0, 'gp': 0})
    cur = None
    recs = []
    for g in games:
        if g['season'] != cur:
            stats.clear()
            cur = g['season']
        ap = {tid: (stats[tid]['pf'] / stats[tid]['gp'],
                    stats[tid]['pa'] / stats[tid]['gp'])
              for tid in stats if stats[tid]['gp'] > 0}
        if g['home'] in ap and g['away'] in ap:
            h_pg, h_pag = ap[g['home']]
            a_pg, a_pag = ap[g['away']]
            dr_h = 1 + sum(1 for p in ap.values() if p[1] < h_pag)
            dr_a = 1 + sum(1 for p in ap.values() if p[1] < a_pag)
            recs.append({
                'season': g['season'], 'playoff': g['playoff'],
                'T_h': h_pg + h_pag, 'T_a': a_pg + a_pag,
                'dr_h': dr_h, 'dr_a': dr_a,
                'gp_h': stats[g['home']]['gp'], 'gp_a': stats[g['away']]['gp'],
                'win': g['hs'] > g['as_'],
            })
        stats[g['home']]['pf'] += g['hs']; stats[g['home']]['pa'] += g['as_']; stats[g['home']]['gp'] += 1
        stats[g['away']]['pf'] += g['as_']; stats[g['away']]['pa'] += g['hs']; stats[g['away']]['gp'] += 1
    return [r for r in recs if not r['playoff']]


def select(recs, t_home, t_away, rank_limit, min_gap, era):
    lo, hi, _ = era
    out = []
    for r in recs:
        if not (lo <= r['season'] <= hi):
            continue
        if r['T_h'] >= t_home:
            continue
        if t_away is not None and r['T_a'] >= t_away:
            continue
        if rank_limit < 30 and r['dr_h'] >= rank_limit:
            continue
        # rang domicile strictement inférieur à celui du visiteur (+ écart minimal)
        if r['dr_a'] - r['dr_h'] < max(min_gap, 1):
            continue
        out.append(r)
    return out


def cell(recs, t_home, t_away, rank_limit, min_gap, era):
    sel = select(recs, t_home, t_away, rank_limit, min_gap, era)
    n = len(sel)
    if n == 0:
        return '     -     '
    w = sum(1 for r in sel if r['win'])
    p = w / n
    se = math.sqrt(p * (1 - p) / n)
    lo, hi = 100 * (p - 1.96 * se), 100 * (p + 1.96 * se)
    return f'{p*100:5.1f}% ({n:5d})'


def print_grid(recs, title, t_home, t_away, min_gap, rank_limits):
    print(f'--- {title} (T_dom<{t_home}' +
          (f', T_vis<{t_away}' if t_away else '') +
          (f', écart>={min_gap}' if min_gap else '') + ') ---')
    header = 'rangDef<' + '  '.join(f'{r:<17}' for r in rank_limits)
    print(f'{"":8s}' + ''.join(f'{lab:>18s}' for _, _, lab in ERAS))
    for rl in rank_limits:
        row = f'<{rl:<6d}'
        for era in ERAS:
            row += f'{cell(recs, t_home, t_away, rl, min_gap, era):>18s}'
        print(row)
    print()


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else None
    games = load_csv(path)
    recs = game_records(games)
    print(f'{len(recs)} matchs réguliers analysés (1946→2025)\n')

    RANKS = [17, 12, 10, 8, 5, 30]
    print('=== GRILLE 1 : conditions de base, T_visiteur libre ===')
    print_grid(recs, 'T_dom < 227', 227, None, 0, RANKS)
    print('=== GRILLE 2 : + T_visiteur < 227 ===')
    print_grid(recs, 'T_dom < 227', 227, 227, 0, RANKS)
    print('=== GRILLE 3 : + T_visiteur < 220 ===')
    print_grid(recs, 'T_dom < 227', 227, 220, 0, RANKS)
    print('=== GRILLE 4 : T_dom < 220 ===')
    print_grid(recs, 'T_dom < 220', 220, None, 0, RANKS)
    print('=== GRILLE 5 : T_dom < 220 + T_visiteur < 220 ===')
    print_grid(recs, 'T_dom < 220', 220, 220, 0, RANKS)
    print('=== GRILLE 6 : T_dom < 210 ===')
    print_grid(recs, 'T_dom < 210', 210, None, 0, RANKS)
    print('=== GRILLE 7 : écart de rang minimal (T_dom < 227, T_vis libre) ===')
    print_grid(recs, 'T_dom < 227, rangDef<17', 227, None, 0, [17])
    for gap in (3, 5, 8):
        print_grid(recs, f'T_dom < 227, rangDef<17, écart>={gap}', 227, None, gap, [17])

    # Top des combinaisons avec effectif >= 150, toutes périodes
    print('=== TOP DES COMBINAISONS (effectif >= 150, toutes périodes) ===')
    rows = []
    for t_home in (227, 220, 210):
        for t_away in (None, 227, 220):
            for rl in RANKS:
                for gap in (0, 3, 5):
                    for era in ERAS:
                        sel = select(recs, t_home, t_away, rl, gap, era)
                        n = len(sel)
                        if n < 150:
                            continue
                        w = sum(1 for r in sel if r['win'])
                        p = w / n
                        se = math.sqrt(p * (1 - p) / n)
                        rows.append((p, n, 100 * (p - 1.96 * se),
                                     f'T_dom<{t_home}' +
                                     (f', T_vis<{t_away}' if t_away else '') +
                                     (f', rangDef<{rl}' if rl < 30 else ', rang libre') +
                                     (f', écart>={gap}' if gap else '') +
                                     f' [{era[2]}]'))
    rows.sort(reverse=True)
    for p, n, lo, lab in rows[:25]:
        flag = '  <== 75 % dépassé' if p >= 0.75 else ''
        print(f'  {p*100:5.1f}%  n={n:5d}  IC bas={lo:4.1f}%  {lab}{flag}')


if __name__ == '__main__':
    main()
