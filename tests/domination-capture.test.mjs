import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  similarity, matchTeam, parseDateFrom, parseScoreFrom, parseCaptureText,
  captureOutcomes, buildCaptureMatch, findCaptureContext, normalizeName,
  cleanName, isHeaderLine, guessCaptureTeams
} from '../domination/capture.mjs';
import { evaluateMatch } from '../domination/engine.mjs';

/* Texte tel qu'un OCR le rend sur une capture FotMob « Équipe vs équipe » :
   la date, l'en-tête de compétition, puis la ligne de score. */
const FOTMOB_TEXT = `Équipe vs équipe
AFC Fylde
Gateshead FC
Matches précédents (11)
sam. 22 nov. 2025
NATIONAL LEAGUE
AFC Fylde 3 - 0 Gateshead FC
sam. 15 févr. 2025
NATIONAL LEAGUE NORTH
Gateshead FC 0 - 2 AFC Fylde
sam. 5 oct. 2024
NATIONAL LEAGUE
AFC Fylde 1 - 1 Gateshead FC
mar. 20 août 2024
NATIONAL LEAGUE
Gateshead FC 0 - 4 AFC Fylde
sam. 12 mars 2022
NATIONAL LEAGUE NORTH
Gateshead FC 0 - 3 AFC Fylde`;

test('les noms de clubs se comparent malgré les variantes et les fautes', () => {
  assert.ok(similarity('AFC Fylde', 'Fylde') > 0.8);
  assert.ok(similarity('Gateshead FC', 'Gateshead') > 0.8);
  assert.ok(similarity('Gateshead', 'Gatehead') > 0.6);
  assert.ok(similarity('AFC Fylde', 'Gateshead') < 0.2);
  assert.equal(normalizeName('AFC Fylde'), 'fylde');
  assert.equal(normalizeName('Dagenham & Redbridge'), 'dagenham redbridge');
  const found = matchTeam('Fylde', [{ name: 'AFC Fylde' }, { name: 'Gateshead' }]);
  assert.equal(found.team.name, 'AFC Fylde');
  assert.equal(matchTeam('Inconnu FC', [{ name: 'AFC Fylde' }]), null);
});

test('les dates françaises, numériques et ISO sont reconnues', () => {
  assert.equal(parseDateFrom('sam. 5 févr. 2022').date, '2022-02-05');
  assert.equal(parseDateFrom('05/02/2022').date, '2022-02-05');
  assert.equal(parseDateFrom('2022-02-05').date, '2022-02-05');
  assert.equal(parseDateFrom('12 mars 2022').date, '2022-03-12');
  assert.equal(parseDateFrom('AFC Fylde').date, null);
});

test('un score se lit avec tiret, demi-cadratin ou deux-points', () => {
  assert.deepEqual(
    [parseScoreFrom('AFC Fylde 3 - 0 Gateshead').homeGoals, parseScoreFrom('AFC Fylde 3 - 0 Gateshead').awayGoals],
    [3, 0]
  );
  assert.equal(parseScoreFrom('Gateshead 0–2 Fylde').awayGoals, 2);
  assert.equal(parseScoreFrom('Fylde 1:1 Gateshead').homeGoals, 1);
  assert.equal(parseScoreFrom('NATIONAL LEAGUE'), null);
});

test('la capture FotMob donne cinq lignes exploitables', () => {
  const { rows, warnings } = parseCaptureText(FOTMOB_TEXT);
  assert.equal(rows.length, 5);
  assert.deepEqual(warnings, []);
  assert.equal(rows[0].date, '2025-11-22');
  assert.equal(rows[0].homeName, 'AFC Fylde');
  assert.equal(rows[0].awayName, 'Gateshead FC');
  assert.equal(rows[0].homeGoals, 3);
  assert.equal(rows[4].date, '2022-03-12');
});

test('la mise en page verticale (nom, score, nom) est comprise elle aussi', () => {
  const text = `sam. 5 févr. 2022
AFC Fylde
3 - 0
Gateshead FC`;
  const { rows } = parseCaptureText(text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].homeName, 'AFC Fylde');
  assert.equal(rows[0].awayName, 'Gateshead FC');
  assert.equal(rows[0].homeGoals, 3);
});

test('les en-têtes de compétition ne deviennent jamais des noms de club', () => {
  const { rows } = parseCaptureText('NATIONAL LEAGUE NORTH\n15/02/2022\nFylde 2 - 0 Gateshead');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].homeName, 'Fylde');
  assert.equal(rows[0].awayName, 'Gateshead');
});

test('les résultats sont comptés pour l’équipe qui reçoit, quel que soit l’ordre', () => {
  const { rows } = parseCaptureText(FOTMOB_TEXT);
  const { summary, total, warnings } = captureOutcomes(rows, 'AFC Fylde', 'Gateshead FC');
  assert.deepEqual(warnings, []);
  assert.equal(total, 5);
  assert.equal(summary.winsHome, 4);
  assert.equal(summary.winsAway, 0);
  assert.equal(summary.draws, 1);
  assert.deepEqual(summary.recent, ['H', 'H', 'D', 'H', 'H']);
  assert.equal(summary.lastDate, '2025-11-22');

  /* même liste lue dans l'autre sens : on étudie Gateshead à domicile */
  const flipped = captureOutcomes(rows, 'Gateshead FC', 'AFC Fylde');
  assert.equal(flipped.summary.winsHome, 0);
  assert.equal(flipped.summary.winsAway, 4);
  assert.deepEqual(flipped.summary.recent, ['A', 'A', 'D', 'A', 'A']);
});

test('une ligne dont les deux équipes sont inconnues est écartée avec une explication', () => {
  const rows = [
    { date: '2024-01-01', homeName: 'Ville A', awayName: 'Ville B', homeGoals: 1, awayGoals: 0 },
    { date: '2024-02-01', homeName: 'AFC Fylde', awayName: 'Gateshead', homeGoals: 2, awayGoals: 0 }
  ];
  const { total, warnings } = captureOutcomes(rows, 'AFC Fylde', 'Gateshead');
  assert.equal(total, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Ligne 1/);
});

test('la capture complète (11 confrontations, 9-2-0) donne un signal 1X comme FotMob', () => {
  const rows = [];
  /* 9 victoires Fylde, 2 nuls, aucune victoire Gateshead, sur 11 rencontres */
  for (let index = 0; index < 11; index += 1) {
    const year = 2025 - Math.floor(index / 2);
    const fyldeHome = index % 2 === 0;
    const draw = index === 2 || index === 7;
    const fyldeGoals = draw ? 1 : 3;
    const gatesheadGoals = draw ? 1 : 0;
    rows.push({
      date: `${year}-0${(index % 9) + 1}-1${index % 9}`,
      homeName: fyldeHome ? 'AFC Fylde' : 'Gateshead FC',
      awayName: fyldeHome ? 'Gateshead FC' : 'AFC Fylde',
      homeGoals: fyldeHome ? fyldeGoals : gatesheadGoals,
      awayGoals: fyldeHome ? gatesheadGoals : fyldeGoals
    });
  }
  const { match, resolved } = buildCaptureMatch({
    homeName: 'AFC Fylde',
    awayName: 'Gateshead FC',
    rows,
    standings: { home: { points: 39, played: 22 }, away: { points: 11, played: 23 } }
  });
  assert.equal(resolved.total, 11);
  assert.equal(resolved.summary.winsHome, 9);
  assert.equal(resolved.summary.draws, 2);
  const verdict = evaluateMatch(match);
  assert.equal(verdict.status, 'signal');
  assert.equal(verdict.pick, '1X');
  assert.equal(verdict.h2h.gap, 9);
  assert.ok(verdict.ranking.gap >= 10);
});

test('sans classement, la capture reste non évaluable', () => {
  const { rows } = parseCaptureText(FOTMOB_TEXT);
  const { match } = buildCaptureMatch({ homeName: 'AFC Fylde', awayName: 'Gateshead FC', rows });
  const verdict = evaluateMatch(match);
  assert.equal(verdict.status, 'insufficient');
});

test('le moteur OCR embarqué est bien branché (bundle ESM, binaire présent)', async () => {
  globalThis.self = globalThis;
  const module = await import('../domination/vendor/tesseract/tesseract.esm.min.js');
  const engine = typeof module.createWorker === 'function' ? module : module.default;
  assert.equal(typeof engine.createWorker, 'function', 'createWorker exposé');

  const ocr = await import('../domination/ocr.mjs');
  const core = ocr.coreFilePath();
  assert.match(core, /tesseract-core-(simd-)?lstm\.wasm\.js$/);
  assert.ok(existsSync(fileURLToPath(core)), `binaire absent : ${core}`);
  assert.ok(existsSync(new URL('../domination/vendor/tesseract/worker.min.js', import.meta.url)));
  assert.ok(existsSync(new URL('../domination/vendor/tesseract/lang/fra.traineddata.gz', import.meta.url)));
  assert.equal(typeof ocr.simdSupported(), 'boolean');
});

test('les points sont repris de l’instantané quand les deux clubs y figurent', () => {
  const snapshot = JSON.parse(readFileSync(new URL('../data/domination.json', import.meta.url), 'utf8'));
  const context = findCaptureContext(snapshot.leagues, 'AFC Fylde', 'Gateshead FC');
  assert.ok(context, 'contexte introuvable');
  assert.equal(context.league.id, 'eng.5');
  assert.equal(context.standings.home.points, 39);
  assert.equal(context.standings.away.points, 11);
  assert.equal(findCaptureContext(snapshot.leagues, 'Ville A', 'Ville B'), null);
});


/* Texte réellement produit par l'OCR (Chromium, modèle français, PSM 6) sur la
   capture FotMob de l'utilisateur : thème sombre, logos, notes de match. */
const OCR_FOTMOB = `Matchs précédents
sam. 1 mars 2025                             NATIONAL LEAGUE
Gateshead FC ve)  Te  [= AFC Fylde
sam. 9 nov. 2024                                NATIONAL LEAGUE
AFC Fylde  [=   3-0   Ve)  Gateshead FC
FM
jeu. 11 avr. 2024                            NATIONAL LEAGUE
AFC Fylde  [=   2-0   ge)  Gateshead FC
FM
sam. 28 oct. 2023                                NATIONAL LEAGUE
Gateshead FC  ve)   0-4   [=  AFC Fylde
FM
sam. 5 févr. 2022                         NATIONAL LEAGUE NORTH
Gateshead FC  Ve)   0-3   [=  AFC Fylde
FM
sam. 30 oct. 2021                         NATIONAL LEAGUE NORTH
=                 O                 q`;

test('nettoyage des noms : logos, artefacts et vraies particules', () => {
  assert.equal(cleanName('AFC Fylde  [= '), 'AFC Fylde');
  assert.equal(cleanName('Ve)  Gateshead FC'), 'Gateshead FC');
  assert.equal(cleanName('Gateshead FC ve)  Te  [= AFC Fylde'), 'Gateshead FC AFC Fylde');
  assert.equal(cleanName('St Albans City FC'), 'St Albans City FC');
  assert.equal(cleanName('Dagenham & Redbridge'), 'Dagenham Redbridge');
  assert.equal(cleanName('@) Gateshead FC (5)'), 'Gateshead FC');
  assert.equal(cleanName('[=   Ve)  '), '');
});

test('les en-têtes ne deviennent jamais des équipes', () => {
  assert.equal(isHeaderLine('Matchs précédents (11)'), true);
  assert.equal(isHeaderLine('Équipe vs équipe'), true);
  assert.equal(isHeaderLine('Victoires 9'), true);
  assert.equal(isHeaderLine('11 matchs'), true);
  assert.equal(isHeaderLine('AFC Fylde'), false);
  assert.equal(isHeaderLine('Gateshead FC'), false);
});

test('les dates et les bilans ne sont pas pris pour des scores', () => {
  assert.equal(parseScoreFrom('2021-10-30'), null);
  assert.equal(parseScoreFrom('9 - 2 - 0'), null);
  assert.equal(parseScoreFrom('14 - 40'), null);
  assert.equal(parseScoreFrom('AFC Fylde 3-0 Gateshead FC').homeGoals, 3);
});

test('la capture FotMob sombre de l’utilisateur donne quatre lignes propres', () => {
  const { rows } = parseCaptureText(OCR_FOTMOB);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => row.date), ['2024-11-09', '2024-04-11', '2023-10-28', '2022-02-05']);
  assert.deepEqual(rows.map(row => `${row.homeName} ${row.homeGoals}-${row.awayGoals} ${row.awayName}`), [
    'AFC Fylde 3-0 Gateshead FC',
    'AFC Fylde 2-0 Gateshead FC',
    'Gateshead FC 0-4 AFC Fylde',
    'Gateshead FC 0-3 AFC Fylde'
  ]);
  const guessed = guessCaptureTeams(rows);
  assert.deepEqual(guessed, { home: 'AFC Fylde', away: 'Gateshead FC' });
  const { summary } = captureOutcomes(rows, guessed.home, guessed.away);
  assert.equal(summary.winsHome, 4);
  assert.equal(summary.winsAway, 0);
  assert.deepEqual(summary.recent, ['H', 'H', 'H', 'H']);
});

test('les deux équipes sont déduites de la fréquence, pas de la première ligne', () => {
  const rows = [
    { date: null, homeName: 'Matchs précédents', awayName: 'AFC Fylde', homeGoals: 1, awayGoals: 0 },
    { date: '2024-01-01', homeName: 'Gateshead FC', awayName: 'AFC Fylde', homeGoals: 0, awayGoals: 2 },
    { date: '2023-01-01', homeName: 'AFC Fylde', awayName: 'Gateshead FC', homeGoals: 1, awayGoals: 1 }
  ];
  assert.deepEqual(guessCaptureTeams(rows), { home: 'AFC Fylde', away: 'Gateshead FC' });
});
