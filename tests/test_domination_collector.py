#!/usr/bin/env python3
"""Tests du collecteur DominaRadar et de la démonstration (aucun appel réseau)."""

from __future__ import annotations

import json
import sys
import unittest
from datetime import date, datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import build_domination_fallback as demo  # noqa: E402
import update_domination_data as collector  # noqa: E402

NOW = datetime(2026, 12, 28, 6, 0, tzinfo=timezone.utc)

MAIN_HEADER = "Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,FTR\n"


def csv_main(*rows: str) -> bytes:
    return (MAIN_HEADER + "\n".join(rows) + "\n").encode("utf-8")


def current_season_csv() -> bytes:
    rows = []
    # 6 journées : Alpha gagne tout, Gamma perd tout, Delta et Epsilon se partagent
    for round_index in range(6):
        day = 1 + round_index * 7
        rows.append(f"E1,{day:02d}/08/2026,15:00,Alpha,Delta,2,0,H")
        rows.append(f"E1,{day:02d}/08/2026,15:00,Epsilon,Gamma,1,0,H")
        rows.append(f"E1,{day + 3:02d}/08/2026,15:00,Delta,Epsilon,1,1,D")
        rows.append(f"E1,{day + 3:02d}/08/2026,15:00,Gamma,Alpha,0,3,A")
    # affiche à venir dans la fenêtre
    rows.append("E1,29/12/2026,20:00,Alpha,Gamma,,,")
    rows.append("E1,15/03/2027,15:00,Delta,Alpha,,,")
    return csv_main(*rows)


def history_csv() -> bytes:
    rows = [
        "E1,12/09/2025,15:00,Alpha,Gamma,3,0,H",
        "E1,14/11/2025,15:00,Gamma,Alpha,1,2,A",
        "E1,09/01/2026,15:00,Alpha,Gamma,2,0,H",
        "E1,20/03/2026,15:00,Gamma,Alpha,0,2,A",
        "E1,02/05/2026,15:00,Alpha,Gamma,2,1,H",
        "E1,18/05/2026,15:00,Gamma,Alpha,1,0,H",
    ]
    return csv_main(*rows)


class FakeFetch:
    def __init__(self, pages: dict[str, bytes | None]):
        self.pages = pages
        self.calls: list[str] = []

    def __call__(self, url: str, headers: dict[str, str] | None = None) -> bytes | None:
        self.calls.append(url)
        for prefix, body in self.pages.items():
            if url.startswith(prefix):
                return body
        return None


def main_pages() -> dict[str, bytes]:
    return {
        "https://www.football-data.co.uk/mmz4281/2627/E1.csv": current_season_csv(),
        "https://www.football-data.co.uk/mmz4281/2526/E1.csv": history_csv(),
    }


def python_signal(match: dict, criteria: dict | None = None) -> dict:
    """Miroir de contrôle des règles du moteur JS (test uniquement)."""
    c = criteria or collector.SIGNAL_CRITERIA
    home_id = collector.norm_team(match["home"]["name"])
    away_id = collector.norm_team(match["away"]["name"])
    wins_home = wins_away = 0
    recent = {"home": 0, "away": 0}
    meetings = sorted(match["h2h"]["meetings"], key=lambda m: m["date"], reverse=True)
    for index, meeting in enumerate(meetings):
        hg, ag = meeting["homeGoals"], meeting["awayGoals"]
        if meeting["homeId"] == home_id and meeting["awayId"] == away_id:
            winner = "home" if hg > ag else "away" if ag > hg else None
        else:
            winner = "home" if ag > hg else "away" if hg > ag else None
        if winner == "home":
            wins_home += 1
        elif winner == "away":
            wins_away += 1
        if winner and index < c["recentWindow"]:
            recent[winner] += 1
    gap = abs(wins_home - wins_away)
    dominant = "home" if wins_home > wins_away else "away" if wins_away > wins_home else None
    h2h_ok = (
        len(meetings) >= c["minMeetings"] and dominant is not None and gap >= c["h2hGapMin"]
        and recent[dominant] >= c["recentWinsMin"]
    )
    home, away = match["standings"]["home"], match["standings"]["away"]
    rank_ok = bool(home and away) and home["played"] >= c["minPlayed"] and away["played"] >= c["minPlayed"]
    if rank_ok:
        better = "home" if home["points"] > away["points"] else "away" if away["points"] > home["points"] else None
        rank_ok = better is not None and abs(home["points"] - away["points"]) >= c["pointsGapMin"]
    else:
        better = None
    status = "insufficient"
    if home and away:
        if h2h_ok and rank_ok:
            status = "signal" if dominant == better else "conflit"
        else:
            status = "partial"
    return {
        "status": status,
        "dominant": dominant,
        "better": better,
        "pick": ("1X" if dominant == "home" else "X2") if status == "signal" else None,
        "h2hGap": gap,
        "meetings": len(meetings),
        "recentWins": recent[dominant] if dominant else 0,
    }


class CollectorUnitTests(unittest.TestCase):
    def test_norm_team_identique_au_slug_javascript(self):
        self.assertEqual(collector.norm_team("Atlético Mineiro"), "atleticomineiro")
        self.assertEqual(collector.norm_team("1. FC Köln"), "1fckoln")
        self.assertEqual(collector.norm_team("Olimpia"), "olimpia")

    def test_parse_fd_date_deux_formats(self):
        self.assertEqual(collector.parse_fd_date("29/12/2026"), date(2026, 12, 29))
        self.assertEqual(collector.parse_fd_date("05/03/26"), date(2026, 3, 5))
        self.assertIsNone(collector.parse_fd_date("2026-12-29"))
        self.assertIsNone(collector.parse_fd_date(""))

    def test_conversion_utc_respecte_l_heure_d_europe_londres(self):
        summer, known = collector.to_utc_iso(date(2026, 8, 15), "15:00")
        winter, known2 = collector.to_utc_iso(date(2026, 12, 28), "15:00")
        self.assertEqual(summer, "2026-08-15T14:00:00Z")  # BST = UTC+1
        self.assertEqual(winter, "2026-12-28T15:00:00Z")  # GMT = UTC
        self.assertTrue(known and known2)
        fallback, known3 = collector.to_utc_iso(date(2026, 12, 28), "")
        self.assertFalse(known3)
        self.assertEqual(fallback, "2026-12-28T15:00:00Z")

    def test_build_table_points_et_rangs(self):
        rows = [
            {"home": "A", "away": "B", "homeGoals": 2, "awayGoals": 0},
            {"home": "B", "away": "C", "homeGoals": 1, "awayGoals": 1},
            {"home": "C", "away": "A", "homeGoals": 0, "awayGoals": 3},
        ]
        table = collector.build_table(rows)
        self.assertEqual([row["name"] for row in table], ["A", "B", "C"])
        a = collector.table_side(table, "A")
        self.assertEqual((a["played"], a["won"], a["points"], a["gf"], a["ga"], a["rank"]), (2, 2, 6, 5, 0, 1))
        self.assertIsNone(collector.table_side(table, "Inconnu"))

    def test_pair_meetings_trie_et_limite(self):
        results = [
            {"home": "A", "away": "B", "homeGoals": 1, "awayGoals": 0, "date": "2026-01-01"},
            {"home": "B", "away": "A", "homeGoals": 2, "awayGoals": 2, "date": "2026-06-01"},
            {"home": "A", "away": "C", "homeGoals": 5, "awayGoals": 0, "date": "2026-07-01"},
        ]
        meetings = collector.pair_meetings(results, "A", "B")
        self.assertEqual(len(meetings), 2)
        self.assertEqual(meetings[0]["date"], "2026-06-01")
        self.assertEqual(meetings[1]["homeGoals"], 1)
        self.assertEqual(len(collector.pair_meetings(results, "A", "B", limit=1)), 1)

    def test_parse_fd_rows_formats_main_et_new(self):
        text = (
            "Country,League,Season,Date,Time,Home,Away,HG,AG,Res\n"
            "Brazil,Serie A,2026,12/04/2026,16:00,Flamengo,Palmeiras,2,1,H\n"
            "Brazil,Serie A,2026,19/04/2026,,Palmeiras,Flamengo,,\n"
        )
        rows = collector.parse_fd_rows(collector._csv_rows(text))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["home"], "Flamengo")
        self.assertEqual(rows[0]["homeGoals"], 2)
        self.assertEqual(rows[0]["season"], "2026")
        self.assertEqual(rows[1]["homeGoals"], None)
        self.assertTrue(rows[0]["timeKnown"])
        self.assertFalse(rows[1]["timeKnown"])

    def test_split_results_fixtures_respecte_la_fenetre(self):
        parsed = [
            {"date": "2026-12-20", "home": "A", "away": "B", "homeGoals": 1, "awayGoals": 0,
             "kickoff": "2026-12-20T15:00:00Z", "timeKnown": True, "season": None},
            {"date": "2026-12-29", "home": "A", "away": "C", "homeGoals": None, "awayGoals": None,
             "kickoff": "2026-12-29T15:00:00Z", "timeKnown": True, "season": None},
            {"date": "2027-03-15", "home": "B", "away": "C", "homeGoals": None, "awayGoals": None,
             "kickoff": "2027-03-15T15:00:00Z", "timeKnown": True, "season": None},
        ]
        results, fixtures = collector.split_results_fixtures(parsed, NOW, days=3)
        self.assertEqual(len(results), 1)
        self.assertEqual([f["date"] for f in fixtures], ["2026-12-29"])


class OpenMatchdayTests(unittest.TestCase):
    def table(self, *names):
        return collector.build_table([
            {"home": names[0], "away": names[1], "homeGoals": 1, "awayGoals": 0}
        ]) + [{"name": n, "id": collector.norm_team(n), "played": 1, "won": 0, "drawn": 0,
               "lost": 1, "gf": 0, "ga": 1, "points": 0, "gd": -1, "rank": i + 2}
              for i, n in enumerate(names[2:])]

    def test_rapprochement_des_noms(self):
        table = self.table("Manchester City", "Arsenal", "Nottingham Forest", "Wolves", "QPR")
        self.assertEqual(collector.reconcile_team("Manchester City", table), "Manchester City")
        self.assertEqual(collector.reconcile_team("Man City", table), "Manchester City")
        self.assertEqual(collector.reconcile_team("Nott'm Forest", table), "Nottingham Forest")
        self.assertEqual(collector.reconcile_team("Wolverhampton", table), "Wolves")
        self.assertEqual(collector.reconcile_team("Queens Park Rangers", table), "QPR")
        self.assertIsNone(collector.reconcile_team("Équipe inconnue", table))

    def test_rapprochement_des_abreviations_football_data(self):
        table = self.table("Blackburn Rovers", "Bristol City", "Bristol Rovers", "Sheffield Wednesday",
                           "Sheffield United", "Manchester City", "Manchester United", "Sporting CP",
                           "Paris Saint-Germain")
        cases = {
            "Blackburn": "Blackburn Rovers",
            "Bristol City": "Bristol City",
            "Bristol Rovers": "Bristol Rovers",
            "Sheff Wed": "Sheffield Wednesday",
            "Sheff Utd": "Sheffield United",
            "Man City": "Manchester City",
            "Man Utd": "Manchester United",
            "Sp Lisbon": "Sporting CP",
            "Paris SG": "Paris Saint-Germain",
        }
        for source, expected in cases.items():
            self.assertEqual(collector.reconcile_team(source, table), expected, source)

    def test_rapprochement_refuse_les_ambiguites(self):
        table = self.table("Bristol City", "Bristol Rovers")
        self.assertIsNone(collector.reconcile_team("Bristol", table))
        self.assertIsNone(collector.reconcile_team("", table))

    def test_index_open_matchday_lit_les_deux_formats_de_date(self):
        pages = {
            "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data/ENG_2_championship/fixtures_2627.csv":
                b"gw,date,time,home,away\n12,29/12/2026,19:45,Man City,Arsenal\n"
                b"13,2027-01-02,15:00,Wolves,QPR\n14,15/03/2027,15:00,Arsenal,Wolves\n",
        }
        index = collector.build_omd_index(FakeFetch(pages), NOW, days=7, season="2627", only={"eng.2"})
        self.assertEqual(list(index), ["eng.2"])
        rows = index["eng.2"]
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["kickoff"], "2026-12-29T19:45:00Z")
        self.assertEqual(rows[1]["date"], "2027-01-02")
        self.assertFalse(index.get("eng.1"))

    def test_fusion_ajoute_les_affiches_reconnues_et_ignore_les_autres(self):
        table = self.table("Manchester City", "Arsenal")
        declared = [{"home": "Manchester City", "away": "Arsenal", "date": "2026-12-29",
                     "kickoff": "2026-12-29T20:00:00Z", "timeKnown": True}]
        extra = [
            {"home": "Man City", "away": "Arsenal", "date": "2026-12-29",
             "kickoff": "2026-12-29T19:45:00Z", "timeKnown": True},       # doublon
            {"home": "Arsenal", "away": "Manchester City", "date": "2027-01-02",
             "kickoff": "2027-01-02T15:00:00Z", "timeKnown": True},       # nouveau
            {"home": "Club Fantôme", "away": "Arsenal", "date": "2027-01-03",
             "kickoff": "2027-01-03T15:00:00Z", "timeKnown": True},       # inconnu
        ]
        merged = collector.merge_fixtures(declared, extra, table, "open-matchday")
        self.assertEqual(len(merged), 2)
        self.assertEqual(merged[1]["source"], "open-matchday")
        self.assertEqual(merged[1]["home"], "Arsenal")
        self.assertEqual(merged[1]["away"], "Manchester City")


class FixtureCalendarTests(unittest.TestCase):
    def test_index_du_calendrier_filtre_la_fenetre(self):
        text = (
            "Div,Date,Time,HomeTeam,AwayTeam\n"
            "E1,29/12/2026,19:45,Alpha,Gamma\n"
            "E1,02/01/2027,15:00,Delta,Epsilon\n"
            "D2,29/12/2026,,Alpha,Gamma\n"
        )
        fetch = FakeFetch({"https://www.football-data.co.uk/fixtures.csv": text.encode()})
        index = collector.build_fixture_index(fetch, NOW, days=3)
        self.assertEqual(sorted(index), ["D2", "E1"])
        self.assertEqual(len(index["E1"]), 1)
        self.assertEqual(index["E1"][0]["kickoff"], "2026-12-29T19:45:00Z")
        self.assertFalse(index["D2"][0]["timeKnown"])
        self.assertEqual(index["D2"][0]["kickoff"], "2026-12-29T15:00:00Z")

    def test_calendrier_indisponible_ne_casse_rien(self):
        index = collector.build_fixture_index(FakeFetch({}), NOW, days=3)
        self.assertEqual(index, {})

    def test_collecte_utilise_le_calendrier_officiel(self):
        # CSV de saison sans aucune ligne « à venir » : seul fixtures.csv fournit l'affiche
        season = csv_main(*[
            f"E1,{1 + r * 7:02d}/08/2026,15:00,Alpha,Delta,2,0,H" for r in range(6)
        ], *[
            f"E1,{1 + r * 7:02d}/08/2026,15:00,Epsilon,Gamma,1,0,H" for r in range(6)
        ], *[
            f"E1,{4 + r * 7:02d}/08/2026,15:00,Gamma,Alpha,0,3,A" for r in range(6)
        ])
        pages = {
            "https://www.football-data.co.uk/mmz4281/2627/E1.csv": season,
            "https://www.football-data.co.uk/mmz4281/2526/E1.csv": history_csv(),
            "https://www.football-data.co.uk/fixtures.csv": (
                "Div,Date,Time,HomeTeam,AwayTeam\n"
                "E1,29/12/2026,20:00,Alpha,Gamma\n"
                "E1,29/12/2026,20:00,Delta,Epsilon\n"
            ).encode(),
        }
        fetch = FakeFetch(pages)
        index = collector.build_fixture_index(fetch, NOW, days=3)
        league = next(l for l in collector.FD_MAIN_LEAGUES if l["code"] == "E1")
        result = collector.collect_fd_main(fetch, league, NOW, days=3, fixtures_by_division=index)
        names = sorted((m["home"]["name"], m["away"]["name"]) for m in result["matches"])
        self.assertEqual(names, [("Alpha", "Gamma"), ("Delta", "Epsilon")])
        verdict = python_signal(result["matches"][0] if result["matches"][0]["home"]["name"] == "Alpha" else result["matches"][1])
        self.assertEqual(verdict["status"], "signal")
        self.assertEqual(verdict["pick"], "1X")


class HistoryDepthTests(unittest.TestCase):
    """L'historique remonte désormais plusieurs saisons pour le face-à-face."""

    def pages(self):
        def season(code, year, day):
            return csv_main(
                f"E1,{day:02d}/09/{year},15:00,Alpha,Beta,2,0,H",
                f"E1,{day + 3:02d}/09/{year},15:00,Beta,Alpha,1,1,D",
                f"E1,{day:02d}/10/{year},15:00,Alpha,Delta,1,0,H",
                f"E1,{day:02d}/10/{year},15:00,Beta,Gamma,0,1,A",
            )
        return {
            "https://www.football-data.co.uk/mmz4281/2627/E1.csv": season("2627", 2026, 1),
            "https://www.football-data.co.uk/mmz4281/2526/E1.csv": season("2526", 2025, 1),
            "https://www.football-data.co.uk/mmz4281/2425/E1.csv": season("2425", 2024, 1),
            "https://www.football-data.co.uk/mmz4281/2324/E1.csv": season("2324", 2023, 1),
        }

    def test_historique_profond_nourrit_le_face_a_face(self):
        league = next(l for l in collector.FD_MAIN_LEAGUES if l["code"] == "E1")
        fetch = FakeFetch(self.pages())
        profondeur = collector.collect_fd_main(fetch, league, NOW, days=3, seasons=8)
        assert profondeur["squad"] is not None
        shallow = collector.collect_fd_main(FakeFetch(self.pages()), league, NOW, days=3, seasons=1)
        def pair_counts(squad):
            index = {team["id"]: position for position, team in enumerate(squad["teams"])}
            first, second = sorted((index["alpha"], index["beta"]))
            row = next(r for r in squad["pairs"] if r[0] == first and r[1] == second)
            return sum(row[2:5])

        # avec 4 saisons chargées, Alpha–Beta a 8 rencontres ; avec 1 saison, 2
        self.assertEqual(pair_counts(profondeur["squad"]), 8)
        self.assertEqual(pair_counts(shallow["squad"]), 2)
        # le classement, lui, reste celui de la saison en cours
        self.assertEqual(profondeur["teamCount"], shallow["teamCount"])

    def test_profondeur_par_defaut(self):
        self.assertEqual(collector.HISTORY_SEASONS, 8)
        self.assertEqual(collector.fd_season_codes(2026, 3), ["2627", "2526", "2425"])


class ResilienceTests(unittest.TestCase):
    """Une division qui échoue ne doit pas emporter toute la collecte."""

    def test_une_division_en_erreur_n_arrete_pas_les_autres(self):
        original = collector.collect_fd_main
        cassee = next(league["id"] for league in collector.FD_MAIN_LEAGUES if league["code"] == "E0")
        intacte = next(league["id"] for league in collector.FD_MAIN_LEAGUES if league["code"] == "E1")

        def boom(fetch, league, *args, **kwargs):
            if league["id"] == cassee:
                raise ValueError("source cassée")
            return original(fetch, league, *args, **kwargs)

        collector.collect_fd_main = boom
        try:
            snapshot = collector.collect(now=NOW, days=3, fetch=FakeFetch(main_pages()),
                                         only={cassee, intacte}, seasons=1)
        finally:
            collector.collect_fd_main = original

        statuts = {league["id"]: league["status"] for league in snapshot["leagues"]}
        self.assertEqual(statuts[cassee], "error")
        self.assertEqual(statuts[intacte], "ok")
        self.assertTrue(any("source cassée" in w for w in snapshot["warnings"]))
        detail = next(l["detail"] for l in snapshot["leagues"] if l["id"] == cassee)
        self.assertIn("source cassée", detail)


class CollectorIntegrationTests(unittest.TestCase):
    def test_collecte_fd_et_criteres(self):
        fetch = FakeFetch(main_pages())
        league = next(l for l in collector.FD_MAIN_LEAGUES if l["code"] == "E1")
        result = collector.collect_fd_main(fetch, league, NOW, days=3)
        # la seule affiche est Alpha–Gamma le 29/12 (Delta–Alpha est hors fenêtre)
        self.assertEqual(len(result["matches"]), 1)
        match = result["matches"][0]
        self.assertEqual(match["home"]["name"], "Alpha")
        self.assertEqual(match["away"]["name"], "Gamma")
        self.assertEqual(match["kickoff"], "2026-12-29T20:00:00Z")
        self.assertEqual(match["league"]["tier"], "D2")
        self.assertGreaterEqual(match["standings"]["home"]["points"], 18)
        self.assertGreaterEqual(len(match["h2h"]["meetings"]), 6)
        self.assertTrue(any(m["date"] < "2026-08-01" for m in match["h2h"]["meetings"]))
        verdict = python_signal(match)
        self.assertEqual(verdict["status"], "signal")
        self.assertEqual(verdict["pick"], "1X")
        self.assertGreaterEqual(verdict["h2hGap"], 4)
        self.assertGreaterEqual(verdict["recentWins"], 2)

    def test_ligue_sans_affiche_est_signalee(self):
        fetch = FakeFetch({})
        league = collector.FD_MAIN_LEAGUES[0]
        result = collector.collect_fd_main(fetch, league, NOW, days=3)
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["matches"], [])

    def test_collect_sans_cle_liste_les_ligues_africaines(self):
        fetch = FakeFetch(main_pages())
        snapshot = collector.collect(now=NOW, days=3, api_key=None, fetch=fetch, only={"eng.2", "egy.1"})
        self.assertEqual(snapshot["mode"], "live")
        statuses = {league["id"]: league["status"] for league in snapshot["leagues"]}
        self.assertEqual(statuses["egy.1"], "missing-key")
        self.assertEqual(statuses["eng.2"], "ok")
        self.assertTrue(any("API_FOOTBALL_KEY" in w for w in snapshot["warnings"]))
        json.dumps(snapshot)  # sérialisable

    def test_api_football_avec_reponses_simulees(self):
        fixtures = {
            "response": [
                {
                    "fixture": {"id": 1, "date": "2026-12-29T17:00:00+00:00"},
                    "league": {"id": 307},
                    "teams": {"home": {"id": 10, "name": "Al Hilal"}, "away": {"id": 20, "name": "Al Riyadh"}},
                }
            ]
        }
        standings = {
            "response": [{
                "league": {"standings": [[
                    {"rank": 1, "points": 44, "all": {"played": 20, "win": 14, "draw": 2, "lose": 4, "goals": {"for": 45, "against": 18}},
                     "team": {"id": 10, "name": "Al Hilal"}},
                    {"rank": 12, "points": 19, "all": {"played": 20, "win": 5, "draw": 4, "lose": 11, "goals": {"for": 20, "against": 33}},
                     "team": {"id": 20, "name": "Al Riyadh"}},
                ]]}
            }]
        }
        h2h = {"response": [
            {"fixture": {"date": "2026-05-01T17:00:00+00:00"}, "teams": {"home": {"name": "Al Hilal"}, "away": {"name": "Al Riyadh"}}, "goals": {"home": 3, "away": 0}},
            {"fixture": {"date": "2025-12-01T17:00:00+00:00"}, "teams": {"home": {"name": "Al Riyadh"}, "away": {"name": "Al Hilal"}}, "goals": {"home": 0, "away": 2}},
            {"fixture": {"date": "2025-06-01T17:00:00+00:00"}, "teams": {"home": {"name": "Al Hilal"}, "away": {"name": "Al Riyadh"}}, "goals": {"home": 2, "away": 0}},
            {"fixture": {"date": "2025-01-01T17:00:00+00:00"}, "teams": {"home": {"name": "Al Riyadh"}, "away": {"name": "Al Hilal"}}, "goals": {"home": 1, "away": 4}},
            {"fixture": {"date": "2024-08-01T17:00:00+00:00"}, "teams": {"home": {"name": "Al Hilal"}, "away": {"name": "Al Riyadh"}}, "goals": {"home": 1, "away": 0}},
        ]}
        leagues = {"response": [{
            "league": {"id": 307, "name": "Saudi Pro League"},
            "country": {"name": "Saudi Arabia"},
            "seasons": [{"year": 2026}, {"year": 2025}],
        }]}
        pages = {
            "https://v3.football.api-sports.io/leagues": json.dumps(leagues).encode(),
            "https://v3.football.api-sports.io/fixtures?": json.dumps(fixtures).encode(),
            "https://v3.football.api-sports.io/standings": json.dumps(standings).encode(),
            "https://v3.football.api-sports.io/fixtures/headtohead": json.dumps(h2h).encode(),
        }
        fetch = FakeFetch(pages)
        spec = next(s for s in collector.API_LEAGUES if s["id"] == "ksa.1")
        result = collector.collect_api_league(
            fetch, "clé-test", spec, NOW, days=3,
            league_cache={}, h2h_cache={}, calls=[0], max_calls=20,
        )
        self.assertEqual(result["status"], "ok")
        self.assertEqual(len(result["matches"]), 1)
        match = result["matches"][0]
        self.assertEqual(match["kickoff"], "2026-12-29T17:00:00Z")
        self.assertEqual(match["league"]["confederation"], "AFC")
        self.assertEqual(match["standings"]["home"]["points"], 44)
        verdict = python_signal(match)
        self.assertEqual(verdict["status"], "signal")
        self.assertEqual(verdict["pick"], "1X")

    def test_validate_snapshot_refuse_une_simulation_en_mode_reel(self):
        snapshot = {
            "schemaVersion": 1, "mode": "live", "matches": [{
                "kickoff": "2026-12-29T17:00:00Z", "home": {"name": "A"}, "away": {"name": "B"},
                "h2h": {"meetings": []}, "simulated": True,
            }], "leagues": [],
        }
        with self.assertRaises(ValueError):
            collector.validate_snapshot(snapshot)
        demo_snapshot = {**snapshot, "mode": "demo"}
        self.assertEqual(collector.validate_snapshot(demo_snapshot)["mode"], "demo")

    def test_validate_snapshot_refuse_une_cle_dans_le_json(self):
        snapshot = {
            "schemaVersion": 1, "mode": "live", "matches": [], "leagues": [],
            "providers": [{"id": "api", "name": "API", "url": "x-apisports-key: 0123456789abcdef"}],
        }
        with self.assertRaises(ValueError):
            collector.validate_snapshot(snapshot)


class DemoSnapshotTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = demo.build_demo(start=date(2026, 12, 28), days=3)
        cls.by_day: dict[str, list[dict]] = {}
        for match in cls.snapshot["matches"]:
            cls.by_day.setdefault(match["kickoff"][:10], []).append(match)

    def test_toutes_les_affiches_sont_marquees_simulees(self):
        self.assertEqual(self.snapshot["mode"], "demo")
        self.assertTrue(self.snapshot["matches"])
        self.assertTrue(all(m["simulated"] is True for m in self.snapshot["matches"]))
        self.assertTrue(all(m["provider"] for m in self.snapshot["matches"]))
        collector.validate_snapshot(self.snapshot)

    def test_au_moins_cinq_signaux_par_jour(self):
        self.assertEqual(sorted(self.by_day), ["2026-12-28", "2026-12-29", "2026-12-30"])
        for day, matches in self.by_day.items():
            signals = [m for m in matches if python_signal(m)["status"] == "signal"]
            self.assertGreaterEqual(len(signals), 5, f"{day} : {len(signals)} signal(aux)")

    def test_la_demo_illustre_les_autres_verdicts(self):
        statuses = [python_signal(m)["status"] for m in self.snapshot["matches"]]
        self.assertIn("conflit", statuses)
        self.assertIn("partial", statuses)
        self.assertIn("insufficient", statuses)

    def test_points_coherents_avec_les_victoires_et_nuls(self):
        for match in self.snapshot["matches"]:
            for side in ("home", "away"):
                row = match["standings"][side]
                if not row:
                    continue
                self.assertEqual(row["points"], row["won"] * 3 + row["drawn"])
                self.assertEqual(row["played"], row["won"] + row["drawn"] + row["lost"])

    def test_les_meetings_sont_anteriorieurs_au_coup_d_envoi(self):
        for match in self.snapshot["matches"]:
            for meeting in match["h2h"]["meetings"]:
                self.assertLess(meeting["date"], match["kickoff"][:10])
                self.assertIn(meeting["homeId"], (match["home"]["id"], match["away"]["id"]))
                self.assertIn(meeting["awayId"], (match["home"]["id"], match["away"]["id"]))

    def test_fallback_js_exporte_les_donnees(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            path = demo.write_fallback(self.snapshot, Path(tmp) / "fallback.js")
            text = path.read_text(encoding="utf-8")
            self.assertIn("export const FALLBACK_DATA = ", text)
            self.assertIn('"simulated":true', text)
            self.assertIn("FALLBACK_META", text)


class SquadTests(unittest.TestCase):
    """Classe + face-à-face publiés pour l'étude manuelle d'une confrontation."""

    RESULTS = [
        {"date": "2026-01-10", "home": "Alpha", "away": "Beta", "homeGoals": 2, "awayGoals": 0},
        {"date": "2026-03-10", "home": "Beta", "away": "Alpha", "homeGoals": 1, "awayGoals": 1},
        {"date": "2026-05-10", "home": "Alpha", "away": "Beta", "homeGoals": 0, "awayGoals": 3},
        {"date": "2026-06-10", "home": "Beta", "away": "Alpha", "homeGoals": 0, "awayGoals": 2},
        {"date": "2026-07-10", "home": "Gamma", "away": "Beta", "homeGoals": 1, "awayGoals": 0},
        {"date": "2026-08-10", "home": "Alpha", "away": "Beta", "homeGoals": None, "awayGoals": None},
    ]

    def squad(self, recent_window=5):
        played = [r for r in self.RESULTS if r["homeGoals"] is not None]
        table = collector.build_table(played)
        return collector.build_squad(table, self.RESULTS, recent_window=recent_window)

    def test_paires_agregees_et_orientees(self):
        squad = self.squad()
        self.assertIsNotNone(squad)
        teams = squad["teams"]
        index = {team["id"]: position for position, team in enumerate(teams)}
        alpha, beta = index["alpha"], index["beta"]
        first, second = min(alpha, beta), max(alpha, beta)
        row = next(r for r in squad["pairs"] if r[0] == first and r[1] == second)
        wins_first, wins_second, draws = row[2], row[3], row[4]
        # Alpha gagne 2 fois (2-0 et 0-2 à l'extérieur), Beta 1 fois, 1 nul
        expected_first = 2 if alpha < beta else 1
        expected_second = 1 if alpha < beta else 2
        self.assertEqual((wins_first, wins_second, draws), (expected_first, expected_second, 1))
        self.assertEqual(row[6], "2026-06-10", "dernière confrontation jouée")
        self.assertEqual(len(row[5]), 4, "4 confrontations jouées")

    def test_fenetre_recente_limitee_et_plus_recente_en_tete(self):
        squad = self.squad(recent_window=2)
        row = next(r for r in squad["pairs"] if len(r) == 7)
        self.assertEqual(len(row[5]), 2)
        self.assertEqual(squad["recentWindow"], 2)
        self.assertEqual(squad["played"], 5)

    def test_squad_absente_sans_resultat(self):
        self.assertIsNone(collector.build_squad([], []))
        table = collector.build_table([])
        self.assertIsNone(collector.build_squad(table, []))

    def test_squad_refusee_si_paire_incoherente(self):
        played = [r for r in self.RESULTS if r["homeGoals"] is not None]
        table = collector.build_table(played)
        snapshot = {
            "schemaVersion": collector.SCHEMA_VERSION, "mode": "live", "status": "ok",
            "leagues": [{"id": "x.1", "squad": {"teams": [{"id": "alpha", "name": "Alpha"}],
                                               "pairs": [[0, 0, 1, 0, 0, "H", "2026-01-10"]]}}],
            "matches": [],
        }
        with self.assertRaises(ValueError):
            collector.validate_snapshot(snapshot)
        self.assertTrue(table)


class OmdLeagueTests(unittest.TestCase):
    """Divisions anglaises basses servies uniquement par open-matchday."""

    SPEC = next(l for l in collector.OMD_LEAGUES if l["id"] == "eng.7.isthmian")

    def pages(self):
        results = "gw,date,time,home,away,ft_home,ft_away,ft_result\n"
        results += "".join(
            f"{gw},2026-{month:02d}-{day:02d},14:00,Alpha,Beta,2,0,H\n"
            for gw, (month, day) in enumerate([(10, 27), (11, 10), (11, 24), (12, 8)], start=1)
        )
        results += "5,2026-12-20,14:00,Beta,Alpha\n"          # ligne sans score : ignorée
        results += "4,2026-12-01,14:00,Gamma,Beta,1,1,D\n"     # Gamma entre au classement
        fixtures = ("gw,date,time,home,away\n"
                    "6,2026-12-29,14:00,Alpha,Gamma\n"
                    "7,2027-01-05,14:00,Gamma,Alpha\n"       # hors fenêtre
                    "8,2026-12-30,14:00,Inconnu,Beta\n")     # équipe hors classement
        base = f"{collector.OMD_BASE}/{self.SPEC['slug']}"
        return {
            f"{base}/results_2627.csv": results.encode(),
            f"{base}/fixtures_2627.csv": fixtures.encode(),
        }

    def test_collecte_resultats_calendrier_et_classe(self):
        result = collector.collect_omd_league(FakeFetch(self.pages()), self.SPEC, NOW, days=7)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["teamCount"], 3)          # Alpha, Beta, Gamma
        self.assertEqual(len(result["matches"]), 1)        # hors fenêtre et équipe inconnue écartées
        self.assertEqual(result["matches"][0]["home"]["name"], "Alpha")
        self.assertEqual(result["matches"][0]["provider"], "open-matchday")
        self.assertEqual(result["matches"][0]["league"]["tier"], "D7")
        self.assertIn("résultats depuis le 27/10/2026", result["detail"])
        self.assertEqual(len(result["matches"][0]["h2h"]["meetings"]), 0)  # Alpha et Gamma ne se sont pas rencontrés
        self.assertIsNotNone(result["squad"])
        squads = {team["id"]: index for index, team in enumerate(result["squad"]["teams"])}
        self.assertEqual(len(result["squad"]["pairs"]), 2)  # Alpha-Beta et Beta-Gamma
        self.assertIn(sorted([squads["alpha"], squads["beta"]]), [pair[:2] for pair in result["squad"]["pairs"]])

    def test_fichier_absent_ne_casse_rien(self):
        result = collector.collect_omd_league(FakeFetch({}), self.SPEC, NOW, days=7)
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["matches"], [])


class EuropeanCatalogTests(unittest.TestCase):
    """Championnats européens ajoutés via les fichiers « new/ » de football-data."""

    NEW_IDS = ["aut.1", "den.1", "fin.1", "irl.1", "nor.1", "pol.1", "rou.1",
               "rus.1", "swe.1", "swz.1", "usa.1"]

    def test_catalogue_complet_et_sans_doublon(self):
        for league_id in self.NEW_IDS:
            self.assertIn(league_id, [l["id"] for l in collector.FD_NEW_LEAGUES], league_id)
        ids = ([l["id"] for l in collector.FD_MAIN_LEAGUES]
               + [l["id"] for l in collector.FD_NEW_LEAGUES]
               + [l["id"] for l in collector.API_LEAGUES])
        self.assertEqual(len(ids), len(set(ids)), "identifiants de championnat dupliqués")
        # chaque championnat gratuit dispose d'un calendrier open-matchday, sauf l'Irlande
        for league in collector.FD_MAIN_LEAGUES + collector.FD_NEW_LEAGUES:
            if league["id"] == "irl.1":
                self.assertNotIn("irl.1", collector.OMD_SLUGS)
                continue
            self.assertIn(league["id"], collector.OMD_SLUGS, league["id"])

    def test_codes_de_fichiers_football_data(self):
        # football-data.co.uk abrège le Danemark en DNK (pas DEN) et la Suisse en SWZ
        codes = {l["id"]: l["code"] for l in collector.FD_NEW_LEAGUES}
        self.assertEqual(codes["den.1"], "DNK")
        self.assertEqual(codes["swz.1"], "SWZ")
        for league_id, code in codes.items():
            self.assertRegex(code, r"^[A-Z]{3}$", league_id)

    def test_division_dominante_d_un_fichier_melange(self):
        rows = [
            {"League": "Liga MX"} for _ in range(4)
        ] + [
            {"League": "Ascenso MX"} for _ in range(2)
        ]
        self.assertEqual(collector.dominant_division(rows), "Liga MX")
        self.assertIsNone(collector.dominant_division([{"League": "Liga MX"}] * 3))
        self.assertIsNone(collector.dominant_division([{"Date": "01/08/2026"}]))

    def test_collecte_new_ignore_la_seconde_division(self):
        header = "Country,League,Season,Date,Time,Home,Away,HG,AG,Res\n"
        rows = []
        for index in range(6):
            day = 1 + index * 7
            rows.append(f"Austria,Bundesliga,2026,{day:02d}/08/2026,18:00,Alpha,Delta,2,0,H")
            rows.append(f"Austria,Bundesliga,2026,{day:02d}/08/2026,18:00,Epsilon,Gamma,1,0,H")
            rows.append(f"Austria,2. Liga,2026,{day:02d}/08/2026,18:00,Zeta,Eta,1,0,H")
        rows.append("Austria,Bundesliga,2026,29/12/2026,18:00,Alpha,Gamma,,")
        csv = (header + "\n".join(rows) + "\n").encode()
        fetch = FakeFetch({"https://www.football-data.co.uk/new/AUT.csv": csv})
        league = next(l for l in collector.FD_NEW_LEAGUES if l["id"] == "aut.1")
        result = collector.collect_fd_new(fetch, league, NOW, days=7)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["teamCount"], 4)  # Zeta et Eta (2. Liga) écartés
        self.assertIn("division « Bundesliga »", result["detail"])
        self.assertEqual([m["home"]["name"] for m in result["matches"]], ["Alpha"])

    def test_rapprochement_des_noms_europeens(self):
        names = ["Red Bull Salzburg", "FC København", "Rosenborg", "Young Boys",
                 "Los Angeles Galaxy", "Legia Warszawa", "Ferencváros"]
        table = collector.build_table([
            {"home": names[0], "away": names[1], "homeGoals": 1, "awayGoals": 0}
        ]) + [{"name": n, "id": collector.norm_team(n), "played": 1, "won": 0, "drawn": 0,
               "lost": 1, "gf": 0, "ga": 1, "points": 0, "gd": -1, "rank": i + 2}
              for i, n in enumerate(names[2:])]
        cases = {
            "Salzburg": "Red Bull Salzburg",
            "FC Copenhagen": "FC København",
            "Rosenborg BK": "Rosenborg",
            "BSC Young Boys": "Young Boys",
            "LA Galaxy": "Los Angeles Galaxy",
            "Legia Warsaw": "Legia Warszawa",
        }
        for source, expected in cases.items():
            self.assertEqual(collector.reconcile_team(source, table), expected, source)


if __name__ == "__main__":
    unittest.main()
