// Trash: deleted items are kept as a snapshot and can be brought back with the same ID.
// Also: restoring a whole backup (table by table, without a restart).
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SPOOL_G, plural, germanDecimal, formatEuro } from '../util/util.js';
import { spoolCharge, handSince, handEntryLift, unknownRestFit } from '../inventory/spool-booking.js';
import { fitIn } from './trash-conflicts.js';
import { withSpool, spoolIdsInTrash } from './trashed-spool.js';
import { stampLost } from '../inventory/spool-facts.js';
import { varietiesWrite } from '../inventory/varieties-merge.js';
import { settingRawSet, SECRET_KEY, settingDelete } from '../core/setting-save.js';
import { mustExist, mustChange } from '../http/http-error.js';
import { deviceMirror, mirroredId } from '../util/device-id.js';
import { MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { multicolorNameNow } from '../core/terms.js';
import { ASIDE_SETTING } from './names-aside.js';
import { trashEntryOld, OLD_ENTRY_TEXT } from './legacy/old-trash.js';
import { migrateRestored } from './schema.js';
import { smallPartsBack } from '../inventory/small-part-list.js';
import { relinkKindList } from '../inventory/own-kinds.js';
import { testBeforeRestore, testAfterRestore, TEST_CLEARED } from '../billing/test-data.js';
import { sampleRowsOf, markBack, marksBefore, marksAfterRestore } from './sample-marks.js';
import { noticesRead, noticesKeep } from './restore-notices.js';
import { emptyMissing, emptiedText } from './restore-missing.js';
import { reservationNotes } from '../inventory/product-tables.js';
import { recostAround } from '../inventory/product-costs.js';
import { givenAround } from '../guests/wish-given.js';
import { wishCountAgain } from '../guests/wish-counted.js';
import { reprintBack } from '../printing/reprint-withdraw.js';

const KEEP_DAYS = 30;
/**
 * Photo tables that hang on a row with ON DELETE CASCADE. They go into the trash with the parent.
 * Parent table → { photo table, column that points to the parent, column that identifies a photo }.
 */
const PHOTO_TABLES = { spools: { table: 'spool_photos', parent: 'spool_id', key: 'spool_id' }, projects: { table: 'quote_photos', parent: 'project_id', key: 'id' } };
/** Marker of a binary value inside the JSON of a trash entry (the value is Base64). */
const BLOB_KEY = '$blob';
/** Definition of a photo table, or undefined for any other table. @param {string} table @returns {{ table: string, parent: string, key: string }|undefined} */
const photoDef = (table) => Object.values(PHOTO_TABLES).find((p) => p.table === table);
/**
 * Column that identifies a row of a table: the photo key for photo tables, else id.
 * @param {string} table
 * @returns {string}
 */
const rowKey = (table) => (photoDef(table) || { key: 'id' }).key;
/**
 * Clear references to records that are gone by now.
 * @param {any} db
 * @param {string} table
 * @param {Record<string, any>} record row to insert, changed in place
 * @returns {boolean} false: the row went along with a record that is gone (ON DELETE CASCADE), there is nothing to hang it on
 */
function clearGoneReferences(db, table, record) {
  for (const key of db.prepare(`PRAGMA foreign_key_list(${table})`).all()) {
    const value = record[key.from];
    if (value === null || value === undefined || db.prepare(`SELECT 1 FROM ${key.table} WHERE ${key.to || 'id'} = ?`).get(value)) continue;
    if (key.on_delete === 'CASCADE') return false;
    record[key.from] = null;
  }
  return true;
}

/** A reservation of a finished product that is gone by now would be booked on nothing. @param {any} db @param {string} table @param {any} record */
const orphanReservation = (db, table, record) => table === 'product_moves' && record.kind === 'reserved'
  && !db.prepare('SELECT 1 FROM product_variants WHERE id = ?').get(record.variant_id);
const KIND_LABEL = {
  spools: 'Rolle', hotends: 'Hotend / Düse', expenses: 'Ausgabe', shopping: 'Einkaufszettel', locations: 'Lagerort',
  plates: 'Druckplatte', projects: 'Projekt', /** Name using the current name of the multi-color unit. @returns {string} */
  get ams_units() { return multicolorNameNow(); }, printers: 'Drucker', purchase: 'Eingebuchte Ware', print: 'Druck', incoming: 'Unterwegs',
  shop_groups: 'Einkaufs-Projekt', products: 'Produkt', product_variants: 'Produkt-Variante', markets: 'Markt', own_kinds: 'Eigene Art',
  customers: 'Kunde', overhead_contributions: 'Unkostenbeitrag', parts: 'Kleinteil',
};

// Access data stays at the current state when restoring (owner decision 30.11., audit run 6 A1-01): otherwise
// deleted accounts, old passwords and revoked API keys would apply again. Not for a move (there they come from the package).
// connected AI assistants stay like the keys: a restore must not bring back a connection that was ended since
const ACCESS_TABLES = ['users', 'passkeys', 'api_keys', 'webhooks', 'auth_assistant_clients', 'auth_assistant_grants', 'auth_assistant_spent'];
/**
 * State of the guest portal in the app (f3d3-3, f3d3-4): list of portal guests, blocks and deletions in the queue, the numbers of the requests
 * in the portal and the deletion log. It belongs with the
 * accounts (users stay current) and is newer than any backup; the portal already has the state anyway (concept 7.4). An older backup would otherwise make portal guests
 * disappear from the list although their account keeps running in the portal, and would remove the proof "one year of deletion log".
 */
const GATEWAY_TABLES = ['gateway_guests', 'gateway_block_pending', 'gateway_deletion', 'gateway_delete_pending', 'gateway_delete_times', 'gateway_wish_ref',
  'gateway_deletion_log', 'gateway_deleted', 'gateway_inquiry_open', 'gateway_reset_links'];
/** Invoices, payments, reminders: when restoring always the current state (decision 01.12.), as an older backup
 * would remove invoices issued later and leave a gap in the number range */
const RECEIPT_TABLES = ['invoices', 'payments', 'dunnings', 'invoice_logos', 'invoice_numbers_issued'];
/** Settings with keys and credentials that also stay current, plus all whose name looks like a secret (SECRET_KEY) */
const ACCESS_SETTINGS = ['scale_key', 'metrics_token', 'dl_secret', 'external_access', 'tg_token', 'ha_token', 'offsite_pass', 'shelly_cloud_key'];
/**
 * Targets and shares that a kept secret belongs to: they stay current with it, otherwise importing
 * a (tampered) package would send the current NAS password, the AI key or the mail password to a target
 * from the package, and shares (Spoolman) would arrive without the checks of the settings page (audit run 9, A9b-01).
 */
const ACCESS_TARGETS = ['offsite', 'receipt_archive', 'ai_api_url', 'ai_url', 'ai_provider', 'ha_url', 'ha_export', 'fritz_host', 'fritz_user',
  'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_pin', 'smtp_from', 'shelly_cloud_server', 'tg_chat', 'tg_group', 'ntfy_server', 'ntfy_topic',
  'spoolman_api',
  // Full backup writes to the NAS target; the marker "after move off" belongs to it, otherwise refreshing a
  // test system with a live package would switch the full backup on again, against the live NAS (audit run 9, BT9c-01)
  'complete_plan', 'nas_after_migration',
  // The address of the guest page belongs with the accounts that stay current (a11c-1)
  'gateway_guest_address',
  // Marker for the one-time removal of the former AI default address: goes with ai_url (f12d3-3)
  'ai_former_url_dropped',
  // Key of the backup packages stays current when restoring: an older backup must not silently switch off encryption (point M)
  'backup_encryption'];
/**
 * Names of all access settings currently in the database (fixed list + secret pattern).
 * @param {import('../core/types.js').Db} db
 * @returns {string[]}
 */
export const accessKey = (db) => /** @type {any[]} */ (db.prepare('SELECT key FROM settings').all()).map((r) => r.key)
  .filter((k) => ACCESS_SETTINGS.includes(k) || ACCESS_TARGETS.includes(k) || SECRET_KEY.test(k));
/**
 * Read settings (for writing back after the restore).
 * @param {import('../core/types.js').Db} db
 * @param {string[]} key
 * @returns {Array<{ key: string, value: string }>}
 */
const settingsRead = (db, key) => /** @type {any[]} */ (db.prepare(`SELECT key, value FROM settings WHERE key IN (${key.map(() => '?').join(',')})`)
  .all(...key));
/**
 * Access settings as before the restore: a key deleted in the meantime (e.g. measurements) also stays deleted.
 * @param {import('../core/types.js').Db} db
 * @param {Array<{ key: string, value: string }>} before
 * @returns {void}
 */
function accessSettingsBack(db, before) {
  const way = db.prepare('DELETE FROM settings WHERE key = ?');
  for (const k of accessKey(db)) way.run(k);
  for (const r of before) settingRawSet(db, r.key, r.value);
}
/**
 * ID of the installation after the restore: that of the backup (its own or, on a move, a foreign one); if the backup
 * had none yet (older state), the previous one. The deletion list only applies entries with this ID (lib/db/delete-list.js).
 * @param {import('../core/types.js').Db} db
 * @param {Array<{ key: string, value: string }>} before installation_id before the restore
 * @returns {void}
 */
function idKeep(db, before) {
  if (!before.length || db.prepare("SELECT 1 FROM settings WHERE key = 'installation_id'").get()) return;
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(before[0].key, before[0].value);
}
/**
 * What this installation keeps as it has it, also on a move into a new installation:
 * the list of set-aside tables (`names-rollback.js --drop-aside` drops them, so a package must not bring its own list, a12bd3-1), and the states
 * that describe what lies here and on the NAS right now (results of the last backups and checks, warnings about them). A backup holds those of
 * its own day: an old failure would come back, a package that is gone would count as existing (run 19, N2).
 */
const OWN_SETTINGS = [ASIDE_SETTING, 'offsite_status', 'complete_status', 'backup_nas_space', 'backup_check', 'receipt_archive_status',
  'backup_media', 'backup_media_skipped', 'backup_receipts_full',
  // What runs right now (lib/auth/security.js): the smoke watch holds its alarm and outages in memory, a dryer run is an outlet that is on
  'smoke_running', 'smoke_outage', 'dryer_run'];
/**
 * Put the rows of OWN_SETTINGS back as they were before the restore; a row that did not exist then is removed.
 * @param {import('../core/types.js').Db} db
 * @param {Array<{ key: string, value: string }>} before rows of OWN_SETTINGS before the restore
 * @returns {void}
 */
function ownKeep(db, before) {
  const drop = db.prepare('DELETE FROM settings WHERE key = ?');
  for (const key of OWN_SETTINGS) drop.run(key);
  for (const r of before) settingRawSet(db, r.key, r.value);
}
/** Marker: NAS copy and full backup were switched off after a move (notice in the backup overview) */
export const NAS_TO_MIGRATION = 'nas_after_migration';
/** NAS copy or full backup switched on again = acknowledged: notice gone. @param {import('../core/types.js').Db} db @returns {void} */
export const migrationConfirmed = (db) => { settingDelete(db, NAS_TO_MIGRATION); };
/**
 * After a move to another installation (ID before ≠ ID of the backup) switch off NAS copy and full backup
 * until the owner switches them on again, otherwise a test system restored from the live backup would at once overwrite
 * the live system's packages of the same name on the NAS (audit run 9, BT9b-01, owner decision).
 * @param {import('../core/types.js').Db} db
 * @param {Array<{ key: string, value: string }>} before installation_id before the restore
 * @returns {void}
 */
function nasToMigrationOut(db, before) {
  const now = settingsRead(db, ['installation_id'])[0]?.value;
  if (before.length && before[0].value === now) return;
  nasSwitchOff(db);
}
/**
 * Column restored_at: restored entries stay (hidden) in the trash until the 30 days are over (audit run 9, F9b-05).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function trashColumn(db) {
  if (!db.prepare('PRAGMA table_info(trash)').all().some((c) => c.name === 'restored_at')) db.exec('ALTER TABLE trash ADD COLUMN restored_at TEXT');
}
/**
 * After restoring a backup: restored entries whose rows are missing again (the backup was older than
 * the restore) appear in the trash again; before, they were neither in the data nor in the trash (F9b-05).
 * @param {import('../core/types.js').Db} db
 * @returns {number} Entries shown again
 */
function retrievedShow(db) {
  let n = 0;
  for (const t of /** @type {{ id: number, data: string }[]} */ (db.prepare('SELECT id, data FROM trash WHERE restored_at IS NOT NULL').all())) {
    let rows = {};
    try { rows = JSON.parse(t.data).rows || {}; } catch { continue; } // broken: leave hidden
    const missing = Object.entries(rows).some(([table, lines]) => /^\w+$/.test(table) && Array.isArray(lines) && lines.some((z) => z && z.id != null
      && db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) && !db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(z.id)));
    if (missing) { db.prepare('UPDATE trash SET restored_at = NULL WHERE id = ?').run(t.id); n++; }
  }
  return n;
}
/**
 * After the import: if the backup comes from another machine (device ID, lib/util/device-id.js; unlike
 * installation_id it does not travel along), switch off NAS copy and full backup, even if accounts stay (audit run 9, BT9b-01/BT9c-01).
 * Older backups without a device ID: as before, only on a move via installation_id. After that the own ID applies again.
 * @param {import('../core/types.js').Db} db
 * @param {string|undefined} device ID of this machine
 * @param {boolean} accessesKeep Restore with accounts
 * @param {Array<{ key: string, value: string }>} id installation_id before the restore
 * @returns {void}
 */
function deviceSync(db, device, accessesKeep, id) {
  const mirrorId = mirroredId(db);
  if (device && mirrorId && mirrorId !== device) nasSwitchOff(db);
  else if (!accessesKeep) nasToMigrationOut(db, id);
  if (device) deviceMirror(db, device);
}
/**
 * Switch off NAS copy and full backup (target and access stay) and set the notice.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function nasSwitchOff(db) {
  let out = false;
  for (const r of settingsRead(db, ['offsite', 'complete_plan'])) {
    let value; try { value = JSON.parse(r.value); } catch { continue; }
    if (!value || typeof value !== 'object' || !value.enabled) continue;
    settingRawSet(db, r.key, JSON.stringify({ ...value, enabled: false }));
    out = true;
  }
  if (out) settingRawSet(db, NAS_TO_MIGRATION, JSON.stringify(new Date().toISOString()));
}
/**
 * Counters before the restore: autoincrement per table and number ranges (customers, invoices …) from the settings.
 * @param {import('../core/types.js').Db} db
 * @returns {{ seq: Array<{ name: string, seq: number }>, numbers: Array<{ key: string, value: string }> }}
 */
function counterRead(db) {
  const hatSeq = db.prepare("SELECT 1 FROM main.sqlite_master WHERE name = 'sqlite_sequence'").get();
  return { seq: /** @type {any[]} */ (hatSeq ? db.prepare('SELECT name, seq FROM main.sqlite_sequence').all() : []),
    numbers: /** @type {any[]} */ (db.prepare("SELECT key, value FROM settings WHERE key = 'customer_seq' OR key LIKE 'invoice_seq%'").all()) };
}
/**
 * Never let counters fall below the state before the restore, otherwise a new customer would get the number (and ID) of a
 * deleted one (audit run 6, F6-1), and invoice numbers would be issued twice.
 * @param {import('../core/types.js').Db} db
 * @param {ReturnType<typeof counterRead>} before
 * @returns {void}
 */
function counterKeepUp(db, before) {
  for (const z of before.seq) {
    const now = db.prepare('SELECT seq FROM main.sqlite_sequence WHERE name = ?').get(z.name);
    if (!now) db.prepare('INSERT INTO main.sqlite_sequence (name, seq) VALUES (?, ?)').run(z.name, z.seq);
    else if (now.seq < z.seq) db.prepare('UPDATE main.sqlite_sequence SET seq = ? WHERE name = ?').run(z.seq, z.name);
  }
  for (const n of before.numbers) {
    const now = db.prepare('SELECT value FROM settings WHERE key = ?').get(n.key);
    if (!now || (Number(JSON.parse(now.value)) || 0) < (Number(JSON.parse(n.value)) || 0)) {
      settingRawSet(db, n.key, n.value);
    }
  }
}
// Rows for which an invoice exists stay current: [table, query of their IDs] (audit run 9, F9b-01). Customers: also
// the customer of a kept project, otherwise the current project would point to a customer that no longer exists after
// the restore (audit run 9, F9c-01: new invoice with an empty recipient)
const COMPUTED = [['projects', 'SELECT project_id FROM main.invoices'],
  ['customers', `SELECT customer_id FROM main.invoices UNION
    SELECT customer_id FROM main.projects WHERE id IN (SELECT project_id FROM main.invoices)`]];
/**
 * Read projects and customers with an invoice before the restore: the invoices stay current, so does what they
 * refer to, otherwise a project with a different price or a customer with a different address would sit next to the invoice (F9b-01).
 * @param {import('../core/types.js').Db} db
 * @returns {Array<{ table: string, rows: any[] }>}
 */
function computedRead(db) {
  return COMPUTED.map(([table, ids]) => ({ table,
    rows: /** @type {any[]} */ (db.prepare(`SELECT * FROM main.${table} WHERE id IN (${ids})`).all()) }));
}
/**
 * Write projects and customers with an invoice back as they were before the restore.
 * @param {import('../core/types.js').Db} db
 * @param {ReturnType<typeof computedRead>} before
 * @returns {void}
 */
function computedBack(db, before) {
  for (const { table, rows: lines } of before) {
    for (const z of lines) {
      const columns = Object.keys(z);
      db.prepare(`INSERT OR REPLACE INTO main.${table} (${columns.map((s) => `"${s}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`)
        .run(...Object.values(z));
    }
  }
}
/**
 * "paid" mark per invoice number before the restore (payments stay current, so does this mark).
 * @param {import('../core/types.js').Db} db
 * @returns {Map<string, number>} Invoice number → paid (0/1)
 */
function paidPerInvoice(db) {
  const lines = /** @type {any[]} */ (db.prepare('SELECT invoice_no, paid FROM main.projects WHERE invoice_no IS NOT NULL').all());
  return new Map(lines.map((z) => [z.invoice_no, z.paid ? 1 : 0]));
}
/**
 * Align the invoice fields of the projects with the kept invoices: projects come from the backup, invoices stay
 * current, otherwise after the restore an invoice issued later would be missing on the project (second invoice, price changeable
 * again) or the project would point to an invoice cancelled in the meantime (no longer billable) (audit run 9, F9-01).
 * @param {import('../core/types.js').Db} db
 * @param {Map<string, number>} paid from {@link paidPerInvoice}
 * @returns {void}
 */
function invoiceFieldsSync(db, paid) {
  const valid = db.prepare(`SELECT no, date FROM main.invoices WHERE type = 'invoice' AND project_id = ? AND cancelled_by IS NULL
    ORDER BY id DESC LIMIT 1`);
  const set = db.prepare('UPDATE main.projects SET invoice_no = ?, invoice_date = ?, paid = ? WHERE id = ?');
  for (const p of /** @type {any[]} */ (db.prepare('SELECT id, invoice_no, paid FROM main.projects').all())) {
    const r = /** @type {any} */ (valid.get(p.id));
    if (r) set.run(r.no, r.date, paid.get(r.no) ?? (p.invoice_no === r.no && p.paid ? 1 : 0), p.id);
    else if (p.invoice_no) set.run(null, null, 0, p.id);
  }
}
/**
 * The debits of a print entry. An entry of an older version names the filament of each position, not what the spool really got back (a full
 * spool takes nothing) nor the usage line after which a hand entry counts: both are made up here, one debit per spool.
 * @param {import('../core/types.js').Db} db
 * @param {{ debits?: any[], debits_print_id?: number }} data trash entry
 * @param {string[]} notes told when the state of a spool before the deletion was not stored either
 * @returns {any[]}
 */
function debitsOf(db, data, notes) {
  const debits = data.debits || [];
  if (debits.every((d) => d.credited !== undefined)) return debits;
  if (debits.some((d) => !d.prev)) notes.push('Der Eintrag stammt aus einer älteren Version. Prüfe die Restmenge der Rollen dieses Drucks.');
  const perSpool = new Map();
  for (const d of debits) perSpool.set(d.spool_id, { ...d, grams: d.grams + (perSpool.get(d.spool_id)?.grams || 0), old: true });
  const line = db.prepare("SELECT MAX(id) AS id FROM usage_log WHERE print_id = ? AND spool_id = ? AND source = 'print-undo'");
  return [...perSpool.values()].map((d) => ({ ...d, mark: /** @type {any} */ (line.get(data.debits_print_id ?? 0, d.spool_id)).id ?? undefined }));
}
/** What the deletion of an older version added to the spool: up to full, nothing to a spool without a remainder. @param {any} debit @param {number|null} weightG */
function oldCredit(debit, weightG) {
  if (!debit.prev) return debit.grams;
  const had = debit.prev.remaining_g;
  return had === null ? 0 : Math.min(weightG || DEFAULT_SPOOL_G, had + debit.grams) - had;
}
/**
 * Restore from the trash: if nothing was inserted, everything is already back (e.g. a backup was restored),
 * so abort instead of debiting; that would otherwise debit a second time and report success (audit run 6, F6-2). The exception
 * rolls the transaction back.
 * @param {Record<string, any[]>|undefined} rows Rows of the trash entry
 * @param {number} restored Inserted rows
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function checkAlreadyBack(rows, restored, HttpError) {
  if (!restored && Object.values(rows || {}).some((r) => r.length)) {
    throw new HttpError(409, 'Ist schon wieder da (z. B. durch eine zurückgespielte Sicherung). Nichts geändert. Eintrag ggf. aus dem Papierkorb löschen.');
  }
}
/**
 * Rows the database deletes along with the given ones (ON DELETE CASCADE): photos, and the way of a roll. They go into the trash with
 * their parent, otherwise a restored spool or project comes back without them. The image is stored as Base64 (JSON has no bytes).
 * Working steps and offers of a project: takeOfferRows in lib/billing/work-steps.js. A new such table: tests/trash-children-test.mjs.
 * @param {import('../core/types.js').Db} db
 * @param {string} table parent table (spools or projects; any other table has none of these)
 * @param {number[]} ids IDs of the rows that are deleted
 * @returns {Record<string, any[]>} { child table: rows }, empty when there is nothing to keep
 */
export function trashChildRows(db, table, ids) {
  const photo = PHOTO_TABLES[table];
  if (!photo || !ids.length) return {};
  /** @param {string} child @returns {any[]} */
  const rowsOf = (child) => db.prepare(`SELECT * FROM ${child} WHERE ${photo.parent} IN (${ids.map(() => '?').join(',')}) ORDER BY rowid`).all(...ids);
  const rows = rowsOf(photo.table).map((r) => ({ ...r, image: { [BLOB_KEY]: Buffer.from(r.image).toString('base64') } }));
  const moves = table === 'spools' ? rowsOf('spool_moves') : [];
  return { ...(rows.length && { [photo.table]: rows }), ...(moves.length && { spool_moves: moves }) };
}
/**
 * A photo the user deletes or replaces must not come back: restored entries stay hidden in the trash (a later backup restore can show
 * them again), so their copy of this photo is removed. Entries that are still in the trash keep it.
 * @param {import('../core/types.js').Db} db
 * @param {'spool_photos'|'quote_photos'} table
 * @param {number} id spool_id of the spool photo or id of the quote photo
 * @returns {void}
 */
export function forgetRestoredPhoto(db, table, id) {
  const column = photoDef(table)?.key || 'id';
  const update = db.prepare('UPDATE trash SET data = ? WHERE id = ?');
  for (const entry of /** @type {any[]} */ (db.prepare('SELECT id, data FROM trash WHERE restored_at IS NOT NULL').all())) {
    let data;
    try { data = JSON.parse(entry.data); } catch { continue; } // broken: stays as it is
    const rows = data.rows?.[table] || [], rest = rows.filter((row) => row[column] !== id);
    if (rest.length === rows.length) continue;
    data.rows[table] = rest;
    update.run(JSON.stringify(data), entry.id);
  }
}
/**
 * Bring a value of a trash entry back to what the database stores (binary values are Base64 in the JSON).
 * @param {any} value
 * @returns {any}
 */
const blobBack = (value) => (value && typeof value === 'object' && typeof /** @type {any} */ (value)[BLOB_KEY] === 'string'
  ? Buffer.from(/** @type {any} */ (value)[BLOB_KEY], 'base64') : value);
/** Put a spool back into its earlier state. An empty one cannot stay in the AMS slot it was put into in the meantime. @param {any} db @param {number} id @param {any} prev */
function restoreState(db, id, prev) {
  db.prepare('UPDATE spools SET status = ?, remaining_g = ?, opened_at = ?, emptied_at = ? WHERE id = ?').run(prev.status, prev.remaining_g, prev.opened_at, prev.emptied_at, id);
  if (prev.status !== 'empty') return;
  db.prepare('UPDATE spools SET location = prev_location, ams_unit_id = NULL, ams_slot = NULL WHERE id = ? AND ams_unit_id IS NOT NULL').run(id);
}

/** Put one reference back: into a list (own kinds of a place), else only where the column still holds what the deletion left (link.from, usually nothing). */
function relinkRow(db, link) {
  if (link.list) { relinkKindList(db, link); return; }
  /** The column, only where nobody else set it since. */
  const attach = () => { db.prepare(`UPDATE ${link.table} SET ${link.col} = ? WHERE id = ? AND ${link.col} IS ?`).run(link.value, link.id, link.from ?? null); };
  // a print back in its project: pieces already taken from the stock count anew
  if (link.table === 'prints' && link.col === 'project_id') recostAround(db, link.id, attach);
  else attach();
}

/**
 * Insert the rows of an entry; a print that comes back counts again for the stock costs and for a wish that gave pieces up for it.
 * @param {import('../core/types.js').Db} db
 * @param {{ rows?: Record<string, any[]> }} data trash entry
 * @param {() => number} insert
 * @returns {number} rows inserted
 */
function printBack(db, data, insert) {
  const printId = data.rows?.prints?.[0]?.id;
  if (!printId) return insert();
  let inserted = 0;
  givenAround(db, printId, () => recostAround(db, printId, () => { inserted = insert(); }));
  reprintBack(db, /** @type {any} */ (data).reprint);
  wishCountAgain(db, printId);
  return inserted;
}

/** Delete trash entries for good; a shortfall of their spools stays one. @param {any} db @param {string} where @param {any[]} args */
function purge(db, where, args) {
  stampLost(db, spoolIdsInTrash(db, where, args));
  return db.prepare(`DELETE FROM trash WHERE ${where}`).run(...args);
}

/**
 * Trash and restoring whole backups.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass,
 *   transaction: (fn: () => void) => void, deviceId?: string }} deps  deviceId = device ID of this machine (lib/util/device-id.js)
 * @returns {{ put: Function, putRow: Function, label: Function, list: Function, restore: Function, remove: Function,
 *   purgeOld: Function, restoreBackup: (file: string) => { ok: true, tables: number, test_notice?: string }, onRestore: (fn: (customers: Map<number, any>) => void) => void }}
 */
export function createTrash({ db, HttpError, transaction, deviceId: device }) {
  db.exec(`CREATE TABLE IF NOT EXISTS trash (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, data TEXT NOT NULL)`); trashColumn(db);

  /**
   * Column names of a table.
   * @param {string} table Table name
   * @returns {string[]} Columns
   */
  const columnsOf = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  /**
   * Short label of a record for the trash list.
   * @param {string} table Table of the record
   * @param {any} r Datensatz
   * @returns {string} Label
   */
  const label = (table, r) => {
    if (!r) return '';
    switch (table) {
      case 'spools': return [r.manufacturer, r.material, r.color].filter(Boolean).join(' ') + (r.location ? ` · ${r.location}` : '');
      case 'hotends': return `${r.name || ''} ${germanDecimal(r.size)} mm ${r.nozzle_type || ''}`.replace(/\s+/g, ' ').trim();
      case 'expenses': return `${r.description || ''} · ${formatEuro(r.price)}`;
      case 'shopping': return r.description || [r.manufacturer, r.material, r.color].filter(Boolean).join(' ');
      default: return r.name || r.description || `#${r.id}`;
    }
  };

  /**
   * Put a snapshot in the trash.
   * @param {string} kind Kind (key from KIND_LABEL)
   * @param {string} text Label
   * @param {Record<string, any[]>} rows { table: [lines] }; order = order when bringing back
   * @param {object} [extra] Further details (e.g. relink, debits)
   * @returns {number} Trash ID
   */
  function put(kind, text, rows, extra = {}) {
    const result = db.prepare('INSERT INTO trash (created_at, kind, label, data) VALUES (?, ?, ?, ?)')
      .run(new Date().toISOString(), kind, text, JSON.stringify({ rows, ...extra, sample: sampleRowsOf(db, rows) }));
    return Number(result.lastInsertRowid);
  }
  /**
   * Put a single row in the trash.
   * @param {string} table Table
   * @param {any} row Row
   * @param {object} [extra] Further details
   * @returns {number} Trash ID
   */
  const putRow = (table, row, extra) => put(table, label(table, row), { [table]: [row] }, extra);

  /**
   * Content of the trash, newest first, with the number of rows per table.
   * @returns {any[]} Entries
   */
  function list() {
    return db.prepare('SELECT id, created_at, kind, label, data FROM trash WHERE restored_at IS NULL ORDER BY id DESC').all().map((t) => {
      let data = {};
      try { data = JSON.parse(t.data); } catch { /* broken */ }
      const counts = Object.fromEntries(Object.entries(data.rows || {}).map(([k, v]) => [k, v.length]));
      return {
        id: t.id, created_at: t.created_at, kind: t.kind, kind_label: KIND_LABEL[t.kind] || t.kind, label: t.label,
        counts, credited: !!data.debits,
      };
    });
  }

  /**
   * Allow table/column names from the trash JSON (may come from an imported backup) only
   * if it is a real table, as they are inserted into SQL.
   * @param {unknown} t Table name
   * @returns {boolean} true = existing table
   */
  const realTable = (t) => typeof t === 'string' && /^\w+$/.test(t)
    && !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  /**
   * Insert a row with its old ID again; references to records deleted in the meantime are cleared.
   * @param {string} table Table
   * @param {any} row Row
   * @param {string[]} notes collects what the person has to know
   * @returns {boolean} true = inserted (false: table unknown or ID already taken)
   */
  function insertRow(table, row, notes) {
    if (!realTable(table)) return false;
    if (db.prepare(`SELECT 1 FROM ${table} WHERE ${rowKey(table)} = ?`).get(row[rowKey(table)])) return false;
    const have = new Set(columnsOf(table)), record = Object.fromEntries(Object.entries(row).filter(([k]) => have.has(k)).map(([k, v]) => [k, blobBack(v)]));
    if (!clearGoneReferences(db, table, record) || orphanReservation(db, table, record)) return false;
    notes.push(...fitIn(db, table, record));
    const keys = Object.keys(record);
    db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => record[k]));
    return true;
  }

  /**
   * Remainder of a roll in grams: new rolls without a value = full weight; opened without a value = unknown (null).
   * @param {string} status Roll status
   * @param {number|null} remainingG Stored remainder
   * @param {number|null} weightG Net weight of the roll
   * @returns {number|null} Remainder in grams or null
   */
  const remainingOf = (status, remainingG, weightG) => remainingG ?? (status === 'new' ? weightG || DEFAULT_SPOOL_G : null);

  /**
   * Deduct a deleted print again: exactly what the deletion had credited. Weighed, corrected or used up since then: nothing is charged on
   * top, the hand entry after the deletion shrinks by the amount, so the consumption is not counted twice.
   * @param {any} debit { spool_id, grams, credited, date, prev, mark, emptied }
   * @returns {void}
   */
  function debitSpool(debit) {
    const spool = db.prepare('SELECT * FROM spools WHERE id = ?').get(debit.spool_id);
    const amount = spool && (debit.credited ?? (debit.old ? oldCredit(debit, spool.weight_g) : debit.grams));
    if (!spool || !(amount > 0)) return;
    if (debit.mark !== undefined && handSince(db, spool.id, debit.mark)) { handEntryLift(db, spool.id, amount, debit.mark); return; }
    if (spool.status === 'empty') return;
    const remaining = remainingOf(spool.status, spool.remaining_g, spool.weight_g);
    if (remaining === null) return;
    // roll unchanged since then: restore the old state exactly (e.g. "empty" again)
    const prev = debit.prev;
    const prevRemaining = prev ? (prev.status === 'empty' ? 0 : remainingOf(prev.status, prev.remaining_g, spool.weight_g)) : null;
    if (prev && prevRemaining !== null && Math.abs(remaining - amount - prevRemaining) < 1) {
      restoreState(db, spool.id, prev);
      return;
    }
    const opened = prev?.opened_at ?? debit.date;
    const after = spoolCharge(db, spool, amount, remaining, opened);
    if (debit.emptied && after !== null && after < 0.01) restoreState(db, spool.id, { status: 'empty', remaining_g: 0, opened_at: opened, emptied_at: debit.emptied });
  }

  /**
   * Storage location: re-attach sub-locations (only if not attached elsewhere in the meantime); an own kind also goes back into lists (link.list).
   * @param {{ table: string, col: string, value: any, id: number, list?: boolean, from?: string|null }[]} links References that were cleared on deletion
   * @returns {void}
   */
  function relink(links) {
    for (const link of links) {
      if (realTable(link.table) && columnsOf(link.table).includes(link.col)) relinkRow(db, link);
    }
  }

  /**
   * Write back all rows of a snapshot, each table in order.
   * @param {Record<string, any[]>} rowsByTable { table: [lines] }
   * @param {string[]} notes collects what the person has to know
   * @param {string[]} [sample] sample rows of the trash entry
   * @returns {number} Number of rows actually inserted
   */
  function insertSnapshotRows(rowsByTable, notes, sample) {
    let inserted = 0;
    for (const [table, rows] of Object.entries(rowsByTable)) {
      for (const row of rows) if (insertRow(table, row, notes)) { markBack(db, sample, table, row.id); inserted++; }
    }
    return inserted;
  }
  /**
   * A deleted print releases its job from the printer (lib/printing/prints-rebooking.js). If the job has meanwhile been recorded as a new print,
   * restoring would charge the roll a second time, so it is better to refuse.
   * @param {{ jobs?: number[], rows?: Record<string, any[]> }} data Trash entry (jobs: jobs of the deleted print)
   * @returns {void}
   */
  function checkJobNotRecaptured(data) {
    const printId = data.rows && data.rows.prints && data.rows.prints[0] ? data.rows.prints[0].id : null;
    for (const jobId of data.jobs || []) {
      const now = db.prepare('SELECT p.id FROM printer_jobs j JOIN prints p ON p.id = j.print_id WHERE j.id = ?').get(jobId);
      if (now && now.id !== printId) {
        throw new HttpError(409, `Der Druck vom Drucker ist inzwischen als Druck #${now.id} neu erfasst. Wiederherstellen würde die Rolle doppelt belasten`);
      }
    }
  }
  /**
   * Bring an entry back from the trash (rows with the old ID).
   * @param {number} id Trash ID
   * @returns {{ ok: true, restored: number, kind: string, spools: number[], notes: string[] }} spools = charged again
   */
  function restore(id) {
    const entry = mustExist(db.prepare('SELECT * FROM trash WHERE id = ? AND restored_at IS NULL').get(id), 'Nicht mehr im Papierkorb');
    const data = JSON.parse(entry.data);
    if (trashEntryOld(db, data)) throw new HttpError(409, OLD_ENTRY_TEXT);
    checkJobNotRecaptured(data);
    let restored = 0, spools = (data.debits || []).map((d) => d.spool_id), notes = /** @type {string[]} */ ([]);
    transaction(() => {
      restored = printBack(db, data, () => insertSnapshotRows(data.rows || {}, notes, data.sample));
      checkAlreadyBack(data.rows, restored, HttpError);
      relink(data.relink || []); smallPartsBack(db, data.rows?.expenses); notes.push(...reservationNotes(db, data.rows?.product_moves || []));
      if (data.debits) {
        for (const debit of debitsOf(db, data, notes)) withSpool(db, debit.spool_id, () => debitSpool(debit));
        db.prepare("DELETE FROM usage_log WHERE print_id = ? AND source = 'print-undo'").run(data.debits_print_id);
        for (const debit of data.debits) withSpool(db, debit.spool_id, () => unknownRestFit(db, debit.spool_id)); // the print counts again
      }
      db.prepare("UPDATE trash SET restored_at = datetime('now') WHERE id = ?").run(id); // stays hidden (F9b-05)
    });
    return { ok: true, restored, kind: entry.kind, spools, notes: [...new Set(notes)] };
  }

  /**
   * Permanently delete an entry or empty the trash.
   * @param {number|string} id Trash ID or 'all'
   * @returns {{ ok: true }}
   */
  function remove(id) {
    if (id === 'all') purge(db, '1', []);
    else mustChange(purge(db, 'id = ?', [id]), 'Nicht mehr im Papierkorb');
    return { ok: true };
  }
  /** Delete entries older than KEEP_DAYS days. @returns {void} */
  function purgeOld() {
    const cutoff = new Date(Date.now() - KEEP_DAYS * DAY_MS).toISOString();
    purge(db, 'created_at < ?', [cutoff]);
  }

  const back = createRestore({ db, HttpError, transaction, columnsOf, deviceId: device });
  return { put, putRow, label, list, restore, remove, purgeOld, restoreBackup: back.restoreBackup, onRestore: back.onRestore };
}

/**
 * Restore a whole backup (split out of createTrash): replace tables, keep access data/invoices/counters/ID,
 * then apply the deletion list.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, transaction: Function,
 *   columnsOf: (table: string) => string[], deviceId?: string }} deps  deviceId = device ID of this machine (lib/util/device-id.js)
 * @returns {{ restoreBackup: (file: string, opt?: { keepCredentials?: boolean }) => { ok: true, tables: number, test_notice?: string },
 *   onRestore: (fn: (customers: Map<number, any>) => void) => void }}
 */
function createRestore({ db, HttpError, transaction, columnsOf, deviceId: device }) {
  // Not replaced when restoring a backup: trash, AI jobs, sessions (a logged-out or blocked
  // session would apply again otherwise; afterwards everyone is logged out anyway) and the change log (who deleted, who
  // restored); audit run 5, BT-2/K5-1
  const RESTORE_SKIP = new Set(['trash', 'ai_jobs', 'sessions', 'app_log']);
  /** after every restore (lib/db/delete-list.js: delete deleted guests and customers again); gets the customer rows of the backup */
  let toRestore = (/** @type {Map<number, any>} */ _customers) => {};
  /**
   * Names of all own tables of a database.
   * @param {string} schema 'main' or 'bk' (attached backup)
   * @returns {string[]} Table names
   */
  const tablesOf = (schema) => db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    .all().map((r) => r.name);

  /**
   * Take over the content of all common tables from the attached backup `bk`.
   * @param {Set<string>} skip Tables that stay as they are
   * @param {boolean} move a move to a new installation: the accounts come from the package
   * @returns {{ copied: number, lacking: Set<string> }} tables taken over; "table.column" of those the backup did not have
   */
  function copyTablesFromBackup(skip, move) {
    if (move) passkeysDrop(); // the accounts come from the package: a passkey kept here would sit on another person
    const backupTables = new Set(tablesOf('bk')), lacking = /** @type {Set<string>} */ (new Set());
    let copied = 0;
    for (const table of tablesOf('main')) {
      if (skip.has(table) || !backupTables.has(table)) continue;
      const backupCols = new Set(db.prepare(`PRAGMA bk.table_info("${table}")`).all().map((c) => c.name));
      const wanted = columnsOf(table), pairs = wanted.filter((c) => backupCols.has(c));
      wanted.filter((c) => !backupCols.has(c)).forEach((c) => lacking.add(`${table}.${c}`));
      const into = pairs.map((c) => `"${c}"`).join(',');
      db.exec(`DELETE FROM main."${table}"`);
      // older backup with duplicate variants (differing only in case): merge when taking over instead of failing on UNIQUE
      if (table === 'sorts') varietiesWrite(db, 'main.sorts', db.prepare(`SELECT ${into} FROM bk.sorts ORDER BY id`).all(), pairs);
      else db.exec(`INSERT INTO main."${table}" (${into}) SELECT ${into} FROM bk."${table}"`);
      copied++;
    }
    if (db.prepare("SELECT 1 FROM bk.sqlite_master WHERE name = 'sqlite_sequence'").get()) {
      db.exec('DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence SELECT * FROM bk.sqlite_sequence');
    }
    return { copied, lacking };
  }

  /** Remove the passkeys and assistant connections of this installation (tables made by the sign-in, lib/auth/). */
  function passkeysDrop() {
    if (db.prepare("SELECT 1 FROM main.sqlite_master WHERE name = 'passkeys'").get()) db.exec('DELETE FROM main.passkeys');
    if (db.prepare("SELECT 1 FROM main.sqlite_master WHERE name = 'auth_assistant_grants'").get()) db.exec('DELETE FROM main.auth_assistant_grants');
  }
  /**
   * Take over tables from the attached backup, then log everyone out and apply the deletion list.
   * @param {string} name File name of the backup (for the log)
   * @param {boolean} accessesKeep Accounts, keys, invitations, access settings and invoices stay current
   *   (not on a move to a new, empty installation)
   * @returns {{ tables: number, cleared: boolean, emptied: number }} cleared: test data was removed; emptied: rows of tables the backup lacks
   */
  function adopt(name, accessesKeep) {
    let copied = 0, cleared = false, emptied = 0;
    const counter = counterRead(db), secret = accessesKeep ? settingsRead(db, accessKey(db)) : [];
    const id = settingsRead(db, ['installation_id']), own = settingsRead(db, OWN_SETTINGS), notices = noticesRead(db);
    const skip = new Set([...RESTORE_SKIP, ...(accessesKeep ? [...ACCESS_TABLES, ...RECEIPT_TABLES, ...GATEWAY_TABLES] : [])]);
    transaction(() => {
      const marks = marksBefore(db);
      const test = accessesKeep ? testBeforeRestore(db) : null; // the test mode follows the invoices, which stay current: first, the rest reads clean data
      const paid = accessesKeep ? paidPerInvoice(db) : new Map(), computed = accessesKeep ? computedRead(db) : [];
      const taken = copyTablesFromBackup(skip, !accessesKeep); copied = taken.copied; retrievedShow(db);
      counterKeepUp(db, counter); idKeep(db, id); ownKeep(db, own); noticesKeep(db, notices, accessesKeep);
      migrateRestored(db, taken.lacking); // after the counters: new customer numbers must not repeat issued ones
      const customers = new Map(db.prepare('SELECT * FROM customers').all().map((c) => [Number(c.id), c])); // before computedBack: names of the backup
      cleared = testAfterRestore(db, test); // before computedBack: restored test traces are undone, projects with invoices stay as they are now
      if (accessesKeep) { accessSettingsBack(db, secret); computedBack(db, computed); invoiceFieldsSync(db, paid); }
      marksAfterRestore(db, { ...marks, kept: computed }); emptied = emptyMissing(db); // after the invoices and their projects are back
      deviceSync(db, device, accessesKeep, id);
      // Deletion list in the same transaction: if it fails (e.g. file unreadable), the restore is rolled back,
      // otherwise deleted guests and customers would come back (audit run 6)
      toRestore(customers);
      db.exec('DELETE FROM sessions'); // log everyone out: the accounts are now those of the backup (on a move a number may be another person)
    });
    console.log(`Sicherung zurückgespielt: ${name} (${copied} ${plural(copied, 'Tabelle', 'Tabellen')})`);
    return { tables: copied, cleared, emptied };
  }
  /**
   * Restore a whole backup: replace the data of all common tables (columns that the backup
   * did not know yet keep their default value). Beforehand the current state is saved (caller).
   * @param {string} file Path of the backup file
   * @param {{ keepCredentials?: boolean }} [opt] Default: access data stays current; move to a new installation: false
   * @returns {{ ok: true, tables: number, test_notice?: string }}
   */
  function restoreBackup(file, { keepCredentials: accessesKeep = true } = {}) {
    if (!fs.existsSync(file)) throw new HttpError(404, 'Sicherung nicht gefunden');
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.prepare('ATTACH DATABASE ? AS bk').run(file);
      try {
        const { tables, cleared, emptied } = adopt(path.basename(file), accessesKeep);
        const notice = [cleared ? TEST_CLEARED : '', emptiedText(emptied)].filter(Boolean).join(' ');
        return { ok: true, tables, ...(notice ? { test_notice: notice } : {}) };
      } finally {
        db.exec('DETACH DATABASE bk');
      }
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }

  return { restoreBackup, onRestore: (/** @type {(customers: Map<number, any>) => void} */ fn) => { toRestore = fn; } };
}
