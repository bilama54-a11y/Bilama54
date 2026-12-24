/* XGMatch — moteur des conditions, selon les formules de l'utilisateur.
 *
 * Pour chaque équipe (par match) :
 *   MA = moyenne de buts marqués par A      = GF_A / MJ_A
 *   EA = moyenne de buts encaissés par A    = GA_A / MJ_A
 *   MB = moyenne de buts marqués par B      = GF_B / MJ_B
 *   EB = moyenne de buts encaissés par B    = GA_B / MJ_B
 *
 * Moyenne de buts attendus du match :
 *   C = (MA + EB)/2 + (MB + EA)/2
 *
 * Moyenne de buts du championnat :
 *   D = buts marqués dans le championnat ÷ nombre de matchs joués (≈ 2,8 buts/match)
 *
 * Règles :
 *   OVER 1,5  si  C > D, (MA + MB) > C, MA > D/2, MB > D/2 et (EA > D/2 ou EB > D/2)
 *   UNDER 3,5 si  C < D, (EA + EB) < 2,4, EA < 1,3, EB < 1,3 et (MA < 1,3 ou MB < 1,3)
 *   sinon     AUCUN PARI
 */

export const UNDER_SUM_MAX = 2.4;  // seuil fixe de la règle UNDER 3,5 : EA + EB < 2,4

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

const allTeams = (data) => (Array.isArray(data.teams) ? data.teams : Object.values(data.teams || {}));

/* Profil d'une équipe : MA (buts marqués/match) et EA (buts encaissés/match). */
export function teamProfile(team) {
  if (!team || !(team.mp > 0)) return null;
  return {
    id: team.id,
    name: team.name,
    league: team.league,
    mp: team.mp,
    gf: team.gf,
    ga: team.ga,
    bm: team.gf / team.mp,   // MA / MB
    be: team.ga / team.mp,   // EA / EB
  };
}

/* Statistiques d'un championnat : D = buts par match du championnat. */
export function leagueStats(data, slug) {
  const meta = LEAGUES.find(l => l.slug === slug);
  const pool = allTeams(data).filter(t => t.league === slug && t.mp > 0);
  if (!meta || pool.length === 0) return null;
  const totalGF = pool.reduce((s, t) => s + t.gf, 0);
  const totalMP = pool.reduce((s, t) => s + t.mp, 0);
  const matches = totalMP / 2;               // chaque match compte pour 2 équipes
  return {
    ...meta,
    teams: pool.length,
    totalGF,
    totalMP,
    matches,
    goalsPerMatch: totalGF / matches,        // D
  };
}

/* C = (MA + EB)/2 + (MB + EA)/2 */
export function expectedAverage(a, b) {
  return (a.bm + b.be) / 2 + (b.bm + a.be) / 2;
}

/* Seuil individuel de la V2 pour l'UNDER : EA, EB et (MA ou MB) < 1,3. */
export const UNDER_TEAM_MAX = 1.3;

/* Verdict d'un match A (domicile) contre B (extérieur) dans un championnat donné.
 * V2 : chaque règle V1 ET chaque condition V2 doivent être vraies. */
export function matchVerdict(a, b, lg) {
  if (!a || !b || !lg) return null;
  const C = expectedAverage(a, b);
  const D = lg.goalsPerMatch;
  const half = D / 2;               // seuil V2 : moyenne du championnat ÷ 2
  const sumMF = a.bm + b.bm;          // MA + MB
  const sumEC = a.be + b.be;          // EA + EB

  // OVER 1,5 — V1 (conservée)
  const overA = C > D + EPS;                      // C > D
  const overB = sumMF > C + EPS;                  // MA + MB > C
  // OVER 1,5 — V2
  const ov2MA = a.bm > half + EPS;                // MA > D/2
  const ov2MB = b.bm > half + EPS;                // MB > D/2
  const ov2E = a.be > half + EPS || b.be > half + EPS;  // EA > D/2 ou EB > D/2

  // UNDER 3,5 — V1 (conservée)
  const underA = C < D - EPS;                     // C < D
  const underB = sumEC < UNDER_SUM_MAX - EPS;     // EA + EB < 2,4
  // UNDER 3,5 — V2
  const un2EA = a.be < UNDER_TEAM_MAX - EPS;      // EA < 1,3
  const un2EB = b.be < UNDER_TEAM_MAX - EPS;      // EB < 1,3
  const un2M = a.bm < UNDER_TEAM_MAX - EPS || b.bm < UNDER_TEAM_MAX - EPS;  // MA ou MB < 1,3

  const overOk = overA && overB && ov2MA && ov2MB && ov2E;
  const underOk = underA && underB && un2EA && un2EB && un2M;

  let verdict = 'AUCUN PARI';
  let market = null;
  if (overOk) { verdict = 'OVER 1.5'; market = 'over'; }
  else if (underOk) { verdict = 'UNDER 3.5'; market = 'under'; }

  return {
    verdict,
    market,
    C,
    D,
    sumMF,
    sumEC,
    conditions: {
      over: [
        { label: 'C > D (moyenne du championnat)', ok: overA, left: C, right: D },
        { label: 'MA + MB > C', ok: overB, left: sumMF, right: C },
        { label: 'MA > D/2', ok: ov2MA, left: a.bm, right: half },
        { label: 'MB > D/2', ok: ov2MB, left: b.bm, right: half },
        { label: 'EA > D/2 ou EB > D/2', ok: ov2E, left: Math.max(a.be, b.be), right: half },
      ],
      under: [
        { label: 'C < D (moyenne du championnat)', ok: underA, left: C, right: D },
        { label: 'EA + EB < 2,4', ok: underB, left: sumEC, right: UNDER_SUM_MAX },
        { label: 'EA < 1,3', ok: un2EA, left: a.be, right: UNDER_TEAM_MAX },
        { label: 'EB < 1,3', ok: un2EB, left: b.be, right: UNDER_TEAM_MAX },
        { label: 'MA < 1,3 ou MB < 1,3', ok: un2M, left: Math.min(a.bm, b.bm), right: UNDER_TEAM_MAX },
      ],
    },
  };
}

/* Liste des équipes d'un championnat, triées par nom. */
export function teamsOf(data, slug) {
  return allTeams(data).filter(t => t.league === slug && t.mp > 0)
    .sort((x, y) => x.name.localeCompare(y.name, 'fr'));
}

/* Détection automatique : toutes les affiches à venir qui respectent une règle. */
export function detectMatches(data, { league = '' } = {}) {
  const teamsById = Object.fromEntries(allTeams(data).map(t => [t.id, t]));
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
