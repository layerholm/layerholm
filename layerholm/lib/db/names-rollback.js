// Rollback to the previous version, which does not know the new names (test run 12: bt12-1, bt12-3, bt12-7, f12-2, a12b-2).
// The previous version (without lib/db/names-migration.js) reads only the old German names. If it runs on the migrated database, it silently turns
// off backup encryption, creates empty old tables next to the full ones and deletes guests of the gateway. So the rollback restores
// the state from before the update (the copy with marker file ".names" (earlier '.namen'), lib/db/names-before.js) and restores the old folder names.
// The running database stays as 'vorher-rueckweg-….db' (encrypted if encryption is on) and can be restored in the new
// version. Called from install.sh (--rollback and roll back) and by hand (Windows, see LEGACY-NAMES.md, way back before 15 Dec 2026):
//   node lib/db/names-rollback.js --data <data folder> --previous <folder of the previous version> [--check | --yes | --auto] [--drop-aside]
// The old switches '--vorige', '--pruefen' and '--ja' still work (hint and entry in legacy-names.tsv, lib/core/legacy-flags.js).
// Second path, `--values-back` (E1b3, F3): if the previous version knows the English table names but not all English values (NAMES_VERSION 1: none, 2: without document types),
// only the values it does not know are reset (state 2: only the document types), in place (one transaction, backup first), nothing is lost:
//   node lib/db/names-rollback.js --data <data folder> (--previous <folder of the previous version> | --names-version <number>) [--check]
// Step by step (P0a): columns, tables and setting keys whose new name comes from a later NAMES_VERSION than that of the previous version
// (COLUMN_SINCE, TABLE_SINCE, SETTING_SINCE in names-migration.js) are renamed back by the same run (lib/db/names-steps.js). install.sh --rollback and
// rollback-windows.ps1 call only --values-back on "nothing needed" (return 3 from --check): so the rollback of the names runs there.
// Return: 0 done/nothing needed, 2 confirmation missing, 3 not needed (--check), 4 needed but no copy, 5 password missing, 1 error (EXIT).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { DB_NAME } from './database-name.js';
import { NAMES_VERSION, TABLES_VERSION, RULES, namesAsideDrop, oldTableName, oldColumnName } from './names-migration.js';
import { stepsBack, stepsBackList } from './names-steps.js';
import { asideDropMore } from './names-aside.js';
import { oldValue, valuesMigrationNeeded, valuesRename, defaultsRename, trashBack } from './values-migration.js';
import { markRead, plainFile, NAMES_MARKS, OPEN_MARKS, beforeCopiesBack, beforeNameFor } from './names-before.js';
import { ROLLBACK_PREFIX, UPDATE_RE, beforeOld } from '../core/package-names.js';
import { createDeleteList, deleteListBack } from './delete-list.js';
import { SETTING_VALUES_SINCE } from './values-json.js';
import { guestDataRemove } from '../guests/guest-data.js';
import { isEncrypted, decrypt, EncryptionError } from '../auth/encryption.js';
import { encryptionRead, encryptionOldForm } from '../auth/backup-setting.js';
import { beforeEncrypt, keyForWritingDatabase } from '../core/package-info.js';
import { dataFoldersBack, filesUnknownTo, OLD_FOLDERS } from '../core/data-names.js';
import { p2FilesBack } from './names-p2-step.js';
import { newFilesBack } from './files-back.js';
import { previewsBack } from '../library/library-legacy.js';
import { legacyFlagsTranslate } from '../core/legacy-flags.js';
import { hasTestData, purgeTestData, TEST_SINCE } from '../billing/test-data.js';
import { plural } from '../util/util.js';
import { isContainer } from '../http/listen-scope.js';

/** Old names for the way back (lib/db/legacy/rollback-names.json) */
const OLD = JSON.parse(fs.readFileSync(new URL('./legacy/rollback-names.json', import.meta.url), 'utf8'));
/** Old command-line switches and their new names (R32 E1c-b). */
export const OLD_FLAGS = OLD.flags;
/** Return values of the command line */
/** Default timeout of the password prompt in seconds */
const PROMPT_TIMEOUT_DEFAULT_S = 120;
/** Milliseconds per second */
const MS_PER_SECOND = 1000;
/** Start of every SQLite file */
const SQLITE_MAGIC = 'SQLite format 3\0';
const EXIT = { failed: 1, noConfirm: 2, notNeeded: 3, noCopy: 4, noPassword: 5 };
/** Permission bits of a file (without file type) */
const MODE_BITS = 0o777;
/** Permissions of the copy set aside: owner read and write, group read (like the other backups in the folder backups) */
const COPY_MODE = 0o640;
/** Names version of the first version with values-migration.js (E1b3); what a file without a readable number counts as */
const VALUES_VERSION = 2;
/** NAMES_VERSION of the first version with the fonts folder and the current thumbnail name */
const FONTS_SINCE = 20;
/** Setting of the encryption in the previous version */
const OLD_ENCRYPTION = OLD.encryptionSetting;

/**
 * Read the database (read only), return the result of the function.
 * @template T
 * @param {string} file database file
 * @param {(db: import('../core/types.js').Db) => T} fn evaluation
 * @returns {T}
 */
function look(file, fn) {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return fn(/** @type {any} */ (db)); } finally { db.close(); }
}

/** Name of the copy before the update: only a file name in the backup folder (before-update-<version>.db, earlier with the old prefix), never a path */
const COPY_NAME_RE = UPDATE_RE;

/**
 * Is the backup folder a real folder (not a link)? The rollback runs as root, the service user may write there.
 * @param {string} backupDir backup folder
 * @returns {boolean}
 */
function backupDirPlain(backupDir) {
  return !!fs.lstatSync(backupDir, { throwIfNoEntry: false })?.isDirectory();
}

/**
 * State before the switch: the newest copy with marker file in the backup folder. Valid only if copy and marker file are regular files (no links),
 * the copy has a name 'vorher-update-….db' and the marker file is strictly valid (names-before.js).
 * @param {string} backupDir backup folder
 * @returns {{ file: string, savedAt: string, fromVersion: string, encrypted: boolean }|null}
 */
export function copyFind(backupDir) {
  /** @type {string[]} */
  let names = [];
  if (!backupDirPlain(backupDir)) return null;
  try { names = fs.readdirSync(backupDir); } catch { return null; /* no backup folder */ }
  const found = names.flatMap((n) => NAMES_MARKS.filter((end) => n.endsWith(`.db${end}`)).map((end) => n.slice(0, -end.length)))
    .filter((n) => COPY_NAME_RE.test(n) && names.includes(n) && plainFile(path.join(backupDir, n)))
    .map((n) => ({ file: path.join(backupDir, n), mark: markRead(path.join(backupDir, n)) })).filter((c) => c.mark);
  found.sort((a, b) => String(b.mark?.savedAt).localeCompare(String(a.mark?.savedAt)));
  const best = found[0];
  return best?.mark ? { file: best.file, savedAt: best.mark.savedAt, fromVersion: best.mark.fromVersion, encrypted: isEncrypted(best.file) } : null;
}

/**
 * What the previous version understands of the names: the highest NAMES_VERSION in its names-migration.js, 0 without that file. A file whose number
 * cannot be read counts as VALUES_VERSION when the values step (values-migration.js) is next to it, else as 1. The decision rests on this ability of the previous
 * version, not on the version text: it holds for every version, whatever it is called.
 * @param {string} previousDir folder of the previous version
 * @returns {number} names version
 */
export function previousNamesVersion(previousDir) {
  const dir = path.join(previousDir, 'lib', 'db');
  if (!fs.existsSync(path.join(dir, 'names-migration.js'))) return 0;
  let source = '';
  try { source = fs.readFileSync(path.join(dir, 'names-migration.js'), 'utf8'); } catch { /* unreadable: decide below */ }
  const found = /export const NAMES_VERSION\s*=\s*(\d+)/.exec(source);
  if (found) return Number(found[1]);
  return fs.existsSync(path.join(dir, 'values-migration.js')) ? VALUES_VERSION : TABLES_VERSION;
}

/**
 * What the rollback has to do.
 * @param {{ dataDir: string, previousDir: string, rules?: import('./names-migration.js').NameRules }} where data folder and folder of the previous version;
 *   rules: own renames (tests)
 * @returns {{ needed: boolean, reason: string, copy: ReturnType<typeof copyFind>, foldersBack?: boolean, filesBack?: string[], stepsBack?: number }} stepsBack: names the
 *   previous version does not know yet (later steps); no copy is restored for them, `--values-back` renames them back in place (P0a). filesBack: old names of
 *   data files the previous version reads under the old name (E2-Rest, 16.12.2026); foldersBack: the database needs no rollback, but
 *   folders with the new names may exist and the previous version reads the old ones (an update that stopped before the database switch, f12d3-1)
 */
export function rollbackPlan({ dataDir, previousDir, rules = RULES }) {
  /** @type {{ needed: boolean, copy: ReturnType<typeof copyFind>, foldersBack?: boolean }} */
  const none = { needed: false, copy: null };
  const file = path.join(dataDir, DB_NAME);
  if (previousNamesVersion(previousDir) >= TABLES_VERSION) {
    const steps = fs.existsSync(file) ? look(file, (db) => stepsBackList(db, previousNamesVersion(previousDir), rules).length) : 0;
    return { ...none, filesBack: filesUnknownTo(previousDir), stepsBack: steps, reason: 'Die vorige Fassung kennt die neuen Namen.' };
  }
  if (!fs.existsSync(file)) return { ...none, foldersBack: true, reason: 'Es gibt keine Datenbank.' };
  const version = look(file, (db) => Number(/** @type {{ user_version: number }} */ (db.prepare('PRAGMA user_version').get()).user_version));
  if (version < NAMES_VERSION) return { ...none, foldersBack: true, reason: 'Die Datenbank trägt noch die alten Namen.' };
  return { needed: true, reason: 'Die vorige Fassung kennt die neuen Namen der Datenbank nicht.', copy: copyFind(path.join(dataDir, 'backups')) };
}

/**
 * Does the previous version need the stored values turned back (it reads the German words only)? Decided by what the database holds: a new word in a
 * listed column. That also repairs a database a previous version has already started on (it had set user_version back to 1).
 * Names count as well (P0a): a table, column or setting whose new name is of a later NAMES_VERSION than the previous version's goes back by name.
 * @param {{ dataDir: string, previousDir?: string, namesVersion?: number, rules?: import('./names-migration.js').NameRules }} where data folder;
 *   previous folder or its names version; rules: own rename tables (tests)
 * @returns {{ needed: boolean, reason: string, known: number }} known: names version of the previous version
 */
export function valuesBackPlan({ dataDir, previousDir = '', namesVersion, rules = RULES }) {
  const known = namesVersion ?? previousNamesVersion(previousDir);
  const file = path.join(dataDir, DB_NAME);
  if (known >= rules.version) return { needed: false, known, reason: 'Die vorige Fassung kennt die neuen Werte.' };
  if (!fs.existsSync(file)) return { needed: false, known, reason: 'Es gibt keine Datenbank.' };
  const seen = look(file, (db) => ({ values: valuesMigrationNeeded(db, true, known), names: stepsBackList(db, known, rules).length > 0,
    test: known < TEST_SINCE && hasTestData(db) }));
  if (seen.test) return { needed: true, known, reason: 'Die vorige Fassung kennt den Testmodus nicht und würde Testrechnungen wie echte zeigen.' };
  if (!seen.values && !seen.names) return { needed: false, known, reason: 'Die Datenbank trägt keine neuen Werte und Namen.' };
  return { needed: true, known, reason: 'Die vorige Fassung kennt die neuen Werte oder Namen der Datenbank nicht.' };
}

/**
 * Local time for people: "15.12.2026 11:10" (the marker file stores UTC in ISO form).
 * @param {string} iso ISO timestamp
 * @returns {string} local date and time, or the input if it is not a date
 */
export function localTimeText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  /** Two digits. @param {number} n @returns {string} */
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * What to do without the copy. In a container (Docker, Home Assistant add-on) there is no Proxmox backup to name.
 * @returns {string}
 */
function noCopyAdvice() {
  if (!isContainer()) return 'spiele eine Sicherung des Rechners zurück (unter Proxmox das Proxmox-Backup) oder bleibe auf der neuen Fassung.';
  return 'spiele deine eigene Sicherung des Datenordners von vor dem Update zurück oder bleibe auf der neuen Fassung. '
    + 'Prüfe zuerst, ob hinter --previous wirklich der Programmordner der vorigen Fassung steht.';
}

/**
 * Warning text before the rollback.
 * @param {ReturnType<typeof rollbackPlan>} plan
 * @returns {string}
 */
export function rollbackWarning(plan) {
  if (!plan.copy) {
    return 'FEHLER: Die vorige Fassung braucht die Datenbank von vor dem Update, aber diese Kopie fehlt '
      + '(backups/before-update-….db oder, bei einem älteren Stand, vorher-update-….db, '
      + 'jeweils mit Datei „.names“ oder „.namen“). '
      + 'Ohne sie würde die vorige Fassung Gäste des Gast-Zugangs löschen und die Sicherungs-Verschlüsselung abschalten. Der Rückweg ist so nicht möglich; '
      + noCopyAdvice();
  }
  return `ACHTUNG: ${plan.reason} Der Rückweg spielt darum den Stand von vor dem Update zurück (gesichert am ${localTimeText(plan.copy.savedAt)}). `
    + 'Alles, was seit dem Update in Layerholm geändert oder angelegt wurde (Drucke, Projekte, Wünsche, Einstellungen), geht dabei verloren. '
    + 'Rechnungen, Zahlungen, Mahnungen und vergebene Rechnungsnummern bleiben erhalten, auch die seit dem Update gestellten (Belege gehen nie zurück). '
    + 'Gast-Konten, die du seit dem Update eingeladen hast, bleiben bestehen, damit Gast-Zugang und App zusammenpassen; ihre Wünsche liegen nur noch im Gast-Zugang. '
    + 'Auch der Stand der Zugänge geht zurück: Sitzungen, API-Schlüssel und Passwörter sind wieder so wie vor dem Update; '
    + 'was seitdem abgemeldet, widerrufen oder geändert wurde, gilt wieder. '
    + 'Gäste, die du seit dem Update gelöscht hast, bleiben gelöscht (die Löschliste wird auf den alten Stand angewendet). '
    + 'Der jetzige Stand bleibt als Sicherung „vorher-rueckweg-….db“ im Ordner backups liegen (verschlüsselt, wenn die Verschlüsselung an ist) '
    + 'und lässt sich in der neuen Fassung wieder zurückspielen. Die Verschlüsselung der Sicherungen bleibt an. Die Ordner im Datenordner bekommen ihre alten Namen zurück.';
}

/**
 * Timestamp for the file name: YYYY-MM-DD-hhmmss (local time).
 * @param {Date} d
 * @returns {string}
 */
function stamp(d) {
  const [day, time] = [d.toLocaleDateString('sv-SE'), d.toLocaleTimeString('sv-SE')];
  return `${day}-${time.replaceAll(':', '')}`;
}

/**
 * Set the running database aside: 'vorher-rueckweg-<time>.db', encrypted if encryption is on (then no plaintext remains).
 * @param {string} dataDir data folder
 * @returns {Promise<string>} path of the backup
 */
async function currentSetAside(dataDir) {
  const dir = path.join(dataDir, 'backups'), out = path.join(dir, `${ROLLBACK_PREFIX}${stamp(new Date())}.db`);
  if (fs.existsSync(dir) && !backupDirPlain(dir)) throw new Error('Der Ordner backups ist ein Link und wird nicht benutzt. Nichts wurde geändert.');
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${out}.tmp`;
  tempFresh(tmp, true);
  const key = look(path.join(dataDir, DB_NAME), (db) => keyForWritingDatabase(db)); // unusable: throws before a file is created (K1b)
  look(path.join(dataDir, DB_NAME), (db) => { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); });
  fs.renameSync(tmp, out);
  await beforeEncrypt(out, key, 'Die laufende Datenbank'); // if encrypting fails, it throws and deletes the plaintext (K1c): the rollback aborts, nothing is changed
  copyRights(out, dir);
  return out;
}

/**
 * Create the temp file fresh: whatever lies there, also a link to a foreign file, is removed (never follow the link, a12bd2-2).
 * @param {string} file temp file
 * @param {boolean} [empty] create anew and empty (exclusive, fails on a planted link)
 * @returns {void}
 */
function tempFresh(file, empty = false) {
  if (fs.lstatSync(file, { throwIfNoEntry: false })) fs.rmSync(file, { force: true });
  if (empty) fs.closeSync(fs.openSync(file, 'wx', COPY_MODE));
}

/**
 * Owner and permissions of the copy like those of the other backups: owner of the folder backups, group read, nobody else (bt12d2-3).
 * @param {string} file copy
 * @param {string} dir backup folder
 * @returns {void}
 */
function copyRights(file, dir) {
  try { const st = fs.statSync(dir); fs.chownSync(file, st.uid, st.gid); } catch { /* no root or Windows: the owner stays that of the caller */ }
  try { fs.chmodSync(file, COPY_MODE); } catch { /* Windows does not know these permissions */ }
}

/** The delete list runs in its own transaction around everything: no second BEGIN. @param {() => void} fn evaluation @returns {void} */
function runNow(fn) { fn(); }

/**
 * Apply the delete list to the restored database (k12d2-1): guests, customers and wishes deleted since the update are in the file
 * delete-list.json next to the database, not in the old copy. The previous version applies the list only on restore, never at start;
 * so it happens here, before the swap. The database still carries the old names; the delete paths check each table before access.
 * @param {string} file database to restore (old names)
 * @param {string} dataDir data folder (with delete-list.json)
 * @param {string|undefined} installation id of this installation (setting installation_id) from the running database
 * @returns {number} entries deleted again
 * @throws {Error} list unreadable (then nothing is changed)
 */
function deletionsApply(file, dataDir, installation) {
  const db = /** @type {import('../core/types.js').Db} */ (/** @type {unknown} */ (new DatabaseSync(file)));
  try {
    if (installation && !db.prepare("SELECT 1 FROM settings WHERE key = 'installation_id'").get()) {
      db.prepare("INSERT INTO settings (key, value) VALUES ('installation_id', ?)").run(installation);
    }
    const list = createDeleteList({ db, DATA_DIR: dataDir, transaction: runNow, deleteGuestData: (id) => guestDataRemove(db, dataDir, id) });
    db.exec('BEGIN IMMEDIATE');
    try {
      const n = list.applyList();
      guestRowsDrop(db, list.guestIds());
      db.exec('COMMIT');
      return n;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  } finally { db.close(); }
}

/**
 * Remove rows of the gateway link (old names) for deleted guests, otherwise the app runs afterwards with accounts the gateway no longer knows.
 * @param {import('../core/types.js').Db} db database to restore
 * @param {number[]} ids numbers of deleted guests
 * @returns {void}
 */
function guestRowsDrop(db, ids) {
  for (const [table, column] of OLD.guestTables) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) continue;
    if (!db.prepare(`PRAGMA table_info("${table}")`).all().some((c) => c.name === column)) continue;
    for (const id of ids) db.prepare(`DELETE FROM "${table}" WHERE "${column}" = ?`).run(id);
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(OLD.wishRefTable)) {
    db.exec(`DELETE FROM ${OLD.wishRefTable} WHERE wish_id NOT IN (SELECT id FROM wishes)`);
  }
}

/**
 * What the way back carries from the running database into the copy that is restored: [table (live name), mode, filter on the live rows, guard column].
 * replace: the copy's rows are replaced (receipts only grow and stay current on every restore, so the running database holds all of them, f12d3-2);
 * add: rows are only added (issued numbers; guest accounts created after the update, f12d3-11/k12d3-2). A guard column names the user id a row needs.
 */
const CARRY = /** @type {[string, 'replace'|'add', string, string?][]} */ ([
  ['invoices', 'replace', '1'], ['payments', 'replace', '1'], ['dunnings', 'replace', '1'], ['invoice_logos', 'replace', '1'],
  ['invoice_numbers_issued', 'add', '1'],
  ['users', 'add', "role = 'guest' AND id IN (SELECT user_id FROM gateway_guests)"],
  ['gateway_guests', 'add', '1', 'user_id'],
]);

/**
 * Condition that keeps test records out of the way back (the older version would show them as real).
 * @param {import('../core/types.js').Db} live running database
 * @param {string} table
 * @returns {string} addition to the WHERE clause
 */
function withoutTest(live, table) {
  if (!columnsOf(live, 'invoices').includes('is_test')) return '';
  if (table === 'invoices') return ' AND is_test IS NOT 1';
  if (table === 'payments' || table === 'dunnings') return ' AND invoice_id NOT IN (SELECT id FROM invoices WHERE is_test = 1)';
  return table === 'invoice_numbers_issued' ? " AND no NOT LIKE 'TEST-%'" : '';
}

/**
 * Column names of a table.
 * @param {import('../core/types.js').Db} db database
 * @param {string} table table
 * @returns {string[]} column names, empty if the table does not exist
 */
function columnsOf(db, table) {
  return /** @type {{ name: string }[]} */ (db.prepare(`PRAGMA table_info("${table}")`).all()).map((c) => c.name);
}

/**
 * Number of rows in a table.
 * @param {import('../core/types.js').Db} db database
 * @param {string} table table
 * @returns {number}
 */
function rowCount(db, table) {
  return Number(/** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get()).n);
}

/**
 * Receipts, payments, reminders, issued numbers and the guest accounts of the gateway go from the running database into the copy that is about to be
 * restored. Without receipts an invoice issued after the update would vanish and its number would be issued a second time (f12d3-2, GoBD). Without
 * the guests the gateway keeps accounts the restored app does not know: the app could not list, inform or delete them, and a new guest would get the
 * number of a stale account (f12d3-11, k12d3-2). Their wishes stay in the gateway only. Only columns both sides know are carried; the copy has the old
 * names (invoice_numbers_issued is 'rechnungsnummern_vergeben' there). Guests whose name is already taken in the copy are skipped.
 * @param {string} file copy to restore (old names)
 * @param {string} liveFile running database (new names)
 * @returns {{ invoices: number, guests: number, detached: number }} receipts (invoices) now in the copy, guest accounts added, receipts whose project or customer is gone
 */
function carryOver(file, liveFile) {
  const rowsOf = /** @type {[string[], any[]][]} */ (look(liveFile, (live) => CARRY.map(([t, , where]) => (columnsOf(live, t).length
    ? [columnsOf(live, t), live.prepare(`SELECT * FROM "${t}" WHERE ${where}${withoutTest(live, t)}`).all()] : [[], []]))));
  const db = new DatabaseSync(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    const usersBefore = rowCount(db, 'users');
    CARRY.forEach(([table, mode, , guard], i) => tableCarry(db, table, mode, guard, rowsOf[i][0], rowsOf[i][1]));
    const detached = referencesDetach(db);
    db.exec('COMMIT');
    return { invoices: rowCount(db, 'invoices'), guests: rowCount(db, 'users') - usersBefore, detached };
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.close(); }
}

/**
 * A carried receipt may point at a project or customer that only exists in the newer state (n12d3-2). The copy would hand that id to a new row later
 * and the old version would then treat the stranger as the receipt's own ("already has an invoice", 409). The receipt carries its data itself (data),
 * so the dangling reference is cleared. The AUTOINCREMENT sequences of the copy stay as they are: no receipt refers to an id that could be issued again.
 * @param {import('../core/types.js').Db} db copy (open transaction)
 * @returns {number} receipts that lost a reference
 */
function referencesDetach(db) {
  const inv = oldTableName('invoices'), has = new Set(columnsOf(db, inv));
  const gone = new Set();
  for (const [col, table] of [['project_id', 'projects'], ['customer_id', 'customers']]) {
    const c = [col, oldColumnName('invoices', col)].find((n) => has.has(n)), t = oldTableName(table);
    if (!c || !columnsOf(db, t).length) continue;
    const bad = /** @type {{ id: number }[]} */ (db.prepare(`SELECT id FROM "${inv}" WHERE "${c}" IS NOT NULL AND "${c}" NOT IN (SELECT id FROM "${t}")`).all());
    for (const r of bad) gone.add(r.id);
    if (bad.length) db.exec(`UPDATE "${inv}" SET "${c}" = NULL WHERE "${c}" IS NOT NULL AND "${c}" NOT IN (SELECT id FROM "${t}")`);
  }
  return gone.size;
}

/**
 * One table into the copy (see carryOver).
 * @param {import('../core/types.js').Db} db copy (open transaction)
 * @param {string} table table name in the running database
 * @param {'replace'|'add'} mode replace the copy's rows or only add missing ones
 * @param {string|undefined} guard column holding a user id that must exist in the copy
 * @param {string[]} liveCols its columns in the running database
 * @param {any[]} rows its rows
 * @returns {void}
 */
function tableCarry(db, table, mode, guard, liveCols, rows) {
  const old = oldTableName(table), has = new Set(columnsOf(db, old));
  const pairs = liveCols.map((c) => [c, has.has(c) ? c : oldColumnName(table, c)]).filter(([, c]) => has.has(c));
  if (!rows.length || !pairs.length) return;
  if (mode === 'replace') db.exec(`DELETE FROM "${old}"`);
  const ins = db.prepare(`INSERT OR IGNORE INTO "${old}" (${pairs.map(([, c]) => `"${c}"`).join(',')}) VALUES (${pairs.map(() => '?').join(',')})`);
  const known = db.prepare('SELECT 1 FROM users WHERE id = ?');
  for (const r of rows) if (!guard || known.get(r[guard])) ins.run(...pairs.map(([c]) => /** @type {any} */ (oldValue(table, c, r[c]))));
}

/**
 * The rollback ends this transition: marker ".pending" and marker file ".names" (and the old '.offen' and '.namen') of the used copy are removed (f12d2-5), so the next
 * update creates a fresh copy instead of leaving the state from before the first update.
 * @param {string} copy path of the used copy
 * @returns {void}
 */
function transitionClose(copy) {
  for (const end of [...OPEN_MARKS, ...NAMES_MARKS]) fs.rmSync(`${copy}${end}`, { force: true });
}

/**
 * Settings of the running database that the rollback carries over: backup encryption and id of the installation.
 * @param {import('../core/types.js').Db} db
 * @returns {{ encryption: string|undefined, installation: string|undefined }}
 */
function liveSettings(db) {
  /** @param {string} key key @returns {string|undefined} value (text) */
  const get = (key) => /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key))?.value;
  return { encryption: get('backup_encryption'), installation: get('installation_id') };
}

/** Error: the copy is a link or not an ordinary file. @returns {Error} */
function linkRefused() { return new Error('Die Kopie vor dem Umstieg ist keine gewöhnliche Datei (Link?) und wird nicht benutzt.'); }
/** Chunk size for copying */
const COPY_CHUNK = 1 << 20;
/**
 * Write the content of an open file into a new file.
 * @param {number} fd open source
 * @param {string} dest destination (created exclusively)
 * @returns {void}
 */
function descriptorCopy(fd, dest) {
  const out = fs.openSync(dest, 'wx', COPY_MODE), buf = Buffer.alloc(COPY_CHUNK);
  try {
    for (let n = fs.readSync(fd, buf, 0, COPY_CHUNK, null); n > 0; n = fs.readSync(fd, buf, 0, COPY_CHUNK, null)) fs.writeSync(out, buf, 0, n);
  } finally { fs.closeSync(out); }
}
/**
 * Copy a file without following a link: open with O_NOFOLLOW (Linux), check via the open descriptor (regular file) and read from there.
 * So the file cannot be swapped for a link between check and read. Where O_NOFOLLOW does not exist (Windows), lstat checks beforehand.
 * @param {string} file source
 * @param {string} dest target (created fresh and exclusively)
 * @returns {void}
 * @throws {Error} source is a link or not an ordinary file
 */
export function copyNoLink(file, dest) {
  if (!plainFile(file)) throw linkRefused();
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)); } catch { throw linkRefused(); }
  try {
    if (!fs.fstatSync(fd).isFile()) throw linkRefused();
    tempFresh(dest);
    descriptorCopy(fd, dest);
  } finally { fs.closeSync(fd); }
}

/** This many of the typical tables the copy must have (like checkBackupDatabase when a package is restored) */
const MIN_KNOWN_TABLES = 2;
/**
 * The decrypted copy must be a real SQLite file with at least two of the typical tables (old names), otherwise it is not restored.
 * @param {string} file prepared copy
 * @returns {void}
 * @throws {Error} not a Layerholm database
 */
function copyDatabaseCheck(file) {
  const head = Buffer.alloc(SQLITE_MAGIC.length);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, head.length, 0); } finally { fs.closeSync(fd); }
  if (head.toString('latin1') !== SQLITE_MAGIC) throw new Error('Die Kopie vor dem Umstieg ist keine Layerholm-Datenbank.');
  const known = look(file, (db) => ['spools', 'settings', 'users'].map(oldTableName)
    .filter((t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)).length);
  if (known < MIN_KNOWN_TABLES) throw new Error('Die Kopie vor dem Umstieg ist keine Layerholm-Datenbank.');
}

/**
 * Provide the copy from before the switch as a readable database (decrypted if needed), check it and carry over the backup encryption.
 * @param {NonNullable<ReturnType<typeof copyFind>>} copy copy
 * @param {string} tmp target file
 * @param {string|undefined} secret password or recovery code of the backups
 * @param {unknown} liveEncryption value of backup_encryption of the running database (text) or null
 * @returns {Promise<void>}
 */
async function copyPrepare(copy, tmp, secret, liveEncryption) {
  const source = `${tmp}.src`;
  try {
    copyNoLink(copy.file, source); // first an own copy via the open descriptor, then decrypt or take over: no swap in between
    if (copy.encrypted) await decrypt(source, tmp, secret); else fs.renameSync(source, tmp);
  } finally { fs.rmSync(source, { force: true }); }
  copyDatabaseCheck(tmp);
  const db = new DatabaseSync(tmp);
  try {
    const check = String(/** @type {any} */ (db.prepare('PRAGMA quick_check').get())?.quick_check);
    const version = Number(/** @type {any} */ (db.prepare('PRAGMA user_version').get()).user_version);
    if (check !== 'ok' || version >= NAMES_VERSION) throw new Error('Die Kopie vor dem Umstieg ist beschädigt oder trägt schon die neuen Namen.');
    // the copy belongs to a version that reads the German fields only (K1): never English fields without the old ones
    const form = liveEncryption ? encryptionOldForm(liveEncryption) : null;
    if (form) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(OLD_ENCRYPTION, JSON.stringify(form));
  } finally { db.close(); }
}

/**
 * Replace the file of the running database with the prepared one (owner and permissions stay, -wal and -shm are removed).
 * @param {string} dataDir data folder
 * @param {string} tmp prepared database
 * @returns {void}
 */
function databaseSwap(dataDir, tmp) {
  const live = path.join(dataDir, DB_NAME), st = plainFile(live);
  if (!st) throw new Error('Die laufende Datenbank ist keine gewöhnliche Datei (Link?). Nichts wurde geändert.');
  try { fs.chownSync(tmp, st.uid, st.gid); } catch { /* no root or Windows: the owner stays that of the caller */ }
  fs.chmodSync(tmp, st.mode & MODE_BITS);
  for (const ext of ['-wal', '-shm']) fs.rmSync(live + ext, { force: true });
  fs.renameSync(tmp, live);
}

/**
 * Log line about the receipts that stay.
 * @param {{ invoices: number, detached: number }} carried result of carryOver
 * @returns {string} message
 */
function invoicesNote({ invoices, detached }) {
  const base = `Rechnungen: ${plural(invoices,
      '1 Rechnung mit Zahlungen, Mahnungen und vergebenen Nummern bleibt', `alle ${invoices} Rechnungen mit Zahlungen, Mahnungen und vergebenen Nummern bleiben`)} `
    + 'erhalten, auch die seit dem Update gestellten.';
  return base + (detached ? ` ${detached} davon ${plural(detached,
      'verliert die', 'verlieren die')} Verknüpfung zu einem Projekt oder Kunden, den es im alten Stand nicht gibt (Daten und Nummer bleiben).` : '');
}

/**
 * Turn the delete list into the old form (the previous version reads only that) and say so.
 * @param {string} dataDir data folder
 * @param {(text: string) => void} log output
 * @returns {void}
 */
function deleteListTurn(dataDir, log) {
  const turned = deleteListBack(dataDir);
  if (turned) log(`Löschliste: ${turned} ${plural(turned, 'Eintrag', 'Einträge')} in die alte Form zurückgesetzt.`);
}

/**
 * Path of a state copy under the prefix of the previous version.
 * @param {string} p path (new prefix)
 * @returns {string}
 */
const pathOld = (p) => path.join(path.dirname(p), beforeOld(path.basename(p)));

/**
 * Folders and state copies in the data folder get the names of the previous version again (it does not know the new prefix of the copies).
 * @param {string} dataDir data folder
 * @param {(line: string) => void} log output
 * @returns {void}
 */
function namesBackInFolder(dataDir, log) {
  p2FilesBack(dataDir, 0); // the restored copy is from before the update: the files of step p2 go back first (they still carry the new names)
  previewsBack(dataDir, '', log);
  newFilesBack(dataDir, '', log); // before the folders: it looks under today's folder names
  dataFoldersBack(dataDir, { log });
  beforeCopiesBack(dataDir, '', log); // a restore goes back to a version from before these names
}

/**
 * Run the rollback: set the running database aside, restore the state from before the switch, rename folders back. The service must be stopped.
 * @param {{ dataDir: string, previousDir: string, secret?: string, log?: (line: string) => void }} opt secret: password or code of the backups
 * @returns {Promise<{ done: boolean, reason?: string, asideFile?: string, copy?: string }>}
 * @throws {Error} copy missing, password missing or wrong, copy damaged (then nothing is changed)
 */
export async function rollbackRun({ dataDir, previousDir, secret, log = console.log }) {
  const plan = rollbackPlan({ dataDir, previousDir });
  if (!plan.needed) return { done: false, reason: plan.reason };
  if (!plan.copy) throw new Error(rollbackWarning(plan));
  const tmp = path.join(dataDir, `${DB_NAME}.rollback.tmp`);
  const live = look(path.join(dataDir, DB_NAME), liveSettings);
  try {
    tempFresh(tmp, true);
    const on = encryptionRead(live.encryption)?.enabled === true;
    await copyPrepare(plan.copy, tmp, secret, on ? live.encryption : null); // throws before any change if password or copy do not fit
    const again = deletionsApply(tmp, dataDir, live.installation); // likewise: if the delete list is unreadable, everything stays as it was
    const carried = carryOver(tmp, path.join(dataDir, DB_NAME)); // likewise: if it fails, nothing is changed
    const asideFile = await currentSetAside(dataDir);
    databaseSwap(dataDir, tmp);
    transitionClose(plan.copy.file);
    log(`Datenbank: Stand vom ${localTimeText(plan.copy.savedAt)} zurückgespielt. Der bisherige Stand liegt als ${path.basename(asideFile)} im Ordner backups.`);
    log(invoicesNote(carried));
    if (carried.guests) log(`Gäste: ${carried.guests} seit dem Update eingeladene(s) Gast-Konto/Gast-Konten bleiben bestehen (ihre Wünsche liegen nur noch im Gast-Zugang).`);
    log('Zugänge: Sitzungen, API-Schlüssel und Passwörter sind wieder so wie vor dem Update (seitdem Abgemeldetes oder Geändertes gilt wieder).'
      + (again ? ` Löschliste: ${again} seit dem Update gelöschte Eintrag/Einträge bleiben gelöscht.` : ''));
    deleteListTurn(dataDir, log);
    namesBackInFolder(dataDir, log);
    return { done: true, asideFile: pathOld(asideFile), copy: pathOld(plan.copy.file) };
  } finally { fs.rmSync(tmp, { force: true }); }
}

/**
 * Values, defaults and trash entries back to the words of the previous version, one transaction (all or nothing), then user_version of that version.
 * @param {import('../core/types.js').Db} db database (open, no transaction)
 * @param {number} known names version of the previous version
 * @param {() => void} [step] checkpoint after each column (tests abort here)
 * @param {import('./names-migration.js').NameRules} [rules] rename tables (tests)
 * @returns {{ values: number, trash: number, names: ReturnType<typeof stepsBack>, testDeleted: object|null }} rows and trash entries changed, names renamed back
 */
function valuesBackWrite(db, known, step, rules = RULES) {
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('BEGIN IMMEDIATE');
  try {
    // an older version does not know test records and would show them as real ones (the copy set aside keeps them)
    const testDeleted = known < TEST_SINCE && hasTestData(db) ? purgeTestData(db) : null;
    if (known < TEST_SINCE) db.exec('DROP TABLE IF EXISTS test_project_state'); // empty now; the older version does not have it
    const values = valuesRename(db, step, true, known); // first the values and defaults (they are keyed by the new names), then the names
    defaultsRename(db, true, known);
    const trash = trashBack(db, known);
    const names = stepsBack(db, known, { rules, step });
    step?.();
    db.exec(`PRAGMA user_version = ${Math.max(known, TABLES_VERSION)}`);
    db.exec('COMMIT');
    return { values, trash, names, testDeleted };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* already rolled back: the real error counts */ }
    throw e;
  }
}

/**
 * The way back for a previous version that knows the English names but not the English values: turn the stored values back in place. Nothing is lost
 * (rows made since the update stay, only their words change). First the running database is put aside ('vorher-rueckweg-….db'), then one transaction.
 * The service must be stopped. Running it again does nothing.
 * @param {{ dataDir: string, previousDir?: string, namesVersion?: number, step?: () => void, log?: (line: string) => void,
 *   rules?: import('./names-migration.js').NameRules }} opt rules: own rename tables (tests)
 * @returns {Promise<{ done: boolean, reason?: string, asideFile?: string, values?: number, names?: number }>}
 * @throws {Error} the copy or the conversion failed (then the database is unchanged)
 */
export async function valuesBackRun({ dataDir, previousDir = '', namesVersion, step, log = console.log, rules = RULES }) {
  const plan = valuesBackPlan({ dataDir, previousDir, namesVersion, rules });
  if (!plan.needed) return { done: false, reason: plan.reason };
  const asideFile = await currentSetAside(dataDir);
  const db = /** @type {import('../core/types.js').Db} */ (/** @type {unknown} */ (new DatabaseSync(path.join(dataDir, DB_NAME))));
  try {
    const done = valuesBackWrite(db, plan.known, step, rules), names = done.names.columns + done.names.tables + done.names.settings;
    p2FilesBack(dataDir, plan.known);
    if (done.testDeleted) log('Testmodus: Testrechnungen, Testmahnungen und Testkunden gelöscht, weil die vorige Fassung sie als echte zeigen würde.');
    log(`Datenbank: gespeicherte Werte auf die deutschen Wörter der vorigen Fassung zurückgesetzt (${done.values} ${plural(done.values,
        'Wert', 'Werte')}, ${done.trash} ${plural(done.trash, 'Papierkorb-Eintrag', 'Papierkorb-Einträge')}); `
      + (names ? `Namen zurückbenannt (${done.names.columns} ${plural(done.names.columns, 'Spalte', 'Spalten')}, ${done.names.tables} ${plural(done.names.tables,
          'Tabelle', 'Tabellen')}, `
        + `${done.names.settings} ${plural(done.names.settings, 'Einstellung', 'Einstellungen')}); ` : '')
      + `nichts geht verloren. Der Stand von eben liegt als ${beforeNameFor(previousDir, path.basename(asideFile))} im Ordner backups.`);
    return { done: true, asideFile, values: done.values, names };
  } finally { db.close(); }
}

/** @returns {string[]} old name of the fonts folder */
const fontsFolderOld = () => Object.keys(OLD_FOLDERS).filter((n) => /** @type {Record<string, string>} */ (OLD_FOLDERS)[n] === 'fonts');

/**
 * Why --values-back must not run for this folder: it holds no program (the copy out of the old image failed, the empty folder would read as a
 * very old version), or the version is so old that only the database copy from before the update helps.
 * @param {string} dataDir data folder
 * @param {string} previousDir folder of the previous version
 * @returns {string} empty when it may run
 */
function previousRefusal(dataDir, previousDir) {
  if (!fs.existsSync(path.join(previousDir, 'lib'))) return `In ${previousDir} liegt kein Programm der vorigen Fassung (Ordner „lib“ fehlt).`;
  const file = path.join(dataDir, DB_NAME);
  if (previousNamesVersion(previousDir) >= TABLES_VERSION || !fs.existsSync(file)) return '';
  const version = look(file, (db) => Number(/** @type {{ user_version: number }} */ (db.prepare('PRAGMA user_version').get()).user_version));
  return version < NAMES_VERSION ? '' : 'Die vorige Fassung ist älter als der 15.12.2026. Nimm in der Anleitung den Weg für diese alten Stände.';
}

/**
 * Say why --values-back must not run for this folder.
 * @param {string} dataDir data folder
 * @param {string} previousDir folder of the previous version
 * @returns {boolean} true = refused
 */
function previousRefused(dataDir, previousDir) {
  const why = previousRefusal(dataDir, previousDir);
  if (why) console.error(`FEHLER: ${why} Es wurde nichts geändert.`);
  return !!why;
}

/**
 * Command --values-back.
 * @param {string[]} args arguments
 * @param {string} dataDir data folder
 * @param {string} previousDir folder of the previous version (may be missing if --names-version is given)
 * @returns {Promise<number>} return value
 */
async function valuesBackCommand(args, dataDir, previousDir) {
  const given = argValue(args, '--names-version');
  const namesVersion = given === '' ? undefined : Number(given);
  if (!dataDir || (!previousDir && (namesVersion === undefined || !Number.isInteger(namesVersion)))) {
    console.error('Aufruf: node lib/db/names-rollback.js --data <Datenordner> --values-back (--previous <Ordner> | --names-version <Zahl>) [--check]');
    return EXIT.failed;
  }
  if (previousDir && previousRefused(dataDir, previousDir)) return EXIT.failed;
  const plan = valuesBackPlan({ dataDir, previousDir, namesVersion });
  if (args.includes('--check')) { console.log(`Werte: ${plan.needed ? 'zurücksetzen nötig' : 'nichts nötig'} (${plan.reason})`); return plan.needed ? 0 : EXIT.notNeeded; }
  try {
    const done = await valuesBackRun({ dataDir, previousDir, namesVersion });
    if (!done.done) console.log(`Werte: nichts zurückzusetzen (${done.reason})`);
    // the delete list has a new form since step 16 (package 4); a previous version that does not know it reads only the old form
    if ((namesVersion ?? previousNamesVersion(previousDir)) < SETTING_VALUES_SINCE && deleteListBack(dataDir)) console.log('Löschliste: in die alte Form zurückgesetzt.');
    newFilesBack(dataDir, previousDir); // before the folders are renamed: it looks under today's names
    // E2-Rest: install.sh and rollback-windows.ps1 run this step on every way back without a database restore; the previous version may still
    // know the new database names but not the data files of 16.12.2026 (delete list, printer certificates), so they get their old names here
    if (previousDir) { previewsBack(dataDir, previousDir); dataFoldersBack(dataDir, { only: filesUnknownTo(previousDir) }); }
    // Docker runs this with --names-version only: a version before FONTS_SINCE knows neither the fonts folder nor the current thumbnail name
    else if (Number(namesVersion) < FONTS_SINCE) { previewsBack(dataDir, ''); dataFoldersBack(dataDir, { only: fontsFolderOld() }); }
    beforeCopiesBack(dataDir, previousDir); // the state copies get the old prefixes unless the previous version knows the new ones
    return 0;
  } catch (e) { console.error(`FEHLER: ${failText(e)} Es wurde nichts geändert.`); return EXIT.failed; }
}

/**
 * Read a password without echo from the input (terminal only).
 * @param {string} prompt question
 * @returns {Promise<string|undefined>} input, undefined on timeout
 */
async function askHidden(prompt) {
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  /** Show only the question, never the input. @param {string} s text @returns {void} */
  function onlyPrompt(s) { if (s.includes(prompt)) process.stdout.write(s); }
  /** @type {any} */ (rl)._writeToOutput = onlyPrompt;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      rl.close(); process.stdout.write('\nKeine Eingabe innerhalb der Wartezeit, ohne Passwort weiter.\n'); resolve(undefined);
    }, promptTimeoutMs());
    rl.question(prompt, (answer) => { clearTimeout(timer); rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

/**
 * Wait time of the password prompt in milliseconds (environment LAYERHOLM_PROMPT_TIMEOUT_S, default 120 s), so nothing ever hangs forever.
 * @returns {number} Millisekunden
 */
function promptTimeoutMs() {
  const sec = Number(process.env.LAYERHOLM_PROMPT_TIMEOUT_S);
  return (Number.isFinite(sec) && sec > 0 ? sec : PROMPT_TIMEOUT_DEFAULT_S) * MS_PER_SECOND;
}

/**
 * Value of an option "--name value".
 * @param {string[]} args arguments
 * @param {string} name Option
 * @returns {string}
 */
const argValue = (args, name) => (args.includes(name) ? String(args[args.indexOf(name) + 1] ?? '') : '');

/**
 * Password for the encrypted copy: environment, otherwise a prompt at the terminal. With noPrompt (--no-prompt or LAYERHOLM_NO_PROMPT=1)
 * nothing is ever asked: isTTY is also true in hidden consoles (setup /VERYSILENT) and cannot be used to guess.
 * @param {boolean} noPrompt explicitly never ask
 * @returns {Promise<string|undefined>}
 */
async function secretGet(noPrompt) {
  if (process.env.LAYERHOLM_BACKUP_PASSWORD) return process.env.LAYERHOLM_BACKUP_PASSWORD;
  if (noPrompt || !process.stdin.isTTY) return undefined;
  return askHidden('Die Sicherung vor dem Update ist verschlüsselt. Passwort (oder Wiederherstellungscode) der Sicherungen: ');
}

/**
 * Error text for the output.
 * @param {unknown} e error
 * @returns {string}
 */
function failText(e) {
  return e instanceof EncryptionError ? `${e.message} (nichts geändert)` : /** @type {Error} */ (e).message;
}

/**
 * No database copy to play back: report it and give the previous version its old folder and file names.
 * @param {string[]} args command line
 * @param {string} dataDir data folder
 * @param {ReturnType<typeof rollbackPlan>} plan result of rollbackPlan
 * @returns {number} exit code
 */
function nothingToRestore(args, dataDir, plan) {
  console.log(`Datenbank: kein Zurückspielen nötig (${plan.reason})`);
  if (plan.stepsBack) {
    console.log(`Hinweis: ${plan.stepsBack} Namen (Spalten, Tabellen, Einstellungen) kennt die vorige Fassung noch nicht; `
      + '--values-back benennt sie an Ort und Stelle zurück.');
  }
  if (args.includes('--check')) return EXIT.notNeeded;
  newFilesBack(dataDir, argValue(args, '--previous'));
  if (plan.foldersBack) dataFoldersBack(dataDir); // f12d3-1: the update may have renamed the folders before it failed
  else if (plan.filesBack?.length) dataFoldersBack(dataDir, { only: plan.filesBack }); // E2-Rest: delete list and printer certificates under their old names
  previewsBack(dataDir, argValue(args, '--previous'));
  beforeCopiesBack(dataDir, argValue(args, '--previous')); // a previous version that knows the new prefixes keeps them
  return 0;
}

/**
 * Command line.
 * @param {string[]} args arguments without node and script
 * @returns {Promise<number>} return value
 */
export async function main(args) {
  args = legacyFlagsTranslate(args, OLD_FLAGS, { dataDir: argValue(args, '--data') });
  const dataDir = argValue(args, '--data'), previousDir = argValue(args, '--previous');
  if (args.includes('--drop-aside')) return asideDrop(dataDir);
  if (args.includes('--values-back')) return valuesBackCommand(args, dataDir, previousDir);
  if (!dataDir || !previousDir) {
    console.error('Aufruf: node lib/db/names-rollback.js --data <Datenordner> --previous <Ordner> [--check|--yes|--auto] [--no-prompt]');
    return EXIT.failed; }
  const plan = rollbackPlan({ dataDir, previousDir });
  if (!plan.needed) return nothingToRestore(args, dataDir, plan);
  if (!plan.copy || !args.includes('--no-warning')) console.log(rollbackWarning(plan)); // --no-warning: shown by --check just before (bt12d3-6); no copy: always
  if (!plan.copy) return EXIT.noCopy;
  if (args.includes('--check')) return 0;
  if (!args.includes('--yes') && !args.includes('--auto')) { console.log('Nichts geändert. Zum Ausführen --yes anhängen.'); return EXIT.noConfirm; }
  const noPrompt = args.includes('--no-prompt') || process.env.LAYERHOLM_NO_PROMPT === '1';
  try { await rollbackRun({ dataDir, previousDir, secret: plan.copy.encrypted ? await secretGet(noPrompt) : undefined }); return 0; } catch (e) {
    console.error(`FEHLER: ${failText(e)}`);
    return e instanceof EncryptionError && e.code === 'password_needed' ? EXIT.noPassword : EXIT.failed;
  }
}

/**
 * Delete old tables, columns and settings that were set aside (--drop-aside).
 * @param {string} dataDir data folder
 * @returns {number} return value
 */
function asideDrop(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, DB_NAME));
  try {
    const tables = namesAsideDrop(/** @type {any} */ (db)), more = asideDropMore(/** @type {any} */ (db));
    console.log(`${tables} beiseitegelegte Tabelle(n) gelöscht, ${more.columns} Spalte(n), ${more.settings} Einstellung(en).`);
    if (more.failed.length) console.log(`Nicht gelöscht, weil die Datenbank es nicht zulässt (Index oder Trigger hängt daran): ${more.failed.join(', ')}`);
    return 0;
  } finally { db.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
