import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEAGUES as LEAGUES_DUEL, LEAGUE_SLUGS as SLUGS_DUEL, prepare as prepareDuel, matchVerdict as verdictDuel } from '../goalduel/engine.mjs';
import { LEAGUES as LEAGUES_RADAR, LEAGUE_SLUGS as SLUGS_RADAR, prepare as prepareRadar, matchVerdict as verdictRadar } from '../goalradar/engine.mjs';
import { FALLBACK_DATA } from '../goalduel/fallback.js';

const data = JSON.parse(readFileSync(new URL('../data/goalradar-europe.json', import.meta.url), 'utf8'));

test('GoalDuel : mêmes 20 championnats que GoalRadar', () => {
  assert.equal(LEAGUES_DUEL.length, 20);
  assert.deepEqual([...SLUGS_DUEL].sort(), [...SLUGS_RADAR].sort());
  assert.deepEqual(LEAGUES_DUEL, LEAGUES_RADAR, 'listes de ligues identiques');
});

test('GoalDuel : instantané hors-ligne embarqué (20 ligues)', () => {
  assert.equal(Object.keys(FALLBACK_DATA.leagues).length, 20);
  assert.ok(FALLBACK_DATA.teams.length >= 300);
  assert.ok(FALLBACK_DATA.fixtures.length >= 10);
});

test('parité des verdicts : toutes les affiches à venir', () => {
  const duel = prepareDuel(data);
  const radar = prepareRadar(data);
  assert.equal(duel.fixtures.length, radar.fixtures.length);
  for (const f of radar.fixtures) {
    const home = data.teams.find(t => t.id === f.homeId);
    const away = data.teams.find(t => t.id === f.awayId);
    const vd = verdictDuel(home, away, duel.leagues[f.league]);
    const vr = verdictRadar(home, away, radar.leagues[f.league]);
    assert.ok(vd && vr, `verdict calculable : ${f.home} – ${f.away}`);
    assert.equal(vd.verdict, vr.verdict, `verdict divergent : ${f.home} – ${f.away}`);
    assert.equal(vd.overOk, vr.overOk);
    assert.equal(vd.underOk, vr.underOk);
    assert.equal(vd.leakyA, vr.leakyA);
    assert.equal(vd.atMost13B, vr.atMost13B);
    if (vr.prob != null) assert.ok(Math.abs(vd.prob - vr.prob) < 1e-12, 'probabilités identiques');
  }
});

test('parité des verdicts : tous les duels intra-ligue', () => {
  const duel = prepareDuel(data);
  const radar = prepareRadar(data);
  const byLeague = {};
  for (const t of Object.values(radar.teamsById)) (byLeague[t.league] ||= []).push(t);
  let checked = 0;
  for (const [slug, teams] of Object.entries(byLeague)) {
    for (let i = 0; i < teams.length; i++) {
      for (let j = 0; j < teams.length; j++) {
        if (i === j) continue;
        const raw = [teams[i], teams[j]];
        const vd = verdictDuel(raw[0], raw[1], duel.leagues[slug]);
        const vr = verdictRadar(raw[0], raw[1], radar.leagues[slug]);
        assert.equal(vd.verdict, vr.verdict, `divergence ${teams[i].name} – ${teams[j].name} (${slug})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 3000, `duels vérifiés : ${checked}`);
});

test('règles clés rappelées : OVER (une ≥ 1,6 et l’autre ≤ 1,3) et UNDER', () => {
  const lg = { slug: 'x.1', name: 'X', country: 'X', tier: 'D1', totalMP: 200, totalGoals: 300, mu: 1.5 };
  const t = o => ({ league: 'x.1', mp: 20, ...o });
  // OVER : A 1,70 ≥ 1,6 · B 1,30 ≤ 1,3 · les deux marquent > μ
  assert.equal(verdictDuel(t({ id: 'a', gf: 40, ga: 34 }), t({ id: 'b', gf: 35, ga: 26 }), lg).verdict, 'OVER15');
  // NO BET : A 1,70 mais B 1,45 (entre 1,3 et 1,6)
  assert.equal(verdictDuel(t({ id: 'a', gf: 40, ga: 34 }), t({ id: 'b', gf: 35, ga: 29 }), lg).verdict, 'NOBET');
  // NO BET : aucune n’atteint 1,6
  assert.equal(verdictDuel(t({ id: 'a', gf: 40, ga: 20 }), t({ id: 'b', gf: 35, ga: 30 }), lg).verdict, 'NOBET');
  // UNDER : les deux < 1,3 et A < 1 but marqué
  assert.equal(verdictDuel(t({ id: 'a', gf: 15, ga: 20 }), t({ id: 'b', gf: 25, ga: 24 }), lg).verdict, 'UNDER15');
});
