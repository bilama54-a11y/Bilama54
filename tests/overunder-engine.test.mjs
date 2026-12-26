import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateMatch, validateInput } from '../overunder/engine.mjs';

const base = { am: 115, ae: 110, bm: 112, be: 118, xp: 3, xm: 25, yp: 5, ym: 27, c: 225 };

test('OVER quand total > C, attaques fortes et défenses faibles', () => {
  const r = evaluateMatch(base, { teams: 30 });
  assert.equal(r.ok, true);
  assert.equal(r.total, (115 + 110 + 112 + 118) / 2); // 227.5
  assert.equal(r.verdict, 'OVER');
});

test('UNDER quand total < C, attaques faibles et défenses fortes', () => {
  const r = evaluateMatch({ ...base, am: 100, ae: 98, bm: 101, be: 99, xp: 25, yp: 27, xm: 3, ym: 5, c: 225 }, { teams: 30 });
  assert.equal(r.verdict, 'UNDER');
});

test('AUCUN si les conditions de rang ne sont pas réunies', () => {
  // total au-dessus de C mais défenses fortes -> pas d'over
  const r = evaluateMatch({ ...base, xm: 3, ym: 5 }, { teams: 30 });
  assert.equal(r.verdict, 'AUCUN');
});

test('AUCUN si le total est égal à C', () => {
  const r = evaluateMatch({ ...base, c: 227.5 }, { teams: 30 });
  assert.equal(r.verdict, 'AUCUN');
});

test('seuil exactement égal à 24 ne déclenche rien', () => {
  const r = evaluateMatch({ ...base, xp: 12, yp: 12 }, { teams: 30 });
  assert.equal(r.attackSum, 24);
  assert.equal(r.conditions.attackStrong, false);
  assert.equal(r.verdict, 'AUCUN');
});

test('le seuil est paramétrable', () => {
  const r = evaluateMatch({ ...base, xp: 12, yp: 12 }, { teams: 30, threshold: 30 });
  assert.equal(r.conditions.attackStrong, true);
  assert.equal(r.verdict, 'OVER');
});

test('Euroligue : rangs limités à 20 équipes', () => {
  const bad = evaluateMatch({ ...base, xp: 25 }, { teams: 20 });
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(' '), /entier entre 1 et 20/);
});

test('validation : valeurs manquantes et négatives', () => {
  assert.equal(validateInput({ ...base, am: NaN }, 30).ok, false);
  assert.equal(validateInput({ ...base, ae: -1 }, 30).ok, false);
  assert.equal(validateInput({ ...base, c: 0 }, 30).ok, false);
  assert.equal(validateInput({ ...base, xp: 1.5 }, 30).ok, false);
  assert.equal(validateInput(base, 30).ok, true);
});
