import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEAGUES, LEAGUE_SLUGS, leagueStats, teamProfile, matchAverage, matchVerdict, detectMatches } from '../xgmatch/engine.mjs';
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

/* ---------- profils et moyenne de buts attendus ---------- */
test('profil : BM, BE par match et E = (BM + BE) / 2', () => {
  const p = teamProfile({ id: 'x', name: 'X', league: 'eng.1', mp: 10, gf: 15, ga: 11 });
  assert.equal(p.bm, 1.5);
  assert.equal(p.be, 1.1);
  assert.ok(Math.abs(p.e - 1.3) < 1e-12);
  assert.equal(teamProfile({ mp: 0, gf: 0, ga: 0 }), null);
});

test('MA = (E_A + E_B) / 2 = ((BM_A+BE_A) + (BM_B+BE_B)) / 4', () => {
  const a = { bm: 2, be: 1, e: 1.5 }, b = { bm: 1, be: 3, e: 2 };
  assert.equal(matchAverage(a, b), 1.75);
});

test('μ_champ = moyenne des E des équipes (= ΣBM ÷ ΣMJ, car ΣBM = ΣBE)', () => {
  const lg = leagueStats(data, 'eng.1');
  assert.ok(Math.abs(lg.mu - lg.totalGF / lg.totalMP) < 1e-9, 'μ = ΣBM / ΣMJ');
  assert.ok(lg.mu > 0.8 && lg.mu < 2.2, `μ plausible : ${lg.mu}`);
});

/* ---------- règle OVER 1,5 ---------- */
const lg = { mu: 1.5 };
const T = (bm, be) => ({ bm, be, e: (bm + be) / 2 });

test('OVER 1,5 : MA > μ_champ ET ΣBM > MA', () => {
  // E_A = 2.0, E_B = 1.5 → MA = 1.75 > 1.5 ; ΣBM = 4.4 > 1.75 → OVER
  const v = matchVerdict(T(2.4, 1.6), T(2, 1), lg);
  assert.equal(v.verdict, 'OVER 1.5');
  assert.equal(v.market, 'over');
});

test('pas d’OVER si MA ≤ μ_champ (égalité incluse)', () => {
  // E_A = E_B = 1.5 → MA = 1.5 = μ : strictement non
  const v = matchVerdict(T(2, 1), T(2, 1), lg);
  assert.equal(v.verdict, 'AUCUN PARI');
  assert.equal(v.conditions.over[0].ok, false);
});

test('pas d’OVER si ΣBM ≤ MA, même avec MA > μ_champ', () => {
  // E = 2.75 chacun → MA = 2.75 > 1.5 ; ΣBM = 1 ≤ 2.75 → pas OVER ; ΣBE = 6 > 2.75 → pas UNDER
  const v = matchVerdict(T(0.5, 5), T(0.5, 5), lg);
  assert.equal(v.verdict, 'AUCUN PARI');
  assert.equal(v.conditions.over[0].ok, true);
  assert.equal(v.conditions.over[1].ok, false);
});

/* ---------- règle UNDER 3,5 ---------- */
test('UNDER 3,5 : MA < μ_champ ET ΣBE < MA', () => {
  // E_A = E_B = 1.1 → MA = 1.1 < 1.5 ; ΣBE = 0.4 < 1.1 → UNDER
  const v = matchVerdict(T(2, 0.2), T(2, 0.2), lg);
  assert.equal(v.verdict, 'UNDER 3.5');
  assert.equal(v.market, 'under');
});

test('pas d’UNDER si ΣBE ≥ MA', () => {
  // E = 1.0 chacun → MA = 1.0 < 1.5 ; ΣBE = 1.0 ≥ 1.0 → pas UNDER
  assert.equal(matchVerdict(T(1, 1), T(1, 1), lg).verdict, 'AUCUN PARI');
});

test('OVER et UNDER ne sont jamais vrais ensemble', () => {
  for (const [a, b] of [[T(3, 0.5), T(3, 0.5)], [T(0.2, 3), T(0.2, 3)], [T(1.5, 1.5), T(1.5, 1.5)], [T(2, 0.2), T(2, 0.2)]]) {
    const v = matchVerdict(a, b, lg);
    assert.ok(!(v.conditions.over.every(c => c.ok) && v.conditions.under.every(c => c.ok)));
  }
});

/* ---------- détection automatique sur les vraies données ---------- */
test('détection automatique : chaque signal respecte la règle et chaque affiche est identifiée', () => {
  const sig = detectMatches(data);
  for (const m of sig) {
    assert.ok(m.market === 'over' || m.market === 'under');
    if (m.market === 'over') assert.equal(m.verdict, 'OVER 1.5');
    if (m.market === 'under') assert.equal(m.verdict, 'UNDER 3.5');
    assert.ok(LEAGUE_SLUGS.has(m.fixture.league));
  }
  const teamIds = new Set(data.teams.map(t => t.id));
  const missing = data.fixtures.filter(f => !teamIds.has(f.homeId) || !teamIds.has(f.awayId));
  assert.equal(missing.length, 0, 'affiches sans équipe identifiée');
});
