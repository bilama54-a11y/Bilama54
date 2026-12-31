"""Classements réels normalisés : calculs, cohérence, cache et non-publication des secrets."""
import copy
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from update_matchlab_goals import (DataError, LEAGUES, collect, game, normalize_api,
    normalize_fdo, normalize_oldb, public_snapshot, team, verify)

NOW = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)


def samples():
    teams, games = [], []
    for i in range(1, 11, 2):
        teams += [team(i, f'Team {i}', 1, 2, 1), team(i+1, f'Team {i+1}', 1, 1, 2)]
        games.append(game(i, i, i+1, '2026-11-30T18:00:00Z', 'FT', [2, 1]))
    games.append(game(20, 1, 2, '2026-12-05T18:00:00Z', 'NS'))
    return teams, games


def oldb():
    teams, games = samples()
    table = [{'teamInfoId': int(t['id']), 'teamName': t['name'], 'matches': t['played'], 'goals': t['gf'], 'opponentGoals': t['ga']} for t in teams]
    rows = [{'matchID': int(g['id']), 'leagueShortcut': 'pl', 'leagueSeason': 2026, 'matchDateTimeUTC': g['kickoff'], 'matchIsFinished': g['status'] == 'FT',
             'team1': {'teamId': int(g['homeId'])}, 'team2': {'teamId': int(g['awayId'])},
             'matchResults': [{'resultTypeKind': 'After90Minutes', 'pointsTeam1': g['score'][0], 'pointsTeam2': g['score'][1]}] if g['score'] else []} for g in games]
    return table, rows


class GoalTests(unittest.TestCase):
    def test_entire_balanced_table_matches_results(self):
        teams, games = samples()
        self.assertEqual(verify(teams, games, 2026, NOW), [])
        self.assertEqual(sum(t['gf'] for t in teams) / sum(t['played'] for t in teams), 1.5)

    def test_malformed_or_partial_tables_rejected(self):
        for mutate in (
            lambda t, g: t.pop(), lambda t, g: t[0].update(gf=3),
            lambda t, g: g.pop(0), lambda t, g: g.append(g[0]),
            lambda t, g: g[0].update(homeId='999'),
            lambda t, g: g[0].update(score=[None, 1]),
            lambda t, g: g[0].update(kickoff='2027-12-01T18:00:00Z'),
        ):
            t, g = samples(); mutate(t, g)
            with self.assertRaises(DataError):
                verify(t, g, 2026, NOW)

    def test_live_or_missing_results_suspend_selection(self):
        t, g = samples(); g[-1]['status'] = 'LIVE'
        self.assertTrue(verify(t, g, 2026, NOW))
        t, g = samples(); g[-1]['kickoff'] = '2026-12-03T18:00:00Z'
        self.assertTrue(verify(t, g, 2026, NOW))

    def test_oldb_normalization(self):
        table, rows = oldb()
        t, g = normalize_oldb(table, rows, 'pl', 2026)
        self.assertEqual(t, samples()[0]); self.assertEqual(g, samples()[1])
        rows[0]['leagueSeason'] = 2025
        with self.assertRaises(DataError):
            normalize_oldb(table, rows, 'pl', 2026)

    def test_api_normalization_and_no_merging_groups(self):
        table = {'response': [{'league': {'id': 61, 'season': 2026, 'standings': [[{'team': {'id': 1, 'name': 'A'}, 'all': {'played': 10, 'goals': {'for': 15, 'against': 15}}}]]}}]}
        matches = {'response': [{'league': {'id': 61, 'season': 2026}, 'fixture': {'id': 1, 'date': '2026-12-05T18:00:00Z', 'status': {'short': 'NS'}}, 'teams': {'home': {'id': 1}, 'away': {'id': 2}}, 'goals': {'home': None, 'away': None}}]}
        t, g = normalize_api(table, matches, 61, 2026)
        self.assertEqual(t[0]['gf'], 15); self.assertEqual(g[0]['status'], 'NS')
        table['response'][0]['league']['standings'].append([])
        with self.assertRaises(DataError): normalize_api(table, matches, 61, 2026)
        with self.assertRaises(DataError): normalize_api({'errors': {'token': 'rejected'}}, matches, 61, 2026)

    def test_fdo_normalization_season_and_total_only(self):
        table = {'competition': {'code': 'FL1'}, 'season': {'id': 2026, 'startDate': '2026-08-01'},
                 'standings': [{'type': 'TOTAL', 'stage': 'REGULAR_SEASON', 'group': None, 'table': [{'team': {'id': 1, 'name': 'A'}, 'playedGames': 10, 'goalsFor': 15, 'goalsAgainst': 15}]}]}
        matches = {'competition': {'code': 'FL1'}, 'matches': [{'id': 1, 'season': {'id': 2026}, 'homeTeam': {'id': 1}, 'awayTeam': {'id': 2}, 'utcDate': '2026-12-05T18:00:00Z', 'status': 'TIMED', 'score': {}}]}
        t, g = normalize_fdo(table, matches, 'FL1', 2026)
        self.assertEqual(t[0]['played'], 10); self.assertEqual(g[0]['status'], 'NS')
        matches['matches'][0]['season']['id'] = 2025
        with self.assertRaises(DataError): normalize_fdo(table, matches, 'FL1', 2026)
        table['standings'].append(copy.deepcopy(table['standings'][0]))
        with self.assertRaises(DataError): normalize_fdo(table, matches, 'FL1', 2026)

    def test_collection_no_key_only_two_free_leagues(self):
        calls = []
        def fetch(url, headers=None):
            calls.append((url, headers))
            table, games = oldb()
            if '/bl1/' in url:
                for g in games: g['leagueShortcut'] = 'bl1'
            return table if '/getbltable/' in url else games
        result = collect(now=NOW, fetch=fetch)
        self.assertEqual(len(calls), 4)
        self.assertEqual(len(result['leagues']), 10)
        ready = [r for r in result['leagues'] if r['status'] == 'ready']
        self.assertEqual({r['id'] for r in ready}, {'eng.1', 'ger.1'})
        self.assertEqual(ready[0]['collectedAt'], '2026-12-04T12:00:00Z')
        self.assertNotIn('score', ready[0]['fixtures'][0])

    def test_failure_preserves_original_timestamp_and_blocks_cached(self):
        def fetch(url, headers=None):
            t, g = oldb()
            if '/bl1/' in url:
                for row in g: row['leagueShortcut'] = 'bl1'
            return t if '/getbltable/' in url else g
        first = collect(now=NOW, fetch=fetch)
        def failure(*args): raise DataError('No network')
        later = datetime(2026, 12, 5, 12, tzinfo=timezone.utc)
        second = collect(now=later, previous=first, fetch=failure)
        row = second['leagues'][0]
        self.assertEqual(row['collectedAt'], first['leagues'][0]['collectedAt'])
        self.assertEqual(row['status'], 'cached'); self.assertTrue(row['issues'])
        old = copy.deepcopy(first); old['leagues'][0]['season'] = '2025-2026'
        third = collect(now=later, previous=old, fetch=failure)
        self.assertEqual(third['leagues'][0]['status'], 'unavailable')

    def test_public_allowlist_excludes_keys_and_internal_results(self):
        data = {'schemaVersion': 2, 'model': 'attack-defense', 'API_FOOTBALL_KEY': 'secret', 'leagues': []}
        self.assertNotIn('API_FOOTBALL_KEY', public_snapshot(data))
        with self.assertRaises(DataError): public_snapshot({'schemaVersion': 1})
        self.assertEqual(len(LEAGUES), 10)

    def test_key_adapter_covers_ten_leagues_without_public_key(self):
        import urllib.parse
        calls, pauses = [], []
        def fetch(url, headers=None):
            calls.append(url)
            self.assertEqual(headers, {'x-apisports-key': 'test-key-not-real'})
            code = int(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)['league'][0])
            teams, games = samples()
            if '/standings?' in url:
                rows = [{'team': {'id': int(t['id']), 'name': t['name']}, 'all': {'played': t['played'], 'goals': {'for': t['gf'], 'against': t['ga']}}} for t in teams]
                return {'response': [{'league': {'id': code, 'season': 2026, 'standings': [rows]}}]}
            return {'response': [{'league': {'id': code, 'season': 2026}, 'fixture': {'id': int(g['id']), 'date': g['kickoff'], 'status': {'short': g['status']}},
                'teams': {'home': {'id': int(g['homeId'])}, 'away': {'id': int(g['awayId'])}}, 'goals': {'home': g['score'][0] if g['score'] else None, 'away': g['score'][1] if g['score'] else None}} for g in games]}
        result = collect(now=NOW, api_key='test-key-not-real', fetch=fetch, pause=pauses.append)
        self.assertEqual(len(calls), 20)
        self.assertEqual(len(pauses), 19)
        self.assertTrue(all(r['status'] == 'ready' for r in result['leagues']))
        self.assertNotIn('test-key-not-real', str(result))

    def test_missing_values_never_zero(self):
        for value in (None, '10', -1, True, 1.5):
            with self.assertRaises(DataError): team(1, 'A', value, 2, 1)
        self.assertEqual(team(1, 'A', 0, 0, 0)['gf'], 0)


if __name__ == '__main__': unittest.main()
