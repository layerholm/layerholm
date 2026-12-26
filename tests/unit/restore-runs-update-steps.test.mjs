// Unit test: a restored backup is as old as it is, so the restore runs what an update runs on its rows (audit run 13, f13l-3: the running
// app does not start again): the steps of migrate()
// that change values, what an update computes once when it adds a column, and the old purchase receipts. Run: node --test tests/unit/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DRY_LOCATION_PREFIX } from '../../layerholm/lib/db/backfills.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';

const OLD_RECEIPTS = JSON.parse(fs.readFileSync(new URL('../../layerholm/lib/db/legacy/schema-old.json', import.meta.url), 'utf8')).purchaseReceiptsTable;

/** A database as an older version left it: AMS places with the old word, columns that did not exist yet. @returns {string} the backup file */
function oldBackup() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(`INSERT INTO ams_units (name) VALUES ('AMS 1');
    INSERT INTO spools (manufacturer, material, color, notes, ams_unit_id, ams_slot, location) VALUES ('A', 'PLA', 'Rot', 'Refill', 1, 2, 'AMS 1 · Slot 2');
    INSERT INTO spools (manufacturer, material, location) VALUES ('A', 'PLA', 'Slot 2 selbst getippt');
    INSERT INTO locations (name) VALUES ('${DRY_LOCATION_PREFIX} 1'), ('Box 1');
    INSERT INTO plates (name, type) VALUES ('Alt', 'Textured PEI');
    INSERT INTO shopping (material) VALUES ('PLA Refill');
    INSERT INTO customers (name, vat_id) VALUES ('Firma GmbH', 'DE123456789');
    INSERT INTO prints (name, date, success) VALUES ('Alt', '2025-01-01', 0);
    INSERT INTO expenses (date, description, price, category) VALUES ('2025-01-01', 'Isopropanol', 5, 'Zubehör')`);
  for (const [table, column] of [['customers', 'customer_type'], ['spools', 'refill'], ['shopping', 'refill'], ['locations', 'is_dry'], ['expenses', 'counts_for_print'],
    ['plates', 'color']]) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  db.exec(`DROP TABLE purchase_receipt_devices; DROP TABLE purchase_receipt_docs;
    CREATE TABLE ${OLD_RECEIPTS} (kind TEXT, ref_id INTEGER, shop TEXT, receipt_no TEXT, purchase_date TEXT, warranty_months INTEGER, price REAL, file TEXT,
      file_name TEXT, file_type TEXT, file_size INTEGER, updated_at TEXT);
    INSERT INTO ${OLD_RECEIPTS} (kind, ref_id, shop, price) VALUES ('hotend', 1, 'Laden', 12.5)`);
  const file = path.join(tempDir('lh-steps-'), 'layerholm-2025-01-01.db');
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  db.close();
  return file;
}

/** Restore it into a fresh installation, as on a move. @returns {{ db: DatabaseSync, file: string }} */
function restored() {
  const db = new DatabaseSync(path.join(tempDir('lh-steps-live-'), 'layerholm.db'));
  setupSchema(db);
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY)'); // created by the login module
  const file = oldBackup();
  /** One transaction around fn. */
  const transaction = (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };
  createTrash({ db, HttpError, transaction }).restoreBackup(file, { keepCredentials: false });
  return { db, file };
}

test('after the restore the rows look as after an update, without a restart of the app', () => {
  const { db } = restored();
  /** First column of the first row. */
  const one = (sql) => Object.values(db.prepare(sql).get())[0];
  assert.deepEqual(db.prepare('SELECT location FROM spools ORDER BY id').all().map((r) => r.location), ['AMS 1 · Fach 2', 'Slot 2 selbst getippt']);
  assert.equal(one('SELECT refill FROM spools WHERE id = 1'), 1);
  assert.equal(one('SELECT refill FROM shopping'), 1);
  assert.deepEqual(db.prepare("SELECT is_dry FROM locations WHERE name LIKE '% 1' ORDER BY is_dry").all().map((r) => r.is_dry), [0, 1]);
  assert.equal(one("SELECT color FROM plates WHERE name = 'Alt'"), '#b8893f');
  assert.equal(one('SELECT customer_type FROM customers'), 'company');
  assert.match(String(one('SELECT customer_no FROM customers')), /^K\d{4}$/);
  assert.equal(one('SELECT waste_pct FROM prints'), 100);
  assert.equal(one('SELECT counts_for_print FROM expenses'), 1);
  db.close();
});

test('old purchase receipts are taken over on a move and the backup file keeps its table', () => {
  const { db, file } = restored();
  assert.deepEqual(db.prepare('SELECT shop, total FROM purchase_receipt_docs').all().map((r) => [r.shop, r.total]), [['Laden', 12.5]]);
  const backup = new DatabaseSync(file, { readOnly: true });
  // source guard: reads the backup database, only the name of the old table comes from the project file
  assert.equal(backup.prepare(`SELECT COUNT(*) AS n FROM ${OLD_RECEIPTS}`).get().n, 1);
  backup.close();
  db.close();
});
