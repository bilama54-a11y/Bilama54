"""Collecteur HoopRadar : les affiches doivent être rafraîchies même si les stats d'équipes échouent."""
import importlib.util
import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('upd', ROOT / 'scripts' / 'update_hoopradar_data.py')
upd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upd)

NOW = datetime(2026, 12, 31, 6, 0, tzinfo=timezone.utc)
TEAM = {'id': 'BOS', 'name': 'Boston Celtics', 'abbr': 'BOS', 'city': 'Boston', 'gp': 30,
        'w': 20, 'l': 10, 'pf': 3300, 'pa': 3100}
OLD_FIX = {'homeId': 'NYK', 'awayId': 'SAS', 'home': 'x', 'away': 'y', 'date': '2026-12-25', 'time': '17:00'}
NEW_FIX = {'homeId': 'BOS', 'awayId': 'MIA', 'home': 'Boston Celtics', 'away': 'Miami Heat',
           'date': '2027-01-02', 'time': '00:00'}


THIRTY = [dict(TEAM, id=f'T{i:02d}', name=f'T{i:02d}', abbr=f'T{i:02d}') for i in range(28)] + [TEAM, dict(TEAM, id='MIA', name='Miami Heat', abbr='MIA')]


def previous_file(tmp):
    p = Path(tmp) / 'nba.json'
    p.write_text(json.dumps({'season': '2026-27', 'updatedAt': '2026-12-25T15:43:00Z', 'source': 'old',
                             'teams': THIRTY, 'fixtures': [OLD_FIX]}), encoding='utf-8')
    return p


def boom(*_a, **_k):
    raise ValueError('source indisponible')


class CollectorTests(unittest.TestCase):
    def run_main(self, out, teams_fn, fixtures_fn):
        with mock.patch.object(upd, 'OUT', out), \
             mock.patch.object(upd, 'collect_nba_api', teams_fn), \
             mock.patch.object(upd, 'collect_espn_teams', boom), \
             mock.patch.object(upd, 'collect_bref_teams', boom), \
             mock.patch.object(upd, 'collect_cdn_schedule', fixtures_fn), \
             mock.patch.object(upd, 'collect_espn_fixtures', boom), \
             mock.patch.object(upd, 'collect_bref_fixtures', boom), \
             mock.patch.object(upd, 'datetime') as dt:
            dt.now.return_value = NOW
            dt.strptime = datetime.strptime
            return upd.main()

    def test_teams_down_still_refreshes_fixtures(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = previous_file(tmp)
            code = self.run_main(out, boom, lambda now: ([NEW_FIX] * 12, 'cdn'))
            self.assertEqual(code, 0)
            data = json.loads(out.read_text(encoding='utf-8'))
            self.assertEqual(data['fixtures'][0]['date'], '2027-01-02')
            self.assertEqual(len(data['teams']), 30)          # stats précédentes conservées
            self.assertTrue(data['teamsStale'])
            self.assertIn('en échec', data['source'])

    def test_fresh_run_is_not_marked_stale(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = previous_file(tmp)
            with mock.patch.object(upd, 'BY_TRICODE', {t['id']: (0, t['id'], t['name'], t['name'], '') for t in THIRTY}):
                code = self.run_main(out, lambda season: (THIRTY, 'nba'), lambda now: ([], 'cdn'))
            self.assertEqual(code, 0)
            data = json.loads(out.read_text(encoding='utf-8'))
            self.assertFalse(data['teamsStale'])

    def test_no_teams_and_no_previous_file_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'absent.json'
            code = self.run_main(out, boom, lambda now: ([NEW_FIX] * 12, 'cdn'))
            self.assertEqual(code, 1)
            self.assertFalse(out.exists())


def espn_standings_payload():
    """Forme réelle du classement ESPN : conférences imbriquées, stats par match."""
    def entry(abbr, w, l, ppg, oppg):
        return {'team': {'id': '1', 'abbreviation': abbr, 'displayName': abbr},
                'stats': [{'name': 'wins', 'value': w}, {'name': 'losses', 'value': l},
                          {'name': 'avgPointsFor', 'value': ppg}, {'name': 'avgPointsAgainst', 'value': oppg}]}
    tris = [t[1] for t in upd.TEAMS]
    east = [entry(a, 10, 5, 110.5, 105.25) for a in tris[:15]]
    west = [entry(a, 10, 5, 111.0, 104.0) for a in tris[15:]]
    # ESPN : abréviations alternatives (PHO/BRK/CHO)
    for e in west:
        if e['team']['abbreviation'] == 'PHX':
            e['team']['abbreviation'] = 'PHO'
        if e['team']['abbreviation'] == 'WAS':
            e['team']['abbreviation'] = 'WSH'
    return {'children': [{'standings': {'entries': east}}, {'children': [{'standings': {'entries': west}}]}]}


class EspnTeamsTests(unittest.TestCase):
    def test_parse_espn_standings_builds_totals(self):
        with mock.patch.object(upd, 'fetch_json', lambda url, headers=None: espn_standings_payload()):
            teams, source = upd.collect_espn_teams()
        self.assertEqual(len(teams), 30)
        by = {t['id']: t for t in teams}
        self.assertIn('PHX', by)                       # PHO -> PHX
        self.assertIn('WAS', by)                       # WSH -> WAS
        self.assertEqual(by['BOS']['gp'], 15)
        self.assertEqual(by['BOS']['pf'], round(110.5 * 15))
        self.assertEqual(by['BOS']['pa'], round(105.25 * 15))
        self.assertIn('ESPN', source)

    def test_incomplete_espn_payload_is_rejected(self):
        bad = {'children': [{'standings': {'entries': espn_standings_payload()['children'][0]['standings']['entries'][:3]}}]}
        with mock.patch.object(upd, 'fetch_json', lambda url, headers=None: bad):
            with self.assertRaises(ValueError):
                upd.collect_espn_teams()

    def test_cascade_uses_espn_when_nba_api_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'nba.json'
            fixtures = lambda now: ([NEW_FIX] * 12, 'cdn')
            with mock.patch.object(upd, 'OUT', out), \
                 mock.patch.object(upd, 'collect_nba_api', boom), \
                 mock.patch.object(upd, 'fetch_json', lambda url, headers=None: espn_standings_payload()), \
                 mock.patch.object(upd, 'collect_cdn_schedule', fixtures), \
                 mock.patch.object(upd, 'collect_bref_teams', boom), \
                 mock.patch.object(upd, 'collect_espn_fixtures', boom), \
                 mock.patch.object(upd, 'collect_bref_fixtures', boom), \
                 mock.patch.object(upd, 'datetime') as dt:
                dt.now.return_value = NOW
                dt.strptime = datetime.strptime
                self.assertEqual(upd.main(), 0)
            data = json.loads(out.read_text(encoding='utf-8'))
            self.assertEqual(len(data['teams']), 30)
            self.assertFalse(data['teamsStale'])
            self.assertIn('ESPN', data['source'])


if __name__ == '__main__':
    unittest.main()
