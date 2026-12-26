// german-all: allow legacy names (the old German keywords and bar units of the reporting period are the test data)
// Reporting period, old words (lib/util/legacy/period.json): the old keywords of the address still work and are answered with the new words.
// Control check: without lib/util/legacy/period.json (or with the old regular expression) the first test is red.
// Run: node --test tests/unit/period-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { periodValid, periodCompute, periodKeyNormal, periodOutRequest } from '../../layerholm/lib/util/period.js';

const TODAY = '2026-12-22';

test('the old keywords are valid and turn into the new ones', () => {
  for (const [old, now] of [['alles', 'all'], ['monat', 'month'], ['vormonat', 'last_month']]) {
    assert.ok(periodValid(old, TODAY), old);
    assert.equal(periodKeyNormal(old), now);
    assert.equal(periodCompute(old, TODAY, '2025-06-03').key, now, `${old} is answered as ${now}`);
  }
  assert.equal(periodKeyNormal('6m'), '6m');
  assert.equal(periodKeyNormal('2026-05'), '2026-05');
});

test('the bars carry the new units whatever word came in', () => {
  assert.equal(periodCompute('vormonat', TODAY, null).unit, 'day');
  assert.equal(periodCompute('alles', TODAY, '2025-06-03').unit, 'month');
  assert.equal(periodCompute('alles', TODAY, '2019-07-01').unit, 'year');
  assert.equal(periodCompute('alles', TODAY, null).all, true);
});

test('an old keyword in the address gives the same answer as the new one', () => {
  const db = { prepare: () => ({ get: () => ({ d: null }) }) };
  /** The address of a costs request. @param {string} q query part @returns {URL} */
  const url = (q) => new URL(`http://x/api/costs${q}`);
  assert.deepEqual(periodOutRequest(url('?period=vormonat'), db, null), periodOutRequest(url('?period=last_month'), db, null));
  assert.deepEqual(periodOutRequest(url('?period=alles'), db, null), periodOutRequest(url('?period=all'), db, null));
});

test('the answer carries no old German field and nothing else is accepted', () => {
  const answer = periodCompute('all', TODAY, '2019-07-01');
  for (const old of ['bis', 'alles', 'laenge', 'jahre']) assert.equal(old in answer, false, old);
  for (const w of ['Monat', 'vormonat2', 'monate', 'letzter']) assert.equal(periodValid(w, TODAY), false, w);
});
