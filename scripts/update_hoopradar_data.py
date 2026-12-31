#!/usr/bin/env python3
"""Collecte NBA HoopRadar : statistiques d'équipes + affiches à venir.

Sources (cascade, site officiel NBA d'abord comme demandé) :
1. Équipes : API officielle stats.nba.com (LeagueDashTeamStats Base + Opponent)
   -> matchs joués, points marqués / encaissés totaux (Mode=PerGame × GP).
   Repli : Basketball-Reference (classement : W/L, PS/G, PA/G).
2. Affiches : CDN officiel cdn.nba.com (scheduleLeagueV2.json, heures UTC).
   Replis : API publique ESPN (scoreboard par jour), puis Basketball-Reference
   (pages games-<mois>.html, heures ET converties en UTC).

Produit data/nba-hoopradar.json, consommé par la PWA hoopradar/ et régénéré
toutes les 6 h par le workflow update-hoopradar-data.yml. Si toutes les sources
échouent mais qu'un fichier précédent existe, il est conservé tel quel.
Bibliothèque standard uniquement.
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "nba-hoopradar.json"
WINDOW_DAYS = 14

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")

# (id NBA officiel, tricode, nom complet, ville, code Basketball-Reference)
TEAMS = [
    (1610612737, "ATL", "Atlanta Hawks", "Atlanta", "ATL"),
    (1610612738, "BOS", "Boston Celtics", "Boston", "BOS"),
    (1610612751, "BKN", "Brooklyn Nets", "Brooklyn", "BRK"),
    (1610612766, "CHA", "Charlotte Hornets", "Charlotte", "CHO"),
    (1610612741, "CHI", "Chicago Bulls", "Chicago", "CHI"),
    (1610612739, "CLE", "Cleveland Cavaliers", "Cleveland", "CLE"),
    (1610612742, "DAL", "Dallas Mavericks", "Dallas", "DAL"),
    (1610612743, "DEN", "Denver Nuggets", "Denver", "DEN"),
    (1610612765, "DET", "Detroit Pistons", "Detroit", "DET"),
    (1610612744, "GSW", "Golden State Warriors", "Golden State", "GSW"),
    (1610612745, "HOU", "Houston Rockets", "Houston", "HOU"),
    (1610612754, "IND", "Indiana Pacers", "Indiana", "IND"),
    (1610612746, "LAC", "LA Clippers", "Los Angeles", "LAC"),
    (1610612747, "LAL", "Los Angeles Lakers", "Los Angeles", "LAL"),
    (1610612763, "MEM", "Memphis Grizzlies", "Memphis", "MEM"),
    (1610612748, "MIA", "Miami Heat", "Miami", "MIA"),
    (1610612749, "MIL", "Milwaukee Bucks", "Milwaukee", "MIL"),
    (1610612750, "MIN", "Minnesota Timberwolves", "Minnesota", "MIN"),
    (1610612740, "NOP", "New Orleans Pelicans", "New Orleans", "NOP"),
    (1610612752, "NYK", "New York Knicks", "New York", "NYK"),
    (1610612760, "OKC", "Oklahoma City Thunder", "Oklahoma City", "OKC"),
    (1610612753, "ORL", "Orlando Magic", "Orlando", "ORL"),
    (1610612755, "PHI", "Philadelphia 76ers", "Philadelphia", "PHI"),
    (1610612756, "PHX", "Phoenix Suns", "Phoenix", "PHO"),
    (1610612757, "POR", "Portland Trail Blazers", "Portland", "POR"),
    (1610612758, "SAC", "Sacramento Kings", "Sacramento", "SAC"),
    (1610612759, "SAS", "San Antonio Spurs", "San Antonio", "SAS"),
    (1610612761, "TOR", "Toronto Raptors", "Toronto", "TOR"),
    (1610612762, "UTA", "Utah Jazz", "Utah", "UTA"),
    (1610612764, "WAS", "Washington Wizards", "Washington", "WAS"),
]
BY_NBA_ID = {t[0]: t for t in TEAMS}
BY_TRICODE = {t[1]: t for t in TEAMS}
BY_NAME = {t[2]: t for t in TEAMS}
BY_BREF = {t[4]: t for t in TEAMS}
ESPN_TO_TRICODE = {t[1]: t[1] for t in TEAMS}
# Abréviations ESPN différentes des tricodes NBA (vérifiées sur les réponses ESPN)
ESPN_TO_TRICODE.update({"PHO": "PHX", "BRK": "BKN", "CHO": "CHA",
                        "WSH": "WAS", "GS": "GSW", "NO": "NOP", "NY": "NYK",
                        "SA": "SAS", "UTAH": "UTA"})


def season_str(now: datetime) -> str:
    """'2026-27' pour la saison commencée en octobre 2026."""
    if now.month >= 10:
        return f"{now.year}-{str(now.year + 1)[2:]}"
    return f"{now.year - 1}-{str(now.year)[2:]}"


def bref_year(now: datetime) -> int:
    """Année de fin de saison Basketball-Reference (2027 pour 2026-27)."""
    return now.year + 1 if now.month >= 10 else now.year


def fetch(url: str, headers: dict | None = None, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - URLs fixes ci-dessus
        return resp.read()


def fetch_json(url: str, headers: dict | None = None):
    return json.loads(fetch(url, headers).decode("utf-8"))


def make_team(tricode: str, gp: int, w, l, pf: float, pa: float) -> dict:
    _, tri, name, city, _ = BY_TRICODE[tricode]
    return {
        "id": tri, "name": name, "abbr": tri, "city": city,
        "gp": int(gp),
        "w": int(w) if w is not None else None,
        "l": int(l) if l is not None else None,
        "pf": int(round(pf)), "pa": int(round(pa)),
    }


# ---------------------------------------------------------------- NBA officiel
def collect_nba_api(season: str):
    base = "https://stats.nba.com/stats/leaguedashteamstats?"
    params = {
        "LeagueID": "00", "Season": season, "SeasonType": "Regular Season",
        "DateFrom": "", "DateTo": "", "GameScopeSeason": "",
        "PlayerExperience": "", "PlayerOrTeam": "Team", "StarterBench": "",
        "TeamID": "", "VsConference": "", "VsDivision": "",
        "Conference": "", "Division": "", "Mode": "PerGame",
    }
    headers = {
        "Referer": "https://www.nba.com/stats/",
        "Origin": "https://www.nba.com",
        "x-nba-stats-origin": "stats",
        "x-nba-stats-token": "true",
        "Accept": "application/json",
    }
    rows = {}
    for measure, key in (("Base", "pts"), ("Opponent", "opp_pts")):
        url = base + urllib.parse.urlencode({**params, "MeasureType": measure})
        payload = fetch_json(url, headers)
        rs = payload["resultSets"][0]
        cols = rs["headers"]
        for row in rs["rowSet"]:
            rec = dict(zip(cols, row))
            entry = rows.setdefault(rec["TEAM_ID"], {})
            entry["gp"] = entry.get("gp", rec["GP"])
            entry["w"] = rec.get("W")
            entry["l"] = rec.get("L")
            entry[key] = rec["PTS"] if key == "pts" else rec["OPP_PTS"]
    teams = []
    for nba_id, rec in rows.items():
        canon = BY_NBA_ID.get(nba_id)
        if not canon or "pts" not in rec or "opp_pts" not in rec:
            continue
        teams.append(make_team(canon[1], rec["gp"], rec.get("w"), rec.get("l"),
                               rec["pts"] * rec["gp"], rec["opp_pts"] * rec["gp"]))
    if len(teams) != 30:
        raise ValueError(f"NBA API : {len(teams)} équipes exploitables sur 30")
    return teams, "NBA stats officiel (stats.nba.com, LeagueDashTeamStats)"


def collect_cdn_schedule(now: datetime):
    payload = fetch_json("https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json")
    start = now - timedelta(hours=6)
    end = now + timedelta(days=WINDOW_DAYS)
    fixtures = []
    for game_date in payload.get("leagueSchedule", {}).get("gameDates", []):
        for game in game_date.get("games", []):
            if game.get("gameStatus") != 1:  # 1 = programmé
                continue
            raw = game.get("gameDateTimeUTC", "")
            try:
                dt = datetime.strptime(raw, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            except ValueError:
                continue
            if not (start <= dt <= end):
                continue
            home = BY_NBA_ID.get(game.get("homeTeamId"))
            away = BY_NBA_ID.get(game.get("visitorTeamId"))
            if not home or not away:
                continue
            fixtures.append({
                "homeId": home[1], "awayId": away[1],
                "home": home[2], "away": away[2],
                "date": dt.strftime("%Y-%m-%d"), "time": dt.strftime("%H:%M"),
            })
    if len(fixtures) < 10:
        raise ValueError(f"CDN NBA : seulement {len(fixtures)} affiches")
    return fixtures, "calendrier officiel NBA (cdn.nba.com)"


def collect_espn_teams():
    """Repli équipes : classement ESPN (points par match ; totaux reconstitués avec W+L)."""
    payload = fetch_json("https://site.api.espn.com/apis/v2/sports/basketball/nba/standings")
    teams = []

    def walk(node):
        for e in (node.get("standings") or {}).get("entries", []):
            stats = {s.get("name"): s.get("value") for s in e.get("stats", [])}
            abbr = (e.get("team") or {}).get("abbreviation", "")
            tri = ESPN_TO_TRICODE.get(abbr)
            w, l = stats.get("wins"), stats.get("losses")
            if not tri or w is None or l is None:
                continue
            gp = int(w) + int(l)
            ppg, oppg = stats.get("avgPointsFor"), stats.get("avgPointsAgainst")
            if gp <= 0 or ppg is None or oppg is None:
                continue
            teams.append(make_team(tri, gp, w, l, ppg * gp, oppg * gp))
        for child in node.get("children", []) or []:
            walk(child)

    walk(payload)
    if len({t["id"] for t in teams}) != 30:
        raise ValueError(f"ESPN classement : {len(teams)} équipes exploitables sur 30")
    return teams, "classement ESPN (points par match × matchs joués)"


# ------------------------------------------------------- repli Basketball-Ref
class TableParser(HTMLParser):
    """Extrait les lignes (data-stat -> texte) d'un tableau HTML par id."""

    def __init__(self, wanted_id: str):
        super().__init__(convert_charrefs=True)
        self.wanted = wanted_id
        self.in_table = False
        self.depth = 0
        self.rows = []
        self.row = None
        self.cell_stat = None
        self.cell_text = None
        self.link_text = None
        self.in_link = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "table" and a.get("id") == self.wanted and not self.in_table:
            self.in_table = True
            self.depth = 1
            return
        if self.in_table:
            if tag == "table":
                self.depth += 1
            elif tag == "tr":
                self.row = {}
            elif tag in ("td", "th") and self.row is not None:
                self.cell_stat = a.get("data-stat")
                self.cell_text = []
                self.link_text = []
            elif tag == "a" and self.cell_stat:
                self.in_link = True

    def handle_endtag(self, tag):
        if not self.in_table:
            return
        if tag == "table":
            self.depth -= 1
            if self.depth == 0:
                self.in_table = False
        elif tag == "a":
            self.in_link = False
        elif tag in ("td", "th") and self.cell_stat and self.row is not None:
            text = "".join(self.link_text).strip() or "".join(self.cell_text).strip()
            self.row[self.cell_stat] = text
            self.cell_stat = None
            self.cell_text = None
            self.link_text = None
        elif tag == "tr" and self.row is not None:
            if self.row:
                self.rows.append(self.row)
            self.row = None

    def handle_data(self, data):
        if self.in_table and self.cell_text is not None:
            self.cell_text.append(data)
            if self.in_link:
                self.link_text.append(data)


def bref_html(url: str) -> str:
    html = fetch(url, {"Accept-Language": "en-US,en"}).decode("utf-8", "replace")
    # Basketball-Reference masque certains tableaux dans des commentaires HTML.
    return html.replace("<!--", "").replace("-->", "")


def parse_table(html: str, table_id: str) -> list[dict]:
    parser = TableParser(table_id)
    parser.feed(html)
    return parser.rows


def collect_bref_teams(year: int):
    html = bref_html(f"https://www.basketball-reference.com/leagues/NBA_{year}.html")
    teams = []
    for row in parse_table(html, "standings"):
        name = (row.get("team_name") or "").strip()
        canon = BY_NAME.get(name)
        if not canon:
            continue
        try:
            w = int(row["wins"]); l = int(row["losses"])
            ppg = float(row["pts_per_g"]); oppg = float(row["opp_pts_per_g"])
        except (KeyError, ValueError):
            continue
        gp = w + l
        teams.append(make_team(canon[1], gp, w, l, ppg * gp, oppg * gp))
    if len(teams) != 30:
        raise ValueError(f"Basketball-Reference : {len(teams)} équipes sur 30")
    return teams, "Basketball-Reference (classement : W/L, points marqués/encaissés par match)"


def et_to_utc(dt_naive: datetime) -> datetime:
    try:
        from zoneinfo import ZoneInfo
        return dt_naive.replace(tzinfo=ZoneInfo("America/New_York")).astimezone(timezone.utc)
    except Exception:
        return (dt_naive + timedelta(hours=5)).replace(tzinfo=timezone.utc)


def collect_bref_fixtures(now: datetime, year: int):
    start = now - timedelta(hours=6)
    end = now + timedelta(days=WINDOW_DAYS)
    fixtures = []
    months = []
    for delta in (0, WINDOW_DAYS):
        d = now + timedelta(days=delta)
        key = (d.year, d.month)
        if key not in months:
            months.append(key)
    for y, m in months:
        month_name = datetime(y, m, 1).strftime("%B").lower()
        url = f"https://www.basketball-reference.com/leagues/NBA_{year}_games-{month_name}.html"
        try:
            html = bref_html(url)
        except Exception as exc:  # noqa: BLE001
            print(f"  [repli BRef] page {month_name} {y} illisible : {exc}")
            continue
        for row in parse_table(html, "games"):
            visitor_pts = (row.get("visitor_pts") or "").strip()
            if visitor_pts:  # score déjà présent -> match joué
                continue
            home = BY_NAME.get((row.get("home_team_name") or "").strip())
            away = BY_NAME.get((row.get("visitor_team_name") or "").strip())
            date_txt = (row.get("date_game") or "").strip()  # ex. « Fri, Dec 25, 2026 »
            time_txt = (row.get("start_time") or "").strip()  # ex. « 7:30p »
            if not home or not away or not date_txt:
                continue
            try:
                date_part = re.sub(r"^\w{3},?\s*", "", date_txt)
                day = datetime.strptime(date_part, "%b %d, %Y")
                mtime = re.match(r"(\d{1,2}):(\d{2})([ap]m)", time_txt)
                hh = int(mtime.group(1)) % 12
                if mtime.group(3) == "pm":
                    hh += 12
                dt_et = day.replace(hour=hh, minute=int(mtime.group(2)))
            except (ValueError, AttributeError):
                continue
            dt = et_to_utc(dt_et)
            if not (start <= dt <= end):
                continue
            fixtures.append({
                "homeId": home[1], "awayId": away[1],
                "home": home[2], "away": away[2],
                "date": dt.strftime("%Y-%m-%d"), "time": dt.strftime("%H:%M"),
            })
    if len(fixtures) < 10:
        raise ValueError(f"Basketball-Reference : seulement {len(fixtures)} affiches")
    return fixtures, "calendrier Basketball-Reference (heures ET -> UTC)"


# ---------------------------------------------------------------- repli ESPN
def collect_espn_fixtures(now: datetime):
    start = now - timedelta(hours=6)
    end = now + timedelta(days=WINDOW_DAYS)
    fixtures = []
    day = now.date()
    for _ in range(WINDOW_DAYS + 1):
        stamp = day.strftime("%Y%m%d")
        url = ("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/"
               f"scoreboard?dates={stamp}")
        try:
            payload = fetch_json(url)
        except Exception as exc:  # noqa: BLE001
            print(f"  [repli ESPN] {stamp} illisible : {exc}")
            day += timedelta(days=1)
            continue
        for event in payload.get("events", []):
            competitors = event.get("competitions", [{}])[0].get("competitors", [])
            sides = {}
            for comp in competitors:
                abbr = comp.get("team", {}).get("abbreviation", "")
                tri = ESPN_TO_TRICODE.get(abbr)
                if tri:
                    sides[comp.get("homeAway")] = BY_TRICODE[tri]
            raw = event.get("date", "")  # ISO UTC
            try:
                dt = datetime.strptime(raw, "%Y-%m-%dT%H:%MZ").replace(tzinfo=timezone.utc)
            except ValueError:
                continue
            if "home" not in sides or "away" not in sides or not (start <= dt <= end):
                continue
            fixtures.append({
                "homeId": sides["home"][1], "awayId": sides["away"][1],
                "home": sides["home"][2], "away": sides["away"][2],
                "date": dt.strftime("%Y-%m-%d"), "time": dt.strftime("%H:%M"),
            })
        day += timedelta(days=1)
    if len(fixtures) < 10:
        raise ValueError(f"ESPN : seulement {len(fixtures)} affiches")
    return fixtures, "calendrier ESPN (scoreboard public)"


def try_cascade(label: str, fn, *args):
    try:
        result, source = fn(*args)
        print(f"  OK {label} — source : {source}")
        return result, source
    except Exception as exc:  # noqa: BLE001 - cascade de replis
        print(f"  ÉCHEC {label} : {exc}")
        return None, None


def dedupe_sort(fixtures):
    seen = set()
    out = []
    for f in sorted(fixtures, key=lambda x: (x["date"], x["time"], x["home"], x["away"])):
        key = (f["date"], f["time"], f["homeId"], f["awayId"])
        if key not in seen:
            seen.add(key)
            out.append(f)
    return out


def main() -> int:
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    season = season_str(now)
    year = bref_year(now)
    print(f"HoopRadar — collecte NBA {season} ({now.isoformat()})")

    teams, teams_source = try_cascade("équipes via NBA officiel", collect_nba_api, season)
    if teams is None:
        teams, teams_source = try_cascade("équipes via ESPN", collect_espn_teams)
    if teams is None:
        teams, teams_source = try_cascade(
            "équipes via Basketball-Reference", collect_bref_teams, year)

    fixtures, fixtures_source = try_cascade("affiches via CDN officiel NBA", collect_cdn_schedule, now)
    if fixtures is None:
        fixtures, fixtures_source = try_cascade("affiches via ESPN", collect_espn_fixtures, now)
    if fixtures is None:
        fixtures, fixtures_source = try_cascade(
            "affiches via Basketball-Reference", collect_bref_fixtures, now, year)

    previous = None
    if OUT.exists():
        try:
            previous = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            previous = None

    teams_stale = False
    if teams is None:
        if previous and previous.get("teams"):
            # Les statistiques d'équipes sont indisponibles, mais les affiches collectées
            # ci-dessous sont fraîches : on les publie quand même, avec les stats précédentes.
            teams = previous["teams"]
            teams_stale = True
            teams_source = (f"statistiques du {previous.get('updatedAt', 'jour inconnu')} "
                            "(collecte des équipes en échec)")
            print("⚠ Aucune source d'équipes disponible : statistiques précédentes conservées, affiches rafraîchies.")
        else:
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

    fixtures = dedupe_sort(fixtures)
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
        "reference": "P = points marqués par match · PE = points encaissés par match · T = P+PE · moyenne NBA = moyenne des T des 30 équipes",
        "teams": sorted(teams, key=lambda t: t["name"]),
        "fixtures": fixtures,
        "teamsStale": teams_stale,
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"OK — {OUT}")
    if teams_stale:
        print("::warning::HoopRadar : statistiques d'équipes non rafraîchies, affiches à jour.")
    print(f"  {len(teams)} équipes · {len(fixtures)} affiches à venir ({WINDOW_DAYS} jours)")
    print(f"  Moyenne NBA du total T = {mu_total:.2f} (P moy {total_pf / total_gp:.2f} · PE moy {total_pa / total_gp:.2f})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
