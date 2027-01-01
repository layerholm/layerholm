// german-all: allow legacy names (this test writes old German names into temporary legacy folders)
// shared/legacy-files.js: the per-package alias files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { legacyAliases } from '../../layerholm/shared/legacy-files.js';
import { tempDir } from '../../tools/temp-run.mjs';

/**
 * Temporary legacy folder with the given files.
 * @param {Record<string, string>} files name → content
 * @returns {string}
 */
function folder(files) {
  const dir = tempDir('lh-legacy-');
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), c);
  return dir;
}

test('aliases: one file per package are merged, comments are skipped, a broken line is an error', () => {
  const dir = folder({ 'aliases-p2.tsv': '# c\nroute\t/old\t/new\tnote\n', 'aliases-p5.tsv': 'env\tOLD_X\tNEW_X\n' });
  assert.deepEqual(legacyAliases(dir).map((a) => [a.kind, a.old, a.name, a.source]), [['route', '/old', '/new', 'aliases-p2.tsv'], ['env', 'OLD_X', 'NEW_X', 'aliases-p5.tsv']]);
  assert.throws(() => legacyAliases(folder({ 'aliases-p3.tsv': 'route\t/only-old\n' })), /needs kind, old and new/);
});
