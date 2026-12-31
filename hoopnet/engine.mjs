/* Moteur « HoopNet — Vainqueur Net » (NBA).
   Modèle descriptif, non calibré : aucune garantie de gain.

   Pour chaque équipe (sur la saison en cours) :
     P  = points marqués par match     = PF / GP
     PE = points encaissés par match   = PA / GP
     T  = P + PE                       = (PF + PA) / GP

   Règle (A = candidat vainqueur, B = son adversaire) :
     (1) T_A  <  T_B      (total plus faible que l'adversaire)
     (2) T_A  <  228      (total inférieur à 228)
     (3) PE_A <  PE_B     (meilleure performance défensive)
     (4) PE_A <= 111.5    (points encaissés ≤ 111.5)
     (5) T_B  >  228      (total de l'adversaire > 228)
     (6) PE_B >= 114.5    (points encaissés de l'adversaire ≥ 114.5)

   Si les 6 conditions sont réunies (dans un sens ou dans l'autre), on joue la
   victoire de l'équipe au total < 228 et aux points encaissés ≤ 111.5 :
   verdict VERT avec son nom. Sinon : verdict ROUGE « Pas de vainqueur Net ».

   Toutes les comparaisons sont exactes sur des fractions entières. Les
   compteurs ESPN sont des entiers ; les moyennes saisies ou lues sur une
   capture sont converties en fractions décimales exactes (aucun arrondi qui
   pourrait faire basculer une valeur située sur un seuil). */

export const T_LOW = 228;
export const PE_LOW = 111.5;
export const T_HIGH = 228;
export const PE_HIGH = 114.5;
export const JOURNAL_TTL_DAYS = 7;

/* Seuils doublés (entiers) pour éviter tout flottant : 228×2, 111.5×2, 114.5×2 */
const T_LOW_X2 = 456;
const T_HIGH_X2 = 456;
const PE_LOW_X2 = 223;
const PE_HIGH_X2 = 229;

/** Compare an/ad et bn/bd sans convertir les fractions en nombres flottants. */
const cmp = (an, ad, bn, bd) => {
  const left = an * bd;
  const right = bn * ad;
  return left > right ? 1 : left < right ? -1 : 0;
};

const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nfPrecise = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 6 });
export const fmt1 = v => (v == null || !Number.isFinite(v)) ? '—' : nf1.format(v);
export const fmtPrecise = v => (v == null || !Number.isFinite(v)) ? '—' : nfPrecise.format(v);

/** Profil depuis les compteurs bruts ESPN (PF / PA / GP, entiers). */
export function profileFromCounters(team) {
  const gp = Number(team?.gp);
  const pf = Number(team?.pf);
  const pa = Number(team?.pa);
  if (!Number.isInteger(gp) || gp <= 0 || !Number.isInteger(pf) || !Number.isInteger(pa)
      || pf < 0 || pa < 0) return null;
  return {
    id: team.id, name: team.name, abbr: team.abbr || team.id || '',
    city: team.city || '', gp,
    w: team.w ?? null, l: team.l ?? null,
    den: gp, pNum: pf, peNum: pa, totalNum: pf + pa,
    p: pf / gp, pe: pa / gp, total: (pf + pa) / gp,
    lowSample: gp < 8,
    origin: 'counters'
  };
}

/* Conversion décimale exacte : "111.5" -> 1115/10, "114,25" -> 11425/100. */
function decimalFraction(value) {
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  const text = String(value ?? '').trim().replace(/\s/g, '').replace(',', '.');
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const decimals = match[2] || '';
  const den = 10 ** decimals.length;
  const numerator = Number(`${match[1]}${decimals}`);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(den)) return null;
  return { numerator, den };
}

/** Profil depuis deux moyennes décimales (capture ou saisie corrigée). */
export function profileFromAverages({ id = '', name = '', abbr = '', p, pe } = {}) {
  const pFraction = decimalFraction(p);
  const peFraction = decimalFraction(pe);
  if (!pFraction || !peFraction) return null;
  /* Les dénominateurs sont des puissances de 10 : on aligne les deux fractions. */
  const den = Math.max(pFraction.den, peFraction.den, 10);
  const pNum = pFraction.numerator * (den / pFraction.den);
  const peNum = peFraction.numerator * (den / peFraction.den);
  if (![pNum, peNum].every(Number.isSafeInteger)) return null;
  return {
    id, name, abbr,
    den, pNum, peNum, totalNum: pNum + peNum,
    p: pNum / den, pe: peNum / den, total: (pNum + peNum) / den,
    gp: null, w: null, l: null, lowSample: false,
    origin: 'capture'
  };
}

/** Les 6 conditions pour un candidat `w` face à `l`, en arithmétique exacte. */
export function candidateChecks(w, l) {
  const c = (id, label, ok, value, threshold) => ({ id, label, ok, value, threshold });
  return [
    c('totalLess', 'T du candidat < T de l’adversaire',
      cmp(w.totalNum, w.den, l.totalNum, l.den) < 0,
      `${fmtPrecise(w.total)} < ${fmtPrecise(l.total)}`, `T ${fmtPrecise(w.total)} / ${fmtPrecise(l.total)}`),
    c('totalLow', `T du candidat < ${T_LOW}`,
      2 * w.totalNum < T_LOW_X2 * w.den,
      fmtPrecise(w.total), `< ${T_LOW}`),
    c('defBetter', 'Meilleure performance défensive (PE < PE adversaire)',
      cmp(w.peNum, w.den, l.peNum, l.den) < 0,
      `${fmtPrecise(w.pe)} < ${fmtPrecise(l.pe)}`, `PE ${fmtPrecise(w.pe)} / ${fmtPrecise(l.pe)}`),
    c('peLow', `PE du candidat ≤ ${fmt1(PE_LOW)}`,
      2 * w.peNum <= PE_LOW_X2 * w.den,
      fmtPrecise(w.pe), `≤ ${fmt1(PE_LOW)}`),
    c('oppTotalHigh', `T de l’adversaire > ${T_HIGH}`,
      2 * l.totalNum > T_HIGH_X2 * l.den,
      fmtPrecise(l.total), `> ${T_HIGH}`),
    c('oppPeHigh', `PE de l’adversaire ≥ ${fmt1(PE_HIGH)}`,
      2 * l.peNum >= PE_HIGH_X2 * l.den,
      fmtPrecise(l.pe), `≥ ${fmt1(PE_HIGH)}`)
  ];
}

/**
 * Verdict pour une confrontation A – B (domicile / extérieur indifférents).
 * 'GREEN' : toutes les conditions réunies dans un sens → `winner` désigné.
 * 'RED'   : conditions non réunies → « Pas de vainqueur Net ».
 * Retourne null si l'une des équipes est invalide ou identique.
 */
export function evaluatePair(a, b) {
  if (!a || !b || !a.den || !b.den) return null;
  if (a.id && b.id && a.id === b.id) return null;

  const candidates = [
    { side: 'a', winner: a, opponent: b, checks: candidateChecks(a, b) },
    { side: 'b', winner: b, opponent: a, checks: candidateChecks(b, a) }
  ];
  for (const candidate of candidates) {
    candidate.ok = candidate.checks.every(c => c.ok);
    candidate.passed = candidate.checks.filter(c => c.ok).length;
  }
  const green = candidates.find(c => c.ok) || null;
  return {
    verdict: green ? 'GREEN' : 'RED',
    winner: green ? green.winner : null,
    loser: green ? green.opponent : null,
    label: green ? `Vainqueur Net : ${green.winner.name}` : 'Pas de vainqueur Net',
    candidates,
    /* Pour l'interface, les deux sens sont toujours disponibles dans candidates. */
    checks: green ? green.checks : candidates[0].checks,
    a, b
  };
}

/** Prépare les profils, le classement, les affiches et les résultats pour l'interface. */
export function prepare(data) {
  const teams = (data?.teams || [])
    .map(profileFromCounters)
    .filter(Boolean)
    .sort((x, y) => x.pe - y.pe || x.name.localeCompare(y.name, 'fr'));
  const teamsById = Object.fromEntries(teams.map(t => [t.id, t]));

  const enrich = list => (Array.isArray(list) ? list : [])
    .filter(f => teamsById[f.homeId] && teamsById[f.awayId] && f.homeId !== f.awayId)
    .map(f => {
      const home = teamsById[f.homeId];
      const away = teamsById[f.awayId];
      const homeName = typeof f.home === 'string' ? f.home : home.name;
      const awayName = typeof f.away === 'string' ? f.away : away.name;
      return { ...f, homeName, awayName, home, away, verdict: evaluatePair(home, away) };
    })
    .sort((a, b) => {
      const ad = a.kickoffUtc || `${a.date || ''}T${a.time || '00:00'}:00Z`;
      const bd = b.kickoffUtc || `${b.date || ''}T${b.time || '00:00'}:00Z`;
      return String(ad).localeCompare(String(bd));
    });

  const fixtures = enrich(data?.fixtures);
  const results = enrich(data?.results);
  return {
    season: data?.season || '',
    updatedAt: data?.updatedAt || null,
    source: data?.source || '',
    teams, teamsById, fixtures, results,
    eligibleFixtures: fixtures.filter(f => f.verdict?.verdict === 'GREEN'),
    eligibleResults: results.filter(r => r.verdict?.verdict === 'GREEN')
  };
}
