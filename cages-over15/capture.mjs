/* Cages Over 1.5 — lecture d'une capture FotMob.
 *
 * Le texte reconnu par l'OCR (100 % local, voir ocr.mjs) n'est jamais pris pour
 * argent comptant : on y cherche le championnat et les deux équipes, on les
 * rapproche des équipes réelles de l'instantané des données, et l'utilisateur corrige
 * toujours le résultat dans l'écran avant l'analyse.
 *
 * Module pur : aucun DOM, aucun réseau. Testé hors navigateur. */

export function stripAccents(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae');
}

export function normalizeName(value) {
  return stripAccents(value)
    .toLowerCase()
    .replace(/\s*&\s*/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(fc|cf|afc|sc|ac|as|us|cd|the)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value) {
  return [...new Set(normalizeName(value).split(' ').filter(Boolean))];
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

/* Similarité 0 → 1, tolérante aux mots manquants et aux petites fautes d'OCR. */
export function similarity(a, b) {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.length || !right.length) return 0;
  const setB = new Set(right);
  let common = 0;
  for (const token of left) {
    if (setB.has(token)) { common += 1; continue; }
    for (const other of setB) {
      if (token.length >= 4 && (other.startsWith(token) || token.startsWith(other))) { common += 0.75; break; }
      if (levenshtein(token, other) <= 1 && Math.min(token.length, other.length) >= 5) { common += 0.75; break; }
    }
  }
  const containment = Math.max(common / left.length, common / setB.size);
  const prefix = left.join('').startsWith(right.join('').slice(0, 5))
    || right.join('').startsWith(left.join('').slice(0, 5)) ? 0.2 : 0;
  return Math.min(1, containment * 0.85 + prefix);
}

/* Meilleur candidat pour un nom lu par l'OCR. */
export function matchTeam(name, candidates, threshold = 0.6) {
  let best = null;
  let bestScore = 0;
  for (const candidate of candidates || []) {
    const key = typeof candidate === 'string' ? candidate : candidate?.name;
    if (!key) continue;
    const score = similarity(name, key);
    if (score > bestScore) { best = candidate; bestScore = score; }
  }
  return bestScore >= threshold ? { team: best, score: bestScore } : null;
}

/* Alias courants relevés sur les captures FotMob (formes FR / EN raccourcies). */
const LEAGUE_ALIASES = {
  'eng.1': ['premier league', 'ligue anglaise premiere division'],
  'eng.2': ['championship'],
  'eng.3': ['league one', 'ligue un anglaise', 'third division'],
  'eng.4': ['league two', 'ligue deux anglaise', 'fourth division'],
  'esp.1': ['laliga', 'la liga', 'liga espagnole'],
  'esp.2': ['liga 2', 'la liga 2', 'segunda division', 'ligue deux espagnole'],
  'ita.1': ['serie a'],
  'ita.2': ['serie b'],
  'ger.1': ['bundesliga'],
  'ger.2': ['2 bundesliga', 'deuxieme bundesliga'],
  'fra.1': ['ligue 1'],
  'fra.2': ['ligue 2'],
  'ned.1': ['eredivisie'],
  'por.1': ['primeira liga', 'liga portugal'],
  'bel.1': ['pro league', 'jupiler league', 'ligue belge'],
  'tur.1': ['super lig', 'ligue turque'],
  'cze.1': ['chance liga', 'ligue tcheque'],
  'gre.1': ['super league grece', 'ligue grecque'],
  'aut.1': ['bundesliga autriche', 'ligue autrichienne'],
  'pol.1': ['ekstraklasa', 'ligue polonaise'],
  'rus.1': ['premier liga russie', 'ligue russe'],
  'sui.1': ['super league suisse', 'ligue suisse'],
};

/** Championnat le plus probable dans un texte lu (plus long alias gagnant). */
export function matchLeague(text, leagues) {
  const haystack = ` ${normalizeName(text)} `;
  let best = null;
  let bestLen = 0;
  for (const lg of leagues || []) {
    const slug = typeof lg === 'string' ? lg : lg.slug;
    const names = [lg.name, ...(LEAGUE_ALIASES[slug] || [])];
    for (const name of names) {
      const needle = normalizeName(name);
      if (needle && haystack.includes(` ${needle} `) && needle.length > bestLen) {
        best = slug;
        bestLen = needle.length;
      }
    }
  }
  return best;
}

/* Retire scores, heures et dates éventuels d'un fragment « Équipe A - Équipe B ». */
function cleanFragment(fragment) {
  return String(fragment || '')
    .replace(/\b\d{1,2}\s*[-–—:]\s*\d{1,2}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g, ' ')
    .replace(/[\s|•·]+/g, ' ')
    .trim();
}

const SEPARATOR = /\s+(?:[-–—]|vs\.?|v\.?|contre)\s+/i;

function splitHeadline(line) {
  const parts = String(line || '').split(SEPARATOR);
  if (parts.length < 2) return null;
  const left = cleanFragment(parts[0]);
  const right = cleanFragment(parts.slice(1).join(' '));
  return left && right ? [left, right] : null;
}

const NOISE_LINE = /^(\d[\d\s.,%:–—-]*|\d{1,2}:\d{2}.*|ft|live|en direct|terminé|termine|prochain match|matchs? à venir|upcoming|classement|standings|statistiques|stats|forme|head to head|face à face)$/i;

/**
 * Extrait ligue + domicile + extérieur d'un texte OCR de capture FotMob.
 * @param {string} text texte reconnu
 * @param {Array<{id:string, league:string, name:string}>} teams équipes de l'instantané
 * @param {Array} leagues championnats couverts (objets LEAGUES)
 */
export function parseCapture(text, teams, leagues) {
  const all = teams || [];
  const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const leagueSlug = matchLeague(lines.join('\n'), leagues);
  const pool = leagueSlug ? all.filter(t => t.league === leagueSlug) : all;

  const tryPair = (left, right, candidates) => {
    const h = matchTeam(left, candidates);
    const a = matchTeam(right, candidates);
    if (h && a && h.team !== a.team) return { home: { raw: left, ...h }, away: { raw: right, ...a } };
    return null;
  };
  /* Si les deux équipes appartiennent à la même ligue, c'est elle qui prime
     (l'en-tête OCR peut être ambigu). Sinon on garde la ligue détectée. */
  const resolvedLeague = (home, away) =>
    (home?.team?.league && home.team.league === away?.team?.league)
      ? home.team.league
      : leagueSlug;

  /* 1) Ligne « A - B », « A vs B », « A contre B » (avec score éventuel). */
  for (const line of lines) {
    const pair = splitHeadline(line);
    if (!pair) continue;
    const found = tryPair(pair[0], pair[1], pool) || (pool !== all ? tryPair(pair[0], pair[1], all) : null);
    if (found) return { leagueSlug: resolvedLeague(found.home, found.away), ...found, lines };
  }

  /* 2) Deux lignes successives qui sont chacune le nom d'une équipe connue
        (forme des pages de match FotMob : équipe domicile puis extérieur). */
  const hits = [];
  for (const line of lines) {
    if (NOISE_LINE.test(line)) continue;
    const cleaned = cleanFragment(line);
    if (cleaned.length < 3) continue;
    const m = matchTeam(cleaned, pool) || (pool !== all ? matchTeam(cleaned, all) : null);
    if (m) hits.push({ raw: cleaned, ...m });
  }
  const distinct = [];
  for (const hit of hits) {
    if (!distinct.some(d => d.team === hit.team)) distinct.push(hit);
    if (distinct.length === 2) break;
  }
  if (distinct.length === 2) {
    return {
      leagueSlug: resolvedLeague(distinct[0], distinct[1]),
      home: distinct[0], away: distinct[1], lines,
    };
  }
  return { leagueSlug, home: distinct[0] || null, away: distinct[1] || null, lines };
}
