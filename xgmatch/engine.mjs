/* XGMatch — moteur des conditions « moyenne de buts attendus ».
 *
 * Définitions (saison en cours, par équipe et par match) :
 *   BM = buts marqués par match   = GF / MJ
 *   BE = buts encaissés par match = GA / MJ
 *   E  = moyenne de buts attendus d'une équipe = (BM + BE) / 2
 *
 * Moyenne du championnat :
 *   μ_champ = moyenne des E de toutes les équipes du championnat
 *
 * Moyenne de buts attendus du match (A contre B) :
 *   MA = (E_A + E_B) / 2
 *
 * Règle OVER 1,5 :  MA > μ_champ   ET   (BM_A + BM_B) > MA
 * Règle UNDER 3,5 : MA < μ_champ   ET   (BE_A + BE_B) < MA
 *
 * Si les deux conditions d'OVER sont réunies → on joue OVER 1,5.
 * Les branches OVER et UNDER s'excluent (MA ne peut être à la fois > et < μ_champ).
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

const allTeams = (data) => (Array.isArray(data.teams) ? data.teams : Object.values(data.teams || {}));

/* Profil d'une équipe : BM, BE et E = (BM + BE) / 2 (MJ > 0 requis). */
export function teamProfile(team) {
  if (!team || !(team.mp > 0)) return null;
  const bm = team.gf / team.mp;
  const be = team.ga / team.mp;
  return {
    id: team.id,
    name: team.name,
    league: team.league,
    mp: team.mp,
    gf: team.gf,
    ga: team.ga,
    bm,
    be,
    e: (bm + be) / 2,
  };
}

/* Statistiques d'un championnat : μ_champ = moyenne des E des équipes. */
export function leagueStats(data, slug) {
  const meta = LEAGUES.find(l => l.slug === slug);
  const pool = allTeams(data).filter(t => t.league === slug && t.mp > 0);
  if (!meta || pool.length === 0) return null;
  const profiles = pool.map(teamProfile);
  const mu = profiles.reduce((s, p) => s + p.e, 0) / profiles.length;
  return {
    ...meta,
    teams: pool.length,
    totalGF: pool.reduce((s, t) => s + t.gf, 0),
    totalMP: pool.reduce((s, t) => s + t.mp, 0),
    mu,
  };
}

/* Moyenne de buts attendus du match : MA = (E_A + E_B) / 2. */
export function matchAverage(a, b) {
  return (a.e + b.e) / 2;
}

/* Verdict d'un match A (domicile) contre B (extérieur) dans un championnat donné. */
export function matchVerdict(a, b, lg) {
  if (!a || !b || !lg) return null;
  const ma = matchAverage(a, b);
  const ref = lg.mu;
  const sumBM = a.bm + b.bm;
  const sumBE = a.be + b.be;

  const overA = ma > ref + EPS;          // MA > μ_champ
  const overB = sumBM > ma + EPS;        // BM_A + BM_B > MA
  const underA = ma < ref - EPS;         // MA < μ_champ
  const underB = sumBE < ma - EPS;       // BE_A + BE_B < MA

  let verdict = 'AUCUN PARI';
  let market = null;
  if (overA && overB) { verdict = 'OVER 1.5'; market = 'over'; }
  else if (underA && underB) { verdict = 'UNDER 3.5'; market = 'under'; }

  return {
    verdict,
    market,
    ma,
    ref,
    mu: lg.mu,
    sumBM,
    sumBE,
    conditions: {
      over: [
        { label: 'MA > moyenne du championnat', ok: overA, left: ma, right: ref },
        { label: 'ΣBM (A+B) > MA', ok: overB, left: sumBM, right: ma },
      ],
      under: [
        { label: 'MA < moyenne du championnat', ok: underA, left: ma, right: ref },
        { label: 'ΣBE (A+B) < MA', ok: underB, left: sumBE, right: ma },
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
