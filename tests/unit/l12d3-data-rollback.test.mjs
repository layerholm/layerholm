// german-all: allow legacy names (checks the old table and role names that the old version still reads)
// Corrections after test run 12, pass 3 (data): a12bd3-1 set-aside list cannot drop real tables.
// Counter-check: without the fixes in lib/db/names-migration.js and lib/db/trash.js these tests are red.
// Run: node --test tests/unit/l12d3-data-rollback.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { namesMigrate, namesAsideDrop, namesAsideList, ASIDE_SETTING } from '../../layerholm/lib/db/names-migration.js';
import { createTrash } from '../../layerholm/lib/db/trash.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

/**
 * No log output in the test.
 * @returns {void}
 */
function quiet() { /* nothing */ }

const FIXTURE = path.join(import.meta.dirname, '..', 'fixtures', 'old-state', 'names-old.db');

/**
 * Copy of the old-names fixture, migrated.
 * @param {string} name file name
 * @returns {{ db: DatabaseSync, file: string, dir: string }}
 */
function migrated(name) {
  const dir = tempDir('lh-l12d3-');
  const file = path.join(dir, name);
  fs.copyFileSync(FIXTURE, file);
  const db = new DatabaseSync(file);
  namesMigrate(db);
  return { db, file, dir };
}

test('a12bd3-1: names_aside naming real tables drops nothing', () => {
  const { db } = migrated('a.db');
  db.exec('CREATE TABLE IF NOT EXISTS invoices (id INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS spools (id INTEGER)');
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(ASIDE_SETTING, JSON.stringify([{ to: 'invoices' }, { to: 'spools' }]));
  assert.deepEqual(namesAsideList(db), []);
  assert.equal(namesAsideDrop(db), 0);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'invoices'").get(), 'invoices still there');
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'spools'").get(), 'spools still there');
  db.close();
});

test('a12bd3-1: a real set-aside table is still listed and dropped', () => {
  const { db } = migrated('b.db');
  db.exec('CREATE TABLE ki_jobs_aside_20261201 (id INTEGER)');
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(ASIDE_SETTING, JSON.stringify([{ to: 'ki_jobs_aside_20261201' }]));
  assert.equal(namesAsideList(db).length, 1);
  assert.equal(namesAsideDrop(db), 1);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'ki_jobs_aside_20261201'").get(), undefined);
  db.close();
});

/**
 * Restore a package whose names_aside names real tables and report the setting afterwards.
 * @param {boolean} accessesKeep false = move into a new installation
 * @returns {string|undefined} value of names_aside afterwards
 */
function restoreWithForeignList(accessesKeep) {
  const pkg = migrated('pkg.db');
  pkg.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(ASIDE_SETTING, JSON.stringify([{ to: 'invoices' }]));
  pkg.db.close();
  const { db } = migrated('live.db');
  /**
   * One transaction around fn.
   * @param {() => void} fn work
   * @returns {void}
   */
  function transaction(fn) { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  const trash = createTrash({ db, HttpError, transaction });
  trash.restoreBackup(pkg.file, { keepCredentials: accessesKeep });
  const row = /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(ASIDE_SETTING));
  db.close();
  return row?.value;
}

test('a12bd3-1: restoring a package never takes over names_aside (backup and move)', () => {
  assert.equal(restoreWithForeignList(true), undefined);
  assert.equal(restoreWithForeignList(false), undefined);
});

// ---- f12d3-2: invoices issued after the update survive the way back ----
import { beforeUpdateTryEncrypted } from '../../layerholm/lib/core/package-info.js';
import { rollbackRun } from '../../layerholm/lib/db/names-rollback.js';
import { tempDir } from '../../tools/temp-run.mjs';
import '../legacy/alias-file.mjs';

/**
 * Data folder after the update (copy before the update exists, live database migrated) plus an invoice issued after the update.
 * @returns {Promise<{ dataDir: string, previousDir: string, live: string }>}
 */
async function updatedWithInvoice(beforeUpdate = () => {}) {
  const dataDir = tempDir('lh-l12d3-rb-');
  const previousDir = tempDir('lh-l12d3-prev-');
  const live = path.join(dataDir, 'layerholm.db');
  fs.copyFileSync(FIXTURE, live);
  const db = new DatabaseSync(live);
  beforeUpdate(db);
  assert.ok(await beforeUpdateTryEncrypted(db, path.join(dataDir, 'backups'), () => '2026-12-15', 'V-alt', { names: true }));
  namesMigrate(db);
  db.exec("INSERT INTO invoices (id, no, type, date, total, data) VALUES (5, '2026-005', 'invoice', '2026-12-15', 50, '{\"lines\":[]}')");
  db.exec("INSERT INTO invoice_numbers_issued (no) VALUES ('2026-005')");
  db.exec("INSERT INTO payments (invoice_id, date, amount) VALUES (5, '2026-12-15', 50)");
  // guest invited after the update (account in the app and its gateway row)
  db.exec("INSERT INTO users (id, name, pass, role) VALUES (901, 'Ida New', 'x', 'guest')");
  db.exec("INSERT INTO gateway_guests (user_id, invitation_until, account_created_at) VALUES (901, 0, 'x')");
  db.close();
  return { dataDir, previousDir, live };
}

/**
 * Rows of a query on a database file.
 * @param {string} file database
 * @param {string} sql SELECT
 * @returns {any[]}
 */
function rows(file, sql) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}

test('f12d3-2: invoice, payment and number issued after the update are still there after the way back and after restoring the way-back copy', async () => {
  const { dataDir, previousDir, live } = await updatedWithInvoice();
  const r = await rollbackRun({ dataDir, previousDir, log: quiet });
  assert.equal(rows(live, "SELECT no FROM invoices WHERE no = '2026-005'").length, 1, 'invoice in the old version');
  assert.equal(rows(live, "SELECT no FROM rechnungsnummern_vergeben WHERE no = '2026-005'").length, 1, 'number stays blocked in the old version');
  assert.equal(rows(live, 'SELECT amount FROM payments WHERE invoice_id = 5').length, 1, 'payment too');
  // later: new version again, way-back copy restored (the documented way)
  const db = new DatabaseSync(live);
  namesMigrate(db);
  /**
   * One transaction around fn.
   * @param {() => void} fn work
   * @returns {void}
   */
  function transaction(fn) { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } }
  createTrash({ db, HttpError, transaction }).restoreBackup(/** @type {string} */ (r.asideFile));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM invoices WHERE no = '2026-005'").get()?.n, 1, 'invoice after restoring the way-back copy');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM invoice_numbers_issued WHERE no = '2026-005'").get()?.n, 1);
  db.close();
});

test('f12d3-11, k12d3-2: a guest account invited after the update stays known to the app after the way back', async () => {
  const { dataDir, previousDir, live } = await updatedWithInvoice();
  const before = rows(live, "SELECT name FROM users WHERE role = 'guest'").length;
  await rollbackRun({ dataDir, previousDir, log: quiet });
  assert.deepEqual(rows(live, 'SELECT name FROM users WHERE id = 901').map((r) => r.name), ['Ida New'], 'account is in the old version');
  assert.equal(rows(live, 'SELECT user_id FROM pforte_gaeste WHERE user_id = 901').length, 1, 'with its Pforte row (old table name)');
  assert.equal(rows(live, "SELECT name FROM users WHERE role = 'gast'").length, before, 'guests from before the update are not duplicated');
});

// ---- k12d3-1 / k12d3-7 / f12d3-2 / f12d3-3: texts and installer ----
const ROOT = path.join(import.meta.dirname, '..', '..');
/**
 * Text of a file in the repository.
 * @param {string} rel path in the repository
 * @returns {string} content
 */
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

test('the deletion command the way back prints removes only the old saved states', () => {
  const data = tempDir('lh-l12-days-').replace(/\\/g, '/');
  const printed = read('layerholm/install.sh').split('\n').find((l) => l.includes('-mtime +90 -delete')) || '';
  // the data folder of an installation has no spaces (/var/lib/layerholm); "." stands for it, the temp folder may have some
  const command = spawnSync('bash', ['-c', `DATA_DIR=.\n${printed.trim()}`], { timeout: 60000, encoding: 'utf8' }).stdout;
  const old = ['vorher-update-a.db', 'vorher-rueckweg-b.db', 'layerholm-old.db'];
  const fresh = ['vorher-update-c.db', 'vorher-rueckweg-d.db'];
  fs.mkdirSync(`${data}/backups`);
  const past = new Date(Date.now() - 100 * 86400000);
  for (const f of [...old, ...fresh]) fs.writeFileSync(`${data}/backups/${f}`, 'x');
  for (const f of old) fs.utimesSync(`${data}/backups/${f}`, past, past);
  const r = spawnSync('bash', ['-c', command], { cwd: data, timeout: 60000, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(`${data}/backups`).sort(), ['layerholm-old.db', ...fresh].sort());
});

// source guard: notices and documentation about deleting by hand; the PowerShell and Inno texts appear only during a real Windows way back
test('k12d3-1: the way-back texts name the manual deletion of vorher-update/vorher-rueckweg after 90 days', () => {
  assert.match(read('tools/windows/rollback-windows.ps1'), /nach 90 Tagen von Hand/);
  assert.match(read('tools/windows/layerholm.iss'), /nach 90 Tagen von Hand/);
  assert.match(read('layerholm/INSTALLATION.md'), /Löschfrist von Hand/);
  assert.match(read('docs/legal/PROCESSING-RECORD.md'), /läuft nur, solange die neue Fassung läuft/);
  assert.match(read('layerholm/lib/db/names-rollback.js'), /bleiben erhalten/);
});

// source guard: uninstall entries of the Inno setup (no compiler here) and the processing record
test('k12d3-7: the Windows uninstaller deletes the .xml.vor-rueckweg copies, the register names the new spelling', () => {
  const iss = read('tools/windows/layerholm.iss');
  assert.match(iss, /Name: "\{app\}\\layerholm-service\.xml\.before-rollback"/);
  assert.match(iss, /Name: "\{app\}\\layerholm-gateway-service\.xml\.vor-rueckweg"/);
  assert.match(read('docs/legal/PROCESSING-RECORD.md'), /layerholm-service\.xml\.before-rollback/);
});

// source guard: promises in the booklet and no real-looking example address in texts
test('f12d3-2, f12d3-3: the booklets promise receipts stay after the way back and give no real-looking AI address', () => {
  assert.match(read('docs/setup.md'), /Rechnungen, Zahlungen, Mahnungen, Rechnungsnummern und seit dem Update eingeladene Gast-Konten bleiben/);
  assert.doesNotMatch(read('docs/setup.md'), /192\.168\.1\.10/);
  assert.doesNotMatch(read('layerholm/public/mail.js'), /192\.168\.1\.10/);
});

test('n12d3-2: a receipt of a project or customer that is gone after the way back loses the link, keeps its data, and the id is not reused for it', async () => {
  const { dataDir, previousDir, live } = await updatedWithInvoice();
  const db = new DatabaseSync(live);
  const seqBefore = db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM projects").get()?.m;
  const pid = Number(seqBefore) + 7, cid = 9000;
  db.exec(`INSERT INTO projects (id, name) VALUES (${pid}, 'Neu nach Update')`);
  db.exec(`INSERT INTO customers (id, name) VALUES (${cid}, 'Neu nach Update')`);
  db.exec(`UPDATE invoices SET project_id = ${pid}, customer_id = ${cid} WHERE id = 5`);
  db.close();
  const r = await rollbackRun({ dataDir, previousDir, log: quiet });
  assert.ok(r.done);
  const inv = rows(live, 'SELECT project_id, customer_id, no, data FROM invoices WHERE id = 5')[0];
  assert.equal(inv.project_id, null, 'project link cleared');
  assert.equal(inv.customer_id, null, 'customer link cleared');
  assert.equal(inv.no, '2026-005'); assert.ok(inv.data, 'data stays');
  // a new project in the old version may take any id: no receipt claims it
  assert.equal(rows(live, 'SELECT id FROM invoices WHERE project_id IS NOT NULL AND project_id NOT IN (SELECT id FROM projects)').length, 0, 'no dangling project link');
  assert.equal(rows(live, 'SELECT id FROM invoices WHERE customer_id IS NOT NULL AND customer_id NOT IN (SELECT id FROM customers)').length, 0, 'no dangling customer link');
});

test('n12d3-2: a receipt whose project exists in the restored state keeps the link', async () => {
  const keep = 777; // in the database before the update, so the restored state has it
  const { dataDir, previousDir, live } = await updatedWithInvoice((old) => old.exec(`INSERT INTO projects (id, name) VALUES (${keep}, 'Kept')`));
  const db = new DatabaseSync(live);
  db.exec(`UPDATE invoices SET project_id = ${keep} WHERE id = 5`);
  db.close();
  await rollbackRun({ dataDir, previousDir, log: quiet });
  assert.equal(rows(live, 'SELECT project_id FROM invoices WHERE id = 5')[0].project_id, keep);
});
