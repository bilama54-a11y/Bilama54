#!/usr/bin/env python3
"""Génère cages-over15/fallback.js à partir de data/cages-over15-europe.json.

Instantané hors-ligne embarqué : utilisé si ni le réseau ni le cache ne sont
disponibles. Ne pas éditer fallback.js à la main.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "cages-over15-europe.json"
OUT = ROOT / "cages-over15" / "fallback.js"


def main() -> None:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(
        "/* Instantané hors-ligne généré automatiquement par scripts/build_cages_over15_fallback.py — ne pas éditer à la main. */\n"
        f"export const FALLBACK_DATA = {payload};\n",
        encoding="utf-8",
    )
    print(f"{OUT.relative_to(ROOT)} : {len(data['teams'])} équipes, {len(data['leagues'])} championnats")


if __name__ == "__main__":
    main()
