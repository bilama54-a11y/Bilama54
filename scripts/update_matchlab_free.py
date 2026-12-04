#!/usr/bin/env python3
"""Instantané pré-match gratuit. Aucun secret dans le JSON ; aucun résultat inventé.

Football-Data.org si FOOTBALL_DATA_TOKEN est configuré, sinon OpenLigaDB sur
Bundesliga / Premier League. Les historiques d'une ligue ne mélangent pas les
fournisseurs. Publication prévue via artifact Pages, jamais via un commit de données.
"""
import argparse
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

UTC = timezone.utc
ROOT = Path(__file__).resolve().parents[1]
LEAGUES = {
    '61': ('Ligue 1', 'FL1', None),
    '39': ('Premier League', 'PL', 'pl'),
    '140': ('LaLiga', 'PD', None),
    '135': ('Serie A', 'SA', None),
    '78': ('Bundesliga', 'BL1', 'bl1'),
    '2': ('Champions League', 'CL', None),
}
SOURCES = {
    'football-data.org': {
        'name': 'Football-Data.org', 'url': 'https://www.football-data.org/',
        'attribution': 'Football data provided by the Football-Data.org API',
        'license': 'Conditions Football-Data.org', 'terms': 'https://www.football-data.org/about',
        'limitations': 'Scores et calendriers différés. Pas de statistiques avancées dans l’offre gratuite.'},
    'openligadb': {
        'name': 'OpenLigaDB', 'url': 'https://www.openligadb.de/',
        'attribution': 'Données : OpenLigaDB — ODbL 1.0',
        'license': 'ODbL-1.0', 'terms': 'https://www.openligadb.de/lizenz',
        'limitations': 'Données communautaires, sans garantie d’exhaustivité ni d’actualité. Aucune cote ni xG.'},
}
USER_AGENT = 'Bilama54-MatchLab/2.0 (+https://github.com/bilama54-a11y/Bilama54)'


class CollectionError(Exception):
    """Messages publics fixes : jamais le contenu d'un en-tête ou d'une réponse externe."""


def dt(value):
    if not isinstance(value, str):
        raise ValueError('Date manquante')
    value = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if value.tzinfo is None:
        raise ValueError('Fuseau horaire manquant')
    return value.astimezone(UTC)


def iso(value):
    return value.astimezone(UTC).isoformat().replace('+00:00', 'Z')


def number(value):
    return type(value) is int and 0 <= value <= 20


def identifier(value):
    if type(value) is not int or value <= 0:
        raise ValueError('Identifiant invalide')
    return value


def text(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 180:
        raise ValueError('Nom invalide')
    return value.strip()


def get_json(url, token=None):
    headers = {'User-Agent': USER_AGENT, 'Accept': 'application/json'}
    if token:
        headers['X-Auth-Token'] = token
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=20) as response:
            raw = response.read(16 * 1024 * 1024 + 1)
            if len(raw) > 16 * 1024 * 1024:
                raise CollectionError('Réponse fournisseur trop volumineuse.')
            return json.loads(raw)
    except urllib.error.HTTPError as error:
        messages = {401: 'Clé refusée.', 403: 'Accès refusé : clé, forfait ou saison non autorisés.',
                    429: 'Quota fournisseur atteint. Réessayer lors de la prochaine collecte.'}
        raise CollectionError(messages.get(error.code, 'Fournisseur temporairement indisponible.')) from None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        raise CollectionError('Fournisseur injoignable ou réponse JSON invalide.') from None


def normalize_fdo(rows, league_id):
    games, invalid = [], 0
    name, code, _ = LEAGUES[league_id]
    if not isinstance(rows, list):
        raise CollectionError('Liste des matchs invalide.')
    for row in rows:
        try:
            # Ne jamais importer silencieusement une autre compétition.
            if row['competition']['code'] != code:
                raise ValueError('Compétition inattendue')
            date = dt(row['utcDate'])
            score = row.get('score') or {}
            duration = score.get('duration')
            result = score.get('fullTime') if duration == 'REGULAR' else score.get('regularTime')
            goals = [result.get('home'), result.get('away')] if isinstance(result, dict) else [None, None]
            status = {'TIMED': 'NS', 'SCHEDULED': 'TBD', 'FINISHED': 'FT', 'IN_PLAY': 'LIVE',
                      'PAUSED': 'LIVE', 'POSTPONED': 'PST', 'CANCELLED': 'CANC', 'SUSPENDED': 'SUSP'}.get(row.get('status'), 'UNKNOWN')
            if status == 'FT' and not all(number(v) for v in goals):
                status = 'UNVERIFIED'  # Pas de score après prolongation présenté comme un score à 90 min.
            games.append({'id': 'fdo-' + str(identifier(row['id'])), 'date': iso(date),
                'homeId': identifier(row['homeTeam']['id']), 'awayId': identifier(row['awayTeam']['id']),
                'home': text(row['homeTeam']['name']), 'away': text(row['awayTeam']['name']),
                'score': goals if status == 'FT' else [None, None], 'status': status,
                'leagueId': league_id, 'league': name})
        except (KeyError, TypeError, ValueError, AttributeError):
            invalid += 1
    return unique(games), invalid


def normalize_oldb(rows, league_id, season):
    games, invalid = [], 0
    name, _, shortcut = LEAGUES[league_id]
    if not isinstance(rows, list):
        raise CollectionError('Liste des matchs invalide.')
    for row in rows:
        try:
            if row['leagueShortcut'] != shortcut or row['leagueSeason'] != season:
                raise ValueError('Compétition ou saison inattendue')
            date = dt(row['matchDateTimeUTC'])
            finals = [r for r in row.get('matchResults', []) if r.get('resultTypeKind') == 'After90Minutes']
            result = finals[0] if len(finals) == 1 else {}
            goals = [result.get('pointsTeam1'), result.get('pointsTeam2')]
            if row.get('matchIsFinished') is True:
                status = 'FT' if all(number(v) for v in goals) else 'UNVERIFIED'
            else:
                status = 'TBD' if date.hour == 0 and date.minute == 0 else 'NS'
            games.append({'id': 'oldb-' + str(identifier(row['matchID'])), 'date': iso(date),
                'homeId': identifier(row['team1']['teamId']), 'awayId': identifier(row['team2']['teamId']),
                'home': text(row['team1']['teamName']), 'away': text(row['team2']['teamName']),
                'score': goals if status == 'FT' else [None, None], 'status': status,
                'leagueId': league_id, 'league': name})
        except (KeyError, TypeError, ValueError, AttributeError):
            invalid += 1
    return unique(games), invalid


def unique(rows):
    by_id = {}
    for row in rows:
        if row['id'] in by_id and by_id[row['id']] != row:
            raise CollectionError('Identifiants de matchs incohérents : source rejetée.')
        by_id[row['id']] = row
    return sorted(by_id.values(), key=lambda r: dt(r['date']))


def attach_history(games, source_id, now):
    """Historique connu AVANT la collecte et le match. Jamais de mélange de ligues."""
    finished = [g for g in games if g['status'] == 'FT' and dt(g['date']) < now]
    output = []
    for game in games:
        kickoff = dt(game['date'])
        if not now - timedelta(days=2) <= kickoff <= now + timedelta(days=14):
            continue
        result = {**game, 'simulated': False, 'collectedAt': iso(now),
                  'sourceId': source_id, 'source': SOURCES[source_id]['name'], 'stats': {},
                  'statsBasis': 'Source gratuite : résultats et calendriers uniquement. Les xG, tirs, possession, passes et duels ne sont pas fournis et restent N/D.',
                  'history': {}, 'dataIssues': []}
        for side in ('home', 'away'):
            team = game[side+'Id']
            previous = [g for g in finished if team in (g['homeId'], g['awayId'])
                        and dt(g['date']) < kickoff and g['id'] != game['id']]
            previous.sort(key=lambda g: dt(g['date']), reverse=True)
            result['history'][side] = [{'id': g['id'], 'date': g['date'], 'status': 'FT',
                'gf': g['score'][0 if g['homeId'] == team else 1],
                'ga': g['score'][1 if g['homeId'] == team else 0]} for g in previous[:10]]
            missing = [g for g in games if team in (g['homeId'], g['awayId'])
                and g['id'] != game['id'] and g['status'] in ('NS', 'TBD', 'UNVERIFIED', 'UNKNOWN', 'LIVE')
                and dt(g['date']) < min(kickoff, now - timedelta(hours=3))]
            if missing:
                result['dataIssues'].append(f"Résultats antérieurs manquants ou non vérifiés pour {game[side]} : analyse suspendue.")
            if previous and (now - dt(previous[0]['date'])).days > 30:
                result['dataIssues'].append(f"Le dernier résultat connu de {game[side]} date de plus de 30 jours.")
        output.append(result)
    return output


def read_previous(path):
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        if data.get('schemaVersion') == 1 and data.get('mode') == 'free' and isinstance(data.get('leagues'), list):
            return data
    except (OSError, ValueError, AttributeError):
        pass
    return {'leagues': []}


def collect(now=None, token=None, previous=None, fetch=get_json, pause=time.sleep):
    now = (now or datetime.now(UTC)).astimezone(UTC)
    previous = previous or {'leagues': []}
    season = now.year if now.month >= 7 else now.year - 1
    bundles, warnings, last_fdo = [], [], None
    old = {r.get('id'): r for r in previous.get('leagues', []) if isinstance(r, dict)}
    for league_id, (name, code, shortcut) in LEAGUES.items():
        games, source_id, errors, invalid = None, None, [], 0
        if token:
            if last_fdo is not None:
                pause(max(0, 6.5 - (time.monotonic() - last_fdo)))  # Sous 10 appels/minute, échecs compris.
            last_fdo = time.monotonic()
            try:
                payload = fetch(f'https://api.football-data.org/v4/competitions/{code}/matches', token)
                games, invalid = normalize_fdo(payload.get('matches') if isinstance(payload, dict) else None, league_id)
                source_id = 'football-data.org'
                if not games:
                    raise CollectionError('Aucun match valide dans la réponse.')
            except CollectionError as error:
                games = None
                errors.append(str(error))
        if games is None and shortcut:
            try:
                payload = fetch(f'https://api.openligadb.de/getmatchdata/{shortcut}/{season}')
                games, invalid = normalize_oldb(payload, league_id, season)
                source_id = 'openligadb'
                if not games:
                    raise CollectionError('Aucun match valide dans la réponse.')
            except CollectionError as error:
                games = None
                errors.append(str(error))
        if games is not None:
            rows = attach_history(games, source_id, now)
            if invalid:
                for row in rows:
                    row['dataIssues'].append('La source contient des lignes invalides : historique potentiellement incomplet, analyse suspendue.')
            bundle = {'id': league_id, 'name': name, 'season': season, 'sourceId': source_id,
                'collectedAt': iso(now), 'status': 'ready', 'fixtures': rows,
                'matchesInSeason': len(games), 'invalidRows': invalid,
                'latestResultAt': max((g['date'] for g in games if g['status'] == 'FT' and dt(g['date']) < now), default=None)}
            if errors:
                warnings.append(f'{name} : source de secours OpenLigaDB utilisée.')
            if invalid:
                warnings.append(f'{name} : {invalid} lignes invalides ignorées.')
            bundles.append(bundle)
        elif league_id in old and isinstance(old[league_id].get('fixtures'), list):
            # Ne pas rafraîchir l'horodatage de données qui n'ont PAS été recollectées.
            bundle = {**old[league_id], 'status': 'cached'}
            bundles.append(bundle)
            warnings.append(f'{name} : collecte impossible, dernier instantané conservé avec sa date d’origine.')
        else:
            bundles.append({'id': league_id, 'name': name, 'status': 'unavailable', 'fixtures': [],
                'collectedAt': None, 'sourceId': None})
            if errors:
                warnings.append(f'{name} : ' + ' '.join(errors))
    rows = [row for bundle in bundles for row in bundle['fixtures']
            if now - timedelta(days=2) <= dt(row['date']) <= now + timedelta(days=14)]
    sources_used = {b['sourceId'] for b in bundles if b.get('sourceId') in SOURCES}
    status = 'ready' if any(b['status'] == 'ready' for b in bundles) else 'cached' if rows else 'unavailable'
    return {'schemaVersion': 1, 'mode': 'free', 'status': status, 'updatedAt': iso(now),
        'source': 'Données gratuites : ' + (' / '.join(SOURCES[s]['name'] for s in sorted(sources_used)) or 'aucune source disponible'),
        'sources': {s: SOURCES[s] for s in sorted(sources_used)}, 'leagues': bundles,
        'fixtures': sorted(rows, key=lambda r: r['date']), 'warnings': warnings,
        'message': 'Données communautaires sans clé sur Bundesliga et Premier League. Football-Data.org étend la couverture si une clé gratuite est configurée. Les statistiques avancées ne sont pas incluses.',
        'configuredFootballData': bool(token)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / '.cache' / 'matchlab-free' / 'free.json')
    parser.add_argument('--require-data', action='store_true', help='Échouer si aucune ligue n’a pu être actualisée (test réseau).')
    args = parser.parse_args()
    old = read_previous(args.output)
    data = collect(token=os.environ.get('FOOTBALL_DATA_TOKEN', '').strip() or None, previous=old)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.output.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    tmp.replace(args.output)
    print(f"MatchLab gratuit : {data['status']} · {len(data['fixtures'])} affiches · aucune donnée avancée inventée.")
    for bundle in data['leagues']:
        print(f"  {bundle['name']} : {bundle['status']} · {len(bundle['fixtures'])} affiches · collecte {bundle['collectedAt'] or 'absente'}")
    if args.require_data and not any(b['status'] == 'ready' for b in data['leagues']):
        raise SystemExit('Aucune source accessible : ne pas présenter ce test comme une collecte réussie.')


if __name__ == '__main__':
    main()
