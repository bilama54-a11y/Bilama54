#!/usr/bin/env python3
"""Classements BM/BE/MJ et calendrier : modèle attaque–défense, sans scraping HTML.

API-Football (clé optionnelle, dix ligues selon forfait), Football-Data.org
(clé optionnelle, sept ligues selon accès), OpenLigaDB (PL/Bundesliga sans clé).
Aucune dépendance aux CSV tiers et aucun secret publié.
"""
import argparse
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

UTC = timezone.utc
ROOT = Path(__file__).resolve().parents[1]
LEAGUES = {
    'eng.1': ('Premier League', 39, 'PL', 'pl'),
    'esp.1': ('LaLiga', 140, 'PD', None),
    'ita.1': ('Serie A', 135, 'SA', None),
    'ger.1': ('Bundesliga', 78, 'BL1', 'bl1'),
    'fra.1': ('Ligue 1', 61, 'FL1', None),
    'por.1': ('Primeira Liga', 94, 'PPL', None),
    'ned.1': ('Eredivisie', 88, 'DED', None),
    'bel.1': ('Pro League', 144, None, None),
    'tur.1': ('Süper Lig', 203, None, None),
    'gre.1': ('Super League (Grèce)', 197, None, None),
}
SOURCES = {
    'openligadb': {'name': 'OpenLigaDB', 'attribution': 'OpenLigaDB — ODbL 1.0', 'url': 'https://www.openligadb.de/', 'terms': 'https://www.openligadb.de/lizenz'},
    'football-data.org': {'name': 'Football-Data.org', 'attribution': 'Football data provided by the Football-Data.org API', 'url': 'https://www.football-data.org/', 'terms': 'https://www.football-data.org/terms'},
    'api-football': {'name': 'API-Football / API-Sports', 'attribution': 'Données API-Football / API-Sports', 'url': 'https://www.api-football.com/', 'terms': 'https://www.api-football.com/terms'},
}


class DataError(Exception):
    pass


def iso(value):
    return value.astimezone(UTC).isoformat().replace('+00:00', 'Z')


def dt(value):
    if not isinstance(value, str):
        raise DataError('Date absente.')
    try:
        result = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if result.tzinfo is None:
            raise ValueError()
        return result.astimezone(UTC)
    except ValueError:
        raise DataError('Date ou fuseau invalide.') from None


def integer(value, limit=2000):
    if type(value) is not int or not 0 <= value <= limit:
        raise DataError('Compteurs MJ/BM/BE invalides.')
    return value


def name(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 180:
        raise DataError('Nom d’équipe invalide.')
    return value.strip()


def ident(value):
    if type(value) is not int or value <= 0:
        raise DataError('Identifiant fournisseur invalide.')
    return str(value)


def fetch_json(url, headers=None):
    request = urllib.request.Request(url, headers={'User-Agent': 'Bilama54-MatchLab-Goals/2.0', 'Accept': 'application/json', **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            raw = response.read(16 * 1024 * 1024 + 1)
        if len(raw) > 16 * 1024 * 1024:
            raise DataError('Réponse trop volumineuse.')
        return json.loads(raw)
    except urllib.error.HTTPError as error:
        raise DataError({401: 'Clé refusée.', 403: 'Compétition, saison ou forfait non autorisé.', 429: 'Quota fournisseur atteint.'}.get(error.code, 'Fournisseur indisponible.')) from None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        raise DataError('Source injoignable ou réponse invalide.') from None


def team(team_id, team_name, played, gf, ga):
    return {'id': ident(team_id), 'name': name(team_name), 'played': integer(played, 100), 'gf': integer(gf), 'ga': integer(ga)}


def game(game_id, home, away, kickoff, status, score=None):
    return {'id': ident(game_id), 'homeId': ident(home), 'awayId': ident(away),
            'kickoff': iso(dt(kickoff)), 'status': status, 'score': score}


def normalize_api(table, matches, code, season):
    if table.get('errors') or matches.get('errors'):
        raise DataError('Accès API-Football refusé : vérifier clé, quota et forfait de saison.')
    if table.get('paging', {}).get('total', 1) != 1 or matches.get('paging', {}).get('total', 1) != 1:
        raise DataError('Réponse paginée incomplète.')
    blocks = table['response']
    if len(blocks) != 1 or blocks[0]['league']['id'] != code or blocks[0]['league']['season'] != season:
        raise DataError('Classement de compétition ou saison inattendue.')
    groups = blocks[0]['league']['standings']
    if len(groups) != 1:
        raise DataError('Classements en groupes/phases : pas de classement global comparable.')
    standings = [team(r['team']['id'], r['team']['name'], r['all']['played'], r['all']['goals']['for'], r['all']['goals']['against']) for r in groups[0]]
    games = []
    status_map = {'NS': 'NS', 'TBD': 'TBD', 'FT': 'FT', 'PST': 'PST', 'CANC': 'CANC', 'SUSP': 'SUSP',
                  '1H': 'LIVE', 'HT': 'LIVE', '2H': 'LIVE', 'INT': 'LIVE', 'LIVE': 'LIVE'}
    for r in matches['response']:
        if r['league']['id'] != code or r['league']['season'] != season:
            raise DataError('Calendrier de compétition ou saison inattendue.')
        games.append(game(r['fixture']['id'], r['teams']['home']['id'], r['teams']['away']['id'], r['fixture']['date'],
                          status_map.get(r['fixture']['status']['short'], 'UNKNOWN'), [r['goals']['home'], r['goals']['away']]))
    return standings, games


def normalize_fdo(table, matches, code, season):
    for payload in (table, matches):
        if payload['competition']['code'] != code:
            raise DataError('Compétition inattendue.')
    if dt(table['season']['startDate'] + 'T00:00:00Z').year != season:
        raise DataError('Saison du classement inattendue.')
    totals = [s for s in table['standings'] if s['type'] == 'TOTAL']
    if len(totals) != 1 or totals[0].get('group') or totals[0].get('stage') not in ('REGULAR_SEASON', None):
        raise DataError('Classement global de saison non disponible.')
    standings = [team(r['team']['id'], r['team']['name'], r['playedGames'], r['goalsFor'], r['goalsAgainst']) for r in totals[0]['table']]
    games = []
    status_map = {'TIMED': 'NS', 'SCHEDULED': 'TBD', 'FINISHED': 'FT', 'IN_PLAY': 'LIVE', 'PAUSED': 'LIVE', 'POSTPONED': 'PST', 'CANCELLED': 'CANC', 'SUSPENDED': 'SUSP'}
    for r in matches['matches']:
        if r.get('competition', {}).get('code', code) != code or r['season']['id'] != table['season']['id']:
            raise DataError('Saison du calendrier inattendue.')
        score = r.get('score', {})
        final = score.get('fullTime', {}) if score.get('duration') == 'REGULAR' else {}
        games.append(game(r['id'], r['homeTeam']['id'], r['awayTeam']['id'], r['utcDate'], status_map.get(r['status'], 'UNKNOWN'), [final.get('home'), final.get('away')]))
    return standings, games


def normalize_oldb(table, matches, shortcut, season):
    if not isinstance(table, list) or not isinstance(matches, list):
        raise DataError('Réponse OpenLigaDB invalide.')
    standings = [team(r['teamInfoId'], r['teamName'], r['matches'], r['goals'], r['opponentGoals']) for r in table]
    games = []
    for r in matches:
        if r['leagueShortcut'] != shortcut or r['leagueSeason'] != season:
            raise DataError('Compétition ou saison OpenLigaDB inattendue.')
        finals = [v for v in r.get('matchResults', []) if v.get('resultTypeKind') == 'After90Minutes']
        score = [finals[0].get('pointsTeam1'), finals[0].get('pointsTeam2')] if len(finals) == 1 else None
        date = dt(r['matchDateTimeUTC'])
        status = 'FT' if r['matchIsFinished'] else 'TBD' if date.hour == date.minute == 0 else 'NS'
        games.append(game(r['matchID'], r['team1']['teamId'], r['team2']['teamId'], iso(date), status, score))
    return standings, games


def verify(standings, games, season, now):
    """Vérifier le classement entier contre les résultats, sans fabriquer de moyenne."""
    if not 10 <= len(standings) <= 40 or not games or len(games) > 1000:
        raise DataError('Classement ou calendrier incomplet.')
    teams = {t['id']: t for t in standings}
    if len(teams) != len(standings) or len({t['name'] for t in standings}) != len(standings):
        raise DataError('Équipes dupliquées dans le classement.')
    if any(t['played'] == 0 and (t['gf'] or t['ga']) for t in standings):
        raise DataError('Buts sans match joué.')
    played = sum(t['played'] for t in standings)
    if not played or played % 2 or sum(t['gf'] for t in standings) != sum(t['ga'] for t in standings):
        raise DataError('Classement déséquilibré : vérifier MJ/BM/BE.')
    totals = {key: [0, 0, 0] for key in teams}
    seen, pairs, roster = set(), set(), set()
    start, end = datetime(season, 7, 1, tzinfo=UTC), datetime(season + 1, 7, 1, tzinfo=UTC)
    for g in games:
        pair = (g['homeId'], g['awayId'], g['kickoff'])
        if g['id'] in seen or pair in pairs or g['homeId'] == g['awayId'] or g['homeId'] not in teams or g['awayId'] not in teams:
            raise DataError('Calendrier incohérent : équipes ou rencontres dupliquées.')
        seen.add(g['id']); pairs.add(pair); roster.update((g['homeId'], g['awayId']))
        kickoff = dt(g['kickoff'])
        if not start <= kickoff < end:
            raise DataError('Calendrier hors saison.')
        if g['status'] == 'FT':
            if kickoff >= now or not isinstance(g['score'], list) or len(g['score']) != 2:
                raise DataError('Résultat futur ou incomplet.')
            h, a = [integer(v, 20) for v in g['score']]
            for key, gf, ga in ((g['homeId'], h, a), (g['awayId'], a, h)):
                totals[key][0] += 1; totals[key][1] += gf; totals[key][2] += ga
    if roster != set(teams) or any(totals[key] != [t['played'], t['gf'], t['ga']] for key, t in teams.items()):
        raise DataError('Classement et résultats ne concordent pas : collecte suspendue.')
    issues = []
    if any(g['status'] in ('LIVE', 'SUSP', 'UNKNOWN') or (g['status'] in ('NS', 'TBD') and dt(g['kickoff']) < now) for g in games):
        issues.append('Résultat en cours, manquant ou statut inconnu : classement non validé pour les sélections.')
    return issues


def unavailable(league_id):
    return {'id': league_id, 'name': LEAGUES[league_id][0], 'season': None, 'sourceId': None, 'collectedAt': None,
            'status': 'unavailable', 'complete': False, 'basis': 'season-total', 'standings': [], 'fixtures': [],
            'issues': ['Source non configurée ou inaccessible pour cette compétition.']}


def public_snapshot(data):
    if data.get('schemaVersion') != 2 or data.get('model') != 'attack-defense' or not isinstance(data.get('leagues'), list):
        raise DataError('Instantané attaque–défense invalide.')
    out = {'schemaVersion': 2, 'model': 'attack-defense', 'updatedAt': data.get('updatedAt'), 'sources': SOURCES, 'leagues': []}
    if len(data['leagues']) > 10:
        raise DataError('Trop de championnats.')
    seen = set()
    for r in data['leagues']:
        if not isinstance(r, dict) or r.get('id') not in LEAGUES or r['id'] in seen or r.get('sourceId') not in (*SOURCES, None):
            raise DataError('Compétition ou source inconnue.')
        seen.add(r['id'])
        standings, fixtures = r.get('standings'), r.get('fixtures')
        if not isinstance(standings, list) or len(standings) > 40 or not isinstance(fixtures, list) or len(fixtures) > 1000:
            raise DataError('Classement ou calendrier invalide.')
        if r.get('status') not in ('ready', 'cached', 'unavailable') or type(r.get('complete')) is not bool or r.get('basis') != 'season-total':
            raise DataError('Métadonnées du classement invalides.')
        if not isinstance(r.get('issues'), list) or len(r['issues']) > 100 or any(not isinstance(v, str) or len(v) > 1000 for v in r['issues']):
            raise DataError('Messages de qualité invalides.')
        if r.get('collectedAt') is not None:
            dt(r['collectedAt'])
        for t in standings:
            if not isinstance(t, dict) or not isinstance(t.get('id'), str) or not t['id'] or len(t['id']) > 180:
                raise DataError('Identifiant d’équipe invalide.')
            name(t.get('name'))
            integer(t.get('played'), 100); integer(t.get('gf')); integer(t.get('ga'))
        for f in fixtures:
            if not isinstance(f, dict) or any(not isinstance(f.get(k), str) or not f[k] or len(f[k]) > 180 for k in ('id', 'homeId', 'awayId')) or f.get('status') not in ('NS', 'TBD', 'FT', 'LIVE', 'SUSP', 'UNKNOWN', 'PST', 'CANC'):
                raise DataError('Rencontre invalide.')
            dt(f.get('kickoff'))
        row = {k: r.get(k) for k in ('id', 'name', 'season', 'sourceId', 'collectedAt', 'status', 'complete', 'basis', 'issues')}
        row['standings'] = [{k: t.get(k) for k in ('id', 'name', 'played', 'gf', 'ga')} for t in r.get('standings', [])]
        row['fixtures'] = [{k: f.get(k) for k in ('id', 'homeId', 'awayId', 'kickoff', 'status')} for f in r.get('fixtures', [])]
        out['leagues'].append(row)
    return out


def collect(now=None, api_key=None, fdo_key=None, previous=None, fetch=fetch_json, pause=time.sleep):
    now = now or datetime.now(UTC)
    season = now.year if now.month >= 7 else now.year - 1
    old = {r.get('id'): r for r in (previous or {}).get('leagues', []) if isinstance(r, dict)}
    rows, last_fdo, last_api = [], None, None
    for league_id, (title, api_code, fdo_code, shortcut) in LEAGUES.items():
        bundle, errors = None, []
        for source in ('api-football', 'football-data.org', 'openligadb'):
            if (source == 'api-football' and not api_key) or (source == 'football-data.org' and (not fdo_key or not fdo_code)) or (source == 'openligadb' and not shortcut):
                continue
            try:
                if source == 'api-football':
                    base = 'https://v3.football.api-sports.io/'
                    headers = {'x-apisports-key': api_key}
                    query = urllib.parse.urlencode({'league': api_code, 'season': season})
                    def api_get(endpoint):
                        nonlocal last_api
                        if last_api is not None:
                            pause(max(0, 6.5 - (time.monotonic()-last_api)))
                        last_api = time.monotonic()
                        return fetch(base+endpoint+'?'+query, headers)
                    standings, games = normalize_api(api_get('standings'), api_get('fixtures'), api_code, season)
                elif source == 'football-data.org':
                    def get(endpoint):
                        nonlocal last_fdo
                        if last_fdo is not None:
                            pause(max(0, 6.5 - (time.monotonic()-last_fdo)))
                        last_fdo = time.monotonic()
                        return fetch(f'https://api.football-data.org/v4/competitions/{fdo_code}/{endpoint}?season={season}', {'X-Auth-Token': fdo_key})
                    standings, games = normalize_fdo(get('standings'), get('matches'), fdo_code, season)
                else:
                    base = 'https://api.openligadb.de/'
                    standings, games = normalize_oldb(fetch(f'{base}getbltable/{shortcut}/{season}'), fetch(f'{base}getmatchdata/{shortcut}/{season}'), shortcut, season)
                issues = verify(standings, games, season, now)
                # Calendrier complet des affiches à partir de la collecte. Les résultats
                # antérieurs servent au contrôle mais ne sont pas des recommandations.
                future = [{k: g[k] for k in ('id', 'homeId', 'awayId', 'kickoff', 'status')} for g in games
                          if (now <= dt(g['kickoff']) <= now+timedelta(days=14)) or g['status'] in ('LIVE', 'SUSP', 'UNKNOWN')]
                bundle = {'id': league_id, 'name': title, 'season': f'{season}-{season+1}', 'sourceId': source,
                          'collectedAt': iso(now), 'status': 'ready', 'complete': True, 'basis': 'season-total',
                          'standings': standings, 'fixtures': future, 'issues': issues}
                break
            except (DataError, KeyError, TypeError, ValueError, AttributeError, IndexError) as error:
                detail = str(error) if isinstance(error, DataError) else 'Format de réponse non pris en charge.'
                errors.append(f'{SOURCES[source]["name"]} : {detail}')
        if bundle is None:
            prior = old.get(league_id, {})
            # Pas de changement de date ni de saison artificiel en cas d’échec.
            if prior.get('sourceId') in SOURCES and prior.get('season') == f'{season}-{season+1}' and prior.get('standings'):
                bundle = {**prior, 'status': 'cached'}
            else:
                bundle = unavailable(league_id)
            bundle['issues'] = list(dict.fromkeys(bundle.get('issues', []) + errors + ['Collecte actuelle impossible : données non validées pour les sélections.']))
        rows.append(bundle)
    return public_snapshot({'schemaVersion': 2, 'model': 'attack-defense', 'updatedAt': iso(now), 'leagues': rows})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / '.cache/matchlab-goals/goals.json')
    parser.add_argument('--require-data', action='store_true')
    args = parser.parse_args()
    try:
        previous = json.loads(args.output.read_text())
    except (OSError, ValueError):
        previous = None
    data = collect(api_key=os.environ.get('API_FOOTBALL_KEY', '').strip() or None, fdo_key=os.environ.get('FOOTBALL_DATA_TOKEN', '').strip() or None, previous=previous)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8'); tmp.replace(args.output)
    for row in data['leagues']:
        print(f"{row['name']} : {row['status']} · {len(row['standings'])} équipes · {len(row['fixtures'])} affiches · relevé {row['collectedAt'] or 'absent'}")
    summary = [{'id': r['id'], 'status': r['status'], 'teams': len(r['standings']), 'fixtures': len(r['fixtures']), 'issues': r['issues']} for r in data['leagues']]
    # Diagnostics limités à nos messages fixes, pas aux réponses/en-têtes du fournisseur.
    print('::notice title=Couverture des classements::' + json.dumps(summary, ensure_ascii=False))
    if args.require_data and not any(r['status'] == 'ready' for r in data['leagues']):
        raise SystemExit('Aucun classement réel collecté : ne pas annoncer une couverture opérationnelle.')


if __name__ == '__main__':
    main()
