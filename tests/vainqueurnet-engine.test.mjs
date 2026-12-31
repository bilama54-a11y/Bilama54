import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAGUES, leagueStats, teamProfile, evaluateMatch, prepare, evaluateByIds,
  purgeJournal, SEUIL_BE_WINNER, SEUIL_BE_OPPONENT,
} from '../vainqueur-net/engine.mjs';

/* Ligue fictive de référence : μ = 1,45 → moyenne des T (2μ) = 2,9. */
const LG = { slug: 'eng.1', totalMP: 20, totalGoals: 29, mu: 1.45, meanT: 2.9 };
const team = (id, name, mp, gf, ga) => ({ id, league: 'eng.1', name, mp, gf, ga, pts: 0 });

/* W : BM 1,4 / BE 1,2 (exactement le seuil) / T 2,6 < 2,9.
   O : BM 1,4 / BE 1,7 (exactement le seuil) / T 3,1 > 2,9. */
const W = () => team('w', 'W', 10, 14, 12);
const O = () => team('o', 'O', 10, 14, 17);

test('22 championnats couverts, sans doublon, avec les ligues explicitement demandées', () => {
  assert.equal(LEAGUES.length, 22);
  assert.equal(new Set(LEAGUES.map(l => l.slug)).size, 22);
  for (const slug of ['eng.2', 'eng.3', 'eng.4', 'ita.1', 'ger.2', 'esp.2', 'fra.1']) {
    assert.ok(LEAGUES.some(l => l.slug === slug), `ligue manquante : ${slug}`);
  }
});

test('conditions réunies à domicile → victoire ou nul 1X du vainqueur net', () => {
  const r = evaluateMatch(W(), O(), LG);
  assert.equal(r.status, 'winner');
  assert.equal(r.winner.name, 'W');
  assert.equal(r.winner.side, 'home');
  assert.equal(r.winner.market, '1X');
  assert.equal(r.candidates.home.passedCount, 6);
  assert.ok(r.candidates.home.conditions.every(c => c.pass));
});

test('conditions réunies à l\'extérieur → victoire ou nul X2', () => {
  const r = evaluateMatch(O(), W(), LG);
  assert.equal(r.status, 'winner');
  assert.equal(r.winner.name, 'W');
  assert.equal(r.winner.side, 'away');
  assert.equal(r.winner.market, 'X2');
});

test('bornes exactes : BE vainqueur = 1,2 et BE adversaire = 1,7 passent (≤ / ≥)', () => {
  assert.equal(SEUIL_BE_WINNER, 1.2);
  assert.equal(SEUIL_BE_OPPONENT, 1.7);
  const r = evaluateMatch(W(), O(), LG);
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'winnerConcededMax').pass, true);
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'opponentConcededMin').pass, true);
});

test('BE vainqueur > 1,2 (1,3) → pas de vainqueur net', () => {
  const r = evaluateMatch(team('w', 'W', 10, 14, 13), O(), LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.winner, null);
  assert.equal(r.candidates.home.passedCount, 5);
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'winnerConcededMax').pass, false);
});

test('BE adversaire < 1,7 (1,6) → pas de vainqueur net', () => {
  const r = evaluateMatch(W(), team('o', 'O', 10, 14, 16), LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'opponentConcededMin').pass, false);
});

test('total du vainqueur égal à la moyenne (2μ) → échec (strictement inférieur exigé)', () => {
  /* W : T = (17+12)/10 = 2,9 = 2μ ; BE 1,2 reste conforme. */
  const r = evaluateMatch(team('w', 'W', 10, 17, 12), O(), LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'totalBelowMean').pass, false);
});

test('total adversaire égal à la moyenne (2μ) → échec (strictement supérieur exigé)', () => {
  /* O : T = (12+17)/10 = 2,9 = 2μ. */
  const r = evaluateMatch(W(), team('o', 'O', 10, 12, 17), LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'opponentTotalAboveMean').pass, false);
});

test('total du « vainqueur » supérieur à celui de l\'adversaire → échec', () => {
  const r = evaluateMatch(team('w', 'W', 10, 20, 12), O(), LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'totalLower').pass, false);
});

test('défense pas meilleure (BE égale) → échec', () => {
  const r = evaluateMatch(W(), team('o', 'O', 10, 18, 12), LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'bestDefense').pass, false);
});

test('comparaisons exactes sans arrondi : 37 encaissés en 30 matchs = 1,233… > 1,2', () => {
  /* BE affichée « 1,2 » à 1 décimale mais strictement supérieure au seuil. */
  const w = team('w', 'W', 30, 42, 37);   // T = 79/30 = 2,633 < 2,9
  const o = team('o', 'O', 30, 42, 51);   // BE = 1,7 pile, T = 3,1
  const r = evaluateMatch(w, o, LG);
  assert.equal(r.status, 'no-winner');
  assert.equal(r.candidates.home.conditions.find(c => c.key === 'winnerConcededMax').pass, false);
  /* 36 encaissés en 30 matchs = 1,2 exactement → passe. */
  const r2 = evaluateMatch(team('w', 'W', 30, 42, 36), o, LG);
  assert.equal(r2.status, 'winner');
});

test('jamais deux vainqueurs : au plus une candidate passe les 6 conditions', () => {
  const cases = [
    [W(), O()], [O(), W()],
    [team('a', 'A', 10, 20, 10), team('b', 'B', 10, 10, 20)],
    [team('a', 'A', 10, 5, 5), team('b', 'B', 10, 25, 25)],
  ];
  for (const [h, a] of cases) {
    const r = evaluateMatch(h, a, LG);
    const passes = [r.candidates.home, r.candidates.away].filter(c => c?.pass).length;
    assert.ok(passes <= 1, `deux vainqueurs pour ${h.name} – ${a.name}`);
  }
});

test('données insuffisantes : 0 match joué ou ligue absente → pas de vainqueur', () => {
  assert.equal(evaluateMatch(team('w', 'W', 0, 0, 0), O(), LG).status, 'insufficient');
  assert.equal(evaluateMatch(W(), O(), null).status, 'insufficient');
  assert.equal(evaluateMatch(null, O(), LG).status, 'insufficient');
  assert.equal(teamProfile(team('w', 'W', 0, 0, 0)), null);
});

test('leagueStats recalcule μ et 2μ depuis les compteurs, rejette ΣBM ≠ ΣBE', () => {
  /* Jeu fermé cohérent : ΣBM = ΣBE = 29 sur 20 participations → μ = 1,45. */
  const data = { teams: [W(), team('o', 'O', 10, 15, 17)], leagues: {} };
  const lg = leagueStats(data, 'eng.1');
  assert.equal(lg.totalMP, 20);
  assert.equal(lg.totalGoals, 29);
  assert.equal(lg.mu, 1.45);
  assert.equal(lg.meanT, 2.9);
  /* ΣBM = 28 ≠ ΣBE = 27 → incohérent, leagueStats doit rejeter. */
  const broken = { teams: [W(), team('o', 'O', 10, 14, 15)], leagues: {} };
  assert.equal(leagueStats(broken, 'eng.1'), null);
});

test('prepare + evaluateByIds sur un instantané complet', () => {
  const data = {
    leagues: { 'eng.1': { name: 'Premier League' } },
    teams: [W(), team('o', 'O', 10, 15, 17)],
    fixtures: [],
  };
  const prep = prepare(data);
  const r = evaluateByIds(prep, 'eng.1', 'w', 'o');
  assert.equal(r.status, 'winner');
  assert.equal(r.winner.market, '1X');
});

test('journal : purge automatique après 7 jours', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  const daysAgo = n => new Date(now.getTime() - n * 24 * 3600 * 1000).toISOString();
  const entries = [
    { id: 'recent', createdAt: daysAgo(6) },
    { id: 'limit', createdAt: daysAgo(7) },
    { id: 'old', createdAt: daysAgo(8) },
    { id: 'broken', createdAt: 'pas-une-date' },
    { id: 'missing' },
  ];
  const { entries: kept, removed } = purgeJournal(entries, now);
  assert.deepEqual(kept.map(e => e.id), ['recent', 'limit']);
  assert.equal(removed, 3);
});
