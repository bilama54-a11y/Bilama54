/* Moteur « DominaRadar » — domination H2H + écart au classement.
   Modèle 100 % déterministe, sans probabilité inventée : chaque verdict est
   recalculé à partir des rencontres directes et du classement fournis.

   Deux conditions, toutes les deux obligatoires :
   1) FACE-À-FACE — l'écart de victoires entre A et B est ≥ h2hGapMin (4 par défaut)
      et l'équipe qui domine compte ≥ recentWinsMin victoires (2 par défaut)
      dans les recentWindow dernières confrontations (5 par défaut).
   2) CLASSEMENT — l'écart de points entre A et B est ≥ pointsGapMin (10 par défaut),
      les deux équipes ayant joué ≥ minPlayed matchs (5 par défaut).

   Si les deux conditions sont validées ET désignent la même équipe, le signal est
   « victoire ou match nul » (1X si elle reçoit, X2 si elle se déplace).
   Si les deux conditions désignent deux équipes différentes → CONFLIT : aucun pari.
   Aucun score de confiance ne rend un match conforme : le score sert seulement à trier.

   Aucune garantie de gain. Modèle descriptif, non calibré. */

export const CRITERIA_DEFAULT = Object.freeze({
  h2hGapMin: 4,
  recentWindow: 5,
  recentWinsMin: 2,
  minMeetings: 4,
  pointsGapMin: 10,
  minPlayed: 5
});

export const CRITERIA_BOUNDS = Object.freeze({
  h2hGapMin: { min: 1, max: 15 },
  recentWindow: { min: 1, max: 12 },
  recentWinsMin: { min: 1, max: 10 },
  minMeetings: { min: 2, max: 20 },
  pointsGapMin: { min: 1, max: 40 },
  minPlayed: { min: 0, max: 30 }
});

/** Paramètres nettoyés : entiers, bornés, jamais NaN. */
export function normalizeCriteria(input = {}) {
  const out = { ...CRITERIA_DEFAULT };
  for (const key of Object.keys(CRITERIA_DEFAULT)) {
    const bounds = CRITERIA_BOUNDS[key];
    const raw = Number(input[key]);
    const value = Number.isFinite(raw) ? Math.round(raw) : CRITERIA_DEFAULT[key];
    out[key] = Math.min(bounds.max, Math.max(bounds.min, value));
  }
  // Une fenêtre de forme incohérente (fenêtre < victoires exigées) est refusée.
  if (out.recentWinsMin > out.recentWindow) out.recentWinsMin = out.recentWindow;
  if (out.minMeetings < 2) out.minMeetings = 2;
  return out;
}

export function slug(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/** Date locale (AAAA-MM-JJ) d'un instant ISO, décalage en minutes (UTC+0 = 0). */
export function dayKeyOf(iso, tzOffsetMinutes = 0) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const shifted = new Date(time + (Number(tzOffsetMinutes) || 0) * 60000);
  return shifted.toISOString().slice(0, 10);
}

export function shiftDayKey(dayKey, delta) {
  const time = Date.parse(`${dayKey}T12:00:00Z`);
  if (!Number.isFinite(time)) return dayKey;
  return new Date(time + delta * 86400000).toISOString().slice(0, 10);
}

/** Rencontres triées de la plus récente à la plus ancienne. */
export function sortedMeetings(match) {
  const list = Array.isArray(match?.h2h?.meetings) ? match.h2h.meetings : [];
  return list
    .filter(m => m && Number.isFinite(Number(m.homeGoals)) && Number.isFinite(Number(m.awayGoals)))
    .slice()
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
}

/** Issue d'une rencontre du point de vue des deux équipes de l'affiche. */
function meetingOutcome(meeting, homeId, awayId) {
  const mh = slug(meeting.homeId ?? meeting.home);
  const ma = slug(meeting.awayId ?? meeting.away);
  const hg = Number(meeting.homeGoals);
  const ag = Number(meeting.awayGoals);
  if (![hg, ag].every(Number.isFinite)) return 'unknown';
  if (mh === homeId && ma === awayId) return hg > ag ? 'home' : hg < ag ? 'away' : 'draw';
  if (mh === awayId && ma === homeId) return ag > hg ? 'home' : ag < hg ? 'away' : 'draw';
  return 'unknown';
}

/** Bilan commun à partir d'une liste d'issues, la plus récente en tête. */
function summarizeOutcomes(outcomes, c) {
  const list = Array.isArray(outcomes) ? outcomes : [];
  let winsHome = 0;
  let winsAway = 0;
  let draws = 0;
  for (const outcome of list) {
    if (outcome.side === 'home') winsHome += 1;
    else if (outcome.side === 'away') winsAway += 1;
    else if (outcome.side === 'draw') draws += 1;
  }

  const recent = list.slice(0, c.recentWindow);
  let recentWinsHome = 0;
  let recentWinsAway = 0;
  for (const outcome of recent) {
    if (outcome.side === 'home') recentWinsHome += 1;
    else if (outcome.side === 'away') recentWinsAway += 1;
  }

  const gap = Math.abs(winsHome - winsAway);
  const dominantSide = winsHome > winsAway ? 'home' : winsAway > winsHome ? 'away' : null;
  const recentWinsDominant = dominantSide === 'home' ? recentWinsHome : dominantSide === 'away' ? recentWinsAway : 0;

  const missing = [];
  if (!list.length) missing.push('aucune confrontation directe');
  else if (list.length < c.minMeetings) missing.push(`moins de ${c.minMeetings} confrontations`);
  if (dominantSide && gap < c.h2hGapMin) missing.push(`écart de victoires ${gap} < ${c.h2hGapMin}`);
  if (dominantSide && recentWinsDominant < c.recentWinsMin) {
    missing.push(`${recentWinsDominant} victoire(s) sur les ${recent.length} dernières < ${c.recentWinsMin}`);
  }
  if (!dominantSide && list.length) missing.push('aucune équipe ne domine');

  const ok = list.length >= c.minMeetings && dominantSide !== null &&
    gap >= c.h2hGapMin && recentWinsDominant >= c.recentWinsMin;

  return {
    available: list.length > 0,
    evaluated: list.length >= c.minMeetings,
    total: list.length,
    winsHome,
    winsAway,
    draws,
    gap,
    dominantSide,
    recent: {
      window: c.recentWindow,
      played: recent.length,
      winsHome: recentWinsHome,
      winsAway: recentWinsAway,
      winsDominant: recentWinsDominant
    },
    ok,
    missing
  };
}

/** Bilan du face-à-face, du point de vue de l'équipe à domicile de l'affiche. */
export function h2hStats(match, criteria = CRITERIA_DEFAULT) {
  const c = normalizeCriteria(criteria);
  const homeId = slug(match?.home?.id ?? match?.home?.name);
  const awayId = slug(match?.away?.id ?? match?.away?.name);
  const outcomes = sortedMeetings(match)
    .map(meeting => ({ side: meetingOutcome(meeting, homeId, awayId), date: meeting.date }))
    .filter(outcome => outcome.side !== 'unknown');
  return summarizeOutcomes(outcomes, c);
}

/**
 * Bilan à partir d'un résumé publié (classe + paires), sans liste de rencontres :
 * `{ winsHome, winsAway, draws, recent: ['H','D','A',…], lastDate }`,
 * les lettres étant vues du côté de l'équipe à domicile de l'affiche.
 */
export function h2hFromSummary(summary = {}, criteria = CRITERIA_DEFAULT) {
  const c = normalizeCriteria(criteria);
  const winsHome = Math.max(0, Math.round(Number(summary.winsHome) || 0));
  const winsAway = Math.max(0, Math.round(Number(summary.winsAway) || 0));
  const draws = Math.max(0, Math.round(Number(summary.draws) || 0));
  const letters = (Array.isArray(summary.recent) ? summary.recent : [])
    .map(letter => String(letter || '').toUpperCase())
    .slice(0, c.recentWindow);

  const toSide = letter => (letter === 'H' ? 'home' : letter === 'A' ? 'away' : 'draw');
  const outcomes = letters.map(letter => ({ side: toSide(letter), date: summary.lastDate || null }));
  const recentHome = letters.filter(letter => letter === 'H').length;
  const recentAway = letters.filter(letter => letter === 'A').length;
  const recentDraw = letters.length - recentHome - recentAway;
  const older = [
    ['home', winsHome - recentHome],
    ['away', winsAway - recentAway],
    ['draw', draws - recentDraw]
  ];
  for (const [side, count] of older) {
    for (let index = 0; index < count; index += 1) outcomes.push({ side, date: null });
  }
  return summarizeOutcomes(outcomes, c);
}

/** Écart de points au classement, du point de vue de l'équipe à domicile. */
export function rankingStats(match, criteria = CRITERIA_DEFAULT) {
  const c = normalizeCriteria(criteria);
  const home = match?.standings?.home;
  const away = match?.standings?.away;
  const pointsHome = Number(home?.points);
  const pointsAway = Number(away?.points);
  const playedHome = Number(home?.played);
  const playedAway = Number(away?.played);
  const available = [pointsHome, pointsAway].every(Number.isFinite) &&
    [playedHome, playedAway].every(Number.isFinite) && playedHome >= 0 && playedAway >= 0;
  const playedOk = available && playedHome >= c.minPlayed && playedAway >= c.minPlayed;
  const gap = available ? Math.abs(pointsHome - pointsAway) : null;
  const betterSide = available ? (pointsHome > pointsAway ? 'home' : pointsAway > pointsHome ? 'away' : null) : null;

  const missing = [];
  if (!available) missing.push('classement indisponible');
  else {
    if (!playedOk) missing.push(`moins de ${c.minPlayed} matchs joués`);
    if (betterSide && gap < c.pointsGapMin) missing.push(`écart de points ${gap} < ${c.pointsGapMin}`);
    if (!betterSide) missing.push('égalité de points');
  }

  return {
    available,
    playedOk,
    pointsHome: Number.isFinite(pointsHome) ? pointsHome : null,
    pointsAway: Number.isFinite(pointsAway) ? pointsAway : null,
    playedHome: Number.isFinite(playedHome) ? playedHome : null,
    playedAway: Number.isFinite(playedAway) ? playedAway : null,
    rankHome: Number.isFinite(Number(home?.rank)) ? Number(home.rank) : null,
    rankAway: Number.isFinite(Number(away?.rank)) ? Number(away.rank) : null,
    gap,
    betterSide,
    ok: available && playedOk && betterSide !== null && gap >= c.pointsGapMin,
    missing
  };
}

/* Indice de domination 0-100 — sert uniquement à TRIER les matchs, jamais à
   déclarer un match conforme. Écarts plafonnés (8 victoires / 3 victoires récentes /
   20 points) puis pondérés : 40 % écart H2H, 20 % victoires récentes,
   32 % écart de points, 8 % profondeur d'échantillon. */
export function dominationScore(h2h, ranking) {
  const h2hPart = Math.min(1, Math.max(0, h2h?.gap || 0) / 8);
  const recentPart = Math.min(1, Math.max(0, h2h?.recent?.winsDominant || 0) / 3);
  const tablePart = Math.min(1, Math.max(0, ranking?.gap || 0) / 20);
  const sample = 0.5 * Math.min(1, (h2h?.total || 0) / 8) +
    0.5 * Math.min(1, ((ranking?.playedHome || 0) + (ranking?.playedAway || 0)) / 30);
  return Math.round(100 * (0.4 * h2hPart + 0.2 * recentPart + 0.32 * tablePart + 0.08 * sample));
}

/**
 * Évalue une affiche.
 * status : 'signal' | 'conflit' | 'partial' | 'insufficient'
 */
export function evaluateMatch(match, criteria = CRITERIA_DEFAULT) {
  const c = normalizeCriteria(criteria);
  const h2h = match?.h2hSummary ? h2hFromSummary(match.h2hSummary, c) : h2hStats(match, c);
  const ranking = rankingStats(match, c);

  const evaluable = h2h.available && ranking.available;
  let status;
  let dominantSide = null;
  let pick = null;
  const reasons = [];

  if (!evaluable) {
    status = 'insufficient';
    reasons.push('Données manquantes : impossible de valider les deux conditions.');
  } else if (h2h.ok && ranking.ok && h2h.dominantSide === ranking.betterSide) {
    status = 'signal';
    dominantSide = h2h.dominantSide;
    pick = dominantSide === 'home' ? '1X' : 'X2';
  } else if (h2h.ok && ranking.ok && h2h.dominantSide !== ranking.betterSide) {
    status = 'conflit';
    reasons.push('Le face-à-face et le classement désignent deux équipes différentes : aucun pari.');
  } else {
    status = 'partial';
    if (!h2h.ok) reasons.push(`Condition face-à-face non validée (${h2h.missing.join(' ; ')}).`);
    if (!ranking.ok) reasons.push(`Condition classement non validée (${ranking.missing.join(' ; ')}).`);
  }

  const dominantName = dominantSide
    ? (dominantSide === 'home' ? match?.home?.name : match?.away?.name)
    : null;

  return {
    id: match?.id ?? `${slug(match?.home?.name)}-${slug(match?.away?.name)}-${match?.kickoff ?? ''}`,
    status,
    dominantSide,
    dominantName,
    pick,
    score: dominationScore(h2h, ranking),
    h2h,
    ranking,
    reasons
  };
}

/**
 * Matchs éligibles : ceux qui valident **les deux** conditions. Aucun quota,
 * aucune liste de complément : s'il n'y en a aucun, la liste est vide.
 */
export function eligibleMatches(matches, criteria = CRITERIA_DEFAULT) {
  const c = normalizeCriteria(criteria);
  return (Array.isArray(matches) ? matches : [])
    .map(match => ({ match, verdict: evaluateMatch(match, c) }))
    .filter(row => row.verdict.status === 'signal')
    .sort((a, b) => b.verdict.score - a.verdict.score ||
      (Date.parse(a.match.kickoff) || 0) - (Date.parse(b.match.kickoff) || 0));
}

/** Matchs éligibles de toute la fenêtre, groupés par jour local (jours vides exclus). */
export function eligibleByDay(matches, criteria = CRITERIA_DEFAULT, tzOffsetMinutes = 0) {
  return availableDays(matches, tzOffsetMinutes)
    .map(day => ({ day, matches: eligibleMatches(matchesForDay(matches, day, tzOffsetMinutes), criteria) }))
    .filter(group => group.matches.length > 0);
}

/**
 * Sélection d'une journée : tous les matchs éligibles, triés par indice de
 * domination, plus les « écarts » (non éligibles) pour transparence.
 * Aucun objectif de nombre : la liste s'arrête où la règle s'arrête.
 */
export function selectDay(matches, criteria = CRITERIA_DEFAULT, options = {}) {
  const c = normalizeCriteria(criteria);
  const nearLimit = Number.isFinite(Number(options.nearLimit)) ? Math.max(0, Math.round(options.nearLimit)) : 8;
  const list = Array.isArray(matches) ? matches : [];
  const evaluated = list.map(match => ({ match, verdict: evaluateMatch(match, c) }));

  const signals = evaluated
    .filter(row => row.verdict.status === 'signal')
    .sort((a, b) => b.verdict.score - a.verdict.score ||
      (Date.parse(a.match.kickoff) || 0) - (Date.parse(b.match.kickoff) || 0));

  const near = evaluated
    .filter(row => row.verdict.status !== 'signal')
    .sort((a, b) => b.verdict.score - a.verdict.score)
    .slice(0, nearLimit);

  const counts = { signal: 0, conflit: 0, partial: 0, insufficient: 0 };
  for (const row of evaluated) counts[row.verdict.status] += 1;

  return {
    analysed: evaluated.length,
    signals,
    near,
    counts
  };
}

const flipLetter = letter => (letter === 'H' ? 'A' : letter === 'A' ? 'H' : letter);

/** Équipe d'une classe publiée, retrouvée par identifiant ou par nom. */
export function findSquadTeam(squad, key) {
  const needle = slug(key);
  if (!needle) return null;
  const teams = Array.isArray(squad?.teams) ? squad.teams : [];
  return teams.find(team => slug(team.id) === needle || slug(team.name) === needle) || null;
}

/**
 * Affiche construite à partir d'une classe publiée (équipes + paires), pour
 * étudier une confrontation saisie à la main. Le face-à-face est orienté du
 * point de vue de l'équipe à domicile demandée ; aucune donnée n'est inventée :
 * une paire jamais rencontrée donne simplement un face-à-face vide.
 */
export function squadPairMatch(squad, homeKey, awayKey, options = {}) {
  const teams = Array.isArray(squad?.teams) ? squad.teams : [];
  const home = findSquadTeam(squad, homeKey);
  const away = findSquadTeam(squad, awayKey);
  if (!home || !away) return { error: 'unknown-team' };
  if (slug(home.id) === slug(away.id)) return { error: 'same-team' };

  const indexHome = teams.indexOf(home);
  const indexAway = teams.indexOf(away);
  const first = Math.min(indexHome, indexAway);
  const second = Math.max(indexHome, indexAway);
  const row = (Array.isArray(squad.pairs) ? squad.pairs : [])
    .find(pair => pair[0] === first && pair[1] === second);
  const flipped = indexHome !== first;
  let summary = { winsHome: 0, winsAway: 0, draws: 0, recent: [], lastDate: null };
  if (row) {
    const recent = String(row[5] || '').split('').filter(Boolean);
    summary = flipped
      ? { winsHome: row[3], winsAway: row[2], draws: row[4],
          recent: recent.map(flipLetter), lastDate: row[6] || null }
      : { winsHome: row[2], winsAway: row[3], draws: row[4], recent, lastDate: row[6] || null };
  }

  const standings = team => ({
    rank: Number.isFinite(Number(team.rank)) ? Number(team.rank) : null,
    points: Number.isFinite(Number(team.points)) ? Number(team.points) : null,
    played: Number.isFinite(Number(team.played)) ? Number(team.played) : null,
    gf: Number.isFinite(Number(team.gf)) ? Number(team.gf) : null,
    ga: Number.isFinite(Number(team.ga)) ? Number(team.ga) : null
  });

  return {
    match: {
      id: `duel-${slug(home.id)}-${slug(away.id)}`,
      kickoff: options.kickoff || new Date().toISOString(),
      timeKnown: false,
      simulated: false,
      provider: 'manuel',
      home: { id: home.id, name: home.name },
      away: { id: away.id, name: away.name },
      league: options.league || null,
      standings: { home: standings(home), away: standings(away) },
      h2hSummary: summary,
      manual: true
    }
  };
}

/** Filtre les affiches d'une journée locale (décalage en minutes). */
export function matchesForDay(matches, dayKey, tzOffsetMinutes = 0) {
  return (Array.isArray(matches) ? matches : [])
    .filter(match => dayKeyOf(match?.kickoff, tzOffsetMinutes) === dayKey);
}

/** Jours disponibles dans l'instantané, du plus proche au plus lointain. */
export function availableDays(matches, tzOffsetMinutes = 0) {
  const set = new Set();
  for (const match of Array.isArray(matches) ? matches : []) {
    const key = dayKeyOf(match?.kickoff, tzOffsetMinutes);
    if (key) set.add(key);
  }
  return [...set].sort();
}

/* ---------------- probabilités descriptives (Poisson) ---------------- */

function poissonPmf(lambda, k) {
  if (!(lambda > 0) || k < 0) return 0;
  let logP = -lambda + k * Math.log(lambda);
  for (let i = 2; i <= k; i += 1) logP -= Math.log(i);
  return Math.exp(logP);
}

/**
 * Probabilités 1X2 et double chance estimées par deux lois de Poisson
 * indépendantes (λ attaque/défense issus du classement). Estimation
 * descriptive : ni avantage du terrain, ni calibration. `null` si données
 * insuffisantes.
 */
export function doubleChanceModel(match, options = {}) {
  const home = match?.standings?.home;
  const away = match?.standings?.away;
  const playedHome = Number(home?.played);
  const playedAway = Number(away?.played);
  const gfHome = Number(home?.gf);
  const gaHome = Number(home?.ga);
  const gfAway = Number(away?.gf);
  const gaAway = Number(away?.ga);
  const values = [playedHome, playedAway, gfHome, gaHome, gfAway, gaAway];
  if (!values.every(Number.isFinite) || playedHome < 3 || playedAway < 3) return null;

  const homeAttack = gfHome / playedHome;
  const homeDefence = gaHome / playedHome;
  const awayAttack = gfAway / playedAway;
  const awayDefence = gaAway / playedAway;
  const lambdaHome = Math.max(0.15, Math.min(5, (homeAttack + awayDefence) / 2));
  const lambdaAway = Math.max(0.15, Math.min(5, (awayAttack + homeDefence) / 2));
  const maxGoals = Number.isFinite(Number(options.maxGoals)) ? Number(options.maxGoals) : 8;

  let p1 = 0;
  let px = 0;
  let p2 = 0;
  for (let h = 0; h <= maxGoals; h += 1) {
    for (let a = 0; a <= maxGoals; a += 1) {
      const p = poissonPmf(lambdaHome, h) * poissonPmf(lambdaAway, a);
      if (h > a) p1 += p;
      else if (h === a) px += p;
      else p2 += p;
    }
  }
  const p1x = p1 + px;
  const px2 = p2 + px;
  const fair = p => (p > 0 ? Math.round((1 / p) * 100) / 100 : null);
  return {
    lambdaHome: Math.round(lambdaHome * 100) / 100,
    lambdaAway: Math.round(lambdaAway * 100) / 100,
    p1, px, p2, p1x, px2,
    fair1x: fair(p1x),
    fairx2: fair(px2)
  };
}

/* ---------------- export CSV ---------------- */

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows, columns) {
  const head = columns.map(c => csvCell(c.label)).join(';');
  const body = rows.map(row => columns.map(c => csvCell(c.value(row))).join(';'));
  return [head, ...body].join('\n');
}

export const JOURNAL_COLUMNS = [
  { key: 'addedAt', label: 'Ajouté le', value: r => r.addedAt },
  { key: 'kickoff', label: 'Coup d’envoi', value: r => r.kickoff },
  { key: 'league', label: 'Championnat', value: r => r.league },
  { key: 'match', label: 'Affiche', value: r => r.match },
  { key: 'pick', label: 'Pari', value: r => r.pick },
  { key: 'score', label: 'Indice', value: r => r.score },
  { key: 'h2h', label: 'H2H', value: r => r.h2h },
  { key: 'ranking', label: 'Classement', value: r => r.ranking },
  { key: 'odds', label: 'Cote juste', value: r => r.odds },
  { key: 'result', label: 'Résultat', value: r => r.result }
];

/* ---------------- calculateur manuel ---------------- */

const clampInt = (value, min, max, fallback = min) => {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
};

/**
 * Construit une affiche synthétique à partir de saisies manuelles
 * (victoires H2H, victoires récentes, points, matchs joués) puis l'évalue.
 * Sert au calculateur : aucune donnée n'est inventée au-delà des chiffres saisis.
 */
export function manualScenario(input = {}, criteria = CRITERIA_DEFAULT) {
  const c = normalizeCriteria(criteria);
  const winsHome = clampInt(input.winsHome, 0, 40, 0);
  const winsAway = clampInt(input.winsAway, 0, 40, 0);
  let recentHome = clampInt(input.recentHome, 0, Math.min(c.recentWindow, winsHome), 0);
  let recentAway = clampInt(input.recentAway, 0, Math.min(c.recentWindow, winsAway), 0);
  if (recentHome + recentAway > c.recentWindow) {
    const overflow = recentHome + recentAway - c.recentWindow;
    recentAway = Math.max(0, recentAway - overflow);
  }
  const playedHome = clampInt(input.playedHome, 0, 60, 0);
  const playedAway = clampInt(input.playedAway, 0, 60, 0);
  const pointsHome = clampInt(input.pointsHome, 0, 200, 0);
  const pointsAway = clampInt(input.pointsAway, 0, 200, 0);

  const homeId = 'calculateur-a';
  const awayId = 'calculateur-b';
  const meetings = [];
  let offset = 1;
  const add = (winner, draw = false) => {
    const date = new Date(Date.UTC(2025, 5, 1) - offset * 86400000).toISOString().slice(0, 10);
    offset += 6;
    meetings.push(draw
      ? { date, homeId, awayId, homeGoals: 1, awayGoals: 1 }
      : { date, homeId, awayId, homeGoals: winner === 'home' ? 2 : 0, awayGoals: winner === 'away' ? 2 : 0 });
  };
  for (let i = 0; i < recentHome; i += 1) add('home');
  for (let i = 0; i < recentAway; i += 1) add('away');
  while (meetings.length < c.recentWindow) add(null, true);
  for (let i = 0; i < winsHome - recentHome; i += 1) add('home');
  for (let i = 0; i < winsAway - recentAway; i += 1) add('away');
  for (let i = 0; i < 2; i += 1) add(null, true);

  const match = {
    id: 'calculateur',
    kickoff: new Date(Date.now() + 86400000).toISOString(),
    home: { id: homeId, name: input.homeName || 'Équipe A' },
    away: { id: awayId, name: input.awayName || 'Équipe B' },
    standings: {
      home: { rank: null, points: pointsHome, played: playedHome, gf: 0, ga: 0 },
      away: { rank: null, points: pointsAway, played: playedAway, gf: 0, ga: 0 }
    },
    h2h: { meetings }
  };
  return { match, verdict: evaluateMatch(match, c) };
}
