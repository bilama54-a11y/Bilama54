"""Tests sans réseau ni vraie clé API."""
import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import matchlab_provider as provider
from serve_matchlab import Handler


def fixture(id=10, day='2026-12-05T20:00:00+00:00', home=1, away=2, status='NS', goals=(None, None), league=61):
    return {'fixture': {'id': id, 'date': day, 'status': {'short': status}},
            'teams': {'home': {'id': home, 'name': 'Toulouse'}, 'away': {'id': away, 'name': 'Rennes'}},
            'league': {'id': league, 'season': 2026, 'name': 'Ligue 1'},
            'goals': {'home': goals[0], 'away': goals[1]}}


class ProviderTests(unittest.TestCase):
    def test_null_percent_zero_and_invalid(self):
        self.assertIsNone(provider.numeric(None))
        self.assertIsNone(provider.numeric('absent'))
        self.assertIsNone(provider.numeric('NaN'))
        self.assertIsNone(provider.numeric(-3))
        self.assertEqual(provider.numeric('38%'), 38)
        self.assertEqual(provider.numeric(0), 0)
        self.assertEqual(provider.numeric('2.38'), 2.38)

    @patch.dict(os.environ, {}, clear=True)
    def test_missing_key_fails_without_network(self):
        with self.assertRaises(provider.ProviderError):
            provider.request('fixtures', id=10)

    @patch.object(provider, 'request')
    def test_filter_league_without_guessing_season(self, request):
        request.return_value = [fixture(), fixture(league=39)]
        data = provider.fixtures('2026-12-05', 61)
        self.assertEqual(len(data['fixtures']), 1)
        self.assertEqual(data['mode'], 'live')
        request.assert_called_once_with('fixtures', date='2026-12-05', timezone='UTC')

    @patch.object(provider, 'request')
    def test_history_excludes_target_future_and_live(self, request):
        request.return_value = [fixture(1, '2026-12-04T20:00:00+00:00', status='FT', goals=(2, 1)),
                                fixture(2, '2026-12-06T20:00:00+00:00', status='FT', goals=(4, 0)),
                                fixture(), fixture(3, '2026-12-03T20:00:00+00:00', status='1H')]
        team, rows, history = provider.team_history(fixture(), 'home')
        self.assertEqual(team, 1)
        self.assertEqual(len(rows), 1)
        self.assertEqual(history[0]['gf'], 2)
        self.assertEqual(history[0]['ga'], 1)

    @patch.object(provider, 'request')
    def test_aggregate_keeps_missing_distinct_from_zero(self, request):
        request.return_value = [{'team': {'id': 1}, 'statistics': [
            {'type': 'Ball Possession', 'value': '38%'},
            {'type': 'expected_goals', 'value': None},
            {'type': 'Offsides', 'value': 0},
            {'type': 'Unsupported Metric', 'value': 99}]}]
        stats, counts, warnings = provider.aggregate(1, [fixture(status='FT')])
        self.assertEqual(stats, {'possession': 38, 'offsides': 0})
        self.assertEqual(counts, {'possession': 1, 'offsides': 1})
        self.assertEqual(warnings, [])

    @patch.object(provider, 'request')
    def test_partial_quota_failure_is_explicit(self, request):
        request.side_effect = provider.ProviderError('quota')
        stats, counts, warnings = provider.aggregate(1, [fixture(status='FT')])
        self.assertFalse(stats)
        self.assertFalse(counts)
        self.assertTrue(warnings)

    @patch.object(provider, 'request')
    def test_finished_fixture_uses_final_stats_without_prediction_history(self, request):
        request.side_effect = [[fixture(status='FT', goals=(3, 2))], [
            {'team': {'id': 1}, 'statistics': [{'type': 'Total Shots', 'value': 9}]},
            {'team': {'id': 2}, 'statistics': [{'type': 'Total Shots', 'value': 22}]}]]
        data = provider.analysis(10)
        f = data['fixtures'][0]
        self.assertEqual(f['score'], [3, 2])
        self.assertEqual(f['stats']['shots'], [9, 22])
        self.assertEqual(f['history'], {})
        self.assertEqual(request.call_count, 2)


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f'http://127.0.0.1:{cls.server.server_port}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def test_health_has_no_secrets(self):
        with patch.dict(os.environ, {'API_FOOTBALL_KEY': 'not-a-real-secret'}):
            with urllib.request.urlopen(self.base+'/api/health') as r:
                raw = r.read().decode()
                self.assertTrue(json.loads(raw)['configured'])
                self.assertNotIn('not-a-real-secret', raw)

    def test_validation_and_unknown_route(self):
        for path, code in [('/api/fixtures?date=bad', 400),
                           ('/api/fixtures?date=2026-02-31&league=61', 400),
                           ('/api/fixtures?date=2026-12-04&league=1', 400),
                           ('/api/analysis?id=../../etc/passwd', 400),
                           ('/api/unknown', 404), ('/.env', 404)]:
            with self.subTest(path=path), self.assertRaises(urllib.error.HTTPError) as error:
                urllib.request.urlopen(self.base+path)
            self.assertEqual(error.exception.code, code)

    def test_static_entry_and_demo_are_served(self):
        with urllib.request.urlopen(self.base+'/') as r:
            self.assertIn('MatchLab', r.read().decode())
        with urllib.request.urlopen(self.base+'/data/demo.json') as r:
            self.assertEqual(json.load(r)['mode'], 'demo')


if __name__ == '__main__':
    unittest.main()
