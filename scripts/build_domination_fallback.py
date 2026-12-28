#!/usr/bin/env python3
"""Construit la démonstration embarquée de DominaRadar (données SYNTHÉTIQUES).

Aucune requête réseau. Le fichier produit (`domination/fallback.js`) est utilisé
par l'application quand aucun instantané réel n'est disponible : il est alors
affiché avec le bandeau « DÉMONSTRATION » et chaque affiche porte `simulated: true`.

La démonstration est construite pour illustrer tous les verdicts :
matchs éligibles, conditions partielles, conflit H2H/classement,
données insuffisantes. Les championnats et clubs sont réels, mais les
classements, confrontations et affiches sont générés : rien n'est publiable
comme un relevé réel (voir `validate_snapshot` du collecteur).

Usage :
  python3 scripts/build_domination_fallback.py
  python3 scripts/build_domination_fallback.py --days 5 --start 2026-08-01
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
FALLBACK_PATH = REPO_ROOT / "domination" / "fallback.js"
LIVE_PATH = REPO_ROOT / "data" / "domination.json"

CRITERIA_DEFAULTS = {
    "h2hGapMin": 4,
    "recentWindow": 5,
    "recentWinsMin": 2,
    "minMeetings": 4,
    "pointsGapMin": 10,
    "minPlayed": 5,
}

# Championnats (réels) et clubs (réels) utilisés comme décor de la démonstration.
LEAGUES: list[dict[str, Any]] = [
    {
        "id": "eng.2", "name": "Championship", "country": "Angleterre",
        "confederation": "UEFA", "tier": "D2", "provider": "football-data.co.uk",
        "teams": ["Leicester City", "Ipswich Town", "Southampton", "Norwich City", "West Bromwich Albion",
                  "Coventry City", "Middlesbrough", "Millwall", "Preston North End", "Queens Park Rangers",
                  "Stoke City", "Swansea City", "Watford", "Bristol City", "Hull City", "Plymouth Argyle",
                  "Derby County", "Oxford United", "Portsmouth", "Sheffield Wednesday", "Luton Town", "Cardiff City"],
    },
    {
        "id": "eng.3", "name": "League One", "country": "Angleterre",
        "confederation": "UEFA", "tier": "D3", "provider": "football-data.co.uk",
        "teams": ["Birmingham City", "Wrexham", "Bolton Wanderers", "Huddersfield Town", "Stockport County",
                  "Charlton Athletic", "Reading", "Barnsley", "Blackpool", "Lincoln City", "Stevenage",
                  "Peterborough United", "Exeter City", "Wigan Athletic", "Mansfield Town", "Northampton Town"],
    },
    {
        "id": "ger.2", "name": "2. Bundesliga", "country": "Allemagne",
        "confederation": "UEFA", "tier": "D2", "provider": "football-data.co.uk",
        "teams": ["Schalke 04", "Hertha BSC", "Hamburger SV", "Fortuna Düsseldorf", "1. FC Nürnberg",
                  "Hannover 96", "1. FC Köln", "SC Paderborn", "Karlsruher SC", "Greuther Fürth",
                  "SV Darmstadt 98", "Eintracht Braunschweig", "Preußen Münster", "SSV Ulm", "Jahn Regensburg"],
    },
    {
        "id": "ita.2", "name": "Serie B", "country": "Italie",
        "confederation": "UEFA", "tier": "D2", "provider": "football-data.co.uk",
        "teams": ["Sassuolo", "Pisa", "Sampdoria", "Palermo", "Spezia", "Bari", "Brescia", "Salernitana",
                  "Cesena", "Modena", "Catanzaro", "Juve Stabia", "Reggiana", "Mantova", "Frosinone"],
    },
    {
        "id": "esp.2", "name": "LaLiga 2", "country": "Espagne",
        "confederation": "UEFA", "tier": "D2", "provider": "football-data.co.uk",
        "teams": ["Racing Santander", "Almería", "Granada", "Real Zaragoza", "Sporting Gijón", "Eibar",
                  "Huesca", "Levante", "Cádiz", "Deportivo La Coruña", "Málaga", "Oviedo", "Burgos",
                  "Castellón", "Albacete", "Mirandés"],
    },
    {
        "id": "fra.2", "name": "Ligue 2", "country": "France",
        "confederation": "UEFA", "tier": "D2", "provider": "football-data.co.uk",
        "teams": ["Saint-Étienne", "Metz", "Guingamp", "Bastia", "Amiens", "Annecy", "Clermont",
                  "Pau", "Ajaccio", "Grenoble", "Laval", "Troyes", "Red Star", "Rodez", "Martigues"],
    },
    {
        "id": "sco.2", "name": "Scottish Championship", "country": "Écosse",
        "confederation": "UEFA", "tier": "D2", "provider": "football-data.co.uk",
        "teams": ["Falkirk", "Livingston", "Ayr United", "Partick Thistle", "Raith Rovers", "Greenock Morton",
                  "Queen’s Park", "Hamilton Academical", "Dunfermline Athletic", "Airdrieonians"],
    },
    {
        "id": "jpn.1", "name": "J1 League", "country": "Japon",
        "confederation": "AFC", "tier": "D1", "provider": "football-data.co.uk",
        "teams": ["Kashima Antlers", "Urawa Red Diamonds", "Kawasaki Frontale", "Yokohama F. Marinos",
                  "Vissel Kobe", "Sanfrecce Hiroshima", "Cerezo Osaka", "FC Tokyo", "Gamba Osaka",
                  "Nagoya Grampus", "Avispa Fukuoka", "Kyoto Sanga"],
    },
    {
        "id": "chn.1", "name": "Chinese Super League", "country": "Chine",
        "confederation": "AFC", "tier": "D1", "provider": "football-data.co.uk",
        "teams": ["Shanghai Port", "Shandong Taishan", "Beijing Guoan", "Chengdu Rongcheng", "Shanghai Shenhua",
                  "Zhejiang FC", "Tianjin Jinmen Tiger", "Wuhan Three Towns", "Henan FC", "Changchun Yatai"],
    },
    {
        "id": "ksa.1", "name": "Saudi Pro League", "country": "Arabie saoudite",
        "confederation": "AFC", "tier": "D1", "provider": "api-football",
        "teams": ["Al Hilal", "Al Nassr", "Al Ittihad", "Al Ahli", "Al Shabab", "Al Ettifaq",
                  "Al Taawoun", "Al Fateh", "Al Khaleej", "Damac", "Al Riyadh", "Al Wehda"],
    },
    {
        "id": "kor.1", "name": "K League 1", "country": "Corée du Sud",
        "confederation": "AFC", "tier": "D1", "provider": "api-football",
        "teams": ["Ulsan HD", "Jeonbuk Hyundai Motors", "Pohang Steelers", "FC Seoul", "Gangwon FC",
                  "Suwon FC", "Gwangju FC", "Daejeon Hana Citizen", "Jeju United", "Daegu FC"],
    },
    {
        "id": "egy.1", "name": "Premier League (Égypte)", "country": "Égypte",
        "confederation": "CAF", "tier": "D1", "provider": "api-football",
        "teams": ["Al Ahly", "Zamalek", "Pyramids FC", "Ismaily", "ENPPI", "Al Masry",
                  "Ceramica Cleopatra", "Future FC", "Smouha", "National Bank of Egypt"],
    },
    {
        "id": "mar.1", "name": "Botola Pro", "country": "Maroc",
        "confederation": "CAF", "tier": "D1", "provider": "api-football",
        "teams": ["Raja Casablanca", "Wydad Casablanca", "AS FAR", "RS Berkane", "FUS Rabat",
                  "Maghreb de Fès", "Hassania Agadir", "Olympique Safi", "Difaa El Jadida", "Chabab Mohammédia"],
    },
    {
        "id": "tun.1", "name": "Ligue 1 (Tunisie)", "country": "Tunisie",
        "confederation": "CAF", "tier": "D1", "provider": "api-football",
        "teams": ["Espérance de Tunis", "Club Africain", "CS Sfaxien", "Étoile du Sahel", "US Monastir",
                  "Club Bizertin", "AS Soliman", "ES Métlaoui", "JS Kairouan", "US Ben Guerdane"],
    },
    {
        "id": "rsa.1", "name": "Premier Soccer League", "country": "Afrique du Sud",
        "confederation": "CAF", "tier": "D1", "provider": "api-football",
        "teams": ["Mamelodi Sundowns", "Orlando Pirates", "Kaizer Chiefs", "Stellenbosch FC", "SuperSport United",
                  "Sekhukhune United", "Golden Arrows", "Polokwane City", "Chippa United", "AmaZulu"],
    },
    {
        "id": "bra.1", "name": "Serie A", "country": "Brésil",
        "confederation": "CONMEBOL", "tier": "D1", "provider": "football-data.co.uk",
        "teams": ["Flamengo", "Palmeiras", "Corinthians", "São Paulo", "Fluminense", "Botafogo",
                  "Grêmio", "Internacional", "Atlético Mineiro", "Cruzeiro", "Bahia", "Fortaleza",
                  "Vasco da Gama", "Athletico Paranaense", "Santos", "Bragantino"],
    },
    {
        "id": "arg.1", "name": "Liga Profesional", "country": "Argentine",
        "confederation": "CONMEBOL", "tier": "D1", "provider": "football-data.co.uk",
        "teams": ["River Plate", "Boca Juniors", "Racing Club", "Independiente", "San Lorenzo", "Vélez Sarsfield",
                  "Estudiantes", "Talleres", "Lanús", "Huracán", "Rosario Central", "Newell’s Old Boys"],
    },
    {
        "id": "mex.1", "name": "Liga MX", "country": "Mexique",
        "confederation": "CONCACAF", "tier": "D1", "provider": "football-data.co.uk",
        "teams": ["Club América", "Guadalajara", "Cruz Azul", "Tigres UANL", "Monterrey", "Pumas UNAM",
                  "Toluca", "León", "Santos Laguna", "Pachuca", "Atlas", "Necaxa"],
    },
    {
        "id": "col.1", "name": "Primera A", "country": "Colombie",
        "confederation": "CONMEBOL", "tier": "D1", "provider": "api-football",
        "teams": ["Atlético Nacional", "Millonarios", "Deportivo Cali", "América de Cali", "Junior",
                  "Santa Fe", "Independiente Medellín", "Once Caldas", "Pereira", "Bucaramanga"],
    },
    {
        "id": "chi.1", "name": "Primera División", "country": "Chili",
        "confederation": "CONMEBOL", "tier": "D1", "provider": "api-football",
        "teams": ["Colo-Colo", "Universidad de Chile", "Universidad Católica", "Palestino", "Huachipato",
                  "Cobresal", "Ñublense", "Coquimbo Unido", "Audax Italiano", "Everton de Viña del Mar"],
    },
]

FORMATS = [
    # (historique H2H, écart au classement, verdict attendu)
    ("strong", "wide", "signal"),
    ("strong", "wide", "signal"),
    ("strong", "wide", "signal"),
    ("strong", "wide", "signal"),
    ("strong", "wide", "signal"),
    ("strong", "narrow", "partial"),   # écart de points < 10
    ("old", "wide", "partial"),        # écart H2H acquis mais aucune victoire récente
    ("weak", "wide", "partial"),       # écart H2H < 4
    ("conflict", "wide", "conflit"),   # H2H et classement désignent deux équipes
    ("thin", "wide", "partial"),       # moins de 4 confrontations
]


def seeded(*parts: Any) -> random.Random:
    digest = hashlib.sha256("|".join(str(p) for p in parts).encode("utf-8")).hexdigest()
    return random.Random(int(digest[:16], 16))


def build_season(league: dict[str, Any]) -> list[dict[str, Any]]:
    """Classement synthétique cohérent (points = 3×victoires + nuls)."""
    rng = seeded("season", league["id"], date.today().isoformat())
    teams = league["teams"]
    played = 24
    rows = []
    top_points = 52
    for index, name in enumerate(teams):
        target = max(6, top_points - index * 3 - rng.randint(0, 2))
        target = min(target, played * 3)
        draws = min(played, max(2, round(target * 0.24)))
        wins = (target - draws) // 3
        if wins < 0:
            wins, draws = 0, min(played, target)
        losses = played - wins - draws
        if losses < 0:
            draws += losses
            losses = 0
        points = wins * 3 + draws
        gf = round(wins * 1.7 + draws * 0.9 + rng.uniform(0, 4))
        ga = round(losses * 1.5 + draws * 0.9 + rng.uniform(0, 4))
        rows.append({
            "name": name, "played": played, "won": wins, "drawn": draws, "lost": losses,
            "gf": gf, "ga": ga, "points": points,
        })
    rows.sort(key=lambda r: (-r["points"], -(r["gf"] - r["ga"]), -r["gf"], r["name"].lower()))
    for rank, row in enumerate(rows, start=1):
        row["rank"] = rank
    return rows


def h2h_meetings(style: str, favourite_at_home: bool, kickoff: datetime, home: str, away: str) -> list[dict[str, Any]]:
    """Historique direct synthétique, de la plus récente à la plus ancienne.

    `F` = victoire du favori du classement, `D` = nul, `O` = victoire de l'outsider.
    """
    rng = seeded("h2h", home, away, kickoff.date().isoformat())
    patterns = {
        "strong": list("FFFD FFFO".replace(" ", "")),   # 6 victoires contre 1, dont 4 des 5 dernières
        "old": list("DDDDD FFFF".replace(" ", "")),     # 4 victoires, toutes anciennes
        "weak": list("OFOOOFO"),                        # écart insuffisant (2 contre 5)
        "conflict": list("OOF OOOO".replace(" ", "")),  # l'outsider domine le H2H
        "thin": list("FOF"),                            # échantillon trop court
    }
    pattern = patterns.get(style, patterns["strong"])
    scorelines = {
        ("F", True): [(2, 0), (1, 0), (3, 1), (2, 1)],
        ("F", False): [(0, 2), (0, 1), (1, 3), (1, 2)],
        ("O", True): [(0, 1), (1, 2), (0, 2), (1, 3)],
        ("O", False): [(1, 0), (2, 1), (2, 0), (3, 1)],
    }
    meetings = []
    for index, outcome in enumerate(pattern):
        if outcome == "D":
            hg, ag = rng.choice([(0, 0), (1, 1), (2, 2)])
        else:
            hg, ag = rng.choice(scorelines[(outcome, favourite_at_home)])
        day = kickoff - timedelta(days=95 * (index + 1) + rng.randint(0, 20))
        # alternance des terrains pour rester réaliste
        if index % 2 == 0:
            record_home, record_away, rh, ra = home, away, hg, ag
        else:
            record_home, record_away, rh, ra = away, home, ag, hg
        meetings.append({
            "date": day.date().isoformat(),
            "homeId": normalize(record_home),
            "awayId": normalize(record_away),
            "homeGoals": rh,
            "awayGoals": ra,
        })
    return meetings


def normalize(name: str) -> str:
    text = name.lower()
    table = str.maketrans(
        "àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ",
        "aaaaaaceeeeiiiinooooouuuuyyoa",
    )
    return "".join(ch for ch in text.translate(table) if ch.isalnum())


def pick_pair(rng: random.Random, table: list[dict[str, Any]], wide: bool) -> tuple[dict[str, Any], dict[str, Any]]:
    """Renvoie (favori, outsider) du point de vue du classement."""
    if wide:
        top = table[rng.randint(0, 2)]
        candidates = [row for row in table[8:] if row["points"] <= top["points"] - 10]
        bottom = rng.choice(candidates) if candidates else table[-1]
    else:
        top = table[rng.randint(3, 7)]
        candidates = [row for row in table if 0 < top["points"] - row["points"] < 10 and row["name"] != top["name"]]
        bottom = rng.choice(candidates) if candidates else table[-1]
    return top, bottom


def build_squad(league: dict[str, Any], table: list[dict[str, Any]],
                matches: list[dict[str, Any]], recent_window: int = 5) -> dict[str, Any]:
    """Classe + face-à-face synthétiques, au même format que le collecteur.

    Permet de tester l'étude manuelle d'une confrontation hors ligne, sur les
    seules paires réellement présentes dans la démonstration.
    """
    teams = [{
        "id": normalize(row["name"]), "name": row["name"], "rank": row["rank"],
        "points": row["points"], "played": row["played"], "gf": row["gf"], "ga": row["ga"],
    } for row in table]
    index = {team["id"]: position for position, team in enumerate(teams)}
    pairs: dict[tuple[int, int], dict[str, Any]] = {}
    played = 0
    for match in matches:
        if match["league"]["id"] != league["id"]:
            continue
        for meeting in match.get("h2h", {}).get("meetings", []):
            home_id, away_id = meeting.get("homeId"), meeting.get("awayId")
            hg, ag = meeting.get("homeGoals"), meeting.get("awayGoals")
            if home_id not in index or away_id not in index or hg is None or ag is None:
                continue
            if index[home_id] == index[away_id]:
                continue
            played += 1
            first, second = sorted((index[home_id], index[away_id]))
            flip = index[home_id] != first
            if hg > ag:
                outcome = "A" if flip else "H"
            elif ag > hg:
                outcome = "H" if flip else "A"
            else:
                outcome = "D"
            entry = pairs.setdefault((first, second), {"h": 0, "a": 0, "d": 0, "recent": [], "last": ""})
            entry["h" if outcome == "H" else "a" if outcome == "A" else "d"] += 1
            entry["recent"].insert(0, outcome)
            del entry["recent"][recent_window:]
            entry["last"] = str(meeting.get("date") or "")[:10]
    return {
        "seasons": None, "played": played, "recentWindow": recent_window, "teams": teams,
        "pairs": [[first, second, e["h"], e["a"], e["d"], "".join(e["recent"]), e["last"]]
                  for (first, second), e in sorted(pairs.items())],
    }


def build_demo(start: date | None = None, days: int = 3) -> dict[str, Any]:
    start = start or datetime.now(timezone.utc).date()
    tables = {league["id"]: build_season(league) for league in LEAGUES}
    matches: list[dict[str, Any]] = []
    rng = seeded("demo", start.isoformat(), days)
    hours = [12, 15, 17, 19, 21]

    for offset in range(max(1, days)):
        day = start + timedelta(days=offset)
        for slot, fmt in enumerate(FORMATS):
            h2h_style, table_gap, _target = fmt
            league = LEAGUES[(offset * len(FORMATS) + slot * 3) % len(LEAGUES)]
            table = tables[league["id"]]
            favourite, outsider = pick_pair(rng, table, wide=(table_gap == "wide"))
            home_is_favourite = (offset + slot) % 3 != 2  # alterne domicile/extérieur
            home, away = (favourite, outsider) if home_is_favourite else (outsider, favourite)
            kickoff = datetime(day.year, day.month, day.day, hours[slot % len(hours)], rng.choice([0, 30]), tzinfo=timezone.utc)
            meetings = h2h_meetings(h2h_style, home_is_favourite, kickoff, home["name"], away["name"])

            def side(row: dict[str, Any] | None) -> dict[str, Any] | None:
                if not row:
                    return None
                return {k: row[k] for k in ("rank", "points", "played", "won", "drawn", "lost", "gf", "ga")}

            matches.append({
                "id": f"{league['id']}:{normalize(home['name'])}-{normalize(away['name'])}:{day.isoformat()}",
                "kickoff": kickoff.isoformat().replace("+00:00", "Z"),
                "timeKnown": True,
                "league": {k: league[k] for k in ("id", "name", "country", "confederation", "tier")},
                "home": {"id": normalize(home["name"]), "name": home["name"]},
                "away": {"id": normalize(away["name"]), "name": away["name"]},
                "standings": {"home": side(home), "away": side(away)},
                "h2h": {"meetings": meetings},
                "provider": league["provider"],
                "simulated": True,
            })

        # Une affiche volontairement sans classement ni historique : « données insuffisantes ».
        league = LEAGUES[(offset * 5 + 2) % len(LEAGUES)]
        table = tables[league["id"]]
        home, away = table[0], table[1]
        kickoff = datetime(day.year, day.month, day.day, 20, 45, tzinfo=timezone.utc)
        matches.append({
            "id": f"{league['id']}:{normalize(home['name'])}-{normalize(away['name'])}:{day.isoformat()}",
            "kickoff": kickoff.isoformat().replace("+00:00", "Z"),
            "timeKnown": False,
            "league": {k: league[k] for k in ("id", "name", "country", "confederation", "tier")},
            "home": {"id": normalize(home["name"]), "name": home["name"]},
            "away": {"id": normalize(away["name"]), "name": away["name"]},
            "standings": {"home": None, "away": None},
            "h2h": {"meetings": []},
            "provider": league["provider"],
            "simulated": True,
        })

    matches.sort(key=lambda m: (m["kickoff"], m["league"]["id"]))
    leagues = []
    for league in LEAGUES:
        leagues.append({
            "id": league["id"], "name": league["name"], "country": league["country"],
            "confederation": league["confederation"], "tier": league["tier"],
            "provider": league["provider"], "status": "ok",
            "statusLabel": "démonstration", "detail": "classement et H2H synthétiques",
            "matches": sum(1 for m in matches if m["league"]["id"] == league["id"]),
            "teamCount": len(league["teams"]), "season": f"{start.year}-{start.year + 1}",
            "signalCapable": True,
            "squad": build_squad(league, tables[league["id"]], matches),
        })
    return {
        "schemaVersion": 1,
        "mode": "demo",
        "status": "demo",
        "updatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "window": {"days": days, "from": start.isoformat(), "to": (start + timedelta(days=days - 1)).isoformat()},
        "criteriaDefaults": CRITERIA_DEFAULTS,
        "providers": [
            {"id": "demo", "name": "Démonstration intégrée", "status": "demo",
             "url": "https://github.com/bilama54-a11y/Bilama54"},
        ],
        "leagues": leagues,
        "matches": matches,
        "warnings": [
            "D É M O N S T R A T I O N : classements, confrontations et affiches sont générés. "
            "Lancez le collecteur pour obtenir des données réelles.",
        ],
    }


def build_demo_snapshot(start: date | None = None, days: int = 3) -> dict[str, Any]:
    return build_demo(start=start, days=days)


def write_fallback(snapshot: dict[str, Any], path: Path = FALLBACK_PATH) -> Path:
    payload = json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "/* Démonstration DominaRadar — données SYNTHÉTIQUES (simulated: true).\n"
        "   Générée par scripts/build_domination_fallback.py. Ne pas jouer. */\n"
        f"export const FALLBACK_DATA = {payload};\n"
        f"export const FALLBACK_META = {{ mode: 'demo', builtAt: {json.dumps(snapshot['updatedAt'])} }};\n",
        encoding="utf-8",
    )
    return path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--start", help="premier jour (AAAA-MM-JJ), défaut aujourd'hui UTC")
    parser.add_argument("--days", type=int, default=3)
    parser.add_argument("--out", type=Path, default=FALLBACK_PATH)
    parser.add_argument("--demo-json", type=Path, default=None,
                        help="écrit aussi une copie JSON de la démonstration (facultatif)")
    options = parser.parse_args(argv)

    start = date.today()
    if options.start:
        start = date.fromisoformat(options.start)
    if not 1 <= options.days <= 14:
        parser.error("--days doit être entre 1 et 14")

    snapshot = build_demo(start, options.days)
    if options.demo_json:
        options.demo_json.parent.mkdir(parents=True, exist_ok=True)
        options.demo_json.write_text(
            json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    path = write_fallback(snapshot, options.out)
    print(f"Démo DominaRadar : {len(snapshot['matches'])} affiches sur {options.days} jour(s) → {path}")

    if LIVE_PATH.is_file():
        try:
            live = json.loads(LIVE_PATH.read_text(encoding="utf-8"))
            print(f"Instantané réel présent ({live.get('updatedAt')}, {len(live.get('matches') or [])} affiches) : "
                  "il restera prioritaire dans l'application.")
        except json.JSONDecodeError:
            print("[WARN] data/domination.json illisible : la démonstration sera utilisée.", file=__import__("sys").stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
