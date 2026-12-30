// "Ready for pickup" belongs to the finished wish: once pieces are open again (new row in the parts list, back to "accepted") the tick is gone.
// Red without pickupTakeBack at these changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWishMaterial } from '../../layerholm/lib/guests/wish-material.js';
import { createWishState } from '../../layerholm/lib/guests/wish-state.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { wishDatabase } from './wishes-db.helpers.mjs';

/** A printed wish with the tick "ready for pickup". */
function setup() {
  const db = wishDatabase();
  db.exec(`ALTER TABLE planned_prints ADD COLUMN name TEXT; ALTER TABLE planned_prints ADD COLUMN ticked_qty INTEGER DEFAULT 0;
    ALTER TABLE planned_prints ADD COLUMN filaments TEXT; ALTER TABLE planned_prints ADD COLUMN created_at TEXT;
    ALTER TABLE planned_prints ADD COLUMN file TEXT; ALTER TABLE planned_prints ADD COLUMN plate INTEGER;
    ALTER TABLE wishes ADD COLUMN answer TEXT; ALTER TABLE wishes ADD COLUMN planned_id INTEGER;
    ALTER TABLE wishes ADD COLUMN project_id INTEGER;
    CREATE TABLE projects (id INTEGER PRIMARY KEY, stage TEXT, closed INTEGER, handover TEXT, notes TEXT, quote_qty INTEGER, paid INTEGER,
      invoice_no TEXT, stage_before_finish TEXT, price_agreed REAL);`);
  createStockWorkshopTables(db);
  db.exec(`INSERT INTO wishes (id, user_id, user_name, title, qty, material, color, status, created_at, updated_at, ready_for_pickup)
    VALUES (1, 7, 'Anna', 'Vase', 2, 'PLA', 'Rot', 'printed', 'x', 'x', 1);
    INSERT INTO wish_parts (id, wish_id, qty, material, color, done_qty) VALUES (1, 1, 2, 'PLA', 'Rot', 2);`);
  /** The wish row. */
  const wish = () => db.prepare('SELECT * FROM wishes WHERE id = 1').get();
  /** No real transaction. */
  const transaction = (/** @type {() => any} */ fn) => fn();
  return { db, wish, ready: () => wish().ready_for_pickup,
    material: createWishMaterial({ db, HttpError, transaction, wishById: wish, wishPublic: (w) => w }),
    state: createWishState({ db, HttpError, transaction }) };
}

test('A new row in the parts list takes "ready for pickup" back, a change that keeps it printed does not', () => {
  const s = setup();
  s.material.handle(1, { parts: [{ id: 1, qty: 2, material: 'PLA', color: 'Blau' }] });
  assert.equal(s.ready(), 1, 'colour only: still printed');
  s.material.handle(1, { parts: [{ id: 1, qty: 2, material: 'PLA', color: 'Blau' }, { qty: 1, material: 'PLA', color: 'Weiß' }] });
  assert.equal(s.wish().status, 'accepted');
  assert.equal(s.ready(), 0);
});

test('Back from "printed" to "accepted" or lower takes it back, "picked up" keeps it', () => {
  for (const [to, expected] of [['accepted', 0], ['query', 0], ['collected', 1]]) {
    const s = setup();
    s.state.statusChanged(1, 'printed', String(to));
    assert.equal(s.ready(), expected, String(to));
  }
});
