import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LEAGUES, LEAGUE_SLUGS, leagueStats, teamProfile, matchVerdict,
  probabilities, kellyQuarter, prepare,
  isLeaky, isTight, isAtMost13, isSterile, isAboveMu,
} from '../goalradar/engine.mjs';
import { FALLBACK_DATA } from '../goalradar/fallback.js';

const data = JSON.parse(readFileSync(new URL('../data/goalradar-europe.json', import.meta.url), 'utf8'));

/* ---------------- portée ---------------- */

test('20 championnats : 15 grands D1 + Championship, 2. Bundesliga, Liga 2, Ligue 2, Serie B', () => {
  assert.equal(LEAGUES.length, 20);
  assert.equal(LEAGUE_SLUGS.size, 20);
  const d1 = LEAGUES.filter(l => l.tier === 'D1');
  const d2 = LEAGUES.filter(l => l.tier === 'D2');
  assert.equal(d1.length, 15);
  assert.deepEqual(d2.map(l => l.slug).sort(),
    ['eng.2', 'esp.2', 'fra.2', 'ger.2', 'ita.2'].sort());
  for (const { slug } of LEAGUES) {
    assert.ok(data.leagues[slug], `championnat manquant dans le JSON : ${slug}`);
    assert.ok(leagueStats(data, slug), `statistiques calculables : ${slug}`);
  }
});

test('l’instantané hors-ligne embarqué couvre bien les 20 ligues', () => {
  assert.equal(Object.keys(FALLBACK_DATA.leagues).length, 20);
  assert.ok(FALLBACK_DATA.teams.length >= 300, 'au moins 300 clubs');
  assert.ok(FALLBACK_DATA.fixtures.length >= 10, 'au moins 10 affiches à venir');
});

/* ---------------- μ du championnat ---------------- */

test('μ = ΣBM ÷ ΣMJ (buts par équipe et par match) — Premier League', () => {
  const lg = leagueStats(data, 'eng.1');
  assert.equal(lg.totalMP, lg.matchesPlayed * 2);
  assert.equal(lg.totalGoals, lg.totalGoals); // ΣBM = ΣEN de tous les clubs
  assert.ok(Math.abs(lg.mu - lg.totalGoals / lg.totalMP) < 1e-12);
  assert.ok(Math.abs(lg.avgGoalsPerMatch - 2 * lg.mu) < 1e-12);
  assert.ok(lg.mu > 1.0 && lg.mu < 2.5, `μ plausible : ${lg.mu}`);
});

test('chaque club : BM/m, BE/m et profils cohérents avec les compteurs', () => {
  const prep = prepare(data);
  for (const t of Object.values(prep.teamsById).slice(0, 60)) {
    const lg = prep.leagues[t.league];
    assert.ok(Math.abs(t.bm - t.gf / t.mp) < 1e-12);
    assert.ok(Math.abs(t.be - t.ga / t.mp) < 1e-12);
    // comparaisons exactes vs μ (sans arrondi)
    const above = isAboveMu({ gf: t.gf, mp: t.mp }, lg);
    assert.equal(t.attCmp, above ? 1 : (t.gf * lg.totalMP === lg.totalGoals * t.mp ? 0 : -1));
  }
});

/* ---------------- limites exactes des seuils ---------------- */

test('seuils exacts : BE ≥ 1,6 (leaky), BE < 1,3 (tight), BM < 1 (sterile)', () => {
  // 16/10 = 1,6 pile → leaky (≥ 1,6)
  assert.equal(isLeaky({ gf: 10, ga: 16, mp: 10 }), true);
  // 15,9/10 → pas leaky
  assert.equal(isLeaky({ gf: 10, ga: 15, mp: 10 }), false);
  // 13/10 = 1,3 pile → PAS tight pour l'UNDER (exigé < 1,3)
  assert.equal(isTight({ gf: 10, ga: 13, mp: 10 }), false);
  // …mais 1,3 pile → ≤ 1,3 ✓ pour la seconde condition de l'OVER
  assert.equal(isAtMost13({ gf: 10, ga: 13, mp: 10 }), true);
  assert.equal(isAtMost13({ gf: 10, ga: 14, mp: 10 }), false);
  // 12,9/10 → tight
  assert.equal(isTight({ gf: 10, ga: 12, mp: 10 }), true);
  // 9/10 < 1 → sterile ; 10/10 = 1 → pas sterile
  assert.equal(isSterile({ gf: 9, ga: 10, mp: 10 }), true);
  assert.equal(isSterile({ gf: 10, ga: 10, mp: 10 }), false);
});

/* ---------------- règle OVER 1,5 ---------------- */

const lgFake = { slug: 'x.1', name: 'Ligue X', country: 'X', tier: 'D1', totalMP: 200, totalGoals: 300, mu: 1.5 };
const team = (over) => ({ league: 'x.1', mp: 20, ...over });

test('OVER 1,5 : les deux marquent plus que μ, une équipe ≥ 1,6 et l’autre ≤ 1,3', () => {
  const a = team({ id: 'a', name: 'A', gf: 40, ga: 34 }); // 2,00 > 1,5 · 1,70 ≥ 1,6
  const b = team({ id: 'b', name: 'B', gf: 35, ga: 26 }); // 1,75 > 1,5 · 1,30 ≤ 1,3
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.aboveA, true);
  assert.equal(v.aboveB, true);
  assert.equal(v.leakyA, true);
  assert.equal(v.leakyB, false);
  assert.equal(v.atMost13B, true);
  assert.equal(v.overDefOk, true);
  assert.equal(v.verdict, 'OVER15');
  assert.ok(v.prob > 0 && v.prob <= 1);
});

test('OVER 1,5 : le sens inverse compte aussi (B ≥ 1,6 et A ≤ 1,3)', () => {
  const a = team({ id: 'a', name: 'A', gf: 40, ga: 26 }); // 1,30 ≤ 1,3
  const b = team({ id: 'b', name: 'B', gf: 35, ga: 34 }); // 1,70 ≥ 1,6
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.overDefOk, true);
  assert.equal(v.verdict, 'OVER15');
});

test('OVER 1,5 : seuils exacts — 1,6 pile compte, 1,3 pile passe', () => {
  const a = team({ id: 'a', name: 'A', gf: 40, ga: 32 }); // 1,60 pile → ≥ 1,6 ✓
  const b = team({ id: 'b', name: 'B', gf: 35, ga: 26 }); // 1,30 pile → ≤ 1,3 ✓
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.leakyA, true);
  assert.equal(v.atMost13B, true);
  assert.equal(v.verdict, 'OVER15');
});

test('OVER 1,5 refusé si aucune des deux n’atteint 1,6', () => {
  const a = team({ id: 'a', name: 'A', gf: 40, ga: 20 }); // 1,00 < 1,6
  const b = team({ id: 'b', name: 'B', gf: 35, ga: 30 }); // 1,50 < 1,6
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.leakyCount, 0);
  assert.equal(v.overDefOk, false);
  assert.equal(v.verdict, 'NOBET');
});

test('OVER 1,5 refusé si l’autre équipe encaisse entre 1,3 et 1,6', () => {
  const a = team({ id: 'a', name: 'A', gf: 40, ga: 34 }); // 1,70 ≥ 1,6
  const b = team({ id: 'b', name: 'B', gf: 35, ga: 29 }); // 1,45 > 1,3 → refuse
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.leakyCount, 1);
  assert.equal(v.atMost13B, false);
  assert.equal(v.overDefOk, false);
  assert.equal(v.verdict, 'NOBET');
});

test('OVER 1,5 refusé si les deux encaissent ≥ 1,6 (2 équipes leaky)', () => {
  const a = team({ id: 'a', name: 'A', gf: 40, ga: 34 }); // 1,70 ≥ 1,6
  const b = team({ id: 'b', name: 'B', gf: 36, ga: 33 }); // 1,65 ≥ 1,6
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.leakyCount, 2);
  assert.equal(v.overDefOk, false);
  assert.notEqual(v.verdict, 'OVER15');
});

test('OVER 1,5 refusé si une équipe marque ≤ μ', () => {
  const a = team({ id: 'a', name: 'A', gf: 28, ga: 20 }); // 1,40 ≤ 1,5
  const b = team({ id: 'b', name: 'B', gf: 35, ga: 34 }); // défense perméable, mais A ≤ μ
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.aboveA, false);
  assert.equal(v.verdict, 'NOBET');
});

/* ---------------- règle UNDER 1,5 ---------------- */

test('UNDER 1,5 : les deux encaissent < 1,3 et au moins une marque < 1', () => {
  const a = team({ id: 'a', name: 'A', gf: 15, ga: 20 }); // 0,75 < 1 · 1,00 < 1,3
  const b = team({ id: 'b', name: 'B', gf: 25, ga: 24 }); // 1,25 ≥ 1 · 1,20 < 1,3
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.tightA, true);
  assert.equal(v.tightB, true);
  assert.equal(v.sterileA, true);
  assert.equal(v.sterileB, false);
  assert.equal(v.verdict, 'UNDER15');
});

test('UNDER 1,5 : les deux stériles (toutes les deux marquent < 1) restent UNDER', () => {
  const a = team({ id: 'a', name: 'A', gf: 16, ga: 22 });
  const b = team({ id: 'b', name: 'B', gf: 18, ga: 24 });
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.sterileA && v.sterileB, true);
  assert.equal(v.verdict, 'UNDER15');
});

test('UNDER 1,5 refusé si les deux marquent ≥ 1 (aucune stérile)', () => {
  const a = team({ id: 'a', name: 'A', gf: 22, ga: 20 }); // 1,10 ≥ 1
  const b = team({ id: 'b', name: 'B', gf: 24, ga: 24 }); // 1,20 ≥ 1
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.underOk, false);
  assert.equal(v.verdict, 'NOBET');
});

test('UNDER 1,5 refusé si une équipe encaisse ≥ 1,3', () => {
  const a = team({ id: 'a', name: 'A', gf: 15, ga: 20 }); // tight + sterile
  const b = team({ id: 'b', name: 'B', gf: 25, ga: 26 }); // 1,30 pile → pas tight
  const v = matchVerdict(a, b, lgFake);
  assert.equal(v.tightB, false);
  assert.notEqual(v.verdict, 'UNDER15');
});

/* ---------------- exclusivité et comportement réel ---------------- */

test('les deux règles sont mutuellement exclusives sur toutes les affiches réelles', () => {
  const prep = prepare(data);
  for (const f of prep.fixtures) {
    const home = prep.teamsById[f.homeId];
    const away = prep.teamsById[f.awayId];
    const v = matchVerdict(home, away, f.lg);
    assert.ok(v, `verdict calculable : ${f.home} – ${f.away}`);
    assert.ok(['OVER15', 'UNDER15', 'NOBET'].includes(v.verdict));
    assert.equal(v.overOk && v.underOk, false, `double signal : ${f.home} – ${f.away}`);
    if (v.verdict === 'OVER15') assert.equal(v.overOk, true);
    if (v.verdict === 'UNDER15') assert.equal(v.underOk, true);
    assert.equal(v.prob != null, v.verdict !== 'NOBET');
    // cohérence des probabilités Poisson
    assert.ok(Math.abs(v.global.o15 + v.global.u15 - 1) < 1e-12);
    assert.ok(Math.abs(v.global.p1 + v.global.px + v.global.p2 - 1) < 1e-9);
  }
});

test('exclusivité aussi sur tous les duels intra-ligue (échantillon exhaustif)', () => {
  const prep = prepare(data);
  const byLeague = {};
  for (const t of Object.values(prep.teamsById)) (byLeague[t.league] ||= []).push(t);
  let checked = 0;
  for (const [slug, teams] of Object.entries(byLeague)) {
    const lg = prep.leagues[slug];
    for (let i = 0; i < teams.length; i++) {
      for (let j = 0; j < teams.length; j++) {
        if (i === j) continue;
        const v = matchVerdict(teams[i], teams[j], lg);
        assert.equal(v.overOk && v.underOk, false,
          `double signal ${teams[i].name} – ${teams[j].name} (${slug})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 3000, `duels vérifiés : ${checked}`);
});

test('signaux réels : quelques OVER et UNDER détectés, cotes justes valides', () => {
  const prep = prepare(data);
  const verdicts = prep.fixtures.map(f =>
    matchVerdict(prep.teamsById[f.homeId], prep.teamsById[f.awayId], f.lg));
  const over = verdicts.filter(v => v.verdict === 'OVER15');
  const under = verdicts.filter(v => v.verdict === 'UNDER15');
  assert.ok(over.length >= 1, 'au moins un OVER détecté');
  assert.ok(under.length >= 1, 'au moins un UNDER détecté');
  for (const v of [...over, ...under]) {
    assert.ok(v.fair > 1 && v.fair < 10, `cote juste plausible : ${v.fair}`);
    assert.ok(v.lambda > 0.5 && v.lambda < 5, `λ plausible : ${v.lambda}`);
  }
  // Kelly quart positif seulement si prob × cote > 1
  const k = kellyQuarter(0.6, 1.90);
  assert.ok(k > 0);
  assert.equal(kellyQuarter(0.4, 1.90), 0);
  assert.equal(kellyQuarter(0.6, 1.0), null);
});

test('préparation : affiches liées à leurs ligues et à leurs clubs', () => {
  const prep = prepare(data);
  assert.ok(prep.fixtures.length >= 10);
  for (const f of prep.fixtures) {
    assert.ok(prep.leagues[f.league], `ligue de l’affiche : ${f.league}`);
    assert.ok(prep.teamsById[f.homeId], `domicile inconnu : ${f.home}`);
    assert.ok(prep.teamsById[f.awayId], `extérieur inconnu : ${f.away}`);
    assert.equal(prep.teamsById[f.homeId].league, f.league);
  }
  assert.ok(Object.keys(prep.teamsById).length >= 300);
});

test('profil d’équipe : BM/m, BE/m, rendements Dom/Ext et face vs μ', () => {
  const prep = prepare(data);
  const t = Object.values(prep.teamsById)[0];
  const lg = prep.leagues[t.league];
  const p = teamProfile(
    data.teams.find(x => x.id === t.id), lg);
  assert.equal(p.id, t.id);
  assert.ok(p.home == null || p.home.mp + p.away.mp === p.mp);
  assert.ok(['attCmp', 'defCmp'].every(c => [-1, 0, 1].includes(p[c])));
});

test('Poisson : intensités nulles gérées, sommes bornées', () => {
  const pr = probabilities(0.01, 0.01);
  assert.ok(pr.o15 < 0.01 && pr.u15 > 0.99);
  const pr2 = probabilities(1.8, 1.2);
  assert.ok(Math.abs(pr2.o15 + pr2.u15 - 1) < 1e-12);
  assert.ok(pr2.lambda === 3);
});
