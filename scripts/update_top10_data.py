#!/usr/bin/env python3
"""Collecteur « Top 10 Europe — Cages inviolées en championnat ».

Sources : CSV saison de football-data.co.uk (un fichier par championnat, tous
les matchs joués + les affiches à venir). Pour chacun des 10 meilleurs clubs
européens (coefficients UEFA 26/11/2026) :
  - cages inviolées (CS) totaux et par côté (domicile/extérieur), buts, forme ;
  - pour chaque championnat : moyenne CS/match = ΣCS ÷ matchs joués (les 10
    clubs sont comparés à la moyenne de LEUR championnat).
Le JSON produit alimente top10/index.html (publié sur gh-pages /top10/).
"""
import csv
import io
import json
import sys
import unicodedata
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_FILE = ROOT / "data" / "top10-europe.json"

SEASON = "2627"  # 2026/27
BASE = "https://www.football-data.co.uk/mmz4281"
UA = "Mozilla/5.0 (compatible; Bilama54-Top10/1.0; +https://github.com/bilama54-a11y/Bilama54)"

LEAGUES = {
    "eng.1": {"div": "E0", "name": "Premier League", "country": "Angleterre"},
    "esp.1": {"div": "SP1", "name": "LaLiga", "country": "Espagne"},
    "ita.1": {"div": "I1", "name": "Serie A", "country": "Italie"},
    "ger.1": {"div": "D1", "name": "Bundesliga", "country": "Allemagne"},
    "fra.1": {"div": "F1", "name": "Ligue 1", "country": "France"},
}

# Top 10 UEFA — coefficients des clubs (eurocoeff/UEFA, 26/11/2026), ordre du classement.
# Pour chaque club : identifiant stable, nom affiché, championnat, libellés CSV possibles.
CLUBS = [
    {"id": "bayern-munich", "name": "Bayern Munich", "league": "ger.1", "rank": 1,
     "aliases": ["Bayern Munich", "Bayern"]},
    {"id": "real-madrid", "name": "Real Madrid", "league": "esp.1", "rank": 2,
     "aliases": ["Real Madrid"]},
    {"id": "paris-saint-germain", "name": "Paris Saint-Germain", "league": "fra.1", "rank": 3,
     "aliases": ["Paris SG", "Paris Saint Germain", "Paris Saint-Germain", "Paris-SG", "PSG"]},
    {"id": "liverpool", "name": "Liverpool", "league": "eng.1", "rank": 4,
     "aliases": ["Liverpool"]},
    {"id": "inter-milan", "name": "Inter Milan", "league": "ita.1", "rank": 5,
     "aliases": ["Inter", "Internazionale", "Inter Milan"]},
    {"id": "manchester-city", "name": "Manchester City", "league": "eng.1", "rank": 6,
     "aliases": ["Man City"]},
    {"id": "arsenal", "name": "Arsenal", "league": "eng.1", "rank": 7,
     "aliases": ["Arsenal"]},
    {"id": "barcelona", "name": "Barcelona", "league": "esp.1", "rank": 8,
     "aliases": ["Barcelona"]},
    {"id": "bayer-leverkusen", "name": "Bayer Leverkusen", "league": "ger.1", "rank": 9,
     "aliases": ["Leverkusen", "Bayer Leverkusen"]},
    {"id": "atletico-madrid", "name": "Atlético Madrid", "league": "esp.1", "rank": 10,
     "aliases": ["Ath Madrid", "Atletico Madrid", "Atletico"]},
]

WINDOW_START = date(2026, 7, 1)   # pré-saison tolérée
WINDOW_END = date(2027, 6, 30)


def norm(name: str) -> str:
    s = unicodedata.normalize("NFD", name or "").encode("ascii", "ignore").decode()
    s = "".join(ch if ch.isalnum() else " " for ch in s.lower())
    return " ".join(s.split())


def fetch_text(url: str, timeout: int = 40) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/csv,text/plain,*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def parse_date(s: str):
    s = (s or "").strip()
    for fmt in ("%d/%m/%Y", "%d/%m/%y", "%Y-%m-%d"):
        try:
            d = datetime.strptime(s, fmt).date()
            if WINDOW_START <= d <= WINDOW_END:
                return d
            return None
        except ValueError:
            continue
    return None


def read_csv_rows(url: str) -> list[dict]:
    text = fetch_text(url)
    reader = csv.DictReader(io.StringIO(text))
    rows = []
    for r in reader:
        if not r.get("HomeTeam") or not r.get("AwayTeam"):
            continue
        d = parse_date(r.get("Date"))
        if d is None:
            continue
        rows.append({
            "date": d,
            "time": (r.get("Time") or "").strip(),
            "home": r["HomeTeam"].strip(),
            "away": r["AwayTeam"].strip(),
            "hg": (r.get("FTHG") or "").strip(),
            "ag": (r.get("FTAG") or "").strip(),
        })
    return rows


def empty_line() -> dict:
    return {"mp": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0, "cs": 0}


def slugify(name: str) -> str:
    return norm(name).replace(" ", "-")


def build_league(lg_id: str, cfg: dict, clubs_by_lg: list[dict]) -> dict:
    url = f"{BASE}/{SEASON}/{cfg['div']}.csv"
    rows = read_csv_rows(url)
    if not rows:
        raise RuntimeError(f"{cfg['name']} : CSV vide ou illisible ({url})")

    played = sorted([r for r in rows if r["hg"] != "" and r["ag"] != ""],
                    key=lambda r: (r["date"], r["time"]))
    fixtures = [r for r in rows if r["hg"] == "" or r["ag"] == ""]

    # --- agrégation de TOUS les clubs du championnat (moyenne = ΣCS ÷ matchs) ---
    teams: dict[str, dict] = {}   # clé normalisée → statistiques
    disp: dict[str, str] = {}     # clé normalisée → nom affiché

    def team_key(name: str) -> str:
        k = norm(name)
        if k not in teams:
            teams[k] = {"total": empty_line(), "home": empty_line(),
                        "away": empty_line(), "form": []}
            disp[k] = name
        return k

    for r in played:
        hg, ag = int(r["hg"]), int(r["ag"])
        h, a = team_key(r["home"]), team_key(r["away"])
        for t, gf, ga, side in ((h, hg, ag, "home"), (a, ag, hg, "away")):
            st = teams[t]
            d = st[side]
            d["mp"] += 1; d["gf"] += gf; d["ga"] += ga
            st["total"]["mp"] += 1; st["total"]["gf"] += gf; st["total"]["ga"] += ga
            if ga == 0:
                st["total"]["cs"] += 1; d["cs"] += 1  # cage inviolée
            if gf > ga:
                d["w"] += 1; st["total"]["w"] += 1; st["total"]["pts"] += 3; st["form"].append("W")
            elif gf == ga:
                d["d"] += 1; st["total"]["d"] += 1; st["total"]["pts"] += 1; st["form"].append("D")
            else:
                d["l"] += 1; st["total"]["l"] += 1; st["form"].append("L")

    teams_count = len(teams)
    matches_played = sum(t["total"]["mp"] for t in teams.values()) // 2
    total_cs = sum(t["total"]["cs"] for t in teams.values())
    if matches_played < 20:
        raise RuntimeError(f"{cfg['name']} : seulement {matches_played} matchs détectés")
    if teams_count < 16:
        raise RuntimeError(f"{cfg['name']} : seulement {teams_count} équipes détectées")
    cs_per_match = total_cs / matches_played
    if not (0.05 < cs_per_match < 1.3):
        raise RuntimeError(f"{cfg['name']} : moyenne CS/match aberrante ({cs_per_match:.4f})")

    # --- nos 10 clubs (rang coefficient) ---
    rank_by_key: dict[str, dict] = {}
    for club in clubs_by_lg:
        keys = [norm(a) for a in club["aliases"]]
        matches = [k for k in keys if k in teams]
        if not matches:
            # tolérance : sous-chaîne unique (ex. « paris » dans « paris sg »)
            cands = [k for k in teams if any(k in kk or kk in k for kk in keys if len(kk) >= 4)]
            matches = cands
        if len(matches) != 1:
            raise RuntimeError(
                f"{cfg['name']} : {club['name']} introuvable ou ambigu ({sorted(matches)} parmi "
                f"{sorted(teams)})")
        rank_by_key[matches[0]] = {"id": club["id"], "name": club["name"], "rank": club["rank"]}

    # --- export de TOUTES les équipes du championnat (les verdicts des affiches
    #     ont besoin des adversaires hors top 10) ---
    entries = []
    for k, st in teams.items():
        info = rank_by_key.get(k)
        entries.append({
            "id": info["id"] if info else slugify(disp[k]),
            "league": lg_id,
            "name": info["name"] if info else disp[k],
            "csvName": disp[k],
            "csvKey": k,
            "rank": info["rank"] if info else None,
            "mp": st["total"]["mp"], "w": st["total"]["w"], "d": st["total"]["d"],
            "l": st["total"]["l"], "gf": st["total"]["gf"], "ga": st["total"]["ga"],
            "pts": st["total"]["pts"], "cs": st["total"]["cs"],
            "home": dict(st["home"]), "away": dict(st["away"]),
            "form": "".join(st["form"][-5:]),
        })
    # --- affiches à venir des clubs du top 10 (les deux ids sont portés :
    #     toutes les équipes du championnat sont dans entries) ---
    out_fixtures = []
    for r in fixtures:
        hk, ak = norm(r["home"]), norm(r["away"])
        if hk in rank_by_key or ak in rank_by_key:
            hteam = next((e for e in entries if e["csvKey"] == hk), None)
            ateam = next((e for e in entries if e["csvKey"] == ak), None)
            if not hteam or not ateam:
                continue
            out_fixtures.append({
                "date": r["date"].isoformat(),
                "time": r["time"] or "",
                "league": lg_id,
                "leagueName": cfg["name"],
                "home": r["home"],
                "away": r["away"],
                "homeId": hteam["id"],
                "awayId": ateam["id"],
            })
    out_fixtures.sort(key=lambda f: (f["date"], f["time"]))
    for e in entries:
        e.pop("csvKey", None)  # clé interne de correspondance CSV
    league = {
        "id": lg_id,
        "name": cfg["name"],
        "country": cfg["country"],
        "teamsCount": teams_count,
        "matchesPlayed": matches_played,
        "totalCleanSheets": total_cs,
        "csPerMatch": round(cs_per_match, 4),
    }
    return league, entries, out_fixtures


def build() -> dict:
    clubs_by_lg: dict[str, list[dict]] = {}
    for c in CLUBS:
        clubs_by_lg.setdefault(c["league"], []).append(c)

    leagues, teams, fixtures = {}, [], []
    for lg_id, cfg in LEAGUES.items():
        lg, entries, fx = build_league(lg_id, cfg, clubs_by_lg.get(lg_id, []))
        # unicité des identifiants au sein du championnat
        seen: set[str] = set()
        for e in entries:
            if e["id"] in seen:
                e["id"] = e["id"] + "-" + lg_id.replace(".", "-")
            seen.add(e["id"])
        leagues[lg_id] = lg
        teams.extend(entries)
        fixtures.extend(fx)
        print(f"  {cfg['name']:16s} {lg['teamsCount']} clubs · {lg['matchesPlayed']} matchs · "
              f"{lg['totalCleanSheets']} CS · moyenne {lg['csPerMatch']:.4f} · "
              f"{len(fx)} affiches à venir (top 10)")

    ranked = [t for t in teams if t["rank"] is not None]
    if len(ranked) != 10:
        raise RuntimeError(f"{len(ranked)} clubs du top 10 au lieu de 10")
    if not fixtures:
        raise RuntimeError("aucune affiche à venir détectée")

    teams.sort(key=lambda t: (t["league"], -(t["cs"] / max(1, t["mp"])), t["name"]))
    return {
        "season": "2026-27",
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "football-data.co.uk — CSV E0/SP1/I1/D1/F1 (saison 2026/27)",
        "reference": "moyenne CS/match de chaque championnat (ΣCS ÷ matchs joués)",
        "leagues": leagues,
        "teams": teams,
        "fixtures": fixtures[:60],
    }


def sanity_check(data: dict) -> None:
    teams = data["teams"]
    if len(teams) < 90:
        raise RuntimeError(f"instantané invalide : {len(teams)} équipes (< 90)")
    ids = [t["id"] for t in teams]
    if len(set(ids)) != len(ids):
        raise RuntimeError("identifiants d'équipes dupliqués")
    ranked = [t for t in teams if t["rank"] is not None]
    if sorted(t["rank"] for t in ranked) != list(range(1, 11)):
        raise RuntimeError("rangs de coefficients invalides")
    for lg in data["leagues"].values():
        if lg["matchesPlayed"] <= 0 or lg["totalCleanSheets"] <= 0:
            raise RuntimeError(f"championnat incomplet : {lg['name']}")
    for t in teams:
        if t["league"] not in data["leagues"]:
            raise RuntimeError(f"championnat inconnu : {t['league']}")
        if t["home"]["mp"] + t["away"]["mp"] != t["mp"]:
            raise RuntimeError(f"splits incohérents : {t['name']}")
        if t["cs"] != t["home"]["cs"] + t["away"]["cs"]:
            raise RuntimeError(f"cages incohérentes : {t['name']}")
        if t["cs"] > t["mp"]:
            raise RuntimeError(f"cages aberrantes : {t['name']}")
        if t["rank"] is not None and t["mp"] < 8:
            raise RuntimeError(f"échantillon trop petit : {t['name']} ({t['mp']} matchs)")
    known = set(ids)
    for f in data["fixtures"]:
        if f["homeId"] not in known or f["awayId"] not in known:
            raise RuntimeError(f"affiche avec équipe inconnue : {f['home']} - {f['away']}")


def read_previous() -> dict:
    try:
        return json.loads(OUT_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def main() -> int:
    print("Collecte Top 10 Europe (football-data.co.uk, saison 2026/27)…")
    try:
        data = build()
        sanity_check(data)
    except Exception as exc:  # noqa: BLE001
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1

    previous = read_previous()
    if previous.get("teams") == data["teams"] and previous.get("leagues") == data["leagues"] \
            and previous.get("fixtures") == data["fixtures"]:
        print("[INFO] Aucun changement — fichier inchangé.")
        return 0

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] 10 clubs · {len(data['leagues'])} championnats · {len(data['fixtures'])} affiches à venir")
    for lg in data["leagues"].values():
        print(f"  {lg['name']:16s} moyenne {lg['csPerMatch']:.4f} CS/match "
              f"({lg['totalCleanSheets']} CS en {lg['matchesPlayed']} matchs)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
