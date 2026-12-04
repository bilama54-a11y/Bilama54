#!/usr/bin/env python3
"""API-Football v3 : données normalisées, clé exclusivement côté serveur."""
import hashlib
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

CACHE = Path(__file__).resolve().parents[1] / '.cache' / 'matchlab'
LOCK = threading.Lock()
BASE = 'https://v3.football.api-sports.io/'
LEAGUES = {61: 'Ligue 1', 39: 'Premier League', 140: 'LaLiga', 135: 'Serie A', 78: 'Bundesliga', 2: 'Champions League'}
# Fournisseur standard : les indicateurs sans équivalent restent null.
MAPPING = {'Ball Possession': 'possession', 'expected_goals': 'xg', 'Total Shots': 'shots',
           'Shots on Goal': 'onTarget', 'Shots off Goal': 'offTarget', 'Blocked Shots': 'blockedShots',
           'Shots insidebox': 'insideBox', 'Shots outsidebox': 'outsideBox', 'Fouls': 'fouls',
           'Corner Kicks': 'corners', 'Offsides': 'offsides', 'Goalkeeper Saves': 'saves',
           'Total passes': 'passes', 'Passes accurate': 'passesAccurate'}


class ProviderError(Exception):
    pass


def request(endpoint, **params):
    key = os.environ.get('API_FOOTBALL_KEY', '')
    if not key:
        raise ProviderError('Source non configurée. Définissez API_FOOTBALL_KEY sur le serveur.')
    query = endpoint + '?' + urllib.parse.urlencode(params)
    cache_file = CACHE / (hashlib.sha256(query.encode()).hexdigest() + '.json')
    with LOCK:
        if cache_file.exists() and time.time() - cache_file.stat().st_mtime < 900:
            return json.loads(cache_file.read_text())
        req = urllib.request.Request(BASE + query, headers={'x-apisports-key': key, 'User-Agent': 'Bilama54-MatchLab/1.0'})
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                payload = json.load(res)
        except (urllib.error.URLError, TimeoutError, ValueError):
            raise ProviderError('Source indisponible. Vérifiez la connexion, la clé et le quota du fournisseur.') from None
        if payload.get('errors'):
            # Ne pas réexposer les messages externes (ou la clé) au navigateur.
            raise ProviderError('Le fournisseur refuse la requête : vérifiez le forfait, la saison autorisée et le quota.')
        rows = payload.get('response')
        if not isinstance(rows, list):
            raise ProviderError('Réponse du fournisseur invalide.')
        CACHE.mkdir(parents=True, exist_ok=True)
        tmp = cache_file.with_suffix('.tmp')
        tmp.write_text(json.dumps(rows))
        tmp.replace(cache_file)
        return rows


def normalize(f):
    return {'id': str(f['fixture']['id']), 'home': f['teams']['home']['name'],
            'away': f['teams']['away']['name'], 'league': f['league']['name'],
            'date': f['fixture']['date'], 'status': f['fixture']['status']['short'],
            'score': [f['goals']['home'], f['goals']['away']], 'simulated': False,
            'history': {}, 'stats': {}}


def envelope(fixtures, **extra):
    return {'schemaVersion': 1, 'mode': 'live', 'source': 'API-Football v3 / API-Sports',
            'updatedAt': datetime.now(timezone.utc).isoformat(), 'fixtures': fixtures, **extra}


def fixtures(day, league):
    # L'API n'exige ainsi aucune saison déduite arbitrairement de la date.
    return envelope([normalize(f) for f in request('fixtures', date=day, timezone='UTC')
                     if f['league']['id'] == league])


def team_history(f, side):
    team = f['teams'][side]['id']
    kickoff = datetime.fromisoformat(f['fixture']['date'].replace('Z', '+00:00'))
    rows = request('fixtures', team=team, league=f['league']['id'], season=f['league']['season'],
                   status='FT', **{'from': (kickoff-timedelta(days=240)).date().isoformat(),
                                    'to': kickoff.date().isoformat()})
    # Même saison/compétition et strictement AVANT ce match, même en rétrospective.
    rows = sorted((r for r in rows if r['fixture']['status']['short'] == 'FT'
                   and datetime.fromisoformat(r['fixture']['date'].replace('Z', '+00:00')) < kickoff),
                  key=lambda r: datetime.fromisoformat(r['fixture']['date'].replace('Z', '+00:00')), reverse=True)[:10]
    history = []
    for r in rows:
        own = 'home' if r['teams']['home']['id'] == team else 'away'
        other = 'away' if own == 'home' else 'home'
        history.append({'date': r['fixture']['date'], 'status': 'FT', 'gf': r['goals'][own], 'ga': r['goals'][other]})
    return team, rows, history


def numeric(v):
    try:
        number = float(str(v).replace('%', '').strip())
        return number if 0 <= number < 10000 else None
    except (TypeError, ValueError):
        return None


def aggregate(team, rows):
    values = {}
    warnings = []
    for r in rows[:6]:
        try:
            stats = request('fixtures/statistics', fixture=r['fixture']['id'], team=team)
            for block in stats:
                if block.get('team', {}).get('id') != team:
                    continue
                for item in block.get('statistics', []):
                    name = MAPPING.get(item.get('type'))
                    v = numeric(item.get('value'))
                    if name and v is not None:
                        values.setdefault(name, []).append(v)
        except ProviderError:
            warnings.append('Statistiques détaillées incomplètes (quota ou couverture).')
            break
    return {k: round(sum(v)/len(v), 2) for k,v in values.items()}, {k:len(v) for k,v in values.items()}, warnings


def analysis(fixture_id):
    rows = request('fixtures', id=fixture_id)
    if len(rows) != 1:
        raise ProviderError('Match introuvable auprès du fournisseur.')
    f = rows[0]
    result = normalize(f)
    if result['status'] in ('FT', 'AET', 'PEN'):
        # Pour un match terminé, montrer ses propres chiffres, pas une moyenne pré-match.
        blocks = request('fixtures/statistics', fixture=fixture_id)
        stats = {}
        for index, side in enumerate(('home', 'away')):
            for block in blocks:
                if block.get('team', {}).get('id') != f['teams'][side]['id']:
                    continue
                for item in block.get('statistics', []):
                    name = MAPPING.get(item.get('type'))
                    value = numeric(item.get('value'))
                    if name and value is not None:
                        stats.setdefault(name, [None, None])[index] = value
        result['stats'] = stats
        result['statsBasis'] = 'Statistiques du match terminé fournies par API-Football. Aucun pronostic rétrospectif.'
        return envelope([result])
    sides, coverage, warnings = [], [], []
    for side in ('home', 'away'):
        team, games, history = team_history(f, side)
        result['history'][side] = history
        stats, counts, errors = aggregate(team, games)
        sides.append(stats)
        coverage.append(counts)
        warnings.extend(errors)
    result['stats'] = {k: [sides[0].get(k), sides[1].get(k)] for k in set(sides[0]) | set(sides[1])}
    result['coverage'] = coverage
    result['statsBasis'] = 'Moyennes des 6 derniers matchs terminés de chaque équipe, même saison et compétition, avant cette affiche. Les buts du modèle utilisent jusqu’à 10 matchs.'
    return envelope([result], warnings=sorted(set(warnings)))
