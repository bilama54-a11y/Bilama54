#!/usr/bin/env python3
"""Collecte NBA HoopNet — exclusivement depuis l'API publique gratuite ESPN.

Sources (sans clé, sans abonnement) :
  1. Statistiques d'équipes :
     https://site.api.espn.com/apis/v2/sports/basketball/nba/standings
     -> pointsFor/pointsAgainst (ou avgPointsFor/avgPointsAgainst × GP), wins/losses (GP)
     pour les 30 franchises.
  2. Calendrier & résultats :
     https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=...
     -> affiches à venir (14 jours) et résultats terminés (7 derniers jours), heures UTC.

Produit `data/nba-hoopnet.json`, consommé par la PWA hoopnet/ et régénéré
toutes les 6 h par .github/workflows/update-hoopnet-data.yml. Les résultats
archivés dans le JSON ne dépassent jamais 7 jours (rétention du journal).
Bibliothèque standard uniquement.
"""
import argparse
import json
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "nba-hoopnet.json"
FIXTURE_DAYS = 14
RESULT_DAYS = 7

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")

STANDINGS_URL = "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings"
SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"

# (id NBA officiel, tricode, nom complet, ville) — identique aux autres apps NBA du dépôt
TEAMS = [
    (1610612737, "ATL", "Atlanta Hawks", "Atlanta"),
    (1610612738, "BOS", "Boston Celtics", "Boston"),
    (1610612751, "BKN", "Brooklyn Nets", "Brooklyn"),
    (1610612766, "CHA", "Charlotte Hornets", "Charlotte"),
    (1610612741, "CHI", "Chicago Bulls", "Chicago"),
    (1610612739, "CLE", "Cleveland Cavaliers", "Cleveland"),
    (1610612742, "DAL", "Dallas Mavericks", "Dallas"),
    (1610612743, "DEN", "Denver Nuggets", "Denver"),
    (1610612765, "DET", "Detroit Pistons", "Detroit"),
    (1610612744, "GSW", "Golden State Warriors", "Golden State"),
    (1610612745, "HOU", "Houston Rockets", "Houston"),
    (1610612754, "IND", "Indiana Pacers", "Indiana"),
    (1610612746, "LAC", "LA Clippers", "Los Angeles"),
    (1610612747, "LAL", "Los Angeles Lakers", "Los Angeles"),
    (1610612763, "MEM", "Memphis Grizzlies", "Memphis"),
    (1610612748, "MIA", "Miami Heat", "Miami"),
    (1610612749, "MIL", "Milwaukee Bucks", "Milwaukee"),
    (1610612750, "MIN", "Minnesota Timberwolves", "Minnesota"),
    (1610612740, "NOP", "New Orleans Pelicans", "New Orleans"),
    (1610612752, "NYK", "New York Knicks", "New York"),
    (1610612760, "OKC", "Oklahoma City Thunder", "Oklahoma City"),
    (1610612753, "ORL", "Orlando Magic", "Orlando"),
    (1610612755, "PHI", "Philadelphia 76ers", "Philadelphia"),
    (1610612756, "PHX", "Phoenix Suns", "Phoenix"),
    (1610612757, "POR", "Portland Trail Blazers", "Portland"),
    (1610612758, "SAC", "Sacramento Kings", "Sacramento"),
    (1610612759, "SAS", "San Antonio Spurs", "San Antonio"),
    (1610612761, "TOR", "Toronto Raptors", "Toronto"),
    (1610612762, "UTA", "Utah Jazz", "Utah"),
    (1610612764, "WAS", "Washington Wizards", "Washington"),
]
BY_TRICODE = {t[1]: t for t in TEAMS}
ESPN_TO_TRICODE = {t[1]: t[1] for t in TEAMS}
# Tricodes ESPN différents de ceux de la NBA
ESPN_TO_TRICODE.update({
    "PHO": "PHX", "BRK": "BKN", "CHO": "CHA", "WSH": "WAS",
    "GS": "GSW", "NO": "NOP", "NY": "NYK", "SA": "SAS", "UTAH": "UTA",
})


def season_str(now: datetime) -> str:
    if now.month >= 10:
        return f"{now.year}-{str(now.year + 1)[2:]}"
    return f"{now.year - 1}-{str(now.year)[2:]}"


def fetch_json(url: str, timeout: int = 30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def make_team(tri: str, gp: int, w, l, ppg: float, oppg: float,
              pf: float | None = None, pa: float | None = None) -> dict:
    _, tri, name, city = BY_TRICODE[tri]
    # ESPN fournit parfois les totaux exacts ; sinon on reconstitue les
    # compteurs depuis les moyennes, comme dans les autres collecteurs NBA.
    pf = int(round(ppg * gp if pf is None else pf))
    pa = int(round(oppg * gp if pa is None else pa))
    return {
        "id": tri, "name": name, "abbr": tri, "city": city,
        "gp": int(gp), "w": int(w) if w is not None else None, "l": int(l) if l is not None else None,
        "pf": pf, "pa": pa,
        "p": round(pf / gp, 3), "pe": round(pa / gp, 3), "total": round((pf + pa) / gp, 3)
    }


def collect_espn_teams() -> tuple[list[dict], str]:
    """Classement ESPN : P = avgPointsFor, PE = avgPointsAgainst, GP = W+L."""
    payload = fetch_json(STANDINGS_URL)
    teams = {}

    def walk(node):
        for entry in (node.get("standings") or {}).get("entries", []):
            stats = {s.get("name"): s.get("value") for s in entry.get("stats", [])}
            abbr = (entry.get("team") or {}).get("abbreviation", "")
            tri = ESPN_TO_TRICODE.get(abbr)
            w, l = stats.get("wins"), stats.get("losses")
            ppg, oppg = stats.get("avgPointsFor"), stats.get("avgPointsAgainst")
            pf = stats.get("pointsFor", stats.get("points"))
            pa = stats.get("pointsAgainst", stats.get("pointsAllowed"))
            if not tri or w is None or l is None:
                continue
            if pf is None or pa is None:
                if ppg is None or oppg is None:
                    continue
                pf, pa = float(ppg) * (int(w) + int(l)), float(oppg) * (int(w) + int(l))
            gp = int(w) + int(l)
            if gp <= 0:
                continue
            teams[tri] = make_team(
                tri, gp, w, l, float(ppg or 0), float(oppg or 0),
                float(pf), float(pa),
            )
        for child in node.get("children", []) or []:
            walk(child)

    walk(payload)
    if len(teams) != 30:
        raise ValueError(f"ESPN standings : {len(teams)} équipes exploitables sur 30")
    ordered = [teams[t[1]] for t in TEAMS]
    return ordered, "ESPN API gratuite — standings (pointsFor / pointsAgainst, repli avgPointsFor / avgPointsAgainst × GP)"


def parse_utc(raw: str) -> datetime | None:
    text = str(raw or "").replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def parse_events(payload: dict, start: datetime, end: datetime) -> tuple[list[dict], list[dict]]:
    fixtures, results = [], []
    for event in payload.get("events", []):
        comp = (event.get("competitions") or [{}])[0]
        sides = {}
        scores = {}
        for participant in comp.get("competitors", []):
            abbr = (participant.get("team") or {}).get("abbreviation", "")
            tri = ESPN_TO_TRICODE.get(abbr)
            if tri:
                sides[participant.get("homeAway")] = BY_TRICODE[tri]
                try:
                    scores[participant.get("homeAway")] = int(participant.get("score", ""))
                except (TypeError, ValueError):
                    scores[participant.get("homeAway")] = None
        dt = parse_utc(event.get("date"))
        if not dt or "home" not in sides or "away" not in sides or not (start <= dt <= end):
            continue
        home, away = sides["home"], sides["away"]
        state = ((comp.get("status") or event.get("status") or {}).get("type") or {}).get("state")
        completed = bool(((comp.get("status") or event.get("status") or {}).get("type") or {}).get("completed"))
        base = {
            "id": f"{dt.strftime('%Y%m%d')}-{away[1]}@{home[1]}",
            "homeId": home[1], "awayId": away[1],
            "home": home[2], "away": away[2],
            "date": dt.strftime("%Y-%m-%d"), "time": dt.strftime("%H:%M"),
            "kickoffUtc": dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        if (state == "post" or completed) and scores.get("home") is not None and scores.get("away") is not None:
            winner = home[1] if scores["home"] > scores["away"] else (
                away[1] if scores["away"] > scores["home"] else None)
            results.append({**base, "homeScore": scores["home"], "awayScore": scores["away"], "winnerId": winner})
        elif state in ("pre", "in"):
            fixtures.append(base)
    return fixtures, results


def collect_espn_games(now: datetime) -> tuple[list[dict], list[dict], str]:
    start = now - timedelta(days=RESULT_DAYS)
    end = now + timedelta(days=FIXTURE_DAYS)
    range_param = f"{start.strftime('%Y%m%d')}-{end.strftime('%Y%m%d')}"

    def dedupe(items):
        seen = set()
        out = []
        for item in sorted(items, key=lambda x: (x["kickoffUtc"], x["id"])):
            if item["id"] not in seen:
                seen.add(item["id"])
                out.append(item)
        return out

    def by_day():
        fixtures, results = [], []
        day = start.date()
        while day <= end.date():
            try:
                payload = fetch_json(f"{SCOREBOARD_URL}?dates={day.strftime('%Y%m%d')}&limit=200")
                f, r = parse_events(payload, start, end)
                fixtures.extend(f)
                results.extend(r)
            except Exception as day_exc:  # noqa: BLE001 - une journée peut être indisponible
                print(f"  [scoreboard {day}] illisible : {day_exc}")
            day += timedelta(days=1)
        return fixtures, results

    source = f"ESPN API gratuite — scoreboard (plage {range_param}, heures UTC)"
    try:
        payload = fetch_json(f"{SCOREBOARD_URL}?dates={range_param}&limit=200")
        fixtures, results = parse_events(payload, start, end)
        # certains ESPN répondent 200 avec events=[] pour une plage non supportée
        if not fixtures and not results:
            raise ValueError("plage vide")
    except Exception as exc:  # noqa: BLE001 - repli requête par jour
        print(f"  [scoreboard plage] échec ({exc}), repli jour par jour")
        fixtures, results = by_day()
        source = "ESPN API gratuite — scoreboard (repli jour par jour, heures UTC)"

    fixtures, results = dedupe(fixtures), dedupe(results)
    if not fixtures and not results:
        raise ValueError("ESPN scoreboard : aucun match exploitable")
    return fixtures, results, source


def main() -> int:
    parser = argparse.ArgumentParser(description="Collecte NBA HoopNet depuis l'API gratuite ESPN")
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--require-data", action="store_true",
                        help="échoue si ESPN est injoignable et qu'aucun instantané précédent n'existe")
    args = parser.parse_args()

    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    print(f"HoopNet — collecte ESPN NBA {season_str(now)} ({now.isoformat()})")

    previous = None
    if args.out.exists():
        try:
            previous = json.loads(args.out.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            previous = None

    teams, teams_source = None, None
    try:
        teams, teams_source = collect_espn_teams()
        print(f"  OK équipes ESPN — {len(teams)} franchises")
    except Exception as exc:  # noqa: BLE001
        print(f"  ÉCHEC équipes ESPN : {exc}")
        if previous and previous.get("teams"):
            teams = previous["teams"]
            teams_source = f"instantané précédent du {previous.get('updatedAt', '?')} (ESPN injoignable)"
            print("  ⚠ statistiques précédentes conservées")

    fixtures, results, games_source = None, None, None
    try:
        fixtures, results, games_source = collect_espn_games(now)
        print(f"  OK scoreboard ESPN — {len(fixtures)} affiches, {len(results)} résultats")
    except Exception as exc:  # noqa: BLE001
        print(f"  ÉCHEC scoreboard ESPN : {exc}")
        if previous:
            cutoff = now - timedelta(days=RESULT_DAYS)
            horizon = now + timedelta(days=FIXTURE_DAYS)
            def event_time(item):
                raw = item.get("kickoffUtc") or f"{item.get('date', '')}T{item.get('time', '00:00')}:00Z"
                return parse_utc(raw)
            fixtures = [f for f in (previous.get("fixtures") or [])
                        if (event_time(f) is not None and now - timedelta(hours=6) <= event_time(f) <= horizon)]
            results = [r for r in (previous.get("results") or [])
                       if (event_time(r) is not None and event_time(r) >= cutoff)]
            games_source = f"instantané précédent du {previous.get('updatedAt', '?')} (ESPN injoignable)"

    if teams is None or fixtures is None:
        if args.require_data:
            print("Aucune donnée ESPN exploitable et aucun instantané précédent.", file=sys.stderr)
            return 1
        raise RuntimeError("Impossible de produire un instantané HoopNet")

    payload = {
        "season": season_str(now),
        "updatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": f"{teams_source} · {games_source}",
        "provider": "ESPN (API publique gratuite, sans clé)",
        "reference": "P = points marqués/match · PE = points encaissés/match · T = P+PE",
        "thresholds": {"tLow": 228, "peLow": 111.5, "tHigh": 228, "peHigh": 114.5},
        "retentionDays": 7,
        "teams": teams,
        "fixtures": fixtures,
        "results": results,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Écrit {args.out} — {len(teams)} équipes, {len(fixtures)} affiches, {len(results)} résultats")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
