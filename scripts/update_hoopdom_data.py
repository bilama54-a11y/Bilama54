#!/usr/bin/env python3
"""Collecte NBA HoopDom : statistiques d'équipes + affiches à venir.

Mêmes sources que HoopRadar (site officiel NBA d'abord, replis
Basketball-Reference/ESPN) : la logique de collecte est réutilisée depuis
scripts/update_hoopradar_data.py (import), seul le fichier de sortie change.

Produit data/nba-hoopdom.json, consommé par la PWA hoopdom/ et régénéré
toutes les 6 h par le workflow update-hoopdom-data.yml. Si toutes les sources
échouent mais qu'un fichier précédent existe, il est conservé tel quel.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import update_hoopradar_data as up  # noqa: E402 - réutilise la cascade de collecte

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "nba-hoopdom.json"


def main() -> int:
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    season = up.season_str(now)
    year = up.bref_year(now)
    print(f"HoopDom — collecte NBA {season} ({now.isoformat()})")

    teams, teams_source = up.try_cascade("équipes via NBA officiel", up.collect_nba_api, season)
    if teams is None:
        teams, teams_source = up.try_cascade(
            "équipes via Basketball-Reference", up.collect_bref_teams, year)

    fixtures, fixtures_source = up.try_cascade("affiches via CDN officiel NBA", up.collect_cdn_schedule, now)
    if fixtures is None:
        fixtures, fixtures_source = up.try_cascade("affiches via ESPN", up.collect_espn_fixtures, now)
    if fixtures is None:
        fixtures, fixtures_source = up.try_cascade(
            "affiches via Basketball-Reference", up.collect_bref_fixtures, now, year)

    previous = None
    if OUT.exists():
        try:
            previous = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            previous = None

    if teams is None:
        if previous and previous.get("teams"):
            print("⚠ Aucune source d'équipes disponible : fichier précédent conservé.")
            return 0
        print("✗ Aucune donnée d'équipes collectée et aucun fichier précédent.")
        return 1

    if fixtures is None:
        if previous and previous.get("fixtures"):
            fixtures = previous["fixtures"]
            fixtures_source = "affiches du fichier précédent (collecte des affiches en échec)"
            print("⚠ Affiches indisponibles : reprises du fichier précédent.")
        else:
            fixtures = []
            fixtures_source = "aucune affiche collectée"

    fixtures = up.dedupe_sort(fixtures)
    known = {t["id"] for t in teams}
    fixtures = [f for f in fixtures if f["homeId"] in known and f["awayId"] in known]

    total_gp = sum(t["gp"] for t in teams)
    total_pf = sum(t["pf"] for t in teams)
    total_pa = sum(t["pa"] for t in teams)
    mu_total = (total_pf + total_pa) / total_gp if total_gp else 0.0

    data = {
        "season": season,
        "updatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": f"Équipes : {teams_source} · Affiches : {fixtures_source} · Heures en UTC",
        "reference": "P = points marqués par match · PE = points encaissés par match · T = P+PE · rang défensif = rang de compétition sur PE croissant",
        "teams": sorted(teams, key=lambda t: t["name"]),
        "fixtures": fixtures,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"OK — {OUT}")
    print(f"  {len(teams)} équipes · {len(fixtures)} affiches à venir ({up.WINDOW_DAYS} jours)")
    print(f"  Moyenne NBA du total T = {mu_total:.2f} (P moy {total_pf / total_gp:.2f} · PE moy {total_pa / total_gp:.2f})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
