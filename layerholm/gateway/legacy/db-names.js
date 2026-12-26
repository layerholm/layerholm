// Gateway database: conversion between the German names (schema 5, previous gateway) and the English names (schema 6).
// Forward (`namesForward`): at the start of the gateway, one transaction, copy of the file before it (`.before-names`), PRAGMA user_version 6.
// Back (`namesBack`, switch --names-back): the same copy engine the other way round, schema 5 again, so the previous gateway can open the file.
// Method for both: the old tables get the prefix `mig_`, the target schema is created, every row is copied with its names and values translated,
// then the `mig_` tables are dropped. A table is never changed in place, so CHECK lists with old values need no special case and a fresh file and a
// converted file have the identical schema. Everything runs in one transaction with foreign keys off (a DROP would cascade otherwise); an abort at any
// point rolls back and leaves the old file untouched. The check `PRAGMA foreign_key_check` runs before the commit.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { EVENT_TABLE } from '../lib/sync-names.js';
import { BASE_SCHEMA, SCHEMA } from '../lib/db-schema.js';
import { LEGACY_SCHEMA_VERSION, legacyCreate, legacyUpgrade } from './db-legacy.js';

/** Value lists, German to English. Unknown values are copied unchanged (the CHECK of the target table then stops the conversion loudly). */
export const VALUES = Object.freeze({
  event: Object.freeze(Object.fromEntries(EVENT_TABLE.pairs)),
  state: Object.freeze({
    eingegangen: 'received', rueckfrage: 'query', angenommen: 'accepted', fertig: 'finished', abholbereit: 'ready_for_pickup', abgeholt: 'collected',
    abgelehnt: 'rejected', zurueckgezogen: 'withdrawn',
  }),
  party: Object.freeze({ gast: 'guest', werkstatt: 'workshop' }),
  messageKind: Object.freeze({ frage: 'question', info: 'info', aenderung: 'change' }),
  account: Object.freeze({ aktiv: 'active', gesperrt: 'blocked' }),
  appointment: Object.freeze({ vorgeschlagen: 'proposed', bestaetigt: 'confirmed' }),
  scan: Object.freeze({ sauber: 'clean', uebersprungen: 'skipped', fehler: 'error' }),
  appStatus: Object.freeze({ offen: 'open', geprueft: 'checked', abgelehnt: 'rejected' }),
  fileKind: Object.freeze({ modell: 'model' }),
  quotaKind: Object.freeze({ upload_wunsch: 'upload_wish', bytes_konto: 'bytes_account', hinweis: 'hint' }),
  ipKind: Object.freeze({
    anmeldung_ok: 'login_ok', anmeldung_fehlgeschlagen: 'login_failed', anmeldung_gesperrt: 'login_blocked', einladung_gesperrt: 'invitation_blocked',
    einladung_fehlgeschlagen: 'invitation_failed', konto_angelegt: 'account_created', bremse_greift: 'throttle_hit',
  }),
  settingKey: Object.freeze({
    funktion_wuensche: 'feature_wishes', funktion_bilder: 'feature_images', funktion_katalog: 'feature_catalog', funktion_abholung: 'feature_pickup',
    angebot: 'offer', katalog: 'catalog', loesch_tage: 'delete_days', zeitzone: 'timezone', sicherung_monate: 'backup_months', ip_tage: 'ip_days',
    app_loeschen: 'app_delete', absicherung: 'protection', von_aussen: 'from_outside', gast_kunden: 'guests_are_customers',
    werkstatt: 'workshop', kontakt: 'contact', recht_impressum: 'legal_imprint', recht_datenschutz: 'legal_privacy', notfall_sperre: 'emergency_lock',
  }),
});

/**
 * Tables in the order of copying (parents before children). Column: [german, english] or [german, english, value list].
 * @type {ReadonlyArray<{ de: string, en: string, cols: ReadonlyArray<readonly [string, string, string?]>, sequence?: boolean }>}
 */
export const TABLES = Object.freeze([
  { de: 'konten', en: 'accounts', cols: [['id', 'id'], ['ext_id', 'ext_id'], ['name', 'name'], ['name_klein', 'name_lower'], ['pass_hash', 'pass_hash'],
    ['kennwort_stark', 'strong_password'], ['totp_secret', 'totp_secret'], ['totp_last', 'totp_last'], ['recovery_hashes', 'recovery_hashes'],
    ['status', 'status', 'account'], ['laeuft_ab_am', 'expires_at'], ['dauerhaft', 'permanent'], ['created_at', 'created_at'], ['last_login', 'last_login']] },
  { de: 'wuensche', en: 'wishes', cols: [['ref', 'ref'], ['konto_id', 'account_id'], ['titel', 'title'], ['link', 'link'], ['farben', 'colors'],
    ['material', 'material'], ['anzahl', 'quantity'], ['notiz', 'note'], ['zweck', 'purpose'], ['antworten_katalog', 'catalog_answers'], ['vorschlag', 'proposal'],
    ['katalog_version', 'catalog_version'], ['wunsch_bis', 'wish_until'], ['stand', 'state', 'state'], ['rev', 'rev'], ['app_rev', 'app_rev'],
    ['teile_fertig', 'parts_done'], ['teile_gesamt', 'parts_total'], ['gast_gelesen_bis', 'guest_read_until'], ['created_at', 'created_at'],
    ['updated_at', 'updated_at'], ['abhol_hinweis', 'pickup_note'], ['abholbereit_am', 'ready_at'], ['termin_tag', 'appointment_day'],
    ['termin_zeit', 'appointment_time'], ['termin_von', 'appointment_by', 'party'], ['termin_stand', 'appointment_state', 'appointment'],
    ['reject_reason', 'reject_reason'], ['parts', 'parts']] },
  { de: 'nachrichten', en: 'messages', sequence: true, cols: [['id', 'id'], ['wunsch_ref', 'wish_ref'], ['von', 'sender', 'party'], ['text', 'text'],
    ['created_at', 'created_at'], ['app_msg_id', 'app_msg_id'], ['art', 'kind', 'messageKind']] },
  { de: 'dateien', en: 'files', cols: [['id', 'id'], ['konto_id', 'account_id'], ['wunsch_ref', 'wish_ref'], ['art', 'kind', 'fileKind'],
    ['name_original', 'original_name'], ['groesse', 'size'], ['sha256', 'sha256'], ['scan_status', 'scan_status', 'scan'], ['pfad', 'path'],
    ['app_status', 'app_status', 'appStatus'], ['app_grund', 'app_reason'], ['erzeugt_am', 'created_at'], ['abgeholt_am', 'collected_at']] },
  { de: 'wunsch_fotos', en: 'wish_photos', cols: [['wunsch_ref', 'wish_ref'], ['typ', 'type'], ['bytes', 'bytes'], ['sha256', 'sha256'],
    ['groesse', 'size'], ['erzeugt_am', 'created_at']] },
  { de: 'guest_images', en: 'guest_images', cols: [['id', 'id'], ['account_id', 'account_id'], ['wish_ref', 'wish_ref'], ['message_id', 'message_id'],
    ['type', 'type'], ['bytes', 'bytes'], ['sha256', 'sha256'], ['size', 'size'], ['width', 'width'], ['height', 'height'], ['created_at', 'created_at']] },
  { de: 'ereignisse', en: 'events', sequence: true, cols: [['seq', 'seq'], ['art', 'kind', 'event'], ['wunsch_ref', 'wish_ref'], ['konto_id', 'account_id'],
    ['nutzlast', 'payload'], ['quittiert', 'acked'], ['erzeugt_am', 'created_at']] },
  { de: 'nonces', en: 'nonces', cols: [['nonce', 'nonce'], ['bis', 'until']] },
  { de: 'lebenszeichen', en: 'heartbeat', cols: [['id', 'id'], ['app_zuletzt', 'app_last'], ['schluessel_version', 'key_version']] },
  { de: 'einstellungen', en: 'settings', cols: [['schluessel', 'key', 'settingKey'], ['wert', 'value']] },
  { de: 'einladungen', en: 'invitations', cols: [['token_hash', 'token_hash'], ['name', 'name'], ['ext_id', 'ext_id'], ['gueltig_bis', 'valid_until'],
    ['konto_laeuft_ab_am', 'account_expires_at'], ['aktiv', 'active'], ['dauerhaft', 'permanent'], ['benutzt_am', 'used_at']] },
  { de: 'sitzungen', en: 'sessions', cols: [['token_hash', 'token_hash'], ['konto_id', 'account_id'], ['created_at', 'created_at'], ['last_seen', 'last_seen'],
    ['gueltig_bis', 'valid_until'], ['aussen', 'outside'], ['mfa', 'mfa']] },
  { de: 'befehle_gesehen', en: 'seen_commands', cols: [['befehl_id', 'command_id'], ['zeit', 'time']] },
  { de: 'kontingent', en: 'quota', cols: [['art', 'kind', 'quotaKind'], ['schluessel', 'key'], ['tag', 'day'], ['wert', 'value']] },
  { de: 'ip_protokoll', en: 'ip_log', sequence: true, cols: [['id', 'id'], ['zeit', 'time'], ['art', 'kind', 'ipKind'], ['adresse', 'address'], ['ext_id', 'ext_id']] },
  { de: 'wunsch_anfragen', en: 'wish_requests', cols: [['konto_id', 'account_id'], ['anfrage_id', 'request_id'], ['ref', 'ref'], ['created_at', 'created_at']] },
  { de: 'einladung_dauer', en: 'invitation_duration', cols: [['token_hash', 'token_hash'], ['tage', 'days']] },
]);

/** Suffix of the file copy made before the forward conversion */
export const BACKUP_SUFFIX = '.before-names';

/**
 * The value list as reversed lookup.
 * @param {string} list name in VALUES
 * @param {boolean} forward true: German to English
 * @returns {Record<string, string>}
 */
function lookup(list, forward) {
  const map = /** @type {Record<string, string>} */ (/** @type {any} */ (VALUES)[list]);
  return forward ? map : Object.fromEntries(Object.entries(map).map(([german, english]) => [english, german]));
}

/**
 * SQL expression that reads one source column and translates its value.
 * @param {string} column source column
 * @param {string|undefined} list value list or undefined
 * @param {boolean} forward
 * @returns {string}
 */
function expression(column, list, forward) {
  if (!list) return `"${column}"`;
  const when = Object.entries(lookup(list, forward)).map(([from, to]) => `WHEN '${from}' THEN '${to}'`).join(' ');
  return `CASE "${column}" ${when} ELSE "${column}" END`;
}

/**
 * Does the table exist?
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} name
 * @returns {boolean}
 */
function hasTable(db, name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

/**
 * Which names does the file carry?
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {'german'|'english'|'empty'}
 */
export function namesOf(db) {
  if (hasTable(db, 'konten') || hasTable(db, 'wuensche')) return 'german';
  return hasTable(db, 'accounts') ? 'english' : 'empty';
}

/**
 * Move every table of the source schema out of the way (prefix `mig_`) and drop its indexes.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward
 * @returns {string[]} the names of the moved tables
 */
function moveAway(db, forward) {
  const moved = [];
  for (const table of TABLES) {
    const name = forward ? table.de : table.en;
    if (!hasTable(db, name)) continue;
    for (const index of db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND tbl_name = ?").all(name)) {
      db.exec(`DROP INDEX "${index.name}"`);
    }
    db.exec(`ALTER TABLE "${name}" RENAME TO "mig_${name}"`);
    moved.push(name);
  }
  return moved;
}

/**
 * Copy one table with names and values translated; keep the counter of an AUTOINCREMENT table (an event number is never used twice).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {(typeof TABLES)[number]} table
 * @param {boolean} forward
 * @returns {void}
 */
function copyTable(db, table, forward) {
  const from = forward ? table.de : table.en;
  const to = forward ? table.en : table.de;
  const have = new Set(db.prepare(`PRAGMA table_info("mig_${from}")`).all().map((c) => String(c.name)));
  const cols = table.cols.filter((c) => have.has(forward ? c[0] : c[1]));
  const target = cols.map((c) => `"${forward ? c[1] : c[0]}"`).join(', ');
  const source = cols.map((c) => expression(forward ? c[0] : c[1], c[2], forward)).join(', ');
  db.exec(`INSERT INTO "${to}" (${target}) SELECT ${source} FROM "mig_${from}"`);
  if (!table.sequence) return;
  const row = /** @type {{ seq: number }|undefined} */ (db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(`mig_${from}`));
  db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run(to);
  if (row) db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(to, row.seq);
}

/**
 * Copy every moved table into the new layout, then drop the moved copies.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string[]} moved names of the tables that were moved to mig_*
 * @param {boolean} forward true: German to English
 * @param {() => void} step called after every part
 * @returns {void}
 */
function copyAll(db, moved, forward, step) {
  for (const table of TABLES) {
    if (!moved.includes(forward ? table.de : table.en)) continue;
    copyTable(db, table, forward);
    step();
  }
  for (const name of moved) { db.exec(`DROP TABLE "mig_${name}"`); step(); }
}

/**
 * One conversion in one transaction (foreign keys off while it runs).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {boolean} forward true: German to English
 * @param {{ step?: () => void }} [opt] step: called after every part (tests abort here)
 * @returns {number} number of tables converted
 */
function convert(db, forward, { step = () => {} } = {}) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN IMMEDIATE');
  try {
    const moved = moveAway(db, forward);
    step();
    if (forward) db.exec(SCHEMA); else legacyCreate(db);
    step();
    copyAll(db, moved, forward, step);
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length) throw new Error(`foreign key check failed after the conversion (${broken.length} rows)`);
    db.exec(`PRAGMA user_version = ${forward ? BASE_SCHEMA : LEGACY_SCHEMA_VERSION}`); // later steps follow in openDb (lib/db-steps.js)
    db.exec('COMMIT');
    return moved.length;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back: the error e counts */ }
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

/**
 * Copy the database before the conversion with VACUUM INTO (consistent, WAL included). A failing copy stops the start.
 * No fs.copyFileSync here: libuv calls fchown, which the service's SystemCallFilter (~@privileged) answers with SIGSYS.
 * A leftover copy (e.g. empty after an aborted start) is replaced.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} file
 * @returns {string} path of the copy
 */
export function backupBefore(db, file) {
  const copy = `${file}${BACKUP_SUFFIX}`;
  fs.rmSync(copy, { force: true });
  db.prepare('VACUUM INTO ?').run(copy);
  return copy;
}

/**
 * German names to English names, if the file still has the German ones (otherwise nothing happens). Safe to run at every start.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} file path of the file, or ':memory:' (no copy then)
 * @param {{ step?: () => void, log?: (line: string) => void }} [opt]
 * @returns {boolean} true if the file was converted
 */
export function namesForward(db, file, { step, log = () => {} } = {}) {
  if (namesOf(db) !== 'german') return false;
  const line = /** @type {{ user_version: number }} */ (db.prepare('PRAGMA user_version').get());
  if (Number(line.user_version) < LEGACY_SCHEMA_VERSION) legacyUpgrade(db, Number(line.user_version));
  const copy = file === ':memory:' ? null : backupBefore(db, file);
  const count = convert(db, true, { step });
  log(`Datenbank der Pforte auf englische Namen umgestellt (${count} Tabellen${copy ? `, Kopie vorher: ${copy}` : ''}).`);
  return true;
}

/**
 * English names back to the German names of schema 5 (the way back to the previous gateway). The file must not be open elsewhere.
 * @param {string} file path of the database file
 * @param {{ step?: () => void, log?: (line: string) => void }} [opt]
 * @returns {boolean} true if the file was converted back
 */
export function namesBack(file, { step, log = () => {} } = {}) {
  if (!fs.existsSync(file)) return false;
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    if (namesOf(db) !== 'english') return false;
    const count = convert(db, false, { step });
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    log(`Datenbank der Pforte zurück auf die deutschen Namen (${count} Tabellen); die vorige Pforte kann sie wieder öffnen.`);
    return true;
  } finally { db.close(); }
}
