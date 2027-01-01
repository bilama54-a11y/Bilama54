#!/usr/bin/env python3
"""
Met à jour data/cages-over15-europe.json — « Cages Over 1.5 ».

Même périmètre que Vainqueur Net : 22 championnats (voir LEAGUES ci-dessous).

Source unique : open-matchday (dépôt GitHub, mis à jour quotidiennement)
  - results_2627.csv  : résultats (buts marqués/encaissés → cages inviolées CS)
  - fixtures_2627.csv : affiches à venir (fenêtre de 14 jours)

ESPN ne publie pas les cages inviolées : la source ESPN utilisée par Vainqueur
Net ne peut donc pas alimenter cette application. open-matchday fournit les
scores match par match, à partir desquels on calcule :
  - mp  : matchs joués, gf/ga : buts marqués/encaissés,
  - cs  : cages inviolées (ga == 0), avec les splits domicile (cs_home)
          et extérieur (cs_away) ;
  - pour chaque championnat : matchesPlayed = Σmp ÷ 2,
    totalCleanSheets = Σcs, csPerMatch = Σcs ÷ matchesPlayed  (= Z du moteur).

Résilience : si un championnat ne peut pas être collecté, ses données
précédemment publiées sont conservées et il est marqué « repli ».
Le fichier n'est remplacé que si au moins un championnat a été collecté.

Exécuté par .github/workflows/update-cages-over15-data.yml (toutes les 6 h).
"""
from __future__ import annotations

import csv
import base64
import gzip
import io
import json
import os
import sys
import unicodedata
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "cages-over15-europe.json"

SEASON = "2627"
OMD_BASE = "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data"
OMD_API = "https://api.github.com/repos/oladeeayo/open-matchday/contents/data"
UA = "Mozilla/5.0 (compatible; Bilama54-CagesOver15/1.0; +https://github.com/bilama54-a11y/Bilama54)"
FIXTURE_WINDOW_DAYS = 14
MIN_MATCHES = 40
MIN_TEAMS = 10

# (slug ESPN/Vainqueur Net, dossier open-matchday, nom, pays, division) — 22 championnats
LEAGUES = [
    ("eng.1", "ENG_1_premier-league", "Premier League", "Angleterre", "D1"),
    ("eng.2", "ENG_2_championship", "Championship", "Angleterre", "D2"),
    ("eng.3", "ENG_3_league-one", "League One", "Angleterre", "D3"),
    ("eng.4", "ENG_4_league-two", "League Two", "Angleterre", "D4"),
    ("esp.1", "ESP_1_la-liga", "LaLiga", "Espagne", "D1"),
    ("esp.2", "ESP_2_segunda-division", "Liga 2 (Segunda División)", "Espagne", "D2"),
    ("ita.1", "ITA_1_serie-a", "Serie A", "Italie", "D1"),
    ("ita.2", "ITA_2_serie-b", "Serie B", "Italie", "D2"),
    ("ger.1", "GER_1_bundesliga", "Bundesliga", "Allemagne", "D1"),
    ("ger.2", "GER_2_2-bundesliga", "2. Bundesliga", "Allemagne", "D2"),
    ("fra.1", "FRA_1_ligue-1", "Ligue 1", "France", "D1"),
    ("fra.2", "FRA_2_ligue-2", "Ligue 2", "France", "D2"),
    ("ned.1", "NED_1_eredivisie", "Eredivisie", "Pays-Bas", "D1"),
    ("por.1", "POR_1_primeira-liga", "Primeira Liga", "Portugal", "D1"),
    ("bel.1", "BEL_1_pro-league", "Pro League", "Belgique", "D1"),
    ("tur.1", "TUR_1_super-lig", "Süper Lig", "Turquie", "D1"),
    ("cze.1", "CZE_1_chance-liga", "Chance Liga", "Tchéquie", "D1"),
    ("gre.1", "GRE_1_super-league", "Super League (Grèce)", "Grèce", "D1"),
    ("aut.1", "AUT_1_bundesliga", "Bundesliga (Autriche)", "Autriche", "D1"),
    ("pol.1", "POL_1_ekstraklasa", "Ekstraklasa", "Pologne", "D1"),
    ("rus.1", "RUS_1_premier-liga", "Premier Liga (Russie)", "Russie", "D1"),
    ("sui.1", "SUI_1_super-league", "Super League (Suisse)", "Suisse", "D1"),
]


def _decode(raw: bytes) -> str:
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    return raw.decode("utf-8", errors="replace").lstrip("\ufeff")


def fetch_text(path: str, timeout: int = 40) -> str:
    """Télécharge un CSV open-matchday ; repli sur l'API contents si raw est injoignable."""
    errors = []
    try:
        req = urllib.request.Request(f"{OMD_BASE}/{path}", headers={"User-Agent": UA, "Accept-Encoding": "gzip"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return _decode(resp.read())
    except Exception as exc:  # noqa: BLE001
        errors.append(f"raw: {exc}")
    headers = {"User-Agent": UA, "Accept": "application/vnd.github.raw+json"}
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        req = urllib.request.Request(f"{OMD_API}/{path}", headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return _decode(resp.read())
    except Exception as exc:  # noqa: BLE001
        errors.append(f"api: {exc}")
    raise OSError(" | ".join(errors))


def norm(name: str) -> str:
    s = unicodedata.normalize("NFD", name or "").encode("ascii", "ignore").decode()
    s = "".join(ch if ch.isalnum() else " " for ch in s.lower())
    return " ".join(s.split())


def slugify(name: str) -> str:
    return norm(name).replace(" ", "-")


def parse_date(s: str):
    s = (s or "").strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d/%m/%y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def played_rows(text: str) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        hg, ag = (r.get("ft_home") or "").strip(), (r.get("ft_away") or "").strip()
        if hg == "" or ag == "":
            continue
        d = parse_date(r.get("date", ""))
        if not d or not (r.get("home") and r.get("away")):
            continue
        out.append({"date": d, "home": r["home"].strip(), "away": r["away"].strip(),
                    "hg": int(hg), "ag": int(ag)})
    return out


def upcoming_rows(text: str, lo: date, hi: date) -> list[dict]:
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        d = parse_date(r.get("date", ""))
        if not d or not (lo <= d <= hi):
            continue
        if (r.get("ft_home") or "").strip() != "" or (r.get("ft_away") or "").strip() != "":
            continue
        if not (r.get("home") and r.get("away")):
            continue
        out.append({"date": d, "time": (r.get("time") or "").strip(), "gw": (r.get("gw") or "").strip(),
                    "home": r["home"].strip(), "away": r["away"].strip()})
    return out


def empty_line() -> dict:
    return {"mp": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0, "cs": 0}


def build_league(lg: tuple, lo: date, hi: date) -> tuple[dict, list[dict], dict]:
    slug, folder, name, country, tier = lg
    played = played_rows(fetch_text(f"{folder}/results_{SEASON}.csv"))
    if not played:
        raise RuntimeError("aucun résultat joué")
    try:
        upcoming = upcoming_rows(fetch_text(f"{folder}/fixtures_{SEASON}.csv"), lo, hi)
    except Exception:  # noqa: BLE001 — affiches optionnelles
        upcoming = []

    teams: dict[str, dict] = {}
    disp: dict[str, str] = {}

    def key(n: str) -> str:
        k = norm(n)
        if k not in teams:
            teams[k] = {"total": empty_line(), "home": empty_line(), "away": empty_line(), "form": []}
            disp[k] = n
        return k

    for r in sorted(played, key=lambda x: x["date"]):
        h, a = key(r["home"]), key(r["away"])
        hg, ag = r["hg"], r["ag"]
        for t, gf, ga, side in ((h, hg, ag, "home"), (a, ag, hg, "away")):
            st, d = teams[t], teams[t][side]
            d["mp"] += 1; d["gf"] += gf; d["ga"] += ga
            st["total"]["mp"] += 1; st["total"]["gf"] += gf; st["total"]["ga"] += ga
            if ga == 0:
                st["total"]["cs"] += 1; d["cs"] += 1
            if gf > ga:
                d["w"] += 1; st["total"]["w"] += 1; st["total"]["pts"] += 3; st["form"].append("W")
            elif gf == ga:
                d["d"] += 1; st["total"]["d"] += 1; st["total"]["pts"] += 1; st["form"].append("D")
            else:
                d["l"] += 1; st["total"]["l"] += 1; st["form"].append("L")

    teams_count = len(teams)
    total_mp = sum(t["total"]["mp"] for t in teams.values())
    matches = total_mp // 2
    total_gf = sum(t["total"]["gf"] for t in teams.values())
    total_ga = sum(t["total"]["ga"] for t in teams.values())
    total_cs = sum(t["total"]["cs"] for t in teams.values())
    if matches < MIN_MATCHES or teams_count < MIN_TEAMS:
        raise RuntimeError(f"{matches} matchs / {teams_count} équipes : données insuffisantes")
    if total_gf != total_ga:
        raise RuntimeError(f"incohérence buts marqués/encaissés ({total_gf} vs {total_ga})")
    cs_per_match = total_cs / matches
    if not (0.05 < cs_per_match < 1.3):
        raise RuntimeError(f"moyenne CS/match aberrante ({cs_per_match:.4f})")

    entries = []
    for k, st in teams.items():
        entries.append({
            "id": slugify(disp[k]), "league": slug, "name": disp[k],
            "mp": st["total"]["mp"], "w": st["total"]["w"], "d": st["total"]["d"], "l": st["total"]["l"],
            "gf": st["total"]["gf"], "ga": st["total"]["ga"], "pts": st["total"]["pts"],
            "cs": st["total"]["cs"], "cs_home": st["home"]["cs"], "cs_away": st["away"]["cs"],
            "home": {k2: st["home"][k2] for k2 in ("mp", "w", "d", "l", "gf", "ga", "cs")},
            "away": {k2: st["away"][k2] for k2 in ("mp", "w", "d", "l", "gf", "ga", "cs")},
            "form": "".join(st["form"][-5:]),
            "_k": k,
        })
    # sanity : cs = cs_home + cs_away pour chaque équipe
    for e in entries:
        if e["cs"] != e["cs_home"] + e["cs_away"] or e["cs"] > e["mp"]:
            raise RuntimeError(f"incohérence CS pour {e['name']}")
    entries.sort(key=lambda e: (-e["pts"], -(e["gf"] - e["ga"]), e["name"]))
    for i, e in enumerate(entries, 1):
        e["rank"] = i

    fixtures = []
    for f in upcoming:
        fixtures.append({
            "date": f["date"].isoformat(), "time": f["time"], "league": slug, "gw": f["gw"],
            "home": f["home"], "away": f["away"],
            "homeId": slugify(f["home"]), "awayId": slugify(f["away"]),
        })
    # identifiants des affiches : doivent exister dans le classement
    ids = {(e["league"], e["id"]) for e in entries}
    fixtures = [f for f in fixtures if (slug, f["homeId"]) in ids and (slug, f["awayId"]) in ids]

    summary = {
        "id": slug, "name": name, "country": country, "tier": tier,
        "teamsCount": teams_count, "matchesPlayed": matches,
        "totalGoals": total_gf, "totalCleanSheets": total_cs,
        "csPerMatch": round(cs_per_match, 4), "source": "open-matchday",
    }
    entries_public = [{k: v for k, v in e.items() if k != "_k"} for e in entries]
    return summary, entries_public, {"fixtures": fixtures}


def read_previous() -> dict:
    try:
        return json.loads(OUT_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def main() -> int:
    today = datetime.now(timezone.utc).date()
    lo, hi = today, today + timedelta(days=FIXTURE_WINDOW_DAYS)
    prev = read_previous()
    prev_leagues = prev.get("leagues", {}) or {}
    prev_teams = [t for t in (prev.get("teams") or [])]
    prev_fixtures = prev.get("fixtures") or []

    leagues, teams, fixtures, stale, errors = {}, [], [], [], []
    for lg in LEAGUES:
        slug = lg[0]
        try:
            summary, entries, extra = build_league(lg, lo, hi)
            leagues[slug] = summary
            teams.extend(entries)
            fixtures.extend(extra["fixtures"])
            print(f"  ✓ {lg[2]:28s} {summary['matchesPlayed']:4d} matchs · CS/m {summary['csPerMatch']:.4f}")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{slug}: {exc}")
            if slug in prev_leagues:
                leagues[slug] = dict(prev_leagues[slug], source=prev_leagues[slug].get("source", "open-matchday") + " (repli)")
                teams.extend(t for t in prev_teams if t.get("league") == slug)
                fixtures.extend(f for f in prev_fixtures if f.get("league") == slug)
                stale.append(slug)
            print(f"  ✗ {lg[2]} : {exc}", file=sys.stderr)

    if not leagues:
        print("Aucun championnat collecté : fichier non modifié.", file=sys.stderr)
        return 1

    data = {
        "season": "2026-27",
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "open-matchday (GitHub, quotidien) — calcul des cages inviolées à partir des scores match par match · "
                  "repli sur l'instantané précédent pour : " + (", ".join(stale) or "aucun"),
        "reference": {
            "rule": "Cages Over 1.5 : 3 conditions (voir docs/cages-over15.md)",
            "buGoalsPerMatchMin": 1.4,
            "csPerMatch": "Z = Σ cages inviolées ÷ matchs joués du championnat",
            "leaguesCount": len(leagues),
            "staleLeagues": stale,
            "errors": errors,
        },
        "leagues": leagues,
        "teams": teams,
        "fixtures": fixtures,
    }
    OUT_FILE.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(leagues)}/{len(LEAGUES)} championnats écrits dans {OUT_FILE.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
