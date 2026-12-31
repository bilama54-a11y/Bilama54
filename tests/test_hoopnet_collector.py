import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import update_hoopnet_data as collector  # noqa: E402


NOW = datetime(2026, 12, 31, 12, 0, tzinfo=timezone.utc)


def event(state="pre", completed=False, home_score="0", away_score="0"):
    return {
        "id": "event-1",
        "date": "2026-12-31T20:00:00Z",
        "competitions": [{
            "status": {"type": {"state": state, "completed": completed}},
            "competitors": [
                {"homeAway": "home", "score": home_score, "team": {"abbreviation": "PHO"}},
                {"homeAway": "away", "score": away_score, "team": {"abbreviation": "BRK"}},
            ],
        }],
    }


class HoopNetCollectorTests(unittest.TestCase):
    def test_team_aliases_and_upcoming_fixture(self):
        fixtures, results = collector.parse_events(
            {"events": [event()]}, NOW, NOW.replace(hour=23)
        )
        self.assertEqual(results, [])
        self.assertEqual(len(fixtures), 1)
        self.assertEqual(fixtures[0]["homeId"], "PHX")
        self.assertEqual(fixtures[0]["awayId"], "BKN")
        self.assertEqual(fixtures[0]["kickoffUtc"], "2026-12-31T20:00:00Z")

    def test_completed_result_and_winner(self):
        fixtures, results = collector.parse_events(
            {"events": [event("post", True, "100", "110")]}, NOW, NOW.replace(hour=23)
        )
        self.assertEqual(fixtures, [])
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["winnerId"], "BKN")
        self.assertEqual(results[0]["homeScore"], 100)

    def test_empty_range_falls_back_to_daily_requests(self):
        calls = []

        def fake_fetch(url, timeout=30):
            calls.append(url)
            if "dates=20261224-20270114" in url:
                return {"events": []}
            if "dates=20261231" in url:
                return {"events": [event()]}
            return {"events": []}

        with patch.object(collector, "fetch_json", fake_fetch):
            fixtures, results, source = collector.collect_espn_games(NOW)
        self.assertEqual(len(fixtures), 1)
        self.assertEqual(results, [])
        self.assertTrue(any("dates=20261231" in call for call in calls))
        self.assertIn("ESPN", source)

    def test_espn_exact_counters_are_preferred_over_averages(self):
        entries = []
        for team in collector.TEAMS:
            entries.append({
                "team": {"abbreviation": team[1]},
                "stats": [
                    {"name": "wins", "value": 5},
                    {"name": "losses", "value": 5},
                    {"name": "pointsFor", "value": 1001},
                    {"name": "pointsAgainst", "value": 999},
                    {"name": "avgPointsFor", "value": 1},
                    {"name": "avgPointsAgainst", "value": 1},
                ],
            })
        with patch.object(collector, "fetch_json", return_value={"standings": {"entries": entries}}):
            teams, _ = collector.collect_espn_teams()
        bos = next(team for team in teams if team["id"] == "BOS")
        self.assertEqual((bos["pf"], bos["pa"]), (1001, 999))
        self.assertEqual((bos["p"], bos["pe"]), (100.1, 99.9))

    def test_thirty_unique_nba_teams(self):
        self.assertEqual(len(collector.TEAMS), 30)
        self.assertEqual(len({team[0] for team in collector.TEAMS}), 30)
        self.assertEqual(len({team[1] for team in collector.TEAMS}), 30)


if __name__ == "__main__":
    unittest.main()
