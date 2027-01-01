// Check backup (function "backup_test"): once a week, restore the newest nightly backup into a copy
// and check it read-only – the running system is never touched.
//   1. copy into a temp folder   2. open read-only, integrity_check   3. tables present?   4. numbers plausible against the running state
//   Broken → report, immediately create a new backup and check that too. Older, intact backups are kept.
// Backup packages (.tar, lib/core/package-info.js): first read through completely (structure intact, not truncated), fetch the database from it
// into a temp folder and then check it the same way. Plain .db backups (older backups without a package) are checked directly.
import { storedTime } from '../util/clock.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { zonedNow } from '../util/local-time.js';
import { settingSet } from '../core/setting-save.js';
import { MS_PER_DAY as DAY_MS } from '../util/time-units.js';
import { fileURLToPath } from 'node:url';
import { isEncrypted, decrypt, layoutCheck, EncryptionError } from '../auth/encryption.js';
import { plainError } from '../util/plain-error.js';

const TABLES = ['spools', 'prints', 'print_items', 'expenses', 'settings', 'locations', 'printers'];
// tables whose row count is compared with the running state
const COMPARED_TABLES = ['spools', 'prints', 'expenses'];
// only compare from this many rows; fewer than half counts as suspicious
const MIN_ROWS_TO_COMPARE = 10;
const MIN_SHARE = 0.5;
// a little less than a week, so that the check does not run an hour later every week
const CHECK_EVERY_MS = 6.5 * DAY_MS;
const EARLIEST_HOUR = 4; // only after the nightly backup (3 a.m. German time)
// check hourly whether the weekly check is due
const TICK_MS = 3600000;
const CHECK_SETTING = 'backup_check';

/**
 * @typedef {object} BackupCheckResult
 * @property {string | null} file  checked backup
 * @property {boolean} ok
 * @property {string[]} problems
 * @property {Record<string, number>} [counts]  rows per table in the backup
 * @property {string} at  time (ISO)
 * @property {boolean} [manual]
 * @property {string} [replaced]  broken backup that was replaced by a new one
 * @property {string[]} [first_problems]  problems of the broken backup
 * @property {string} [hint]  note on an encrypted package (only the structure was checked)
 * @property {boolean} [password_error]  the password was wrong (no damage to the backup)
 */
/** Old fields of a stored result (lib/backup/legacy/check-result.json): old -> new */
const OLD_FIELDS = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./legacy/check-result.json', import.meta.url)), 'utf8')).fields;
/**
 * A stored result of an earlier version carries the old (German) fields (lib/backup/legacy/check-result.json): give it the new names (the page reads only these).
 * @param {Record<string, any>} stored stored result
 * @returns {BackupCheckResult}
 */
function withNewNames(stored) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [key, value] of Object.entries(stored)) {
    const now = Object.hasOwn(OLD_FIELDS, key) ? OLD_FIELDS[key] : key;
    if (now !== key && Object.hasOwn(stored, now)) continue; // the new field wins
    if (now === key) out[now] = value;
    else if (value) out[now] = now === 'password_error' ? true : value; // an empty old field is dropped
  }
  return /** @type {BackupCheckResult} */ (out);
}

/**
 * Weekly check of the newest backup (function "backup_test").
 * @param {{ db: import('../core/types.js').Db, BACKUP_DIR: string, listBackups: () => { name: string }[], reader: import('../core/package-info.js').PackageReader,
 *   runBackup: (manual: boolean) => Promise<string | null>, notify: (kind: string, key: string, message: object) => any,
 *   featOn: (name: string) => boolean }} deps
 * @returns {{ run: (manual?: boolean, password?: string) => Promise<BackupCheckResult>, lastResult: () => BackupCheckResult | null }}
 */
export function createBackupTest({ db, BACKUP_DIR, listBackups, reader, runBackup, notify, featOn }) {
  /** Store a setting as JSON. @param {string} key @param {unknown} value @returns {void} */
  const setSetting = (key, value) => {
    settingSet(db, key, value);
  };
  /** Result of the last check (or null if there was none yet or the entry is broken). @returns {BackupCheckResult|null} */
  const lastResult = () => {
    const row = db.prepare(`SELECT value FROM settings WHERE key = '${CHECK_SETTING}'`).get();
    try { return row ? withNewNames(JSON.parse(row.value)) : null; } catch { return null; /* broken entry: as if never checked */ }
  };

  /**
   * Copying and integrity_check run in a separate thread (backupcheck-worker.js) so that the server stays reachable.
   * @param {string} src Datenbankdatei
   * @returns {Promise<{ problems: string[], counts: Record<string, number> }>}
   */
  const inWorker = (src) => new Promise((resolve) => {
    const worker = new Worker(new URL('./backupcheck-worker.js', import.meta.url), { workerData: { src, tables: TABLES } });
    let done = false;
    worker.once('message', (message) => { done = true; resolve(message); });
    worker.once('error', (e) => { if (!done) { done = true; resolve({ problems: [`Prüfung fehlgeschlagen: ${plainError(e.message)}`], counts: {} }); } });
    worker.once('exit', (code) => { if (!done) { done = true; resolve({ problems: [`Prüfung abgebrochen (Code ${code})`], counts: {} }); } });
  });
  /**
   * Plausible? Far fewer rows than now points to an empty/wrong backup. Only what already existed at the time of the
   * backup is counted – otherwise a large import after the backup would cause a false alarm.
   * @param {string} src backup file (its modification time = time of the backup)
   * @param {Record<string, number>} counts rows per table in the backup
   * @param {string[]} problems is appended to
   * @returns {void}
   */
  function addCountProblems(src, counts, problems) {
    const at = new Date(fs.statSync(src).mtimeMs).toISOString().replace('T', ' ').slice(0, 19); // format like CURRENT_TIMESTAMP (UTC)
    for (const table of COMPARED_TABLES) {
      if (counts[table] == null) continue;
      const live = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE created_at <= ?`).get(at).n;
      if (live >= MIN_ROWS_TO_COMPARE && counts[table] < live * MIN_SHARE) problems.push(`${table}: Sicherung hat ${counts[table]}, jetzt sind es ${live}`);
    }
  }
  /**
   * Check an encrypted package. Without a password only the structure can be checked (every block was already
   * verified when writing, lib/backup/backup.js); with a password it is decrypted and the database extracted.
   * @param {string} src Paketdatei
   * @param {string} password empty = check structure only
   * @param {string} tmp temp folder
   * @param {string} dbFile target for the database
   * @returns {Promise<{ dbFile: string|null, problems: string[], tmp: string|null, hint?: string }>}
   */
  async function encryptedPackage(src, password, tmp, dbFile) {
    if (!password) {
      const a = await layoutCheck(src);
      const hint = 'verschlüsselt: nur der Aufbau ist geprüft. Für die ganze Prüfung das Passwort eingeben';
      return { dbFile: null, problems: a.ok ? [] : [a.problem || 'Paket beschädigt'], tmp, hint };
    }
    const clear = path.join(tmp, 'klar.tar');
    await decrypt(src, clear, password);
    const r = await reader.checkPackage(clear, dbFile);
    fs.rmSync(clear, { force: true });
    return { dbFile, problems: r.complete ? [] : ['Paket ist abgeschnitten (unvollständig)'], tmp };
  }
  /**
   * Database for checking: extract it from a package (temp folder, removed afterwards), otherwise the file itself.
   * @param {string} src
   * @param {string} [password] password if the package is encrypted
   * @returns {Promise<{ dbFile: string|null, problems: string[], tmp: string|null, hint?: string, password_error?: boolean }>}
   */
  async function databaseOf(src, password = '') {
    if (!src.endsWith('.tar')) return { dbFile: src, problems: [], tmp: null };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'layerholm-package-test-'));
    const dbFile = path.join(tmp, 'check.db');
    try {
      if (isEncrypted(src)) return await encryptedPackage(src, password, tmp, dbFile);
      const r = await reader.checkPackage(src, dbFile);
      return { dbFile, problems: r.complete ? [] : ['Paket ist abgeschnitten (unvollständig)'], tmp };
    } catch (e) { return { dbFile: null, problems: [`Paket: ${plainError(e.message)}`], tmp, ...(e instanceof EncryptionError ? { password_error: true } : {}) }; }
  }
  /**
   * Check a backup completely (read the package, integrity_check, tables, row counts).
   * @param {string} name file name in the backup folder
   * @returns {Promise<{ file: string, ok: boolean, problems: string[], counts: Record<string, number>, hint?: string, password_error?: boolean }>}
   */
  async function checkFile(name, password = '') {
    const src = path.join(BACKUP_DIR, name);
    const { dbFile, problems: packageProblems, tmp, hint, password_error: passwordError } = await databaseOf(src, password);
    try {
      const { problems, counts } = dbFile ? await inWorker(dbFile) : { problems: [], counts: {} };
      problems.unshift(...packageProblems);
      try { addCountProblems(src, counts, problems); } catch (e) { problems.push(`Lässt sich nicht öffnen: ${plainError(e.message)}`); }
      return { file: name, ok: !problems.length, problems, counts, ...(hint ? { hint } : {}), ...(passwordError ? { password_error: true } : {}) };
    } finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  /**
   * Broken backup: immediately create a new one and check that too.
   * @param {string} brokenName file name of the broken backup
   * @param {any} result check result of the broken backup
   * @returns {Promise<any>} result of the new check (or the old one if no new backup was created)
   */
  async function replaceBrokenBackup(brokenName, result) {
    const newFile = await runBackup(true);
    if (newFile) {
      const again = await checkFile(path.basename(newFile));
      result = { ...again, replaced: brokenName, first_problems: result.problems };
    }
    if (result.ok) notify('backup', `bkcheck:ok:${Date.now()}`, { title: '✅ Neue Sicherung ist in Ordnung',
      hash: '#settings?g=backup&f=backup-check', text: `${result.file} geprüft.` });
    return result;
  }

  /**
   * Check the newest backup, report and replace it on damage; store the result.
   * @param {boolean} [manual] true = triggered by hand
   * @param {string} [password] password: then an encrypted package is also checked completely (otherwise only its structure)
   * @returns {Promise<BackupCheckResult>}
   */
  async function run(manual = false, password = '') {
    const list = listBackups();
    if (!list.length) {
      const none = { at: new Date().toISOString(), ok: false, problems: ['Noch keine Sicherung vorhanden'], file: null };
      setSetting(CHECK_SETTING, none);
      return none;
    }
    const newest = list[0].name;
    let result = await checkFile(newest, password);
    // a wrong password is not a damaged package: replace nothing, report nothing
    if (result.password_error && manual) return { ...result, at: new Date().toISOString(), manual };
    if (!result.ok) {
      notify('backup', `bkcheck:${newest}`, { title: '⚠ Sicherung beschädigt', urgent: true, hash: '#settings?g=backup&f=backup-check',
        text: `${newest}: ${result.problems.join('; ')}\nIch lege eine neue Sicherung an. Ältere Sicherungen bleiben erhalten.` });
      try { result = await replaceBrokenBackup(newest, result); } catch (e) { result.problems.push(`Neue Sicherung fehlgeschlagen: ${plainError(e.message)}`); }
    }
    const out = { ...result, at: new Date().toISOString(), manual };
    setSetting(CHECK_SETTING, out);
    console.log(`Sicherung geprüft: ${out.file} ${out.ok ? 'in Ordnung' : `FEHLER – ${out.problems.join('; ')}`}`);
    return out;
  }
  // weekly, check hourly
  setInterval(() => {
    if (!featOn('backup_test')) return;
    const last = lastResult();
    if (Date.now() - storedTime(last?.at) < CHECK_EVERY_MS) return;
    if (zonedNow().hour < EARLIEST_HOUR) return;
    run(false).catch((e) => console.error('Sicherung prüfen:', errorText(e)));
  }, TICK_MS).unref();
  return { run, lastResult };
}
