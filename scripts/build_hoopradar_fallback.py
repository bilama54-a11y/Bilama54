#!/usr/bin/env python3
"""Génère l'instantané hors-ligne embarqué de l'app /hoopradar/ (NBA, 30 équipes).

Lit data/nba-hoopradar.json (mis à jour toutes les 6 h par
update_hoopradar_data.py) et réécrit hoopradar/fallback.js. Utilisé par le
workflow de publication pour que l'instantané hors-ligne reste synchronisé
avec les données réelles.
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "nba-hoopradar.json"
OUT = ROOT / "hoopradar" / "fallback.js"


def build() -> str:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    if len(data.get("teams", [])) != 30:
        raise SystemExit(f"{SRC} : {len(data.get('teams', []))} équipes au lieu de 30")
    subset = {
        "season": data.get("season"),
        "updatedAt": data.get("updatedAt"),
        "source": data.get("source"),
        "reference": data.get("reference"),
        "teams": data.get("teams", []),
        "fixtures": data.get("fixtures", []),
    }
    payload = json.dumps(subset, ensure_ascii=False, separators=(",", ":"))
    return ("/* Instantané hors-ligne généré automatiquement par "
            "scripts/build_hoopradar_fallback.py — ne pas éditer à la main. */\n"
            f"export const FALLBACK_DATA = {payload};\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="vérifie que fallback.js est à jour")
    args = ap.parse_args()
    content = build()
    if args.check:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != content:
            raise SystemExit("hoopradar/fallback.js n'est pas à jour")
        print("OK — instantané hors-ligne à jour (30 équipes NBA)")
        return
    OUT.write_text(content, encoding="utf-8")
    print(f"OK — {OUT} ({len(content) // 1024} Kio, 30 équipes NBA)")


if __name__ == "__main__":
    main()
