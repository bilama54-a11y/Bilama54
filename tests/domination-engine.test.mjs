import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRITERIA_DEFAULT, normalizeCriteria, slug, dayKeyOf, shiftDayKey,
  h2hStats, rankingStats, dominationScore, evaluateMatch,
  eligibleMatches, eligibleByDay, selectDay, matchesForDay, availableDays,
  h2hFromSummary, squadPairMatch, findSquadTeam,
  doubleChanceModel, toCsv, JOURNAL_COLUMNS, manualScenario
} from '../domination/engine.mjs';

/* ------------------------------------------------------------------ */
/* fabriques                                                           */
/* ------------------------------------------------------------------ */

const day = (offset = 0) => new Date(Date.UTC(2026, 11, 20 + offset, 18, 30)).toISOString();

function meeting(dateOffset, homeGoals, awayGoals, home = 'Alpha', away = 'Beta') {
  // dateOffset 0 = confrontation la plus récente
  return { date: day(-1 - dateOffset * 3), homeId: slug(home), awayId: slug(away), homeGoals, awayGoals };
}

/** 7 confrontations : Alpha 6 victoires, Beta 1 — dont 4 des 5 dernières pour Alpha. */
const H2H_STRONG = [
  meeting(0, 2, 0), meeting(1, 0, 2), meeting(2, 3, 1),
  meeting(3, 2, 1), meeting(4, 1, 0), meeting(5, 2, 0), meeting(6, 1, 0)
];

function match(overrides = {}) {
  const base = {
    id: 'eng.2:alpha-beta',
    kickoff: day(0),
    league: { id: 'eng.2', name: 'Championship', country: 'Angleterre', confederation: 'UEFA', tier: 'D2' },
    home: { id: 'alpha', name: 'Alpha' },
    away: { id: 'beta', name: 'Beta' },
    standings: {
      home: { rank: 2, points: 48, played: 24, gf: 46, ga: 21 },
      away: { rank: 19, points: 27, played: 24, gf: 22, ga: 41 }
    },
    h2h: { meetings: H2H_STRONG },
    odds: { home: 1.7, draw: 3.6, away: 5.2 }
  };
  const side = (baseSide, overSide) =>
    (overSide === null ? null : overSide === undefined ? baseSide : { ...baseSide, ...overSide });
  const st = overrides.standings;
  return {
    ...base,
    ...overrides,
    standings: st === undefined ? base.standings : { home: side(base.standings.home, st.home), away: side(base.standings.away, st.away) },
    h2h: overrides.h2h === undefined ? base.h2h : { ...base.h2h, ...overrides.h2h }
  };
}

/* ------------------------------------------------------------------ */
/* paramètres                                                          */
/* ------------------------------------------------------------------ */

test('critères par défaut conformes à l’énoncé (4 victoires, 2 récentes, 10 points)', () => {
  assert.equal(CRITERIA_DEFAULT.h2hGapMin, 4);
  assert.equal(CRITERIA_DEFAULT.recentWinsMin, 2);
  assert.equal(CRITERIA_DEFAULT.recentWindow, 5);
  assert.equal(CRITERIA_DEFAULT.pointsGapMin, 10);
  assert.equal('dailyQuota' in CRITERIA_DEFAULT, false, 'aucun quota dans les critères');
});

test('normalizeCriteria borne, arrondit et répare les saisies incohérentes', () => {
  const c = normalizeCriteria({
    h2hGapMin: '6', pointsGapMin: 999, recentWindow: 2, recentWinsMin: 9, minPlayed: -4, dailyQuota: 0
  });
  assert.equal(c.h2hGapMin, 6);
  assert.equal(c.pointsGapMin, 40); // borne haute
  assert.equal(c.recentWinsMin, 2); // borné par la fenêtre
  assert.equal(c.minPlayed, 0);
  assert.equal('dailyQuota' in c, false, 'un réglage obsolète est ignoré');
});

test('slug et clés de jour tolèrent accents et décalages horaires', () => {
  assert.equal(slug('Atlético Mineiro'), 'atleticomineiro');
  assert.equal(dayKeyOf('2026-12-20T23:30:00Z', 0), '2026-12-20');
  assert.equal(dayKeyOf('2026-12-20T23:30:00Z', 120), '2026-12-21');
  assert.equal(shiftDayKey('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDayKey('2026-03-01', -1), '2026-02-28');
});

/* ------------------------------------------------------------------ */
/* face-à-face                                                         */
/* ------------------------------------------------------------------ */

test('h2hStats compte victoires, nuls et fenêtre récente', () => {
  const s = h2hStats(match());
  assert.equal(s.total, 7);
  assert.equal(s.winsHome, 6);
  assert.equal(s.winsAway, 1);
  assert.equal(s.draws, 0);
  assert.equal(s.gap, 5);
  assert.equal(s.dominantSide, 'home');
  assert.equal(s.recent.played, 5);
  assert.equal(s.recent.winsHome, 4); // les 5 plus récentes : V, D, V, V, V
  assert.equal(s.recent.winsAway, 1);
  assert.equal(s.ok, true);
});

test('h2hStats lit correctement les rencontres jouées à domicile inversé', () => {
  const reversed = [
    { date: day(-1), homeId: 'beta', awayId: 'alpha', homeGoals: 0, awayGoals: 2 },
    { date: day(-2), homeId: 'beta', awayId: 'alpha', homeGoals: 1, awayGoals: 0 },
    { date: day(-3), homeId: 'beta', awayId: 'alpha', homeGoals: 0, awayGoals: 3 },
    { date: day(-4), homeId: 'beta', awayId: 'alpha', homeGoals: 0, awayGoals: 1 }
  ];
  const s = h2hStats(match({ h2h: { meetings: reversed } }));
  assert.equal(s.winsHome, 3); // Alpha gagne 3 fois en déplacement
  assert.equal(s.winsAway, 1);
  assert.equal(s.dominantSide, 'home');
  assert.equal(s.total, 4);
});

test('le face-à-face échoue si l’écart est inférieur à 4 victoires', () => {
  const meetings = [meeting(0, 2, 0), meeting(1, 2, 0), meeting(2, 2, 0), meeting(3, 0, 2), meeting(4, 1, 1)];
  const s = h2hStats(match({ h2h: { meetings } }));
  assert.equal(s.gap, 2);
  assert.equal(s.ok, false);
  assert.ok(s.missing.some(m => m.includes('écart de victoires')));
});

test('un écart suffisant mais aucune victoire récente échoue (condition des 2 dernières)', () => {
  // 4 victoires anciennes, puis 5 nuls : écart 4 mais 0 victoire sur les 5 dernières
  const meetings = [
    ...Array.from({ length: 5 }, (_, i) => meeting(i, 1, 1)),
    ...Array.from({ length: 4 }, (_, i) => meeting(5 + i, 2, 0))
  ];
  const s = h2hStats(match({ h2h: { meetings } }));
  assert.equal(s.gap, 4);
  assert.equal(s.recent.winsHome, 0);
  assert.equal(s.ok, false);
  assert.ok(s.missing.some(m => m.includes('dernières')));
});

test('moins de confrontations que le minimum → condition non évaluable', () => {
  const meetings = [meeting(0, 3, 0), meeting(1, 3, 0), meeting(2, 3, 0)];
  const s = h2hStats(match({ h2h: { meetings } }));
  assert.equal(s.evaluated, false);
  assert.equal(s.ok, false);
  assert.ok(s.missing.some(m => m.includes('moins de 4')));
});

/* ------------------------------------------------------------------ */
/* classement                                                          */
/* ------------------------------------------------------------------ */

test('rankingStats valide un écart de 21 points', () => {
  const r = rankingStats(match());
  assert.equal(r.available, true);
  assert.equal(r.gap, 21);
  assert.equal(r.betterSide, 'home');
  assert.equal(r.ok, true);
});

test('rankingStats refuse un écart de 9 points ou un manque de matchs joués', () => {
  const close = rankingStats(match({
    standings: { away: { rank: 8, points: 39, played: 24, gf: 30, ga: 30 } }
  }));
  assert.equal(close.gap, 9);
  assert.equal(close.ok, false);

  const early = rankingStats(match({
    standings: {
      home: { rank: 2, points: 12, played: 4, gf: 9, ga: 4 },
      away: { rank: 20, points: 0, played: 4, gf: 1, ga: 11 }
    }
  }));
  assert.equal(early.ok, false);
  assert.ok(early.missing.some(m => m.includes('matchs joués')));
});

test('rankingStats signale un classement indisponible', () => {
  const r = rankingStats(match({ standings: { home: null, away: null } }));
  assert.equal(r.available, false);
  assert.equal(r.ok, false);
});

/* ------------------------------------------------------------------ */
/* verdict                                                             */
/* ------------------------------------------------------------------ */

test('les deux conditions réunies → 1X pour le dominateur à domicile', () => {
  const v = evaluateMatch(match());
  assert.equal(v.status, 'signal');
  assert.equal(v.dominantSide, 'home');
  assert.equal(v.pick, '1X');
  assert.equal(v.dominantName, 'Alpha');
  assert.ok(v.score >= 60 && v.score <= 100);
});

test('dominateur à l’extérieur → X2', () => {
  const meetings = H2H_STRONG.map(m => ({
    ...m, homeId: 'beta', awayId: 'alpha',
    homeGoals: m.awayGoals, awayGoals: m.homeGoals
  }));
  const v = evaluateMatch(match({
    home: { id: 'beta', name: 'Beta' },
    away: { id: 'alpha', name: 'Alpha' },
    standings: {
      home: { rank: 19, points: 27, played: 24, gf: 22, ga: 41 },
      away: { rank: 2, points: 48, played: 24, gf: 46, ga: 21 }
    },
    h2h: { meetings }
  }));
  assert.equal(v.status, 'signal');
  assert.equal(v.dominantSide, 'away');
  assert.equal(v.pick, 'X2');
});

test('face-à-face et classement en désaccord → CONFLIT, aucun pari', () => {
  const v = evaluateMatch(match({
    standings: {
      home: { rank: 18, points: 26, played: 24, gf: 24, ga: 39 },
      away: { rank: 3, points: 47, played: 24, gf: 44, ga: 22 }
    }
  }));
  assert.equal(v.status, 'conflit');
  assert.equal(v.pick, null);
  assert.ok(v.reasons.some(r => r.includes('équipes différentes')));
});

test('une seule condition remplie → PARTIEL, jamais proposé', () => {
  const v = evaluateMatch(match({
    standings: { away: { rank: 4, points: 45, played: 24, gf: 40, ga: 24 } }
  }));
  assert.equal(v.status, 'partial');
  assert.equal(v.pick, null);
  assert.ok(v.reasons.some(r => r.includes('classement')));
});

test('données absentes → INSUFFISANT, jamais deviné', () => {
  const v = evaluateMatch(match({ h2h: { meetings: [] }, standings: { home: null, away: null } }));
  assert.equal(v.status, 'insufficient');
  assert.equal(v.pick, null);
  assert.equal(v.ranking.available, false);
});

test('l’indice de domination reste borné et croît avec les écarts', () => {
  const low = dominationScore({ gap: 0, total: 2, recent: { winsDominant: 0 } }, { gap: 0, playedHome: 4, playedAway: 4 });
  const high = dominationScore({ gap: 20, total: 12, recent: { winsDominant: 6 } }, { gap: 40, playedHome: 30, playedAway: 30 });
  assert.ok(low >= 0 && low <= 3);
  assert.ok(high >= 99 && high <= 100);
  for (let gap = 0; gap <= 10; gap += 1) {
    const s = dominationScore({ gap, total: 8, recent: { winsDominant: gap } }, { gap: gap * 2, playedHome: 20, playedAway: 20 });
    assert.ok(s >= 0 && s <= 100);
  }
});

/* ------------------------------------------------------------------ */
/* quota et sélection du jour                                          */
/* ------------------------------------------------------------------ */

test('eligibleMatches ne renvoie que les matchs qui valident les deux conditions', () => {
  const matches = [
    match({ id: 'ok', kickoff: day(0) }),
    match({ id: 'near', kickoff: day(0), standings: { away: { rank: 4, points: 41 } } }),
    match({ id: 'sans-h2h', kickoff: day(0), h2h: { meetings: [] } })
  ];
  const eligible = eligibleMatches(matches);
  assert.deepEqual(eligible.map(row => row.match.id), ['ok']);
  assert.equal(eligible[0].verdict.status, 'signal');
  assert.deepEqual(eligibleMatches([]), []);
});

test('eligibleByDay groupe par jour sans créer de journée vide', () => {
  const matches = [
    match({ id: 'a', kickoff: day(0) }),
    match({ id: 'b', kickoff: day(1) }),
    match({ id: 'c', kickoff: day(1), standings: { away: { rank: 4, points: 44 } } })
  ];
  const groups = eligibleByDay(matches);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(group => group.day), [dayKeyOf(day(0)), dayKeyOf(day(1))]);
  assert.deepEqual(groups.map(group => group.matches.length), [1, 1]);
  assert.deepEqual(eligibleByDay([matches[2]]), [], 'aucun jour éligible → liste vide');
});

test('selectDay garde tous les signaux et ne complète jamais avec des non-conformes', () => {
  const matches = [
    match({ id: 'm1', kickoff: day(0) }),
    match({ id: 'm2', kickoff: day(1) }),
    match({ id: 'm3', kickoff: day(1), standings: { away: { rank: 5, points: 45 } } }),
    match({ id: 'm4', kickoff: day(1), h2h: { meetings: [] } })
  ];
  const result = selectDay(matches);
  assert.equal(result.analysed, 4);
  assert.equal(result.signals.length, 2);
  assert.deepEqual(result.signals.map(r => r.match.id).sort(), ['m1', 'm2']);
  assert.equal(result.near.length, 2);
  assert.ok(result.near.every(r => r.verdict.status !== 'signal'));
  assert.equal('target' in result, false, 'plus de quota dans le résultat');
  assert.equal(result.counts.signal, 2);
  assert.equal(result.counts.insufficient, 1);
});

test('selectDay ne complète jamais avec des non-conformes, même sur 24 affiches', () => {
  const matches = [
    match({ id: 'ok1' }),
    match({ id: 'x1', standings: { away: { rank: 4, points: 45 } } }),
    ...Array.from({ length: 22 }, (_, i) => match({
      id: `p${i}`,
      standings: { away: { rank: 4, points: 45 } }
    }))
  ];
  const result = selectDay(matches);
  assert.equal(result.signals.length, 1);
  assert.equal(result.analysed, 24);
  assert.equal(result.near.length, 8); // échantillon d'écarts, jamais comptés
});

test('selectDay trie par indice de domination décroissant', () => {
  const strong = match({ id: 'strong' });
  const weaker = match({
    id: 'weaker',
    standings: { away: { rank: 12, points: 35, played: 24, gf: 30, ga: 33 } }
  });
  const result = selectDay([weaker, strong]);
  assert.deepEqual(result.signals.map(r => r.match.id), ['strong', 'weaker']);
  assert.ok(result.signals[0].verdict.score > result.signals[1].verdict.score);
});

test('filtrage par jour local et liste des journées', () => {
  const matches = [match({ id: 'a', kickoff: '2026-12-20T22:30:00Z' }), match({ id: 'b', kickoff: day(1) })];
  assert.deepEqual(matchesForDay(matches, '2026-12-21').map(m => m.id), ['b']);
  assert.deepEqual(matchesForDay(matches, '2026-12-21', 120).map(m => m.id), ['a', 'b']);
  assert.deepEqual(availableDays(matches), ['2026-12-20', '2026-12-21']);
});

/* ------------------------------------------------------------------ */
/* probabilités et export                                              */
/* ------------------------------------------------------------------ */

test('doubleChanceModel renvoie des probabilités cohérentes', () => {
  const model = doubleChanceModel(match());
  const total = model.p1 + model.px + model.p2;
  assert.ok(Math.abs(total - 1) < 1e-3); // troncature à 8 buts par équipe
  assert.ok(model.p1 > model.p2);
  assert.ok(model.p1x > 0.5 && model.p1x < 1);
  assert.ok(Math.abs(model.p1x + model.p2 - 1) < 1e-3);
  assert.ok(model.fair1x > 1 && model.fair1x < 2);
  assert.ok(model.lambdaHome > model.lambdaAway);
});

test('doubleChanceModel refuse de calculer sans historique suffisant', () => {
  const early = match();
  early.standings = {
    home: { points: 6, played: 2, gf: 4, ga: 2 },
    away: { points: 1, played: 2, gf: 1, ga: 4 }
  };
  assert.equal(doubleChanceModel(early), null);
  const empty = match();
  empty.standings = {};
  assert.equal(doubleChanceModel(empty), null);
});

test('toCsv échappe les séparateurs et les guillemets', () => {
  const csv = toCsv(
    [{ addedAt: '2026-12-20', match: 'Alpha "A" ; Beta', result: 'Gagné' }],
    JOURNAL_COLUMNS
  );
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('"Alpha ""A"" ; Beta"'));
  assert.ok(lines[0].startsWith('Ajouté le;Coup d’envoi'));
});

/* ------------------------------------------------------------------ */
/* calculateur manuel                                                 */
/* ------------------------------------------------------------------ */

test('le calculateur manuel reconstruit un signal conforme', () => {
  const { verdict, match } = manualScenario({
    winsHome: 7, winsAway: 1, recentHome: 3, recentAway: 0,
    pointsHome: 46, pointsAway: 28, playedHome: 22, playedAway: 22
  });
  assert.equal(match.h2h.meetings.length >= 7, true);
  assert.equal(verdict.status, 'signal');
  assert.equal(verdict.pick, '1X');
  assert.equal(verdict.h2h.winsHome, 7);
  assert.equal(verdict.h2h.winsAway, 1);
});

test('le calculateur manuel reproduit le conflit et les refus', () => {
  const conflict = manualScenario({
    winsHome: 1, winsAway: 6, recentHome: 0, recentAway: 4,
    pointsHome: 45, pointsAway: 25, playedHome: 20, playedAway: 20
  }).verdict;
  assert.equal(conflict.status, 'conflit');

  const refused = manualScenario({
    winsHome: 4, winsAway: 2, recentHome: 1, recentAway: 1,
    pointsHome: 30, pointsAway: 26, playedHome: 20, playedAway: 20
  }).verdict;
  assert.equal(refused.status, 'partial');
  assert.equal(refused.pick, null);
});

test('le calculateur manuel borne les saisies incohérentes', () => {
  const { verdict } = manualScenario({
    winsHome: 2, winsAway: 2, recentHome: 9, recentAway: 9,
    pointsHome: -5, pointsAway: 500, playedHome: 0, playedAway: 99
  });
  assert.ok(verdict.h2h.recent.winsHome <= 5);
  assert.ok(verdict.h2h.recent.played <= 5);
  assert.equal(verdict.ranking.pointsHome, 0);
  assert.equal(verdict.ranking.pointsAway, 200);
});

/* ------------------------------------------------------------------ */
/* étude d'une confrontation saisie à la main                          */
/* ------------------------------------------------------------------ */

const SQUAD = {
  teams: [
    { id: 'rangers', name: 'Rangers', rank: 1, points: 45, played: 18, gf: 40, ga: 12 },
    { id: 'dundee', name: 'Dundee', rank: 9, points: 20, played: 19, gf: 18, ga: 31 }
  ],
  // i = rangers (index 0), j = dundee (index 1) : 4 victoires de Rangers, 0 de Dundee,
  // 3 nuls, et « HHHDH » = 5 dernières, la plus récente en tête.
  pairs: [[0, 1, 4, 0, 3, 'HHHDH', '2026-11-02']]
};

test('h2hFromSummary recompte les mêmes chiffres que les rencontres', () => {
  const h2h = h2hFromSummary({ winsHome: 4, winsAway: 0, draws: 3, recent: ['H', 'H', 'H', 'D', 'H'] });
  assert.equal(h2h.total, 7);
  assert.equal(h2h.winsHome, 4);
  assert.equal(h2h.winsAway, 0);
  assert.equal(h2h.draws, 3);
  assert.equal(h2h.gap, 4);
  assert.equal(h2h.dominantSide, 'home');
  assert.equal(h2h.recent.winsHome, 4);
  assert.equal(h2h.recent.played, 5);
  assert.equal(h2h.ok, true);
  assert.deepEqual(h2hFromSummary({}).missing, ['aucune confrontation directe']);
});

test('squadPairMatch construit l’affiche et respecte le sens demandé', () => {
  const direct = squadPairMatch(SQUAD, 'rangers', 'dundee', { league: { id: 'sco.1' } });
  assert.equal(direct.match.home.name, 'Rangers');
  assert.equal(direct.match.away.name, 'Dundee');
  assert.equal(direct.match.h2hSummary.winsHome, 4);
  assert.deepEqual(direct.match.h2hSummary.recent, ['H', 'H', 'H', 'D', 'H']);
  assert.equal(direct.match.provider, 'manuel');
  assert.equal(direct.match.standings.home.points, 45);

  const flipped = squadPairMatch(SQUAD, 'dundee', 'rangers');
  assert.equal(flipped.match.h2hSummary.winsHome, 0);
  assert.equal(flipped.match.h2hSummary.winsAway, 4);
  assert.deepEqual(flipped.match.h2hSummary.recent, ['A', 'A', 'A', 'D', 'A'], 'série inversée');

  const verdict = evaluateMatch(direct.match);
  assert.equal(verdict.status, 'signal');
  assert.equal(verdict.pick, '1X');
  assert.equal(evaluateMatch(flipped.match).pick, 'X2');

  assert.equal(squadPairMatch(SQUAD, 'rangers', 'rangers').error, 'same-team');
  assert.equal(squadPairMatch(SQUAD, 'rangers', 'celtic').error, 'unknown-team');
  assert.equal(findSquadTeam(SQUAD, 'Rangers').id, 'rangers');
});

test('une paire jamais rencontrée reste non évaluable, sans invention', () => {
  const squad = { teams: SQUAD.teams, pairs: [] };
  const { match } = squadPairMatch(squad, 'rangers', 'dundee');
  const verdict = evaluateMatch(match);
  assert.equal(verdict.status, 'insufficient');
  assert.equal(verdict.h2h.total, 0);
  assert.ok(verdict.h2h.missing.includes('aucune confrontation directe'), verdict.h2h.missing.join(' | '));
  assert.equal(verdict.status, 'insufficient');
});

test('un conflit face-à-face / classement reste un conflit en mode manuel', () => {
  const squad = {
    teams: [
      { id: 'a', name: 'A', rank: 1, points: 50, played: 20, gf: 40, ga: 10 },
      { id: 'b', name: 'B', rank: 10, points: 20, played: 20, gf: 18, ga: 30 }
    ],
    pairs: [[0, 1, 0, 5, 1, 'AAAAD', '2026-11-02']]
  };
  const verdict = evaluateMatch(squadPairMatch(squad, 'a', 'b').match);
  assert.equal(verdict.status, 'conflit');
  assert.equal(verdict.pick, null);
});
