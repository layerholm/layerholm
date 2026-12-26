// An aborted print shrinks the positions of a used-up spool: each position keeps its own line in the usage log.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { shrinkGoneItems } from '../../layerholm/lib/core/fallback-role.js';

test('two positions on a used-up spool keep their own usage', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  /** Insert a row. @param {string} table @param {Record<string, any>} row */
  const add = (table, row) => db.prepare(
    `INSERT INTO ${table} (${Object.keys(row).join()}) VALUES (${Object.keys(row).map(() => '?').join()})`).run(...Object.values(row));
  add('spools', { id: 1, manufacturer: 'Acme', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20, status: 'empty', remaining_g: 0 });
  add('prints', { id: 1, name: 'x', date: '2026-12-01' });
  for (const grams of [100, 40]) {
    add('print_items', { print_id: 1, spool_id: 1, label: 'x', grams, cost: 0, deducted_g: grams });
    add('usage_log', { spool_id: 1, date: '2026-12-01', delta_g: -grams, source: 'print', print_id: 1 });
  }
  shrinkGoneItems(db, 1, (grams) => grams / 2);
  assert.deepEqual(db.prepare('SELECT delta_g FROM usage_log ORDER BY id').all().map((r) => r.delta_g), [-50, -20]);
  assert.deepEqual(db.prepare('SELECT grams FROM print_items ORDER BY id').all().map((r) => r.grams), [50, 20]);
});
