// Work a project needs goes onto its job slip (lib/billing/job-slip.js appendSteps): before packing, each name once, never past the limit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { appendSteps, stepsOf } from '../../layerholm/lib/billing/job-slip.js';

test('appended steps stand before packing, once each, at most 20 on a slip', () => {
  const db = /** @type {any} */ (new DatabaseSync(':memory:'));
  db.exec(`CREATE TABLE project_slips (project_id INTEGER, created_at TEXT);
    CREATE TABLE slip_steps (id INTEGER PRIMARY KEY, project_id INTEGER, position INTEGER, kind TEXT, name TEXT, done INTEGER, done_at TEXT, done_by TEXT)`);
  assert.equal(appendSteps(db, {}, 1, ['Schleifen', 'Magnete einsetzen', 'schleifen', 'Verpackt']), 2);
  assert.deepEqual(stepsOf(db, 1).map((s) => s.name), ['Gedruckt', 'Nachbearbeitet', 'Geprüft', 'Schleifen', 'Magnete einsetzen', 'Verpackt', 'Versendet oder abgeholt']);
  assert.equal(appendSteps(db, {}, 1, ['Schleifen']), 0, 'a second call adds nothing');
  assert.equal(appendSteps(db, {}, 1, Array.from({ length: 30 }, (_, i) => `Schritt ${i}`)), 13);
  assert.equal(stepsOf(db, 1).at(-1).name, 'Versendet oder abgeholt');
  assert.throws(() => appendSteps(db, {}, 1, ['x'.repeat(61)]), /60/);
});
