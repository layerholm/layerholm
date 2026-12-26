// Open the database at startup. If it is corrupt (power failure on SD card/NAS, disk error), it is not deleted
// but set aside as `layerholm.corrupt-<time>.db`; the app starts empty with the setup page, which offers "import data"
// and "restore from backup on the NAS" (the nightly backups remain untouched in backups/).
// Before, the process ended with a stack trace and the service restarted endlessly (audit run 8, BT8-06).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HA_COPY, HA_COPY_WAITS } from '../backup/ha-backup.js';
import { isEncrypted } from '../auth/encryption.js';
import { copyWhole, writeCause } from '../core/write-failure.js';
import { rightsInvolve, DATABASE_MODE } from '../core/operating-hints.js';

/** SQLite error messages that mean a corrupt file (not "locked" or "no space") */
const BROKEN_RE = /not a database|malformed|corrupt/i;
/** At startup nobody is served yet, so the app waits this long for another program (backup, viewer) that has locked the database */
const START_LOCK_WAIT_MS = 10000;

/**
 * Open and check whether the file is intact (header, schema, quick_check).
 * @param {string} file
 * @returns {DatabaseSync} throws on a corrupt file
 */
function openAndCheck(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA busy_timeout = ${START_LOCK_WAIT_MS}`);
    db.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get();
    const result = String(/** @type {any} */ (db.prepare('PRAGMA quick_check').get())?.quick_check ?? 'ok');
    if (result !== 'ok') throw new Error(`database disk image is malformed (${result.slice(0, 120)})`);
    return db;
  } catch (e) { db.close(); throw e; }
}

/**
 * Open the database; if it is corrupt, set it aside and create a new empty one.
 * @param {string} file Path of the database
 * @returns {{ db: DatabaseSync, aside: string|null, outHaCopy: boolean }} aside = file name of the corrupt file,
 *   outHaCopy = taken over from the copy of the Home Assistant backup
 */
export function databaseOpen(file) {
  // after restoring from a Home Assistant backup: only the clean copy is in there (lib/backup/ha-backup.js)
  const copy = path.join(path.dirname(file), HA_COPY);
  const encryptedCopy = !fs.existsSync(file) && fs.existsSync(copy) && isEncrypted(copy);
  if (encryptedCopy) { // needs the password: set it aside, the setup page offers to import it
    fs.renameSync(copy, path.join(path.dirname(file), HA_COPY_WAITS));
    console.log(`Die Kopie der Home-Assistant-Sicherung ist verschlüsselt. Sie liegt als ${HA_COPY_WAITS} bereit; auf der Einrichtungsseite mit dem Passwort einspielen.`);
  }
  const outHaCopy = !fs.existsSync(file) && fs.existsSync(copy);
  if (outHaCopy) {
    for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true }); // foreign journal did not match the copy
    copyWhole(copy, file); // a half copy would be set aside as corrupt at the next start and the app would begin empty
    console.log(`Datenbank fehlte, aus der Kopie der Home-Assistant-Sicherung übernommen (${HA_COPY})`);
  }
  try { return { db: openAndCheck(file), aside: null, outHaCopy }; } catch (e) {
    if (!BROKEN_RE.test(String(/** @type {Error} */ (e).message))) throw e;
    const name = `${path.basename(file, '.db')}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(file + ext)) fs.renameSync(file + ext, path.join(path.dirname(file), name + ext));
    console.error(`Datenbank beschädigt (${/** @type {Error} */ (e).message}), beiseitegelegt als ${name}. Die App startet leer: auf der `
      + 'Einrichtungsseite „Daten einspielen“ (Datei aus backups/) oder „Aus Sicherung auf dem NAS wiederherstellen“ wählen.');
    return { db: new DatabaseSync(file), aside: name, outHaCopy };
  }
}

/**
 * Configure the connection of the app database: WAL, foreign keys, short wait on a foreign lock, faster writing in WAL mode
 * and secure_delete (bk2-c2: deleted guest data is overwritten instead of staying in free pages; costs some write load).
 * The wait comes first, because switching to WAL already needs the lock. In operation it is only 1 s:
 * node:sqlite waits synchronously, so the whole server stands still meanwhile. In WAL mode synchronous = NORMAL is enough
 * (after a power failure at most the last
 * writes are missing) and journal_size_limit trims the -wal file to 64 MB after a write burst. Without WAL (network drive) the safe default FULL stays.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function databaseSet(db) {
  db.exec(`PRAGMA busy_timeout = ${START_LOCK_WAIT_MS}`);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 1000; PRAGMA secure_delete = ON;');
  if (String(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toLowerCase() === 'wal') db.exec('PRAGMA synchronous = NORMAL; PRAGMA journal_size_limit = 67108864;');
}

/**
 * Tighten the database and its companion files (-wal, -shm) to 0640 at most (password hashes, device keys). Call after databaseSet
 * so that -wal and -shm already exist. New -wal/-shm files take over the permissions of the database.
 * @param {string} file Path of the database
 * @returns {string[]} Files whose permissions were changed
 */
export function databaseRights(file) {
  return rightsInvolve([file, file + '-wal', file + '-shm'], DATABASE_MODE);
}

/** Log message when the database could not be brought up to date at startup. @param {unknown} e error @returns {string} */
export const schemaFailText = (e) => `FEHLER: Die Datenbank konnte beim Start nicht angepasst werden (${writeCause(e)}). `
  + 'Die Änderung ist zurückgenommen, deine Daten sind unverändert. Behebe die Ursache (meist zu wenig Platz) und starte neu.';
