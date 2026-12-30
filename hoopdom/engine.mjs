/* Moteur « HoopDom » — détection du signal « domicile » NBA.

   Hypothèse vérifiée (analyses/2026-12-30_hypothese-domicile-t227-rangdef.md) :
   « En NBA, lorsque l'équipe qui reçoit a un total P+PE < 227, un rang défensif
     < 17 et un rang défensif inférieur à celui de l'équipe visiteuse, l'équipe
     qui reçoit gagne dans plus de 75 % des cas. »

   Le balayage de 864 variantes (scripts/verify_hypothese_variantes.py) a montré
   qu'aucune combinaison n'atteint 75 % ; la plus proche est la variante stricte
   ci-dessous, qui ressort à 74,0 % sur 1947-2025 (n = 9 045), 71,3 % sur
   2000-2025, 70,9 % sur 2010-2025. C'est cette variante que le moteur implémente
   (seuil de rang défensif relevé de < 5 à < 13 sur demande : quasi même taux,
   deux fois plus de matchs).

   UNION (option C, sur demande) : le profil visiteur accepte deux cas —
   T visiteur < 220 (profil bas) OU (T visiteur >= 228 ET rang défensif visiteur
   >= 21) (profil haut + mauvaise défense). Cette union ressort à 73,2 % sur
   1947-2025 (n = 10 577), 70,8 % sur 2000-2025 : quasi le taux de la variante
   stricte, avec davantage de matchs (notamment des signaux sur le snapshot
   actuel où le profil bas seul n'en donne aucun).

   Pour chaque équipe (saison en cours) :
   - P  = points marqués par match        (PF / GP)
   - PE = points encaissés par match      (PA / GP)
   - T  = P + PE                          (total par match)
   - rang défensif = rang de compétition sur PE croissant
     (1 + nombre d'équipes strictement meilleures), comme hoopradar/engine.mjs.

   Règles du signal (toutes doivent être vraies) :
   - T_domicile < 227
   - rang défensif domicile < 13  (parmi les 12 meilleures défenses)
   - écart de rang défensif ≥ 8   (rangDef_visiteur - rangDef_domicile ≥ 8)
   - profil visiteur : T_visiteur < 220  (profil bas)
     OU (T_visiteur >= 228 ET rang défensif visiteur >= 21)  (profil haut + mauvaise défense)

   Quand le signal est vrai, l'équipe la mieux placée pour gagner est le DOMICILE.
   Sinon : aucun signal (pas de pick). Modèle descriptif, non calibré sur les
   cotes : aucune garantie de gain.

   Comparaisons exactes sur les compteurs entiers (produits croisés), comme
   dans HoopRadar : aucun arrondi des moyennes dans les décisions. */

export const T_HOME_LIMIT = 227;       // T domicile < 227
export const T_AWAY_LIMIT = 220;       // profil visiteur A : T visiteur < 220
export const T_AWAY_HIGH_MIN = 228;    // profil visiteur B : T visiteur >= 228
export const AWAY_RANK_DEF_MIN = 21;   // profil visiteur B : rang défensif visiteur >= 21
export const DEF_RANK_LIMIT = 13;      // rang défensif domicile < 13 (top 12)
export const MIN_RANK_GAP = 8;         // écart de rang défensif ≥ 8
export const SAMPLE_OK = 8;            // ≥ 8 matchs : échantillon « solide » (indicatif)

const cmpFrac = (an, ad, bn, bd) => {
  const l = an * bd, r = bn * ad;
  return l > r ? 1 : l < r ? -1 : 0;
};

/** Statistiques de la ligue (NBA, 30 équipes) calculées sur les compteurs bruts. */
export function leagueStats(data) {
  const teams = (data?.teams || []).filter(t => t.gp > 0 && t.pf != null && t.pa != null);
  if (teams.length < 2) return null;
  const totalGP = teams.reduce((s, t) => s + t.gp, 0);
  const totalPF = teams.reduce((s, t) => s + t.pf, 0);
  const totalPA = teams.reduce((s, t) => s + t.pa, 0);
  return {
    name: 'NBA',
    teamsCount: teams.length,
    totalGP, totalPF, totalPA,
    muP: totalPF / totalGP,
    muPE: totalPA / totalGP,
    muTotal: (totalPF + totalPA) / totalGP,
    source: data?.source || '',
  };
}

/** Profil d'une équipe + comparaison exacte de son total T à la moyenne NBA. */
export function teamProfile(team, lg) {
  const gp = team.gp || 0;
  if (!gp || !lg) return null;
  const totalNum = team.pf + team.pa;
  const cmpMu = cmpFrac(totalNum, gp, lg.totalPF + lg.totalPA, lg.totalGP);
  return {
    id: team.id, name: team.name, abbr: team.abbr || team.id, city: team.city || '',
    gp, pf: team.pf, pa: team.pa, w: team.w ?? null, l: team.l ?? null,
    p: team.pf / gp, pe: team.pa / gp, total: totalNum / gp,
    aboveMu: cmpMu > 0, belowMu: cmpMu < 0,
    vocation: cmpMu > 0 ? 'offensive' : cmpMu < 0 ? 'défensive' : 'neutre',
    rankAtt: null, rankDef: null, rankTot: null, // remplis par assignRanks()
    lowSample: gp < SAMPLE_OK,
  };
}

/** Rang de compétition (« 1224 ») : 1 + nombre d'équipes strictement meilleures. */
function assignRanks(profiles) {
  for (const t of profiles) {
    let att = 1, def = 1, tot = 1;
    for (const o of profiles) {
      if (o === t) continue;
      if (cmpFrac(o.pf, o.gp, t.pf, t.gp) > 0) att++;               // P plus élevé
      if (cmpFrac(o.pa, o.gp, t.pa, t.gp) < 0) def++;               // PE plus bas
      if (cmpFrac(o.pf + o.pa, o.gp, t.pf + t.pa, t.gp) < 0) tot++; // total plus petit
    }
    t.rankAtt = att;
    t.rankDef = def;
    t.rankTot = tot;
  }
}

/**
 * Évaluation du signal « domicile » pour une affiche (domicile reçoit, visiteur se déplace).
 * Retourne null si les données sont insuffisantes (moins de 2 équipes, ou une équipe sans match).
 */
export function domSignal(home, away, lg) {
  if (!home || !away || !lg || home.id === away.id) return null;
  if (!home.gp || !away.gp || home.rankDef == null || away.rankDef == null) return null;

  const tHome = home.total, tAway = away.total;
  const rankDefHome = home.rankDef, rankDefAway = away.rankDef;
  const gap = rankDefAway - rankDefHome;

  // Comparaisons exactes sur les compteurs entiers (pas d'arrondi).
  const tHomeOk = cmpFrac(home.pf + home.pa, home.gp, T_HOME_LIMIT, 1) < 0;
  const rankHomeOk = rankDefHome < DEF_RANK_LIMIT;
  const gapOk = gap >= MIN_RANK_GAP;

  // Profil visiteur (union) : bas total (< 220) OU haut total (>= 228) + mauvaise défense (>= 21)
  const awayLowOk = cmpFrac(away.pf + away.pa, away.gp, T_AWAY_LIMIT, 1) < 0;
  const awayHighBadOk = cmpFrac(away.pf + away.pa, away.gp, T_AWAY_HIGH_MIN, 1) >= 0
    && rankDefAway >= AWAY_RANK_DEF_MIN;
  const tAwayOk = awayLowOk || awayHighBadOk;
  const awayProfile = awayLowOk ? 'low' : awayHighBadOk ? 'high-bad' : null;

  const conditions = [
    { id: 'tHome', label: `T domicile < ${T_HOME_LIMIT}`, ok: tHomeOk, value: tHome },
    { id: 'tAway', label: `Profil visiteur : T < ${T_AWAY_LIMIT}, ou T ≥ ${T_AWAY_HIGH_MIN} + rang déf. ≥ ${AWAY_RANK_DEF_MIN}`, ok: tAwayOk, value: tAway },
    { id: 'rankHome', label: `Rang déf. domicile < ${DEF_RANK_LIMIT}`, ok: rankHomeOk, value: rankDefHome },
    { id: 'gap', label: `Écart de rang déf. ≥ ${MIN_RANK_GAP}`, ok: gapOk, value: gap },
  ];
  const signal = conditions.every(c => c.ok);
  const passed = conditions.filter(c => c.ok).length;

  return {
    home, away, lg,
    signal,                       // true : les 4 conditions sont remplies
    pick: signal ? home : null,   // équipe la mieux placée pour gagner (domicile si signal)
    conditions,                   // checklist pour l'interface
    passed,                       // nombre de conditions remplies (0..4)
    tHome, tAway,
    rankDefHome, rankDefAway, gap,
    awayProfile,                  // 'low' | 'high-bad' | null (profil visiteur retenu)
    lowSample: home.lowSample || away.lowSample,
  };
}

/** Prépare ligue + profils classés + affiches pour l'interface. */
export function prepare(data) {
  const lg = leagueStats(data);
  if (!lg) return { lg: null, teamsById: {}, teams: [], fixtures: [], updatedAt: data?.updatedAt || null, source: data?.source || '' };
  const teams = (data.teams || []).filter(t => t.gp > 0).map(t => teamProfile(t, lg)).filter(Boolean);
  assignRanks(teams);
  const teamsById = Object.fromEntries(teams.map(t => [t.id, t]));
  const fixtures = (data?.fixtures || [])
    .filter(f => teamsById[f.homeId] && teamsById[f.awayId])
    .map(f => ({
      ...f,
      home: teamsById[f.homeId].name,
      away: teamsById[f.awayId].name,
    }))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return { lg, teamsById, teams, fixtures, updatedAt: data?.updatedAt || null, source: data?.source || '' };
}
