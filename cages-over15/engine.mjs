/* Moteur « Cages Over 1.5 » — verdict « Over 1.5 but » ou pas de pari.
   Modèle descriptif, non calibré : aucune garantie de gain.

   Définitions (A = équipe à domicile, B = équipe à l'extérieur, même championnat) :
   - BM/m(X)  = buts marqués de X ÷ matchs joués de X
   - X (CS/m de A) = cages inviolées de A ÷ matchs joués de A
   - Y (CS/m de B) = cages inviolées de B ÷ matchs joués de B
   - Z (moyenne du championnat) = Σ cages inviolées de toutes les équipes
                                  ÷ matchs joués du championnat
     (chaque match compte pour deux participations ; Z est donc le nombre moyen
      de cages inviolées par match, exprimé comme X et Y, par match).

   Règles — toutes doivent être réunies pour jouer « Over 1.5 but » :
   1. BM/m(A) > 1,4
   2. BM/m(B) > 1,4
   3. X + Y < Z

   Sinon : « Pas de pari » (aucun Over 1.5 but).

   Toutes les comparaisons sont faites sur les compteurs entiers (produits
   croisés), jamais sur des moyennes arrondies :
   - BM/m(X) > 1,4   ⟺  gf(X) × 10 > 14 × mp(X)
   - X + Y < Z       ⟺  (cs(A)·mp(B) + cs(B)·mp(A)) × Σmp < 2 × Σcs × mp(A) × mp(B)
     (Σmp = Σ des matchs joués de toutes les équipes = 2 × matchs du championnat,
      d'où le facteur 2 qui remplace la division par le nombre de matchs.)
*/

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

/* Seuil des règles (comparaison faite en entiers, voir ci-dessous). */
export const SEUIL_BM = 1.4;   // BM/m de chaque équipe strictement supérieur à 1,4
export const LIGNE_OVER = 1.5; // marché joué : Over 1.5 but

/* Journal : conservation 7 jours, purge automatique au-delà. */
export const JOURNAL_RETENTION_DAYS = 7;

const cmpInt = (a, b) => (a > b ? 1 : a < b ? -1 : 0);
const fr = n => String(n).replace('.', ',');

/** Statistiques agrégées d'un championnat, recalculées sur les équipes fournies. */
export function leagueStats(data, slug) {
  const teams = (data?.teams || []).filter(t => t.league === slug && t.mp > 0);
  if (!teams.length) return null;
  const totalMP = teams.reduce((s, t) => s + t.mp, 0);       // Σ matchs joués (2 par match)
  const totalGoals = teams.reduce((s, t) => s + t.gf, 0);    // Σ BM
  const totalGA = teams.reduce((s, t) => s + t.ga, 0);       // Σ BE
  const totalCS = teams.reduce((s, t) => s + (t.cs ?? 0), 0); // Σ cages inviolées
  if (!totalMP || totalGoals !== totalGA) return null;       // cohérence des compteurs
  const raw = data?.leagues?.[slug] || {};
  const meta = leagueMeta(slug) || {};
  const matchesPlayed = totalMP / 2;
  return {
    slug,
    name: raw.name || meta.name || slug,
    country: raw.country || meta.country || '',
    tier: meta.tier || raw.tier || '',
    teamsCount: teams.length,
    matchesPlayed,
    totalMP,
    totalGoals,
    totalCS,
    csPerMatch: totalCS / matchesPlayed,                    // Z (cages inviolées par match)
    source: raw.source || data?.source || '',
  };
}

/** Profil d'une équipe : BM/m, CS/m (X ou Y). */
export function teamProfile(team) {
  if (!team || !team.mp) return null;
  const mp = team.mp;
  return {
    id: team.id, name: team.name, league: team.league, mp,
    gf: team.gf, ga: team.ga, cs: team.cs ?? 0, pts: team.pts ?? null,
    bm: team.gf / mp, be: team.ga / mp, csPerMatch: (team.cs ?? 0) / mp,
  };
}

/**
 * Évalue une affiche A (domicile) – B (extérieur) du même championnat.
 * @returns {{
 *   status: 'bet'|'no-bet'|'insufficient',
 *   bet: null|{market:'Over 1.5 but', line:1.5},
 *   homeProfile, awayProfile, lg,
 *   conditions: Array<{key,label,pass,values}>,
 *   sumCS: number|null, meanCS: number|null,
 *   reason: string
 * }}
 */
export function evaluateMatch(home, away, lg) {
  const homeProfile = teamProfile(home);
  const awayProfile = teamProfile(away);
  const insufficient = reason => ({
    status: 'insufficient', bet: null, homeProfile, awayProfile, lg: lg || null,
    conditions: [], sumCS: null, meanCS: null, reason,
  });
  if (!home || !away) return insufficient('Équipe introuvable dans les données du championnat.');
  if (!home.mp || !away.mp) return insufficient('Matchs joués insuffisants pour calculer les moyennes.');
  if (!lg || !lg.totalMP || !lg.matchesPlayed) {
    return insufficient('Moyenne du championnat indisponible (données du championnat absentes ou incohérentes).');
  }

  const A = home, B = away;
  const csA = A.cs ?? 0, csB = B.cs ?? 0;
  // Condition 3 en entiers : csA/mpA + csB/mpB < ΣCS/matchs  ⟺  (csA·mpB + csB·mpA)·Σmp < 2·ΣCS·mpA·mpB
  const sumLeft = (csA * B.mp + csB * A.mp) * lg.totalMP;
  const sumRight = 2 * lg.totalCS * A.mp * B.mp;

  const conditions = [
    {
      key: 'bmHome',
      label: `BM/m de ${A.name} supérieur à ${fr(SEUIL_BM)} but/match`,
      pass: A.gf * 10 > 14 * A.mp,
      values: { value: A.gf / A.mp, threshold: SEUIL_BM },
    },
    {
      key: 'bmAway',
      label: `BM/m de ${B.name} supérieur à ${fr(SEUIL_BM)} but/match`,
      pass: B.gf * 10 > 14 * B.mp,
      values: { value: B.gf / B.mp, threshold: SEUIL_BM },
    },
    {
      key: 'csSum',
      label: `X + Y < Z (cages inviolées par match)`,
      pass: cmpInt(sumLeft, sumRight) < 0,
      values: { X: csA / A.mp, Y: csB / B.mp, sum: csA / A.mp + csB / B.mp, Z: lg.csPerMatch },
    },
  ];
  const pass = conditions.every(c => c.pass);
  return {
    status: pass ? 'bet' : 'no-bet',
    bet: pass ? { market: 'Over 1.5 but', line: LIGNE_OVER } : null,
    homeProfile, awayProfile, lg,
    conditions,
    sumCS: csA / A.mp + csB / B.mp,
    meanCS: lg.csPerMatch,
    reason: pass
      ? `Over 1.5 but : les deux équipes marquent plus de ${fr(SEUIL_BM)} but/match et X + Y < Z.`
      : 'Pas de pari : au moins une des trois conditions n\'est pas réunie.',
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
