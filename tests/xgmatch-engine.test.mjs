import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEAGUES, LEAGUE_SLUGS, leagueStats, teamProfile, expectedGoals, matchVerdict, detectMatches } from '../xgmatch/engine.mjs';
import { FALLBACK_DATA } from '../xgmatch/fallback.js';

const data = JSON.parse(readFileSync(new URL('../data/xgmatch-europe.json', import.meta.url), 'utf8'));

/* ---------- portée : 21 championnats ---------- */
test('21 championnats : 15 D1 + 6 D2 (dont Eerste Divisie)', () => {
  assert.equal(LEAGUES.length, 21);
  assert.equal(LEAGUE_SLUGS.size, 21);
  assert.equal(LEAGUES.filter(l => l.tier === 'D1').length, 15);
  const d2 = LEAGUES.filter(l => l.tier === 'D2').map(l => l.slug).sort();
  assert.deepEqual(d2, ['eng.2', 'esp.2', 'fra.2', 'ger.2', 'ita.2', 'ned.2']);
  for (const { slug } of LEAGUES) {
    assert.ok(data.leagues[slug], `championnat absent du JSON : ${slug}`);
    assert.ok(leagueStats(data, slug), `statistiques calculables : ${slug}`);
  }
});

test('l’instantané hors-ligne couvre les 21 championnats', () => {
  assert.equal(Object.keys(FALLBACK_DATA.leagues).length, 21);
  assert.ok(FALLBACK_DATA.fixtures.length > 0);
});

/* ---------- μ du championnat ---------- */
test('μ = ΣBM ÷ ΣMJ et référence de match = 2μ', () => {
  const lg = leagueStats(data, 'eng.1');
  assert.ok(Math.abs(lg.mu - lg.totalGF / lg.totalMP) < 1e-12);
  assert.ok(Math.abs(lg.matchAvg - 2 * lg.mu) < 1e-12);
  assert.ok(lg.mu > 1 && lg.mu < 2.5, `μ plausible : ${lg.mu}`);
});

/* ---------- λ ---------- */
test('λ = (BM_A + BE_B)/2 + (BM_B + BE_A)/2', () => {
  const a = { bm: 2, be: 1 }, b = { bm: 1, be: 3 };
  // (2+3)/2 + (1+1)/2 = 2.5 + 1 = 3.5
  assert.equal(expectedGoals(a, b), 3.5);
});

/* ---------- règle OVER 1,5 ---------- */
const lg = { mu: 1.5, matchAvg: 3.0 };
const T = (bm, be) => ({ bm, be });

test('OVER 1,5 : λ > μ_champ ET ΣBM > λ', () => {
  // A: BM 2.0 BE 1.0 ; B: BM 2.0 BE 1.0 → λ = (2+1)/2*2 = 3.0 (= μ_champ, pas >)
  assert.equal(matchVerdict(T(2, 1), T(2, 1), lg).verdict, 'AUCUN PARI');
  // A: BM 2.4 BE 1.0 ; B: BM 2.0 BE 1.0 → λ = (2.4+1)/2 + (2+1)/2 = 1.7+1.5 = 3.2 > 3.0 ; ΣBM 4.4 > 3.2 ✔
  const v = matchVerdict(T(2.4, 1), T(2, 1), lg);
  assert.equal(v.verdict, 'OVER 1.5');
  assert.equal(v.market, 'over');
});

test('OVER refusé si ΣBM ≤ λ même avec λ > μ_champ', () => {
  // A: BM 1.0 BE 2.5 ; B: BM 1.0 BE 2.5 → λ = (1+2.5)/2*2 = 3.5 > 3.0 ; ΣBM 2 ≤ 3.5 → pas OVER
  // Vérifie aussi que l'UNDER n'est pas déclenché (λ > μ)
  const v = matchVerdict(T(1, 2.5), T(1, 2.5), lg);
  assert.equal(v.verdict, 'AUCUN PARI');
  assert.equal(v.conditions.over[0].ok, true);
  assert.equal(v.conditions.over[1].ok, false);
});

/* ---------- règle UNDER 3,5 ---------- */
test('UNDER 3,5 : λ < μ_champ ET ΣBE < λ', () => {
  // A: BM 1.0 BE 1.0 ; B: BM 1.0 BE 1.0 → λ = 2.0 < 3.0 ; ΣBE 2.0 < 2.0 ? non (égalité)
  assert.equal(matchVerdict(T(1, 1), T(1, 1), lg).verdict, 'AUCUN PARI');
  // A: BM 1.0 BE 0.8 ; B: BM 1.2 BE 0.9 → λ = (1+0.9)/2 + (1.2+0.8)/2 = 0.95+1.0 = 1.95 < 3.0 ; ΣBE 1.7 < 1.95 ✔
  const v = matchVerdict(T(1, 0.8), T(1.2, 0.9), lg);
  assert.equal(v.verdict, 'UNDER 3.5');
  assert.equal(v.market, 'under');
});

test('OVER et UNDER ne peuvent pas être vrais en même temps', () => {
  for (const [a, b] of [[T(3, 0.5), T(3, 0.5)], [T(0.2, 3), T(0.2, 3)], [T(1.5, 1.5), T(1.5, 1.5)]]) {
    const v = matchVerdict(a, b, lg);
    assert.ok(!(v.conditions.over.every(c => c.ok) && v.conditions.under.every(c => c.ok)));
  }
});

test('profils : BM/BE = buts par match ; équipe sans match → null', () => {
  const p = teamProfile({ id: 'x', name: 'X', league: 'eng.1', mp: 10, gf: 15, ga: 12 });
  assert.equal(p.bm, 1.5);
  assert.equal(p.be, 1.2);
  assert.equal(teamProfile({ mp: 0, gf: 0, ga: 0 }), null);
});

/* ---------- détection automatique sur les vraies données ---------- */
test('détection automatique : chaque signal respecte la règle et tous les championnats sont traités', () => {
  const sig = detectMatches(data);
  for (const m of sig) {
    assert.ok(m.market === 'over' || m.market === 'under');
    if (m.market === 'over') assert.equal(m.verdict, 'OVER 1.5');
    if (m.market === 'under') assert.equal(m.verdict, 'UNDER 3.5');
    assert.ok(LEAGUE_SLUGS.has(m.fixture.league));
  }
  // chaque affiche doit pouvoir être évaluée (ses équipes existent)
  const teamIds = new Set(data.teams.map(t => t.id));
  const missing = data.fixtures.filter(f => !teamIds.has(f.homeId) || !teamIds.has(f.awayId));
  assert.equal(missing.length, 0, 'affiches sans équipe identifiée');
});
