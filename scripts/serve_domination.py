#!/usr/bin/env python3
"""Serveur de développement DominaRadar (statique, sans dépendance).

Sert la racine du dépôt et redirige `/` vers l'application `/domination/`, afin
que l'application puisse lire l'instantané réel `data/domination.json` ou, à
défaut, la démonstration embarquée.

Usage :
  python3 scripts/serve_domination.py --port 8000
"""

from __future__ import annotations

import argparse
import functools
import http.server
import socketserver
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):  # noqa: N802 (API http.server)
        if self.path in ("/", "/index.html"):
            self.send_response(302)
            self.send_header("Location", "/domination/")
            self.end_headers()
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt, *args):  # silence relative
        pass


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="0.0.0.0")
    options = parser.parse_args(argv)
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer((options.host, options.port), Handler) as httpd:
        print(f"DominaRadar : http://localhost:{options.port}/domination/  (Ctrl+C pour arrêter)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nArrêt.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
