#!/usr/bin/env python3
"""
Met à jour data/vainqueurnet-europe.json — Vainqueur Net (verdict 1X/X2).

Source unique : API publique ESPN (gratuite, aucune clé)
  1. /apis/v2/sports/soccer/<slug>/standings       -> totaux buts marqués / encaissés
  2. /apis/site/v2/sports/soccer/<slug>/scoreboard -> affiches à venir (14 jours)

22 championnats : les 15 grands championnats D1 européens + Championship,
League One et League Two (Angleterre), 2. Bundesliga, Liga 2 (Espagne),
Ligue 2 et Serie B. La Serie A d'Italie, la Ligue 1 et la 2. Bundesliga sont
déjà dans « les 20 meilleurs » : les doublons éventuels de la demande sont
dédoublonnés par le slug ESPN.

Le moteur de règles n'utilise que les totaux de saison (BM, BE, matchs joués)
et μ du championnat : les splits domicile/extérieur ne sont pas requis, la
collecte reste donc légère (1 appel classements + 3 fenêtres de calendrier
par championnat).

Résilience : si ESPN est momentanément injoignable pour un championnat, les
données précédemment publiées de ce championnat sont conservées telles quelles
et le championnat est marqué « repli ». Le site ne se vide jamais sur un échec
ponctuel de la source ; en revanche si ESPN répond, les données sont intégrales.

Exécuté par .github/workflows/update-vainqueurnet-data.yml (toutes les 6 h + à la demande).
"""

from __future__ import annotations

import json
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_FILE = ROOT / "data" / "vainqueurnet-europe.json"

ESPN_BASE = "https://site.web.api.espn.com/apis"
UA = (
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36"
)

# (slug ESPN, nom affiché, pays, division)
LEAGUES = [
    ("eng.1", "Premier League", "Angleterre", "D1"),
    ("eng.2", "Championship", "Angleterre", "D2"),
    ("eng.3", "League One", "Angleterre", "D3"),
    ("eng.4", "League Two", "Angleterre", "D4"),
    ("esp.1", "LaLiga", "Espagne", "D1"),
    ("esp.2", "Liga 2 (Segunda División)", "Espagne", "D2"),
    ("ita.1", "Serie A", "Italie", "D1"),
    ("ita.2", "Serie B", "Italie", "D2"),
    ("ger.1", "Bundesliga", "Allemagne", "D1"),
    ("ger.2", "2. Bundesliga", "Allemagne", "D2"),
    ("fra.1", "Ligue 1", "France", "D1"),
    ("fra.2", "Ligue 2", "France", "D2"),
    ("ned.1", "Eredivisie", "Pays-Bas", "D1"),
    ("por.1", "Primeira Liga", "Portugal", "D1"),
    ("bel.1", "Pro League", "Belgique", "D1"),
    ("tur.1", "Süper Lig", "Turquie", "D1"),
    ("cze.1", "Chance Liga", "Tchéquie", "D1"),
    ("gre.1", "Super League (Grèce)", "Grèce", "D1"),
    ("aut.1", "Bundesliga (Autriche)", "Autriche", "D1"),
    ("pol.1", "Ekstraklasa", "Pologne", "D1"),
    ("rus.1", "Premier Liga (Russie)", "Russie", "D1"),
    ("sui.1", "Super League (Suisse)", "Suisse", "D1"),
]

FIXTURE_DAYS_AHEAD = 14


def norm(name: str) -> str:
    s = unicodedata.normalize("NFD", name or "").encode("ascii", "ignore").decode()
    return " ".join("".join(ch if ch.isalnum() else " " for ch in s.lower()).split())


def slugify(name: str) -> str:
    return norm(name).replace(" ", "-")


def season_label(today: date) -> str:
    """2026-27 pour une date entre août 2026 et juillet 2027."""
    if today.month >= 7:
        return f"{today.year}-{str(today.year + 1)[-2:]}"
    return f"{today.year - 1}-{str(today.year)[-2:]}"


def fetch_json(url: str, timeout: int = 30, attempts: int = 3) -> dict:
    last_exc = None
    for attempt in range(attempts):
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": UA, "Accept": "application/json"}
            )
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if attempt + 1 < attempts:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"ESPN injoignable ({url}) : {last_exc}")


def stat_value(stats: list, names: tuple[str, ...], default: int = 0) -> int:
    by_name = {}
    for s in stats or []:
        key = norm(str(s.get("name") or s.get("displayName") or "")).replace(" ", "")
        if key:
            by_name[key] = s.get("value")
    for name in names:
        key = norm(name).replace(" ", "")
        v = by_name.get(key)
        if v is not None:
            try:
                return int(round(float(v)))
            except (TypeError, ValueError):
                continue
    return default


def standings_entries(payload: dict) -> list:
    children = payload.get("children") or []
    if children and isinstance(children[0], dict):
        entries = (children[0].get("standings") or {}).get("entries")
        if entries:
            return entries
    return (payload.get("standings") or {}).get("entries") or []


def parse_standings(payload: dict, slug: str, previous_by_espn: dict,
                    used_ids: set) -> list[dict]:
    """Totaux d'une page classements ESPN -> lignes d'équipes (sans splits)."""
    out = []
    for e in standings_entries(payload):
        tm = e.get("team") or {}
        espn_id = str(tm.get("id") or "")
        name = tm.get("displayName") or tm.get("name") or "?"
        st = e.get("stats") or []
        prev = previous_by_espn.get(espn_id) or {}
        tid = prev.get("id") or slugify(name)
        base, suffix = tid, 2
        while tid in used_ids:  # identifiants globaux uniques entre ligues
            tid = f"{base}-{suffix}"
            suffix += 1
        used_ids.add(tid)
        out.append({
            "id": tid,
            "league": slug,
            "espnId": espn_id,
            "name": prev.get("name") if prev.get("name") and norm(prev["name"]) == norm(name) else name,
            "short": (tm.get("abbreviation") or "")[:4].upper(),
            "rank": None,
            "mp": stat_value(st, ("gamesPlayed", "played", "games", "totalGames")),
            "w": stat_value(st, ("wins", "winses", "victories")),
            "d": stat_value(st, ("ties", "draws", "drawn")),
            "l": stat_value(st, ("losses",)),
            "gf": stat_value(st, ("pointsFor", "goalsFor", "goalsScored", "totalGoals", "gf")),
            "ga": stat_value(st, ("pointsAgainst", "goalsAgainst", "goalsConceded", "totalGoalsAgainst", "ga")),
            "pts": stat_value(st, ("points", "totalPoints")),
        })
    return out


def parse_fixtures(payload: dict, slug: str, team_by_espn: dict) -> list[dict]:
    """Affiche ESPN -> fixture à venir (état « pre » uniquement)."""
    out = []
    for ev in payload.get("events") or []:
        comp = (ev.get("competitions") or [{}])[0]
        comps = comp.get("competitors") or []
        home = next((c for c in comps if c.get("homeAway") == "home"), None)
        away = next((c for c in comps if c.get("homeAway") == "away"), None)
        if not home or not away:
            continue
        state = (((comp.get("status") or {}).get("type") or {}).get("state") or "pre")
        if state != "pre":
            continue
        eid = str(ev.get("id") or comp.get("id") or "")
        h_team = (home.get("team") or {})
        a_team = (away.get("team") or {})
        h = team_by_espn.get(str(h_team.get("id") or ""))
        a = team_by_espn.get(str(a_team.get("id") or ""))
        if not h or not a:
            continue
        when = ev.get("date") or ""
        out.append({
            "id": eid,
            "date": when[:10],
            "time": when[11:16],
            "league": slug,
            "home": h["name"],
            "away": a["name"],
            "homeId": h["id"],
            "awayId": a["id"],
        })
    return out


def league_summary(meta: tuple, teams: list, source_note: str) -> dict | None:
    slug, name, country, tier = meta
    played = [t for t in teams if t["mp"] > 0]
    total_mp = sum(t["mp"] for t in played)
    total_gf = sum(t["gf"] for t in played)
    total_ga = sum(t["ga"] for t in played)
    if not total_mp or total_gf != total_ga:
        return None
    mu = total_gf / total_mp
    return {
        "id": slug,
        "name": name,
        "country": country,
        "tier": tier,
        "teamsCount": len(teams),
        "matchesPlayed": total_mp / 2,
        "totalGoals": total_gf,
        "totalCleanSheets": None,
        "csPerMatch": None,
        "mu": mu,
        "source": source_note,
    }


def fetch_league(meta: tuple, previous_by_espn: dict, used_ids: set,
                 today: date) -> tuple[list[dict], list[dict]]:
    slug = meta[0]
    standings_url = f"{ESPN_BASE}/v2/sports/soccer/{slug}/standings"
    teams = parse_standings(fetch_json(standings_url), slug, previous_by_espn, used_ids)
    if len(teams) < 10:  # certaines D1 n'ont que 12 clubs (Suisse, Autriche…)
        raise RuntimeError(f"{slug} : seulement {len(teams)} équipes au classement ESPN")
    team_by_espn = {t["espnId"]: t for t in teams if t["espnId"]}
    fixtures: dict[str, dict] = {}
    start = today - timedelta(days=1)
    end_all = today + timedelta(days=FIXTURE_DAYS_AHEAD)
    day = start
    while day <= end_all:
        end = min(day + timedelta(days=5), end_all)
        url = (f"{ESPN_BASE}/site/v2/sports/soccer/{slug}/scoreboard"
               f"?dates={day:%Y%m%d}-{end:%Y%m%d}&limit=500")
        try:
            for fx in parse_fixtures(fetch_json(url, timeout=35), slug, team_by_espn):
                fixtures[fx["id"] or f"{fx['homeId']}-{fx['awayId']}-{fx['date']}"] = fx
        except Exception as exc:  # noqa: BLE001
            print(f"[WARN] {slug} calendrier {day}->{end} : {exc}", file=sys.stderr)
        day = end + timedelta(days=1)
    # Secours éprouvé (même appel que le collecteur PL du dépôt) : le scoreboard
    # sans paramètre de dates renvoie la prochaine journée complète de la ligue.
    try:
        default_url = f"{ESPN_BASE}/site/v2/sports/soccer/{slug}/scoreboard?limit=500"
        for fx in parse_fixtures(fetch_json(default_url, timeout=35), slug, team_by_espn):
            if fx["date"] and fx["date"] <= end_all.isoformat():
                fixtures[fx["id"] or f"{fx['homeId']}-{fx['awayId']}-{fx['date']}"] = fx
    except Exception as exc:  # noqa: BLE001
        print(f"[WARN] {slug} calendrier (journée par défaut) : {exc}", file=sys.stderr)
    fixtures_list = [f for f in fixtures.values() if f["date"]]
    fixtures_list.sort(key=lambda f: (f["date"], f["time"]))
    return teams, fixtures_list


def read_previous() -> dict:
    try:
        return json.loads(OUT_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def build(today: date | None = None) -> dict:
    today = today or datetime.now(timezone.utc).date()
    previous = read_previous()
    prev_teams = previous.get("teams") or []
    prev_by_espn = {str(t.get("espnId")): t for t in prev_teams if t.get("espnId")}
    prev_by_league: dict[str, list] = {}
    for t in prev_teams:
        prev_by_league.setdefault(t.get("league"), []).append(t)
    prev_fixtures_by_league: dict[str, list] = {}
    for f in previous.get("fixtures") or []:
        prev_fixtures_by_league.setdefault(f.get("league"), []).append(f)

    used_ids: set[str] = set()
    leagues: dict[str, dict] = {}
    all_teams: list[dict] = []
    all_fixtures: list[dict] = []
    stale: list[str] = []
    fresh = 0

    for meta in LEAGUES:
        slug = meta[0]
        try:
            teams, fixtures = fetch_league(meta, prev_by_espn, used_ids, today)
            summary = league_summary(meta, teams, "ESPN")
            if summary is None:
                raise RuntimeError(f"{slug} : ΣBM ≠ ΣBE au classement ESPN")
            fresh += 1
        except Exception as exc:  # noqa: BLE001
            print(f"[WARN] {slug} : collecte ESPN échouée ({exc}) — repli sur l'instantané précédent",
                  file=sys.stderr)
            teams = prev_by_league.get(slug) or []
            fixtures = prev_fixtures_by_league.get(slug) or []
            for t in teams:
                used_ids.add(t["id"])
            summary = league_summary(
                meta, teams,
                "ESPN (repli : instantané précédent, collecte du jour échouée)")
            stale.append(slug)
            if summary is None:
                continue
        teams.sort(key=lambda t: (-(t.get("pts") or 0), -(t["gf"] - t["ga"]), -t["gf"], t["name"]))
        for i, t in enumerate(teams, start=1):
            t["rank"] = i
        leagues[slug] = summary
        all_teams.extend(teams)
        all_fixtures.extend(fixtures)

    if not leagues:
        raise RuntimeError("aucun championnat collecté (ESPN injoignable et aucun instantané précédent)")
    all_fixtures.sort(key=lambda f: (f.get("date") or "9999", f.get("time") or ""))
    source = "ESPN — site.web.api.espn.com (gratuit, sans clé), collecte automatique toutes les 6 h"
    if stale:
        source += f" · repli sur l'instantané précédent pour : {', '.join(stale)}"
    return {
        "season": season_label(today),
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": source,
        "reference": {
            "rule": "Vainqueur Net : 6 conditions (voir docs/vainqueur-net.md)",
            "winnerConcededMax": 1.2,
            "opponentConcededMin": 1.7,
            "meanT": "2μ, μ = ΣBM ÷ Σ matchs joués des équipes du championnat",
            "freshLeagues": fresh, "staleLeagues": stale,
        },
        "leagues": leagues,
        "teams": all_teams,
        "fixtures": all_fixtures,
    }


def sanity_check(data: dict) -> None:
    assert len(data["leagues"]) == len(LEAGUES), (
        f"{len(data['leagues'])} championnats au lieu de {len(LEAGUES)}")
    ids = [t["id"] for t in data["teams"]]
    assert len(set(ids)) == len(ids), "identifiants d'équipes dupliqués"
    for lg in data["leagues"].values():
        assert lg["teamsCount"] >= 10, f"championnat creux : {lg['name']}"
        assert lg["matchesPlayed"] > 0, f"aucun match joué : {lg['name']}"
        assert 0.7 < lg["mu"] < 2.4, f"μ aberrante : {lg['name']} ({lg['mu']})"
    known = {(t["league"], t["id"]) for t in data["teams"]}
    for f in data["fixtures"]:
        assert (f["league"], f["homeId"]) in known and (f["league"], f["awayId"]) in known, (
            f"affiche inconnue : {f['home']} - {f['away']}")


def main() -> int:
    data = build()
    sanity_check(data)
    OUT_FILE.write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8")
    fresh = data["reference"]["freshLeagues"]
    print(f"OK — {data['season']} · {len(data['leagues'])} championnats "
          f"({fresh} frais ESPN, {len(data['reference']['staleLeagues'])} en repli) · "
          f"{len(data['teams'])} équipes · {len(data['fixtures'])} affiches")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
