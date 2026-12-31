/* Moteur « Vainqueur Net » — verdict victoire ou match nul (1X / X2).
   Modèle descriptif, non calibré : aucune garantie de gain.
   Référence : pour une équipe, BM/m = buts marqués ÷ matchs joués,
   BE/m = buts encaissés ÷ matchs joués, T = BM/m + BE/m (« total »).
   Moyenne du championnat = moyenne des T de toutes les équipes du championnat
   = Σ(BM+BE) ÷ Σ matchs joués des équipes = 2μ, avec μ = Σ buts marqués ÷ Σ matchs
   joués de toutes les équipes (chaque rencontre compte pour deux participations,
   donc ΣBM = ΣBE et la moyenne des T vaut exactement 2μ).
   Toutes les comparaisons sont faites sur les compteurs entiers (produits
   croisés), jamais sur des moyennes arrondies.

   Règles — on cherche une équipe « gagnante » W face à son adversaire O :
   1. T(W) < T(O)                      (total inférieur à celui de l'adversaire)
   2. T(W) < moyenne du championnat   (2μ)
   3. BE(W) < BE(O)                   (meilleure performance défensive)
   4. BE(W) ≤ 1,2
   5. T(O) > moyenne du championnat   (2μ)
   6. BE(O) ≥ 1,7
   Si les six conditions sont réunies pour W : on joue la victoire ou le match
   nul de W (1X si W reçoit, X2 si W se déplace). Sinon : « Pas de vainqueur Net ».
   Au plus une candidate peut passer : la condition 1 est antisy­métrique. */

export const LEAGUES = [
  { slug: 'eng.1', name: 'Premier League', country: 'Angleterre', tier: 'D1' },
  { slug: 'eng.2', name: 'Championship', country: 'Angleterre', tier: 'D2' },
  { slug: 'eng.3', name: 'League One', country: 'Angleterre', tier: 'D3' },
  { slug: 'eng.4', name: 'League Two', country: 'Angleterre', tier: 'D4' },
  { slug: 'esp.1', name: 'LaLiga', country: 'Espagne', tier: 'D1' },
  { slug: 'esp.2', name: 'Liga 2 (Segunda División)', country: 'Espagne', tier: 'D2' },
  { slug: 'ita.1', name: 'Serie A', country: 'Italie', tier: 'D1' },
  { slug: 'ita.2', name: 'Serie B', country: 'Italie', tier: 'D2' },
  { slug: 'ger.1', name: 'Bundesliga', country: 'Allemagne', tier: 'D1' },
  { slug: 'ger.2', name: '2. Bundesliga', country: 'Allemagne', tier: 'D2' },
  { slug: 'fra.1', name: 'Ligue 1', country: 'France', tier: 'D1' },
  { slug: 'fra.2', name: 'Ligue 2', country: 'France', tier: 'D2' },
  { slug: 'ned.1', name: 'Eredivisie', country: 'Pays-Bas', tier: 'D1' },
  { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal', tier: 'D1' },
  { slug: 'bel.1', name: 'Pro League', country: 'Belgique', tier: 'D1' },
  { slug: 'tur.1', name: 'Süper Lig', country: 'Turquie', tier: 'D1' },
  { slug: 'cze.1', name: 'Chance Liga', country: 'Tchéquie', tier: 'D1' },
  { slug: 'gre.1', name: 'Super League (Grèce)', country: 'Grèce', tier: 'D1' },
  { slug: 'aut.1', name: 'Bundesliga (Autriche)', country: 'Autriche', tier: 'D1' },
  { slug: 'pol.1', name: 'Ekstraklasa', country: 'Pologne', tier: 'D1' },
  { slug: 'rus.1', name: 'Premier Liga (Russie)', country: 'Russie', tier: 'D1' },
  { slug: 'sui.1', name: 'Super League (Suisse)', country: 'Suisse', tier: 'D1' },
];

export const LEAGUE_SLUGS = new Set(LEAGUES.map(l => l.slug));
export const leagueMeta = slug => LEAGUES.find(l => l.slug === slug) || null;

/* Seuils des règles (les comparaisons sont faites en entiers, voir ci-dessous). */
export const SEUIL_BE_WINNER = 1.2;    // BE du vainqueur ≤ 1,2
export const SEUIL_BE_OPPONENT = 1.7;  // BE de l'adversaire ≥ 1,7

/* Journal : conservation 7 jours, purge automatique au-delà. */
export const JOURNAL_RETENTION_DAYS = 7;

const cmpInt = (a, b) => (a > b ? 1 : a < b ? -1 : 0);

/** Statistiques agrégées d'un championnat, recalculées sur les équipes fournies. */
export function leagueStats(data, slug) {
  const teams = (data?.teams || []).filter(t => t.league === slug && t.mp > 0);
  if (!teams.length) return null;
  const totalMP = teams.reduce((s, t) => s + t.mp, 0);       // 2 participations par rencontre
  const totalGoals = teams.reduce((s, t) => s + t.gf, 0);    // ΣBM
  const totalGA = teams.reduce((s, t) => s + t.ga, 0);       // ΣBE
  if (!totalMP || totalGoals !== totalGA) return null;       // cohérence des compteurs
  const raw = data?.leagues?.[slug] || {};
  const meta = leagueMeta(slug) || {};
  const mu = totalGoals / totalMP;                            // buts / équipe / match
  return {
    slug,
    name: raw.name || meta.name || slug,
    country: raw.country || meta.country || '',
    tier: meta.tier || raw.tier || '',
    teamsCount: teams.length,
    matchesPlayed: totalMP / 2,
    totalMP,
    totalGoals,
    mu,
    meanT: 2 * mu,                                            // moyenne des T = 2μ
    avgGoalsPerMatch: 2 * mu,
    source: raw.source || data?.source || '',
  };
}

/** Profil d'une équipe : moyennes par match et total T = BM/m + BE/m. */
export function teamProfile(team) {
  if (!team || !team.mp) return null;
  const mp = team.mp;
  return {
    id: team.id, name: team.name, league: team.league, mp,
    gf: team.gf, ga: team.ga, pts: team.pts ?? null,
    bm: team.gf / mp, be: team.ga / mp, total: (team.gf + team.ga) / mp,
  };
}

/* Comparaisons entières exactes (aucun arrondi intermédiaire) :
   - BE(W) ≤ 1,2   ⟺  gaW × 10 ≤ 12 × mpW      (1,2 = 12/10)
   - BE(O) ≥ 1,7   ⟺  gaO × 10 ≥ 17 × mpO      (1,7 = 17/10)
   - T(X) < 2μ     ⟺  (gfX+gaX) × totalMP < 2 × totalGoals × mpX
   - T(X) > 2μ     ⟺  (gfX+gaX) × totalMP > 2 × totalGoals × mpX            */
function candidateFor(winnerSide, home, away, lg) {
  const W = winnerSide === 'home' ? home : away;
  const O = winnerSide === 'home' ? away : home;
  const meanCmp = t => cmpInt((t.gf + t.ga) * lg.totalMP, 2 * lg.totalGoals * t.mp);
  const conds = [
    {
      key: 'totalLower',
      label: `Total de ${W.name} inférieur à celui de ${O.name}`,
      pass: cmpInt((W.gf + W.ga) * O.mp, (O.gf + O.ga) * W.mp) < 0,
      wValue: (W.gf + W.ga) / W.mp, oValue: (O.gf + O.ga) / O.mp,
    },
    {
      key: 'totalBelowMean',
      label: `Total de ${W.name} inférieur à la moyenne du championnat (2μ)`,
      pass: meanCmp(W) < 0,
      wValue: (W.gf + W.ga) / W.mp, meanValue: lg.meanT,
    },
    {
      key: 'bestDefense',
      label: `Meilleure défense : encaissés de ${W.name} inférieurs à ceux de ${O.name}`,
      pass: cmpInt(W.ga * O.mp, O.ga * W.mp) < 0,
      wValue: W.ga / W.mp, oValue: O.ga / O.mp,
    },
    {
      key: 'winnerConcededMax',
      label: `Encaissés de ${W.name} ≤ ${SEUIL_BE_WINNER.toFixed(1).replace('.', ',')}`,
      pass: W.ga * 10 <= 12 * W.mp,
      wValue: W.ga / W.mp, threshold: SEUIL_BE_WINNER,
    },
    {
      key: 'opponentTotalAboveMean',
      label: `Total de ${O.name} supérieur à la moyenne du championnat (2μ)`,
      pass: meanCmp(O) > 0,
      oValue: (O.gf + O.ga) / O.mp, meanValue: lg.meanT,
    },
    {
      key: 'opponentConcededMin',
      label: `Encaissés de ${O.name} ≥ ${SEUIL_BE_OPPONENT.toFixed(1).replace('.', ',')}`,
      pass: O.ga * 10 >= 17 * O.mp,
      oValue: O.ga / O.mp, threshold: SEUIL_BE_OPPONENT,
    },
  ];
  return {
    side: winnerSide,
    team: W,
    opponent: O,
    pass: conds.every(c => c.pass),
    passedCount: conds.filter(c => c.pass).length,
    conditions: conds,
  };
}

/**
 * Évalue une affiche A (domicile) – B (extérieur) du même championnat.
 * @returns {{
 *   status: 'winner'|'no-winner'|'insufficient',
 *   winner: null|{side:'home'|'away', id:string, name:string, market:'1X'|'X2'},
 *   homeProfile: object|null, awayProfile: object|null,
 *   lg: object|null,
 *   candidates: {home: object|null, away: object|null},
 *   bestCandidate: object|null,
 *   reason: string
 * }}
 */
export function evaluateMatch(home, away, lg) {
  const homeProfile = teamProfile(home);
  const awayProfile = teamProfile(away);
  const insufficient = reason => ({
    status: 'insufficient', winner: null, homeProfile, awayProfile, lg: lg || null,
    candidates: { home: null, away: null }, bestCandidate: null, reason,
  });
  if (!home || !away) return insufficient('Équipe introuvable dans les données du championnat.');
  if (!home.mp || !away.mp) return insufficient('Matchs joués insuffisants pour calculer les moyennes.');
  if (!lg || !lg.totalMP || !lg.totalGoals) {
    return insufficient('Moyenne du championnat indisponible (données du championnat absentes ou incohérentes).');
  }
  const candHome = candidateFor('home', home, away, lg);
  const candAway = candidateFor('away', home, away, lg);
  const bestCandidate = [candHome, candAway].sort((a, b) =>
    (b.passedCount - a.passedCount)
    || cmpInt(a.team.gf + a.team.ga, b.team.gf + b.team.ga))[0];
  const winnerCand = candHome.pass ? candHome : candAway.pass ? candAway : null;
  if (!winnerCand) {
    return {
      status: 'no-winner', winner: null, homeProfile, awayProfile, lg,
      candidates: { home: candHome, away: candAway }, bestCandidate,
      reason: 'Aucune des deux équipes ne réunit les six conditions.',
    };
  }
  return {
    status: 'winner',
    winner: {
      side: winnerCand.side,
      id: winnerCand.team.id,
      name: winnerCand.team.name,
      market: winnerCand.side === 'home' ? '1X' : 'X2',
    },
    homeProfile, awayProfile, lg,
    candidates: { home: candHome, away: candAway }, bestCandidate: winnerCand,
    reason: `Victoire ou match nul de ${winnerCand.team.name} (${winnerCand.side === 'home' ? '1X' : 'X2'}).`,
  };
}

/** Prépare les index d'un instantané : stats par ligue, équipes par ligue et par id. */
export function prepare(data) {
  const leagues = {};
  for (const { slug } of LEAGUES) {
    const stats = leagueStats(data, slug);
    if (stats) leagues[slug] = stats;
  }
  const teamsByLeague = new Map();
  const teamsByKey = new Map();
  for (const t of data?.teams || []) {
    if (!teamsByLeague.has(t.league)) teamsByLeague.set(t.league, []);
    teamsByLeague.get(t.league).push(t);
    teamsByKey.set(`${t.league}:${t.id}`, t);
  }
  for (const list of teamsByLeague.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return { leagues, teamsByLeague, teamsByKey, fixtures: data?.fixtures || [] };
}

export const findTeam = (prep, league, id) => prep?.teamsByKey.get(`${league}:${id}`) || null;

/** Évalue une affiche désignée par ses identifiants dans un instantané préparé. */
export function evaluateByIds(prep, league, homeId, awayId) {
  const home = findTeam(prep, league, homeId);
  const away = findTeam(prep, league, awayId);
  return evaluateMatch(home, away, prep?.leagues?.[league] || null);
}

/* ------------------------- journal (7 jours) ------------------------- */

/** Date limite de conservation : une entrée est supprimée au-delà de 7 jours. */
export function journalCutoff(now = new Date()) {
  return new Date(now.getTime() - JOURNAL_RETENTION_DAYS * 24 * 3600 * 1000);
}

/** Purge les entrées de plus de 7 jours. Renvoie {entries, removed}. */
export function purgeJournal(entries, now = new Date()) {
  const list = Array.isArray(entries) ? entries : [];
  const cutoff = journalCutoff(now).getTime();
  const kept = list.filter(e => {
    const t = Date.parse(e?.createdAt || '');
    return isFinite(t) && t >= cutoff;
  });
  return { entries: kept, removed: list.length - kept.length };
}
