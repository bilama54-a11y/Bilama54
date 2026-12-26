// Collecte et normalisation des données NBA (ESPN) et Euroligue (API officielle).
// Tourne dans le navigateur de l'utilisateur, sans clé. Sources non officielles/undocumented :
// le format peut changer, d'où la normalisation défensive (champs optionnels, replis).

export const SOURCES = {
  NBA: {
    id: 'NBA',
    name: 'NBA',
    teams: 30,
    source: 'ESPN (classement + calendrier, domicile/extérieur)',
    standingsUrl: 'https://site.api.espn.com/apis/v2/sports/basketball/nba/standings',
    scheduleUrl: (id) => `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${id}/schedule`,
  },
  EUROLEAGUE: {
    id: 'EUROLEAGUE',
    name: 'Euroligue',
    teams: 20,
    source: 'Euroligue officielle (classement de saison, sans séparation domicile/extérieur)',
    maxRounds: 38,
    baseUrl: 'https://api-live.euroleague.net/v3/competitions/E',
  },
};

export const CONCURRENCY = 6;

/** Saison Euroligue (ex. 2026 pour 2026-27) : la saison commence en juillet. */
export function euroSeasonYear(date) {
  const y = date.getUTCFullYear();
  return date.getUTCMonth() >= 6 ? y : y - 1;
}

async function getJson(fetchFn, url) {
  const res = await fetchFn(url, { cache: 'no-store', signal: AbortSignal.timeout?.(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Parse le classement ESPN (conférences imbriquées). */
export function parseEspnStandings(json) {
  const teams = [];
  const walk = (node) => {
    for (const e of node?.standings?.entries || []) {
      const stat = (name) => num((e.stats || []).find((s) => s.name === name)?.value);
      const wins = stat('wins');
      const losses = stat('losses');
      const gp = wins != null && losses != null ? wins + losses : null;
      const pf = stat('pointsFor');
      const pa = stat('pointsAgainst');
      teams.push({
        id: String(e.team?.id),
        name: e.team?.displayName || e.team?.shortDisplayName || e.team?.abbreviation,
        abbr: e.team?.abbreviation || '',
        gp,
        ppg: stat('avgPointsFor') ?? (gp && pf != null ? pf / gp : null),
        oppg: stat('avgPointsAgainst') ?? (gp && pa != null ? pa / gp : null),
      });
    }
    for (const c of node?.children || []) walk(c);
  };
  walk(json);
  return teams;
}

const scoreOf = (c) => num(c?.score) ?? num(c?.score?.value);

/** Extrait les matchs terminés d'une équipe depuis le calendrier ESPN. */
export function parseEspnSchedule(json, teamId) {
  const games = [];
  for (const ev of json?.events || []) {
    const comp = ev.competitions?.[0];
    if (!comp) continue;
    const me = comp.competitors?.find((c) => String(c.team?.id) === String(teamId));
    const opp = comp.competitors?.find((c) => c !== me);
    if (!me || !opp) continue;
    const completed = (comp.status ?? ev.status)?.type?.completed ?? typeof me.winner === 'boolean';
    const pf = scoreOf(me);
    const pa = scoreOf(opp);
    if (!completed || pf == null || pa == null) continue;
    games.push({ home: me.homeAway === 'home', pf, pa });
  }
  return games;
}

/** Moyennes domicile / extérieur à partir des matchs terminés. */
export function splitFromGames(games) {
  const avg = (list, k) => (list.length ? list.reduce((s, g) => s + g[k], 0) / list.length : null);
  const home = games.filter((g) => g.home);
  const away = games.filter((g) => !g.home);
  return {
    homePf: avg(home, 'pf'), homePa: avg(home, 'pa'), homeGp: home.length,
    awayPf: avg(away, 'pf'), awayPa: avg(away, 'pa'), awayGp: away.length,
  };
}

/** Parse le classement officiel Euroligue (basicstandings d'une journée). */
export function parseEuroleagueStandings(json) {
  return (json?.teams || []).map((t) => {
    const gp = num(t.gamesPlayed);
    const pf = num(t.pointsFor);
    const pa = num(t.pointsAgainst);
    return {
      id: String(t.club?.code),
      name: t.club?.abbreviatedName || t.club?.name || t.club?.code,
      abbr: t.club?.tvCode || t.club?.code || '',
      gp,
      ppg: gp && pf != null ? pf / gp : null,
      oppg: gp && pa != null ? pa / gp : null,
    };
  });
}

/** Ajoute les rangs : 1 = meilleure attaque (points marqués les plus élevés), 1 = meilleure défense. */
export function rankTeams(teams) {
  const byPf = teams.filter((t) => t.ppg != null).sort((a, b) => b.ppg - a.ppg);
  const byPa = teams.filter((t) => t.oppg != null).sort((a, b) => a.oppg - b.oppg);
  return teams.map((t) => {
    const pIdx = byPf.indexOf(t);
    const aIdx = byPa.indexOf(t);
    return { ...t, rankPf: pIdx >= 0 ? pIdx + 1 : null, rankPa: aIdx >= 0 ? aIdx + 1 : null };
  });
}

/** C = total moyen d'un match = 2 × moyenne des points marqués par équipe. */
export function leagueAverage(teams) {
  const vals = teams.map((t) => t.ppg).filter((v) => v != null);
  if (!vals.length) return null;
  return 2 * (vals.reduce((s, v) => s + v, 0) / vals.length);
}

/**
 * Construit les 8 valeurs du modèle pour une opposition choisie.
 * splitA : 'domicile' | 'saison' (A reçoit) ; splitB : 'extérieur' | 'saison' (B se déplace).
 */
export function buildMatchup(league, idA, idB, { splitA = 'domicile', splitB = 'extérieur' } = {}) {
  const A = league.teams.find((t) => t.id === String(idA));
  const B = league.teams.find((t) => t.id === String(idB));
  if (!A || !B) throw new Error('Équipe introuvable');
  if (A.id === B.id) throw new Error('Choisissez deux équipes différentes');
  const notes = [];
  const pick = (team, wanted, pfKey, paKey) => {
    if (wanted !== 'saison' && team[pfKey] != null && team[paKey] != null) {
      return { pf: team[pfKey], pa: team[paKey], used: wanted };
    }
    if (wanted !== 'saison') notes.push(`${team.name} : moyenne « ${wanted} » indisponible, moyenne saison utilisée.`);
    return { pf: team.ppg, pa: team.oppg, used: 'saison' };
  };
  const a = pick(A, splitA, 'homePf', 'homePa');
  const b = pick(B, splitB, 'awayPf', 'awayPa');
  return {
    Am: a.pf, Ae: a.pa, Bm: b.pf, Be: b.pa,
    xp: A.rankPf, xm: A.rankPa, yp: B.rankPf, ym: B.rankPa,
    c: league.c,
    labels: { A: `${A.name} (${a.used})`, B: `${B.name} (${b.used})` },
    notes,
  };
}

/** Charge une ligue complète et renvoie des équipes normalisées et classées. */
export async function loadLeague(leagueId, fetchFn = fetch, { cachedRound, now = new Date() } = {}) {
  if (leagueId === 'NBA') return loadNba(fetchFn, now);
  if (leagueId === 'EUROLEAGUE') return loadEuroleague(fetchFn, now, cachedRound);
  throw new Error('Ligue inconnue');
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

async function loadNba(fetchFn, now) {
  const standings = await getJson(fetchFn, SOURCES.NBA.standingsUrl);
  const base = parseEspnStandings(standings);
  if (base.length < 2) throw new Error('classement ESPN vide ou modifié');
  const splits = await mapLimit(base, CONCURRENCY, async (t) => {
    try {
      const json = await getJson(fetchFn, SOURCES.NBA.scheduleUrl(t.id));
      return splitFromGames(parseEspnSchedule(json, t.id));
    } catch {
      return null;
    }
  });
  const teams = rankTeams(base.map((t, i) => ({ ...t, ...(splits[i] || {}) })));
  return {
    league: 'NBA',
    teams,
    c: leagueAverage(teams),
    fetchedAt: now.toISOString(),
    source: SOURCES.NBA.source,
    splitsAvailable: splits.filter(Boolean).length,
  };
}

async function fetchRound(fetchFn, season, round) {
  const json = await getJson(fetchFn, `${SOURCES.EUROLEAGUE.baseUrl}/seasons/E${season}/rounds/${round}/basicstandings`);
  return parseEuroleagueStandings(json);
}

async function loadEuroleague(fetchFn, now, cachedRound) {
  const season = euroSeasonYear(now);
  // Trouve la dernière journée jouée : on part de la journée en cache si elle existe, sinon de 1.
  let best = null;
  let round = Math.max(1, cachedRound || 1);
  for (; round <= SOURCES.EUROLEAGUE.maxRounds; round++) {
    let teams = null;
    try { teams = await fetchRound(fetchFn, season, round); } catch { teams = null; }
    const played = (teams || []).reduce((s, t) => s + (t.gp || 0), 0);
    if (!played) break;
    best = { round, teams };
  }
  if (!best) {
    // Repli : si le cache pointait trop loin, on recherche depuis la journée 1.
    if (cachedRound && cachedRound > 1) return loadEuroleague(fetchFn, now, 1);
    throw new Error('aucune journée Euroligue disponible');
  }
  const teams = rankTeams(best.teams);
  return {
    league: 'EUROLEAGUE',
    teams,
    c: leagueAverage(teams),
    fetchedAt: now.toISOString(),
    source: SOURCES.EUROLEAGUE.source,
    season,
    round: best.round,
    splitsAvailable: 0,
  };
}
