// R32 E1c-b: the server tools got English switch names; the new names pass through without a hint.
// The old German switch names are checked in e1cb-flags-legacy.test.mjs.
// Run: node --test tests/unit/e1cb-flags.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { legacyFlagsTranslate, legacyNameNote } from '../../layerholm/lib/core/legacy-flags.js';
import { OLD_FLAGS } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';

/** Temporary folder. @param {string} prefix name prefix @returns {string} */
const tmp = (prefix) => tempDir(prefix);
test('legacyNameNote: behält die letzten 50 Zeilen, ein fehlender Ordner stört nicht', () => {
  const dir = tmp('lh-flags-');
  for (let i = 0; i < 55; i++) legacyNameNote(dir, `--old${i}`, '--new');
  const rows = fs.readFileSync(path.join(dir, 'legacy-names.tsv'), 'utf8').trim().split('\n');
  assert.equal(rows.length, 50);
  assert.match(rows[0], /--old5\t--new$/);
  assert.doesNotThrow(() => legacyNameNote(path.join(dir, 'does-not-exist'), '--a', '--b'));
});

test('legacyFlagsTranslate: the new switch names pass through without a hint or a note', () => {
  const dir = tmp('lh-flags-'), said = /** @type {string[]} */ ([]);
  const args = ['--data', dir, '--previous', 'x', '--yes', '--no-prompt'];
  assert.deepEqual(legacyFlagsTranslate(args, OLD_FLAGS, { dataDir: dir, say: (l) => said.push(l) }), args);
  assert.deepEqual(said, []);
  assert.ok(!fs.existsSync(path.join(dir, 'legacy-names.tsv')));
});
