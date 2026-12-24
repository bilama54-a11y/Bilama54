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

test('OVER 1,5 : C > D ET MA + MB > C', () => {
  // C = (3+1)/2 + (3+1)/2 = 4 > 2.8 ; MA+MB = 6 > 4 → OVER
  const v = matchVerdict(T(3, 1), T(3, 1), lg);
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

test('UNDER 3,5 : C < D ET EA + EB < 2,4', () => {
  assert.equal(UNDER_SUM_MAX, 2.4);
  // A: MA 1.5, EA 0.8 ; B: MB 1.5, EB 0.8 → C = (1.5+0.8)/2*2 = 2.3 < 2.8 ; EA+EB = 1.6 < 2.4 → UNDER
  const v = matchVerdict(T(1.5, 0.8), T(1.5, 0.8), lg);
  assert.equal(v.verdict, 'UNDER 3.5');
  assert.equal(v.market, 'under');
});

test('pas d’UNDER si EA + EB ≥ 2,4 (égalité incluse)', () => {
  // EA+EB = 2.4 → pas UNDER ; C = (1+1.2)/2 *2 = 2.2 < 2.8
  const v = matchVerdict(T(1, 1.2), T(1, 1.2), lg);
  assert.equal(v.conditions.under[1].ok, false);
  assert.notEqual(v.verdict, 'UNDER 3.5');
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
