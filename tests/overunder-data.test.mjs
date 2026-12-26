import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEspnStandings, parseEspnSchedule, splitFromGames, parseEuroleagueStandings,
  rankTeams, leagueAverage, buildMatchup, loadLeague, euroSeasonYear,
} from '../overunder/data.mjs';
import { evaluateMatch } from '../overunder/engine.mjs';

// Formes de réponses calquées sur les réponses ESPN et Euroligue réellement observées.
const espnStandings = {
  children: [{
    name: 'Eastern Conference',
    standings: {
      entries: [
        { team: { id: '15', displayName: 'Milwaukee Bucks', abbreviation: 'MIL' },
          stats: [{ name: 'avgPointsAgainst', value: 119.875 }, { name: 'avgPointsFor', value: 109.1875 },
            { name: 'pointDifferential', value: -342 }, { name: 'wins', value: 5 }, { name: 'losses', value: 27 }] },
        { team: { id: '2', displayName: 'Boston Celtics', abbreviation: 'BOS' },
          stats: [{ name: 'avgPointsAgainst', value: 100 }, { name: 'avgPointsFor', value: 120 },
            { name: 'wins', value: 23 }, { name: 'losses', value: 8 }] },
      ],
    },
  }],
};

const espnSchedule = {
  events: [
    { competitions: [{ status: { type: { completed: true } }, competitors: [
      { id: '8', homeAway: 'home', winner: true, score: { value: 121 }, team: { id: '8' } },
      { id: '2', homeAway: 'away', winner: false, score: { value: 110 }, team: { id: '2' } }] }] },
    { competitions: [{ status: { type: { completed: true } }, competitors: [
      { id: '2', homeAway: 'home', winner: true, score: { value: 130 }, team: { id: '2' } },
      { id: '9', homeAway: 'away', winner: false, score: { value: 120 }, team: { id: '9' } }] }] },
    { competitions: [{ status: { type: { completed: false } }, competitors: [
      { id: '2', homeAway: 'away', score: { value: 0 }, team: { id: '2' } },
      { id: '3', homeAway: 'home', score: { value: 0 }, team: { id: '3' } }] }] },
  ],
};

const eurolRound = {
  teams: [
    { position: 1, gamesPlayed: 10, pointsFor: 932, pointsAgainst: 861, homeRecord: '4-1', club: { code: 'HTA', name: 'Hapoel IBI Tel Aviv', abbreviatedName: 'Hapoel Tel Aviv', tvCode: 'HTA' } },
    { position: 2, gamesPlayed: 10, pointsFor: 862, pointsAgainst: 781, homeRecord: '4-1', club: { code: 'ZAL', name: 'Zalgiris Kaunas', abbreviatedName: 'Zalgiris', tvCode: 'ZAL' } },
  ],
};

test('ESPN standings : PPG, OPP PPG et gp', () => {
  const t = parseEspnStandings(espnStandings);
  assert.equal(t.length, 2);
  assert.equal(t[0].name, 'Milwaukee Bucks');
  assert.equal(t[0].gp, 32);
  assert.equal(t[0].ppg, 109.1875);
  assert.equal(t[0].oppg, 119.875);
});

test('ESPN schedule : seuls les matchs terminés, avec domicile/extérieur', () => {
  const games = parseEspnSchedule(espnSchedule, '2');
  assert.deepEqual(games, [
    { home: false, pf: 110, pa: 121 },
    { home: true, pf: 130, pa: 120 },
  ]);
});

test('splitFromGames : moyennes domicile et extérieur', () => {
  const s = splitFromGames([{ home: true, pf: 100, pa: 90 }, { home: true, pf: 120, pa: 110 }, { home: false, pf: 80, pa: 100 }]);
  assert.equal(s.homePf, 110);
  assert.equal(s.homePa, 100);
  assert.equal(s.awayPf, 80);
  assert.equal(s.homeGp, 2);
  assert.equal(s.awayGp, 1);
});

test('Euroligue : PPG/OPP PPG calculés depuis les totaux', () => {
  const t = parseEuroleagueStandings(eurolRound);
  assert.equal(t[0].ppg, 93.2);
  assert.equal(t[0].oppg, 86.1);
  assert.equal(t[0].name, 'Hapoel Tel Aviv');
});

test('rangs : 1 = plus de points marqués / moins de points encaissés', () => {
  const teams = rankTeams([
    { id: 'a', ppg: 110, oppg: 105 },
    { id: 'b', ppg: 120, oppg: 100 },
    { id: 'c', ppg: 100, oppg: 115 },
  ]);
  const by = Object.fromEntries(teams.map((t) => [t.id, t]));
  assert.equal(by.b.rankPf, 1);
  assert.equal(by.c.rankPf, 3);
  assert.equal(by.b.rankPa, 1);
  assert.equal(by.c.rankPa, 3);
});

test('C = total moyen = 2 × moyenne des PPG', () => {
  assert.equal(leagueAverage([{ ppg: 110 }, { ppg: 114 }]), 224);
});

test('saison Euroligue : 2026 pour 2026-27 (saison commence en juillet)', () => {
  assert.equal(euroSeasonYear(new Date('2026-12-26T00:00:00Z')), 2026);
  assert.equal(euroSeasonYear(new Date('2026-03-01T00:00:00Z')), 2025);
});

test('buildMatchup : domicile pour A, extérieur pour B, et repli sur la saison', () => {
  const league = { c: 224, teams: rankTeams([
    { id: '1', name: 'Hôte', ppg: 110, oppg: 105, homePf: 118, homePa: 100, awayPf: 100, awayPa: 110 },
    { id: '2', name: 'Visiteur', ppg: 112, oppg: 108, homePf: null, homePa: null, awayPf: 109, awayPa: 111 },
  ]) };
  const m = buildMatchup(league, '1', '2');
  assert.equal(m.Am, 118);
  assert.equal(m.Ae, 100);
  assert.equal(m.Bm, 109);
  assert.equal(m.Be, 111);
  assert.equal(m.c, 224);
  assert.equal(m.xp, 2);
  assert.equal(m.yp, 1);
  const m2 = buildMatchup(league, '2', '1', { splitA: 'domicile' });
  assert.equal(m2.Am, 112); // domicile indisponible -> saison
  assert.equal(m2.notes.length, 1);
  assert.throws(() => buildMatchup(league, '1', '1'), /différentes/);
});

test('bout en bout : matchup -> moteur', () => {
  const league = { c: 224, teams: rankTeams([
    { id: '1', name: 'A', ppg: 118, oppg: 118, homePf: 120, homePa: 118, awayPf: 118, awayPa: 118 },
    { id: '2', name: 'B', ppg: 116, oppg: 116, homePf: 116, homePa: 116, awayPf: 116, awayPa: 116 },
    ...Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, name: `X${i}`, ppg: 100 - i, oppg: 100 + i })),
  ]) };
  const m = buildMatchup(league, '1', '2');
  const res = evaluateMatch({ am: m.Am, ae: m.Ae, bm: m.Bm, be: m.Be, xp: m.xp, xm: m.xm, yp: m.yp, ym: m.ym, c: m.c }, { teams: league.teams.length });
  assert.equal(res.ok, true);
  assert.ok(['OVER', 'UNDER', 'AUCUN'].includes(res.verdict));
});

test('loadLeague NBA : fetch simulé (classement + calendriers)', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    const body = url.includes('/standings') ? espnStandings : url.includes('/teams/2/schedule') ? espnSchedule : { events: [] };
    return { ok: true, json: async () => body };
  };
  const d = await loadLeague('NBA', fakeFetch, { now: new Date('2026-12-26T10:00:00Z') });
  assert.equal(d.league, 'NBA');
  assert.equal(d.teams.length, 2);
  assert.equal(d.teams.find((t) => t.id === '2').homePf, 130);
  assert.equal(calls.length, 3);
  assert.equal(d.c, 2 * (109.1875 + 120) / 2);
});

test('loadLeague Euroligue : cherche la dernière journée jouée', async () => {
  const fakeFetch = async (url) => {
    const r = Number(url.match(/rounds\/(\d+)/)[1]);
    if (r > 10) return { ok: true, json: async () => ({ teams: [{ gamesPlayed: 0, pointsFor: 0, pointsAgainst: 0, club: { code: 'X' } }] }) };
    return { ok: true, json: async () => eurolRound };
  };
  const d = await loadLeague('EUROLEAGUE', fakeFetch, { now: new Date('2026-12-26T10:00:00Z') });
  assert.equal(d.round, 10);
  assert.equal(d.season, 2026);
  assert.equal(d.teams.length, 2);
});

test('erreur réseau propagée (le cache est géré par l\'appli)', async () => {
  const bad = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(loadLeague('NBA', bad), /HTTP 403/);
});
