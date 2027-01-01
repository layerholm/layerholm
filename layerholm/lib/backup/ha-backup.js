// Home Assistant backup (add-on): the supervisor copies a running add-on file by file. The database file (layerholm.db)
// and its -wal would be read at different times in the process – under write load, every sixth copy was
// damaged in the trial (audit run 9, BT9b-03). Therefore the supervisor calls this script before every HA backup (config.yaml:
// backup_pre). It writes a consistent copy (VACUUM INTO) to ha-backup.db; the running database is excluded from
// the HA backup. After restoring from the HA backup the database file is missing, and the start takes
// this copy (lib/db/database-start.js). The app keeps running meanwhile.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { encryptPower, KeyUnusableError } from '../auth/encryption.js';
import { encryptionKeyForWriting } from '../auth/backup-setting.js';
import { databasePath } from '../db/database-name.js';
import { DUAL_COPIES } from '../core/data-names.js';
import { BETA_SCHEMA } from '../core/legacy/pre-beta.js';

/** Permissions of the copy: app user only. The gateway must not read it (bt11-1): the copy contains the whole app database. */
const COPY_MODE = 0o600;
/** umask while writing: nothing for group and others */
const ONLY_OWNER_UMASK = 0o077;
/** Name of the copy in the data folder */
export const HA_COPY = 'ha-backup.db';
/** Second copy that v2026.12.29 and older wrote next to HA_COPY. Nothing updates it any more: a whole old database, deleted persons included */
const HA_COPY_LEFT = String(Object.keys(DUAL_COPIES).find((from) => DUAL_COPIES[from] === HA_COPY));
/**
 * Name under which the start sets aside an encrypted copy when the database is missing: the app needs the password and cannot restore it
 * on its own (the owner does that on the setup page, POST migration/ha-copy). Under the name of the copy, the next
 * HA backup would overwrite it with the empty new database.
 */
export const HA_COPY_WAITS = 'ha-backup-restore.db';
/**
 * Setting: restored from the HA backup on this day. The automatic NAS copy pauses on this day – otherwise
 * today's package from the old state would replace the good package of the same name on the NAS (audit run 9, BT9c-02).
 */
export const HA_RESTORED = 'ha_restored';

/**
 * Write a consistent copy of the database into the data folder (first .tmp, then rename).
 * @param {string} dataDir data folder
 * If the backup packages are encrypted (setting backup_encryption), this copy is encrypted too – otherwise the
 * whole database with accounts and credentials would sit in plaintext in the HA backup.
 * @returns {Promise<string>} path of the copy
 */
export async function haCopyWrite(dataDir) {
  // files of this run are created readable by the owner only (the umask applies to the whole process, so restore it afterwards)
  const umaskOld = process.umask(ONLY_OWNER_UMASK);
  try { return await copyWrite(dataDir); } finally { process.umask(umaskOld); }
}

/**
 * Part of haCopyWrite: VACUUM INTO, optionally encrypt, rename. Old temporary files (including links to them) are removed beforehand; the
 * encrypted temporary file is only newly created, never written through an existing link (a11c-4).
 * @param {string} dataDir
 * @returns {Promise<string>}
 */
async function copyWrite(dataDir) {
  const target = path.join(dataDir, HA_COPY), tmp = `${target}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.rmSync(`${tmp}.enc`, { force: true });
  const db = new DatabaseSync(databasePath(dataDir), { readOnly: true });
  let key = null;
  try {
    key = backupKey(db); // before the copy: if encryption is on and the key unusable, this throws, and no file is created
    db.prepare('VACUUM INTO ?').run(tmp);
  } finally { db.close(); }
  const complete = readable(tmp);
  if (key) await encrypt(tmp, key);
  const done = key ? `${tmp}.enc` : tmp;
  fs.chmodSync(done, COPY_MODE);
  fs.renameSync(done, target);
  if (complete) leftoverRemove(dataDir);
  return target;
}

/**
 * Can the new copy be read as a database of this app (checked before it is encrypted)?
 * @param {string} file plaintext copy
 * @returns {boolean}
 */
function readable(file) {
  let copy;
  try {
    copy = new DatabaseSync(file, { readOnly: true });
    return copy.prepare('PRAGMA quick_check').get()?.quick_check === 'ok' && Number(copy.prepare('PRAGMA user_version').get()?.user_version) >= BETA_SCHEMA;
  } catch { return false; /* damaged: the old copy stays */ } finally { copy?.close(); }
}

/**
 * Remove the second copy under the old name, now that HA_COPY is new. A failure does not stop the HA backup.
 * @param {string} dataDir
 * @returns {void}
 */
function leftoverRemove(dataDir) {
  try { fs.rmSync(path.join(dataDir, HA_COPY_LEFT), { force: true }); } catch (e) {
    console.error(`HA-Sicherung: Die alte Kopie ${HA_COPY_LEFT} ließ sich nicht entfernen –`, /** @type {Error} */ (e).message);
  }
}

/**
 * Key of the backup encryption from the settings (null: not switched on or no settings). Switched on but the
 * key unusable: throws (script return value 1, Home Assistant aborts the backup), never a plaintext copy.
 * @param {DatabaseSync} db
 * @returns {import('../auth/encryption.js').KeyMaterial|null}
 */
function backupKey(db) {
  try {
    const row = /** @type {{ value: string }|undefined} */ (db.prepare("SELECT value FROM settings WHERE key = 'backup_encryption'").get());
    return row ? encryptionKeyForWriting(row.value) : null;
  } catch (e) { if (e instanceof KeyUnusableError) throw e; return null; /* no settings table: nothing switched on */ }
}

/**
 * Encrypt the temporary file (to <tmp>.enc) and remove the plaintext. 'wx': if something is already there (even a link), the backup aborts
 * instead of overwriting foreign files (a11c-4).
 * @param {string} tmp
 * @param {import('../auth/encryption.js').KeyMaterial} key
 * @returns {Promise<void>}
 */
async function encrypt(tmp, key) {
  const enc = `${tmp}.enc`;
  try {
    await pipeline(fs.createReadStream(tmp), encryptPower(key), fs.createWriteStream(enc, { flags: 'wx', mode: COPY_MODE }));
  } catch (e) { fs.rmSync(enc, { force: true }); fs.rmSync(tmp, { force: true }); throw e; }
  fs.rmSync(tmp, { force: true });
}

/**
 * Switch to the owner of the data folder when started as root (supervisor, backup_pre): what the app user puts in the data folder (links)
 * must not be followed by root (a11c-4), and the copy belongs to the app user (bt11-1). If the folder belongs to root, everything stays as is.
 * @param {string} dataDir
 * @param {{ getuid?: () => number, setuid?: (u: number) => void, setgid?: (g: number) => void }} [proz] process (for tests)
 * @returns {boolean} true if a switch was made
 */
export function rightsHand(dataDir, proz = process) {
  if (typeof proz.getuid !== 'function' || proz.getuid() !== 0 || typeof proz.setuid !== 'function' || typeof proz.setgid !== 'function') return false;
  const st = fs.statSync(dataDir);
  if (st.uid === 0) return false;
  proz.setgid(st.gid);
  proz.setuid(st.uid);
  return true;
}

// called as a script (backup_pre): error → return value ≠ 0, then Home Assistant aborts the backup instead of creating a
// backup without a database
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.env.DATA_DIR || '/data';
  try { rightsHand(folder); } catch (e) { console.error('HA-Sicherung: Wechsel auf den App-Benutzer fehlgeschlagen –', /** @type {Error} */ (e).message); process.exit(1); }
  haCopyWrite(folder).then((p) => console.log(`HA-Sicherung: Datenbank-Kopie geschrieben (${p})`), (e) => {
    console.error('HA-Sicherung: Datenbank-Kopie fehlgeschlagen –', /** @type {Error} */ (e).message);
    process.exitCode = 1;
  });
}
