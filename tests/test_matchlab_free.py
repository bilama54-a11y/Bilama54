"""Contrat gratuit : réponses synthétiques, aucun résultat de test présenté au public."""
import copy
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from update_matchlab_free import (CollectionError, attach_history, collect, iso,
    normalize_fdo, normalize_oldb, unique)
from build_matchlab_pages import public_free

NOW = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)


def oldb_row(match_id=1, date=None, finished=True):
    return {'matchID': match_id, 'leagueSeason': 2026, 'leagueShortcut': 'bl1',
        'matchDateTimeUTC': iso(date or NOW - timedelta(days=7)),
        'team1': {'teamId': 10, 'teamName': 'Équipe test A'},
        'team2': {'teamId': 20, 'teamName': 'Équipe test B'},
        'matchIsFinished': finished,
        'matchResults': [{'resultTypeKind': 'HalfTime', 'pointsTeam1': 1, 'pointsTeam2': 0},
                         {'resultTypeKind': 'After90Minutes', 'pointsTeam1': 2, 'pointsTeam2': 1}] if finished else []}


def season_rows(shortcut='bl1'):
    rows = [oldb_row(i + 1, NOW - timedelta(days=7 * (8-i))) for i in range(8)]
    rows.append(oldb_row(99, NOW + timedelta(days=1), False))
    for row in rows:
        row['leagueShortcut'] = shortcut
    return rows


class FreeCollectorTests(unittest.TestCase):
    def test_90_minutes_not_half_time(self):
        games, invalid = normalize_oldb([oldb_row()], '78', 2026)
        self.assertEqual(invalid, 0)
        self.assertEqual(games[0]['score'], [2, 1])
        self.assertEqual(games[0]['id'], 'oldb-1')

    def test_missing_final_score_not_zero(self):
        row = oldb_row()
        row['matchResults'] = row['matchResults'][:1]
        games, _ = normalize_oldb([row], '78', 2026)
        self.assertEqual(games[0]['status'], 'UNVERIFIED')
        self.assertEqual(games[0]['score'], [None, None])

    def test_wrong_season_league_and_bool_scores_rejected(self):
        row = oldb_row()
        self.assertEqual(normalize_oldb([row], '39', 2026), ([], 1))
        self.assertEqual(normalize_oldb([row], '78', 2025), ([], 1))
        row['matchResults'][-1]['pointsTeam1'] = True
        self.assertEqual(normalize_oldb([row], '78', 2026)[0][0]['status'], 'UNVERIFIED')

    def test_history_only_finished_before_both_now_and_kickoff(self):
        rows = season_rows() + [oldb_row(100, NOW + timedelta(days=2), True)]
        games, _ = normalize_oldb(rows, '78', 2026)
        fixture = next(f for f in attach_history(games, 'openligadb', NOW) if f['id'] == 'oldb-99')
        self.assertEqual(len(fixture['history']['home']), 8)
        self.assertEqual(fixture['history']['away'][0]['gf'], 1)
        self.assertFalse(fixture['dataIssues'])
        self.assertFalse(fixture['stats'])

    def test_missing_recent_result_blocks_projection(self):
        rows = season_rows() + [oldb_row(98, NOW - timedelta(hours=4), False)]
        games, _ = normalize_oldb(rows, '78', 2026)
        fixture = next(f for f in attach_history(games, 'openligadb', NOW) if f['id'] == 'oldb-99')
        self.assertEqual(len(fixture['dataIssues']), 2)

    def test_free_without_key_only_requests_two_leagues(self):
        calls = []
        def fetch(url):
            calls.append(url)
            return season_rows('pl' if '/pl/' in url else 'bl1')
        data = collect(now=NOW, fetch=fetch)
        self.assertEqual(len(calls), 2)
        self.assertTrue(all(url.startswith('https://api.openligadb.de/') for url in calls))
        self.assertEqual(len(data['fixtures']), 2)
        self.assertFalse(data['configuredFootballData'])
        self.assertTrue(all(not f['simulated'] for f in data['fixtures']))

    def test_failed_refresh_preserves_per_league_and_fixture_timestamp(self):
        data = collect(now=NOW, fetch=lambda url: season_rows('pl' if '/pl/' in url else 'bl1'))
        def fail(url):
            raise CollectionError('Indisponible.')
        cached = collect(now=NOW + timedelta(hours=12), previous=data, fetch=fail)
        self.assertEqual(cached['status'], 'cached')
        self.assertEqual(cached['fixtures'][0]['collectedAt'], iso(NOW))
        self.assertEqual(next(l for l in cached['leagues'] if l['id'] == '78')['collectedAt'], iso(NOW))

    def test_invalid_rows_fail_closed_for_other_fixtures(self):
        data = collect(now=NOW, fetch=lambda url: season_rows('pl' if '/pl/' in url else 'bl1') + [{}])
        self.assertTrue(all(f['dataIssues'] for f in data['fixtures']))

    def test_fdo_failure_fallback_and_no_token_in_snapshot(self):
        def fetch(url, token=None):
            if token:
                raise CollectionError('Clé refusée.')
            return season_rows('pl' if '/pl/' in url else 'bl1')
        data = collect(now=NOW, token='SYNTHETIC_TEST_SECRET', fetch=fetch, pause=lambda n: None)
        self.assertNotIn('SYNTHETIC_TEST_SECRET', str(data))
        self.assertTrue(all(f['sourceId'] == 'openligadb' for f in data['fixtures']))
        self.assertEqual(len(data['fixtures']), 2)

    def test_fdo_extra_time_never_used_as_regular_time(self):
        row = {'id': 1, 'competition': {'code': 'CL'}, 'utcDate': iso(NOW), 'status': 'FINISHED',
               'score': {'duration': 'EXTRA_TIME', 'fullTime': {'home': 3, 'away': 2}},
               'homeTeam': {'id': 1, 'name': 'Test A'}, 'awayTeam': {'id': 2, 'name': 'Test B'}}
        self.assertEqual(normalize_fdo([row], '2')[0][0]['status'], 'UNVERIFIED')
        row['score']['regularTime'] = {'home': 1, 'away': 1}
        self.assertEqual(normalize_fdo([row], '2')[0][0]['score'], [1, 1])

    def test_conflicting_duplicates_rejected(self):
        game = normalize_oldb([oldb_row()], '78', 2026)[0][0]
        with self.assertRaises(CollectionError):
            unique([game, {**game, 'status': 'NS'}])

    def test_public_snapshot_omits_internal_cache_and_extra_fields(self):
        data = collect(now=NOW, fetch=lambda url: season_rows('pl' if '/pl/' in url else 'bl1'))
        data['private'] = 'DO_NOT_PUBLISH'
        data['fixtures'][0]['private'] = 'DO_NOT_PUBLISH'
        published = public_free(data)
        self.assertNotIn('DO_NOT_PUBLISH', str(published))
        self.assertTrue(all('fixtures' not in league for league in published['leagues']))
        self.assertEqual(published['sources']['openligadb']['license'], 'ODbL-1.0')
        data['fixtures'][0]['simulated'] = True
        with self.assertRaises(ValueError):
            public_free(data)


if __name__ == '__main__':
    unittest.main()
