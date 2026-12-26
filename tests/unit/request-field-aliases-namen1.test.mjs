// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Unit test: old request fields (period, AI switch, liability, receipt devices, name confirmation, delete with linked files) still reach the new names
// through lib/http/field-aliases.tsv. Counter-test: a route without a row gets no plan, so the old field would stay unread.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldAliasPlan, FIELD_ALIASES } from '../../layerholm/lib/http/field-aliases.js';

/** @param {string} method @param {string[]} parts @param {'body'|'query'} where @returns {Record<string, string>} */
const plan = (method, parts, where) => {
  const p = fieldAliasPlan(method, parts, FIELD_ALIASES);
  const rows = p ? (where === 'body' ? [...p.body].map(([old, rule]) => [old, rule.new]) : p.query.map((r) => [r.old, r.new])) : [];
  return Object.fromEntries(rows);
};

test('old query field zeitraum reaches period on every route that reads it', () => {
  for (const parts of [['costs'], ['insights'], ['stats'], ['printplus', 'overview']]) assert.deepEqual(plan('GET', parts, 'query'), { 'zeitraum': 'period' }, parts.join('/'));
});

test('old body fields reach the new names', () => {
  assert.deepEqual(plan('PUT', ['purchase-receipts', 'parse'], 'body'), { 'ki_ungeschwaerzt': 'ai_unredacted' });
  assert.deepEqual(plan('PUT', ['settings'], 'body')['haftung_bestaetigt'], 'liability_confirmed');
  assert.deepEqual(plan('POST', ['purchase-receipts', 'receipt'], 'body')['geraete'], 'devices');
  assert.deepEqual(plan('PUT', ['purchase-receipts', 'receipt', '7'], 'body')['geraete'], 'devices');
  assert.deepEqual(plan('POST', ['sales', 'names'], 'body'), { 'bestaetigung': 'confirmation' });
});

test('counter-test: a route without a row stays untouched', () => {
  assert.deepEqual(plan('GET', ['spools'], 'query'), {});
  assert.deepEqual(plan('POST', ['spools'], 'body'), {});
});
