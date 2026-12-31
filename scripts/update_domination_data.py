#!/usr/bin/env python3
"""Collecteur DominaRadar — domination H2H + écart au classement.

Produit `data/domination.json` : affiches à venir, classement des deux équipes et
confrontations directes, pour que le navigateur puisse recalculer chaque critère.

Sources :
  1. football-data.co.uk — gratuit, sans clé.
     • `fixtures.csv` : calendrier des affiches à venir, toutes divisions ;
     • fichiers « main » (E0…E3, SC0…SC3, D1/D2, I1/I2, SP1/SP2, F1/F2, N1, B1,
       P1, T1, G1) : résultats de la saison en cours et des précédentes,
       ligues inférieures d'Europe ;
     • fichiers « new » (ARG, BRA, MEX, JPN, CHN, …) : D1 d'Amérique latine et d'Asie.
  2. API-Football / API-Sports — optionnel, clé `API_FOOTBALL_KEY`.
     Nécessaire pour l'Afrique (Égypte, Maroc, Tunisie, Afrique du Sud, …) et pour
     les championnats asiatiques absents de football-data.co.uk (Arabie saoudite,
     Corée, Qatar, Émirats, …) ; fournit aussi le calendrier complet.

Rien n'est inventé : une ligue non couverte est publiée avec un statut explicite
(`missing-key`, `error`, `off-season`, `no-fixtures`) et aucune affiche.

Usage :
  python3 scripts/update_domination_data.py                       # gratuit seulement
  API_FOOTBALL_KEY=… python3 scripts/update_domination_data.py --days 3
  python3 scripts/update_domination_data.py --require-data        # CI : échoue si vide
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Iterable
from zoneinfo import ZoneInfo

USER_AGENT = "Bilama54-DominaRadar/1.0 (+https://github.com/bilama54-a11y/Bilama54)"
TIMEOUT = 20
REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = REPO_ROOT / "data" / "domination.json"
CACHE_DIR = REPO_ROOT / ".cache" / "domination"

SCHEMA_VERSION = 1

# Nombre de saisons chargées pour l'historique (face-à-face et paires publiées).
# Le classement, lui, reste calculé sur la saison en cours.
HISTORY_SEASONS = 8
SIGNAL_CRITERIA = {
    "h2hGapMin": 4,
    "recentWindow": 5,
    "recentWinsMin": 2,
    "minMeetings": 4,
    "pointsGapMin": 10,
    "minPlayed": 5,
}

# --------------------------------------------------------------------------- #
# Catalogue des championnats                                                  #
# --------------------------------------------------------------------------- #

FD_MAIN_LEAGUES: list[dict[str, str]] = [
    # Europe — divisions inférieures incluses (même fichier : résultats + calendrier)
    {"code": "E0", "id": "eng.1", "name": "Premier League", "country": "Angleterre", "tier": "D1"},
    {"code": "E1", "id": "eng.2", "name": "Championship", "country": "Angleterre", "tier": "D2"},
    {"code": "E2", "id": "eng.3", "name": "League One", "country": "Angleterre", "tier": "D3"},
    {"code": "E3", "id": "eng.4", "name": "League Two", "country": "Angleterre", "tier": "D4"},
    {"code": "EC", "id": "eng.5", "name": "National League", "country": "Angleterre", "tier": "D5"},
    {"code": "SC0", "id": "sco.1", "name": "Scottish Premiership", "country": "Écosse", "tier": "D1"},
    {"code": "SC1", "id": "sco.2", "name": "Scottish Championship", "country": "Écosse", "tier": "D2"},
    {"code": "SC2", "id": "sco.3", "name": "Scottish League One", "country": "Écosse", "tier": "D3"},
    {"code": "SC3", "id": "sco.4", "name": "Scottish League Two", "country": "Écosse", "tier": "D4"},
    {"code": "D1", "id": "ger.1", "name": "Bundesliga", "country": "Allemagne", "tier": "D1"},
    {"code": "D2", "id": "ger.2", "name": "2. Bundesliga", "country": "Allemagne", "tier": "D2"},
    {"code": "I1", "id": "ita.1", "name": "Serie A", "country": "Italie", "tier": "D1"},
    {"code": "I2", "id": "ita.2", "name": "Serie B", "country": "Italie", "tier": "D2"},
    {"code": "SP1", "id": "esp.1", "name": "LaLiga", "country": "Espagne", "tier": "D1"},
    {"code": "SP2", "id": "esp.2", "name": "LaLiga 2", "country": "Espagne", "tier": "D2"},
    {"code": "F1", "id": "fra.1", "name": "Ligue 1", "country": "France", "tier": "D1"},
    {"code": "F2", "id": "fra.2", "name": "Ligue 2", "country": "France", "tier": "D2"},
    {"code": "N1", "id": "ned.1", "name": "Eredivisie", "country": "Pays-Bas", "tier": "D1"},
    {"code": "B1", "id": "bel.1", "name": "Pro League", "country": "Belgique", "tier": "D1"},
    {"code": "P1", "id": "por.1", "name": "Primeira Liga", "country": "Portugal", "tier": "D1"},
    {"code": "T1", "id": "tur.1", "name": "Süper Lig", "country": "Turquie", "tier": "D1"},
    {"code": "G1", "id": "gre.1", "name": "Super League", "country": "Grèce", "tier": "D1"},
]

FD_FIXTURES_URL = "https://www.football-data.co.uk/fixtures.csv"
OMD_BASE = "https://raw.githubusercontent.com/oladeeayo/open-matchday/master/data"

# Calendriers open-matchday (dépôt GitHub, gratuit) — un dossier par compétition.
# Les noms d'équipes y diffèrent parfois de football-data : ils sont rapprochés
# du classement collecté, et toute affiche non reconnue est ignorée.
OMD_SLUGS: dict[str, str] = {
    "eng.1": "ENG_1_premier-league", "eng.2": "ENG_2_championship",
    "eng.3": "ENG_3_league-one", "eng.4": "ENG_4_league-two",
    "eng.5": "ENG_5_national-league",
    "sco.1": "SCO_1_premiership", "sco.2": "SCO_2_championship",
    "sco.3": "SCO_3_league-one", "sco.4": "SCO_4_league-two",
    "ger.1": "GER_1_bundesliga", "ger.2": "GER_2_2-bundesliga",
    "ita.1": "ITA_1_serie-a", "ita.2": "ITA_2_serie-b",
    "esp.1": "ESP_1_la-liga", "esp.2": "ESP_2_segunda-division",
    "fra.1": "FRA_1_ligue-1", "fra.2": "FRA_2_ligue-2",
    "ned.1": "NED_1_eredivisie", "bel.1": "BEL_1_pro-league",
    "por.1": "POR_1_primeira-liga", "tur.1": "TUR_1_super-lig",
    "gre.1": "GRE_1_super-league",
    "arg.1": "ARG_1_liga-profesional", "bra.1": "BRA_1_serie-a",
    "mex.1": "MEX_1_liga-mx", "jpn.1": "JPN_1_j1-league",
    "chn.1": "CHN_1_super-league",
    "aut.1": "AUT_1_bundesliga", "den.1": "DEN_1_superliga",
    "fin.1": "FIN_1_veikkausliiga", "nor.1": "NOR_1_eliteserien",
    "pol.1": "POL_1_ekstraklasa", "rou.1": "ROU_1_liga-1",
    "rus.1": "RUS_1_premier-liga", "swe.1": "SWE_1_allsvenskan",
    "swz.1": "SUI_1_super-league", "usa.1": "USA_1_mls",
}

FD_NEW_LEAGUES: list[dict[str, str]] = [
    # Amérique latine et Asie — un fichier par pays, toutes saisons
    {"code": "ARG", "id": "arg.1", "name": "Liga Profesional", "country": "Argentine", "tier": "D1", "confederation": "CONMEBOL"},
    {"code": "BRA", "id": "bra.1", "name": "Serie A", "country": "Brésil", "tier": "D1", "confederation": "CONMEBOL"},
    {"code": "MEX", "id": "mex.1", "name": "Liga MX", "country": "Mexique", "tier": "D1", "confederation": "CONCACAF"},
    {"code": "JPN", "id": "jpn.1", "name": "J1 League", "country": "Japon", "tier": "D1", "confederation": "AFC"},
    {"code": "CHN", "id": "chn.1", "name": "Chinese Super League", "country": "Chine", "tier": "D1", "confederation": "AFC"},
    # Europe : D1 sans fichier « main » chez football-data (fichiers « new/ »)
    {"code": "AUT", "id": "aut.1", "name": "Bundesliga", "country": "Autriche", "tier": "D1", "confederation": "UEFA"},
    {"code": "DNK", "id": "den.1", "name": "Superliga", "country": "Danemark", "tier": "D1", "confederation": "UEFA"},
    {"code": "FIN", "id": "fin.1", "name": "Veikkausliiga", "country": "Finlande", "tier": "D1", "confederation": "UEFA"},
    {"code": "IRL", "id": "irl.1", "name": "Premier Division", "country": "Irlande", "tier": "D1", "confederation": "UEFA"},
    {"code": "NOR", "id": "nor.1", "name": "Eliteserien", "country": "Norvège", "tier": "D1", "confederation": "UEFA"},
    {"code": "POL", "id": "pol.1", "name": "Ekstraklasa", "country": "Pologne", "tier": "D1", "confederation": "UEFA"},
    {"code": "ROU", "id": "rou.1", "name": "Liga 1", "country": "Roumanie", "tier": "D1", "confederation": "UEFA"},
    {"code": "RUS", "id": "rus.1", "name": "Premier Liga", "country": "Russie", "tier": "D1", "confederation": "UEFA"},
    {"code": "SWE", "id": "swe.1", "name": "Allsvenskan", "country": "Suède", "tier": "D1", "confederation": "UEFA"},
    {"code": "SWZ", "id": "swz.1", "name": "Super League", "country": "Suisse", "tier": "D1", "confederation": "UEFA"},
    {"code": "USA", "id": "usa.1", "name": "MLS", "country": "États-Unis", "tier": "D1", "confederation": "CONCACAF"},
]

# Divisions anglaises absentes de football-data.co.uk : open-matchday fournit
# résultats + calendrier de la saison en cours (pas d'archive des saisons passées).
OMD_LEAGUES: list[dict[str, str]] = [
    {"id": "eng.6.north", "slug": "ENG_6_national-league-north", "name": "National League North",
     "country": "Angleterre", "tier": "D6", "confederation": "UEFA"},
    {"id": "eng.6.south", "slug": "ENG_6_national-league-south", "name": "National League South",
     "country": "Angleterre", "tier": "D6", "confederation": "UEFA"},
    {"id": "eng.7.isthmian", "slug": "ENG_7_isthmian-league-premier", "name": "Isthmian Premier Division",
     "country": "Angleterre", "tier": "D7", "confederation": "UEFA"},
    {"id": "eng.7.npl", "slug": "ENG_7_northern-premier-league", "name": "Northern Premier League",
     "country": "Angleterre", "tier": "D7", "confederation": "UEFA"},
    {"id": "eng.7.sl-central", "slug": "ENG_7_southern-league-premier-central", "name": "Southern Premier Central",
     "country": "Angleterre", "tier": "D7", "confederation": "UEFA"},
    {"id": "eng.7.sl-south", "slug": "ENG_7_southern-league-premier-south", "name": "Southern Premier South",
     "country": "Angleterre", "tier": "D7", "confederation": "UEFA"},
]

# API-Football : résolution par nom (l'identifiant numérique est découvert et mis en cache)
API_LEAGUES: list[dict[str, str]] = [
    # Afrique
    {"id": "egy.1", "search": "Premier League", "country": "Egypt", "name": "Premier League (Égypte)", "label": "Égypte", "tier": "D1", "confederation": "CAF"},
    {"id": "mar.1", "search": "Botola Pro", "country": "Morocco", "name": "Botola Pro", "label": "Maroc", "tier": "D1", "confederation": "CAF"},
    {"id": "tun.1", "search": "Ligue 1", "country": "Tunisia", "name": "Ligue 1 (Tunisie)", "label": "Tunisie", "tier": "D1", "confederation": "CAF"},
    {"id": "rsa.1", "search": "Premier Soccer League", "country": "South Africa", "name": "Premier Soccer League", "label": "Afrique du Sud", "tier": "D1", "confederation": "CAF"},
    {"id": "alg.1", "search": "Ligue 1", "country": "Algeria", "name": "Ligue 1 (Algérie)", "label": "Algérie", "tier": "D1", "confederation": "CAF"},
    {"id": "nga.1", "search": "NPFL", "country": "Nigeria", "name": "NPFL", "label": "Nigéria", "tier": "D1", "confederation": "CAF"},
    {"id": "civ.1", "search": "Ligue 1", "country": "Ivory Coast", "name": "Ligue 1 (Côte d’Ivoire)", "label": "Côte d’Ivoire", "tier": "D1", "confederation": "CAF"},
    # Asie
    {"id": "ksa.1", "search": "Saudi Pro League", "country": "Saudi Arabia", "name": "Saudi Pro League", "label": "Arabie saoudite", "tier": "D1", "confederation": "AFC"},
    {"id": "kor.1", "search": "K League 1", "country": "South Korea", "name": "K League 1", "label": "Corée du Sud", "tier": "D1", "confederation": "AFC"},
    {"id": "qat.1", "search": "Stars League", "country": "Qatar", "name": "Qatar Stars League", "label": "Qatar", "tier": "D1", "confederation": "AFC"},
    {"id": "uae.1", "search": "Pro League", "country": "United Arab Emirates", "name": "UAE Pro League", "label": "Émirats arabes unis", "tier": "D1", "confederation": "AFC"},
    {"id": "irn.1", "search": "Persian Gulf Pro League", "country": "Iran", "name": "Persian Gulf Pro League", "label": "Iran", "tier": "D1", "confederation": "AFC"},
    {"id": "ind.1", "search": "Indian Super League", "country": "India", "name": "Indian Super League", "label": "Inde", "tier": "D1", "confederation": "AFC"},
    # Amérique latine (complément / calendrier)
    {"id": "col.1", "search": "Primera A", "country": "Colombia", "name": "Primera A", "label": "Colombie", "tier": "D1", "confederation": "CONMEBOL"},
    {"id": "chi.1", "search": "Primera Division", "country": "Chile", "name": "Primera División", "label": "Chili", "tier": "D1", "confederation": "CONMEBOL"},
    {"id": "per.1", "search": "Liga 1", "country": "Peru", "name": "Liga 1", "label": "Pérou", "tier": "D1", "confederation": "CONMEBOL"},
    {"id": "ecu.1", "search": "Liga Pro", "country": "Ecuador", "name": "Liga Pro", "label": "Équateur", "tier": "D1", "confederation": "CONMEBOL"},
    {"id": "uru.1", "search": "Primera Division", "country": "Uruguay", "name": "Primera División", "label": "Uruguay", "tier": "D1", "confederation": "CONMEBOL"},
    {"id": "par.1", "search": "Division Profesional", "country": "Paraguay", "name": "División Profesional", "label": "Paraguay", "tier": "D1", "confederation": "CONMEBOL"},
]

STATUS_LABELS = {
    "ok": "collecté",
    "off-season": "hors saison (aucun résultat récent)",
    "no-fixtures": "aucune affiche dans la fenêtre",
    "missing-key": "clé API absente",
    "error": "source indisponible",
}

# --------------------------------------------------------------------------- #
# Utilitaires purs                                                             #
# --------------------------------------------------------------------------- #


ACCENTS = str.maketrans({
    "à": "a", "â": "a", "ä": "a", "á": "a", "ã": "a", "å": "a", "ą": "a", "ă": "a",
    "ç": "c", "ć": "c", "č": "c", "ș": "s", "ş": "s", "ß": "s", "ś": "s", "š": "s",
    "é": "e", "è": "e", "ê": "e", "ë": "e", "ę": "e", "ě": "e", "è": "e",
    "í": "i", "ì": "i", "î": "i", "ï": "i", "ı": "i", "į": "i",
    "ñ": "n", "ń": "n", "ň": "n",
    "ó": "o", "ò": "o", "ô": "o", "ö": "o", "õ": "o", "ø": "o", "ő": "o", "œ": "o",
    "ú": "u", "ù": "u", "û": "u", "ü": "u", "ů": "u", "ű": "u",
    "ý": "y", "ÿ": "y", "ğ": "g", "ł": "l", "đ": "d", "ð": "d", "þ": "t",
    "æ": "a", "ț": "t", "ţ": "t", "ř": "r", "ž": "z", "ź": "z", "ż": "z",
})


def _plain(name: str) -> str:
    """Minuscules sans accents, mots séparés par des espaces."""
    text = (name or "").strip().lower().translate(ACCENTS)
    text = text.replace("'", "").replace("’", "")  # Nott'm → nottm, Queen's → queens
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def norm_team(name: str) -> str:
    """Identifiant stable d'équipe (même règle que slug() du moteur JS)."""
    return "".join(ch for ch in (name or "").strip().lower().translate(ACCENTS) if ch.isalnum())


def parse_int(value: Any) -> int | None:
    try:
        text = str(value).strip()
        if not text:
            return None
        return int(float(text))
    except (TypeError, ValueError):
        return None


def parse_fd_date(text: str) -> date | None:
    """football-data.co.uk : jj/mm/aaaa ou jj/mm/aa."""
    raw = (text or "").strip()
    for fmt in ("%d/%m/%Y", "%d/%m/%y"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


def to_utc_iso(day: date, hhmm: str | None, assume_tz: str = "Europe/London") -> tuple[str | None, bool]:
    """Convertit une date (et heure locale éventuelle) en instant ISO UTC."""
    known = bool(hhmm and len(str(hhmm).strip()) >= 4)
    hour, minute = 15, 0
    if known:
        parts = str(hhmm).strip().replace("h", ":").split(":")
        try:
            hour, minute = int(parts[0]), int(parts[1])
        except (IndexError, ValueError):
            known, hour, minute = False, 15, 0
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        known, hour, minute = False, 15, 0
    try:
        zone = ZoneInfo(assume_tz)
    except Exception:  # zoneinfo absente des données tz système
        zone = timezone.utc
    try:
        local = datetime(day.year, day.month, day.day, hour, minute, tzinfo=zone)
    except ValueError:
        return None, known
    return local.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"), known


def season_start_year(now: datetime) -> int:
    return now.year if now.month >= 7 else now.year - 1


def fd_season_codes(start_year: int, count: int = 3) -> list[str]:
    codes = []
    for i in range(count):
        a = (start_year - i) % 100
        b = (start_year - i + 1) % 100
        codes.append(f"{a:02d}{b:02d}")
    return codes


def build_squad(
    table: list[dict[str, Any]],
    results: Iterable[dict[str, Any]],
    recent_window: int = 5,
) -> dict[str, Any] | None:
    """Classe + face-à-face de **toutes** les paires d'un championnat.

    Permet à l'application d'étudier une confrontation saisie à la main, même si
    elle ne figure pas au calendrier. Format compact et stable :
      teams : [{id, name, rank, points, played, gf, ga}] (ordre du classement)
      pairs : [[i, j, victoires_i, victoires_j, nuls, "HDA…", dernière_date]]
              i < j (indices de `teams`), "H" = victoire de l'équipe i,
              la chaîne donne les dernières confrontations, la plus récente en tête.
    Aucune donnée n'est inventée : seules les paires réellement jouées existent.
    """
    if not table:
        return None
    order = {row["id"]: index for index, row in enumerate(table)}
    teams = [{
        "id": row["id"], "name": row["name"], "rank": row.get("rank"),
        "points": row.get("points"), "played": row.get("played"),
        "gf": row.get("gf"), "ga": row.get("ga"),
    } for row in table]

    pairs: dict[tuple[int, int], dict[str, Any]] = {}
    played = 0
    for result in sorted(results, key=lambda row: row.get("date") or ""):
        hg, ag = parse_int(result.get("homeGoals")), parse_int(result.get("awayGoals"))
        if hg is None or ag is None:
            continue
        ih = order.get(norm_team(result.get("home")))
        ia = order.get(norm_team(result.get("away")))
        if ih is None or ia is None or ih == ia:
            continue
        played += 1
        first, second = (ih, ia) if ih < ia else (ia, ih)
        flip = ih != first  # l'équipe « first » jouait à l'extérieur ?
        if hg > ag:
            outcome = "A" if flip else "H"
        elif ag > hg:
            outcome = "H" if flip else "A"
        else:
            outcome = "D"
        entry = pairs.setdefault((first, second), {"h": 0, "a": 0, "d": 0, "recent": [], "last": ""})
        if outcome == "H":
            entry["h"] += 1
        elif outcome == "A":
            entry["a"] += 1
        else:
            entry["d"] += 1
        entry["recent"].insert(0, outcome)
        del entry["recent"][recent_window:]
        entry["last"] = str(result.get("date") or "")[:10]
    if not pairs:
        return None
    return {
        "seasons": None,
        "played": played,
        "recentWindow": recent_window,
        "teams": teams,
        "pairs": [[first, second, e["h"], e["a"], e["d"], "".join(e["recent"]), e["last"]]
                  for (first, second), e in sorted(pairs.items())],
    }


def build_table(results: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Classement (victoire 3 pts) reconstruit à partir des seuls résultats."""
    stats: dict[str, dict[str, Any]] = {}
    for row in results:
        hg, ag = parse_int(row.get("homeGoals")), parse_int(row.get("awayGoals"))
        home, away = row.get("home"), row.get("away")
        if hg is None or ag is None or not home or not away:
            continue
        for name, gf, ga in ((home, hg, ag), (away, ag, hg)):
            entry = stats.setdefault(name, {
                "name": name, "id": norm_team(name), "played": 0, "won": 0,
                "drawn": 0, "lost": 0, "gf": 0, "ga": 0, "points": 0
            })
            entry["played"] += 1
            entry["gf"] += gf
            entry["ga"] += ga
            if gf > ga:
                entry["won"] += 1
                entry["points"] += 3
            elif gf == ga:
                entry["drawn"] += 1
                entry["points"] += 1
            else:
                entry["lost"] += 1
    table = sorted(
        stats.values(),
        key=lambda t: (-t["points"], -(t["gf"] - t["ga"]), -t["gf"], t["name"].lower())
    )
    for index, entry in enumerate(table, start=1):
        entry["rank"] = index
        entry["gd"] = entry["gf"] - entry["ga"]
    return table


def table_side(table: list[dict[str, Any]], team: str) -> dict[str, Any] | None:
    key = norm_team(team)
    for entry in table:
        if entry["id"] == key:
            return {
                "rank": entry["rank"],
                "points": entry["points"],
                "played": entry["played"],
                "won": entry["won"],
                "drawn": entry["drawn"],
                "lost": entry["lost"],
                "gf": entry["gf"],
                "ga": entry["ga"],
            }
    return None


def pair_meetings(results: Iterable[dict[str, Any]], team_a: str, team_b: str, limit: int = 10) -> list[dict[str, Any]]:
    """Les `limit` dernières confrontations directes, de la plus récente à la plus ancienne."""
    a, b = norm_team(team_a), norm_team(team_b)
    found = []
    for row in results:
        hg, ag = parse_int(row.get("homeGoals")), parse_int(row.get("awayGoals"))
        if hg is None or ag is None:
            continue
        h, w = norm_team(row.get("home", "")), norm_team(row.get("away", ""))
        if {h, w} != {a, b}:
            continue
        found.append({
            "date": row.get("date"),
            "homeId": h,
            "awayId": w,
            "homeGoals": hg,
            "awayGoals": ag,
        })
    found.sort(key=lambda m: m.get("date") or "", reverse=True)
    return found[:limit]


def league_meta(league: dict[str, str], confederation: str | None = None) -> dict[str, Any]:
    return {
        "id": league["id"],
        "name": league["name"],
        "country": league.get("label") or league["country"],
        "confederation": confederation or league.get("confederation") or "UEFA",
        "tier": league.get("tier", "D1"),
    }


def make_match(
    league: dict[str, str],
    home: str,
    away: str,
    kickoff: str,
    table: list[dict[str, Any]],
    results: Iterable[dict[str, Any]],
    provider: str,
    time_known: bool = True,
    confederation: str | None = None,
) -> dict[str, Any]:
    meta = league_meta(league, confederation)
    return {
        "id": f"{meta['id']}:{norm_team(home)}-{norm_team(away)}:{kickoff[:10]}",
        "kickoff": kickoff,
        "timeKnown": bool(time_known),
        "league": meta,
        "home": {"id": norm_team(home), "name": home},
        "away": {"id": norm_team(away), "name": away},
        "standings": {
            "home": table_side(table, home),
            "away": table_side(table, away),
        },
        "h2h": {"meetings": pair_meetings(results, home, away)},
        "provider": provider,
        "simulated": False,
    }


# --------------------------------------------------------------------------- #
# Lecture des CSV football-data.co.uk                                          #
# --------------------------------------------------------------------------- #


def _row_get(row: dict[str, str], *keys: str) -> str:
    for key in keys:
        if key in row and row[key] is not None:
            return str(row[key]).strip()
    # tolérance casse / espaces
    lowered = {(k or "").strip().lower(): v for k, v in row.items()}
    for key in keys:
        value = lowered.get(key.strip().lower())
        if value is not None:
            return str(value).strip()
    return ""


def dominant_division(rows: Iterable[dict[str, str]]) -> str | None:
    """Division principale d'un fichier « new » qui mélange plusieurs divisions.

    Certains fichiers pays (Mexique, Russie…) contiennent la D1 et la D2 dans le
    même CSV : garder les deux fausserait le classement. On retient la division
    la plus représentée ; un fichier mono-division n'est pas modifié.
    """
    counts = Counter(_row_get(row, "League", "Div") for row in rows)
    counts.pop("", None)
    if len(counts) <= 1:
        return None
    return counts.most_common(1)[0][0]


def parse_fd_rows(rows: Iterable[dict[str, str]], assume_tz: str = "Europe/London") -> list[dict[str, Any]]:
    """Normalise les lignes d'un CSV football-data.co.uk (format main ou new)."""
    parsed = []
    for row in rows:
        home = _row_get(row, "HomeTeam", "Home")
        away = _row_get(row, "AwayTeam", "Away")
        day = parse_fd_date(_row_get(row, "Date"))
        if not home or not away or day is None:
            continue
        hg = parse_int(_row_get(row, "FTHG", "HG"))
        ag = parse_int(_row_get(row, "FTAG", "AG"))
        kickoff, time_known = to_utc_iso(day, _row_get(row, "Time"), assume_tz)
        parsed.append({
            "date": day.isoformat(),
            "home": home,
            "away": away,
            "homeGoals": hg,
            "awayGoals": ag,
            "kickoff": kickoff,
            "timeKnown": time_known,
            "season": _row_get(row, "Season"),
        })
    return parsed


def build_fixture_index(
    fetch: Callable[..., bytes | None],
    now: datetime,
    days: int,
) -> dict[str, list[dict[str, Any]]]:
    """Calendrier officiel football-data.co.uk (`fixtures.csv`), groupé par division.

    Ce fichier donne les affiches à venir de toutes les divisions couvertes ; il
    complète les lignes « sans score » des CSV de saison (qui n'en contiennent pas
    toujours). En cas d'indisponibilité, le collecteur se rabat sur les CSV.
    """
    text = decode(http_get(fetch, FD_FIXTURES_URL))
    if not text:
        return {}
    start = now.date()
    end = start + timedelta(days=max(0, days - 1))
    index: dict[str, list[dict[str, Any]]] = {}
    for row in _csv_rows(text):
        division = _row_get(row, "Div").upper()
        home = _row_get(row, "HomeTeam", "Home")
        away = _row_get(row, "AwayTeam", "Away")
        day = parse_fd_date(_row_get(row, "Date"))
        if not division or not home or not away or day is None:
            continue
        if not start <= day <= end:
            continue
        kickoff, time_known = to_utc_iso(day, _row_get(row, "Time"), "Europe/London")
        if not kickoff:
            continue
        index.setdefault(division, []).append({
            "home": home, "away": away, "date": day.isoformat(),
            "kickoff": kickoff, "timeKnown": time_known,
        })
    return index


def parse_any_date(text: str) -> date | None:
    """jj/mm/aaaa, jj/mm/aa ou AAAA-MM-JJ (open-matchday mélange les formats)."""
    raw = (text or "").strip()
    if not raw:
        return None
    iso = parse_fd_date(raw)
    if iso:
        return iso
    try:
        return datetime.strptime(raw[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def build_omd_index(
    fetch: Callable[..., bytes | None],
    now: datetime,
    days: int,
    season: str,
    only: set[str] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Calendrier à venir d'open-matchday, par identifiant de championnat.

    Renvoie des affiches avec les noms **bruts** de la source : ils seront
    rapprochés du classement de football-data avant publication.
    """
    start = now.date()
    end = start + timedelta(days=max(0, days - 1))
    index: dict[str, list[dict[str, Any]]] = {}
    for league_id, slug in OMD_SLUGS.items():
        if only and league_id not in only:
            continue
        text = decode(http_get(fetch, f"{OMD_BASE}/{slug}/fixtures_{season}.csv"))
        if not text:
            continue
        rows = []
        for row in _csv_rows(text):
            home = _row_get(row, "home", "Home", "HomeTeam")
            away = _row_get(row, "away", "Away", "AwayTeam")
            day = parse_any_date(_row_get(row, "date", "Date"))
            if not home or not away or day is None or not start <= day <= end:
                continue
            time_text = _row_get(row, "time", "Time")
            if len(time_text) >= 5:
                kickoff, time_known = to_utc_iso(day, time_text, "UTC")
            else:
                kickoff, time_known = to_utc_iso(day, None, "UTC")
            if not kickoff:
                continue
            rows.append({"home": home, "away": away, "date": day.isoformat(),
                         "kickoff": kickoff, "timeKnown": time_known})
        if rows:
            index[league_id] = rows
    return index


SYNONYMS = {
    "utd": "united", "man": "manchester", "nottm": "nottingham", "sheff": "sheffield",
    "wed": "wednesday", "weds": "wednesday", "peterboro": "peterborough",
    "dag": "dagenham", "red": "redbridge", "ath": "athletic", "wand": "wanderers",
    "intl": "international", "st": "saint", "mt": "mount", "univ": "universidad",
}

GENERIC_TOKENS = {"fc", "afc", "cf", "sc", "ac", "as", "ss", "ssc", "us", "ud", "sd", "rc",
                  "cd", "club", "de", "do", "da", "the", "calcio", "1", "ii", "b"}


def _alias(name: str) -> str:
    """Normalisations courantes entre open-matchday et football-data."""
    text = norm_team(name)
    replacements = (
        ("queensparkrangers", "qpr"), ("miltonkeynesdons", "mkdons"),
        ("parissaintgermain", "psg"), ("parisstgermain", "psg"),
        ("bayernmunchen", "bayernmunich"), ("intermilan", "inter"),
        ("internazionale", "inter"), ("acmilan", "milan"),
        ("wolverhamptonwanderers", "wolves"), ("wolverhampton", "wolves"),
        ("tottenhamhotspur", "tottenham"), ("brightonhovealbion", "brighton"),
        ("westbromwichalbion", "westbrom"), ("huddersfieldtown", "huddersfield"),
        ("kobenhavn", "copenhagen"), ("lagalaxy", "losangelesgalaxy"),
        ("lafc", "losangelesfc"),
        ("parissg", "psg"), ("splisbon", "sportingcp"), ("sportinglisbon", "sportingcp"),
        ("municipal", "muni"),
    )
    for source, target in replacements:
        text = text.replace(source, target)
    return text


def _tokens(name: str) -> list[str]:
    """Jetons significatifs (sans mots génériques), abréviations développées."""
    tokens = []
    for word in _plain(name).split():
        if word in GENERIC_TOKENS:
            continue
        tokens.append(SYNONYMS.get(word, word))
    return tokens


def reconcile_team(name: str, table: list[dict[str, Any]]) -> str | None:
    """Retrouve le nom football-data correspondant à un nom open-matchday.

    Trois passes, de la plus stricte à la plus tolérante :
    1. nom normalisé identique (alias connus inclus) ;
    2. jetons significatifs inclus l'un dans l'autre (« Blackburn » ⊂ « Blackburn Rovers »),
       uniquement si un seul candidat correspond ;
    3. similarité de chaînes ≥ 0,88 sur un candidat unique.
    Aucun rapprochement approximatif n'est accepté s'il est ambigu.
    """
    if not name or not table:
        return None
    key = _alias(name)
    for row in table:
        if _alias(row["name"]) == key:
            return row["name"]

    name_tokens = set(_tokens(name))
    if name_tokens and max(len(token) for token in name_tokens) >= 4:
        subset_matches = []
        for row in table:
            row_tokens = set(_tokens(row["name"]))
            if not row_tokens:
                continue
            if name_tokens <= row_tokens or row_tokens <= name_tokens:
                subset_matches.append(row["name"])
        if len(subset_matches) == 1:
            return subset_matches[0]

    candidates = {_alias(row["name"]): row["name"] for row in table}
    close = difflib.get_close_matches(key, list(candidates), n=2, cutoff=0.88)
    if len(close) == 1:
        return candidates[close[0]]
    return None


def merge_fixtures(
    declared: list[dict[str, Any]],
    extra: list[dict[str, Any]],
    table: list[dict[str, Any]],
    label: str,
) -> list[dict[str, Any]]:
    """Ajoute des affiches d'une autre source après rapprochement des noms."""
    merged = list(declared)
    seen = {(norm_team(item["home"]), norm_team(item["away"]), item["date"]) for item in merged}
    for item in extra:
        home = reconcile_team(item["home"], table)
        away = reconcile_team(item["away"], table)
        if not home or not away:
            continue
        key = (norm_team(home), norm_team(away), item["date"])
        if key in seen:
            continue
        seen.add(key)
        merged.append({**item, "home": home, "away": away, "source": label})
    return merged


def split_results_fixtures(
    parsed: Iterable[dict[str, Any]],
    now: datetime,
    days: int,
    season_filter: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Sépare résultats joués et affiches à venir dans la fenêtre demandée."""
    start = now.date()
    end = start + timedelta(days=max(0, days - 1))
    results, fixtures = [], []
    for row in parsed:
        if season_filter and row.get("season") and row["season"] != season_filter:
            continue
        if row["homeGoals"] is None or row["awayGoals"] is None:
            day = date.fromisoformat(row["date"])
            if start <= day <= end and row.get("kickoff"):
                fixtures.append(row)
            continue
        results.append(row)
    return results, fixtures


# --------------------------------------------------------------------------- #
# Réseau                                                                       #
# --------------------------------------------------------------------------- #


def make_fetcher(timeout: int = TIMEOUT, retries: int = 1, pause: float = 1.0) -> Callable[[str, dict[str, str] | None], bytes | None]:
    def fetch(url: str, headers: dict[str, str] | None = None) -> bytes | None:
        last_error: Exception | None = None
        for attempt in range(retries + 1):
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
            try:
                with urllib.request.urlopen(request, timeout=timeout) as response:
                    return response.read()
            except (urllib.error.URLError, TimeoutError, OSError) as error:  # pragma: no cover - réseau
                last_error = error
                if attempt < retries:
                    time.sleep(pause * (attempt + 1))
        print(f"[WARN] {url} : {last_error}", file=sys.stderr)
        return None
    return fetch


def decode(raw: bytes | None) -> str | None:
    if raw is None:
        return None
    return raw.decode("utf-8-sig", errors="replace")


def http_get(fetch: Callable[..., bytes | None], url: str,
             headers: dict[str, str] | None = None) -> bytes | None:
    return fetch(url, headers) if headers else fetch(url)


# --------------------------------------------------------------------------- #
# Collecte football-data.co.uk                                                #
# --------------------------------------------------------------------------- #


def collect_fd_main(
    fetch: Callable[..., bytes | None],
    league: dict[str, str],
    now: datetime,
    days: int,
    seasons: int = HISTORY_SEASONS,
    fixtures_by_division: dict[str, list[dict[str, Any]]] | None = None,
    omd_fixtures: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    codes = fd_season_codes(season_start_year(now), seasons)
    all_results: list[dict[str, Any]] = []
    current: list[dict[str, Any]] = []
    loaded = 0
    for index, code in enumerate(codes):
        url = f"https://www.football-data.co.uk/mmz4281/{code}/{league['code']}.csv"
        text = decode(http_get(fetch, url))
        if not text:
            continue
        loaded += 1
        rows = parse_fd_rows(_csv_rows(text))
        if index == 0:
            current = rows
        all_results.extend(rows)
    if not loaded:
        return {"status": "error", "matches": [], "teamCount": 0, "season": None, "detail": "CSV inaccessible"}

    results, fixtures = split_results_fixtures(current, now, days)
    if not results:
        return {"status": "off-season", "matches": [], "teamCount": 0,
                "season": codes[0], "detail": "aucun résultat sur la saison en cours"}

    table = build_table(results)
    history = [r for r in all_results if r["homeGoals"] is not None and r["awayGoals"] is not None]

    # Affiches : calendrier officiel d'abord, puis lignes sans score des CSV.
    declared = list((fixtures_by_division or {}).get(league["code"], []))
    seen = {(norm_team(f["home"]), norm_team(f["away"]), f["date"]) for f in declared}
    for fixture in fixtures:
        key = (norm_team(fixture["home"]), norm_team(fixture["away"]), fixture["date"])
        if key in seen:
            continue
        declared.append(fixture)
        seen.add(key)
    fixtures = merge_fixtures(declared, omd_fixtures or [], table, "open-matchday")

    matches = []
    for fixture in fixtures:
        kickoff = fixture.get("kickoff")
        if not kickoff:
            continue
        provider = "football-data.co.uk+open-matchday" if fixture.get("source") == "open-matchday" else "football-data.co.uk"
        matches.append(make_match(
            league, fixture["home"], fixture["away"], kickoff, table, history,
            provider, fixture.get("timeKnown", False)
        ))
    status = "ok" if matches else "no-fixtures"
    return {
        "status": status, "matches": matches, "teamCount": len(table),
        "season": codes[0], "detail": f"{len(results)} résultats · {len(fixtures)} affiche(s)",
        "squad": build_squad(table, history),
    }


def collect_fd_new(
    fetch: Callable[..., bytes | None],
    league: dict[str, str],
    now: datetime,
    days: int,
    omd_fixtures: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    url = f"https://www.football-data.co.uk/new/{league['code']}.csv"
    text = decode(http_get(fetch, url))
    if not text:
        return {"status": "error", "matches": [], "teamCount": 0, "season": None, "detail": "CSV inaccessible"}
    raw_rows = _csv_rows(text)
    division = dominant_division(raw_rows)
    if division:
        raw_rows = [row for row in raw_rows if _row_get(row, "League", "Div") == division]
    parsed = parse_fd_rows(raw_rows)
    if not parsed:
        return {"status": "error", "matches": [], "teamCount": 0, "season": None, "detail": "CSV illisible"}

    seasons = sorted({row["season"] for row in parsed if row.get("season")})
    latest = seasons[-1] if seasons else None
    season_rows = [r for r in parsed if not latest or r.get("season") == latest]
    if not season_rows:
        season_rows = parsed
    # Une saison par année civile : on garde les 400 derniers jours de résultats.
    cutoff = (now.date() - timedelta(days=400)).isoformat()
    results = [r for r in season_rows if r["homeGoals"] is not None and r["awayGoals"] is not None and r["date"] >= cutoff]
    if not results:
        return {"status": "off-season", "matches": [], "teamCount": 0, "season": latest,
                "detail": "aucun résultat récent"}

    table = build_table(results)
    history = [r for r in parsed if r["homeGoals"] is not None and r["awayGoals"] is not None]
    _, fixtures = split_results_fixtures(season_rows, now, days)
    fixtures = merge_fixtures(fixtures, omd_fixtures or [], table, "open-matchday")
    matches = []
    for fixture in fixtures:
        if not fixture.get("kickoff"):
            continue
        provider = "football-data.co.uk+open-matchday" if fixture.get("source") == "open-matchday" else "football-data.co.uk"
        matches.append(make_match(
            league, fixture["home"], fixture["away"], fixture["kickoff"], table, results,
            provider, fixture.get("timeKnown", False)
        ))
    return {
        "status": "ok" if matches else "no-fixtures", "matches": matches,
        "teamCount": len(table), "season": latest,
        "detail": f"{len(results)} résultats · {len(fixtures)} affiche(s)"
                  + (f" · division « {division} »" if division else ""),
        "squad": build_squad(table, history),
    }


OMD_SEASON = "2627"


def collect_omd_league(
    fetch: Callable[..., bytes | None],
    league: dict[str, str],
    now: datetime,
    days: int,
    season: str = OMD_SEASON,
) -> dict[str, Any]:
    """Division anglaise basse : résultats + calendrier open-matchday (gratuit).

    open-matchday ne conserve que la saison en cours : le classement porte donc
    sur l'échantillon réellement disponible (indiqué dans `detail`) et le
    face-à-face est souvent trop court pour être évaluable — l'application le dit.
    """
    base = f"{OMD_BASE}/{league['slug']}"
    results_text = decode(http_get(fetch, f"{base}/results_{season}.csv"))
    fixtures_text = decode(http_get(fetch, f"{base}/fixtures_{season}.csv"))
    if not results_text:
        return {"status": "error", "matches": [], "teamCount": 0, "season": season,
                "detail": "résultats open-matchday indisponibles"}

    results = []
    for row in _csv_rows(results_text):
        home, away = _row_get(row, "home", "Home"), _row_get(row, "away", "Away")
        day = parse_any_date(_row_get(row, "date", "Date"))
        hg, ag = parse_int(_row_get(row, "ft_home", "FTHG")), parse_int(_row_get(row, "ft_away", "FTAG"))
        if not home or not away or day is None or hg is None or ag is None:
            continue
        kickoff, time_known = to_utc_iso(day, _row_get(row, "time", "Time"), "Europe/London")
        results.append({"date": day.isoformat(), "home": home, "away": away,
                        "homeGoals": hg, "awayGoals": ag, "kickoff": kickoff,
                        "timeKnown": time_known, "season": season})
    if not results:
        return {"status": "error", "matches": [], "teamCount": 0, "season": season,
                "detail": "aucun résultat exploitable"}

    table = build_table(results)
    start = now.date()
    end = start + timedelta(days=max(0, days - 1))
    window = []
    for row in _csv_rows(fixtures_text or ""):
        home, away = _row_get(row, "home", "Home"), _row_get(row, "away", "Away")
        day = parse_any_date(_row_get(row, "date", "Date"))
        if not home or not away or day is None or not start <= day <= end:
            continue
        kickoff, time_known = to_utc_iso(day, _row_get(row, "time", "Time"), "Europe/London")
        if not kickoff:
            continue
        window.append({"home": home, "away": away, "date": day.isoformat(),
                       "kickoff": kickoff, "timeKnown": time_known})

    matches = []
    for fixture in merge_fixtures([], window, table, "open-matchday"):
        if not fixture.get("kickoff"):
            continue
        matches.append(make_match(league, fixture["home"], fixture["away"], fixture["kickoff"],
                                  table, results, "open-matchday", fixture.get("timeKnown", False)))

    first = min(result["date"] for result in results)
    detail = (f"{len(results)} résultats depuis le {date.fromisoformat(first).strftime('%d/%m/%Y')}"
              f" · {len(matches)} affiche(s)")
    return {
        "status": "ok" if matches else "no-fixtures",
        "matches": matches, "teamCount": len(table), "season": season, "detail": detail,
        "squad": build_squad(table, results),
    }


def _csv_rows(text: str) -> list[dict[str, str]]:
    import csv
    import io
    reader = csv.DictReader(io.StringIO(text))
    return [{k: v for k, v in row.items() if k} for row in reader]


# --------------------------------------------------------------------------- #
# Collecte API-Football (optionnelle)                                         #
# --------------------------------------------------------------------------- #

API_BASE = "https://v3.football.api-sports.io/"


def api_get(fetch: Callable[..., bytes | None], key: str, path: str, params: dict[str, Any]) -> dict[str, Any] | None:
    query = urllib.parse.urlencode({k: v for k, v in params.items() if v not in (None, "")})
    url = f"{API_BASE}{path}?{query}"
    raw = http_get(fetch, url, {"x-apisports-key": key, "Accept": "application/json"})
    if raw is None:
        return None
    try:
        payload = json.loads(raw.decode("utf-8", errors="replace"))
    except json.JSONDecodeError:
        return None
    if payload.get("errors"):
        print(f"[WARN] API-Football {path} : {payload['errors']}", file=sys.stderr)
    return payload


def resolve_api_league(
    fetch: Callable[..., bytes | None],
    key: str,
    spec: dict[str, str],
    cache: dict[str, Any],
) -> dict[str, Any] | None:
    """Retrouve l'identifiant API d'un championnat (nom + pays), avec cache."""
    cached = cache.get(spec["id"])
    if isinstance(cached, dict) and cached.get("leagueId"):
        return cached
    payload = api_get(fetch, key, "leagues", {"search": spec["search"], "country": spec["country"]})
    if not payload:
        return None
    best = None
    for item in payload.get("response") or []:
        league = item.get("league") or {}
        country = item.get("country") or {}
        seasons = [entry.get("year") for entry in (item.get("seasons") or []) if entry.get("year")]
        if not league.get("id") or not seasons:
            continue
        if norm_team(country.get("name", "")) != norm_team(spec["country"]):
            continue
        candidate = {
            "leagueId": league["id"],
            "leagueName": league.get("name") or spec["name"],
            "country": country.get("name") or spec["country"],
            "seasons": sorted(seasons),
        }
        exact = norm_team(spec["search"]) == norm_team(league.get("name", ""))
        if best is None or exact:
            best = candidate
        if exact:
            break
    if best:
        cache[spec["id"]] = best
    return best


def api_standings(fetch, key: str, league_id: int, season: int) -> list[dict[str, Any]]:
    payload = api_get(fetch, key, "standings", {"league": league_id, "season": season})
    if not payload:
        return []
    blocks = payload.get("response") or []
    if not blocks:
        return []
    groups = (blocks[0].get("league") or {}).get("standings") or []
    rows: list[dict[str, Any]] = []
    for group in groups[:1]:
        for entry in group:
            rows.append({
                "rank": entry.get("rank"),
                "points": entry.get("points"),
                "played": (entry.get("all") or {}).get("played"),
                "won": (entry.get("all") or {}).get("win"),
                "drawn": (entry.get("all") or {}).get("draw"),
                "lost": (entry.get("all") or {}).get("lose"),
                "gf": (entry.get("all") or {}).get("goals", {}).get("for"),
                "ga": (entry.get("all") or {}).get("goals", {}).get("against"),
                "teamId": (entry.get("team") or {}).get("id"),
                "name": (entry.get("team") or {}).get("name"),
            })
    return rows


def api_side(table: list[dict[str, Any]], team_id: int | None, name: str | None) -> dict[str, Any] | None:
    for entry in table:
        if team_id is not None and entry.get("teamId") == team_id:
            return {k: entry.get(k) for k in ("rank", "points", "played", "won", "drawn", "lost", "gf", "ga")}
    if name:
        key = norm_team(name)
        for entry in table:
            if norm_team(entry.get("name", "")) == key:
                return {k: entry.get(k) for k in ("rank", "points", "played", "won", "drawn", "lost", "gf", "ga")}
    return None


def api_h2h(fetch, key: str, home_id: int, away_id: int, cache: dict[str, Any], last: int = 10) -> list[dict[str, Any]]:
    pair = "-".join(str(x) for x in sorted((home_id, away_id)))
    if pair in cache:
        return cache[pair]
    payload = api_get(fetch, key, "fixtures/headtohead", {"h2h": f"{home_id}-{away_id}", "last": last})
    meetings: list[dict[str, Any]] = []
    for item in (payload or {}).get("response") or []:
        fixture = item.get("fixture") or {}
        teams = item.get("teams") or {}
        goals = item.get("goals") or {}
        home_goals, away_goals = goals.get("home"), goals.get("away")
        if home_goals is None or away_goals is None:
            continue
        meetings.append({
            "date": (fixture.get("date") or "")[:10],
            "homeId": norm_team((teams.get("home") or {}).get("name", "")),
            "awayId": norm_team((teams.get("away") or {}).get("name", "")),
            "homeGoals": home_goals,
            "awayGoals": away_goals,
        })
    meetings.sort(key=lambda m: m.get("date") or "", reverse=True)
    cache[pair] = meetings[:last]
    return cache[pair]


def collect_api_league(
    fetch, key: str, spec: dict[str, str], now: datetime, days: int,
    league_cache: dict[str, Any], h2h_cache: dict[str, Any], calls: list[int], max_calls: int,
) -> dict[str, Any]:
    resolved = resolve_api_league(fetch, key, spec, league_cache)
    if not resolved:
        return {"status": "error", "matches": [], "teamCount": 0, "season": None,
                "detail": "championnat introuvable dans API-Football"}
    league_id = resolved["leagueId"]
    league = {
        "id": spec["id"], "name": spec["name"], "country": spec["label"],
        "confederation": spec.get("confederation", "CONMEBOL"),
        "tier": spec.get("tier", "D1"),
    }
    start = now.date()
    end = start + timedelta(days=max(0, days - 1))
    # Saisons candidates : année civile (Brésil, Japon…) puis année de départ (Europe).
    candidates = [year for year in (now.year, now.year - 1) if year in resolved["seasons"]]
    if not candidates:
        candidates = [max(resolved["seasons"])]
    fixtures, api_season, payload = [], candidates[0], None
    for candidate in candidates:
        payload = api_get(fetch, key, "fixtures", {
            "league": league_id, "season": candidate,
            "from": start.isoformat(), "to": end.isoformat(), "timezone": "UTC",
        })
        calls[0] += 1
        if payload is None:
            break
        fixtures = payload.get("response") or []
        api_season = candidate
        if fixtures:
            break
    if payload is None:
        return {"status": "error", "matches": [], "teamCount": 0, "season": api_season,
                "detail": "API-Football indisponible", "apiLeagueId": league_id}
    if not fixtures:
        return {"status": "no-fixtures", "matches": [], "teamCount": 0, "season": api_season,
                "detail": "aucune affiche dans la fenêtre", "apiLeagueId": league_id}

    table = api_standings(fetch, key, league_id, api_season)
    calls[0] += 1
    matches = []
    for item in fixtures:
        if calls[0] >= max_calls:
            print(f"[WARN] plafond d'appels API atteint ({max_calls})", file=sys.stderr)
            break
        fixture = item.get("fixture") or {}
        teams = item.get("teams") or {}
        home, away = teams.get("home") or {}, teams.get("away") or {}
        if not home.get("id") or not away.get("id") or not fixture.get("date"):
            continue
        meetings = api_h2h(fetch, key, home["id"], away["id"], h2h_cache)
        calls[0] += 1
        kickoff = fixture["date"].replace("+00:00", "Z")
        if kickoff.endswith("Z") is False:
            kickoff = kickoff + "Z" if "T" in kickoff else kickoff
        matches.append({
            "id": f"{league['id']}:{norm_team(home.get('name'))}-{norm_team(away.get('name'))}:{kickoff[:10]}",
            "kickoff": kickoff,
            "timeKnown": True,
            "league": league,
            "home": {"id": norm_team(home.get("name", "")), "name": home.get("name", "")},
            "away": {"id": norm_team(away.get("name", "")), "name": away.get("name", "")},
            "standings": {
                "home": api_side(table, home.get("id"), home.get("name")),
                "away": api_side(table, away.get("id"), away.get("name")),
            },
            "h2h": {"meetings": meetings},
            "provider": "api-football",
            "simulated": False,
        })
    return {
        "status": "ok" if matches else "no-fixtures", "matches": matches,
        "teamCount": len(table), "season": api_season, "apiLeagueId": league_id,
        "detail": f"{len(matches)} affiche(s) · {len(table)} équipes classées",
    }


# --------------------------------------------------------------------------- #
# Orchestration                                                               #
# --------------------------------------------------------------------------- #


def coverage_entry(league: dict[str, str], provider: str, result: dict[str, Any]) -> dict[str, Any]:
    status = result.get("status", "error")
    return {
        "id": league["id"],
        "name": league["name"],
        "country": league.get("label") or league.get("country"),
        "confederation": league.get("confederation") or "UEFA",
        "tier": league.get("tier", "D1"),
        "provider": provider,
        "status": status,
        "statusLabel": STATUS_LABELS.get(status, status),
        "detail": result.get("detail") or "",
        "matches": len(result.get("matches") or []),
        "teamCount": result.get("teamCount") or 0,
        "season": result.get("season"),
        "signalCapable": status == "ok",
        **({"squad": result["squad"]} if result.get("squad") else {}),
    }


def collect(
    now: datetime | None = None,
    days: int = 2,
    api_key: str | None = None,
    fetch: Callable[..., bytes | None] | None = None,
    max_api_calls: int = 80,
    only: set[str] | None = None,
    pause: Callable[[float], None] = time.sleep,
    seasons: int = HISTORY_SEASONS,
) -> dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    fetch = fetch or make_fetcher()
    warnings: list[str] = []

    leagues: list[dict[str, Any]] = []
    matches: list[dict[str, Any]] = []

    season_code = f"{season_start_year(now) % 100:02d}{(season_start_year(now) + 1) % 100:02d}"
    omd_index = build_omd_index(fetch, now, days, season_code, only)
    omd_total = sum(len(rows) for rows in omd_index.values())
    if omd_total:
        print(f"  calendrier open-matchday : {len(omd_index)} championnat(s) · {omd_total} affiche(s)")
    else:
        warnings.append(
            "Calendrier open-matchday indisponible : seules les affiches du calendrier "
            "football-data.co.uk sont proposées."
        )

    fixtures_by_division = build_fixture_index(fetch, now, days)
    calendar_total = sum(len(rows) for rows in fixtures_by_division.values())
    if fixtures_by_division:
        print(f"  calendrier football-data : {len(fixtures_by_division)} division(s) · "
              f"{calendar_total} affiche(s) sur la fenêtre")
        print("   " + ", ".join(f"{div}:{len(rows)}" for div, rows in sorted(fixtures_by_division.items())))
    if not fixtures_by_division:
        warnings.append(
            "Calendrier football-data.co.uk (fixtures.csv) indisponible : seules les lignes sans score "
            "des CSV de saison alimentent les affiches à venir."
        )

    def collect_safely(league: dict[str, str], provider: str, runner: Callable[[], dict[str, Any]]) -> None:
        """Une division qui échoue ne doit pas emporter toute la collecte."""
        try:
            result = runner()
        except Exception as error:  # pragma: no cover - dépend de la source
            message = f"{type(error).__name__} : {error}"
            print(f"[ERREUR] {provider} · {league['id']} : {message}", file=sys.stderr)
            warnings.append(f"{league['name']} ({league['id']}) : {message}")
            result = {"status": "error", "detail": message, "matches": []}
        leagues.append(coverage_entry(league, provider, result))
        matches.extend(result.get("matches") or [])
        pause(0.05)

    for league in FD_MAIN_LEAGUES:
        if only and league["id"] not in only:
            continue
        collect_safely(league, "football-data.co.uk", lambda league=league: collect_fd_main(
            fetch, league, now, days, seasons=seasons,
            fixtures_by_division=fixtures_by_division,
            omd_fixtures=omd_index.get(league["id"])))

    for league in FD_NEW_LEAGUES:
        if only and league["id"] not in only:
            continue
        collect_safely(league, "football-data.co.uk", lambda league=league: collect_fd_new(
            fetch, league, now, days, omd_fixtures=omd_index.get(league["id"])))

    for league in OMD_LEAGUES:
        if only and league["id"] not in only:
            continue
        collect_safely(league, "open-matchday", lambda league=league: collect_omd_league(
            fetch, league, now, days))

    api_requested = [l for l in API_LEAGUES if not only or l["id"] in only]
    if api_key:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache_path = CACHE_DIR / "api-leagues.json"
        try:
            league_cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.is_file() else {}
        except json.JSONDecodeError:
            league_cache = {}
        h2h_cache: dict[str, Any] = {}
        calls = [0]
        for spec in api_requested:
            if calls[0] >= max_api_calls:
                warnings.append("Plafond d'appels API-Football atteint : certaines ligues ne sont pas actualisées.")
                reused = league_cache.get(spec["id"])
                leagues.append(coverage_entry(
                    {**spec, "country": spec["label"]},
                    "api-football",
                    {"status": "error", "detail": "non actualisé (plafond d'appels)",
                     "season": (reused or {}).get("season")},
                ))
                continue
            result = collect_api_league(fetch, api_key, spec, now, days, league_cache, h2h_cache, calls, max_api_calls)
            leagues.append(coverage_entry({**spec, "country": spec["label"]}, "api-football", result))
            matches.extend(result["matches"])
        cache_path.write_text(json.dumps(league_cache, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    else:
        for spec in api_requested:
            leagues.append(coverage_entry(
                {**spec, "country": spec["label"]},
                "api-football",
                {"status": "missing-key", "detail": "renseigner le secret API_FOOTBALL_KEY"},
            ))
        warnings.append(
            "Afrique et plusieurs championnats d'Asie nécessitent API_FOOTBALL_KEY : "
            "sans clé, ces ligues restent listées « clé API absente » et aucune affiche n'est publiée pour elles."
        )

    matches.sort(key=lambda m: (m["kickoff"], m["league"]["id"], m["home"]["name"]))
    status = "ok" if matches else "empty"
    providers = [{
        "id": "football-data.co.uk",
        "name": "football-data.co.uk",
        "url": "https://www.football-data.co.uk/",
        "status": "ok" if any(l["provider"] == "football-data.co.uk" and l["status"] in ("ok", "no-fixtures", "off-season") for l in leagues) else "error",
    }]
    if any(l["provider"] == "open-matchday" and l["status"] in ("ok", "no-fixtures") for l in leagues):
        providers.append({
            "id": "open-matchday",
            "name": "open-matchday (GitHub)",
            "url": "https://github.com/oladeeayo/open-matchday",
            "status": "ok",
        })
        warnings.append(
            "National League North/South et divisions Isthmian, Northern Premier et Southern "
            "proviennent d'open-matchday : seuls les résultats de la saison en cours y figurent, "
            "donc les classements portent sur l'échantillon couvert et le face-à-face est souvent "
            "trop court (moins de 4 confrontations) pour être évaluable."
        )
    if api_key:
        providers.append({
            "id": "api-football",
            "name": "API-Football / API-Sports",
            "url": "https://www.api-football.com/",
            "status": "ok" if any(l["provider"] == "api-football" and l["status"] != "error" for l in leagues) else "error",
        })

    snapshot = {
        "schemaVersion": SCHEMA_VERSION,
        "mode": "live",
        "diagnostics": {
            "calendar": {
                "total": calendar_total,
                "divisions": {div: len(rows) for div, rows in sorted(fixtures_by_division.items())},
            },
            "openMatchday": {
                "total": omd_total,
                "leagues": {league_id: len(rows) for league_id, rows in sorted(omd_index.items())},
            },
        },
        "status": status,
        "updatedAt": now.replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "window": {"days": days, "from": now.date().isoformat(), "to": (now.date() + timedelta(days=days - 1)).isoformat()},
        "criteriaDefaults": SIGNAL_CRITERIA,
        "providers": providers,
        "leagues": leagues,
        "matches": matches,
        "warnings": warnings,
    }
    return validate_snapshot(snapshot)


def validate_snapshot(snapshot: dict[str, Any]) -> dict[str, Any]:
    """Refuse de publier des données incohérentes ou inventées comme réelles."""
    if snapshot.get("schemaVersion") != SCHEMA_VERSION:
        raise ValueError("version de schéma inattendue")
    mode = snapshot.get("mode")
    if mode not in ("live", "demo"):
        raise ValueError("mode inconnu")
    for league in snapshot.get("leagues") or []:
        squad = league.get("squad")
        if not squad:
            continue
        teams = squad.get("teams") or []
        if len(teams) < 2:
            raise ValueError(f"squad incomplète pour {league.get('id')}")
        for pair in squad.get("pairs") or []:
            if (not isinstance(pair, list) or len(pair) < 7
                    or not 0 <= int(pair[0]) < len(teams) or not 0 <= int(pair[1]) < len(teams)
                    or int(pair[0]) >= int(pair[1])):
                raise ValueError(f"paire invalide dans {league.get('id')}")
    for match in snapshot.get("matches") or []:
        if not match.get("kickoff") or not match.get("home", {}).get("name") or not match.get("away", {}).get("name"):
            raise ValueError("affiche incomplète")
        if mode == "live" and match.get("simulated") is not False:
            raise ValueError("une simulation ne peut pas être publiée comme un match réel")
        if mode == "demo" and match.get("simulated") is not True:
            raise ValueError("une démonstration doit être marquée comme simulée")
        if len(match.get("h2h", {}).get("meetings") or []) > 12:
            raise ValueError("trop de confrontations pour une affiche")
    # Les avertissements peuvent citer le NOM d'une variable d'environnement :
    # seules les données doivent être inspectées.
    payload = {k: v for k, v in snapshot.items() if k != "warnings"}
    blob = json.dumps(payload, ensure_ascii=False)
    for needle in ("x-apisports-key", "apiKey", "api_key=", "FOOTBALL_DATA_TOKEN="):
        if needle in blob:
            raise ValueError("une clé semble présente dans l'instantané")
    return snapshot


def snapshot_for_demo(snapshot: dict[str, Any]) -> dict[str, Any]:
    return validate_snapshot({**snapshot, "mode": "demo"})


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--days", type=int, default=7,
                        help="nombre de jours collectés à partir d'aujourd'hui (défaut 7)")
    parser.add_argument("--date", help="jour de départ AAAA-MM-JJ (défaut : aujourd'hui UTC)")
    parser.add_argument("--leagues", help="liste d'identifiants séparés par des virgules (filtre)")
    parser.add_argument("--max-api-calls", type=int, default=80)
    parser.add_argument("--seasons", type=int, default=HISTORY_SEASONS,
                        help=f"profondeur d'historique en saisons (défaut {HISTORY_SEASONS})")
    parser.add_argument("--require-data", action="store_true", help="code de sortie 1 si aucune affiche collectée")
    parser.add_argument("--dry-run", action="store_true", help="affiche le résumé sans écrire")
    options = parser.parse_args(argv)

    now = datetime.now(timezone.utc)
    if options.date:
        try:
            start = date.fromisoformat(options.date)
        except ValueError:
            parser.error("--date doit être AAAA-MM-JJ")
        now = datetime(start.year, start.month, start.day, 6, 0, tzinfo=timezone.utc)
    if options.days < 1 or options.days > 14:
        parser.error("--days doit être entre 1 et 14")
    if options.seasons < 1 or options.seasons > 20:
        parser.error("--seasons doit être entre 1 et 20")

    api_key = (os.environ.get("API_FOOTBALL_KEY") or "").strip() or None
    only = {x.strip() for x in (options.leagues or "").split(",") if x.strip()} or None

    snapshot = collect(now=now, days=options.days, api_key=api_key,
                       max_api_calls=options.max_api_calls, only=only,
                       seasons=max(1, options.seasons))

    counting: dict[str, int] = {}
    for match in snapshot["matches"]:
        key = match["kickoff"][:10]
        counting[key] = counting.get(key, 0) + 1
    print(f"DominaRadar — {len(snapshot['matches'])} affiche(s) · {len(snapshot['leagues'])} championnat(s) "
          f"· fenêtre {snapshot['window']['from']} → {snapshot['window']['to']}")
    for day, count in sorted(counting.items()):
        print(f"  {day} : {count} affiche(s)")
    by_status: dict[str, int] = {}
    for league in snapshot["leagues"]:
        by_status[league["status"]] = by_status.get(league["status"], 0) + 1
    print("  statuts : " + ", ".join(f"{STATUS_LABELS.get(k, k)} {v}" for k, v in sorted(by_status.items())))
    for warning in snapshot["warnings"]:
        print(f"  [WARN] {warning}")

    if options.require_data and not snapshot["matches"]:
        print("[ERREUR] aucune affiche collectée — instantané non publié.", file=sys.stderr)
        return 1
    if not options.dry_run:
        options.out.parent.mkdir(parents=True, exist_ok=True)
        options.out.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"  écrit : {options.out} ({options.out.stat().st_size / 1024:.1f} Ko)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
