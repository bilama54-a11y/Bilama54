/* DominaRadar — lecture d'une capture.
 *
 * Le texte reconnu par l'OCR n'est jamais pris pour argent comptant : il est
 * transformé en lignes de confrontation que l'utilisateur peut corriger, puis en
 * un résumé (victoires / nuls / série récente) que le moteur sait évaluer.
 *
 * Module pur : aucun DOM, aucun réseau. Testé hors navigateur.
 */

const MONTHS = {
  janv: 1, jan: 1,
  fevr: 2, fev: 2, feb: 2,
  mars: 3, mar: 3,
  avr: 4, apr: 4,
  mai: 5, may: 5,
  juin: 6, jun: 6,
  juil: 7, jul: 7,
  aout: 8, aug: 8,
  sept: 9, sep: 9,
  oct: 10,
  nov: 11,
  dec: 12
};

/* Mots qui trahissent un en-tête de compétition, pas un nom de club. */
const COMPETITION_WORDS = [
  'national', 'league', 'premier', 'division', 'conference', 'isthmian',
  'northern', 'southern', 'county', 'cup', 'trophy', 'fa', 'playoff',
  'play', 'off', 'round', 'final', 'semi', 'qualifying', 'group', 'stage',
  'championship', 'ligue', 'liga', 'serie', 'bundesliga', 'eredivisie',
  'primeira', 'scottish', 'english', 'wales', 'ireland', 'friendlies'
];

/* En-têtes d'interface qui ne sont jamais des noms de club. */
const HEADER = /^(?:é?quipes?\s*(?:vs\.?|contre|\/|-)\s*é?quipes?|matchs?\s+(?:pr[ée]c[ée]dents?|a\s+venir|[àa]\s+venir)|previous\s+matches?|upcoming\s+matches?|victoires?|nuls?|d[ée]faites?|classement|forme|statistiques|r[ée]sum[ée]|comparaison|head\s*to\s*head)$/i;

/* Fragments d'interface que l'OCR attrape au passage. */
const NOISE = /^(fm|an|ko|ht|ft|aet|pen|pen\.|vs|v|•|·|\||-|—|plus|moins)$/i;

export function stripAccents(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeName(value) {
  return stripAccents(value)
    .toLowerCase()
    .replace(/\s*&\s*/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(fc|cf|afc|sc|ac|as|us|cd|club|football|athletic|united|utd|city|town|the|et)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value) {
  return normalizeName(value).split(' ').filter(Boolean);
}

/* Similarité 0 → 1, tolérante aux mots manquants et aux fautes d'OCR. */
export function similarity(a, b) {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.length || !right.length) return 0;
  const setB = new Set(right);
  let common = 0;
  for (const token of new Set(left)) {
    if (setB.has(token)) { common += 1; continue; }
    for (const other of setB) {
      if (token.length >= 4 && (other.startsWith(token) || token.startsWith(other))) { common += 0.75; break; }
      if (levenshtein(token, other) <= 1 && Math.min(token.length, other.length) >= 5) { common += 0.75; break; }
    }
  }
  const containment = Math.max(common / new Set(left).size, common / setB.size);
  const joined = `${left.join('')}`;
  const otherJoined = `${right.join('')}`;
  const prefix = joined.startsWith(otherJoined.slice(0, 5)) || otherJoined.startsWith(joined.slice(0, 5)) ? 0.2 : 0;
  return Math.min(1, containment * 0.85 + prefix);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/* Meilleur candidat pour un nom lu par l'OCR. */
export function matchTeam(name, candidates, threshold = 0.62) {
  let best = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const key = typeof candidate === 'string' ? candidate : candidate?.name;
    if (!key) continue;
    const score = similarity(name, key);
    if (score > bestScore) { best = candidate; bestScore = score; }
  }
  return bestScore >= threshold ? { team: best, score: bestScore } : null;
}

export function parseDateFrom(line) {
  const text = stripAccents(String(line ?? ''));
  let match = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (match) return { date: `${match[1]}-${match[2]}-${match[3]}`, rest: text.replace(match[0], ' ') };
  match = text.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/);
  if (match) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    let year = Number(match[3]);
    if (year < 100) year += year > 70 ? 1900 : 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return {
        date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        rest: text.replace(match[0], ' ')
      };
    }
  }
  match = text.match(/(\d{1,2})\s*(?:er)?\s+([a-z]{3,9})\.?\s*(?:(\d{4}))?/i);
  if (match) {
    const key = match[2].toLowerCase().slice(0, 4).replace(/\.$/, '');
    const month = MONTHS[key] || MONTHS[match[2].toLowerCase().slice(0, 3)];
    const day = Number(match[1]);
    if (month && day >= 1 && day <= 31) {
      const year = match[3] ? Number(match[3]) : null;
      return {
        date: year ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null,
        day,
        month,
        year,
        rest: text.replace(match[0], ' ')
      };
    }
  }
  return { date: null, rest: text };
}

export function parseScoreFrom(line) {
  let text = String(line ?? '');
  /* Les dates (2021-10-30) et les bilans à trois nombres (9 - 2 - 0) ne sont
     pas des scores : on les masque avant de chercher. */
  text = text.replace(/\d{4}-\d{2}-\d{2}/g, match => ' '.repeat(match.length));
  text = text.replace(/\b\d{1,2}\s*[-–—]\s*\d{1,2}\s*[-–—]\s*\d{1,2}\b/g, match => ' '.repeat(match.length));
  const match = text.match(/(?:^|[^\d])(\d{1,2})\s*[-–—:]\s*(\d{1,2})(?![\d-–—])/);
  if (!match) return null;
  const start = text.indexOf(match[0]);
  const homeGoals = Number(match[1]);
  const awayGoals = Number(match[2]);
  if (!plausibleScore(homeGoals, awayGoals)) return null;
  return {
    homeGoals,
    awayGoals,
    before: text.slice(0, start).trim(),
    after: text.slice(start + match[0].length).trim()
  };
}

function lettersOnly(value) {
  return stripAccents(value).replace(/[^A-Za-z]/g, '');
}

export function isHeaderLine(line) {
  const text = String(line ?? '').replace(/\(\s*\d+\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return true;
  if (HEADER.test(text)) return true;
  /* « Matches précédents (11) », « 11 matchs », « Victoires 9 · Nuls 2 » */
  if (/^(?:\d+\s*)?(?:matchs?|matches?|confrontations?|rencontres?)\b/i.test(text) && !/\d\s*[-–—]\s*\d/.test(text)) return true;
  if (/\b(?:victoires?|nuls?|d[ée]faites?)\b/i.test(text) && /\d/.test(text) && !text.includes(' fc')) return true;
  return false;
}

export function isCompetitionLine(line) {
  const text = stripAccents(String(line ?? '')).trim();
  if (!text) return false;
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  if (!words.length) return false;
  const hits = words.filter(word => COMPETITION_WORDS.includes(word)).length;
  if (!hits) return false;
  /* « National League » : tout est vocabulaire de compétition. Un nom de club
     mêlé à un mot de compétition (« Manchester City ») n'est pas concerné. */
  return hits / words.length >= 0.5 || words.length <= 1;
}

function isNoise(line) {
  const text = String(line ?? '').trim();
  if (!text) return true;
  if (NOISE.test(text)) return true;
  return lettersOnly(text).length < 1 && !/\d/.test(text);
}

const WEEKDAY = /^(lun|mar|mer|jeu|ven|sam|dim|mon|tue|wed|thu|fri|sat|sun)\.?$/i;

/* Jetons de deux lettres qu'on garde (vrais mots de club). */
const SHORT_OK = new Set(['st', 'fc', 'cf', 'sc', 'ac', 'as', 'us', 'cd', 'utd', 'de', 'du', 'la', 'le', 'el', 'al', 'bk', 'if']);

/**
 * Nettoie un nom lu par l'OCR : logos (« [= », « Ve) », « @) »), notes de match,
 * ponctuation parasite. Garde les accents, les « & » et les tirets des vrais noms.
 */
export function cleanName(value) {
  let text = String(value ?? '')
    .replace(/[|¦]/g, ' ')
    .replace(/[’‘`´]/g, "'")
    .replace(/[^0-9A-Za-zÀ-ÿ&'.\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = text.split(' ').filter(token => {
    const letters = token.replace(/[^A-Za-zÀ-ÿ]/g, '');
    if (letters.length >= 3) return true;
    if (letters.length === 0) return false;
    /* Deux lettres : seulement si c'est un vrai mot de club (FC, St, AC…).
       Sinon c'est un artefact de logo (« Ve », « ge », « Te »). */
    return SHORT_OK.has(letters.toLowerCase());
  });
  return tokens.join(' ').trim();
}

function plausibleScore(homeGoals, awayGoals) {
  return Number.isInteger(homeGoals) && Number.isInteger(awayGoals)
    && homeGoals >= 0 && awayGoals >= 0 && homeGoals <= 9 && awayGoals <= 9
    && homeGoals + awayGoals <= 12;
}

function cleanLine(line) {
  return String(line ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[|¦]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Transforme le texte de l'OCR en lignes de confrontation.
 * Les noms ne sont pas devinés au-delà du raisonnable : ce qui manque reste vide
 * et l'interface demande la correction.
 */
export function parseCaptureText(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(cleanLine).filter(line => !isNoise(line));
  const rows = [];
  const warnings = [];
  const seen = new Set();
  let pendingDate = null;
  let names = [];          /* noms lus avant le score */
  let afterNames = [];     /* noms lus après le score (mise en page verticale) */
  let score = null;

  const remember = row => {
    const key = [row.date || '', normalizeName(row.homeName), normalizeName(row.awayName), row.homeGoals, row.awayGoals].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };

  const flush = () => {
    if (!score) { names = []; afterNames = []; return; }
    let homeName = cleanName(score.before);
    let awayName = cleanName(score.after);
    if (!homeName) homeName = cleanName(names.shift() || '');
    if (!awayName) awayName = cleanName(afterNames.shift() || names.shift() || '');
    remember({
      date: pendingDate,
      homeName,
      awayName,
      homeGoals: score.homeGoals,
      awayGoals: score.awayGoals
    });
    names = [];
    afterNames = [];
    score = null;
  };

  for (const line of lines) {
    /* La date d'abord : une ligne « sam. 1 mars 2025 · NATIONAL LEAGUE » contient
       un nom de compétition, mais c'est bien une date qu'il faut retenir. */
    const date = parseDateFrom(line);
    if (date.date || date.day) {
      if (score) flush();
      pendingDate = date.date || pendingDate;
      const rest = cleanLine(date.rest)
        .split(/\s+/).filter(word => word && !WEEKDAY.test(word)).join(' ').trim();
      if (rest && !isCompetitionLine(rest) && !isHeaderLine(rest)) {
        const inRest = parseScoreFrom(rest);
        if (inRest) score = inRest;
        else {
          const cleaned = cleanName(rest);
          if (cleaned) names.push(cleaned);
        }
      }
      continue;
    }

    if (isCompetitionLine(line) || isHeaderLine(line)) { continue; }

    const found = parseScoreFrom(line);
    if (found) {
      if (score) flush();
      score = found;
      continue;
    }

    const cleaned = cleanName(line);
    if (!cleaned) continue;
    if (score) {
      if (afterNames.length < 2) afterNames.push(cleaned);
    } else if (names.length < 2) {
      names.push(cleaned);
    }
  }
  if (score) flush();

  if (!rows.length) {
    warnings.push('Aucun score reconnu : tu peux ajouter les lignes à la main, ou réessayer avec une capture plus nette.');
  }
  const incomplete = rows.filter(row => !row.homeName || !row.awayName).length;
  if (incomplete) {
    warnings.push(`${incomplete} ligne(s) sans les deux noms d’équipe : à compléter avant le calcul.`);
  }
  return { rows, warnings };
}

/**
 * Résout chaque ligne par rapport aux deux équipes étudiées et compte les résultats.
 * `homeName` est l'équipe qui reçoit (celle du pari 1X).
 */
export function captureOutcomes(rows, homeName, awayName) {
  const home = normalizeName(homeName);
  const away = normalizeName(awayName);
  const enriched = [];
  const warnings = [];

  for (const [position, row] of (rows || []).entries()) {
    if (!row) continue;
    const homeGoals = Number(row.homeGoals);
    const awayGoals = Number(row.awayGoals);
    if (!Number.isFinite(homeGoals) || !Number.isFinite(awayGoals)) {
      warnings.push(`Ligne ${position + 1} ignorée : score illisible.`);
      continue;
    }
    const left = normalizeName(row.homeName);
    const right = normalizeName(row.awayName);
    if (!left || !right) {
      warnings.push(`Ligne ${position + 1} ignorée : nom d’équipe manquant.`);
      continue;
    }
    const leftIsHome = similarity(left, home) >= similarity(left, away);
    const rightIsHome = similarity(right, home) >= similarity(right, away);
    if (leftIsHome === rightIsHome) {
      warnings.push(`Ligne ${position + 1} ignorée : impossible de savoir qui est qui (${row.homeName} / ${row.awayName}).`);
      continue;
    }
    const goalsHome = leftIsHome ? homeGoals : awayGoals;
    const goalsAway = leftIsHome ? awayGoals : homeGoals;
    const outcome = goalsHome === goalsAway ? 'D' : goalsHome > goalsAway ? 'H' : 'A';
    enriched.push({
      date: row.date || null,
      homeName: row.homeName,
      awayName: row.awayName,
      homeGoals: row.homeGoals,
      awayGoals: row.awayGoals,
      goalsHome,
      goalsAway,
      outcome
    });
  }

  enriched.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const winsHome = enriched.filter(row => row.outcome === 'H').length;
  const winsAway = enriched.filter(row => row.outcome === 'A').length;
  const draws = enriched.filter(row => row.outcome === 'D').length;
  const recent = enriched.slice(0, 5).map(row => row.outcome);

  return {
    rows: enriched,
    summary: {
      winsHome,
      winsAway,
      draws,
      recent,
      lastDate: enriched.find(row => row.date)?.date || null
    },
    total: enriched.length,
    warnings
  };
}

/**
 * Devine les deux équipes étudiées : celles qui reviennent le plus souvent
 * dans les lignes lues (l'ordre de la première ligne est souvent un en-tête).
 */
export function guessCaptureTeams(rows = []) {
  const counts = new Map();
  for (const row of rows || []) {
    for (const name of [row?.homeName, row?.awayName]) {
      const key = normalizeName(name);
      if (!key || key.length < 3) continue;
      const entry = counts.get(key) || { name: String(name).trim(), count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  const ranked = [...counts.values()].sort((a, b) => b.count - a.count);
  if (ranked.length < 2) return null;
  const first = normalizeName(ranked[0].name);
  const second = normalizeName(ranked[1].name);
  const row = (rows || []).find(item => normalizeName(item.homeName) === first && normalizeName(item.awayName) === second)
    || (rows || []).find(item => normalizeName(item.homeName) === second && normalizeName(item.awayName) === first);
  if (!row) return null;
  return { home: row.homeName, away: row.awayName };
}

/**
 * Construit un match évaluable par le moteur à partir d'une capture.
 * `standings` attend `{ home: {points, played}, away: {points, played} }`.
 */
export function buildCaptureMatch({ homeName, awayName, rows, standings, league, criteria } = {}) {
  const resolved = captureOutcomes(rows, homeName, awayName);
  const match = {
    id: `capture-${normalizeName(homeName).replace(/\s+/g, '-')}-${normalizeName(awayName).replace(/\s+/g, '-')}`,
    source: 'capture',
    kickoff: null,
    home: { id: normalizeName(homeName), name: homeName },
    away: { id: normalizeName(awayName), name: awayName },
    league: league || { id: 'capture', name: 'Capture', country: '—', tier: '—', confederation: '—' },
    standings: {
      home: { points: Number(standings?.home?.points), played: Number(standings?.home?.played) },
      away: { points: Number(standings?.away?.points), played: Number(standings?.away?.played) }
    },
    h2hSummary: resolved.summary,
    capture: {
      total: resolved.total,
      warnings: resolved.warnings,
      rows: resolved.rows
    }
  };
  void criteria;
  return { match, resolved };
}

/**
 * Retrouve, dans l'instantané publié, la division et les classements des deux
 * équipes lues sur la capture. Sert à remplir les points sans les taper.
 */
export function findCaptureContext(leagues, homeName, awayName, threshold = 0.62) {
  const candidates = [];
  for (const league of leagues || []) {
    const teams = league?.squad?.teams;
    if (!Array.isArray(teams) || teams.length < 2) continue;
    const home = matchTeam(homeName, teams, threshold);
    const away = matchTeam(awayName, teams, threshold);
    if (!home || !away || home.team === away.team) continue;
    candidates.push({ league, home: home.team, away: away.team, score: home.score + away.score });
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best) return null;
  return {
    league: best.league,
    home: best.home,
    away: best.away,
    standings: {
      home: { points: best.home.points, played: best.home.played, rank: best.home.rank },
      away: { points: best.away.points, played: best.away.played, rank: best.away.rank }
    }
  };
}

export const CAPTURE_SAMPLE = `sam. 22 nov. 2025
NATIONAL LEAGUE
AFC Fylde 3 - 0 Gateshead FC
sam. 15 févr. 2025
NATIONAL LEAGUE NORTH
Gateshead FC 0 - 2 AFC Fylde
sam. 5 oct. 2024
NATIONAL LEAGUE
AFC Fylde 1 - 1 Gateshead FC`;
