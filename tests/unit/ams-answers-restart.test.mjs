// Answers to the AMS/CFS questions and manual slot changes survive a restart of the app (lib/inventory/ams-adopt.js,
// lib/inventory/ams-manual-hold.js). A "restart" here is a new instance on the same database. Database in memory, no printer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createAmsAdopt } from '../../layerholm/lib/inventory/ams-adopt.js';
import { createAmsHoldStore, handHolds, handObserve } from '../../layerholm/lib/inventory/ams-manual-hold.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

process.env.AMS_OUT_MS = '0';

/** Database with one unit of four slots. @returns {{ db: DatabaseSync, unit: Record<string, any> }} */
function world() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec("INSERT INTO ams_units (id, name, type, slots, printer_id) VALUES (1, 'CFS', 'CFS', 4, 1)");
  return { db, unit: db.prepare('SELECT * FROM ams_units').get() };
}

/** A new instance of the app part, as after a restart. @param {DatabaseSync} db */
function start(db) {
  /** A row by id. */
  const getRow = (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  /** Loading and unloading are not under test. */
  const noop = () => {};
  /** Every unit belongs to the printer. */
  const unitsOf = () => db.prepare('SELECT * FROM ams_units').all();
  /** Grams left on a roll. */
  const effRemaining = (s) => s.remaining_g ?? s.weight_g;
  const deps = { db, HttpError, getRow, loadSlot: noop, unloadSlot: noop, effRemaining, unitsOf };
  return createAmsAdopt(deps, { featOn: () => true });
}

/** A report of the unit: slot 1 as given, the rest empty. @param {Record<string, any>} tray */
const report = (tray) => ({ ams: [{ trays: [{ slot: 1, ...tray }, { slot: 2, empty: true }, { slot: 3, empty: true }, { slot: 4, empty: true }] }] });
const EMPTY = { empty: true };
const GREEN = { empty: false, type: 'PLA', color: '#00cc00' };
const RED = { empty: false, type: 'PLA', color: '#cc0000' };

/** Report until the question had time to appear, then the open questions of slot 1. @param {ReturnType<typeof start>} app @param {Record<string, any>} tray */
function see(app, tray) {
  app.amsOccupancySync(report(tray), 1);
  app.amsOccupancySync(report(tray), 1);
  return app.amsOpen().filter((o) => o.slot === 1);
}

test('"Nicht übernehmen" survives the restart and counts only for this spool in this slot', () => {
  const { db } = world();
  let app = start(db);
  app.amsOpenSolve({ key: see(app, GREEN)[0].key, action: 'nein' });
  app = start(db);
  assert.deepEqual(see(app, GREEN), [], 'the same report after a restart: not asked again');
  assert.equal(see(app, RED).length, 1, 'another spool in the slot: asked');
  assert.equal(see(start(db), GREEN).length, 1, 'the printer reported something else in between: the first one is new again');
});

test('"Nicht übernehmen" is forgotten once the slot was empty', () => {
  const { db } = world();
  let app = start(db);
  app.amsOpenSolve({ key: see(app, GREEN)[0].key, action: 'nein' });
  see(app, EMPTY);
  assert.equal(see(start(db), GREEN).length, 1);
});

/** Put a spool into slot 1 of the app. @param {DatabaseSync} db @param {number} id */
const load = (db, id) => db.prepare("INSERT INTO spools (id, manufacturer, material, ams_unit_id, ams_slot) VALUES (?, 'X', 'PLA', 1, 1)").run(id);

test('"Nein, sie steckt noch drin" survives the restart and counts only for this roll', () => {
  const { db } = world();
  load(db, 7);
  let app = start(db);
  app.amsOpenSolve({ key: see(app, EMPTY)[0].key, action: 'stays' });
  assert.deepEqual(see(start(db), EMPTY), [], 'not asked again after a restart');
  db.exec('UPDATE spools SET ams_unit_id = NULL, ams_slot = NULL WHERE id = 7');
  load(db, 8);
  app = start(db);
  assert.equal(see(app, EMPTY).length, 1, 'another roll in the slot: a new question');
});

test('"Nein, sie steckt noch drin" ends when the printer reports the slot occupied', () => {
  const { db } = world();
  load(db, 7);
  const app = start(db);
  app.amsOpenSolve({ key: see(app, EMPTY)[0].key, action: 'stays' });
  see(app, GREEN);
  assert.equal(see(start(db), EMPTY).length, 1);
});

test('A slot changed by hand stays so after a restart while the printer reports the same chip', () => {
  const { db, unit } = world();
  createAmsHoldStore(db).atInsert({ unit, slot: 1, spool: { id: 7 } });
  handObserve(createAmsHoldStore(db).amsHandHalt, unit, 1, { rfid: 'CHIP-A' }); // the first report after the change
  assert.equal(handHolds(createAmsHoldStore(db).amsHandHalt, () => true, unit, 1, 'CHIP-A'), true);
  assert.equal(handHolds(createAmsHoldStore(db).amsHandHalt, () => true, unit, 1, 'CHIP-B'), false, 'another chip: the match applies again');
  assert.equal(handHolds(createAmsHoldStore(db).amsHandHalt, () => true, unit, 1, 'CHIP-A'), false);
});
