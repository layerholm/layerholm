// german-all: allow legacy names (old column and setting names of the steps, as data of the check that no step renames the same name twice)
// german-all: allow legacy names (reads the data files of the steps; the old names are the data)
// One old name is renamed in exactly one step. Two packages that rename the same column, setting or table (wish_messages.art became kind in
// steps 14, 16 and 18 before the merge) would repeat the rename and, on the way back, create the old name twice. The test reads the data
// files of the packages and the history of the first steps and reports every old name that more than one step renames.
// Counterproof: a copy of the data with the same column added to a second step is reported.
// Run: node --test tests/unit/names-renamed-once-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const LEGACY = path.join(ROOT, 'legacy');

/**
 * Every rename of the data files as `kind:old name` → the steps that carry it.
 * @param {Record<string, any>} files file name → parsed content (names-p<N>.json)
 * @returns {Map<string, string[]>}
 */
function renamesBySteps(files) {
  const found = new Map();
  /** @param {string} key @param {string} step */
  const add = (key, step) => found.set(key, [...(found.get(key) ?? []), step]);
  for (const [file, data] of Object.entries(files)) {
    for (const old of Object.keys(data.settings ?? {})) add(`setting:${old}`, file);
    for (const old of Object.keys(data.tables ?? {})) add(`table:${old}`, file);
    const columns = Object.entries(data.columns ?? {}).flatMap(([table, list]) => Object.keys(/** @type {Record<string, string>} */ (list)).map((old) => `column:${table}.${old}`));
    for (const key of columns) add(key, file);
  }
  return found;
}

/** @returns {Record<string, any>} the names-p<N>.json files of the packages, parsed */
function packageFiles() {
  return Object.fromEntries(fs.readdirSync(LEGACY).filter((f) => /^names-p\d+\.json$/.test(f)).map((f) => [f, JSON.parse(fs.readFileSync(path.join(LEGACY, f), 'utf8'))]));
}

// source guard: contract on the shipped migration files: no old name is renamed by two steps
test('no setting, table or column is renamed by two steps', () => {
  const twice = [...renamesBySteps(packageFiles())].filter(([, steps]) => steps.length > 1);
  assert.deepEqual(twice, [], 'an old name that two steps rename');
});

// source guard: the same contract, proven with a changed copy of the files
test('counterproof: the same column in a second step is found', () => {
  const files = packageFiles();
  files['names-p6.json'] = { ...files['names-p6.json'], columns: { wish_messages: { art: 'kind' } } };
  files['names-p4.json'] = { ...files['names-p4.json'], columns: { wish_messages: { art: 'kind' } } };
  const twice = [...renamesBySteps(files)].filter(([, steps]) => steps.length > 1).map(([key]) => key);
  assert.ok(twice.includes('column:wish_messages.art'));
});
