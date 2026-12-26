// german-all: allow legacy names (this test writes old German names into temporary legacy folders)
// shared/legacy-files.js: the per-package legacy files (aliases, names, values, steps) and the version rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { legacyAliases, legacyNames, legacyValues, legacyVersion, legacySteps } from '../../layerholm/shared/legacy-files.js';
import { NAMES_VERSION, SETTING_RENAMES, COLUMN_SINCE } from '../../layerholm/lib/db/names-migration.js';
import { VALUE_RENAMES, VALUE_SINCE } from '../../layerholm/lib/db/values-migration.js';
import { tempDir } from '../../tools/temp-run.mjs';

const APP_DIR = path.resolve(import.meta.dirname, '..', '..', 'layerholm', 'legacy');
const GATEWAY_DIR = path.resolve(import.meta.dirname, '..', '..', 'layerholm', 'gateway', 'legacy');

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

const STEPS = JSON.stringify({ base: 13, packages: { p2: { step: 14 }, p5: { step: 17 } } });

test('aliases: one file per package are merged, comments are skipped, a broken line is an error', () => {
  const dir = folder({ 'aliases-p2.tsv': '# c\nroute\t/old\t/new\tnote\n', 'aliases-p5.tsv': 'env\tOLD_X\tNEW_X\n' });
  assert.deepEqual(legacyAliases(dir).map((a) => [a.kind, a.old, a.name, a.source]), [['route', '/old', '/new', 'aliases-p2.tsv'], ['env', 'OLD_X', 'NEW_X', 'aliases-p5.tsv']]);
  assert.throws(() => legacyAliases(folder({ 'aliases-p3.tsv': 'route\t/only-old\n' })), /needs kind, old and new/);
});

test('names and values: every entry gets the step of its package; an unknown step is an error', () => {
  const dir = folder({ 'steps.json': STEPS, 'names-p5.json': JSON.stringify({ step: 'p5', settings: { alt_x: 'new_x' }, columns: { invoices: { alt_c: 'new_c' } } }),
    'values-p2.json': JSON.stringify({ step: 'p2', values: [{ table: 't', column: 'c', map: { a: 'b' } }] }) });
  const n = legacyNames(dir);
  assert.deepEqual([n.settings, n.settingSince, n.columnSince], [{ alt_x: 'new_x' }, { alt_x: 17 }, { invoices: { alt_c: 17 } }]);
  assert.deepEqual(legacyValues(dir), [{ table: 't', column: 'c', map: { a: 'b' }, step: 14 }]);
  assert.equal(legacyVersion(dir), 17);
  assert.throws(() => legacyNames(folder({ 'steps.json': STEPS, 'names-p3.json': JSON.stringify({ step: 'p3' }) })), /not in steps.json/);
});

// source guard: contract: install.sh reads the line "export const NAMES_VERSION = <number>" from the source on the way back
test('version: NAMES_VERSION (a plain number the way back reads) is not lower than the highest step in use; the reserved numbers are unique', () => {
  assert.ok(NAMES_VERSION >= legacyVersion(APP_DIR), 'raise NAMES_VERSION in lib/db/names-migration.js to the step of your package');
  const steps = Object.values(legacySteps(APP_DIR).packages).map((p) => p.step);
  assert.equal(new Set(steps).size, steps.length);
  assert.ok(steps.every((s) => s > legacySteps(APP_DIR).base));
  assert.ok(legacyVersion(GATEWAY_DIR) >= legacySteps(GATEWAY_DIR).base);
  assert.match(fs.readFileSync(path.resolve(APP_DIR, '..', 'lib', 'db', 'names-migration.js'), 'utf8'), /export const NAMES_VERSION = \d+;/);
});

test('the merged rules of names-migration and values-migration contain the base and are frozen', () => {
  assert.equal(SETTING_RENAMES.update_stand, 'update_state');
  assert.ok(COLUMN_SINCE.users.dauerhaft);
  assert.ok(Object.isFrozen(VALUE_RENAMES) && VALUE_SINCE.invoices.type);
});
