// Sample data to try things out, and to tidy up again.
// - Import: creates invented spools, prints, projects, customers, costs, small parts and shopping lists through the normal interface
//   (same checks as in the app). No printer connection, no messages, nothing leaves the system.
//   The app remembers which rows were created (table demo_rows), and also which settings changed.
// - Remove: deletes exactly these rows (and entries that only hang on them) and resets the settings,
//   unless you changed them yourself since. Your own entries stay.
// - Reset everything: deletes all data; accounts stay, settings optionally. The app creates a backup first.
//   Optionally factory state: accounts, printers and settings too. Setup then starts from scratch.
import { errorText, plural, round2 } from '../util/util.js';
import { settingRawSet, settingDelete } from './setting-save.js';
import { keyOutDatabase } from './package-info.js';
import { ownTestInvoices } from '../billing/test-data.js';
import { stampTrash, sampleIds, hasTable, SAMPLE_PREFIX } from '../db/sample-marks.js';
import { seedSample } from './demo-seed.js';
import fs from 'node:fs';
import path from 'node:path';
import { cutText } from '../../shared/cut-text.js';

// never counted: accounts, sessions, settings, log, the own bookkeeping
const NEVER = new Set(['users', 'sessions', 'passkeys', 'settings', 'demo_rows', 'demo_meta', 'app_log']);
// Reset everything with `Einstellungen behalten` (keep settings): devices and setup stay (printers with access, AMS, plates,
// maintenance plan, library folder, sensors, invoice logo, power meter reading)
const SETUP = new Set(['maint_tasks', 'loc_sensors', 'invoice_logos']);
// always stays: the devices themselves and the library (their files lie on the disk anyway)
const HARDWARE = new Set(['printers', 'plates', 'ams_units', 'lib_sources', 'models', 'power_meter']);
// Number ranges that reset everything never lowers (autoincrement of these tables and the counters in the settings)
const NUMBER_RANGE_TABLES = ['customers', 'invoices', 'payments', 'dunnings', 'wishes'];
/** stays on reset everything and `Beispieldaten entfernen` (remove sample data) always (only the factory state starts anew) */
const ASSIGNED_NUMBERS = 'invoice_numbers_issued';
const COUNTER_SETTINGS = "key LIKE 'invoice_seq_%' OR key = 'customer_seq' OR key = 'installation_id'";
// Tables the background writes to (printer polling, sensors, notifications, power measurement …): rows that
// arise there by chance during the import are not sample data and must not be removed along with it
const BACKGROUND = new Set([...HARDWARE, 'alert_state', 'printer_jobs', 'power_log', 'power_price_log', 'notify_queue', 'job_events', 'scale_log',
  'humidity_log', 'api_keys', 'webhooks',
  'auth_assistant_clients', 'auth_assistant_grants', 'auth_assistant_spent', 'trash', 'ai_jobs', 'label_prints', 'printfile_archived', 'power_log_rev',
  // the sample data issues no invoice: one that appears during the import is a person's (lib/db/sample-marks.js)
  'invoices', 'payments', 'dunnings']);
// Column → table it points to (for entries that hang on removed rows)
const REF = { printer_id: 'printers', spool_id: 'spools', print_id: 'prints', project_id: 'projects', customer_id: 'customers', invoice_id: 'invoices',
  group_id: 'shop_groups', location_id: 'locations', part_id: 'parts', parent_id: 'locations', ams_unit_id: 'ams_units', pinned_printer_id: 'printers',
  product_id: 'products', variant_id: 'product_variants', planned_id: 'planned_prints', job_id: 'printer_jobs', wish_id: 'wishes' };
/** Error texts of single calls during the import are shortened to this length */
const FAIL_TEXT_MAX = 120;

// ---------- Sample data ----------
/** Own rolls in a sample unit go back to where they lay before. @param {any} db @param {number[]} unitIds removed sample units */
function unloadSampleUnits(db, unitIds) {
  if (!unitIds.length) return;
  const among = `(${unitIds.map(() => '?').join(',')})`;
  // the way of the own rolls forgets the sample units: first the steps into them, then the step out that the change below writes
  db.prepare(`DELETE FROM spool_moves WHERE EXISTS (SELECT 1 FROM ams_units u WHERE u.id IN ${among}
    AND (spool_moves.location = u.name OR spool_moves.location LIKE u.name || ' · Fach %'))`).run(...unitIds);
  const last = Number(db.prepare('SELECT MAX(id) AS n FROM spool_moves').get().n || 0);
  db.prepare(`UPDATE spools SET location = prev_location, prev_location = NULL, ams_unit_id = NULL, ams_slot = NULL WHERE ams_unit_id IN ${among}`).run(...unitIds);
  db.prepare('DELETE FROM spool_moves WHERE id > ?').run(last);
}
/** Did the user add a variant of their own to this sample product? Then it stays. @param {any} db @param {number} id @param {number[]} samples */
const hasOwnVariant = (db, id, samples) => db.prepare('SELECT id FROM product_variants WHERE product_id = ?').all(id).some((v) => !samples.includes(Number(v.id)));
/** A reset removes the sample devices even where the user's devices stay. @param {any} db */
function dropSampleDevices(db) {
  for (const table of ['printers', 'ams_units']) {
    const ids = [...sampleIds(db, table)];
    if (ids.length) db.prepare(`DELETE FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
  }
}
/**
 * The own interface as the sample data calls it: errors of single calls are collected, not thrown.
 * @param {Function} call
 * @param {any} me
 * @param {string[]} fails
 * @returns {import('./demo-seed.js').DemoApi}
 */
const sampleApi = (call, me, fails) => async (method, path, body) => {
  const result = await call(me, method, path, body);
  if (result.status < 400) return result.body;
  fails.push(`${method} ${path}: ${result.status} ${cutText(String(result.body && result.body.error || ''), FAIL_TEXT_MAX)}`);
  return null;
};
/**
 * What the sample data needs from the running app: sliced files into the queue and out again, printer connections anew.
 * @param {any} core
 * @returns {{ queueFile: import('./demo-seed.js').SeedContext['queueFile'], dropQueueFiles: (files: string[]) => void, syncPrinters: () => void }}
 */
function runningParts(core) {
  return {
    /** Put a generated file into the queue. */
    queueFile: (buf, name, opts) => {
      const tmp = path.join(core.queueFolder, `.demo-${process.pid}-${name}`);
      fs.writeFileSync(tmp, buf);
      try { return core.queueAddFile(tmp, name, { ...opts, move: true }); } finally { fs.rmSync(tmp, { force: true }); }
    },
    /** Delete stored files of removed queue entries. */
    dropQueueFiles: (files) => { for (const file of files) fs.rmSync(path.join(core.queueFolder, path.basename(file)), { force: true }); },
    /** Start and end printer connections as the list now says. */
    syncPrinters: () => core.syncPrinters(),
  };
}
/**
 * Remove sample data. Helpers: remembered rows per table, delete rows together with references, reset settings,
 * feature switches and invoice counters. Creates nothing (no tables, no timers).
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db Database
 * @param {<T>(fn: () => T) => T} deps.transaction Run a function in a transaction
 * @param {() => string[]} deps.tables own tables (without NEVER)
 * @param {(table: string) => boolean} deps.has is there the table?
 * @returns {{ removeRows: (byTable: Record<string, any[]>) => number, demoRowsByTable: (rows: any[]) => Record<string, any[]>,
 *   revertSettings: Function, revertFeatureSwitches: Function, resetInvoiceCounters: (current: Record<string, string>) => void }}
 */
function createDemoRemove({ db, transaction, tables, has }) {
  /**
   * References to removed rows: required field → delete the entry (e.g. usage of a sample spool), otherwise clear the field.
   * @param {Record<string, any[]>} byTable removed rowids per table
   * @returns {number} additionally deleted rows
   */
  function clearReferences(byTable) {
    let removed = 0;
    for (const table of tables()) {
      for (const col of db.prepare(`PRAGMA table_info("${table}")`).all()) removed += clearColumnReferences(table, col, byTable);
    }
    return removed;
  }
  /**
   * One column: delete references to removed rows (required field) or clear them.
   * @param {string} table
   * @param {any} col column from PRAGMA table_info
   * @param {Record<string, any[]>} byTable
   * @returns {number} deleted rows
   */
  function clearColumnReferences(table, col, byTable) {
    const target = REF[col.name];
    if (!target || !byTable[target] || !byTable[target].length) return 0;
    // a table does not point to itself, except storage locations (`liegt in`)
    if (col.name === 'parent_id' ? table !== 'locations' : target === table) return 0;
    const ids = byTable[target];
    const placeholders = ids.map(() => '?').join(',');
    if (col.notnull) return Number(db.prepare(`DELETE FROM "${table}" WHERE "${col.name}" IN (${placeholders})`).run(...ids).changes);
    db.prepare(`UPDATE "${table}" SET "${col.name}" = NULL WHERE "${col.name}" IN (${placeholders})`).run(...ids);
    return 0;
  }

  /**
   * Own prints with a sample roll keep only the share of their own rolls: the position goes, grams and costs follow.
   * The failure markup keeps its old percentage, the other costs stay as booked.
   * @param {number[]} spoolIds removed sample rolls
   * @returns {void}
   */
  function dropSampleShares(spoolIds) {
    if (!spoolIds.length || !has('print_items')) return;
    const marks = spoolIds.map(() => '?').join(',');
    const shares = db.prepare(`SELECT print_id, SUM(grams) AS g, SUM(cost) AS c FROM print_items WHERE spool_id IN (${marks}) GROUP BY print_id`).all(...spoolIds);
    db.prepare(`DELETE FROM print_items WHERE spool_id IN (${marks})`).run(...spoolIds);
    for (const share of shares) lessMaterial(share);
  }
  /** Take removed grams and material cost off one print. @param {any} share print_id, g, c @returns {void} */
  function lessMaterial({ print_id: id, g, c }) {
    const p = db.prepare('SELECT grams, cost_material, cost_markup, cost_total FROM prints WHERE id = ?').get(id);
    if (!p) return;
    const before = p.cost_total - p.cost_markup, after = Math.max(0, before - c);
    const markup = before > 0 ? round2((p.cost_markup * after) / before) : 0;
    db.prepare('UPDATE prints SET grams = ?, cost_material = ?, cost_markup = ?, cost_total = ? WHERE id = ?').run(round2(Math.max(0, p.grams - g)),
      round2(Math.max(0, p.cost_material - c)), markup, round2(after + markup), id);
  }

  /**
   * Delete remembered rows and everything that hangs on them.
   * @param {Record<string, any[]>} byTable
   * @returns {number} deleted rows
   */
  function removeRows(byTable) {
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      return transaction(() => {
        let removed = 0;
        unloadSampleUnits(db, byTable.ams_units || []); // while their names are still there
        for (const [table, ids] of Object.entries(byTable)) {
          if (!has(table)) continue;
          const deleteRow = db.prepare(`DELETE FROM "${table}" WHERE rowid = ?`);
          for (const id of ids) removed += Number(deleteRow.run(id).changes);
        }
        dropSampleShares(byTable.spools || []); // after the sample prints are gone: only own prints are left
        return removed + clearReferences(byTable);
      });
    } finally { db.exec('PRAGMA foreign_keys = ON'); }
  }

  /**
   * Remembered rows per table. Invoices for sample projects (issued while trying things out) belong to them (decision 01.12.),
   * but their numbers stay blocked (invoice_numbers_issued, lib/billing/invoice.js). An invoice to a sample customer without a
   * sample project is real, however (the customer kept being used): it stays, and the customer with it.
   * @param {any[]} rows Rows of the memory list (tbl, rid)
   * @returns {Record<string, any[]>}
   */
  function demoRowsByTable(rows) {
    const byTable = /** @type {Record<string, any[]>} */ ({});
    for (const r of rows) (byTable[r.tbl] ||= []).push(r.rid);
    if (byTable.products) byTable.products = byTable.products.filter((id) => !hasOwnVariant(db, id, byTable.product_variants || []));
    if (!has('invoices')) return byTable;
    const projectIds = new Set(byTable.projects || []);
    const invoices = db.prepare('SELECT id, project_id, customer_id FROM invoices').all();
    const demoInvoices = new Set([...(byTable.invoices || []), ...invoices.filter((i) => projectIds.has(i.project_id)).map((i) => i.id)]);
    const customersStillBilled = new Set(invoices.filter((i) => !demoInvoices.has(i.id)).map((i) => i.customer_id));
    byTable.invoices = [...demoInvoices];
    if (byTable.customers) byTable.customers = byTable.customers.filter((id) => !customersStillBilled.has(id));
    return byTable;
  }

  /**
   * Reset settings if they are still as the sample data set them.
   * @param {Record<string, { before: string|null, after: string|null }>} changedSettings
   * @param {Record<string, string>} current
   * @returns {number} reset
   */
  function revertSettings(changedSettings, current) {
    let reverted = 0;
    for (const [k, v] of Object.entries(changedSettings)) {
      if (current[k] !== (v.after ?? undefined)) continue;
      if (v.before === null) settingDelete(db, k);
      else db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(v.before, k);
      reverted++;
    }
    return reverted;
  }

  /**
   * Features that the sample data switched on, back to their initial state. If the setting `ui`
   * has changed since, only these switches (otherwise revertSettings has already reset `ui` as a whole).
   * @param {{ before: string|null, after: string|null }|undefined} ui remembered change of `ui`
   * @param {Record<string, string>} current
   * @returns {void}
   */
  function revertFeatureSwitches(ui, current) {
    if (!ui || current.ui === ui.after) return;
    try {
      const before = JSON.parse(ui.before || '{}'), after = JSON.parse(ui.after || '{}'), now = JSON.parse(current.ui || '{}');
      const beforeFeatures = before.features || {}, afterFeatures = after.features || {}, nowFeatures = now.features || {};
      const switchedOnByDemo = Object.keys(afterFeatures).filter((k) => !(k in beforeFeatures) && nowFeatures[k] === afterFeatures[k]);
      for (const k of switchedOnByDemo) delete nowFeatures[k];
      db.prepare("UPDATE settings SET value = ? WHERE key = 'ui'").run(JSON.stringify({ ...now, features: nowFeatures }));
    } catch { /* setting `ui` unreadable: better change nothing */ }
  }

  /**
   * Invoice numbers: counters per year stay at the state before removal, never back, even if undoing the
   * settings would have deleted them. A number is thus never issued twice (decision 01.12., F8-1).
   * @param {Record<string, string>} current settings before undoing
   * @returns {void}
   */
  function resetInvoiceCounters(current) {
    for (const k of Object.keys(current).filter((x) => /^invoice_seq_\d{4}$/.test(x))) {
      settingRawSet(db, k, current[k]);
    }
  }

  return { removeRows, demoRowsByTable, revertSettings, revertFeatureSwitches, resetInvoiceCounters };
}

/**
 * Settings are deleted too (factory state or `Einstellungen behalten` off): that would silently drop the backup encryption as well, and the next
 * packages would be in plain text. Only after explicit confirmation (audit run 10 D2, a2bd2-4).
 * @param {import('./types.js').Db} db
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @param {boolean} factory factory state
 * @param {any} body form data (keep_settings, encryption_off)
 * @returns {boolean} factory
 */
function encryptionNotStill(db, HttpError, factory, body) {
  if (!(factory || body.keep_settings === false) || body.encryption_off === true || !keyOutDatabase(db)) return factory;
  throw new HttpError(409, 'Die Verschlüsselung der Sicherungen ist eingeschaltet. Wenn die Einstellungen mitgelöscht werden, wird sie ausgeschaltet. '
    + 'Danach entstehen alle Sicherungen unverschlüsselt (Kundendaten und Passwort-Hashes im Klartext). Setze zum Weitermachen den Haken '
    + '„Verschlüsselung der Sicherungen ausschalten“ oder wähle „Einstellungen behalten“.');
}
/**
 * May data be imported? No, if sample data already exists; with own entries only after explicit confirmation (body.mixed).
 * @param {{ active: boolean, own: Record<string, number> }} state State of the sample data
 * @param {{ mixed?: boolean }} body form data
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function seedGuard(state, body, HttpError) {
  if (state.active) throw new HttpError(409, 'Beispieldaten sind schon eingespielt. Entferne sie zuerst');
  const own = Object.values(state.own).reduce((a, n) => a + n, 0);
  if (own && body.mixed !== true) {
    throw Object.assign(new HttpError(409, `Du hast schon ${plural(own, '1 eigenen Eintrag', `${own} eigene Einträge`)}. `
      + 'Die Beispiele würden sich dazwischen mischen. Bestätige das, wenn du es trotzdem willst'), { reason: 'own_entries' });
  }
}
/**
 * Remember rows of a table as sample data right away (printers and the like belong to the background tables, maxIds does not see them).
 * @param {import("./types.js").Db} db
 * @param {string} table
 * @param {unknown[]} ids
 * @returns {void}
 */
function rememberRows(db, table, ids) {
  for (const id of ids) db.prepare('INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES (?, ?)').run(table, Number(id));
}
/** Rows of the sample queue entries and the files they hold, without files another entry still uses. @param {any} db @returns {string[]} */
function sampleQueueFiles(db) {
  const samples = sampleIds(db, 'planned_prints');
  const rows = /** @type {any[]} */ (samples.size ? db.prepare('SELECT id, file FROM planned_prints WHERE file IS NOT NULL').all() : []);
  const kept = new Set(rows.filter((r) => !samples.has(r.id)).map((r) => r.file));
  return [...new Set(rows.filter((r) => samples.has(r.id) && !kept.has(r.file)).map((r) => String(r.file)))];
}
/** Drop the entries of a stored map (keys start with an id) whose row is gone. @param {any} db @param {string} key @param {string} table */
function pruneStored(db, key, table) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return;
  const ids = new Set(db.prepare(`SELECT id FROM ${table}`).all().map((r) => Number(r.id)));
  const left = Object.fromEntries(Object.entries(JSON.parse(row.value) || {}).filter(([k]) => ids.has(parseInt(k, 10))));
  if (Object.keys(left).length) settingRawSet(db, key, JSON.stringify(left));
  else settingDelete(db, key);
}
/** What the sample data leaves in places without an own row: document numbers and notes on its printers and units. @param {any} db */
function dropSampleLeftovers(db) {
  if (hasTable(db, 'invoice_numbers_issued')) {
    db.prepare('DELETE FROM invoice_numbers_issued WHERE no LIKE ? AND no NOT IN (SELECT no FROM invoices)').run(`${SAMPLE_PREFIX}%`);
  }
  // what is noted per printer or per slot of a unit: entries of rows that are gone go too
  pruneStored(db, 'next_print_state', 'printers');
  pruneStored(db, 'ams_hand', 'ams_units');
}
/**
 * Badge marks set while the sample data was there and not earned with own entries (the badges page marks those again).
 * @param {any} db
 * @param {string} [since] time the sample data came in
 */
function dropSampleBadgeMarks(db, since) {
  db.prepare("DELETE FROM alert_state WHERE key LIKE 'badge:%' AND value >= ? AND value NOT LIKE '% own'").run(since || '');
}
/**
 * Sample rows still there. Remembered rows that are gone meanwhile („Richtig starten“ deletes the sample customers) do not count.
 * @param {import('./types.js').Db} db
 * @param {(table: string) => boolean} has is there the table?
 * @returns {number}
 */
function existingDemoRows(db, has) {
  const tables = db.prepare('SELECT DISTINCT tbl FROM demo_rows').all().map((r) => String(r.tbl)).filter(has);
  return tables.reduce((n, tbl) => n + Number(db.prepare(`SELECT COUNT(*) AS n FROM "${tbl}" WHERE rowid IN (SELECT rid FROM demo_rows WHERE tbl = ?)`).get(tbl)?.n), 0);
}
/**
 * Import and remove sample data, and reset everything.
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {Function} deps.send
 * @param {Function} deps.readBody
 * @param {<T>(fn: () => T) => T} deps.transaction
 * @param {(me: any, method: string, path: string, body?: any) => Promise<any>} deps.call internal call of the own interface (as the signed-in user)
 * @param {(userId: number, password: string) => Promise<boolean>} deps.checkPassword
 * @param {() => Promise<any>} deps.makeBackup
 * @param {() => void} [deps.afterReset] after the reset (e.g. empty caches)
 * @param {object} deps.core queue and printer connections of the running app (see runningParts)
 * @returns {Record<string, Function>} Routes and helpers (see the return at the end)
 */
export function createDemo({ db, HttpError, send, readBody, transaction, call, checkPassword, makeBackup, afterReset, core }) {
  const { queueFile, dropQueueFiles, syncPrinters } = runningParts(core);
  db.exec(`CREATE TABLE IF NOT EXISTS demo_rows (tbl TEXT NOT NULL, rid INTEGER NOT NULL, PRIMARY KEY (tbl, rid));
    CREATE TABLE IF NOT EXISTS demo_meta (key TEXT PRIMARY KEY, value TEXT)`);
  /** All own tables (without NEVER, plain names only). @returns {string[]} table names */
  const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name)
    .filter((t) => !NEVER.has(t) && /^\w+$/.test(t));
  /** Highest rowid per table (without background tables), to detect new rows. @returns {Record<string, number>} */
  const maxIds = () => Object.fromEntries(tables().filter((t) => !BACKGROUND.has(t))
    .map((t) => [t, Number(db.prepare(`SELECT COALESCE(MAX(rowid), 0) AS m FROM "${t}"`).get().m)]));
  /** All settings raw (key → JSON text). @returns {Record<string, string>} */
  const settingsMap = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  /** Read a remembered value from demo_meta. @type {(key: string) => any} */
  const meta = (key) => {
    const row = db.prepare('SELECT value FROM demo_meta WHERE key = ?').get(key);
    try { return row ? JSON.parse(row.value) : null; } catch { return null; }
  };
  /** Remember a value in demo_meta. @type {(key: string, value: any) => any} */
  const setMeta = (key, value) => db.prepare('INSERT INTO demo_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
  /** Count the rows of a table. @type {(table: string) => number} */
  const count = (table) => Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n);
  /** Is there the table? @type {(table: string) => boolean} */
  const has = (table) => tables().includes(table);
  /** Note rows as sample data at once. @param {string} table @param {unknown[]} ids @returns {void} */
  const remember = (table, ids) => rememberRows(db, table, ids);
  let busy = false;

  /** State: sample data imported? How many own entries are there? @returns {object} status for the UI */
  function status() {
    const info = meta('info');
    const demoRowCount = Number(db.prepare('SELECT COUNT(*) AS n FROM demo_rows').get()?.n), rows = existingDemoRows(db, has);
  /** Own (not sample) rows of a table. @type {(table: string) => number} */
    const own = (table) => (has(table) ? Number(db.prepare(`SELECT COUNT(*) AS n FROM "${table}"
      WHERE rowid NOT IN (SELECT rid FROM demo_rows WHERE tbl = ?)${table === 'invoices' ? ` AND no NOT LIKE '${SAMPLE_PREFIX}%'` : ''}`).get(table).n) : 0);
    return { active: demoRowCount > 0, at: info && info.at, rows,
      own: { spools: own('spools'), prints: own('prints'), projects: own('projects'), customers: own('customers'), wishes: own('wishes') },
      own_invoices: own('invoices') - ownTestInvoices(db), encryption: !!keyOutDatabase(db), demo_invoices: has('invoices') ? count('invoices') - own('invoices') : 0 };
  }

  // ---------- Restore ----------
  /**
   * Create sample data through the own interface; errors of single calls are collected, not aborted.
   * @param {any} me
   * @returns {Promise<object>}
   */
  async function seed(me) {
    const fails = [];
    const api = sampleApi(call, me, fails);
    return { ...(await seedSample({ api, db, remember, queueFile, syncPrinters })), fails };
  }

  /**
   * Remember newly created rows and changed settings (for `Entfernen`).
   * @param {any} me
   * @param {Record<string, number>} before
   * @param {Record<string, number>} after highest rowid per table before/after
   * @param {Record<string, string>} setBefore
   * @param {Record<string, string>} setAfter settings before/after
   * @returns {void}
   */
  function recordDemoRows(me, before, after, setBefore, setAfter) {
    const insert = db.prepare('INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES (?, ?)');
    for (const [table, maxId] of Object.entries(after)) {
      if (maxId <= (before[table] || 0)) continue;
      for (const row of db.prepare(`SELECT rowid AS r FROM "${table}" WHERE rowid > ?`).all(before[table] || 0)) insert.run(table, row.r);
    }
    const changed = {};
    for (const k of new Set([...Object.keys(setBefore), ...Object.keys(setAfter)])) {
      if (setBefore[k] !== setAfter[k]) changed[k] = { before: setBefore[k] ?? null, after: setAfter[k] ?? null };
    }
    setMeta('info', { at: new Date().toISOString(), by: me.name, settings: changed });
  }

  /** Import and record what is created (only once at a time, only if none exist yet). @param {any} me @returns {Promise<object>} */
  async function seedTracked(me, body = {}) {
    if (busy) throw new HttpError(409, 'Läuft schon');
    seedGuard(status(), body, HttpError);
    busy = true;
    const before = maxIds(), setBefore = settingsMap();
    try {
      const result = await seed(me);
      const after = maxIds(), setAfter = settingsMap();
      transaction(() => recordDemoRows(me, before, after, setBefore, setAfter));
      return { ok: true, ...result, rows: status().rows };
    } finally { busy = false; }
  }

  // ---------- Remove (helpers in createDemoRemove) ----------
  const { removeRows, demoRowsByTable, revertSettings, revertFeatureSwitches, resetInvoiceCounters } = createDemoRemove({ db, transaction, tables, has });

  /** Remove exactly the imported sample data again. @returns {{ ok: boolean, removed: number, settings_reverted: number }} */
  function remove() {
    if (busy) throw new HttpError(409, 'Läuft gerade');
    const rows = db.prepare('SELECT tbl, rid FROM demo_rows').all();
    if (!rows.length) throw new HttpError(400, 'Es sind keine Beispieldaten eingespielt');
    const byTable = demoRowsByTable(rows);
    const info = meta('info') || {};
    const files = sampleQueueFiles(db);
    stampTrash(db); const removed = removeRows(byTable); // an entry in the trash stays sample data when it comes back
    const current = settingsMap();
    let reverted = 0;
    transaction(() => {
      reverted = revertSettings(info.settings || {}, current);
      revertFeatureSwitches(info.settings && info.settings.ui, current);
      resetInvoiceCounters(current); dropSampleBadgeMarks(db, info.at);
      dropSampleLeftovers(db);
      db.exec('DELETE FROM demo_rows; DELETE FROM demo_meta');
    });
    dropQueueFiles(files);
    syncPrinters(); // the sample printers are gone: end their stand-in connections
    return { ok: true, removed, settings_reverted: reverted };
  }

  // ---------- Reset everything ----------
  /**
   * Check the reset-everything request: password, confirmation word, tick for own invoices and accounts.
   * @param {any} me
   * @param {any} body form data
   * @returns {boolean} true = factory state (also delete accounts)
   */
  function checkResetRequest(me, body) {
    if (busy) throw new HttpError(409, 'Läuft gerade');
    if (String(body.confirm || '').trim().toUpperCase() !== 'ZURÜCKSETZEN') throw new HttpError(400, 'Zur Bestätigung ZURÜCKSETZEN eintippen');
    const state = status();
    // real invoices: retention duty (usually 8 years), only with an explicit tick
    if (state.own_invoices && !body.delete_invoices) {
      throw new HttpError(409, `Es gibt ${state.own_invoices} eigene Rechnung(en). Rechnungen musst du in der Regel 8 Jahre aufbewahren. `
        + 'Setze zum Löschen den Haken „Rechnungen auch löschen“ (die Sicherung vorher enthält sie).');
    }
    // factory state: accounts, printers and all settings gone too, then setup starts over
    const factory = !!body.delete_accounts;
    if (factory && String(body.confirm_accounts || '').trim().toUpperCase() !== 'KONTEN LÖSCHEN') {
      throw new HttpError(400, 'Zum Löschen der Konten zusätzlich KONTEN LÖSCHEN eintippen');
    }
    return encryptionNotStill(db, HttpError, factory, body);
  }

  /**
   * Empty tables (call within a transaction).
   * @param {boolean} factory factory state: also accounts, devices, settings
   * @param {boolean} keepSettings keep settings and setup
   * @returns {void}
   */
  function wipeData(factory, keepSettings) {
    dropSampleDevices(db); // samples are no devices: they go even where devices stay
    for (const t of tables()) if (factory || (!HARDWARE.has(t) && t !== ASSIGNED_NUMBERS && !(keepSettings && SETUP.has(t)))) db.exec(`DELETE FROM "${t}"`);
    if (factory) {
      db.exec('DELETE FROM sessions; DELETE FROM passkeys; DELETE FROM users; DELETE FROM settings');
      // access from outside off: otherwise someone could create the new admin account on the way
      db.prepare("INSERT INTO settings (key, value) VALUES ('external_access', ?)").run(JSON.stringify({ enabled: false }));
    } else if (!keepSettings) db.exec(`DELETE FROM settings WHERE key <> 'external_access' AND NOT (${COUNTER_SETTINGS})`);
    // Reset number counters, except accounts, log, devices and the number ranges of customers, invoices and wishes:
    // invoice numbers must never be issued twice, and the delete list recognizes customers/wishes by their number (audit run 7, F7-2).
    // The factory state starts completely anew (new installation ID, old entries of the delete list no longer apply).
    const keptSequences = ['users', 'sessions', 'app_log', ...HARDWARE, ...NUMBER_RANGE_TABLES].map((t) => `'${t}'`).join(', ');
    try {
      db.exec(factory ? "DELETE FROM sqlite_sequence WHERE name <> 'app_log'" : `DELETE FROM sqlite_sequence WHERE name NOT IN (${keptSequences})`);
    } catch { /* without counter table */ }
    db.exec('DELETE FROM demo_rows; DELETE FROM demo_meta');
  }

  /**
   * Delete all data (backup first).
   * @param {any} me
   * @param {any} body password, confirm, keep_settings, delete_invoices, delete_accounts, confirm_accounts
   * @returns {Promise<object>} result
   */
  async function resetAll(me, body) {
    if (!await checkPassword(me.id, body.password)) throw new HttpError(403, 'Passwort stimmt nicht'); // scrypt waits; from here until busy = true there is no pause
    const factory = checkResetRequest(me, body);
    busy = true;
    try {
      const backup = await makeBackup();
      const keepSettings = !factory && body.keep_settings !== false;
      db.exec('PRAGMA foreign_keys = OFF');
      try {
        transaction(() => wipeData(factory, keepSettings));
      } finally { db.exec('PRAGMA foreign_keys = ON'); }
      try { afterReset && afterReset(); } catch (e) { console.error('Nach dem Zurücksetzen:', errorText(e)); }
      if (factory) console.log(`Werkszustand: alle Daten und Konten gelöscht (durch „${me.name}“, Sicherung ${backup})`);
      return { ok: true, backup, keep_settings: keepSettings, factory };
    } finally { busy = false; }
  }

  /**
   * Routes /api/demo/… (admin only).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts
   * @param {any} me
   * @returns {Promise<boolean>} handled?
   */
  async function handle(req, res, parts, me) {
    if (parts[0] !== 'demo') return false;
    if (!me || me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    const method = req.method, action = parts[1] || '';
    if (!action && method === 'GET') { send(res, 200, status()); return true; }
    if (action === 'seed' && method === 'POST') { send(res, 200, await seedTracked(me, await readBody(req))); return true; }
    if (action === 'remove' && method === 'POST') { send(res, 200, remove()); return true; }
    if (action === 'reset' && method === 'POST') { send(res, 200, await resetAll(me, await readBody(req))); return true; }
    throw new HttpError(404, 'Unbekannt');
  }
  return { handle, status };
}
