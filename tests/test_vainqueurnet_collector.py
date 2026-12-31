#!/usr/bin/env python3
"""Tests hors-ligne du collecteur ESPN Vainqueur Net (aucun réseau)."""

import importlib.util
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "update_vainqueurnet_data", ROOT / "scripts" / "update_vainqueurnet_data.py")
mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mod)


def standings_payload():
    def entry(tid, name, abbr, played, gf, ga, pts):
        return {
            "team": {"id": str(tid), "displayName": name, "abbreviation": abbr},
            "stats": [
                {"name": "gamesPlayed", "value": played},
                {"name": "pointsFor", "value": gf},
                {"name": "pointsAgainst", "value": ga},
                {"name": "points", "value": pts},
                {"name": "wins", "value": 3},
                {"name": "ties", "value": 1},
                {"name": "losses", "value": 1},
            ],
        }
    return {"children": [{"standings": {"entries": [
        entry(1, "Arsenal", "ARS", 5, 10, 4, 10),
        entry(2, "Borussia Mönchengladbach", "BMG", 5, 4, 10, 10),
    ]}}]}


class TestVainqueurNetCollector(unittest.TestCase):
    def test_22_leagues(self):
        self.assertEqual(len(mod.LEAGUES), 22)
        slugs = [m[0] for m in mod.LEAGUES]
        self.assertEqual(len(set(slugs)), 22)
        for required in ("eng.2", "eng.3", "eng.4", "ita.1", "ger.2", "esp.2", "fra.1"):
            self.assertIn(required, slugs)

    def test_parse_standings_totaux(self):
        used = set()
        teams = mod.parse_standings(standings_payload(), "eng.1", {}, used)
        by_id = {t["espnId"]: t for t in teams}
        self.assertEqual(by_id["1"]["gf"], 10)
        self.assertEqual(by_id["1"]["ga"], 4)
        self.assertEqual(by_id["1"]["mp"], 5)
        self.assertEqual(by_id["1"]["pts"], 10)
        self.assertEqual(by_id["2"]["id"], "borussia-monchengladbach")

    def test_parse_standings_conserve_l_id_precedent_par_espn_id(self):
        prev = {"1": {"id": "arsenal-fc", "name": "Arsenal"}}
        teams = mod.parse_standings(standings_payload(), "eng.1", prev, set())
        self.assertEqual(teams[0]["id"], "arsenal-fc")

    def test_parse_fixtures_uniquement_a_venir(self):
        team_by_espn = {
            "1": {"id": "arsenal", "name": "Arsenal"},
            "2": {"id": "chelsea", "name": "Chelsea"},
        }
        def event(eid, state, hid, aid):
            return {
                "id": eid, "date": "2027-01-03T17:30Z",
                "competitions": [{"status": {"type": {"state": state}}, "competitors": [
                    {"homeAway": "home", "team": {"id": str(hid), "displayName": "X"}},
                    {"homeAway": "away", "team": {"id": str(aid), "displayName": "Y"}},
                ]}],
            }
        payload = {"events": [event("e1", "pre", 1, 2), event("e2", "post", 2, 1)]}
        fixtures = mod.parse_fixtures(payload, "eng.1", team_by_espn)
        self.assertEqual(len(fixtures), 1)
        self.assertEqual(fixtures[0]["homeId"], "arsenal")
        self.assertEqual(fixtures[0]["date"], "2027-01-03")

    def test_league_summary_rejette_les_compteurs_incoherents(self):
        meta = mod.LEAGUES[0]
        bad = [{"mp": 10, "gf": 20, "ga": 19}]
        self.assertIsNone(mod.league_summary(meta, bad, "ESPN"))
        good = [{"mp": 10, "gf": 20, "ga": 20}]
        summary = mod.league_summary(meta, good, "ESPN")
        self.assertEqual(summary["mu"], 2.0)  # 20 buts ÷ 10 participations
        self.assertEqual(summary["matchesPlayed"], 5.0)

    def test_slugify_accents(self):
        self.assertEqual(mod.slugify("Borussia Mönchengladbach"), "borussia-monchengladbach")
        self.assertEqual(mod.slugify("Süper Lig"), "super-lig")

    def test_season_label(self):
        self.assertEqual(mod.season_label(date(2026, 12, 31)), "2026-27")
        self.assertEqual(mod.season_label(date(2027, 3, 1)), "2026-27")
        self.assertEqual(mod.season_label(date(2027, 8, 1)), "2027-28")


if __name__ == "__main__":
    unittest.main()
