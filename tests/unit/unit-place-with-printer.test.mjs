// A place in an AMS names its printer as soon as two printers have a unit of the same name: in the app, on the server and in the bot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { cut, source } from './browser-source.mjs';
import { placeWithPrinter, shownPlace, botPlaceData, haSlotName } from '../../layerholm/lib/db/slot-place.js';

/** Two printers with an AMS C each and one AMS HT on the first only. */
function store() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, ip TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE ams_units (id INTEGER PRIMARY KEY, name TEXT, printer_id INTEGER, slots INTEGER);
    INSERT INTO printers (id, name) VALUES (1, 'H2D'), (2, 'P1S');
    INSERT INTO ams_units (id, name, printer_id, slots) VALUES (1, 'AMS C', NULL, 4), (2, 'AMS C', 2, 4), (3, 'AMS HT', 1, 1);`);
  return db;
}

test('server: the printer stands in front only for a name two printers share', () => {
  const db = store();
  assert.equal(placeWithPrinter(db, 1, 'AMS C · Fach 3'), 'H2D · AMS C · Fach 3');
  assert.equal(placeWithPrinter(db, 3, 'AMS HT'), 'AMS HT');
  assert.equal(shownPlace(db, { ams_unit_id: null, location: 'Shelf' }), 'Shelf');
  assert.equal(botPlaceData(db).ams_name(2), 'P1S · AMS C');
  assert.equal(haSlotName(db, { id: 2, name: 'AMS C', slots: 4 }, 3), 'P1S · AMS C Fach 3');
  db.exec('DELETE FROM ams_units WHERE id = 2');
  assert.equal(placeWithPrinter(db, 1, 'AMS C · Fach 3'), 'AMS C · Fach 3', 'one printer: unchanged');
});

test('browser: the same rule, the stored text stays', () => {
  const units = [{ id: 1, name: 'AMS C', printer_id: 1, slots: 4 }, { id: 2, name: 'AMS C', printer_id: 2, slots: 4 }, { id: 3, name: 'AMS HT', printer_id: 1, slots: 1 }];
  const printers = [{ id: 1, name: 'H2D', main: true }, { id: 2, name: 'P1S' }];
  const ctx = vm.createContext({ state: { amsUnits: units, printers }, printersShown: (/** @type {any[]} */ list) => list });
  const text = source('stock-basics.js');
  for (const name of ['stockUnitPrinter', 'stockPlaceName']) vm.runInContext(cut(text, `const ${name} =`).replace('const', 'var'), ctx);
  vm.runInContext(text.match(/^const stockUnitTitle = .*$/m)[0].replace('const', 'var'), ctx);
  const spool = { ams_unit_id: 2, ams_slot: 3, location: 'AMS C · Fach 3' };
  assert.equal(ctx.stockPlaceName(spool), 'P1S · AMS C · Fach 3');
  assert.equal(spool.location, 'AMS C · Fach 3');
  assert.equal(ctx.stockPlaceName({ ams_unit_id: 3, ams_slot: 1, location: 'AMS HT' }), 'AMS HT');
  assert.equal(ctx.stockPlaceName({ location: 'Shelf' }), 'Shelf');
  assert.equal(ctx.stockPlaceName(spool, units.slice(1), printers), 'AMS C · Fach 3', 'one unit of this name');
});
