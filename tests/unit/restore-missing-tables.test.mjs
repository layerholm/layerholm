// What a restore does with a table the backup does not have (lib/db/restore-missing.js), and with the marks of the sample data on a move.
// Every table of the app is named here: in the first version of the app, or with the decision for a backup that lacks it. A new table makes the
// first test red until somebody decides.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { createStockWorkshopTables } from '../../layerholm/lib/inventory/stock-workshop-tables.js';
import { createInvoice } from '../../layerholm/lib/billing/invoice.js';
import { EMPTY_IF_MISSING } from '../../layerholm/lib/db/restore-missing.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { tablesInCode } from '../tables-in-code.mjs';

/** Tables of the first released version (28.11.2026), under their names of today. */
const FIRST_VERSION = `accessory_stock ai_alias ai_jobs alert_state ams_units api_keys app_log calib customers demo_meta demo_rows dry_log dunnings
  empty_spool_log empty_spools expenses filament_profiles hotends humidity_log incoming inventories invoice_logos invoices job_events label_map
  label_prints lib_sources loc_sensors locations maint_log maint_tasks model_parts model_profiles models nfc_tags notify_queue overhead_contributions
  parts parts_log payments planned_parts planned_prints plates power_log power_log_rev power_meter price_history print_items printer_jobs printers
  printfile_archived prints projects purchase_receipt_devices purchase_receipt_docs purchases receipt_archive_files repair_log repairs scale_log
  sessions settings shop_groups shop_links shop_shipping shopping sort_codes sort_tags sorts spool_tare spool_tare_size spools trash usage_log users
  webhooks wish_messages wishes`;
/** Later tables that stay as they are today: the guest portal, issued numbers, the test mode (follows the invoices), links of deleted wishes, and
 *  own kinds (a backup without them has nothing that points to one). Passkeys are access data: kept here, dropped on a move (below). */
const LATER_STAYS = `gateway_block_pending gateway_delete_pending gateway_delete_times gateway_deleted gateway_deletion gateway_deletion_log gateway_files
  gateway_guests gateway_inquiry_open gateway_reset_links gateway_wish_ref invoice_numbers_issued own_kinds power_price_log product_parts
  product_variants products test_project_state wish_traces passkeys auth_assistant_clients auth_assistant_grants auth_assistant_spent`;
/** The words of a list. */
const words = (text) => text.split(/\s+/).filter(Boolean);

test('every table has a place: first version, stays, or emptied when the backup lacks it', () => {
  const known = [...words(FIRST_VERSION), ...words(LATER_STAYS), ...Object.keys(EMPTY_IF_MISSING)];
  const all = [...new Set(tablesInCode())];
  // source guard: a table that a feature creates on its first use is only visible in the code text
  assert.deepEqual(all.filter((t) => !known.includes(t)), [], 'decide in lib/db/restore-missing.js what a restore does without it');
  // source guard: the list above is read from the code text, this says it was read
  assert.ok(all.length > 80, `${all.length} tables found`);
  assert.equal(new Set(known).size, known.length, 'no table has two places');
});

/** One transaction around fn. @param {DatabaseSync} db @returns {(fn: () => void) => void} */
const transactionOf = (db) => (fn) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

/** A running installation with rows in the later tables. */
function liveDb() {
  const db = new DatabaseSync(path.join(tempDir('lh-missing-'), 'layerholm.db'));
  setupSchema(db);
  createStockWorkshopTables(db);
  createInvoice({ db, HttpError, send: () => true, readBody: async () => ({}), getSettings: () => ({}), today: () => '2026-12-26', transaction: transactionOf(db) });
  db.exec(`CREATE TABLE IF NOT EXISTS sessions (token TEXT, user_id INTEGER);
    CREATE TABLE IF NOT EXISTS spool_photos (spool_id INTEGER PRIMARY KEY, image BLOB, bytes INTEGER, created_at TEXT);
    CREATE TABLE IF NOT EXISTS quote_photos (id INTEGER PRIMARY KEY, project_id INTEGER, caption TEXT, image BLOB, bytes INTEGER, created_at TEXT);
    CREATE TABLE IF NOT EXISTS wish_images (id INTEGER PRIMARY KEY, wish_id INTEGER);
    CREATE TABLE IF NOT EXISTS demo_rows (tbl TEXT NOT NULL, rid INTEGER NOT NULL, PRIMARY KEY (tbl, rid));
    CREATE TABLE IF NOT EXISTS gateway_files (file_id TEXT PRIMARY KEY, ref TEXT)`);
  db.exec(`PRAGMA foreign_keys = OFF; INSERT INTO projects (id, name, created_at) VALUES (1, 'Billed', 't'), (2, 'Open', 't');
    INSERT INTO invoices (no, type, project_id, date, total, data) VALUES ('2026-001', 'invoice', 1, '2026-12-01', 5, '{}');
    INSERT INTO spool_photos (spool_id, image, bytes, created_at) VALUES (1, x'00', 1, 't');
    INSERT INTO quote_photos (project_id, image, bytes, created_at) VALUES (1, x'00', 1, 't'), (2, x'00', 1, 't');
    INSERT INTO wish_images (wish_id, gateway_id, type, size, sha256, created_at) VALUES (1, 'g', 'jpg', 1, 'x', 't');
    INSERT INTO wish_parts (wish_id) VALUES (1);
    INSERT INTO gateway_files (file_id, ref) VALUES ('f', 'r')`);
  return db;
}
/** A backup of the running installation, changed by `sql`. @param {DatabaseSync} live @param {string} sql */
function backupOf(live, sql) {
  const file = path.join(tempDir('lh-missing-bk-'), 'layerholm-2026-11-28.db');
  live.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = new DatabaseSync(file);
  old.exec(sql);
  old.close();
  return file;
}
const OLD = 'DROP TABLE spool_photos; DROP TABLE quote_photos; DROP TABLE wish_images; DROP TABLE wish_parts; DROP TABLE gateway_files';
const OLD_STOCK = 'DROP TABLE products; DROP TABLE product_variants; DROP TABLE product_parts; DROP TABLE print_products; DROP TABLE product_moves';
/** Rows of a table. @param {DatabaseSync} db @param {string} table */
const count = (db, table) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
/** Restore a backup into the running installation. @param {DatabaseSync} db @param {string} file @param {boolean} [move] */
const restore = (db, file, move = false) => createTrash({ db, HttpError, transaction: transactionOf(db) }).restoreBackup(file, { keepCredentials: !move });

test('an old backup: photos and part lists that hang on the stock are emptied, the guest portal stays, the quote photo of an invoice too', () => {
  const live = liveDb(), answer = restore(live, backupOf(live, OLD));
  assert.deepEqual(['spool_photos', 'wish_images', 'wish_parts'].map((t) => count(live, t)), [0, 0, 0]);
  assert.deepEqual(live.prepare('SELECT project_id FROM quote_photos').all().map((r) => r.project_id), [1]);
  assert.equal(count(live, 'gateway_files'), 1);
  assert.match(String(answer.test_notice), /Die App hat \d+ Eintr/);
});

test('a backup that has the tables brings its own rows and says nothing', () => {
  const live = liveDb(), answer = restore(live, backupOf(live, 'SELECT 1'));
  assert.deepEqual(['spool_photos', 'quote_photos', 'wish_images'].map((t) => count(live, t)), [1, 2, 1]);
  assert.equal(answer.test_notice, undefined);
});

test('a move: marks of the package for invoices and payments are dropped, its other marks stay', () => {
  const live = liveDb();
  const file = backupOf(live, "INSERT INTO demo_rows VALUES ('invoices', 1), ('payments', 1), ('projects', 2)");
  restore(live, file, true);
  assert.deepEqual(live.prepare('SELECT tbl, rid FROM demo_rows').all().map((r) => `${r.tbl}:${r.rid}`), ['projects:2']);
});

test('a move drops the passkeys of this installation: the accounts of the package may sit on the same numbers', () => {
  const live = liveDb();
  live.exec('CREATE TABLE passkeys (id INTEGER PRIMARY KEY, user_id INTEGER); INSERT INTO passkeys (user_id) VALUES (1)');
  const file = backupOf(live, 'DROP TABLE passkeys');
  restore(live, file);
  assert.equal(count(live, 'passkeys'), 1, 'same installation: it stays');
  restore(live, file, true);
  assert.equal(count(live, 'passkeys'), 0);
});

test('a backup without the stock of finished products: bookings and assignments go, the products stay', () => {
  const db = liveDb();
  db.exec(`INSERT INTO products (name, created_at) VALUES ('Box', 't');
    INSERT INTO product_variants (product_id, name) VALUES (1, '');
    INSERT INTO print_products (print_id, variant_id, qty) VALUES (1, 1, 2);
    INSERT INTO product_moves (variant_id, kind, qty, date, created_at) VALUES (1, 'opening', 3, '2026-12-01', 't')`);
  restore(db, backupOf(db, OLD_STOCK));
  assert.deepEqual(['products', 'product_variants', 'print_products', 'product_moves'].map((t) => count(db, t)), [1, 1, 0, 0]);
});
