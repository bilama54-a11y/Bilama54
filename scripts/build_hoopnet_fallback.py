#!/usr/bin/env python3
"""Génère (ou vérifie) l'instantané hors-ligne hoopnet/fallback.js depuis data/nba-hoopnet.json."""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "nba-hoopnet.json"
OUT = ROOT / "hoopnet" / "fallback.js"


def render(data: dict) -> str:
    blob = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return (
        "/* Instantané hors-ligne HoopNet — généré par scripts/build_hoopnet_fallback.py.\n"
        "   Sources : API publique gratuite ESPN (standings + scoreboard).\n"
        "   Remplacé automatiquement à chaque collecte. */\n"
        f"export const FALLBACK_DATA = {blob};\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="vérifie que le fichier est à jour")
    args = parser.parse_args()

    if not SRC.exists():
        print(f"Source absente : {SRC}", file=sys.stderr)
        return 1
    data = json.loads(SRC.read_text(encoding="utf-8"))
    content = render(data)
    if args.check:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != content:
            print("hoopnet/fallback.js n'est pas à jour", file=sys.stderr)
            return 1
        print("OK — instantané hors-ligne à jour")
        return 0
    OUT.write_text(content, encoding="utf-8")
    print(f"Écrit {OUT} ({len(content)} octets)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
