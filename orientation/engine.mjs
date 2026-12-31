/* Moteur « Orientation Europe 2026-27 » — comparaison aux moyennes par équipe du championnat.
   Modèle descriptif, non calibré : aucune garantie de gain.
   Référence : μ = Σ buts marqués de toutes les équipes ÷ Σ matchs joués de toutes les équipes
   (buts par équipe et par match) ; 2μ = moyenne de buts par match du championnat.
   Comparaisons sur compteurs entiers (produits croisés), sans arrondi des moyennes. */

/* Ordre indicatif des 15 meilleurs championnats D1 européens couverts par le collecteur
   (les 16 ligues de data/top10-europe.json, hors Allsvenskan / Suède). Modifiable ici. */
export const TOP15 = [
  { slug: 'eng.1', name: 'Premier League', country: 'Angleterre' },
  { slug: 'esp.1', name: 'LaLiga', country: 'Espagne' },
  { slug: 'ita.1', name: 'Serie A', country: 'Italie' },
  { slug: 'ger.1', name: 'Bundesliga', country: 'Allemagne' },
  { slug: 'fra.1', name: 'Ligue 1', country: 'France' },
  { slug: 'ned.1', name: 'Eredivisie', country: 'Pays-Bas' },
  { slug: 'por.1', name: 'Primeira Liga', country: 'Portugal' },
  { slug: 'bel.1', name: 'Pro League', country: 'Belgique' },
  { slug: 'tur.1', name: 'Süper Lig', country: 'Turquie' },
  { slug: 'cze.1', name: 'Chance Liga', country: 'Tchéquie' },
  { slug: 'gre.1', name: 'Super League (Grèce)', country: 'Grèce' },
  { slug: 'aut.1', name: 'Bundesliga (Autriche)', country: 'Autriche' },
  { slug: 'pol.1', name: 'Ekstraklasa', country: 'Pologne' },
  { slug: 'rus.1', name: 'Premier Liga', country: 'Russie' },
  { slug: 'sui.1', name: 'Super League (Suisse)', country: 'Suisse' },
];

export const TOP15_SLUGS = new Set(TOP15.map(l => l.slug));
export const SEUIL_EQUILIBRE = 0.03; // écart d'équilibre sous lequel aucun dégagement n'est donné

const cmpInt = (a, b) => (a > b ? 1 : a < b ? -1 : 0);

/** Statistiques agrégées d'un championnat, calculées sur les 15 ligues retenues. */
export function leagueStats(data, slug) {
  const teams = (data?.teams || []).filter(t => t.league === slug && t.mp > 0);
  if (!teams.length) return null;
  const mp = teams.reduce((s, t) => s + t.mp, 0);       // 2 participations par rencontre
  const gf = teams.reduce((s, t) => s + t.gf, 0);
  const ga = teams.reduce((s, t) => s + t.ga, 0);
  const cs = teams.reduce((s, t) => s + t.cs, 0);
  if (gf !== ga) return null;                           // cohérence des compteurs
  const raw = data?.leagues?.[slug] || {};
  const meta = TOP15.find(l => l.slug === slug) || {};
  return {
    slug,
    name: raw.name || meta.name || slug,
    country: raw.country || meta.country || '',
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
  // Forces relatives normalisées : combien l'équipe est au-dessus (ou en dessous) de μ
  const rAtt = (bm - lg.mu) / lg.mu;
  const rDef = (lg.mu - be) / lg.mu;   // positif = défense meilleure que la moyenne
  // Équilibre = la plus faible des deux faces (le « talon d'Achille » normalisé)
  const balance = Math.min(rAtt, rDef);
  let profile = 'NEUTRE';
  if (attCmp > 0 && defCmp < 0) profile = 'DOMINANTE';
  else if (attCmp > 0 && defCmp > 0) profile = 'OUVERTE';
  else if (attCmp < 0 && defCmp < 0) profile = 'FERMÉE';
  else if (attCmp < 0 && defCmp > 0) profile = 'SUBIE';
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
    attCmp, defCmp, rAtt, rDef, balance, profile,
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

/** Probabilités Over/Under et 1X2 pour deux intensités indépendantes. */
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
    o15: 1 - cdf(p, 1), o25: 1 - cdf(p, 2), o35: 1 - cdf(p, 3),
    u25: cdf(p, 2), u35: cdf(p, 3),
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

const LINE = { OVER25: 'OVER25', UNDER35: 'UNDER35', NEUTRE: 'NEUTRE' };

/** Analyse complète d'une affiche (référence = comparaison globale à μ, split en contrôle). */
export function matchAnalysis(home, away, lg) {
  if (!home || !away || !lg || home.league !== away.league) return null;
  const mu = lg.mu, twoMu = 2 * mu;
  const faces = [
    { label: 'Attaque domicile', value: home.bm, cmp: home.attCmp, key: 'bm' },
    { label: 'Défense domicile', value: home.be, cmp: home.defCmp, key: 'be' },
    { label: 'Attaque extérieur', value: away.bm, cmp: away.attCmp, key: 'bm' },
    { label: 'Défense extérieur', value: away.be, cmp: away.defCmp, key: 'be' },
  ];
  const overFaces = faces.filter(f => f.cmp > 0).length;
  const underFaces = faces.filter(f => f.cmp < 0).length;
  const deltaFaces = overFaces - underFaces;

  const lamH = (home.bm + away.be) / 2;
  const lamA = (away.bm + home.be) / 2;
  const global = probabilities(lamH, lamA);
  const deltaGoals = global.lambda - twoMu;

  // Verdict : majorité de faces sous μ ET projection sous la moyenne → UNDER 3,5 ;
  // majorité de faces au-dessus ET projection au-dessus → OVER 2,5 ; sinon NEUTRE.
  let orientation = LINE.NEUTRE;
  if (deltaFaces <= -1 && deltaGoals < 0) orientation = LINE.UNDER35;
  else if (deltaFaces >= 1 && deltaGoals > 0) orientation = LINE.OVER25;
  const strength = orientation === LINE.NEUTRE ? 'neutre'
    : (Math.abs(deltaFaces) >= 3 && Math.abs(deltaGoals) >= 0.25 ? 'fort' : 'léger');

  // Contrôle split Dom/Ext + contrôle cages (comme dans l'app Top 10 Cages)
  let split = null, cages = null;
  if (home.home && away.away) {
    const sH = (home.home.bm + away.away.be) / 2;
    const sA = (away.away.bm + home.home.be) / 2;
    split = { ...probabilities(sH, sA), lamHome: sH, lamAway: sA,
      deltaGoals: sH + sA - twoMu };
    const cagesSum = home.home.csRate + away.away.csRate;
    cages = {
      sum: cagesSum, avg: lg.csPerMatch,
      verdict: cagesSum > lg.csPerMatch ? LINE.UNDER35 : cagesSum < lg.csPerMatch ? 'OVER15' : '=',
    };
  }

  // Équipe la plus équilibrée / mieux placée pour gagner ou ne pas perdre
  const balDiff = home.balance - away.balance;
  const best = Math.abs(balDiff) < SEUIL_EQUILIBRE ? null : (balDiff > 0 ? home : away);
  const doubleChance = best ? (best === home ? '1X' : 'X2') : null;
  const doubleChanceP = best === home ? global.p1x : best === away ? global.px2 : null;
  const orientationP = orientation === LINE.OVER25 ? global.o25
    : orientation === LINE.UNDER35 ? global.u35 : null;

  return {
    home, away, lg, faces, overFaces, underFaces, deltaFaces,
    lamHome: lamH, lamAway: lamA, lambda: global.lambda, deltaGoals, twoMu,
    global, split, cages,
    orientation, strength,
    orientationP, orientationFair: orientationP ? 1 / orientationP : null,
    balDiff, best, doubleChance, doubleChanceP,
    doubleChanceFair: doubleChanceP ? 1 / doubleChanceP : null,
    lowSample: home.mp < 8 || away.mp < 8,
  };
}

/** Prépare les données des 15 ligues + index des équipes pour l'interface. */
export function prepare(data) {
  const leagues = {};
  const teamsById = {};
  for (const { slug } of TOP15) {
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
