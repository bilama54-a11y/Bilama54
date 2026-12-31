import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEAGUES, LEAGUE_SLUGS, leagueStats, teamProfile, expectedAverage, matchVerdict, detectMatches, UNDER_SUM_MAX } from '../xgmatch/engine.mjs';
import { FALLBACK_DATA } from '../xgmatch/fallback.js';

const data = JSON.parse(readFileSync(new URL('../data/xgmatch-europe.json', import.meta.url), 'utf8'));

test('21 championnats : 15 D1 + 6 D2 (dont Eerste Divisie)', () => {
  assert.equal(LEAGUES.length, 21);
  assert.equal(LEAGUE_SLUGS.size, 21);
  assert.equal(LEAGUES.filter(l => l.tier === 'D1').length, 15);
  assert.deepEqual(LEAGUES.filter(l => l.tier === 'D2').map(l => l.slug).sort(),
    ['eng.2', 'esp.2', 'fra.2', 'ger.2', 'ita.2', 'ned.2']);
  for (const { slug } of LEAGUES) {
    assert.ok(data.leagues[slug], `championnat absent du JSON : ${slug}`);
    assert.ok(leagueStats(data, slug), `statistiques calculables : ${slug}`);
  }
});

test('l’instantané hors-ligne couvre les 21 championnats', () => {
  assert.equal(Object.keys(FALLBACK_DATA.leagues).length, 21);
  assert.ok(FALLBACK_DATA.fixtures.length > 0);
});

test('MA = buts marqués/match, EA = buts encaissés/match', () => {
  const p = teamProfile({ id: 'x', name: 'X', league: 'eng.1', mp: 10, gf: 15, ga: 11 });
  assert.equal(p.bm, 1.5);
  assert.equal(p.be, 1.1);
});

test('C = (MA + EB)/2 + (MB + EA)/2', () => {
  const A = { bm: 2, be: 1 }, B = { bm: 1, be: 3 };
  // (2+3)/2 + (1+1)/2 = 2.5 + 1 = 3.5
  assert.equal(expectedAverage(A, B), 3.5);
});

test('D = buts par match du championnat = ΣBM ÷ (ΣMJ/2)', () => {
  const lg = leagueStats(data, 'eng.1');
  assert.ok(Math.abs(lg.goalsPerMatch - lg.totalGF / lg.matches) < 1e-12);
  assert.ok(lg.goalsPerMatch > 1.5 && lg.goalsPerMatch < 4, `D plausible : ${lg.goalsPerMatch}`);
});

const lg = { goalsPerMatch: 2.8 };
const T = (bm, be) => ({ bm, be });

test('OVER 1,5 : C > D, MA + MB > C, MA > D/2, MB > D/2, (EA > D/2 ou EB > D/2)', () => {
  // A: MA 3, EA 3 ; B: MB 3, EB 1 → C = (3+1)/2 + (3+3)/2 = 5 ; D/2 = 1.4 (D = 2.8)
  // C > D (5 > 2.8) ; MA+MB = 6 > 5 ; MA 3 > 2.5 ; MB 3 > 2.5 ; EA 3 > 2.5
  const v = matchVerdict(T(3, 3), T(3, 1), lg);
  assert.equal(v.verdict, 'OVER 1.5');
  assert.equal(v.market, 'over');
});

test('pas d’OVER si C ≤ D (égalité incluse)', () => {
  // C = (1.4+1.4)/2 + (1.4+1.4)/2 = 2.8 = D → pas OVER
  const v = matchVerdict(T(1.4, 1.4), T(1.4, 1.4), lg);
  assert.equal(v.conditions.over[0].ok, false);
  assert.notEqual(v.verdict, 'OVER 1.5');
});

test('pas d’OVER si MA + MB ≤ C', () => {
  // A: MA 0.5, EA 2.5 ; B: MB 0.5, EB 2.5 → C = (0.5+2.5)/2*2 = 3.0 > 2.8 ; MA+MB = 1 ≤ 3 → pas OVER
  const v = matchVerdict(T(0.5, 2.5), T(0.5, 2.5), lg);
  assert.equal(v.conditions.over[0].ok, true);
  assert.equal(v.conditions.over[1].ok, false);
  assert.notEqual(v.verdict, 'OVER 1.5');
});

test('UNDER 3,5 : C < D, EA + EB < 2,4, EA < 1,3, EB < 1,3, (MA < 1,3 ou MB < 1,3)', () => {
  assert.equal(UNDER_SUM_MAX, 2.4);
  // A: MA 1.0, EA 0.8 ; B: MB 1.2, EB 0.9 → C = 0.95 + 1.0 = 1.95 < 2.8 ; EA+EB = 1.7 < 2.4 ;
  // EA 0.8 < 1.3 ; EB 0.9 < 1.3 ; MA 1.0 < 1.3
  const v = matchVerdict(T(1.0, 0.8), T(1.2, 0.9), lg);
  assert.equal(v.verdict, 'UNDER 3.5');
  assert.equal(v.market, 'under');
});

test('pas d’UNDER si EA + EB ≥ 2,4 (égalité incluse)', () => {
  // EA+EB = 2.4 → pas UNDER ; C = (1+1.2)/2 *2 = 2.2 < 2.8
  const v = matchVerdict(T(1, 1.2), T(1, 1.2), lg);
  assert.equal(v.conditions.under[1].ok, false);
  assert.notEqual(v.verdict, 'UNDER 3.5');
});

test('V2 OVER refusé si MB ≤ D/2 (même si les autres conditions sont vraies)', () => {
  // A: MA 3, EA 3 ; B: MB 1, EB 1 → C = (3+1)/2 + (1+3)/2 = 4 ; D/2 = 1.4 ; MB 1 ≤ 1.4 → pas OVER
  assert.notEqual(matchVerdict(T(3, 3), T(1, 1), lg).verdict, 'OVER 1.5');
});

test('V2 OVER refusé si EA ≤ D/2 et EB ≤ D/2', () => {
  // A: MA 3, EA 1 ; B: MB 3, EB 1 → C = 2 + 2 = 4 ; D/2 = 1.4 ; EA 1, EB 1 ≤ 1.4 → pas OVER
  assert.notEqual(matchVerdict(T(3, 1), T(3, 1), lg).verdict, 'OVER 1.5');
});

test('V2 UNDER refusé si EA ≥ 1,3', () => {
  // A: MA 1.0, EA 1.4 ; B: MB 1.0, EB 0.5 → C = (1+0.5)/2 + (1+1.4)/2 = 1.95 < 2.8 ; EA+EB = 1.9 < 2.4 ; EA 1.4 ≥ 1.3 → pas UNDER
  assert.notEqual(matchVerdict(T(1.0, 1.4), T(1.0, 0.5), lg).verdict, 'UNDER 3.5');
});

test('V2 UNDER refusé si MA ≥ 1,3 et MB ≥ 1,3', () => {
  // A: MA 1.5, EA 0.5 ; B: MB 1.5, EB 0.5 → C = 1.0 + 1.0 = 2.0 < 2.8 ; EA+EB = 1.0 ; EA, EB < 1.3 ; MA, MB ≥ 1.3 → pas UNDER
  assert.notEqual(matchVerdict(T(1.5, 0.5), T(1.5, 0.5), lg).verdict, 'UNDER 3.5');
});

test('OVER et UNDER ne sont jamais vrais ensemble', () => {
  for (const [a, b] of [[T(3, 0.5), T(3, 0.5)], [T(0.2, 3), T(0.2, 3)], [T(1.5, 1.5), T(1.5, 1.5)], [T(2, 0.2), T(2, 0.2)]]) {
    const v = matchVerdict(a, b, lg);
    assert.ok(!(v.conditions.over.every(c => c.ok) && v.conditions.under.every(c => c.ok)));
  }
});

test('détection automatique : chaque signal respecte la règle et chaque affiche est identifiée', () => {
  const sig = detectMatches(data);
  for (const m of sig) {
    if (m.market === 'over') assert.equal(m.verdict, 'OVER 1.5');
    if (m.market === 'under') assert.equal(m.verdict, 'UNDER 3.5');
    assert.ok(LEAGUE_SLUGS.has(m.fixture.league));
  }
  const teamIds = new Set(data.teams.map(t => t.id));
  assert.equal(data.fixtures.filter(f => !teamIds.has(f.homeId) || !teamIds.has(f.awayId)).length, 0);
});
