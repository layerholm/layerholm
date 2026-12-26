// german-all: allow legacy names (old stored words of step 22: reasons the app wrote into the stock history)
// Database step 22: the reasons the app writes itself into empty_spool_log and parts_log move to English; the way back to a version
// before it writes them again. Counter-check: without layerholm/legacy/values-p9.json the first assert is red.
// Run: node --test tests/unit/names-step22-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { valuesRename, valuesMigrationNeeded, newValue } from '../../layerholm/lib/db/values-migration.js';
import { reasonHistory, reasons } from '../legacy/reason-history.mjs';

const EMPTY = ['Refill eingelegt', 'Refill aufgebraucht, Spule wieder frei', 'Rolle aufgebraucht', 'sold: an Kim', 'Rolle aufgebraucht und weg'];
const PARTS = ['Wartung: Düse tauschen', 'corrected', 'Wartungsset bestellt'];
const NOW = [['refill_loaded', 'refill_used_up', 'spool_used_up', 'sold: an Kim', 'Rolle aufgebraucht und weg'],
  ['maintenance: Düse tauschen', 'corrected', 'Wartungsset bestellt']];

test('step 22 moves the reasons of the app, and the way back writes them again', () => {
  assert.ok(NAMES_VERSION >= 22);
  const db = reasonHistory(EMPTY, PARTS);
  assert.ok(valuesMigrationNeeded(db));
  valuesRename(db);
  assert.deepEqual(reasons(db), NOW);
  assert.equal(valuesRename(db), 0);
  assert.ok(valuesMigrationNeeded(db, true, 21));
  valuesRename(db, () => {}, true, 21);
  assert.deepEqual(reasons(db), [EMPTY, PARTS]);
  db.close();
});

test('the page shows the new reasons in German, rows from the trash and old pages are translated', () => {
  const source = fs.readFileSync(new URL('../../layerholm/public/empty-spools.js', import.meta.url), 'utf8');
  const start = source.indexOf('const EMPTY_SPOOL_REASON_TEXT');
  const code = source.slice(start, source.indexOf('\n/**\n * Hints on refills', start));
  const shown = vm.runInNewContext(`${code}\n(stored) => stored.map(emptySpoolReasonText)`);
  assert.deepEqual([...shown(NOW[0].slice(0, 4))], [...EMPTY.slice(0, 3), 'verkauft: an Kim']);
  assert.equal(newValue('parts_log', 'reason', 'Wartung: Riemen'), 'maintenance: Riemen');
  assert.equal(newValue('empty_spool_log', 'reason', 'Rolle aufgebraucht'), 'spool_used_up');
});

test('the older wording with a dash moves too; the way back writes the newer wording', () => {
  const db = reasonHistory(['Refill aufgebraucht – Spule wieder frei'], []);
  assert.ok(valuesMigrationNeeded(db));
  valuesRename(db);
  assert.deepEqual(reasons(db), [['refill_used_up'], []]);
  valuesRename(db, () => {}, true, 21);
  assert.deepEqual(reasons(db), [['Refill aufgebraucht, Spule wieder frei'], []]);
  db.close();
});
