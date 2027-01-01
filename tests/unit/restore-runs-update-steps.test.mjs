// Unit test: a restored backup is as old as it is, so the restore runs what an update runs on its rows (audit run 13, f13l-3: the running
// app does not start again): the steps of migrate()
// that change values. Run: node --test tests/unit/
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

/** A database as an older version left it: AMS places with the old word. @returns {string} the backup file */
function oldBackup() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(`INSERT INTO ams_units (name) VALUES ('AMS 1');
    INSERT INTO spools (manufacturer, material, color, notes, ams_unit_id, ams_slot, location) VALUES ('A', 'PLA', 'Rot', 'Refill', 1, 2, 'AMS 1 · Slot 2');
    INSERT INTO spools (manufacturer, material, location) VALUES ('A', 'PLA', 'Slot 2 selbst getippt');
    INSERT INTO customers (name, vat_id) VALUES ('Firma GmbH', 'DE123456789');
    INSERT INTO prints (name, date, success) VALUES ('Alt', '2025-01-01', 0)`);
  const file = path.join(tempDir('lh-steps-'), 'layerholm-2025-01-01.db');
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  db.close();
  return file;
}

/** Restore it into a fresh installation, as on a move. @returns {{ db: DatabaseSync }} */
function restored() {
  const db = new DatabaseSync(path.join(tempDir('lh-steps-live-'), 'layerholm.db'));
  setupSchema(db);
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY)'); // created by the login module
  const file = oldBackup();
  /** One transaction around fn. */
  const transaction = (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
  createTrash({ db, HttpError, transaction }).restoreBackup(file, { keepCredentials: false });
  return { db };
}

test('after the restore the rows look as after an update, without a restart of the app', () => {
  const { db } = restored();
  /** First column of the first row. */
  const one = (sql) => Object.values(db.prepare(sql).get())[0];
  assert.deepEqual(db.prepare('SELECT location FROM spools ORDER BY id').all().map((r) => r.location), ['AMS 1 · Fach 2', 'Slot 2 selbst getippt']);
  assert.match(String(one('SELECT customer_no FROM customers')), /^K\d{4}$/);
  assert.equal(one('SELECT waste_pct FROM prints'), 100);
  db.close();
});

