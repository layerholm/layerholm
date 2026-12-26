// A printer message marks the matching maintenance task as due and sends one notification. The extruder rule needs both words
// (extruder and slipping), in any order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createMaintenance } from '../../layerholm/lib/core/maintenance.js';

test('printer messages: extruder slipping makes the gear cleaning due, one word alone does not', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, model TEXT, active INTEGER); INSERT INTO printers VALUES (1, 'Eins', 'P1S', 1);
    CREATE TABLE prints (id INTEGER PRIMARY KEY, grams REAL, printer_id INTEGER, created_at TEXT, duration_s REAL, grams_total REAL, result TEXT);`);
  const sent = [];
  const maintenance = createMaintenance(/** @type {any} */ ({ db, HttpError: Error, today: () => '2026-12-23',
    /** Not needed here. */
    clearNotify() {},
    /** Collect what goes out. */
    notify: (kind, key, message) => { sent.push([kind, key, message.title, message.text]); },
    /** One row. @param {string} table @param {number} id */
    getRow: (table, id) => db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) }));
  const title = 'Extruder-Zahnräder reinigen';
  for (const text of ['Extruder temperature abnormal', 'The build plate may slip', 'Filament runout', '']) assert.equal(maintenance.fromHms(1, '0300', text), null, text);
  assert.equal(sent.length, 0);
  const task = /** @type {any} */ (maintenance.fromHms(1, '0C00', 'Der Extruder rutscht durch'));
  assert.equal(task.title, title);
  await new Promise((resolve) => setImmediate(resolve)); // the message goes out after the call returns
  assert.deepEqual(sent, [['maint', `maint:${task.id}`, `🔧 Wartung fällig: ${title}`, 'Eins meldet: Der Extruder rutscht durch']]);
  for (const text of ['Slipping of the extruder detected', 'extruder: Schlupf erkannt']) assert.equal(/** @type {any} */ (maintenance.fromHms(1, '1', text)).id, task.id, text);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 1, 'already marked: no second message');
  assert.equal(db.prepare('SELECT hms_due FROM maint_tasks WHERE id = ?').get(task.id).hms_due, 'Der Extruder rutscht durch (Code 0C00)');
});
