// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// Unit test F3: old request fields of the clean-up page, "Was kostet das?" and the reset dialog still reach the new names (table
// lib/http/field-aliases.tsv, block F3). Counter-test: without a row the old field is left alone and this test is red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fieldAliasPlan, FIELD_ALIASES } from '../../layerholm/lib/http/field-aliases.js';

/** Old body field → new field of one route, as the real table plans it. @param {string} method @param {string[]} parts @returns {Record<string, string>} */
const bodyNames = (method, parts) => Object.fromEntries([...(fieldAliasPlan(method, parts, FIELD_ALIASES)?.body ?? [])].map(([old, rule]) => [old, rule.new]));

test('F3: POST what-costs takes the old German fields', () => {
  assert.deepEqual(bodyNames('POST', ['what-costs']), {
    gramm: 'grams', sekunden: 'seconds', strom: 'power', fehldrucke: 'failed_prints', arbeit_min: 'work_min', rundung: 'rounding',
  });
});

test('F3: storage/files takes `art` in the body and in the query', () => {
  assert.deepEqual(bodyNames('POST', ['storage', 'files']), { art: 'kind', 'mit_verknuepften': 'with_linked' });
  const query = fieldAliasPlan('GET', ['storage', 'files'], FIELD_ALIASES)?.query.map((r) => [r.old, r.new]);
  assert.deepEqual(query, [['art', 'kind']]);
});

test('F3: POST demo/reset takes verschluesselung_aus', () => {
  assert.deepEqual(bodyNames('POST', ['demo', 'reset']), { verschluesselung_aus: 'encryption_off' });
});

test('F3: other routes are untouched', () => {
  assert.deepEqual(bodyNames('POST', ['spools']), {});
  assert.equal(fieldAliasPlan('GET', ['what-costs', 'options'], FIELD_ALIASES), null);
});
