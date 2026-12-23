/* Moteur « GoalDuel 2026-27 » — détecteur de matchs prolifiques en buts.
   Copie identique de goalradar/engine.mjs : mêmes critères, mêmes verdicts.
   Modèle descriptif, non calibré : aucune garantie de gain.
   Référence : μ = Σ buts marqués de toutes les équipes ÷ Σ matchs joués de toutes les équipes
   (buts par équipe et par match) pour le championnat de l'affiche.
   Comparaisons sur compteurs entiers (produits croisés), sans arrondi des moyennes.

   Règles (A = domicile, B = extérieur, même championnat) :
   - OVER 1,5 : BM/m de A > μ ET BM/m de B > μ, ET exactement une des deux équipes
     avec BE/m ≥ 1,6, l'autre équipe avec BE/m ≤ 1,3.
   - UNDER 1,5 : BE/m de A < 1,3 ET BE/m de B < 1,3, ET au moins une équipe avec BM/m < 1.
   - Sinon : NO BET (aucun signal).
   Les deux règles sont mutuellement exclusives : l'OVER exige une équipe avec BE/m ≥ 1,6
   alors que l'UNDER impose BE/m < 1,3 aux deux équipes (et μ > 1 partout couvert ici).
   L'OVER est testé en premier. */

export const LEAGUES = [
  // --- 15 grands championnats D1 européens ---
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
  // --- 5 championnats D2 ---
  { slug: 'eng.2', name: 'Championship', country: 'Angleterre', tier: 'D2' },
  { slug: 'ger.2', name: '2. Bundesliga', country: 'Allemagne', tier: 'D2' },
  { slug: 'esp.2', name: 'Liga 2 (Segunda División)', country: 'Espagne', tier: 'D2' },
  { slug: 'fra.2', name: 'Ligue 2', country: 'France', tier: 'D2' },
  { slug: 'ita.2', name: 'Serie B', country: 'Italie', tier: 'D2' },
];

export const LEAGUE_SLUGS = new Set(LEAGUES.map(l => l.slug));

// Seuils des règles (valeurs décimales ; les comparaisons sont faites en entiers).
export const SEUIL_BE_OVER = 1.6;   // BE/m ≥ 1,6 compte comme « défense perméable » (OVER)
export const SEUIL_BE_UNDER = 1.3;  // BE/m < 1,3 exigé des deux équipes (UNDER)
export const SEUIL_BM_UNDER = 1.0;  // BM/m < 1 exigé d'au moins une équipe (UNDER)

const cmpInt = (a, b) => (a > b ? 1 : a < b ? -1 : 0);

/** Statistiques agrégées d'un championnat, calculées sur les 20 ligues retenues. */
export function leagueStats(data, slug) {
  const teams = (data?.teams || []).filter(t => t.league === slug && t.mp > 0);
  if (!teams.length) return null;
  const mp = teams.reduce((s, t) => s + t.mp, 0);       // 2 participations par rencontre
  const gf = teams.reduce((s, t) => s + t.gf, 0);
  const ga = teams.reduce((s, t) => s + t.ga, 0);
  const cs = teams.reduce((s, t) => s + t.cs, 0);
  if (gf !== ga) return null;                           // cohérence des compteurs
  const raw = data?.leagues?.[slug] || {};
  const meta = LEAGUES.find(l => l.slug === slug) || {};
  return {
    slug,
    name: raw.name || meta.name || slug,
    country: raw.country || meta.country || '',
    tier: meta.tier || '',
    teamsCount: teams.length,
    matchesPlayed: mp / 2,
    totalMP: mp,
    totalGoals: gf,
    totalCleanSheets: cs,
    mu: gf / mp,                                        // buts / équipe / match
    avgGoalsPerMatch: gf / (mp / 2),                    // 2μ
    csPerMatch: cs / (mp / 2),
    source: raw.source || data?.source || '',
  };
}

/** Comparaison exacte moyenne d'une équipe vs μ du championnat, sans arrondi. */
function compareToMu(num, den, totalNum, totalDen) {
  return cmpInt(num * totalDen, totalNum * den);
}

/** Profil d'une équipe relatif à la moyenne de son championnat. */
export function teamProfile(team, lg) {
  const mp = team.mp || 0;
  if (!mp || !lg) return null;
  const bm = team.gf / mp;
  const be = team.ga / mp;
  const attCmp = compareToMu(team.gf, mp, lg.totalGoals, lg.totalMP);
  const defCmp = compareToMu(team.ga, mp, lg.totalGoals, lg.totalMP);
  const split = side => {
    const s = team[side];
    if (!s || !s.mp) return null;
    return {
      mp: s.mp, bm: s.gf / s.mp, be: s.ga / s.mp,
      csRate: (s.cs ?? 0) / s.mp, total: (s.gf + s.ga) / s.mp,
    };
  };
  return {
    id: team.id, name: team.name, league: team.league, mp,
    gf: team.gf, ga: team.ga, cs: team.cs ?? 0, form: team.form || '',
    ppg: team.pts != null ? team.pts / mp : null,
    bm, be, delta: bm - be, total: bm + be, csRate: (team.cs ?? 0) / mp,
    attCmp, defCmp,
    home: split('home'), away: split('away'),
  };
}

/** Loi de Poisson tronquée à 30 buts (masse résiduelle négligeable pour λ ≤ 5). */
export function poissonPmf(lambda, max = 30) {
  const p = [Math.exp(-lambda)];
  for (let k = 1; k <= max; k++) p.push(p[k - 1] * lambda / k);
  return p;
}
const cdf = (p, k) => p.slice(0, k + 1).reduce((s, v) => s + v, 0);

/** Probabilités Over/Under 1,5 et 1X2 pour deux intensités indépendantes (contexte). */
export function probabilities(lamHome, lamAway) {
  const tot = lamHome + lamAway;
  const p = poissonPmf(tot);
  const ph = poissonPmf(lamHome), pa = poissonPmf(lamAway);
  let p1 = 0, px = 0, p2 = 0;
  for (let i = 0; i < ph.length; i++) {
    for (let j = 0; j < pa.length; j++) {
      const w = ph[i] * pa[j];
      if (i > j) p1 += w;
      else if (i === j) px += w;
      else p2 += w;
    }
  }
  return {
    o15: 1 - cdf(p, 1), u15: cdf(p, 1),
    o25: 1 - cdf(p, 2), u25: cdf(p, 2),
    p1, px, p2, p1x: p1 + px, px2: p2 + px,
    lambda: tot,
  };
}

export function kellyQuarter(prob, odds) {
  if (!(prob > 0 && prob < 1) || !(odds > 1)) return null;
  const b = odds - 1;
  const f = (prob * b - (1 - prob)) / b;
  return Math.max(0, f / 4);
}

/** BE/m ≥ 1,6 ? Comparaison exacte : ga/mp ≥ 16/10 ⇔ ga × 10 ≥ 16 × mp. */
export function isLeaky(team) {
  return team.ga * 10 >= 16 * team.mp;
}

/** BE/m < 1,3 ? Comparaison exacte : ga/mp < 13/10 ⇔ ga × 10 < 13 × mp. */
export function isTight(team) {
  return team.ga * 10 < 13 * team.mp;
}

/** BE/m ≤ 1,3 ? Comparaison exacte : ga/mp ≤ 13/10 ⇔ ga × 10 ≤ 13 × mp. */
export function isAtMost13(team) {
  return team.ga * 10 <= 13 * team.mp;
}

/** BM/m < 1 ? Comparaison exacte : gf < mp. */
export function isSterile(team) {
  return team.gf < team.mp;
}

/** BM/m > μ ? Comparaison exacte sur compteurs (gf × ΣMP > ΣGF × mp). */
export function isAboveMu(team, lg) {
  return team.gf * lg.totalMP > lg.totalGoals * team.mp;
}

/**
 * Verdict GoalRadar pour une affiche (A = domicile, B = extérieur, même championnat).
 * Retourne null si les équipes ne sont pas du même championnat ou données insuffisantes.
 */
export function matchVerdict(home, away, lg) {
  if (!home || !away || !lg || home.league !== away.league || home.league !== lg.slug) return null;
  if (!home.mp || !away.mp) return null;

  const aboveA = isAboveMu(home, lg);
  const aboveB = isAboveMu(away, lg);
  // OVER : exactement une équipe avec BE/m ≥ 1,6 et l'autre avec BE/m ≤ 1,3.
  const leakyA = isLeaky(home);
  const leakyB = isLeaky(away);
  const atMost13A = isAtMost13(home);
  const atMost13B = isAtMost13(away);
  const leakyCount = (leakyA ? 1 : 0) + (leakyB ? 1 : 0);
  const overDefOk = (leakyA && !leakyB && atMost13B) || (leakyB && !leakyA && atMost13A);
  const overOk = aboveA && aboveB && overDefOk;

  const tightA = isTight(home);
  const tightB = isTight(away);
  const sterileA = isSterile(home);
  const sterileB = isSterile(away);
  const underOk = tightA && tightB && (sterileA || sterileB);

  let verdict = 'NOBET';
  if (overOk) verdict = 'OVER15';
  else if (underOk) verdict = 'UNDER15';

  // Contexte Poisson (indicatif, ne change pas le verdict par règles)
  // Calculé depuis les compteurs bruts (gf/ga/mp) : fonctionne avec les
  // enregistrements JSON comme avec les profils préparés.
  const lamH = (home.gf / home.mp + away.ga / away.mp) / 2;
  const lamA = (away.gf / away.mp + home.ga / home.mp) / 2;
  const global = probabilities(lamH, lamA);
  const prob = verdict === 'OVER15' ? global.o15 : verdict === 'UNDER15' ? global.u15 : null;

  return {
    home, away, lg,
    verdict,
    // Détail des conditions (pour l'affichage et les tests)
    aboveA, aboveB, leakyA, leakyB, atMost13A, atMost13B,
    leakyCount, overDefOk, overOk,
    tightA, tightB, sterileA, sterileB, underOk,
    lamHome: lamH, lamAway: lamA, lambda: global.lambda,
    global, prob,
    fair: prob ? 1 / prob : null,
    lowSample: home.mp < 8 || away.mp < 8,
  };
}

/** Prépare les données des 20 ligues + index des équipes pour l'interface. */
export function prepare(data) {
  const leagues = {};
  const teamsById = {};
  for (const { slug } of LEAGUES) {
    const lg = leagueStats(data, slug);
    if (!lg) continue;
    leagues[slug] = lg;
    for (const t of (data?.teams || []).filter(x => x.league === slug)) {
      const p = teamProfile(t, lg);
      if (p) teamsById[p.id] = p;
    }
  }
  const fixtures = (data?.fixtures || [])
    .filter(f => leagues[f.league] && teamsById[f.homeId] && teamsById[f.awayId])
    .map(f => ({ ...f, lg: leagues[f.league] }));
  return { leagues, teamsById, fixtures, updatedAt: data?.updatedAt || null, source: data?.source || '' };
}
