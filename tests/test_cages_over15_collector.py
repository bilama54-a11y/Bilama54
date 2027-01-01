#!/usr/bin/env python3
"""Tests hors-ligne du collecteur Cages Over 1.5 (aucun réseau)."""

import importlib.util
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "update_cages_over15_data", ROOT / "scripts" / "update_cages_over15_data.py")
mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mod)

RESULTS = (
    "gw,date,time,home,away,ft_home,ft_away,ft_result\n"
    "1,2026-08-15,15:00,Alpha FC,Beta United,2,0,H\n"
    "1,2026-08-15,15:00,Gamma,Delta,1,1,D\n"
    "2,2026-08-22,15:00,Beta United,Gamma,0,0,D\n"
    "2,2026-08-22,15:00,Delta,Alpha FC,,,\n"
)
FIXTURES = (
    "gw,date,time,home,away,ft_home,ft_away,ft_result\n"
    "3,2027-01-02,15:00,Alpha FC,Gamma,,,\n"
    "3,2027-03-02,15:00,Beta United,Delta,,,\n"
)


class CollectorTests(unittest.TestCase):
    def test_22_leagues(self):
        self.assertEqual(len(mod.LEAGUES), 22)
        self.assertEqual(len({l[0] for l in mod.LEAGUES}), 22)

    def test_played_rows_ignore_unplayed(self):
        rows = mod.played_rows(RESULTS)
        self.assertEqual(len(rows), 3)  # la ligne non jouée est ignorée
        self.assertEqual(rows[0]["date"], date(2026, 8, 15))

    def test_upcoming_rows_window(self):
        rows = mod.upcoming_rows(FIXTURES, date(2027, 1, 1), date(2027, 1, 15))
        self.assertEqual([r["home"] for r in rows], ["Alpha FC"])

    def test_build_league_cs_and_zmean(self):
        # Jeu de données factice (3 matchs joués, 4 équipes) : seuils de sanity abaissés
        # pour ce test uniquement. Aucun réseau.
        original = (mod.fetch_text, mod.MIN_MATCHES, mod.MIN_TEAMS)
        try:
            mod.fetch_text = lambda path, timeout=40: RESULTS if "results" in path else FIXTURES
            mod.MIN_MATCHES, mod.MIN_TEAMS = 1, 1
            summary, teams, extra = mod.build_league(
                ("test.1", "X", "Test", "Nulle-Part", "D1"), date(2027, 1, 1), date(2027, 1, 15))
        finally:
            mod.fetch_text, mod.MIN_MATCHES, mod.MIN_TEAMS = original
        # Alpha 2-0 (CS), Beta 0-2 puis 0-0 (1 CS), Gamma 1-1 puis 0-0 (1 CS), Delta 1-1 (0 CS).
        by = {t["name"]: t for t in teams}
        self.assertEqual(by["Alpha FC"]["cs"], 1)
        self.assertEqual(by["Beta United"]["cs"], 1)
        self.assertEqual(by["Gamma"]["cs"], 1)
        self.assertEqual(by["Delta"]["cs"], 0)
        self.assertEqual(summary["matchesPlayed"], 3)
        self.assertEqual(summary["totalCleanSheets"], 3)
        self.assertAlmostEqual(summary["csPerMatch"], 1.0)  # 3 CS ÷ 3 matchs
        for t in teams:
            self.assertEqual(t["cs"], t["cs_home"] + t["cs_away"])

    def test_norm_and_slug(self):
        self.assertEqual(mod.slugify("Süper Lig"), "super-lig")
        self.assertEqual(mod.slugify("Atlético Madrid"), "atletico-madrid")


if __name__ == "__main__":
    unittest.main()
