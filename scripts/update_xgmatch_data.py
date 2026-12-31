#!/usr/bin/env python3
"""Collecteur « XGMatch — conditions buts attendus ».

Cascade de sources par championnat (saison 2026/27) :
  1. open-matchday (dépôt GitHub mis à jour quotidiennement) : résultats +
     affiches à venir + numéro de journée (gw) — libellés homogènes par ligue ;
  2. football-data.co.uk (CSV saison) : résultats + affiches éventuelles ;
  3. miroir GitHub des CSV football-data : résultats seulement.

Couverture : 21 championnats européens — les 15 grands championnats D1
(Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Eredivisie, Primeira Liga,
Pro League, Süper Lig, Chance Liga, Super League Grèce, Bundesliga Autriche,
Ekstraklasa, Premier Liga Russie, Super League Suisse) + 6 championnats D2
(Championship, 2. Bundesliga, Liga 2 / Segunda División, Ligue 2, Serie B,
Eerste Divisie).

Pour chaque championnat : μ = Σ buts marqués ÷ Σ matchs joués (par équipe et
par match) ; buts marqués/encaissés totaux et par côté, forme pour toutes les
équipes exportées. Le JSON produit alimente xgmatch/index.html (publié sur
gh-pages /xgmatch/) et l'APK Android XGMatch.
"""
import csv
import gzip
import io
import os
import json
import sys
import unicodedata
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_FILE = ROOT / "data" / "xgmatch-europe.json"

SEASON = "2627"  # 2026/27
OMD_BASE = "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data"
FD_BASE = "https://www.football-data.co.uk/mmz4281"
MIRROR_BASE = "https://raw.githubusercontent.com/Char2mant/futbol-veri-aynasi/main/data/fd"
UA = "Mozilla/5.0 (compatible; Bilama54-XGMatch/1.0; +https://github.com/bilama54-a11y/Bilama54)"

FIXTURE_WINDOW_DAYS = 14   # affiches : des 21 championnats sur ~2 semaines
FIXTURE_CAP = 500

LEAGUES = {
    # --- 15 grands championnats D1 ---
    "eng.1": {"div": "E0", "omd": "ENG_1_premier-league", "name": "Premier League", "country": "Angleterre", "tier": "D1", "core": True},
    "esp.1": {"div": "SP1", "omd": "ESP_1_la-liga", "name": "LaLiga", "country": "Espagne", "tier": "D1", "core": True},
    "ita.1": {"div": "I1", "omd": "ITA_1_serie-a", "name": "Serie A", "country": "Italie", "tier": "D1", "core": True},
    "ger.1": {"div": "D1", "omd": "GER_1_bundesliga", "name": "Bundesliga", "country": "Allemagne", "tier": "D1", "core": True},
    "fra.1": {"div": "F1", "omd": "FRA_1_ligue-1", "name": "Ligue 1", "country": "France", "tier": "D1", "core": True},
    "ned.1": {"div": "N1", "omd": "NED_1_eredivisie", "name": "Eredivisie", "country": "Pays-Bas", "tier": "D1", "core": False},
    "por.1": {"div": "P1", "omd": "POR_1_primeira-liga", "name": "Primeira Liga", "country": "Portugal", "tier": "D1", "core": False},
    "bel.1": {"div": "B1", "omd": "BEL_1_pro-league", "name": "Pro League", "country": "Belgique", "tier": "D1", "core": False},
    "tur.1": {"div": "T1", "omd": "TUR_1_super-lig", "name": "Süper Lig", "country": "Turquie", "tier": "D1", "core": False},
    "cze.1": {"div": "", "omd": "CZE_1_chance-liga", "name": "Chance Liga", "country": "Tchéquie", "tier": "D1", "core": False},
    "gre.1": {"div": "G1", "omd": "GRE_1_super-league", "name": "Super League (Grèce)", "country": "Grèce", "tier": "D1", "core": False},
    "aut.1": {"div": "", "omd": "AUT_1_bundesliga", "name": "Bundesliga (Autriche)", "country": "Autriche", "tier": "D1", "core": False},
    "pol.1": {"div": "", "omd": "POL_1_ekstraklasa", "name": "Ekstraklasa", "country": "Pologne", "tier": "D1", "core": False},
    "rus.1": {"div": "", "omd": "RUS_1_premier-liga", "name": "Premier Liga", "country": "Russie", "tier": "D1", "core": False},
    "sui.1": {"div": "", "omd": "SUI_1_super-league", "name": "Super League (Suisse)", "country": "Suisse", "tier": "D1", "core": False},
    # --- 6 championnats D2 ---
    "eng.2": {"div": "E1", "omd": "ENG_2_championship", "name": "Championship", "country": "Angleterre", "tier": "D2", "core": False},
    "ger.2": {"div": "D2", "omd": "GER_2_2-bundesliga", "name": "2. Bundesliga", "country": "Allemagne", "tier": "D2", "core": False},
    "esp.2": {"div": "SP2", "omd": "ESP_2_segunda-division", "name": "Liga 2 (Segunda División)", "country": "Espagne", "tier": "D2", "core": False},
    "fra.2": {"div": "F2", "omd": "FRA_2_ligue-2", "name": "Ligue 2", "country": "France", "tier": "D2", "core": False},
    "ita.2": {"div": "I2", "omd": "ITA_2_serie-b", "name": "Serie B", "country": "Italie", "tier": "D2", "core": False},
    "ned.2": {"div": "", "omd": "NED_2_eerste-divisie", "name": "Eerste Divisie", "country": "Pays-Bas", "tier": "D2", "core": False},
}
CORE_LEAGUES = [k for k, v in LEAGUES.items() if v["core"]]

WINDOW_START = date(2026, 7, 1)   # pré-saison tolérée
WINDOW_END = date(2027, 6, 30)


def norm(name: str) -> str:
    s = unicodedata.normalize("NFD", name or "").encode("ascii", "ignore").decode()
    s = "".join(ch if ch.isalnum() else " " for ch in s.lower())
    return " ".join(s.split())


def _fetch_text_direct(url: str, timeout: int) -> str:
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/csv,text/plain,*/*",
        "Accept-Encoding": "gzip",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding") == "gzip" or raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        return raw.decode("utf-8", errors="replace").lstrip("\ufeff")


def _fetch_text_github_api(url: str, timeout: int) -> str:
    """Repli pour raw.githubusercontent.com (réseau filtré / panne passagère).

    Convertit l'URL brute en appel API contents (réponse en texte brut avec
    l'en-tête Accept raw). Un token d'environnement éventuel est utilisé s'il
    est fourni (Actions) — sinon appel anonyme.
    """
    prefix = "https://raw.githubusercontent.com/"
    if not url.startswith(prefix):
        raise OSError(f"repli API impossible pour {url}")
    parts = url[len(prefix):].split("/", 3)  # owner, repo, branche, chemin
    if len(parts) != 4 or not all(parts):
        raise OSError(f"URL GitHub malformée : {url}")
    owner, repo, branch, path = parts
    api = f"https://api.github.com/repos/{owner}/{repo}/contents/{path}?ref={branch}"
    headers = {
        "User-Agent": UA,
        "Accept": "application/vnd.github.raw+json",
    }
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(api, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding") == "gzip" or raw[:2] == b"\x1f\x8b":
            raw = gzip.decompress(raw)
        return raw.decode("utf-8", errors="replace").lstrip("\ufeff")


def fetch_text(url: str, timeout: int = 40) -> str:
    try:
        return _fetch_text_direct(url, timeout)
    except Exception as exc:  # noqa: BLE001 — essai du repli API GitHub
        if url.startswith("https://raw.githubusercontent.com/"):
            print(f"  [INFO] direct en échec ({exc}) → repli API GitHub pour {url.rsplit('/', 1)[-1]}")
            return _fetch_text_github_api(url, timeout)
        raise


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


def rows_from_omd(text: str, with_scores: bool) -> list[dict]:
    """Lignes du CSV open-matchday (gw,date,time,home,away[,ft_home,ft_away])."""
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        if not (r.get("home") or "").strip() or not (r.get("away") or "").strip():
            continue
        d = parse_date(r.get("date"))
        if d is None:
            continue
        out.append({
            "gw": (r.get("gw") or "").strip(),
            "date": d,
            "time": (r.get("time") or "").strip(),
            "home": r["home"].strip(),
            "away": r["away"].strip(),
            "hg": (r.get("ft_home") or "").strip() if with_scores else "",
            "ag": (r.get("ft_away") or "").strip() if with_scores else "",
        })
    return out


def rows_from_fd(text: str) -> list[dict]:
    """Lignes du CSV football-data.co.uk (Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG)."""
    out = []
    for r in csv.DictReader(io.StringIO(text)):
        if not (r.get("HomeTeam") or "").strip() or not (r.get("AwayTeam") or "").strip():
            continue
        d = parse_date(r.get("Date"))
        if d is None:
            continue
        out.append({
            "gw": "",
            "date": d,
            "time": (r.get("Time") or "").strip(),
            "home": r["HomeTeam"].strip(),
            "away": r["AwayTeam"].strip(),
            "hg": (r.get("FTHG") or "").strip(),
            "ag": (r.get("FTAG") or "").strip(),
        })
    return out


def dedup(rows: list[dict]) -> list[dict]:
    seen, out = set(), []
    for r in rows:
        key = (r["date"], r["home"], r["away"])
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
    return out


def collect_league(lg_id: str, cfg: dict) -> tuple[list[dict], list[dict], str]:
    """Résultats + affiches d'un championnat via la cascade de sources.

    Les affiches proviennent TOUJOURS de la même source que les résultats
    (les libellés d'équipes diffèrent d'une source à l'autre).
    """
    errors = []
    # 1) open-matchday : résultats + affiches + journées
    try:
        res = rows_from_omd(fetch_text(f"{OMD_BASE}/{cfg['omd']}/results_{SEASON}.csv"), True)
        fx = rows_from_omd(fetch_text(f"{OMD_BASE}/{cfg['omd']}/fixtures_{SEASON}.csv"), False)
        played = dedup([r for r in res if r["hg"] != "" and r["ag"] != ""])
        if played and fx:
            return sorted(played, key=lambda r: (r["date"], r["time"])), \
                dedup(sorted(fx, key=lambda r: (r["date"], r["time"]))), "open-matchday"
        if not fx:
            errors.append("open-matchday: CSV des affiches vide")
        else:
            errors.append("open-matchday: aucun résultat")
    except Exception as exc:  # noqa: BLE001
        errors.append(f"open-matchday: {exc}")

    # 2) football-data.co.uk puis 3) miroir GitHub des CSV (résultats [+ affiches])
    if not cfg.get("div"):
        raise RuntimeError(f"{' | '.join(errors)} — pas de secours football-data pour cette ligue")
    for url, label in (
        (f"{FD_BASE}/{SEASON}/{cfg['div']}.csv", "football-data.co.uk"),
        (f"{MIRROR_BASE}/{SEASON}/{cfg['div']}.csv", "miroir GitHub (CSV football-data)"),
    ):
        try:
            rows = dedup(rows_from_fd(fetch_text(url)))
            played = [r for r in rows if r["hg"] != "" and r["ag"] != ""]
            fixtures = [r for r in rows if r["hg"] == "" or r["ag"] == ""]
            if played:
                return sorted(played, key=lambda r: (r["date"], r["time"])), \
                    sorted(fixtures, key=lambda r: (r["date"], r["time"])), label
            errors.append(f"{label}: aucun résultat joué")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{label}: {exc}")

    raise RuntimeError("toutes les sources ont échoué — " + " | ".join(errors))


def empty_line() -> dict:
    return {"mp": 0, "w": 0, "d": 0, "l": 0, "gf": 0, "ga": 0, "pts": 0, "cs": 0}


def slugify(name: str) -> str:
    return norm(name).replace(" ", "-")


def fx_window() -> tuple[date, date]:
    """Fenêtre glissante des affiches : aujourd'hui → + FIXTURE_WINDOW_DAYS jours."""
    today = datetime.now(timezone.utc).date()
    return today, today + timedelta(days=FIXTURE_WINDOW_DAYS)


def build_league(lg_id: str, cfg: dict) -> dict:
    played, fixtures, source = collect_league(lg_id, cfg)
    if not played:
        raise RuntimeError(f"{cfg['name']} : CSV vide ou illisible (source {source})")
    lo, hi = fx_window()
    fixtures = [r for r in fixtures if lo <= r["date"] <= hi]

    # --- agrégation de TOUS les clubs du championnat (μ = ΣGF ÷ ΣMP) ---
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
    total_gf = sum(t["total"]["gf"] for t in teams.values())
    total_ga = sum(t["total"]["ga"] for t in teams.values())
    total_cs = sum(t["total"]["cs"] for t in teams.values())
    if matches_played < 40:
        raise RuntimeError(f"{cfg['name']} : seulement {matches_played} matchs détectés (source {source})")
    if teams_count < 10:
        raise RuntimeError(f"{cfg['name']} : seulement {teams_count} équipes détectées (source {source})")
    if total_gf != total_ga:
        raise RuntimeError(f"{cfg['name']} : incohérence buts marqués/encaissés ({total_gf} vs {total_ga})")
    mu = total_gf / (matches_played * 2)
    if not (0.5 < mu < 3.0):
        raise RuntimeError(f"{cfg['name']} : moyenne μ aberrante ({mu:.4f})")

    # --- export de TOUTES les équipes du championnat ---
    entries = []
    for k, st in teams.items():
        entries.append({
            "id": slugify(disp[k]),
            "league": lg_id,
            "name": disp[k],
            "csvName": disp[k],
            "csvKey": k,
            "rank": None,
            "mp": st["total"]["mp"], "w": st["total"]["w"], "d": st["total"]["d"],
            "l": st["total"]["l"], "gf": st["total"]["gf"], "ga": st["total"]["ga"],
            "pts": st["total"]["pts"], "cs": st["total"]["cs"],
            "home": dict(st["home"]), "away": dict(st["away"]),
            "form": "".join(st["form"][-5:]),
        })
    # --- affiches à venir (les deux ids sont portés : toutes les équipes du
    #     championnat sont dans entries) ---
    out_fixtures = []
    for r in fixtures:
        hk, ak = norm(r["home"]), norm(r["away"])
        hteam = next((e for e in entries if e["csvKey"] == hk), None)
        ateam = next((e for e in entries if e["csvKey"] == ak), None)
        if not hteam or not ateam:
            continue  # équipe jamais jouée dans la saison : non résolvable
        out_fixtures.append({
            "date": r["date"].isoformat(),
            "time": r["time"] or "",
            "round": ("J" + r["gw"]) if r.get("gw") else "",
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
        "tier": cfg["tier"],
        "teamsCount": teams_count,
        "matchesPlayed": matches_played,
        "totalGoals": total_gf,
        "totalCleanSheets": total_cs,
        "csPerMatch": round(total_cs / matches_played, 4),
        "mu": round(mu, 4),
        "source": source,
    }
    return league, entries, out_fixtures


def build() -> dict:
    leagues, teams, fixtures, warnings = {}, [], [], []
    for lg_id, cfg in LEAGUES.items():
        try:
            lg, entries, fx = build_league(lg_id, cfg)
        except Exception as exc:  # noqa: BLE001
            if cfg["core"]:
                raise  # un championnat cœur est indispensable
            warnings.append(f"{cfg['name']} omise : {exc}")
            print(f"  [WARN] {cfg['name']:28s} OMISE — {exc}")
            continue
        # unicité des identifiants au sein du championnat
        seen: set[str] = set()
        for e in entries:
            if e["id"] in seen:
                e["id"] = e["id"] + "-" + lg_id.replace(".", "-")
            seen.add(e["id"])
        leagues[lg_id] = lg
        teams.extend(entries)
        fixtures.extend(fx)
        print(f"  {cfg['name']:28s} {lg['teamsCount']:2d} clubs · {lg['matchesPlayed']:3d} matchs · "
              f"μ {lg['mu']:.4f} · {len(fx)} affiches à venir · source : {lg['source']}")
    if warnings:
        print(f"[WARN] {len(warnings)} championnat(s) omis : {', '.join(w.split(' omise')[0] for w in warnings)}")

    # affiches des 21 championnats, déjà filtrées par fenêtre dans build_league
    lo, hi = fx_window()
    fixtures.sort(key=lambda f: (f["date"], f["time"], f["leagueName"]))
    if not fixtures:
        raise RuntimeError("aucune affiche à venir dans la fenêtre de 14 jours")
    print(f"[INFO] affiches : {len(fixtures)} entre le {lo.isoformat()} et le {hi.isoformat()} "
          f"({len(leagues)} championnats collectés)")

    teams.sort(key=lambda t: (t["league"], -(t["gf"] / max(1, t["mp"])), t["name"]))
    return {
        "season": "2026-27",
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "open-matchday (GitHub, quotidien) — secours football-data.co.uk et miroir GitHub des CSV",
        "reference": "μ = Σ buts marqués ÷ Σ matchs joués par équipe (buts / équipe / match) de chaque championnat",
        "leagues": leagues,
        "teams": teams,
        "fixtures": fixtures[:FIXTURE_CAP],
    }


def sanity_check(data: dict) -> None:
    teams = data["teams"]
    if len(teams) < 320:
        raise RuntimeError(f"instantané invalide : {len(teams)} équipes (< 320 attendues pour 21 championnats)")
    ids = [t["id"] for t in teams]
    if len(set(ids)) != len(ids):
        raise RuntimeError("identifiants d'équipes dupliqués")
    for k in CORE_LEAGUES:
        if k not in data["leagues"]:
            raise RuntimeError(f"championnat cœur manquant : {k}")
    if len(data["leagues"]) < 19:
        raise RuntimeError(f"seulement {len(data['leagues'])} championnats collectés (< 19)")
    for lg in data["leagues"].values():
        if lg["matchesPlayed"] <= 0 or lg["totalGoals"] <= 0:
            raise RuntimeError(f"championnat incomplet : {lg['name']}")
        if not (0.5 < lg["mu"] < 3.0):
            raise RuntimeError(f"moyenne μ aberrante : {lg['name']} ({lg['mu']})")
    for t in teams:
        if t["league"] not in data["leagues"]:
            raise RuntimeError(f"championnat inconnu : {t['league']}")
        if t["home"]["mp"] + t["away"]["mp"] != t["mp"]:
            raise RuntimeError(f"splits incohérents : {t['name']}")
        if t["cs"] != t["home"]["cs"] + t["away"]["cs"]:
            raise RuntimeError(f"cages incohérentes : {t['name']}")
        if t["cs"] > t["mp"]:
            raise RuntimeError(f"cages aberrantes : {t['name']}")
    known = set(ids)
    n_valid = 0
    for f in data["fixtures"]:
        if f["homeId"] not in known or f["awayId"] not in known:
            raise RuntimeError(f"affiche avec équipe inconnue : {f['home']} - {f['away']}")
        n_valid += 1
    if n_valid < 10:
        raise RuntimeError(f"seulement {n_valid} affiches exploitables")


def read_previous() -> dict:
    try:
        return json.loads(OUT_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def main() -> int:
    print("Collecte XGMatch — conditions buts attendus "
          "(21 championnats D1 + D2, saison 2026/27)…")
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
    print(f"[OK] {len(data['leagues'])} championnats · {len(data['teams'])} équipes · "
          f"{len(data['fixtures'])} affiches à venir (14 jours)")
    for lg in data["leagues"].values():
        print(f"  {lg['name']:28s} μ {lg['mu']:.4f} ({lg['totalGoals']} buts / {lg['matchesPlayed'] * 2} participations)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
