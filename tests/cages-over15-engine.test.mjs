import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAGUES, leagueStats, evaluateMatch, prepare, evaluateByIds, purgeJournal,
} from '../cages-over15/engine.mjs';

/* Ligue fictive : 20 matchs (Σmp = 40), ΣCS = 12 → Z = 0,6 CS/match. */
const LG = { slug: 'eng.1', totalMP: 40, totalCS: 12, matchesPlayed: 20, csPerMatch: 0.6 };
const team = (id, name, mp, gf, cs) => ({ id, league: 'eng.1', name, mp, gf, ga: 0, cs, pts: 0 });

test('22 championnats, sans doublon, ceux de Vainqueur Net', () => {
  assert.equal(LEAGUES.length, 22);
  assert.equal(new Set(LEAGUES.map(l => l.slug)).size, 22);
  for (const slug of ['eng.1', 'eng.2', 'eng.3', 'eng.4', 'ita.2', 'sui.1']) {
    assert.ok(LEAGUES.some(l => l.slug === slug), `ligue manquante : ${slug}`);
  }
});

test('Over 1.5 but quand BM/m > 1,4 pour les deux et X + Y < Z', () => {
  // A : BM/m 1,5 (15/10), X = 3/10 = 0,3 ; B : BM/m 1,5, Y = 3/10 = 0,3 ; X+Y = 0,6 = Z → pas strictement inférieur
  const A = team('a', 'A', 10, 15, 2); // X = 0,2
  const B = team('b', 'B', 10, 15, 2); // Y = 0,2 → X+Y = 0,4 < 0,6
  const r = evaluateMatch(A, B, LG);
  assert.equal(r.status, 'bet');
  assert.equal(r.bet.market, 'Over 1.5 but');
  assert.equal(r.bet.line, 1.5);
  assert.equal(r.conditions.filter(c => c.pass).length, 3);
});

test('égalité X + Y = Z → pas de pari (strict)', () => {
  // X = 0,3 (3/10) et Y = 0,3 (3/10) : X+Y = 0,6 = Z exactement
  const A = team('a', 'A', 10, 15, 3);
  const B = team('b', 'B', 10, 15, 3);
  const r = evaluateMatch(A, B, LG);
  assert.equal(r.status, 'no-bet');
  assert.equal(r.bet, null);
  assert.equal(r.conditions[2].pass, false);
});

test('BM/m = 1,4 exactement n’est pas > 1,4 → pas de pari', () => {
  const A = team('a', 'A', 10, 14, 0); // BM/m = 1,4
  const B = team('b', 'B', 10, 20, 0); // BM/m = 2,0
  const r = evaluateMatch(A, B, LG);
  assert.equal(r.status, 'no-bet');
  assert.equal(r.conditions[0].pass, false);
  assert.equal(r.conditions[1].pass, true);
});

test('BM/m juste au-dessus du seuil (1,5 > 1,4) passe, et la règle reste exacte en entiers', () => {
  const A = team('a', 'A', 10, 15, 0);
  const B = team('b', 'B', 10, 15, 0);
  const r = evaluateMatch(A, B, LG);
  assert.equal(r.conditions[0].pass, true);
  assert.equal(r.conditions[1].pass, true);
});

test('comparaison X + Y < Z sur compteurs entiers (pas de dérive d’arrondi)', () => {
  // Z = 12/20 = 0,6. A: 2/7 ≈ 0,2857 ; B: 3/11 ≈ 0,2727 ; somme ≈ 0,5584 < 0,6 → passe.
  const A = team('a', 'A', 7, 11, 2);
  const B = team('b', 'B', 11, 16, 3);
  const r = evaluateMatch(A, B, LG);
  assert.equal(r.conditions[2].pass, true);
  // Cas limite : X + Y exactement égal à Z avec des dénominateurs différents.
  // Z = 12/20 ; A: 1/5 = 0,2 ; B: 4/10 = 0,4 ; somme = 0,6 → pas strictement inférieur.
  const A2 = team('a2', 'A2', 5, 10, 1);
  const B2 = team('b2', 'B2', 10, 20, 4);
  const r2 = evaluateMatch(A2, B2, LG);
  assert.equal(r2.conditions[2].pass, false);
  assert.equal(r2.status, 'no-bet');
});

test('données manquantes ou incohérentes → insufficient', () => {
  const A = team('a', 'A', 10, 15, 2);
  assert.equal(evaluateMatch(null, A, LG).status, 'insufficient');
  assert.equal(evaluateMatch(A, { ...A, mp: 0 }, LG).status, 'insufficient');
  assert.equal(evaluateMatch(A, A, null).status, 'insufficient');
});

test('leagueStats : Z = ΣCS ÷ matchs joués ; incohérence BM ≠ BE → null', () => {
  const data = {
    leagues: { 'eng.1': { name: 'PL', source: 'test' } },
    teams: [
      { id: 'a', league: 'eng.1', mp: 2, gf: 3, ga: 1, cs: 1 },
      { id: 'b', league: 'eng.1', mp: 2, gf: 1, ga: 3, cs: 0 },
    ],
  };
  const s = leagueStats(data, 'eng.1');
  assert.equal(s.matchesPlayed, 2);
  assert.equal(s.totalCS, 1);
  assert.equal(s.csPerMatch, 0.5);
  const bad = { teams: [{ id: 'a', league: 'eng.1', mp: 2, gf: 3, ga: 0, cs: 0 }] };
  assert.equal(leagueStats(bad, 'eng.1'), null);
});

test('evaluateByIds sur un instantané préparé', () => {
  const data = {
    leagues: {},
    teams: [
      { id: 'x', league: 'eng.1', name: 'X', mp: 10, gf: 15, ga: 5, cs: 2 },
      { id: 'y', league: 'eng.1', name: 'Y', mp: 10, gf: 15, ga: 5, cs: 2 },
      { id: 'z', league: 'eng.1', name: 'Z', mp: 10, gf: 10, ga: 10, cs: 6 },
      { id: 'w', league: 'eng.1', name: 'W', mp: 10, gf: 0, ga: 20, cs: 2 },
    ],
    fixtures: [],
  };
  const prep = prepare(data);
  const r = evaluateByIds(prep, 'eng.1', 'x', 'y');
  assert.equal(r.status, 'bet');
  assert.ok(Math.abs(r.sumCS - 0.4) < 1e-12);
});

test('journal : purge au-delà de 7 jours, conservation avant', () => {
  const now = new Date('2027-01-08T12:00:00Z');
  const entries = [
    { id: 'recent', createdAt: '2027-01-05T12:00:00Z' },
    { id: 'vieux', createdAt: '2026-12-20T12:00:00Z' },
    { id: 'invalide', createdAt: 'pas une date' },
  ];
  const { entries: kept, removed } = purgeJournal(entries, now);
  assert.deepEqual(kept.map(e => e.id), ['recent']);
  assert.equal(removed, 2);
});
