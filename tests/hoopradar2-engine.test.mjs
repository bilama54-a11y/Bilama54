/* Tests du moteur HoopRadar 2 (rang de l'utilisateur) — captures Spurs/Nets, Bulls/Heat,
   Rockets/76ers, plus la différence V2/V1 : cas défensif concordant requis. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTACK_RANK_LIMIT, MIXED_RANK_LIMIT, vocationRank, leagueStats, prepare, matchVerdict } from '../hoopradar2/engine.mjs';

/* Ligue fictive dont la moyenne des totaux vaut exactement 225,2 :
   (101340 + 101340) / 900 = 225,2. Seuil sur 30 matchs : pf+pa = 6756. */
const LG = { totalGP: 900, totalPF: 101340, totalPA: 101340, muTotal: 225.2, name: 'NBA' };

function prof(id, gp, pf, pa, rankAtt, rankDef = 15) {
  const totalNum = pf + pa;
  const cmp = totalNum * LG.totalGP - (LG.totalPF + LG.totalPA) * gp;
  const aboveMu = cmp > 0, belowMu = cmp < 0;
  return {
    id, name: id, abbr: id, gp, pf, pa,
    p: pf / gp, pe: pa / gp, total: totalNum / gp,
    aboveMu, belowMu,
    vocation: aboveMu ? 'offensive' : belowMu ? 'défensive' : 'neutre',
    rankAtt, rankDef, rankTot: 15,
    rankVocation: aboveMu ? rankAtt : belowMu ? rankDef : null,
    lowSample: gp < 8,
  };
}

test('constante : rang d\'attaque < 16 (capture Bulls/Heat)', () => {
  assert.equal(ATTACK_RANK_LIMIT, 16);
});

test('OVER : deux totaux > moyenne NBA et rangs d\'attaque < 16', () => {
  const a = prof('A', 30, 3600, 3400, 3);   // T = 233,3 > 225,2
  const b = prof('B', 30, 3500, 3500, 15);  // T = 233,3 > 225,2, rang 15 < 16
  const v = matchVerdict(a, b, LG);
  assert.equal(v.verdict, 'OVER');
  assert.equal(v.winner, null);
});

test('OVER refusé si un rang d\'attaque vaut 16 (borne stricte < 16)', () => {
  const a = prof('A', 30, 3600, 3400, 3);
  const b = prof('B', 30, 3500, 3500, 16);
  assert.equal(matchVerdict(a, b, LG).verdict, 'NONE');
});

test('cas mixte : plus grand total avec rang ≤ 12 -> VICTOIRE de l\'offensive', () => {
  const a = prof('A', 30, 3600, 3400, 3);   // au-dessus, rang de vocation 3
  const b = prof('B', 30, 3100, 3200, 2, 14); // T = 210 < moyenne, défensive
  const v = matchVerdict(a, b, LG);
  assert.equal(v.verdict, 'WIN');
  assert.equal(v.winner.id, 'A');
  assert.equal(v.winReason, 'largest');
  assert.equal(v.mixedOk, true);
  assert.equal(v.mixedPlayable, true);
  assert.equal(matchVerdict(b, a, LG).winner.id, 'A'); // ordre domicile/extérieur indifférent
});

test('constante + rang de vocation : ≤ 12 (capture Rockets/76ers)', () => {
  assert.equal(MIXED_RANK_LIMIT, 12);
  const off = prof('OFF', 30, 3600, 3400, 2, 9);   // offensive : rang d'attaque
  const def = prof('DEF', 30, 3100, 3200, 22, 14); // défensive : rang de défense
  const eq = prof('EQ', 30, 3400, 3356, 5, 6);     // total = moyenne : neutre
  assert.equal(vocationRank(off), 2);
  assert.equal(vocationRank(def), 14);
  assert.equal(vocationRank(eq), null);
  assert.equal(off.rankVocation, 2);
  assert.equal(def.rankVocation, 14);
});

test('cas mixte : rang exactement 12 (borne incluse) -> jouable', () => {
  const a = prof('A', 30, 3600, 3400, 12);  // offensive, rang 12
  const b = prof('B', 30, 3100, 3200, 2, 14);
  const v = matchVerdict(a, b, LG);
  assert.equal(v.verdict, 'WIN');
  assert.equal(v.winner.id, 'A');
  assert.equal(v.largestRank, 12);
});

test('cas mixte NON JOUABLE : rang du plus grand total > 12 (confirmé par l\'utilisateur)', () => {
  const a = prof('A', 30, 3600, 3400, 13);  // offensive, rang 13 > 12
  const b = prof('B', 30, 3100, 3200, 2, 14);
  const v = matchVerdict(a, b, LG);
  assert.equal(v.verdict, 'NONE');
  assert.equal(v.winner, null);
  assert.equal(v.mixedOk, true);
  assert.equal(v.mixedPlayable, false);
  assert.equal(v.largestRank, 13);
});

test('VICTOIRE (V2) : plus petit total ET plus petit rang concordants (des deux côtés)', () => {
  const a = prof('A', 30, 3200, 3300, 20, 10);  // T = 216,7, rang déf 10
  const b = prof('B', 30, 3100, 3200, 25, 3);   // T = 210,0, rang déf 3 -> vainqueur concordant
  const v = matchVerdict(a, b, LG);
  assert.equal(v.verdict, 'WIN');
  assert.equal(v.winReason, 'smallest');
  assert.equal(v.defConcordant, true);
  assert.equal(v.winner.id, 'B');
  assert.equal(matchVerdict(b, a, LG).winner.id, 'B');
});

test('VICTOIRE : comparaison par match (fractions), pas par totaux bruts', () => {
  const a = prof('A', 32, 3400, 3544, 20, 20);  // T = 6944/32 = 217,0, rang déf 20
  const b = prof('B', 28, 3100, 2948, 20, 3);   // T = 6048/28 = 216,0, rang déf 3 -> vainqueur concordant
  const v = matchVerdict(a, b, LG);
  assert.equal(v.winner.id, 'B');
  assert.equal(v.defConcordant, true);
});

test('V2 NON JOUABLE (cas défensif discordant) : plus petit total et plus petit rang ne désignent pas la même équipe', () => {
  const a = prof('A', 30, 3100, 3200, 25, 14);  // T = 210,0 (plus petit total), rang déf 14
  const b = prof('B', 30, 3200, 3300, 20, 3);   // T = 216,7, rang déf 3 (plus petit rang)
  const v = matchVerdict(a, b, LG);
  assert.equal(v.verdict, 'NONE');
  assert.equal(v.defConcordant, false);
  assert.equal(v.totalWinner.id, 'A');
  assert.equal(v.rangWinner.id, 'B');
});

test('NON JOUABLE : totaux exactement égaux sous la moyenne', () => {
  const a = prof('A', 30, 3200, 3300, 20);  // T = 6500/30 ≈ 216,7
  const b = prof('B', 30, 3250, 3250, 21);  // T = 6500/30, identique
  assert.equal(matchVerdict(a, b, LG).verdict, 'NONE');
});

test('NON JOUABLE : total exactement égal à la moyenne NBA', () => {
  const a = prof('A', 30, 3400, 3356, 1);   // pf+pa = 6756 -> T = 225,2 = moyenne
  const b = prof('B', 30, 3600, 3400, 2);   // au-dessus
  assert.equal(a.aboveMu, false);
  assert.equal(a.belowMu, false);
  assert.equal(matchVerdict(a, b, LG).verdict, 'NONE');
});

test('données insuffisantes : null', () => {
  const a = prof('A', 30, 3600, 3400, 3);
  assert.equal(matchVerdict(null, a, LG), null);
  assert.equal(matchVerdict(a, a, LG), null);
  const noRank = prof('B', 30, 3500, 3500, null);
  assert.equal(matchVerdict(a, noRank, LG), null);
});

test('total projeté indicatif', () => {
  const a = prof('A', 30, 3600, 3000, 1);   // P 120, PE 100
  const b = prof('B', 30, 3300, 3300, 2);   // P 110, PE 110
  const v = matchVerdict(a, b, LG);
  assert.equal(v.projectedTotal, (120 + 110 + 110 + 100) / 2);
});

test('prepare : rangs, vocation et moyenne sur mini-ligue', () => {
  const data = {
    teams: [
      { id: 'A', name: 'A', gp: 10, pf: 1200, pa: 1000 },  // P120 PE100 T220
      { id: 'B', name: 'B', gp: 10, pf: 1100, pa: 1100 },  // P110 PE110 T220
      { id: 'C', name: 'C', gp: 10, pf: 1000, pa: 1200 },  // P100 PE120 T220
      { id: 'D', name: 'D', gp: 10, pf: 900, pa: 900 },    // P90  PE90  T180
    ],
    fixtures: [
      { homeId: 'A', awayId: 'B', date: '2027-01-01', time: '20:00' },
      { homeId: 'X', awayId: 'B', date: '2027-01-01', time: '21:00' }, // inconnue -> filtrée
    ],
  };
  const prep = prepare(data);
  assert.equal(prep.lg.muTotal, 210);
  assert.equal(prep.teamsById.A.rankAtt, 1);
  assert.equal(prep.teamsById.D.rankAtt, 4);
  assert.equal(prep.teamsById.D.rankDef, 1);
  assert.equal(prep.teamsById.A.rankDef, 2);
  assert.equal(prep.teamsById.A.rankTot, 2); // égalité à 220 : rang 2 partagé
  assert.equal(prep.teamsById.D.vocation, 'défensive');
  assert.equal(prep.teamsById.A.vocation, 'offensive');
  assert.equal(prep.teamsById.A.rankVocation, 1); // offensive : rang d'attaque
  assert.equal(prep.teamsById.D.rankVocation, 1); // défensive : rang de défense
  assert.equal(prep.fixtures.length, 1);
  assert.equal(prep.fixtures[0].home, 'A');
  const v = matchVerdict(prep.teamsById.A, prep.teamsById.B, prep.lg);
  assert.equal(v.verdict, 'OVER'); // deux totaux 220 > 210, rangs 1 et 2
  // Cas mixte (niveau 3) : D défensive (T180) contre A offensive (T220, rang 1 ≤ 12)
  const mixte = matchVerdict(prep.teamsById.D, prep.teamsById.A, prep.lg);
  assert.equal(mixte.verdict, 'WIN');
  assert.equal(mixte.winner.id, 'A');
  assert.equal(mixte.winReason, 'largest');
});

test('leagueStats : ignore les équipes sans match', () => {
  const lg = leagueStats({ teams: [{ gp: 0, pf: 0, pa: 0 }, { gp: 10, pf: 1000, pa: 1000 }, { gp: 10, pf: 1200, pa: 1200 }] });
  assert.equal(lg.teamsCount, 2);
  assert.equal(lg.muTotal, 220);
});

/* ---- Reproduction des captures avec les chiffres réels du 25/12/2026 ----
   [tricode, matchs joués, P (points/match), PE (points encaissés/match)] */
const REAL30 = [
  ['BOS', 30, 113.6, 104.5], ['MIA', 30, 118.5, 116.8], ['PHI', 30, 110.3, 112.4],
  ['ATL', 29, 114.2, 111.4], ['DET', 30, 111.3, 108.3], ['ORL', 29, 109.6, 109.2],
  ['NYK', 30, 109.2, 107.3], ['CLE', 31, 115.3, 116.8], ['CHI', 30, 115.9, 118.9],
  ['IND', 30, 113.8, 112.7], ['TOR', 30, 111.3, 112.4], ['CHA', 29, 104.8, 108.7],
  ['BKN', 30, 109.8, 114.2], ['WAS', 31, 108.9, 115.1], ['MIL', 32, 109.2, 119.9],
  ['SAS', 32, 115.6, 105.7], ['LAL', 30, 117.1, 112.4], ['HOU', 30, 118.2, 109.0],
  ['MIN', 31, 115.5, 108.5], ['MEM', 32, 115.5, 108.8], ['DAL', 29, 114.3, 111.9],
  ['DEN', 28, 116.1, 114.9], ['POR', 30, 112.9, 110.4], ['OKC', 30, 113.2, 110.8],
  ['GSW', 30, 113.2, 113.7], ['PHX', 30, 112.0, 113.6], ['UTA', 31, 111.4, 117.3],
  ['NOP', 32, 112.3, 118.6], ['LAC', 29, 108.3, 115.8], ['SAC', 29, 106.8, 118.7],
];
const realPrep = prepare({
  teams: REAL30.map(([id, gp, p, pe]) => ({
    id, name: id, gp, pf: Math.round(p * gp), pa: Math.round(pe * gp),
  })),
  fixtures: [],
});

test('capture 1 (Spurs/Nets) : rangs annotés reproduits', () => {
  const t = realPrep.teamsById;
  assert.equal(t.SAS.rankAtt, 6);   // P = 115,6 (6+)
  assert.equal(t.SAS.rankDef, 2);   // PE = 105,7 (2-)
  assert.equal(t.BKN.rankAtt, 23);  // P = 109,8 (23+)
  assert.equal(t.BKN.rankDef, 20);  // PE = 114,2 (20-)
  assert.ok(Math.abs(realPrep.lg.muTotal - 225.25) < 0.1);
  assert.equal(t.SAS.belowMu, true);   // 221,3 < moyenne NBA
  assert.equal(t.BKN.belowMu, true);   // 224,0 < moyenne NBA
});

test('capture 1 (Spurs/Nets) : verdict Victoire pour les Spurs (plus petit total)', () => {
  const t = realPrep.teamsById;
  const v = matchVerdict(t.SAS, t.BKN, realPrep.lg);
  assert.equal(v.verdict, 'WIN');
  assert.equal(v.winReason, 'smallest');
  assert.equal(v.defConcordant, true); // Spurs : plus petit total (221,3) ET plus petit rang de défense (2-)
  assert.equal(v.winner.id, 'SAS');
  assert.equal(matchVerdict(t.BKN, t.SAS, realPrep.lg).winner.id, 'SAS');
});

test('capture 2 (Bulls/Heat) : rangs annotés et verdict Over', () => {
  const t = realPrep.teamsById;
  assert.equal(t.CHI.rankAtt, 5);   // P = 115,9 (5+)
  assert.equal(t.CHI.rankDef, 29);  // PE = 118,9 (29-)
  assert.equal(t.MIA.rankAtt, 1);   // P = 118,5 (1+)
  assert.equal(t.MIA.rankDef, 24);  // PE = 116,8 (24-)
  assert.equal(t.CHI.aboveMu, true);  // 234,8 > moyenne NBA
  assert.equal(t.MIA.aboveMu, true);  // 235,3 > moyenne NBA
  const v = matchVerdict(t.CHI, t.MIA, realPrep.lg);
  assert.equal(v.verdict, 'OVER');
  assert.equal(matchVerdict(t.MIA, t.CHI, realPrep.lg).verdict, 'OVER');
});

test('capture 3 (Rockets/76ers) : cas mixte, plus grand total avec rang ≤ 12 -> Victoire Rockets', () => {
  const t = realPrep.teamsById;
  assert.equal(t.HOU.rankAtt, 2);   // P = 118,2 (2+)
  assert.equal(t.HOU.rankDef, 8);   // PE = 109,0 (8-)
  assert.equal(t.HOU.aboveMu, true);  // T = 227,2 > moyenne NBA -> offensive
  assert.equal(t.PHI.rankAtt, 22);  // P = 110,3 (22+)
  assert.equal(t.PHI.rankDef, 14);  // PE = 112,4 (14-)
  assert.equal(t.PHI.belowMu, true);  // T = 222,7 < moyenne NBA -> défensive
  assert.equal(vocationRank(t.HOU), 2);  // annoté « Rocket = 227,2 (2+) »
  assert.equal(vocationRank(t.PHI), 14); // annoté « 76ers = 222,7 (14-) »
  const v = matchVerdict(t.HOU, t.PHI, realPrep.lg);
  assert.equal(v.verdict, 'WIN');
  assert.equal(v.winReason, 'largest');
  assert.equal(v.winner.id, 'HOU');
  assert.equal(v.largestRank, 2);
  assert.equal(matchVerdict(t.PHI, t.HOU, realPrep.lg).winner.id, 'HOU');
});

test('V2 vs V1 (exemple réel Knicks/Spurs) : critères discordants -> NON JOUABLE en V2', () => {
  const t = realPrep.teamsById;
  // NYK : plus petit total (216,5) mais rang de défense 3 ; SAS : rang de défense 2, total 221,3.
  // La V1 jouerait la victoire des Knicks (plus petit total) ; la V2 déclare le match non jouable.
  const v = matchVerdict(t.NYK, t.SAS, realPrep.lg);
  assert.equal(t.NYK.belowMu && t.SAS.belowMu, true);
  assert.equal(v.verdict, 'NONE');
  assert.equal(v.defConcordant, false);
  assert.equal(v.totalWinner.id, 'NYK');
  assert.equal(v.rangWinner.id, 'SAS');
});
