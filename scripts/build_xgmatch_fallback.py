#!/usr/bin/env python3
"""Génère xgmatch/fallback.js (instantané hors-ligne) et copie les données dans xgmatch/data.json.

Source : data/xgmatch-europe.json (produit par scripts/update_xgmatch_data.py).
Vérifie que les 21 championnats attendus sont présents avant d'écrire.
"""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "xgmatch-europe.json"
APP = ROOT / "xgmatch"

EXPECTED = {
    "eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "ned.1", "por.1", "bel.1", "tur.1",
    "cze.1", "gre.1", "aut.1", "pol.1", "rus.1", "sui.1",
    "eng.2", "ger.2", "esp.2", "fra.2", "ita.2", "ned.2",
}


def main() -> int:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    leagues = set(data["leagues"].keys())
    missing = EXPECTED - leagues
    if missing:
        print(f"[ERREUR] championnats manquants : {sorted(missing)}", file=sys.stderr)
        return 1
    if len(leagues & EXPECTED) != 21:
        print("[ERREUR] il faut exactement 21 championnats", file=sys.stderr)
        return 1

    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    header = ("/* Instantané hors-ligne généré automatiquement par "
              "scripts/build_xgmatch_fallback.py — ne pas éditer à la main. */\n")
    (APP / "fallback.js").write_text(header + "export const FALLBACK_DATA = " + payload + ";\n",
                                     encoding="utf-8")
    shutil.copyfile(SRC, APP / "data.json")
    print(f"[OK] xgmatch/fallback.js et xgmatch/data.json écrits "
          f"({len(leagues)} championnats, {len(data['teams'])} équipes, {len(data['fixtures'])} affiches)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
