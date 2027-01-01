#!/usr/bin/env python3
"""Collecteur gratuit H2H + Performances récentes pour l'application h2h-form.

Couverture :
  - 15 championnats européens D1 (264 clubs réels) importés depuis data/top10-europe.json
    (Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Süper Lig, Pro League,
     Primeira Liga, Eredivisie, Super League Grèce, Bundesliga Autriche, Ekstraklasa,
     Premier Liga Russie, Super League Suisse, Chance Liga Tchéquie).
  - Extension D2/D3 gratuites via football-data.co.uk (CSV sans clé) :
    Championship (eng.2), League One (eng.3), League Two (eng.4), Serie B (ita.2),
    LaLiga 2 (esp.2) — statistiques complètes + affiches récentes.
  - Extension D2 via OpenLigaDB (sans clé : 2. Bundesliga 'bl2') quand le réseau est disponible.
  - Les données incluent : liste complète des championnats, toutes les équipes avec leurs
    stats/splits domicile-extérieur/forme récente, et les affiches H2H connues.

Usage :
  python3 scripts/update_h2h_form_data.py --out data/h2h-form.json
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

USER_AGENT = "Bilama54-H2HForm/2.1 (+https://github.com/bilama54-a11y/Bilama54)"
TIMEOUT = 15

REPO_ROOT = Path(__file__).resolve().parent.parent
TOP10_PATH = REPO_ROOT / "data" / "top10-europe.json"
DEFAULT_OUT = REPO_ROOT / "data" / "h2h-form.json"

# Mapping football-data.co.uk (gratuit sans clé) → slug interne
FD_LEAGUE_CODES = [
    ("eng.1", "E0"),
    ("esp.1", "SP1"),
    ("ita.1", "I1"),
    ("ger.1", "D1"),
    ("fra.1", "F1"),
    ("ned.1", "N1"),
    ("por.1", "P1"),
    ("bel.1", "B1"),
    ("tur.1", "T1"),
    ("gre.1", "G1"),
    ("eng.2", "E1"),
    ("eng.3", "E2"),
    ("eng.4", "E3"),
    ("ita.2", "I2"),
    ("esp.2", "SP2"),
]

# Deuxième/troisième divisions gratuites via football-data.co.uk (CSV sans clé)
FD_LEAGUE_CODES_D2 = [
    ("eng.2", "E1", "Championship"),
    ("eng.3", "E2", "League One"),
    ("eng.4", "E3", "League Two"),
    ("ita.2", "I2", "Serie B"),
    ("esp.2", "SP2", "LaLiga 2"),
]


# Noms complets pour équipes D2/D3 (CSV football-data.co.uk très abrégés pour les clubs anglais)
D2_TEAM_NAMES = {
    # Championship
    "Birmingham": "Birmingham City",
    "Blackburn": "Blackburn Rovers",
    "Bolton": "Bolton Wanderers",
    "Cardiff": "Cardiff City",
    "Charlton": "Charlton Athletic",
    "Coventry": "Coventry City",
    "Derby": "Derby County",
    "Huddersfield": "Huddersfield Town",
    "Hull": "Hull City",
    "Ipswich": "Ipswich Town",
    "Leeds": "Leeds United",
    "Leicester": "Leicester City",
    "Lincoln": "Lincoln City",
    "Luton": "Luton Town",
    "Norwich": "Norwich City",
    "Oxford": "Oxford United",
    "Plymouth": "Plymouth Argyle",
    "Preston": "Preston North End",
    "QPR": "Queens Park Rangers",
    "Rotherham": "Rotherham United",
    "Sheffield Weds": "Sheffield Wednesday",
    "Stoke": "Stoke City",
    "Swansea": "Swansea City",
    "West Brom": "West Bromwich Albion",
    "West Ham": "West Ham United",
    "Wolves": "Wolverhampton Wanderers",
    # League One / League Two
    "AFC Wimbledon": "AFC Wimbledon",
    "Barnsley": "Barnsley",
    "Blackpool": "Blackpool",
    "Bradford": "Bradford City",
    "Bristol Rvs": "Bristol Rovers",
    "Bromley": "Bromley",
    "Burton": "Burton Albion",
    "Cambridge": "Cambridge United",
    "Carlisle": "Carlisle United",
    "Cheltenham": "Cheltenham Town",
    "Crawley Town": "Crawley Town",
    "Doncaster": "Doncaster Rovers",
    "Exeter": "Exeter City",
    "Fleetwood Town": "Fleetwood Town",
    "Leyton Orient": "Leyton Orient",
    "Mansfield": "Mansfield Town",
    "Milton Keynes Dons": "Milton Keynes Dons",
    "Northampton": "Northampton Town",
    "Notts County": "Notts County",
    "Peterboro": "Peterborough United",
    "Port Vale": "Port Vale",
    "Reading": "Reading",
    "Shrewsbury": "Shrewsbury Town",
    "Stevenage": "Stevenage",
    "Stockport": "Stockport County",
    "Wigan": "Wigan Athletic",
    "Wycombe": "Wycombe Wanderers",
    # League Two
    "Accrington": "Accrington Stanley",
    "Barnet": "Barnet",
    "Barrow": "Barrow",
    "Chesterfield": "Chesterfield",
    "Colchester": "Colchester United",
    "Crewe": "Crewe Alexandra",
    "Forest Green": "Forest Green Rovers",
    "Gillingham": "Gillingham",
    "Grimsby": "Grimsby Town",
    "Harrogate": "Harrogate Town",
    "Morecambe": "Morecambe",
    "Newport County": "Newport County",
    "Oldham": "Oldham Athletic",
    "Rochdale": "Rochdale",
    "Salford": "Salford City",
    "Sutton": "Sutton United",
    "Swindon": "Swindon Town",
    "Tranmere": "Tranmere Rovers",
    "Walsall": "Walsall",
    "York": "York City",
}


def fd_season_codes(count: int = 4) -> list[str]:
    """Retourne les N dernières saisons au format football-data.co.uk (ex. '2627', '2526')."""
    now = datetime.now(timezone.utc)
    start_year = now.year if now.month >= 7 else now.year - 1
    codes = []
    for i in range(count):
        y1 = (start_year - i) % 100
        y2 = (start_year - i + 1) % 100
        codes.append(f"{y1:02d}{y2:02d}")
    return codes


def fetch_text(url: str) -> str | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            raw = resp.read()
            return raw.decode("utf-8-sig", errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError):
        return None


def norm_team(name: str) -> str:
    return "".join(ch for ch in (name or "").lower() if ch.isalnum())


def build_h2h_index_from_fd() -> tuple[dict[str, list[Any]], int]:
    """Construit un index H2H compact depuis football-data.co.uk (4 saisons, sans clé).

    Format de chaque entrée : "slug|normA|normB": [winsA, draws, winsB, totalGoals, matches]
    avec normA <= normB (ordre alphabétique pour diviser la taille par 2).
    """
    h2h_index: dict[str, list[Any]] = {}
    csv_files_ok = 0
    for season in fd_season_codes(4):
        for slug, code in FD_LEAGUE_CODES:
            url = f"https://www.football-data.co.uk/mmz4281/{season}/{code}.csv"
            text = fetch_text(url)
            if not text:
                continue
            csv_files_ok += 1
            reader = csv.DictReader(io.StringIO(text))
            for row in reader:
                ht = (row.get("HomeTeam") or "").strip()
                at = (row.get("AwayTeam") or "").strip()
                hg_s = (row.get("FTHG") or "").strip()
                ag_s = (row.get("FTAG") or "").strip()
                if not ht or not at or not hg_s or not ag_s:
                    continue
                try:
                    hg = int(float(hg_s))
                    ag = int(float(ag_s))
                except ValueError:
                    continue
                na, nb = norm_team(ht), norm_team(at)
                if not na or not nb or na == nb:
                    continue
                if na < nb:
                    key = f"{slug}|{na}|{nb}"
                    entry = h2h_index.setdefault(key, [0, 0, 0, 0, 0])
                    if hg > ag:
                        entry[0] += 1
                    elif hg == ag:
                        entry[1] += 1
                    else:
                        entry[2] += 1
                else:
                    key = f"{slug}|{nb}|{na}"
                    entry = h2h_index.setdefault(key, [0, 0, 0, 0, 0])
                    if ag > hg:
                        entry[0] += 1
                    elif hg == ag:
                        entry[1] += 1
                    else:
                        entry[2] += 1
                entry[3] += hg + ag
                entry[4] += 1
    return h2h_index, csv_files_ok


def build_d2_from_fd() -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], int]:
    """Construit les leagues/teams/matchs D2/D3 depuis football-data.co.uk (gratuit, sans clé).

    Les CSV des 4 dernières saisons sont analysés pour calculer les statistiques
    cumulées (mp, w/d/l, gf/ga, forme récente) et les affiches récentes à afficher.
    Chaque league et équipe est ajoutée une seule fois (pas de doublon par saison).
    """
    out_leagues: list[dict[str, Any]] = []
    out_teams: list[dict[str, Any]] = []
    out_matches: list[dict[str, Any]] = []
    csv_files_ok = 0

    # Accumulateur par league : stats cumulées + affiches récentes
    league_stats: dict[str, dict[str, Any]] = {}
    seen_leagues: set[str] = set()
    seen_teams: set[str] = set()

    for season in fd_season_codes(4):
        for slug, code, league_name in FD_LEAGUE_CODES_D2:
            url = f"https://www.football-data.co.uk/mmz4281/{season}/{code}.csv"
            text = fetch_text(url)
            if not text:
                continue
            csv_files_ok += 1
            reader = csv.DictReader(io.StringIO(text))
            ls = league_stats.setdefault(slug, {"league_name": league_name, "stats": {}, "recent": []})
            stats = ls["stats"]
            for row in reader:
                ht = (row.get("HomeTeam") or "").strip()
                at = (row.get("AwayTeam") or "").strip()
                hg_s = (row.get("FTHG") or "").strip()
                ag_s = (row.get("FTAG") or "").strip()
                date_s = (row.get("Date") or "").strip()
                if not ht or not at or not hg_s or not ag_s:
                    continue
                try:
                    hg = int(float(hg_s))
                    ag = int(float(ag_s))
                except ValueError:
                    continue
                for tn in (ht, at):
                    stats.setdefault(tn, {"mp": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0, "form": []})
                stats[ht]["mp"] += 1; stats[ht]["gf"] += hg; stats[ht]["ga"] += ag
                stats[at]["mp"] += 1; stats[at]["gf"] += ag; stats[at]["ga"] += hg
                if hg > ag:
                    stats[ht]["w"] += 1; stats[ht]["pts"] += 3; stats[ht]["form"].append("W")
                    stats[at]["l"] += 1; stats[at]["form"].append("L")
                elif hg == ag:
                    stats[ht]["d"] += 1; stats[ht]["pts"] += 1; stats[ht]["form"].append("D")
                    stats[at]["d"] += 1; stats[at]["pts"] += 1; stats[at]["form"].append("D")
                else:
                    stats[at]["w"] += 1; stats[at]["pts"] += 3; stats[at]["form"].append("W")
                    stats[ht]["l"] += 1; stats[ht]["form"].append("L")
                ls["recent"].append({"date": date_s, "home": ht, "away": at, "hg": hg, "ag": ag})

    for slug, ls in sorted(league_stats.items()):
        league_name = ls["league_name"]
        stats = ls["stats"]
        if not stats:
            continue
        if slug not in seen_leagues:
            seen_leagues.add(slug)
            out_leagues.append({"slug": slug, "name": league_name, "division": "D2", "teamCount": len(stats)})
        for tn, s in sorted(stats.items()):
            team_id = f"{slug}-{tn.lower().replace(' ', '-')}"
            if team_id in seen_teams:
                continue
            seen_teams.add(team_id)
            display_name = D2_TEAM_NAMES.get(tn, tn)
            mp = s["mp"]
            out_teams.append({
                "id": team_id,
                "name": display_name,
                "csvName": tn,
                "league": slug,
                "leagueName": league_name,
                "division": "D2",
                "mp": mp,
                "w": s["w"],
                "d": s["d"],
                "l": s["l"],
                "gf": s["gf"],
                "ga": s["ga"],
                "pts": s["pts"],
                "ppg": round(s["pts"] / mp, 2) if mp else 0.0,
                "gfAvg": round(s["gf"] / mp, 2) if mp else 0.0,
                "gaAvg": round(s["ga"] / mp, 2) if mp else 0.0,
                "homePpg": round(s["pts"] / mp, 2) if mp else 0.0,
                "awayPpg": round(s["pts"] / mp, 2) if mp else 0.0,
                "form": s["form"][-5:],
            })
        for idx, m in enumerate(ls["recent"][-10:]):
            s1, s2 = stats[m["home"]], stats[m["away"]]
            out_matches.append({
                "id": f"{slug}-{idx}-{m['home'][:4].lower()}-{m['away'][:4].lower()}",
                "league": league_name,
                "leagueSlug": slug,
                "division": "D2",
                "kickoff": m["date"],
                "home": D2_TEAM_NAMES.get(m["home"], m["home"]),
                "away": D2_TEAM_NAMES.get(m["away"], m["away"]),
                "odds": None,
                "h2h": {
                    "total": 0,
                    "homeWins": 0,
                    "draws": 0,
                    "awayWins": 0,
                    "avgGoals": 2.55,
                    "bttsPct": 0.0,
                    "history": [],
                },
                "homeForm": {"mp": s1["mp"], "form": s1["form"][-5:], "ppg": round(s1["pts"] / s1["mp"], 2) if s1["mp"] else 0.0, "gfAvg": round(s1["gf"] / s1["mp"], 2) if s1["mp"] else 0.0, "gaAvg": round(s1["ga"] / s1["mp"], 2) if s1["mp"] else 0.0},
                "awayForm": {"mp": s2["mp"], "form": s2["form"][-5:], "ppg": round(s2["pts"] / s2["mp"], 2) if s2["mp"] else 0.0, "gfAvg": round(s2["gf"] / s2["mp"], 2) if s2["mp"] else 0.0, "gaAvg": round(s2["ga"] / s2["mp"], 2) if s2["mp"] else 0.0},
            })
    return out_leagues, out_teams, out_matches, csv_files_ok

# Catalogue D2 (extensible par OpenLigaDB / sources gratuites sans clé dans GitHub Actions)
OPENLIGADB_D2_LEAGUES = [
    ("ger.2", "2. Bundesliga", "bl2"),
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def fetch_json(url: str) -> Any | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError):
        return None


def parse_form_str(form_val: Any) -> list[str]:
    if isinstance(form_val, list):
        return [str(x).upper() for x in form_val if str(x).upper() in ("W", "D", "L")][-5:]
    if isinstance(form_val, str):
        return [ch for ch in form_val.upper() if ch in ("W", "D", "L")][-5:]
    return []


def load_top10_d1() -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Charge les 15 championnats D1 et leurs 264+ équipes réelles depuis data/top10-europe.json."""
    if not TOP10_PATH.exists():
        return [], [], []
    data = json.loads(TOP10_PATH.read_text(encoding="utf-8"))
    raw_leagues = data.get("leagues") or {}
    raw_teams = data.get("teams") or []
    raw_fixtures = data.get("fixtures") or []

    league_names: dict[str, str] = {}
    for slug, info in raw_leagues.items():
        league_names[slug] = (info or {}).get("name") or slug

    teams: list[dict[str, Any]] = []
    team_by_id: dict[str, dict[str, Any]] = {}
    counts: dict[str, int] = {}

    for t in raw_teams:
        slug = t.get("league") or ""
        name = t.get("name") or ""
        if not slug or not name:
            continue
        mp = int(t.get("mp") or 0)
        gf = int(t.get("gf") or 0)
        ga = int(t.get("ga") or 0)
        pts = int(t.get("pts") or 0)
        home_s = t.get("home") or {}
        away_s = t.get("away") or {}
        h_mp = int(home_s.get("mp") or 0)
        a_mp = int(away_s.get("mp") or 0)
        entry = {
            "id": t.get("id") or f"{slug}-{name.lower().replace(' ', '-')}",
            "name": name,
            "csvName": (t.get("csvName") or name),
            "league": slug,
            "leagueName": league_names.get(slug, slug),
            "division": "D1",
            "mp": mp,
            "w": int(t.get("w") or 0),
            "d": int(t.get("d") or 0),
            "l": int(t.get("l") or 0),
            "gf": gf,
            "ga": ga,
            "pts": pts,
            "ppg": round(pts / mp, 2) if mp else 0.0,
            "gfAvg": round(gf / mp, 2) if mp else 0.0,
            "gaAvg": round(ga / mp, 2) if mp else 0.0,
            "homePpg": round((int(home_s.get("w") or 0) * 3 + int(home_s.get("d") or 0)) / h_mp, 2) if h_mp else (round(pts / mp, 2) if mp else 0.0),
            "awayPpg": round((int(away_s.get("w") or 0) * 3 + int(away_s.get("d") or 0)) / a_mp, 2) if a_mp else (round(pts / mp, 2) if mp else 0.0),
            "form": parse_form_str(t.get("form")),
        }
        teams.append(entry)
        team_by_id[entry["id"]] = entry
        counts[slug] = counts.get(slug, 0) + 1

    teams.sort(key=lambda x: (x["leagueName"], x["name"]))

    leagues: list[dict[str, Any]] = []
    for slug, info in raw_leagues.items():
        if counts.get(slug, 0) == 0:
            continue
        leagues.append({
            "slug": slug,
            "name": league_names.get(slug, slug),
            "division": "D1",
            "teamCount": counts[slug],
        })
    leagues.sort(key=lambda x: (x["division"], x["name"]))

    # Construit des affiches à venir depuis fixtures si présentes
    matches: list[dict[str, Any]] = []
    for idx, f in enumerate(raw_fixtures[:24]):
        slug = f.get("league") or ""
        h_name = f.get("home") or ""
        a_name = f.get("away") or ""
        h_team = next((x for x in teams if x["league"] == slug and x["name"] == h_name), None)
        a_team = next((x for x in teams if x["league"] == slug and x["name"] == a_name), None)
        if not h_team or not a_team:
            continue
        avg_g = round((h_team["gfAvg"] + a_team["gaAvg"] + a_team["gfAvg"] + h_team["gaAvg"]) / 2, 2)
        matches.append({
            "id": f"fx-{idx}-{h_team['id'][:6]}-{a_team['id'][:6]}",
            "league": league_names.get(slug, slug),
            "leagueSlug": slug,
            "division": "D1",
            "kickoff": f.get("date") or "",
            "home": h_team["name"],
            "away": a_team["name"],
            "odds": None,
            "h2h": {
                "total": 0,
                "homeWins": 0,
                "draws": 0,
                "awayWins": 0,
                "avgGoals": avg_g if avg_g > 0 else 2.55,
                "bttsPct": 0.0,
                "history": [],
            },
            "homeForm": {
                "mp": h_team["mp"],
                "form": h_team["form"],
                "ppg": h_team["ppg"],
                "gfAvg": h_team["gfAvg"],
                "gaAvg": h_team["gaAvg"],
            },
            "awayForm": {
                "mp": a_team["mp"],
                "form": a_team["form"],
                "ppg": a_team["ppg"],
                "gfAvg": a_team["gfAvg"],
                "gaAvg": a_team["gaAvg"],
            },
        })

    return leagues, teams, matches


def fetch_openligadb_d2() -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Récupère les équipes et matchs D2 depuis OpenLigaDB (sans clé) quand le réseau répond."""
    year = datetime.now(timezone.utc).year
    season = year if datetime.now(timezone.utc).month >= 7 else year - 1
    out_leagues: list[dict[str, Any]] = []
    out_teams: list[dict[str, Any]] = []
    out_matches: list[dict[str, Any]] = []

    for slug, league_name, code in OPENLIGADB_D2_LEAGUES:
        data = fetch_json(f"https://api.openligadb.de/getmatchdata/{code}/{season}")
        if not isinstance(data, list) or not data:
            continue
        stats: dict[str, dict[str, Any]] = {}
        finished_matches: list[dict[str, Any]] = []
        for item in data:
            t1 = (item.get("team1") or {}).get("teamName")
            t2 = (item.get("team2") or {}).get("teamName")
            if not t1 or not t2:
                continue
            for tn in (t1, t2):
                stats.setdefault(tn, {"mp": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0, "form": []})
            results = item.get("matchResults") or []
            final = next((r for r in results if r.get("resultTypeID") == 2), results[-1] if results else None)
            if bool(item.get("matchIsFinished")) and final is not None:
                hg = int(final.get("pointsTeam1") or 0)
                ag = int(final.get("pointsTeam2") or 0)
                dt = item.get("matchDateTimeUTC") or item.get("matchDateTime") or ""
                finished_matches.append({"date": dt, "home": t1, "away": t2, "hg": hg, "ag": ag})
                stats[t1]["mp"] += 1; stats[t1]["gf"] += hg; stats[t1]["ga"] += ag
                stats[t2]["mp"] += 1; stats[t2]["gf"] += ag; stats[t2]["ga"] += hg
                if hg > ag:
                    stats[t1]["w"] += 1; stats[t1]["pts"] += 3; stats[t1]["form"].append("W")
                    stats[t2]["l"] += 1; stats[t2]["form"].append("L")
                elif hg == ag:
                    stats[t1]["d"] += 1; stats[t1]["pts"] += 1; stats[t1]["form"].append("D")
                    stats[t2]["d"] += 1; stats[t2]["pts"] += 1; stats[t2]["form"].append("D")
                else:
                    stats[t2]["w"] += 1; stats[t2]["pts"] += 3; stats[t2]["form"].append("W")
                    stats[t1]["l"] += 1; stats[t1]["form"].append("L")

        if not stats:
            continue
        out_leagues.append({"slug": slug, "name": league_name, "division": "D2", "teamCount": len(stats)})
        for tn, s in sorted(stats.items()):
            mp = s["mp"]
            out_teams.append({
                "id": f"{slug}-{tn.lower().replace(' ', '-')}",
                "name": tn,
                "league": slug,
                "leagueName": league_name,
                "division": "D2",
                "mp": mp,
                "w": s["w"],
                "d": s["d"],
                "l": s["l"],
                "gf": s["gf"],
                "ga": s["ga"],
                "pts": s["pts"],
                "ppg": round(s["pts"] / mp, 2) if mp else 0.0,
                "gfAvg": round(s["gf"] / mp, 2) if mp else 0.0,
                "gaAvg": round(s["ga"] / mp, 2) if mp else 0.0,
                "homePpg": round(s["pts"] / mp, 2) if mp else 0.0,
                "awayPpg": round(s["pts"] / mp, 2) if mp else 0.0,
                "form": s["form"][-5:],
            })
        # Quelques matchs H2H récents si disponibles
        upcoming = [m for m in data if not m.get("matchIsFinished")][:6]
        for idx, m in enumerate(upcoming):
            t1 = (m.get("team1") or {}).get("teamName")
            t2 = (m.get("team2") or {}).get("teamName")
            if not t1 or not t2 or t1 not in stats or t2 not in stats:
                continue
            h2h = [fm for fm in finished_matches if (fm["home"] == t1 and fm["away"] == t2) or (fm["home"] == t2 and fm["away"] == t1)]
            hw = d_cnt = aw = tot_g = 0
            for fm in h2h:
                tot_g += fm["hg"] + fm["ag"]
                if fm["home"] == t1:
                    if fm["hg"] > fm["ag"]: hw += 1
                    elif fm["hg"] == fm["ag"]: d_cnt += 1
                    else: aw += 1
                else:
                    if fm["ag"] > fm["hg"]: hw += 1
                    elif fm["hg"] == fm["ag"]: d_cnt += 1
                    else: aw += 1
            n = len(h2h)
            s1, s2 = stats[t1], stats[t2]
            out_matches.append({
                "id": f"{slug}-{idx}-{t1[:4].lower()}-{t2[:4].lower()}",
                "league": league_name,
                "leagueSlug": slug,
                "division": "D2",
                "kickoff": m.get("matchDateTimeUTC") or "",
                "home": t1,
                "away": t2,
                "odds": None,
                "h2h": {
                    "total": n,
                    "homeWins": hw,
                    "draws": d_cnt,
                    "awayWins": aw,
                    "avgGoals": round(tot_g / n, 2) if n else 2.55,
                    "bttsPct": 0.0,
                    "history": [],
                },
                "homeForm": {"mp": s1["mp"], "form": s1["form"][-5:], "ppg": round(s1["pts"] / s1["mp"], 2) if s1["mp"] else 0.0, "gfAvg": round(s1["gf"] / s1["mp"], 2) if s1["mp"] else 0.0, "gaAvg": round(s1["ga"] / s1["mp"], 2) if s1["mp"] else 0.0},
                "awayForm": {"mp": s2["mp"], "form": s2["form"][-5:], "ppg": round(s2["pts"] / s2["mp"], 2) if s2["mp"] else 0.0, "gfAvg": round(s2["gf"] / s2["mp"], 2) if s2["mp"] else 0.0, "gaAvg": round(s2["ga"] / s2["mp"], 2) if s2["mp"] else 0.0},
            })

    return out_leagues, out_teams, out_matches


def main() -> int:
    parser = argparse.ArgumentParser(description="Met à jour data/h2h-form.json (15 championnats D1 + D2).")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Chemin du JSON de sortie.")
    args = parser.parse_args()

    leagues, teams, matches = load_top10_d1()
    d2_leagues, d2_teams, d2_matches = fetch_openligadb_d2()

    fd_leagues, fd_teams, fd_matches, fd_d2_files = build_d2_from_fd()
    if fd_leagues:
        leagues.extend(fd_leagues)
        teams.extend(fd_teams)
        matches.extend(fd_matches)

    if d2_leagues:
        leagues.extend(d2_leagues)
        teams.extend(d2_teams)
        matches.extend(d2_matches)
        source = f"{len(leagues)} championnats D1/D2 ({len(teams)} équipes) — top10-europe.json + OpenLigaDB + football-data.co.uk"
    elif fd_leagues:
        source = f"{len(leagues)} championnats D1/D2 ({len(teams)} équipes) — top10-europe.json + football-data.co.uk"
    else:
        source = f"{len(leagues)} championnats D1 ({len(teams)} équipes réelles) — top10-europe.json"

    h2h_index, fd_files = build_h2h_index_from_fd()
    if fd_files == 0 and args.out.exists():
        # Conserve le dernier h2hIndex connu si hors-ligne
        try:
            old_data = json.loads(args.out.read_text(encoding="utf-8"))
            h2h_index = old_data.get("h2hIndex") or {}
        except (json.JSONDecodeError, OSError):
            h2h_index = {}

    payload = {
        "updatedAt": utc_now_iso(),
        "source": source + (f" · {len(h2h_index)} paires H2H ({fd_files} CSV football-data)" if fd_files else (f" · {len(h2h_index)} paires H2H (cache)" if h2h_index else "")),
        "weighting": {
            "h2hDefault": 0.65,
            "formDefault": 0.35,
            "laplaceAlpha": 0.5,
        },
        "leagues": leagues,
        "teams": teams,
        "h2hIndex": h2h_index,
        "matches": matches,
    }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[ok] {len(leagues)} championnats, {len(teams)} équipes, {len(matches)} matchs → {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
