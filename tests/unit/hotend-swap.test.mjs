// Changing a nozzle by hand and the automatic hotend detection together (lib/printers/hotend-place.js, hotend-detection.js),
// and the booking suggestion afterwards. Database in memory, invented printer messages.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createHotendSwap, occupantsOf } from '../../layerholm/lib/printers/hotend-place.js';
import { createHotendDetection } from '../../layerholm/lib/printers/hotend-detection.js';
import { hotendSuggestion } from '../../layerholm/lib/printers/hotend-slot.js';

/** An H2C with nozzle "Alt" on the left and "Neu" and "Dritte" in stock, detection on. @returns {Record<string, any>} */
function world() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare("INSERT INTO printers (name, model) VALUES ('H2C', 'H2C')").run();
  const pid = db.prepare('SELECT id FROM printers').get().id;
  const add = db.prepare('INSERT INTO hotends (name, size, flow, serial, status, printer_id, tool_slot) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const old = Number(add.run('Alt', 0.4, 'Standard', 'ERFUNDENALT', 'installed', pid, 0).lastInsertRowid);
  const next = Number(add.run('Neu', 0.6, 'Standard', 'ERFUNDENNEU', 'stock', null, null).lastInsertRowid);
  const third = Number(add.run('Dritte', 0.2, 'Standard', 'ERFUNDENDRI', 'stock', null, null).lastInsertRowid);
  /** Run fn in one transaction. */
  const transaction = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const detection = createHotendDetection({ db, functionAn: () => true });
  let n = 0;
  /** The printer says this serial number sits left (extruder 1 = left on the H2). */
  const reports = (sn, size = 0.4) => detection.report(pid, 'H2C', { print: { device: { nozzle: { exist: 2, info: [{ id: 1, sn, diameter: size, type: 'HS01', p_t: n++ }] } } } });
  /** Nozzle as stored. */
  const row = (id) => db.prepare('SELECT * FROM hotends WHERE id = ?').get(id);
  /** Old one out, new one in, like the window does. */
  const change = () => createHotendSwap({ db, transaction }).swap(old, { with: next, old_to: 'stock' });
  return { db, pid, old, next, third, reports, row, change, detection };
}

test('nach dem Wechsel meldet der Drucker die neue Düse: nichts passiert', () => {
  const w = world();
  w.change();
  const before = JSON.stringify([w.row(w.old), w.row(w.next)]);
  assert.equal(w.reports('ERFUNDENNEU', 0.6), 0);
  assert.equal(JSON.stringify([w.row(w.old), w.row(w.next)]), before);
  assert.deepEqual(w.detection.questions(), []);
});

test('der Drucker meldet noch die alte: die Eingabe von Hand bleibt, nie zwei auf dem Platz', () => {
  const w = world();
  w.change();
  const before = JSON.stringify([w.row(w.old), w.row(w.next)]);
  assert.equal(w.reports('ERFUNDENALT'), 0);
  assert.equal(w.reports('ERFUNDENALT'), 0);
  assert.equal(JSON.stringify([w.row(w.old), w.row(w.next)]), before);
});

test('der Drucker meldet eine dritte: sie zieht ein, für die von Hand gewählte kommt die Frage', () => {
  const w = world();
  w.change();
  w.reports('ERFUNDENDRI', 0.2);
  assert.deepEqual([w.row(w.third).status, w.row(w.third).printer_id, w.row(w.third).tool_slot], ['installed', w.pid, 0]);
  assert.equal(w.row(w.next).missing, 'open');
  assert.equal(w.row(w.old).status, 'stock');
});

test('Vorschlag beim Buchen nimmt nach dem Wechsel die neue Düse', () => {
  const w = world();
  const file = [{ tool: 0, nozzle_diameter: 0.6 }];
  assert.deepEqual(hotendSuggestion(w.db, w.pid, file, { model: 'H2C' }).ids, [w.old]);
  w.change();
  const r = hotendSuggestion(w.db, w.pid, file, { model: 'H2C' });
  assert.deepEqual([r.ids, r.hints], [[w.next], []]);
});

test('belegt ist ein Platz je Drucker, beim Wechsler je Fach; ohne Platz nie', () => {
  const w = world();
  /** Ids of the nozzles on a place of this printer. */
  const at = (place) => occupantsOf(w.db, { printer_id: w.pid, changer: 0, slot_compartment: null, ...place }).map((h) => h.id);
  assert.deepEqual(at({ tool_slot: 0 }), [w.old]);
  assert.deepEqual(at({ tool_slot: null }), []);
  assert.deepEqual(at({ tool_slot: 1 }), []);
  w.db.prepare("UPDATE hotends SET tool_slot = 1, changer = 1, slot_compartment = 3 WHERE id = ?").run(w.old);
  assert.deepEqual(at({ tool_slot: 1, changer: 1, slot_compartment: 3 }), [w.old]);
  assert.deepEqual(at({ tool_slot: 1, changer: 1, slot_compartment: 4 }), []);
  assert.deepEqual(at({ tool_slot: 1, changer: 1 }), []);
});
