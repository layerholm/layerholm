// german-all: allow legacy names (this test uses old names as test data: aliases, old stored words and the way back)
// R32 stage 2: An installation with the old German names starts with the new state and migrates.
// Fixture tests/fixtures/old-state/names-old.db: database of the state before R32 (de23904) with rows in every renamed table, the
// old setting keys and columns. Plus the old data folder layout and an old environment variable.
// Checked: all names new, no old ones left, row counts and samples equal, second start changes nothing (control check: the same checker
// reports the unstarted fixture as old), backup before the switch present, old variable with log line. Run: node tests/old-names-legacy-test.mjs
import { NAMES_VERSION } from '../layerholm/lib/db/names-migration.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, tempDir, TESTS, APP_URL } from './helpers.mjs';

/** Old word of the protection level -> new word (the table of step 14) */
const PROTECTION = JSON.parse(fs.readFileSync(new URL('../layerholm/legacy/stored-keys-p2.json', import.meta.url), 'utf8')).protection;

const FIX = path.join(TESTS, 'fixtures', 'old-state', 'names-old.db');
/** Settings that the running app itself keeps updating after start (backup state): only their presence is checked */
const APP_WRITES = new Set(['backup_receipts_full', 'backup_media_skipped', 'backup_receipts_new_only', 'offsite_media', 'backup_media', 'backup_nas_space',
  'backup_levels', 'complete_status', 'receipt_archive_status', 'device_id']);
const { TABLE_RENAMES: ALL_TABLES, COLUMN_RENAMES: ALL_COLUMNS, SETTING_RENAMES } = await import(`${APP_URL}/lib/db/names-migration.js`);
/** Tables the old fixture does not have: the gateway modules make them at run time (D4), so the move makes no empty table */
const LATER = new Set(['pforte_dateien', 'pforte_geloescht', 'gateway_files', 'gateway_deleted']);
const TABLE_RENAMES = Object.fromEntries(Object.entries(ALL_TABLES).filter(([old]) => !LATER.has(old)));
const COLUMN_RENAMES = Object.fromEntries(Object.entries(ALL_COLUMNS).filter(([table]) => !LATER.has(table)));

/**
 * Read the database (read only), return the result of the function.
 * @param {string} file database file
 * @param {(db: DatabaseSync) => any} fn evaluation
 * @returns {any}
 */
function look(file, fn) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return fn(db); } finally { db.close(); }
}

/**
 * Image of the fixture before the start: row count per table (under the old name), all settings (old key → value).
 * @returns {{ rows: Record<string, number>, settings: Record<string, string>, users: string }}
 */
function before() {
  return look(FIX, (db) => ({
    rows: Object.fromEntries(Object.keys(TABLE_RENAMES).map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n])),
    settings: Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value])),
    users: JSON.stringify(db.prepare('SELECT name, gesperrt_at, verlaengert_at FROM users ORDER BY id').all()),
  }));
}

/**
 * Check tables: old gone, new there, row counts equal.
 * @param {DatabaseSync} db
 * @param {ReturnType<typeof before>} was snapshot of the fixture
 * @returns {string[]}
 */
function tableProblems(db, was) {
  const out = [];
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
  for (const [old, now] of Object.entries(TABLE_RENAMES)) {
    if (tables.has(old)) out.push(`Tabelle ${old} noch da`);
    if (!tables.has(now)) { out.push(`Tabelle ${now} fehlt`); continue; }
    const n = db.prepare(`SELECT COUNT(*) AS n FROM ${now}`).get().n;
    if (n !== was.rows[old]) out.push(`${now}: ${n} statt ${was.rows[old]} Zeilen`);
  }
  return out;
}

/** Columns of wishes that only the gate integration creates (the fixture does not know them, the switch creates no empty new column) */
const GATEWAY_ONLY = new Set(['gateway_ref', 'gateway_rev', 'gateway_sent', 'gateway_msg_until', 'gateway_guest_msg_until', 'ready_for_pickup', 'pickup_hint', 'appointment_day',
  'appointment_time', 'appointment_by', 'appointment_state', 'finished_photo', 'finished_photo_sent']);

/**
 * Check columns: old gone, new there.
 * @param {DatabaseSync} db
 * @returns {string[]}
 */
function columnProblems(db) {
  const pairs = Object.entries(COLUMN_RENAMES).flatMap(([table, map]) => Object.entries(map).map(([old, now]) => ({ table, old, now })));
  return pairs.flatMap(({ table, old, now }) => {
    const have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (table === 'wishes' && GATEWAY_ONLY.has(now) && !have.includes(now)) return have.includes(old) ? [`Spalte ${table}.${old} noch da`] : [];
    return [...(have.includes(old) ? [`Spalte ${table}.${old} noch da`] : []), ...(have.includes(now) ? [] : [`Spalte ${table}.${now} fehlt`])];
  });
}

/** Settings whose stored words move in step 16 */
const VALUE_MOVED = new Set(['usage_type', 'complete_plan', 'receipt_archive', 'receipt_archive_status']);
/**
 * Value unchanged? K1: Besides the English fields, the encryption setting carries the old ones as an echo; the old ones must be unchanged.
 * @param {string} key Key after the start
 * @param {string} now Value after the start
 * @param {string} was value of the fixture
 * @returns {boolean}
 */
function sameValue(key, now, was) {
  // step 14 moves the word of the protection level (plain or JSON text) into English
  if (key === 'gateway_protection') { const word = was.replaceAll('"', ''); return now.replaceAll('"', '') === (PROTECTION[word] ?? word); }
  if (VALUE_MOVED.has(key)) return true; // step 16 moves the words inside these (tests/unit/backup-words-legacy.test.mjs, names-p4-legacy.test.mjs)
  if (key !== 'backup_encryption') return now === was;
  const after = JSON.parse(now), before = JSON.parse(was);
  return Object.keys(before).every((k) => JSON.stringify(after[k]) === JSON.stringify(before[k]));
}

/**
 * Check settings and accounts: old keys gone, values equal, column values of the accounts equal.
 * @param {DatabaseSync} db
 * @param {ReturnType<typeof before>} was snapshot of the fixture
 * @returns {string[]}
 */
function settingProblems(db, was) {
  const out = [];
  const keys = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  for (const [old, now] of Object.entries(SETTING_RENAMES)) {
    if (old in keys) out.push(`Schlüssel ${old} noch da`);
    if (was.settings[old] === undefined) continue;
    if (!(now in keys)) out.push(`Schlüssel ${now} fehlt`);
    else if (!APP_WRITES.has(now) && !sameValue(now, keys[now], was.settings[old])) out.push(`Schlüssel ${now}: Wert geändert`);
  }
  const old = db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'gesperrt_at');
  const pick = old ? 'gesperrt_at, verlaengert_at' : 'blocked_at AS gesperrt_at, extended_at AS verlaengert_at';
  const users = JSON.stringify(db.prepare(`SELECT name, ${pick} FROM users ORDER BY id`).all());
  if (users !== was.users) out.push(`Konten: ${users}`);
  return out;
}

/**
 * Checker: returns the list of violations against the new state (empty = everything migrated, nothing lost).
 * @param {string} file database file
 * @param {ReturnType<typeof before>} was snapshot of the fixture
 * @returns {string[]}
 */
function problems(file, was) {
  return look(file, (db) => [...tableProblems(db, was), ...columnProblems(db), ...settingProblems(db, was)]);
}

/**
 * Fingerprint of the whole content (schema and all rows except sessions and log) – a second start must change nothing.
 * @param {string} file database file
 * @returns {string} Checksum
 */
function fingerprint(file) {
  return look(file, (db) => {
    const hash = crypto.createHash('sha256');
    for (const o of db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()) {
      hash.update(`${o.type}|${o.name}|${o.sql}\n`);
      if (o.type !== 'table' || ['sessions', 'app_log'].includes(o.name)) continue;
      const rows = db.prepare(`SELECT * FROM "${o.name}"`).all().filter((r) => o.name !== 'settings' || !APP_WRITES.has(r.key));
      hash.update(JSON.stringify(rows));
    }
    return hash.digest('hex');
  });
}

/**
 * A second stop() after the restart may fail (the process has already ended then).
 * @param {Promise<unknown>} p
 * @returns {Promise<void>}
 */
async function quiet(p) {
  try { await p; } catch { /* process already ended */ }
}

const was = before();
const unstarted = problems(FIX, was);
ok(unstarted.length > 20, `Gegenprobe: ohne Umstieg meldet der Prüfer die alte Fixture (${unstarted.length} Verstöße, z. B. ${unstarted[0]})`);

const data = tempDir('lh-names-');
fs.copyFileSync(FIX, path.join(data, 'layerholm.db'));
for (const d of ['kaufbelege', 'fotos', 'archiv']) { fs.mkdirSync(path.join(data, d)); fs.writeFileSync(path.join(data, d, 'probe.txt'), d); }
const s = await startServer({ data, keepData: true, env: { DRUCKORDNER_PRIVAT: '0' } });
try {
  const dbFile = path.join(s.data, 'layerholm.db');
  const log = s.log();
  ok(/Umgebungsvariable DRUCKORDNER_PRIVAT ist veraltet, bitte PRINTFILES_PRIVATE/.test(log), 'alte Umgebungsvariable: Log-Zeile mit dem neuen Namen');
  ok(/Namen auf Englisch umgestellt: 17 Tabellen, 58 Spalten, 49 Einstellungen/.test(log), `Umstieg im Log (${(/Namen auf Englisch[^\n]*/.exec(log) || [''])[0]})`);
  const bad = problems(dbFile, was);
  ok(bad.length === 0, `nach dem Start: alle Tabellen, Spalten und Schlüssel neu, Zeilen und Werte gleich (${bad.slice(0, 3).join('; ') || 'keine Verstöße'})`);
  ok(look(dbFile, (db) => db.prepare('PRAGMA user_version').get().user_version) === NAMES_VERSION, 'Versionsnummer der Namen steht auf der aktuellen Version');
  const index = look(dbFile, (db) => db.prepare("SELECT name FROM sqlite_master WHERE type IN ('trigger','index')").all().map((r) => r.name));
  ok(['rechnungsnummer_merken', 'spools_wiegen_erledigt', 'calib_sorte', 'zubehoer_bestand_expense'].every((n) => !index.includes(n))
    && ['invoice_number_remember', 'spools_weigh_done', 'calib_sort', 'accessory_stock_expense'].every((n) => index.includes(n)), 'Trigger und Indizes unter neuem Namen');
  const folders = { 'purchase-receipts': 'kaufbelege', photos: 'fotos', archive: 'archiv' };
  ok(Object.entries(folders).every(([now, old]) => fs.readFileSync(path.join(s.data, now, 'probe.txt'), 'utf8') === old), 'alte Ordner umbenannt, Inhalt gleich');
  const saved = fs.readdirSync(path.join(s.data, 'backups'));
  ok(saved.length > 0, `Sicherung vor dem Umstieg angelegt (${saved.join(', ')})`);
  await s.stop(); // stop first: the fingerprint must not arise next to running background work (backup state)
  const first = fingerprint(dbFile);
  const s2 = await startServer({ data, keepData: true, env: { DRUCKORDNER_PRIVAT: '0' } });
  try {
    ok(!/Namen auf Englisch umgestellt/.test(s2.log()), 'zweiter Start: keine Umstellung mehr');
    ok(problems(dbFile, was).length === 0, 'zweiter Start: weiter alles neu');
    await s2.stop();
    ok(fingerprint(dbFile) === first, 'zweiter Start ändert nichts (Schema und alle Zeilen gleich)');
  } finally { await quiet(s2.stop()); }
} finally { await quiet(s.stop()); }

// --- Restore an old backup (database with old names) into an installation with new names
const restoreDir = tempDir('lh-names-restore-');
/** @type {DatabaseSync|undefined} */
let db;
try {
  const target = path.join(restoreDir, 'layerholm.db');
  const src = new DatabaseSync(path.join(data, 'layerholm.db'));
  src.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  src.close();
  fs.copyFileSync(path.join(data, 'layerholm.db'), target);
  const old = path.join(restoreDir, 'sicherung-alt.db');
  fs.copyFileSync(FIX, old);
  db = new DatabaseSync(target);
  for (const now of Object.values(TABLE_RENAMES)) db.exec(`DELETE FROM ${now}`);
  db.prepare("UPDATE settings SET value = '99' WHERE key = 'gateway_delete_days'").run();
  /** A transaction around fn. @param {() => void} fn */
  function transaction(fn) {
    db.exec('BEGIN');
    try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  const { createTrash } = await import(`${APP_URL}/lib/db/trash.js`);
  const { HttpError } = await import(`${APP_URL}/lib/http/http-error.js`);
  const trash = createTrash({ db, HttpError, transaction });
  const done = trash.restoreBackup(old, { keepCredentials: false });
  const after = Object.fromEntries(Object.entries(TABLE_RENAMES).map(([o, now]) => [o, db.prepare(`SELECT COUNT(*) AS n FROM ${now}`).get().n]));
  ok(done.tables > 30, `alte Sicherung zurückgespielt (${done.tables} Tabellen)`);
  const differ = Object.keys(was.rows).filter((t) => t !== 'ki_jobs' && after[t] !== was.rows[t]); // ki_jobs: AI jobs deliberately stay as they are on restore
  ok(differ.length === 0, `alte Tabellen landen in den neuen: gleiche Zeilenzahlen (${differ.join(', ') || 'alle gleich'})`);
  ok(db.prepare("SELECT value FROM settings WHERE key = 'gateway_delete_days'").get()?.value === was.settings.pforte_loesch_tage
    && !db.prepare("SELECT 1 FROM settings WHERE key = 'pforte_loesch_tage'").get(), 'alte Einstellungsschlüssel der Sicherung heißen danach neu, Werte gleich');
  ok(db.prepare('SELECT gesperrt FROM (SELECT blocked_at AS gesperrt FROM users)').get()?.gesperrt === '2026-12-03', 'alte Spalte (users.gesperrt_at) landet in blocked_at');
  ok(db.prepare('SELECT sort_key FROM sort_tags').get()?.sort_key === 'prusa|pla|rot', 'alte Spalte sorte_key landet in sort_key');
} finally { db?.close(); fs.rmSync(restoreDir, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true }); }
