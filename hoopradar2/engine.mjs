/* Moteur « HoopRadar 2 » — verdicts NBA selon la définition du « rang » de l'utilisateur.
   Différence avec la V1 (hoopradar/) : le rang d'une équipe est son rang de vocation
   (attaque si offensive, défense si défensive) ; dans le cas défensif, la victoire
   n'est jouable que si plus petit total ET plus petit rang désignent la même équipe.
   Modèle descriptif, non calibré : aucune garantie de gain.

   Pour chaque équipe (saison en cours) :
   - P  = points marqués par match        (PF / GP)
   - PE = points encaissés par match      (PA / GP)
   - T  = P + PE                          (total par match)
   - moyenne NBA = moyenne des T des 30 équipes = (ΣPF + ΣPA) / ΣGP

   Les rangs sont ceux des captures : (x+) = rang d'attaque (P décroissant,
   1+ = meilleure attaque), (x-) = rang de défense (PE croissant,
   1- = meilleure défense). Le rang de total est croissant (1- = plus petit T).

   Règles (les trois captures) :
   - OVER : les deux équipes ont T > moyenne NBA ET un rang d'attaque < 16
     (« si les 2 équipes ont une somme P+PE > moyenne NBA et un rang < 16,
     alors on joue Over par rapport à la ligne du bookmaker » — Bulls/Heat).
   - VICTOIRE (plus petit total ET plus petit rang) : les deux équipes ont
     T < moyenne NBA (vocation défensive) : on joue la victoire de l'équipe
     ayant à la fois le plus petit total et le plus petit rang (de défense) ;
     si les deux critères désignent deux équipes différentes -> NON JOUABLE
     (différence avec la V1, qui joue le plus petit total dans tous les cas) — Spurs/Nets.
   - VICTOIRE (cas mixte) : une équipe offensive (T > moyenne) contre une
     défensive (T < moyenne) : on joue la victoire de l'équipe au PLUS GRAND
     total, uniquement si son rang de vocation est ≤ 12 ; si son rang
     dépasse 12, le match est NON JOUABLE — Rockets/76ers (confirmé).
   - Sinon : NON JOUABLE. Tout match hors configuration est déclaré non jouable.

   Le « rang » annoté sur les captures est le rang de vocation de l'équipe :
   rang d'attaque (x+) si offensive, rang de défense (x-) si défensive.

   Comparaisons exactes sur les compteurs entiers (produits croisés), comme
   dans GoalRadar : aucun arrondi des moyennes dans les décisions. */

export const ATTACK_RANK_LIMIT = 16; // rang d'attaque < 16 (capture Bulls/Heat)
export const MIXED_RANK_LIMIT = 12;  // cas mixte : rang de vocation ≤ 12 (capture Rockets/76ers)
export const SAMPLE_OK = 8;          // ≥ 8 matchs : échantillon « solide » (indicatif)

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
    muP: totalPF / totalGP,              // moyenne des P
    muPE: totalPA / totalGP,             // moyenne des PE
    muTotal: (totalPF + totalPA) / totalGP, // moyenne NBA des totaux T = P+PE
    source: data?.source || '',
  };
}

/** Profil d'une équipe + comparaison exacte de son total T à la moyenne NBA. */
export function teamProfile(team, lg) {
  const gp = team.gp || 0;
  if (!gp || !lg) return null;
  const totalNum = team.pf + team.pa;                       // T = totalNum / gp
  const cmpMu = cmpFrac(totalNum, gp, lg.totalPF + lg.totalPA, lg.totalGP);
  const aboveMu = cmpMu > 0;
  const belowMu = cmpMu < 0;
  return {
    id: team.id, name: team.name, abbr: team.abbr || team.id, city: team.city || '',
    gp, pf: team.pf, pa: team.pa, w: team.w ?? null, l: team.l ?? null,
    p: team.pf / gp, pe: team.pa / gp, total: totalNum / gp,
    aboveMu, belowMu,
    vocation: aboveMu ? 'offensive' : belowMu ? 'défensive' : 'neutre',
    rankAtt: null, rankDef: null, rankTot: null, rankVocation: null, // remplis par prepare()
    lowSample: gp < SAMPLE_OK,
  };
}

/** Rang de compétition (« 1224 ») : 1 + nombre d'équipes strictement meilleures. */
function assignRanks(profiles) {
  for (const t of profiles) {
    let att = 1, def = 1, tot = 1;
    for (const o of profiles) {
      if (o === t) continue;
      if (cmpFrac(o.pf, o.gp, t.pf, t.gp) > 0) att++;                    // P plus élevé
      if (cmpFrac(o.pa, o.gp, t.pa, t.gp) < 0) def++;                    // PE plus bas
      if (cmpFrac(o.pf + o.pa, o.gp, t.pf + t.pa, t.gp) < 0) tot++;      // total plus petit
    }
    t.rankAtt = att;
    t.rankDef = def;
    t.rankTot = tot;
    t.rankVocation = t.aboveMu ? att : t.belowMu ? def : null;
  }
}

/**
 * Rang de vocation d'une équipe (celui annoté sur les captures) :
 * rang d'attaque si offensive (T > moyenne), rang de défense si défensive
 * (T < moyenne), null si le total est exactement égal à la moyenne.
 */
export function vocationRank(team) {
  if (!team) return null;
  if (team.aboveMu) return team.rankAtt ?? null;
  if (team.belowMu) return team.rankDef ?? null;
  return null;
}

/**
 * Verdict HoopRadar pour une affiche (domicile/extérieur indifférents pour les règles).
 * 'OVER' = jouable Over (vs ligne du bookmaker) · 'WIN' = jouable victoire de `winner`
 * · 'NONE' = NON JOUABLE (hors configuration). Retourne null si données insuffisantes.
 */
export function matchVerdict(home, away, lg) {
  if (!home || !away || !lg || home.id === away.id) return null;
  if (!home.gp || !away.gp || home.rankAtt == null || away.rankAtt == null) return null;

  const overOk = home.aboveMu && away.aboveMu
    && home.rankAtt < ATTACK_RANK_LIMIT && away.rankAtt < ATTACK_RANK_LIMIT;
  const defOk = home.belowMu && away.belowMu;
  // Cas mixte (niveau 3) : une offensive contre une défensive.
  const mixedOk = (home.aboveMu && away.belowMu) || (away.aboveMu && home.belowMu);
  // Dans un cas mixte, l'équipe offensive a nécessairement le plus grand total
  // (son T > moyenne > T de l'adversaire) ; on la détermine par comparaison exacte.
  const cmpTot = cmpFrac(home.pf + home.pa, home.gp, away.pf + away.pa, away.gp);
  const largest = cmpTot > 0 ? home : cmpTot < 0 ? away : null;
  const largestRank = largest ? vocationRank(largest) : null;
  const mixedPlayable = mixedOk && largestRank != null && largestRank <= MIXED_RANK_LIMIT;
  // V2 — cas défensif : le gagnant doit cumuler plus petit total et plus petit rang de défense.
  const totalWinner = cmpTot < 0 ? home : cmpTot > 0 ? away : null;
  const rangWinner = defOk ? (home.rankDef < away.rankDef ? home : away.rankDef < home.rankDef ? away : null) : null;
  const defConcordant = defOk && totalWinner != null && totalWinner === rangWinner;

  let verdict = 'NONE';
  let winner = null;
  let winReason = null; // 'smallest' (finales défensives) | 'largest' (cas mixte) | null
  if (overOk) {
    verdict = 'OVER';
  } else if (defOk && defConcordant) {
    // V2 : plus petit total ET plus petit rang (défense) concordants sur la même équipe.
    verdict = 'WIN'; winner = totalWinner; winReason = 'smallest';
  } else if (mixedPlayable) {
    // Plus grand total du cas mixte, rang de vocation ≤ 12 (confirmé : au-delà -> NON JOUABLE).
    verdict = 'WIN';
    winner = largest;
    winReason = 'largest';
  }

  // Total projeté indicatif : moyenne des attaques/défenses croisées.
  // Sert à comparer à la ligne du bookmaker pour le verdict OVER (ne décide rien).
  const projectedTotal = (home.p + away.pe + away.p + home.pe) / 2;

  return {
    home, away, lg,
    verdict,               // 'OVER' | 'WIN' | 'NONE'
    winner,                // profil gagnant si verdict 'WIN', sinon null
    winReason,             // 'smallest' | 'largest' | null (si verdict 'WIN')
    overOk, defOk,
    mixedOk,               // cas mixte (une offensive, une défensive)
    mixedPlayable,         // cas mixte jouable : plus grand total avec rang ≤ 12
    defConcordant,         // cas défensif concordant : plus petit total et plus petit rang sur la même équipe
    totalWinner,           // équipe au plus petit total (cas défensif)
    rangWinner,            // équipe au plus petit rang de défense (cas défensif)
    largest,               // équipe au plus grand total (cas mixte)
    largestRank,           // son rang de vocation
    projectedTotal,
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
