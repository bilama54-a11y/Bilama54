/* Tests du moteur HoopDom — signal « domicile » (variante la plus proche de 75 %). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { T_HOME_LIMIT, T_AWAY_LIMIT, T_AWAY_HIGH_MIN, AWAY_RANK_DEF_MIN, DEF_RANK_LIMIT, MIN_RANK_GAP, leagueStats, prepare, domSignal } from '../hoopdom/engine.mjs';

const LG = { totalGP: 900, totalPF: 100000, totalPA: 100000, muTotal: 222.2, name: 'NBA' };

/* Profil construit à la main : total = (pf+pa)/gp, rang défensif imposé. */
function prof(id, gp, pf, pa, rankDef) {
  return {
    id, name: id, abbr: id, city: '', gp, pf, pa, w: null, l: null,
    p: pf / gp, pe: pa / gp, total: (pf + pa) / gp,
    aboveMu: false, belowMu: true, vocation: 'défensive',
    rankAtt: 15, rankDef, rankTot: 15, lowSample: false,
  };
}

test('constantes : union (profil visiteur bas OU haut+mauvaise défense)', () => {
  assert.equal(T_HOME_LIMIT, 227);
  assert.equal(T_AWAY_LIMIT, 220);        // profil bas : T < 220
  assert.equal(T_AWAY_HIGH_MIN, 228);     // profil haut : T >= 228
  assert.equal(AWAY_RANK_DEF_MIN, 21);    // profil haut : rang déf. >= 21
  assert.equal(DEF_RANK_LIMIT, 13);
  assert.equal(MIN_RANK_GAP, 8);
});

test('signal : les 4 conditions remplies -> pick = domicile', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);   // T = 213,3 < 227, rang 3 < 13
  const away = prof('AWY', 30, 3200, 3150, 11);  // T = 211,7 < 220, écart = 8
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, true);
  assert.equal(s.pick.id, 'HOM');
  assert.equal(s.passed, 4);
  assert.equal(s.gap, 8);
});

test('pas de signal si T domicile >= 227 (borne stricte)', () => {
  const home = prof('HOM', 30, 3400, 3410, 3);   // T = 227,0 exactement
  const away = prof('AWY', 30, 3200, 3150, 11);
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
  assert.equal(s.pick, null);
  assert.equal(s.conditions.find(c => c.id === 'tHome').ok, false);
  assert.equal(s.passed, 3);
});

test('pas de signal si T visiteur = 220 (ni profil bas < 220, ni profil haut >= 228)', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);
  const away = prof('AWY', 30, 3300, 3300, 11);  // T = 220,0 exactement
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
  assert.equal(s.awayProfile, null);
  assert.equal(s.conditions.find(c => c.id === 'tAway').ok, false);
});

test('union : profil visiteur haut + mauvaise défense -> signal', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);    // T = 213,3 < 227, rang 3 < 13
  const away = prof('AWY', 30, 3450, 3400, 24);   // T = 228,3 >= 228, rang 24 >= 21, écart = 21
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, true);
  assert.equal(s.pick.id, 'HOM');
  assert.equal(s.awayProfile, 'high-bad');
});

test('union : profil haut exige T >= 228 ET rang déf. >= 21 (les deux)', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);
  const away = prof('AWY', 30, 3450, 3400, 20);   // T = 228,3 >= 228 mais rang 20 < 21
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
  assert.equal(s.awayProfile, null);
  assert.equal(s.conditions.find(c => c.id === 'tAway').ok, false);
});

test('union : T visiteur dans [220, 228) -> aucun profil', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);
  const away = prof('AWY', 30, 3350, 3350, 25);   // T = 223,3, ni < 220 ni >= 228
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
  assert.equal(s.awayProfile, null);
});

test('union : profil bas (T < 220) toujours accepté', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);
  const away = prof('AWY', 30, 3200, 3150, 11);   // T = 211,7 < 220
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, true);
  assert.equal(s.awayProfile, 'low');
});

test('pas de signal si rang défensif domicile >= 13 (borne stricte)', () => {
  const home = prof('HOM', 30, 3300, 3100, 13);  // rang 13, pas < 13
  const away = prof('AWY', 30, 3200, 3150, 21);  // écart = 8 (les 3 autres conditions passent)
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
  assert.equal(s.conditions.find(c => c.id === 'rankHome').ok, false);
  assert.equal(s.passed, 3);
});

test('pas de signal si écart de rang < 8 (borne stricte)', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);
  const away = prof('AWY', 30, 3200, 3150, 10);  // écart = 7
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
  assert.equal(s.conditions.find(c => c.id === 'gap').ok, false);
});

test('bornes exactes acceptées : rang 12, écart 8, T juste sous les seuils', () => {
  const home = prof('HOM', 30, 3300, 3100, 12);  // rang 12 < 13
  const away = prof('AWY', 30, 3200, 3150, 20);  // écart = 8
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, true);
  assert.equal(s.pick.id, 'HOM');
});

test('rang domicile égal au visiteur : jamais de signal (inférieur strict)', () => {
  const home = prof('HOM', 30, 3300, 3100, 3);
  const away = prof('AWY', 30, 3200, 3150, 3);   // écart = 0
  const s = domSignal(home, away, LG);
  assert.equal(s.signal, false);
});

test('données insuffisantes -> null', () => {
  assert.equal(domSignal(null, prof('AWY', 30, 3200, 3150, 11), LG), null);
  assert.equal(domSignal(prof('HOM', 0, 0, 0, 3), prof('AWY', 30, 3200, 3150, 11), LG), null);
  assert.equal(domSignal(prof('HOM', 30, 3300, 3100, 3), prof('HOM', 30, 3300, 3100, 3), LG), null);
});

test('prepare() : rangs de compétition sur PE croissant (1 = meilleure défense)', () => {
  const data = {
    season: '2026-27', updatedAt: '2026-12-25T00:00:00Z', source: 'test',
    teams: [
      { id: 'A', name: 'A', abbr: 'A', gp: 30, pf: 3300, pa: 3000, w: 20, l: 10 }, // PE = 100
      { id: 'B', name: 'B', abbr: 'B', gp: 30, pf: 3300, pa: 3150, w: 15, l: 15 }, // PE = 105
      { id: 'C', name: 'C', abbr: 'C', gp: 30, pf: 3300, pa: 3300, w: 10, l: 20 }, // PE = 110
    ],
    fixtures: [{ homeId: 'A', awayId: 'C', home: 'A', away: 'C', date: '2026-12-26', time: '20:00' }],
  };
  const prep = prepare(data);
  assert.equal(prep.teamsById['A'].rankDef, 1);
  assert.equal(prep.teamsById['B'].rankDef, 2);
  assert.equal(prep.teamsById['C'].rankDef, 3);
  assert.equal(prep.fixtures.length, 1);
});

test('prepare() : égalité parfaite de PE -> même rang de compétition', () => {
  const data = {
    teams: [
      { id: 'A', name: 'A', abbr: 'A', gp: 30, pf: 3300, pa: 3000, w: 20, l: 10 },
      { id: 'B', name: 'B', abbr: 'B', gp: 30, pf: 3300, pa: 3000, w: 20, l: 10 },
      { id: 'C', name: 'C', abbr: 'C', gp: 30, pf: 3300, pa: 3300, w: 10, l: 20 },
    ],
    fixtures: [],
  };
  const prep = prepare(data);
  assert.equal(prep.teamsById['A'].rankDef, 1);
  assert.equal(prep.teamsById['B'].rankDef, 1);
  assert.equal(prep.teamsById['C'].rankDef, 3);
});

test('leagueStats() : moyenne des totaux sur les compteurs bruts', () => {
  const data = {
    teams: [
      { id: 'A', name: 'A', abbr: 'A', gp: 10, pf: 1100, pa: 1050, w: 6, l: 4 },
      { id: 'B', name: 'B', abbr: 'B', gp: 10, pf: 1000, pa: 1000, w: 5, l: 5 },
    ],
    fixtures: [],
  };
  const lg = leagueStats(data);
  assert.equal(lg.totalGP, 20);
  assert.equal(lg.muTotal, (1100 + 1050 + 1000 + 1000) / 20);
});
