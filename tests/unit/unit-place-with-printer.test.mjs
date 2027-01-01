// A place in an AMS names its printer as soon as two printers have a unit (report 5 of a tester: "AMS C" alone says nothing): in the app, on the server and in the bot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { cut, source } from './browser-source.mjs';
import { placeWithPrinter, shownPlace, botPlaceData, haSlotName } from '../../layerholm/lib/db/slot-place.js';

/** The naming rules of public/stock-basics.js with these units and printers. @param {object} state @returns {any} */
function browser(state) {
  const ctx = vm.createContext({ state, printersShown: (/** @type {any[]} */ list) => list }), text = source('stock-basics.js');
  for (const name of ['stockUnitBare', 'stockUnitPrinter', 'stockPlaceName']) vm.runInContext(cut(text, `const ${name} =`).replace('const', 'var'), ctx);
  vm.runInContext(text.match(/^const stockUnitTitle = .*$/m)[0].replace('const', 'var'), ctx);
  return ctx;
}

/** Two printers with an AMS C each and one AMS HT on the first only. */
function store() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, ip TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE ams_units (id INTEGER PRIMARY KEY, name TEXT, printer_id INTEGER, slots INTEGER);
    INSERT INTO printers (id, name) VALUES (1, 'H2D'), (2, 'P1S');
    INSERT INTO ams_units (id, name, printer_id, slots) VALUES (1, 'AMS C', NULL, 4), (2, 'AMS C', 2, 4), (3, 'AMS HT', 1, 1);`);
  return db;
}

test('server: the printer stands in front as soon as two printers have a unit', () => {
  const db = store();
  assert.equal(placeWithPrinter(db, 1, 'AMS C · Fach 3'), 'H2D · AMS C · Fach 3');
  assert.equal(placeWithPrinter(db, 3, 'AMS HT'), 'H2D · AMS HT', 'a name only one printer has');
  assert.equal(shownPlace(db, { ams_unit_id: null, location: 'Shelf' }), 'Shelf');
  assert.equal(botPlaceData(db).ams_name(2), 'P1S · AMS C');
  assert.equal(haSlotName(db, { id: 2, name: 'AMS C', slots: 4 }, 3), 'P1S · AMS C Fach 3');
  db.exec("UPDATE ams_units SET name = 'AMS C (p1s)' WHERE id = 2");
  assert.equal(placeWithPrinter(db, 2, 'AMS C (p1s)'), 'AMS C (p1s)', 'the name says it already');
  db.exec('DELETE FROM ams_units WHERE id = 2');
  assert.equal(placeWithPrinter(db, 1, 'AMS C · Fach 3'), 'AMS C · Fach 3', 'one printer: unchanged');
});

test('the name the app gave a second unit reads like the others: printer first', () => {
  const db = store();
  db.exec("UPDATE ams_units SET name = 'AMS C (P1S)' WHERE id = 2");
  assert.equal(placeWithPrinter(db, 2, 'AMS C (P1S) · Fach 3'), 'P1S · AMS C · Fach 3');
  assert.equal(botPlaceData(db).ams_name(2), 'P1S · AMS C');
  const ctx = browser({});
  const units = [{ id: 1, name: 'AMS C', printer_id: 1, slots: 4 }, { id: 2, name: 'AMS C (P1S 2)', printer_id: 2, slots: 4 }];
  const printers = [{ id: 1, name: 'H2D', main: true }, { id: 2, name: 'P1S' }];
  const title = ctx.stockUnitTitle, place = ctx.stockPlaceName;
  assert.equal(title(units[1], units, printers), 'P1S · AMS C 2');
  assert.equal(place({ ams_unit_id: 2, ams_slot: 1, location: 'AMS C (P1S 2) · Fach 1' }, units, printers), 'P1S · AMS C 2 · Fach 1');
  assert.equal(title(units[1], units.slice(1), printers), 'AMS C (P1S 2)', 'only one printer has units: the name as stored');
});

test('browser: the same rule, the stored text stays', () => {
  const units = [{ id: 1, name: 'AMS C', printer_id: 1, slots: 4 }, { id: 2, name: 'AMS C', printer_id: 2, slots: 4 }, { id: 3, name: 'AMS HT', printer_id: 1, slots: 1 }];
  const printers = [{ id: 1, name: 'H2D', main: true }, { id: 2, name: 'P1S' }];
  const ctx = browser({ amsUnits: units, printers });
  const spool = { ams_unit_id: 2, ams_slot: 3, location: 'AMS C · Fach 3' };
  assert.equal(ctx.stockPlaceName(spool), 'P1S · AMS C · Fach 3');
  assert.equal(spool.location, 'AMS C · Fach 3');
  assert.equal(ctx.stockPlaceName({ ams_unit_id: 3, ams_slot: 1, location: 'AMS HT' }), 'H2D · AMS HT', 'a name only one printer has');
  assert.equal(ctx.stockPlaceName({ location: 'Shelf' }), 'Shelf');
  assert.equal(ctx.stockPlaceName(spool, units.slice(1, 2), printers), 'AMS C · Fach 3', 'only one printer has units');
  assert.equal(ctx.stockPlaceName({ ...spool, location: '' }, [units[0], { ...units[1], name: 'P1S AMS' }], printers), 'P1S AMS · Fach 3', 'the name says it already');
});
