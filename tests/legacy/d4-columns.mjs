// The columns and tables of package D4 (NAMES_VERSION 8) as the tests pin them, independent of the rename tables in lib/db/names-migration.js:
// the gateway part of the app database. One entry per column, `table.old=new` (the table name is the NEW one). Shared by tests/unit/names-d4-legacy.test.mjs,
// tests/unit/backup-d4.test.mjs and tests/rollback-d4-real-old-test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { put } from './old-commit.mjs';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { createGatewayDeletionFlow } from '../../layerholm/lib/gateway/gateway-deletion-flow.js';
import { createGatewayFiles } from '../../layerholm/lib/gateway/gateway-files.js';
import { createGatewayGuestDeleter } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { createGatewayGuests } from '../../layerholm/lib/gateway/gateway-guests.js';
import { createGatewayLock } from '../../layerholm/lib/gateway/gateway-lock.js';
import { DELETED_TABLE } from '../../layerholm/lib/gateway/gateway-wish-delete.js';
import { tempDir } from '../../tools/temp-run.mjs';

export const D4_LIST = [
  'gateway_guests.einladung_bis=invitation_until', 'gateway_guests.laeuft_ab_am=expires_at', 'gateway_guests.dauerhaft=permanent', 'gateway_guests.konto_id=account_id',
  'gateway_guests.angelegt_am=account_created_at', 'gateway_guests.konto_tage=account_days',
  'gateway_deletion.art=kind', 'gateway_deletion.app_teil=app_part', 'gateway_deletion.seit=since', 'gateway_deletion.versuche=attempts',
  'gateway_deletion.letzter_fehler=last_error',
  'gateway_deletion_log.zeit=time', 'gateway_deletion_log.art=kind', 'gateway_deletion_log.konto_nr=account_no', 'gateway_deletion_log.pforte=gateway',
  'gateway_deletion_log.liste=listed', 'gateway_deletion_log.hinweis=notice',
  'gateway_block_pending.seit=since', 'gateway_block_pending.versuche=attempts', 'gateway_block_pending.letzter_fehler=last_error',
  'gateway_delete_pending.zaehler=counters', 'gateway_delete_times.zeit=time', 'gateway_inquiry_open.seit=since', 'gateway_inquiry_open.grund=reason',
  'gateway_files.datei_id=file_id', 'gateway_files.ergebnis=result', 'gateway_files.grund=reason', 'gateway_files.gemeldet=reported', 'gateway_files.versuche=attempts',
  'gateway_files.groesse=size_bytes', 'gateway_deleted.erledigt=done',
];
/** The two tables that only exist once the gateway modules have run: old name → new name */
export const D4_TABLES = { 'pforte_dateien': 'gateway_files', 'pforte_geloescht': 'gateway_deleted' };

/**
 * The list as a map: table (new name) → old name → new name.
 * @returns {Record<string, Record<string, string>>}
 */
export function d4Names() {
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  for (const entry of D4_LIST) {
    const [from, now] = entry.split('=');
    const [table, old] = from.split('.');
    (out[table] ||= {})[old] = now;
  }
  return out;
}

/** The creation texts of the previous version (0cbcaba7), as its gateway modules run them */
const OLD_DDL = [
  `CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', einladung_bis INTEGER NOT NULL,
    laeuft_ab_am INTEGER, dauerhaft INTEGER NOT NULL DEFAULT 0, konto_id TEXT, angelegt_am TEXT NOT NULL, token_hash TEXT, konto_tage INTEGER)`,
  `CREATE TABLE gateway_deletion (ext_id INTEGER PRIMARY KEY, art TEXT NOT NULL, app_teil INTEGER NOT NULL DEFAULT 1, seit TEXT NOT NULL,
    versuche INTEGER NOT NULL DEFAULT 0, letzter_fehler TEXT, gateway_counter TEXT)`,
  `CREATE TABLE gateway_deletion_log (id INTEGER PRIMARY KEY AUTOINCREMENT, zeit TEXT NOT NULL, art TEXT NOT NULL, konto_nr INTEGER NOT NULL,
    pforte TEXT, app TEXT, liste INTEGER NOT NULL DEFAULT 0, hinweis TEXT)`,
  'CREATE TABLE gateway_block_pending (user_id INTEGER PRIMARY KEY, seit TEXT NOT NULL, versuche INTEGER NOT NULL DEFAULT 0, letzter_fehler TEXT)',
  'CREATE TABLE gateway_delete_pending (user_id INTEGER PRIMARY KEY, name TEXT NOT NULL, zaehler TEXT, marked_at INTEGER NOT NULL)',
  'CREATE TABLE gateway_delete_times (zeit INTEGER NOT NULL)',
  'CREATE TABLE gateway_inquiry_open (ext_id INTEGER PRIMARY KEY, seit TEXT NOT NULL, grund TEXT)',
  `CREATE TABLE pforte_dateien (datei_id TEXT PRIMARY KEY, ref TEXT NOT NULL, ergebnis TEXT, grund TEXT, gemeldet INTEGER NOT NULL DEFAULT 0,
    versuche INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, groesse INTEGER NOT NULL DEFAULT 0)`,
  'CREATE TABLE pforte_geloescht (ref TEXT PRIMARY KEY, erledigt INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)',
];

/** The creation texts of the two tables that only the gateway run makes (the previous version) */
export const LATE_DDL = OLD_DDL.slice(-2);

/** Age of the log line in the fixture */
const LOG_LINE_AGE_MS = 7 * 24 * 3600 * 1000;
/** Time of the log line: a week ago. The app drops log lines older than a year, so a fixed date would turn the tests red one year later. */
export const LOG_TIME = new Date(Date.now() - LOG_LINE_AGE_MS).toISOString();

/**
 * Fill the old tables: every one of the 31 columns holds a value, the rows around them are there too. The guests: 1 invited, 2 active, 3 permanent, 4 deleting;
 * two queue entries (one waiting for the gateway, one self deletion over the limit), the log, one wish mark, one file.
 * @param {DatabaseSync} db database with the old tables
 * @returns {void}
 */
export function fillOld(db) {
  put(db, 'gateway_guests', { user_id: 1, status: 'invited', 'einladung_bis': 1900000000, 'laeuft_ab_am': 1950000000,
    'dauerhaft': 0, 'konto_id': 'k1', 'angelegt_am': '2026-12-01T10:00:00Z',
    token_hash: 'h'.repeat(64), 'konto_tage': 30 });
  put(db, 'gateway_guests', { user_id: 2, status: 'active', 'einladung_bis': 0, 'laeuft_ab_am': 1960000000, 'dauerhaft': 0,
    'konto_id': 'k2', 'angelegt_am': '2026-12-02T10:00:00Z' });
  put(db, 'gateway_guests', { user_id: 3, status: 'active', 'einladung_bis': 0, 'dauerhaft': 1, 'konto_id': 'k3', 'angelegt_am': '2026-12-03T10:00:00Z' });
  put(db, 'gateway_guests', { user_id: 4, status: 'deleting', 'einladung_bis': 0, 'laeuft_ab_am': 1960000000, 'dauerhaft': 0,
    'konto_id': 'k4', 'angelegt_am': '2026-12-04T10:00:00Z' });
  put(db, 'gateway_deletion', { ext_id: 4, 'art': 'admin', 'app_teil': 1, 'seit': '2026-12-10T08:00:00Z', 'versuche': 3, 'letzter_fehler': 'Pforte nicht erreichbar' });
  put(db, 'gateway_deletion', { ext_id: 9, 'art': 'admin_konto', 'app_teil': 0, 'seit': '2026-12-11T08:00:00Z',
    'versuche': 1, 'letzter_fehler': 'x', gateway_counter: '{"konten":1}' });
  put(db, 'gateway_deletion_log', { 'zeit': LOG_TIME, 'art': 'selbst', 'konto_nr': 77, 'pforte': '{"konten":1,"wuensche":2}', app: '{"konto":1}',
    'liste': 1, 'hinweis': 'vorher' });
  put(db, 'gateway_block_pending', { user_id: 2, 'seit': '2026-12-09T08:00:00Z', 'versuche': 2, 'letzter_fehler': 'Pforte weg' });
  put(db, 'gateway_delete_pending', { user_id: 5, name: 'Erika', 'zaehler': '{"konten":1}', marked_at: 1798000000000 });
  put(db, 'gateway_delete_times', { 'zeit': 1798000000000 });
  put(db, 'gateway_inquiry_open', { ext_id: 2, 'seit': '2026-12-08T08:00:00Z', 'grund': 'Pforte nicht erreichbar' });
  put(db, 'pforte_dateien', { 'datei_id': 'abcdef0123456789', ref: 'abcdefghijkl', 'ergebnis': 'abgelehnt', 'grund': 'Prüfsumme stimmt nicht', 'gemeldet': 1, 'versuche': 4,
    created_at: '2026-12-07T08:00:00Z', 'groesse': 1234 });
  put(db, 'pforte_geloescht', { ref: 'mnopqrstuvwx', 'erledigt': 0, created_at: '2026-12-06T08:00:00Z' });
}

/**
 * New temporary database file in the state of the previous version (user_version 7): the nine old tables, filled, and `users` with the five guests.
 * @returns {DatabaseSync}
 */
export function oldDb() {
  const file = path.join(tempDir('lh-d4-'), 'layerholm.db');
  const db = new DatabaseSync(file);
  for (const sql of OLD_DDL) db.exec(sql);
  fillOld(db);
  db.exec('PRAGMA user_version = 7');
  return db;
}

/**
 * Callback that does nothing (a module hook the test does not need).
 * @returns {void}
 */
export function nothing() { /* not needed */ }

/**
 * Async callback that does nothing.
 * @returns {Promise<void>}
 */
export async function asyncNothing() { /* not needed */ }

/**
 * Column names of a table.
 * @param {DatabaseSync} db database
 * @param {string} table table
 * @returns {string[]}
 */
export function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name));
}

/**
 * Names of all tables.
 * @param {DatabaseSync} db database
 * @returns {string[]}
 */
export function tablesOf(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => String(t.name));
}

/**
 * The app tables a deletion needs (users, wishes, sessions) in the smallest form, next to the tables of setupSchema.
 * @param {DatabaseSync} db database
 * @returns {void}
 */
export function appTables(db) {
  db.exec('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT, role TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY, user_id INTEGER)');
  db.exec('CREATE TABLE IF NOT EXISTS sessions (token TEXT, user_id INTEGER)');
}

/**
 * The gateway modules that make the gateway tables, built on a database (as the server does after the move). Makes the file list and the delete marks too.
 * @param {DatabaseSync} db database after setupSchema
 * @param {{ gateway?: object|null, remove?: (id: number) => void, entries?: object[] }} [opt] gateway: the link the modules ask (default none);
 *   remove: the app part of a deletion; entries: gets the log lines of the guest deleter
 * @returns {{ flow: any, lock: any, deleter: any }}
 */
export function gatewayModules(db, { gateway = null, remove = nothing, entries = [] } = {}) {
  /** The gateway link the modules ask for. @returns {any} */
  const link = () => gateway;
  const flow = createGatewayDeletionFlow({ db, 'gateway': link, featOn: () => true, getSettings: () => ({}), guestRemove: remove });
  const lock = createGatewayLock({ db, featOn: () => true, 'gateway': link });
  const deleter = createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction: (fn) => fn(), guestRemove: remove, 'protocol': entries.push.bind(entries) });
  createGatewayGuests({ db, HttpError, send: nothing, readBody: nothing, featOn: () => true, getSettings: () => ({}), 'gateway': link, guestRemove: remove });
  db.exec(DELETED_TABLE);
  db.exec('CREATE TABLE IF NOT EXISTS gateway_inquiry_open (ext_id INTEGER PRIMARY KEY, since TEXT NOT NULL, reason TEXT)'); // as gateway-info.js makes it
  createGatewayFiles({ db, 'gateway': link, 'fetchWish': asyncNothing, 'storeFile': async () => ({ state: 'clean', detail: null }), 'reportVirus': nothing })
    .event({ 'kind': 'file_ready', 'payload': { ref: 'abcdefghijkl', 'file_id': 'fedcba9876543210' } });
  return { flow, lock, deleter };
}

/**
 * The name a table has in a database: its new name, or the old one of the two German tables.
 * @param {DatabaseSync} db database
 * @param {string} table new name
 * @returns {string|null} null when neither exists
 */
export function tableIn(db, table) {
  const old = Object.entries(D4_TABLES).find(([, now]) => now === table)?.[0];
  const have = tablesOf(db);
  return have.includes(table) ? table : (old && have.includes(old) ? old : null);
}

/**
 * What a database file holds of the 31 names: which columns exist (with their table), the 31 columns as they are filled (values by position, so the same under
 * old and new names), the table names, and the version.
 * @param {string} file database file
 * @returns {{ columns: string[], tables: string[], filled: string, version: number }}
 */
export function d4Snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const out = { columns: /** @type {string[]} */ ([]), tables: /** @type {string[]} */ ([]), filled: /** @type {string[]} */ ([]) };
    for (const [table, map] of Object.entries(d4Names())) addTable(db, out, table, map);
    return { columns: out.columns, tables: out.tables, filled: out.filled.join('\n'), version: Number(db.prepare('PRAGMA user_version').get()?.user_version) };
  } finally { db.close(); }
}

/**
 * Add one table to a snapshot: its columns, and its D4 columns as filled (an old column next to its new one is a duplicate, not data).
 * @param {DatabaseSync} db database
 * @param {{ columns: string[], tables: string[], filled: string[] }} out snapshot being built
 * @param {string} table new name
 * @param {Record<string, string>} map old → new column
 * @returns {void}
 */
function addTable(db, out, table, map) {
  const real = tableIn(db, table);
  if (!real) { out.filled.push(`${table}:-`); return; }
  const names = columnsOf(db, real);
  out.tables.push(real);
  out.columns.push(...names.map((n) => `${table}.${n}`));
  const cols = Object.entries(map).map(([old, now]) => `"${names.includes(now) ? now : old}"`).join(', ');
  out.filled.push(JSON.stringify(db.prepare(`SELECT ${cols} FROM "${real}" ORDER BY rowid`).all().map((r) => Object.values(r))));
}

/**
 * Put a recognisable value into the first row of each given column (`table.column` names, any table name in this database), as the previous app leaves
 * nothing there: used for the empty old columns it makes next to the new ones.
 * @param {string} file database file
 * @param {string[]} cols `table.column`
 * @returns {void}
 */
export function marksInto(file, cols) {
  const db = new DatabaseSync(file);
  for (const c of cols) {
    const [table, col] = c.split('.');
    const real = tableIn(db, table);
    const type = String(db.prepare(`PRAGMA table_info("${real}")`).all().find((x) => x.name === col)?.type);
    const value = /INT|REAL/i.test(type) ? '99' : "'nur-alt'";
    db.exec(`UPDATE "${real}" SET "${col}" = ${value} WHERE rowid = (SELECT MIN(rowid) FROM "${real}")`);
  }
  db.close();
}
