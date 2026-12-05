#!/usr/bin/env python3
"""Serveur local sans dépendance : python3 scripts/serve_matchlab.py"""
import argparse
import json
import os
import re
from datetime import date
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from build_matchlab_pages import public_free
from update_matchlab_goals import public_snapshot
from matchlab_provider import LEAGUES, ProviderError, analysis, fixtures

ROOT = Path(__file__).resolve().parents[1] / 'matchlab'


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, code, data):
        raw = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == '/data/goals.json':
            cached = ROOT.parent / '.cache/matchlab-goals/goals.json'
            if cached.is_file():
                try:
                    return self.send_json(200, public_snapshot(json.loads(cached.read_text(encoding='utf-8'))))
                except (OSError, ValueError, TypeError, KeyError):
                    return self.send_json(503, {'error': 'Instantané attaque–défense invalide.'})
        if parsed.path == '/data/free.json':
            cached = ROOT.parent / '.cache' / 'matchlab-free' / 'free.json'
            if cached.is_file():
                try:
                    return self.send_json(200, public_free(json.loads(cached.read_text(encoding='utf-8'))))
                except (OSError, ValueError, TypeError, KeyError):
                    return self.send_json(503, {'error': 'Instantané gratuit invalide. Relancez le collecteur.'})
        if not parsed.path.startswith('/api/'):
            if any(part.startswith('.') for part in parsed.path.split('/') if part):
                return self.send_error(404)
            return super().do_GET()
        args = parse_qs(parsed.query)
        try:
            if parsed.path == '/api/health':
                return self.send_json(200, {'configured': bool(os.environ.get('API_FOOTBALL_KEY')), 'provider': 'API-Football', 'leagues': LEAGUES})
            if parsed.path == '/api/fixtures':
                day = args.get('date', [''])[0]
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day):
                    raise ValueError()
                date.fromisoformat(day)
                league = int(args.get('league', ['61'])[0])
                if league not in LEAGUES:
                    raise ValueError()
                return self.send_json(200, fixtures(day, league))
            if parsed.path == '/api/analysis':
                fixture_id = args.get('id', [''])[0]
                if not re.fullmatch(r'[1-9]\d{0,9}', fixture_id):
                    raise ValueError()
                return self.send_json(200, analysis(int(fixture_id)))
            return self.send_json(404, {'error': 'Route inconnue.'})
        except ValueError:
            return self.send_json(400, {'error': 'Paramètres invalides : date ISO, compétition autorisée ou identifiant numérique requis.'})
        except ProviderError as error:
            return self.send_json(503, {'error': str(error)})
        except (KeyError, TypeError):
            return self.send_json(502, {'error': 'Données incomplètes renvoyées par le fournisseur.'})

    def list_directory(self, path):
        self.send_error(404)
        return None


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8000)
    options = parser.parse_args()
    server = ThreadingHTTPServer(('0.0.0.0', options.port), Handler)
    print(f'MatchLab disponible sur le port {options.port}', flush=True)
    server.serve_forever()
