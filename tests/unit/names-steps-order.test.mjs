// german-all: allow legacy names (tests the old-name steps 14, 16 and 17 together on an old database)
// Steps run by their number, not by the order in which the packages were merged: p2 (14), p4 (16) and p5 (17) together.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyNames, legacySteps, legacyVersion } from '../../layerholm/shared/legacy-files.js';
import { tempDir } from '../../tools/temp-run.mjs';

const STEPS = JSON.stringify({ base: 13, packages: { p2: { step: 14 }, p4: { step: 16 }, p5: { step: 17 } } });

/** @param {Record<string, string>} files @returns {string} */
function folder(files) {
  const dir = tempDir('steps-order-');
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

test('the steps are numbered by package, not by merge order', () => {
  const dir = folder({
    'steps.json': STEPS,
    'names-p5.json': JSON.stringify({ step: 'p5', settings: {}, tables: {}, columns: { invoices: { alt_a: 'new_a' } } }),
    'names-p2.json': JSON.stringify({ step: 'p2', settings: {}, tables: {}, columns: { wishes: { alt_b: 'new_b' } } }),
    'names-p4.json': JSON.stringify({ step: 'p4', settings: {}, tables: {}, columns: { wish_messages: { alt_c: 'new_c' } } }),
  });
  try {
    const found = legacyNames(dir);
    assert.deepEqual(found.columnSince, { invoices: { alt_a: 17 }, wishes: { alt_b: 14 }, wish_messages: { alt_c: 16 } }, 'each entry carries the number of its package');
    assert.equal(legacyVersion(dir), 17);
    assert.deepEqual(Object.values(legacySteps(dir).packages).map((p) => p.step), [14, 16, 17]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// source guard: contract: the reserved step numbers of the shipped steps.json never change, installations store them
test('the real reservation keeps 14, 16 and 17 and the program version is not below the highest step in use', async () => {
  const real = fileURLToPath(new URL('../../layerholm/legacy', import.meta.url));
  const reserved = JSON.parse(fs.readFileSync(path.join(real, 'steps.json'), 'utf8')).packages;
  assert.deepEqual([reserved.p2.step, reserved.p4.step, reserved.p5.step], [14, 16, 17]);
  const { NAMES_VERSION } = await import('../../layerholm/lib/db/names-migration.js');
  assert.ok(NAMES_VERSION >= legacyVersion(real), `NAMES_VERSION ${NAMES_VERSION} covers the highest step in use (${legacyVersion(real)})`);
});
