import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEAGUES } from '../vainqueur-net/engine.mjs';
import { parseCapture, matchLeague, matchTeam } from '../vainqueur-net/capture.mjs';

const TEAMS = [
  { id: 'arsenal', league: 'eng.1', name: 'Arsenal' },
  { id: 'chelsea', league: 'eng.1', name: 'Chelsea' },
  { id: 'liverpool', league: 'eng.1', name: 'Liverpool' },
  { id: 'stockport', league: 'eng.3', name: 'Stockport County' },
  { id: 'wrexham', league: 'eng.3', name: 'Wrexham' },
  { id: 'salford', league: 'eng.4', name: 'Salford City' },
  { id: 'barnet', league: 'eng.4', name: 'Barnet' },
];

test('capture « Équipe A - Équipe B » sous un en-tête de ligue', () => {
  const text = ['FotMob', 'Premier League', 'Arsenal - Chelsea', 'Aujourd’hui 18:30'].join('\n');
  const r = parseCapture(text, TEAMS, LEAGUES);
  assert.equal(r.leagueSlug, 'eng.1');
  assert.equal(r.home.team.name, 'Arsenal');
  assert.equal(r.away.team.name, 'Chelsea');
});

test('capture page de match : deux noms sur des lignes successives', () => {
  const text = ['Championship', 'Stockport County', 'Wrexham', '2 - 1', '71’'].join('\n');
  const r = parseCapture(text, TEAMS, LEAGUES);
  /* L'en-tête dit « Championship » mais les deux équipes retrouvées sont en
     League One dans le jeu de test : la ligue commune aux équipes prime. */
  assert.equal(r.leagueSlug, 'eng.3');
  assert.equal(r.home.team.name, 'Stockport County');
  assert.equal(r.away.team.name, 'Wrexham');
});

test('League One ne doit pas être confondue avec League Two', () => {
  assert.equal(matchLeague('League Two\nBarnet - Salford City', LEAGUES), 'eng.4');
  assert.equal(matchLeague('League One', LEAGUES), 'eng.3');
});

test('forme « A vs B » et score dans la ligne', () => {
  const r = parseCapture('Barnet vs Salford City', TEAMS, LEAGUES);
  assert.equal(r.home.team.name, 'Barnet');
  assert.equal(r.away.team.name, 'Salford City');
});

test('texte sans équipe connue → aucun appariement (saisie manuelle)', () => {
  const r = parseCapture('Bonjour\nmerci au revoir', TEAMS, LEAGUES);
  assert.equal(r.home, null);
  assert.equal(r.away, null);
});

test('matchTeam tolère une petite faute d\'OCR', () => {
  const m = matchTeam('Arsenai', TEAMS);
  assert.ok(m, 'Arsenai doit retrouver Arsenal');
  assert.equal(m.team.name, 'Arsenal');
  assert.equal(matchTeam('Zzzzz Qqqqq', TEAMS), null);
});
