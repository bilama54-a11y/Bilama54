#!/usr/bin/env python3
"""Génère l'instantané hors-ligne embarqué de l'app /vainqueur-net/ (22 ligues).

Lit data/vainqueurnet-europe.json (mis à jour toutes les 6 h par
update_vainqueurnet_data.py depuis ESPN), filtre sur les 22 championnats
déclarés dans vainqueur-net/engine.mjs (LEAGUES) et réécrit
vainqueur-net/fallback.js. Utilisé par le workflow de publication pour que
l'instantané hors-ligne reste synchronisé avec les données réelles.
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "vainqueurnet-europe.json"
ENGINE = ROOT / "vainqueur-net" / "engine.mjs"
OUT = ROOT / "vainqueur-net" / "fallback.js"


def league_slugs() -> list[str]:
    text = ENGINE.read_text(encoding="utf-8")
    block = text.split("export const LEAGUES = [", 1)[1].split("];", 1)[0]
    slugs = re.findall(r"slug:\s*'([^']+)'", block)
    if len(slugs) != 22 or len(set(slugs)) != 22:
        raise SystemExit(f"LEAGUES invalide : {len(slugs)} entrées dans {ENGINE}")
    return slugs


def build() -> str:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    slugs = set(league_slugs())
    subset = {
        "season": data.get("season"),
        "updatedAt": data.get("updatedAt"),
        "source": data.get("source"),
        "reference": data.get("reference"),
        "leagues": {k: v for k, v in data.get("leagues", {}).items() if k in slugs},
        "teams": [t for t in data.get("teams", []) if t.get("league") in slugs],
        "fixtures": [f for f in data.get("fixtures", []) if f.get("league") in slugs],
    }
    if len(subset["leagues"]) != 22:
        raise SystemExit(f"{len(subset['leagues'])} championnats sur 22 présents dans {SRC}")
    payload = json.dumps(subset, ensure_ascii=False, separators=(",", ":"))
    return ("/* Instantané hors-ligne généré automatiquement par "
            "scripts/build_vainqueurnet_fallback.py — ne pas éditer à la main. */\n"
            f"export const FALLBACK_DATA = {payload};\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="vérifie que fallback.js est à jour")
    args = ap.parse_args()
    content = build()
    if args.check:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != content:
            raise SystemExit("vainqueur-net/fallback.js n'est pas à jour")
        print("OK — instantané hors-ligne à jour (22 ligues)")
        return
    OUT.write_text(content, encoding="utf-8")
    print(f"OK — {OUT} ({len(content) // 1024} Kio, 22 ligues)")


if __name__ == "__main__":
    main()
