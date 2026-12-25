/* Tests du moteur HoopRadar — configuration des deux captures (Spurs/Nets, Bulls/Heat). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATTACK_RANK_LIMIT, leagueStats, prepare, matchVerdict } from '../hoopradar/engine.mjs';

/* Ligue fictive dont la moyenne des totaux vaut exactement 225,2 :
   (101340 + 101340) / 900 = 225,2. Seuil sur 30 matchs : pf+pa = 6756. */
const LG = { totalGP: 900, totalPF: 101340, totalPA: 101340, muTotal: 225.2, name: 'NBA' };

function prof(id, gp, pf, pa, rankAtt) {
  const totalNum = pf + pa;
  const cmp = totalNum * LG.totalGP - (LG.totalPF + LG.totalPA) * gp;
  return {
    id, name: id, abbr: id, gp, pf, pa,
    p: pf / gp, pe: pa / gp, total: totalNum / gp,
    aboveMu: cmp > 0, belowMu: cmp < 0,
    vocation: cmp > 0 ? 'offensive' : cmp < 0 ? 'défensive' : 'neutre',
    rankAtt, rankDef: 15, rankTot: 15, lowSample: gp < 8,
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

test('NON JOUABLE : totaux de part et d\'autre de la moyenne', () => {
  const a = prof('A', 30, 3600, 3400, 3);   // au-dessus
  const b = prof('B', 30, 3100, 3200, 2);   // T = 210 < moyenne
  assert.equal(matchVerdict(a, b, LG).verdict, 'NONE');
});

test('VICTOIRE : deux totaux < moyenne, plus petit total gagne (des deux côtés)', () => {
  const a = prof('A', 30, 3200, 3300, 20);  // T = 216,7
  const b = prof('B', 30, 3100, 3200, 25);  // T = 210,0 -> vainqueur
  assert.equal(matchVerdict(a, b, LG).verdict, 'WIN');
  assert.equal(matchVerdict(a, b, LG).winner.id, 'B');
  assert.equal(matchVerdict(b, a, LG).winner.id, 'B');
});

test('VICTOIRE : comparaison par match (fractions), pas par totaux bruts', () => {
  const a = prof('A', 32, 3400, 3544, 20);  // T = 6944/32 = 217,0
  const b = prof('B', 28, 3100, 2948, 20);  // T = 6048/28 = 216,0 -> vainqueur malgré moins de matchs
  assert.equal(matchVerdict(a, b, LG).winner.id, 'B');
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
  assert.equal(prep.fixtures.length, 1);
  assert.equal(prep.fixtures[0].home, 'A');
  const v = matchVerdict(prep.teamsById.A, prep.teamsById.B, prep.lg);
  assert.equal(v.verdict, 'OVER'); // deux totaux 220 > 210, rangs 1 et 2
  assert.equal(matchVerdict(prep.teamsById.D, prep.teamsById.A, prep.lg).verdict, 'NONE');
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
