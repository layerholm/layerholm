// german-all: allow legacy names (old stored browser values and old temporary file names are the test data)
// Renames of names-rest4: what an older version stored in the browser or left in the backup folder is still understood.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import vm from 'node:vm';
import '../legacy/alias-file.mjs';
import { OLD_TEMP } from '../legacy/german-data.mjs';
import { cleanBackupLeftovers } from '../../layerholm/lib/backup/backup.js';

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);

/** @param {string} name script below public/ @param {object} scope globals @returns {Record<string, any>} the globals after the script */
function load(name, scope) {
  const context = vm.createContext(scope);
  vm.runInContext(fs.readFileSync(new URL(name, PUBLIC), 'utf8'), context);
  return context;
}

test('stored filter values of an older version are read as the current words', () => {
  const ctx = load('legacy/old-names.js', {});
  /** @param {string} kind @param {string} value @returns {string} what the browser code reads */
  const read = (kind, value) => vm.runInContext(`legacyValue(${JSON.stringify(kind)}, ${JSON.stringify(value)})`, ctx);
  assert.deepEqual([read('stockStatus', 'da'), read('stockStatus', 'alle'), read('stockStatus', 'present')], ['present', 'all', 'present']);
  assert.deepEqual([read('stockTrait', 'seide'), read('stockTrait', 'klar')], ['silk', 'clear']);
  assert.equal(read('printsFilter', 'alle'), 'all');
});

test('temporary files left by an older version are still cleared away', () => {
  const dir = tempDir('lh-r4-');
  const names = [`.${OLD_TEMP.night}-1.db`, `.${OLD_TEMP.complete}-2.db`, `.${OLD_TEMP.migration}-3.db`, `.${OLD_TEMP.restore}-4-abc.db`,
    '.night-5.db', '.complete-6.db', '.migration-7.db', '.restore-8-abc.db'];
  for (const name of [...names, 'keep.db']) fs.writeFileSync(path.join(dir, name), 'x');
  const old = new Date(Date.now() - 10 * 86400e3);
  for (const name of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, name), old, old);
  assert.equal(cleanBackupLeftovers(dir), names.length);
  assert.deepEqual(fs.readdirSync(dir), ['keep.db']);
  fs.rmSync(dir, { recursive: true, force: true });
});
