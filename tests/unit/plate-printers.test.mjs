// One build plate for several printers: the list of further printers, the shares of its price and what a change keeps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { cleanPrinterList, platePrinterIds, plateShare, preparePlatePrinters } from '../../layerholm/lib/printing/plate-printers.js';

/** Three printers, the first one printing. @returns {any} */
function threePrinters() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE printer_jobs (printer_id INTEGER, ended_at TEXT);
    INSERT INTO printers (id, name) VALUES (1, 'P1S'), (2, 'P3C'), (3, 'A1'); INSERT INTO printer_jobs VALUES (1, NULL);`);
  return db;
}
/** The change after preparing it. */
const prepared = (db, rec, existing, yes = false) => { preparePlatePrinters(db, rec, existing, yes); return rec; };

test('the list is cleaned: sorted, no doubles, empty is null, nonsense is refused', () => {
  assert.equal(cleanPrinterList([3, 2, 2]), '[2,3]');
  assert.equal(cleanPrinterList('[2]'), '[2]');
  assert.equal(cleanPrinterList([]), null);
  assert.equal(cleanPrinterList(''), null);
  for (const bad of ['x', '{}', [0], [1.5], ['a'], 7]) assert.throws(() => cleanPrinterList(bad), { status: 400 });
});

test('the printers of a plate: the owner and the further ones, none without an owner', () => {
  assert.deepEqual(platePrinterIds({ printer_id: 2, other_printers: '[1,2]' }), [1, 2]);
  assert.deepEqual(platePrinterIds({ printer_id: null, other_printers: '[1]' }), []);
  assert.deepEqual(platePrinterIds({ printer_id: 1, other_printers: 'broken' }), [1]);
});

test('the shares of a price add up to the cent and do not depend on who holds the plate', () => {
  const ids = [1, 2, 3];
  const shares = ids.map((id) => plateShare(10, ids, id));
  assert.deepEqual(shares, [3.34, 3.33, 3.33]);
  assert.equal(Math.round(shares.reduce((a, b) => a + b, 0) * 100), 1000);
  assert.equal(plateShare(0.01, ids, 1) + plateShare(0.01, ids, 2) + plateShare(0.01, ids, 3), 0.01);
});

test('saving: unknown printers are refused, the owner leaves the list, without an owner there is none', () => {
  const db = threePrinters();
  assert.throws(() => prepared(db, { printer_id: 2, other_printers: '[9]' }, {}), { status: 400 });
  assert.equal(prepared(db, { printer_id: 2, other_printers: '[2,3]' }, {}).other_printers, '[3]');
  assert.equal(prepared(db, { printer_id: null, other_printers: '[3]' }, {}).other_printers, null);
});

test('moving to a printer it fits keeps the set of printers', () => {
  const db = threePrinters();
  const before = { printer_id: 2, other_printers: '[3]', is_default: 1 };
  const moved = prepared(db, { printer_id: 3 }, before);
  assert.equal(moved.other_printers, '[2]');
  assert.deepEqual(platePrinterIds({ ...before, ...moved }), platePrinterIds(before));
  assert.equal(prepared(db, { printer_id: 1 }, before).other_printers, undefined, 'a printer it did not fit: a plain new owner');
});

test('a plate in a printing printer only leaves it after a yes', () => {
  const db = threePrinters();
  const lying = { printer_id: 1, other_printers: '[2]', is_default: 1 };
  assert.throws(() => prepared(db, { printer_id: 2 }, lying), { status: 409, reason: 'plate_busy' });
  assert.equal(prepared(db, { printer_id: 2 }, lying, true).other_printers, '[1]');
  assert.equal(prepared(db, { printer_id: 2 }, { ...lying, is_default: 0 }).other_printers, '[1]', 'it was not in the printer');
});
