// german-all: allow legacy names (the control test feeds the check with the stale names of the finding)
// Comments and developer docs name identifiers and sync paths that exist (tools/comment-names.mjs).
// Run: node --test tests/unit/comment-names-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { repository, unknownNames, namesIn } from '../../tools/comment-names.mjs';
import { split } from '../../tools/source-text.mjs';

test('every identifier and sync path in comments and developer docs exists in the code', (t) => {
  const found = repository();
  if (!found) return t.skip('no git clone (copy without .git): the file list is missing');
  assert.ok(found.comments.length > 1000, 'the comments are read');
  assert.deepEqual(unknownNames(found.comments, found.code), [], 'renamed? then fix the comment');
});

test('control: stale names and paths of the finding are reported, existing ones and type descriptions are not', () => {
  const code = 'const RECEIPT_LINES_MAX = 1; call("/sync/wish"); const stockList = 2; function csvCell() {} environment("REPO");';
  /** @param {string} text @returns {string[]} */
  function at(text) {
    return unknownNames([{ place: 'x', text }], code);
  }
  for (const stale of ['BELEG_ZEILEN_MAX', 'MAX_ANTWORT_BYTES', 'createBelegarchivZeitplan', 'csvZelle', '/sync/wunsch']) {
    assert.deepEqual(at(`see ${stale} there`), [`${stale} (x)`]);
  }
  for (const fine of ['RECEIPT_LINES_MAX', 'csvCell()', '/sync/wish', 'LAYERHOLM_REPO', 'the prefix stock… of stockList', '(oldWord?: string) => void',
    'the folder <date_time>', 'the paths /sync/move-* are gone']) assert.deepEqual(at(fine), [], fine);
});

test('control: comments are told apart from code, strings with slashes stay code', () => {
  const parts = split('a.js', "const u = 'http://x'; // see oldName\n/* two\n lines */ const stillCode = 1;\n");
  assert.deepEqual(parts.comments.map((c) => c.line), [1, 2, 3]);
  assert.match(parts.code.join(' '), /http:\/\/x.*stillCode/);
  assert.doesNotMatch(parts.code.join(' '), /oldName|two/);
  assert.match(split('a.sh', 'echo hi # seeOld').comments[0].text, /seeOld/);
  assert.deepEqual(namesIn('plain Word and some_name, `doThing()`'), ['some_name', 'doThing']);
});
