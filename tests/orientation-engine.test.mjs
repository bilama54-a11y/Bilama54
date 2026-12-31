import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TOP15, TOP15_SLUGS, leagueStats, teamProfile, probabilities,
  kellyQuarter, matchAnalysis, prepare,
} from '../orientation/engine.mjs';

const data = JSON.parse(readFileSync(new URL('../data/top10-europe.json', import.meta.url), 'utf8'));

test('15 championnats D1 retenus, tous couverts par la collecte', () => {
  assert.equal(TOP15.length, 15);
  assert.equal(TOP15_SLUGS.size, 15);
  for (const { slug } of TOP15) {
    assert.ok(data.leagues[slug], `ligue manquante : ${slug}`);
    assert.ok(leagueStats(data, slug), `statistiques calculables : ${slug}`);
  }
  assert.equal(prepare(data).leagues['eng.1'].teamsCount, 20);
});

test('μ du championnat = ΣBM / ΣMJ = buts par match / 2 (Portugal)', () => {
  const lg = leagueStats(data, 'por.1');
  assert.equal(lg.matchesPlayed, 132);
  assert.equal(lg.totalGoals, 366);
  assert.equal(lg.totalMP, 264);
  assert.ok(Math.abs(lg.mu - 1.386363636) < 1e-8);
  assert.ok(Math.abs(lg.avgGoalsPerMatch - 2.772727272) < 1e-8);
});

test('Braga – Académico : 4 faces sous μ → UNDER 3,5, Braga le plus équilibré → 1X', () => {
  const prep = prepare(data);
  const lg = prep.leagues['por.1'];
  const braga = prep.teamsById['sc-braga'];
  const academico = prep.teamsById['academico'];
  assert.equal(braga.attCmp, -1);
  assert.equal(braga.defCmp, -1);
  assert.equal(academico.attCmp, -1);
  assert.equal(academico.defCmp, -1);
  assert.equal(braga.balance > academico.balance, true);
  const m = matchAnalysis(braga, academico, lg);
  assert.equal(m.orientation, 'UNDER35');
  assert.equal(m.strength, 'léger');
  assert.equal(m.deltaFaces, -4);
  assert.ok(Math.abs(m.lambda - 2.607142857) < 1e-6);
  assert.ok(m.lambda < lg.avgGoalsPerMatch);
  assert.ok(m.global.u35 > 0.73 && m.global.u35 < 0.74);
  assert.equal(m.doubleChance, '1X');
  assert.equal(m.best.id, 'sc-braga');
  assert.ok(m.cages.verdict === 'UNDER35');
  assert.ok(m.doubleChanceFair > 1 && m.orientationFair > 1);
});

test('comparaison exacte sur compteurs entiers (pas d’arrondi)', () => {
  const lg = leagueStats(data, 'por.1');
  const braga = teamProfile(data.teams.find(t => t.id === 'sc-braga'), lg);
  // 19/14 = 1,3571 < 1,3864 = 366/264
  assert.equal(braga.attCmp, -1);
  // 17/14 = 1,2143 < μ
  assert.equal(braga.defCmp, -1);
  assert.equal(braga.profile, 'FERMÉE');
});

test('Poisson et 1X2 : probabilités normalisées et cohérentes', () => {
  const p = probabilities(1.357, 1.25);
  assert.ok(Math.abs(p.p1 + p.px + p.p2 - 1) < 1e-10);
  assert.ok(Math.abs(p.o25 + p.u25 - 1) < 1e-10);
  assert.ok(Math.abs(p.o35 + p.u35 - 1) < 1e-10);
  assert.ok(p.p1x > 0.5 && p.px2 < 0.65);
  assert.ok(Math.abs(kellyQuarter(0.55, 2.0) - 0.025) < 1e-12);
  assert.equal(kellyQuarter(0.4, 2.0), 0);
});

test('matchs inter-ligues et affiches inconnues sont rejetés', () => {
  const prep = prepare(data);
  const h = prep.teamsById['sc-braga'];
  const a = Object.values(prep.teamsById).find(t => t.league !== 'por.1');
  assert.equal(matchAnalysis(h, a, prep.leagues['por.1']), null);
  assert.ok(prep.fixtures.length > 0);
  for (const f of prep.fixtures) {
    assert.ok(prep.leagues[f.league] && prep.teamsById[f.homeId] && prep.teamsById[f.awayId]);
  }
});
