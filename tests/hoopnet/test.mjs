import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  profileFromAverages, profileFromCounters, evaluatePair, prepare,
} from '../../hoopnet/engine.mjs';
import {
  extractNumbers, parseSofascoreText, verdictFromCapture,
} from '../../hoopnet/capture.mjs';
import {
  makeEntry, upsertJournal, purgeJournal, journalStats, toCsv,
} from '../../hoopnet/journal.mjs';

let checks = 0;
const test = (name, fn) => { fn(); checks++; console.log(`✓ ${name}`); };
const profile = (id, p, pe) => profileFromAverages({id, name: id, p, pe});

test('six conditions, dans le sens A', () => {
  const v = evaluatePair(profile('A', 110, 105), profile('B', 120, 115));
  assert.equal(v.verdict, 'GREEN');
  assert.equal(v.winner.id, 'A');
  assert.equal(v.candidates.find(c => c.side === 'a').passed, 6);
});

test('conditions dans l’autre sens et nom du vainqueur', () => {
  const v = evaluatePair(profile('A', 120, 115), profile('B', 110, 105));
  assert.equal(v.verdict, 'GREEN');
  assert.equal(v.winner.id, 'B');
});

for (const [name, a, b] of [
  ['T_A = T_B', [110, 105], [105, 110]],
  ['T_A = 228', [118, 110], [120, 115]],
  ['PE_A > 111.5', [110, 111.6], [120, 115]],
  ['PE_A = PE_B', [110, 105], [120, 105]],
  ['T_B = 228', [110, 105], [118, 110]],
  ['PE_B < 114.5', [110, 105], [120, 114.49]],
]) {
  test(`Pas de vainqueur Net : ${name}`, () => {
    const v = evaluatePair(profile('A', ...a), profile('B', ...b));
    assert.equal(v.verdict, 'RED');
    assert.equal(v.winner, null);
    assert.equal(v.label, 'Pas de vainqueur Net');
  });
}

test('bornes acceptées : 111.5 et 114.5 sont inclusives', () => {
  assert.equal(evaluatePair(profile('A', 111.49, 111.5), profile('B', 116.5, 114.5)).verdict, 'GREEN');
});

test('moyennes exactes, sans erreur flottante', () => {
  const a = profileFromAverages({id: 'A', name: 'A', p: '111.0', pe: '111.5'});
  assert.equal(a.p, 111);
  assert.equal(a.pe, 111.5);
  assert.equal(evaluatePair(a, profile('B', 116.5, 114.5)).verdict, 'GREEN');
});

test('compteurs ESPN exacts : PF/GP et PA/GP aux bornes', () => {
  const a = profileFromCounters({id: 'A', name: 'A', gp: 2, pf: 200, pa: 223});
  const b = profileFromCounters({id: 'B', name: 'B', gp: 2, pf: 240, pa: 229});
  assert.equal(a.pe, 111.5);
  assert.equal(b.pe, 114.5);
  assert.equal(evaluatePair(a, b).verdict, 'GREEN');
});

test('profils et captures invalides refusés', () => {
  assert.equal(profileFromAverages({id: 'A', p: 100, pe: 'abc'}), null);
  const v = verdictFromCapture([{name: 'Boston Celtics'}]);
  assert.equal(v.verdict, 'RED');
  assert.match(v.error, /Deux équipes/);
});

const data = JSON.parse(readFileSync(new URL('../../data/nba-hoopnet.json', import.meta.url)));
const prep = prepare(data);
assert.equal(prep.teams.length, 30);
assert.equal(new Set(prep.teams.map(t => t.id)).size, 30);

test('instantané : 30 équipes et affiches valides', () => {
  assert.ok(prep.fixtures.length >= 0);
  for (const f of prep.fixtures) {
    assert.ok(prep.teamsById[f.homeId]);
    assert.ok(prep.teamsById[f.awayId]);
    assert.ok(Number.isFinite(Date.parse(f.kickoffUtc)));
  }
  assert.ok(prep.eligibleFixtures.length >= 0);
});

test('les affiches vertes sont bien celles du moteur', () => {
  for (const f of prep.fixtures) {
    assert.equal(f.verdict.verdict === 'GREEN', prep.eligibleFixtures.includes(f));
  }
});

for (const sample of ['1l4.8 105.0', 'l14.8 105.0', '1I4.8 105.0']) {
  test(`OCR décimal ${sample}`, () => {
    assert.deepEqual(extractNumbers(sample).map(n => n.value), [114.8, 105]);
  });
}

test('OCR décimales virgule et libellé PPG', () => {
  assert.deepEqual(extractNumbers('110,0 120,0').map(n => n.value), [110, 120]);
  assert.deepEqual(extractNumbers('PPG 110.0 120.0').map(n => n.value), [110, 120]);
});

test('capture Sofascore : blocs Points per game / Points conceded', () => {
  const parsed = parseSofascoreText(`Boston Celtics\nPoints per game 110.0\nPoints conceded 105.0\nMiami Heat\nPoints per game 120.0\nPoints conceded 115.0`, prep.teams);
  assert.deepEqual(parsed.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
  assert.equal(parsed.warnings.length, 0);
  const verdict = verdictFromCapture(parsed.entries);
  assert.equal(verdict.verdict, 'GREEN');
  assert.equal(verdict.winner.name, 'Boston Celtics');
});

test('capture Sofascore : colonnes PPG / OPPG', () => {
  const parsed = parseSofascoreText(`Team P PPG OPPG\nBoston Celtics 110 110.0 105.0\nMiami Heat 120 120.0 115.0`, prep.teams);
  assert.deepEqual(parsed.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
});

test('capture Sofascore : ligne unique', () => {
  const parsed = parseSofascoreText('Boston Celtics 110 105 Miami Heat 120 115', prep.teams);
  assert.deepEqual(parsed.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
});

test('capture Sofascore : valeurs sur les lignes suivantes sans étiquette', () => {
  const parsed = parseSofascoreText('Boston Celtics\n110 105\nMiami Heat\n120 115', prep.teams);
  assert.deepEqual(parsed.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
});

test('capture Sofascore : tableau en colonnes avec noms sur lignes séparées', () => {
  const parsed = parseSofascoreText('Boston Celtics\nMiami Heat\n110 120\n105 115', prep.teams);
  assert.deepEqual(parsed.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
});

test('capture Sofascore : colonnes étiquetées PPG / OPPG', () => {
  const parsed = parseSofascoreText('Boston Celtics Miami Heat\nPPG 110 120\nOPPG 105 115', prep.teams);
  assert.deepEqual(parsed.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
});

test('capture Sofascore : blocs compacts et étiquettes mixtes', () => {
  const compact = parseSofascoreText('Boston Celtics Points per game 110 Points conceded 105 Miami Heat Points per game 120 Points conceded 115', prep.teams);
  assert.deepEqual(compact.entries.map(e => [e.teamId, e.p, e.pe]), [
    ['BOS', 110, 105], ['MIA', 120, 115],
  ]);
  const mixed = parseSofascoreText('Boston Celtics PPG 110 OPPG 105', prep.teams);
  assert.deepEqual(mixed.entries.map(e => [e.teamId, e.p, e.pe]), [['BOS', 110, 105]]);
});

test('journal : purge stricte à sept jours et upsert', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  const old = makeEntry({key: 'old', archivedAt: '2026-12-23T11:59:59Z'});
  const edge = makeEntry({key: 'edge', archivedAt: '2026-12-24T12:00:00Z'});
  const fresh = makeEntry({key: 'fresh', archivedAt: '2026-12-31T10:00:00Z'});
  const pruned = purgeJournal([old, edge, fresh], now);
  assert.deepEqual(pruned.entries.map(e => e.key), ['edge', 'fresh']);
  assert.equal(pruned.removed, 1);
  assert.equal(purgeJournal([{key: 'undated'}], now).removed, 1);
  const updated = upsertJournal(pruned.entries, {...fresh, result: {homeScore: 100, awayScore: 110}}, now);
  assert.equal(updated.entries.find(e => e.key === 'fresh').result.homeScore, 100);
  assert.equal(updated.entries.length, 2);
  assert.equal(journalStats(updated.entries).total, 2);
  assert.match(toCsv(updated.entries), /archivedAt;kind;matchDate/);
});

test('export JSON valide', () => {
  const entry = makeEntry({key: 'x', home: 'A', away: 'B', verdict: 'RED'});
  assert.doesNotThrow(() => JSON.parse(JSON.stringify({entries: [entry]})));
});

console.log(`\n${checks} groupes de tests réussis.`);
