/* XGMatch — moteur des conditions « buts attendus ».
 *
 * Définitions (saison en cours, par équipe) :
 *   BM = buts marqués par match   = GF / MJ
 *   BE = buts encaissés par match = GA / MJ
 *
 * Référence du championnat :
 *   μ_équipe  = Σ GF ÷ Σ MJ            (buts par équipe et par match)
 *   μ_champ   = 2 × μ_équipe            (buts attendus par match dans le championnat)
 *
 * Buts attendus du match (A contre B) :
 *   λ = (BM_A + BE_B)/2 + (BM_B + BE_A)/2
 *
 * Règle OVER 1,5 :  λ > μ_champ   ET   (BM_A + BM_B) > λ
 * Règle UNDER 3,5 : λ < μ_champ   ET   (BE_A + BE_B) < λ
 *
 * Si les deux conditions d'OVER sont réunies → on joue OVER 1,5.
 * Les deux branches s'excluent mutuellement (λ ne peut être à la fois > et < μ_champ).
 * Sinon → AUCUN PARI.
 */

export const LEAGUES = [
  { slug: 'eng.1', name: 'Premier League', country: 'Angleterre', tier: 'D1' },
  { slug: 'esp.1', name: 'LaLiga', country: 'Espagne', tier: 'D1' },
  { slug: 'ita.1', name: 'Serie A', country: 'Italie', tier: 'D1' },
  { slug: 'ger.1', name: 'Bundesliga', country: 'Allemagne', tier: 'D1' },
  { slug: 'fra.1', name: 'Ligue 1', country: 'France', tier: 'D1' },
  { slug: 'ned.1', name: 'Eredivisie', country: 'Pays-Bas', tier: 'D1' },
  { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal', tier: 'D1' },
  { slug: 'bel.1', name: 'Pro League', country: 'Belgique', tier: 'D1' },
  { slug: 'tur.1', name: 'Süper Lig', country: 'Turquie', tier: 'D1' },
  { slug: 'cze.1', name: 'Chance Liga', country: 'Tchéquie', tier: 'D1' },
  { slug: 'gre.1', name: 'Super League (Grèce)', country: 'Grèce', tier: 'D1' },
  { slug: 'aut.1', name: 'Bundesliga (Autriche)', country: 'Autriche', tier: 'D1' },
  { slug: 'pol.1', name: 'Ekstraklasa', country: 'Pologne', tier: 'D1' },
  { slug: 'rus.1', name: 'Premier Liga', country: 'Russie', tier: 'D1' },
  { slug: 'sui.1', name: 'Super League (Suisse)', country: 'Suisse', tier: 'D1' },
  { slug: 'eng.2', name: 'Championship', country: 'Angleterre', tier: 'D2' },
  { slug: 'ger.2', name: '2. Bundesliga', country: 'Allemagne', tier: 'D2' },
  { slug: 'esp.2', name: 'Liga 2 (Segunda División)', country: 'Espagne', tier: 'D2' },
  { slug: 'fra.2', name: 'Ligue 2', country: 'France', tier: 'D2' },
  { slug: 'ita.2', name: 'Serie B', country: 'Italie', tier: 'D2' },
  { slug: 'ned.2', name: 'Eerste Divisie', country: 'Pays-Bas', tier: 'D2' },
];

export const LEAGUE_SLUGS = new Set(LEAGUES.map(l => l.slug));
const EPS = 1e-9;

/* Statistiques d'un championnat : μ_équipe et μ_champ (buts par match). */
export function leagueStats(data, slug) {
  const meta = LEAGUES.find(l => l.slug === slug);
  const teams = Array.isArray(data.teams) ? data.teams : Object.values(data.teams || {});
  const pool = teams.filter(t => t.league === slug && t.mp > 0);
  if (!meta || pool.length === 0) return null;
  const totalGF = pool.reduce((s, t) => s + t.gf, 0);
  const totalMP = pool.reduce((s, t) => s + t.mp, 0);
  const mu = totalGF / totalMP;                 // buts / équipe / match
  return {
    ...meta,
    teams: pool.length,
    totalGF,
    totalMP,
    mu,
    matchAvg: 2 * mu,                           // buts attendus par match (référence μ_champ)
  };
}

/* Profil d'une équipe : BM, BE par match (MJ > 0 requis). */
export function teamProfile(team) {
  if (!team || !(team.mp > 0)) return null;
  return {
    id: team.id,
    name: team.name,
    league: team.league,
    mp: team.mp,
    gf: team.gf,
    ga: team.ga,
    bm: team.gf / team.mp,
    be: team.ga / team.mp,
  };
}

/* Buts attendus du match λ à partir des deux profils. */
export function expectedGoals(a, b) {
  return (a.bm + b.be) / 2 + (b.bm + a.be) / 2;
}

/* Verdict d'un match A (domicile) contre B (extérieur) dans un championnat donné. */
export function matchVerdict(a, b, lg) {
  if (!a || !b || !lg) return null;
  const lambda = expectedGoals(a, b);
  const ref = lg.matchAvg;
  const sumBM = a.bm + b.bm;
  const sumBE = a.be + b.be;

  const overA = lambda > ref + EPS;                 // λ > μ_champ
  const overB = sumBM > lambda + EPS;               // Σ BM > λ
  const underA = lambda < ref - EPS;                // λ < μ_champ
  const underB = sumBE < lambda - EPS;              // Σ BE < λ

  let verdict = 'AUCUN PARI';
  let market = null;
  if (overA && overB) { verdict = 'OVER 1.5'; market = 'over'; }
  else if (underA && underB) { verdict = 'UNDER 3.5'; market = 'under'; }

  return {
    verdict,
    market,                                          // 'over' | 'under' | null
    lambda,
    matchAvg: ref,
    mu: lg.mu,
    sumBM,
    sumBE,
    conditions: {
      over: [
        { label: 'λ > moyenne du championnat', ok: overA, left: lambda, right: ref },
        { label: 'BM(A) + BM(B) > λ', ok: overB, left: sumBM, right: lambda },
      ],
      under: [
        { label: 'λ < moyenne du championnat', ok: underA, left: lambda, right: ref },
        { label: 'BE(A) + BE(B) < λ', ok: underB, left: sumBE, right: lambda },
      ],
    },
  };
}

/* Liste des équipes d'un championnat, triées par nom. */
export function teamsOf(data, slug) {
  const teams = Array.isArray(data.teams) ? data.teams : Object.values(data.teams || {});
  return teams.filter(t => t.league === slug && t.mp > 0)
    .sort((x, y) => x.name.localeCompare(y.name, 'fr'));
}

/* Détection automatique : toutes les affiches à venir qui respectent une règle. */
export function detectMatches(data, { league = '' } = {}) {
  const teamsById = {};
  for (const t of (Array.isArray(data.teams) ? data.teams : Object.values(data.teams || {}))) {
    teamsById[t.id] = t;
  }
  const lgCache = {};
  const out = [];
  for (const f of data.fixtures || []) {
    if (league && f.league !== league) continue;
    if (!LEAGUE_SLUGS.has(f.league)) continue;
    lgCache[f.league] ??= leagueStats(data, f.league);
    const lg = lgCache[f.league];
    const a = teamProfile(teamsById[f.homeId]);
    const b = teamProfile(teamsById[f.awayId]);
    const v = matchVerdict(a, b, lg);
    if (!v || !v.market) continue;
    out.push({ fixture: f, home: a, away: b, league: lg, ...v });
  }
  return out.sort((x, y) => (x.fixture.date + x.fixture.time).localeCompare(y.fixture.date + y.fixture.time));
}
