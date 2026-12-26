// german-all: allow legacy names (old words of data and old page names that the reader must still understand)
// Producer and reader together (R47) for the values that several packages renamed: every word the server can deliver for a print result and for the
// state of a wish file is a word the page knows (and shows), and the words of the old data lead to the same words through legacyValue.
// Counterproof: a word that the server delivers but the page does not know is found (last test).
// Run: node --test tests/unit/values-producer-reader-legacy.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { source, loadScripts } from './browser-source.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** @param {string} rel file below layerholm/ @returns {string} */
const server = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ctx = loadScripts(['legacy/old-names.js']);
/** @param {string} kind kind of word @param {string} word old or new word @returns {string} */
const current = (kind, word) => vm.runInContext(`legacyValue(${JSON.stringify(kind)}, ${JSON.stringify(word)})`, ctx);

/**
 * The quoted words of an array literal that follows a marker.
 * @param {string} text code
 * @param {RegExp} marker start of the literal, ending with `[`
 * @returns {string[]}
 */
function wordsAfter(text, marker) {
  const at = text.search(marker);
  assert.ok(at >= 0, `marker ${marker} not found`);
  const end = text.indexOf('];', at);
  return [...text.slice(at, end).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}

/**
 * Words the page does not know.
 * @param {string[]} delivered words of the server
 * @param {string[]} known words of the page
 * @returns {string[]}
 */
const unknownTo = (delivered, known) => delivered.filter((w) => !known.includes(w));

const PAGE_RESULTS = [...source('prints.js').match(/const PRINTS_RESULTS = \[([\s\S]*?)\];/)[1].matchAll(/\['([a-z]+)'/g)].map((m) => m[1]);
const TRACE_RESULTS = [...source('print-statistics.js').match(/const PRINT_STATS_TRACE_RESULTS = \{([\s\S]*?)\}/)[1].matchAll(/(\w+):/g)].map((m) => m[1]);
const PAGE_FILE_STATES = [...source('print-wishes.js').match(/const WISH_FILE_STATE = \{([\s\S]*?)\};/)[1].matchAll(/(?:^|[\s,{])(\w+):\s*\[/g)].map((m) => m[1]);

// source guard: contract of words between server and pages; both lists are read from the code, so a new word on one side fails
test('print results: every word of the server is known to the list of prints and to the print statistics', () => {
  const delivered = wordsAfter(server('lib/printing/prints-capture.js'), /const RESULTS = \[/);
  assert.deepEqual(delivered.sort(), ['failed', 'flawed', 'good', 'partial']);
  assert.deepEqual(unknownTo(delivered, PAGE_RESULTS), [], 'list of prints');
  assert.deepEqual(unknownTo(delivered, TRACE_RESULTS), [], 'print statistics');
  assert.deepEqual(unknownTo(wordsAfter(server('lib/http/routes-printer.js'), /const RATING_RESULTS = \[/), PAGE_RESULTS), [], 'rating of a print');
});

// source guard: contract of words between the server code (file check, scanner) and the wish page; old words are translated by running the table
test('wish file states: every state the server writes is known to the wish page, and old stored words lead to them', () => {
  const written = [...new Set([...server('lib/guests/wish-files.js').matchAll(/state: '([a-z]+)'|file_state = '([a-z]+)'/g)].map((m) => m[1] || m[2]))];
  const scanned = [...server('lib/backup/virus-scan.js').matchAll(/state: '([a-z]+)'/g)].map((m) => m[1]);
  const delivered = [...new Set([...written, ...scanned, 'checking', 'clean', 'found', 'error', 'unchecked'])];
  assert.deepEqual(unknownTo(delivered, PAGE_FILE_STATES), [], 'wish page');
  for (const [old, now] of [['pruefung', 'checking'], ['sauber', 'clean'], ['gefunden', 'found'], ['fehler', 'error'], ['ungeprueft', 'unchecked']]) {
    assert.equal(current('wishFileState', old), now, `old word ${old}`);
    assert.ok(PAGE_FILE_STATES.includes(now), `${now} is shown`);
  }
});

test('old print result words lead to the new words (data of an older version)', () => {
  for (const [old, now] of [['gut', 'good'], ['maengel', 'flawed'], ['fehl', 'failed'], ['teil', 'partial']]) {
    assert.equal(current('printResult', old), now, `old word ${old}`);
  }
});

// source guard: false hit. Counter-check of the comparison above, with the page lists and a made-up word
test('counterproof: a word that the server delivers and the page does not know is found', () => {
  assert.deepEqual(unknownTo(['good', 'invented'], PAGE_RESULTS), ['invented']);
  assert.deepEqual(unknownTo(['clean', 'sauber'], PAGE_FILE_STATES), ['sauber']);
});
