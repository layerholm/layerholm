// german-all: allow legacy names (old stored words of step 20: reasons of the empty spool and small part history)
// Database step 20: the reason words of empty_spool_log and parts_log move to English, also in front of ": note"; the way back
// writes them again. Counter-check: without layerholm/legacy/values-p8.json the first assert is red.
// Run: node --test tests/unit/names-step20-legacy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { NAMES_VERSION } from '../../layerholm/lib/db/names-migration.js';
import { valuesRename, valuesMigrationNeeded, newValue, oldValue } from '../../layerholm/lib/db/values-migration.js';
import { acceptValue } from '../../layerholm/lib/core/legacy-values.js';
import { reasonHistory, reasons } from '../legacy/reason-history.mjs';

const EMPTY = ['verkauft', 'verkauft: an Kim', 'entsorgt: kaputt', 'korrigiert', 'used', 'verkauftes Zubehör'];
const PARTS = ['korrigiert', 'aufgeteilt', 'zugebucht', 'entnommen', 'zugebucht: Regal'];

const NOW = [['sold', 'sold: an Kim', 'disposed: kaputt', 'corrected', 'used', 'verkauftes Zubehör'], ['corrected', 'split', 'added', 'removed', 'zugebucht: Regal']];

test('step 20 moves the reason words, and the way back writes them again', () => {
  assert.ok(NAMES_VERSION >= 20);
  const db = reasonHistory(EMPTY, PARTS);
  assert.ok(valuesMigrationNeeded(db));
  valuesRename(db);
  assert.deepEqual(reasons(db), NOW);
  assert.equal(valuesRename(db), 0);
  assert.equal(valuesMigrationNeeded(db), false);
  assert.ok(valuesMigrationNeeded(db, true, 19));
  valuesRename(db, () => {}, true, 19);
  assert.deepEqual(reasons(db), [EMPTY, PARTS]);
  db.close();
});

test('rows from the trash and old requests', () => {
  assert.equal(newValue('empty_spool_log', 'reason', 'verkauft: x'), 'sold: x');
  assert.equal(oldValue('empty_spool_log', 'reason', 'disposed', 19), 'entsorgt');
  assert.equal(acceptValue('empty.kind', 'verkauft'), 'sold');
  assert.equal(acceptValue('label.fix', 'klebe'), 'adhesive');
  assert.equal(acceptValue('parts.reason', 'entnommen'), 'removed');
});
