// Backup and migration package: a normal tar (ustar + PAX for long/umlaut names) with
//   layerholm-migration.json (marker; the marker file with the earlier name layerholm-umzug.json is still read), layerholm.db (database; any .db in the package counts)
//   and files from allowed folders or single files.
// Used by: migration (lib/backup/migration.js, download/restore), nightly backup and complete backup (lib/backup/backup.js),
// backup check (lib/backup/backup-test.js). All read with the same reader and the same path protection – that is why every
// backup can also be restored via `Umzugspaket einspielen` (restore migration package) and the other way round.
// Writing and reading happen in chunks (streams), large files are never held in memory as a whole.
import fs from 'node:fs';
import { errorText, jsonOr, noDatabaseText, TZ } from '../util/util.js';
import { zoneParts } from '../util/local-time.js';
import path from 'node:path';
import { DELETE_LIST_FILE, deleteListRead, deleteListMerge } from '../db/delete-list.js';
import { encryptPower, isEncrypted, decrypt, checkWithKey, EncryptionError } from '../auth/encryption.js';
import { encryptionKey, encryptionKeyForWriting } from '../auth/backup-setting.js';
import { legacyUseNote } from './legacy-use.js';
import { UNKNOWN_VERSION } from './version.js';
import { pipeline } from 'node:stream/promises';
import { DB_NAME } from '../db/database-name.js';
import { oldSettingName } from '../db/names-migration.js';
import { dataNameNew } from './data-names.js';
import { encryptFailure, removeSure, copyWhole, closeStream } from './write-failure.js';
import { NAMES_MARKS, OPEN_MARK, OPEN_MARKS, spaceCheck, stateMarks } from '../db/names-before.js';
import { OLD_KIND_FIELD, beforeOld, BEFORE_PREFIX, UPDATE_PREFIX, ROLLBACK_RE, UPDATE_RE, PRE_RE, INFO_NAMES, NIGHT_STEMS, COMPLETE_WORDS } from './package-names.js';
import { ONLY_FILES, packNote } from './package-names.js';
/** Folders in the migration package ('Einstellungen › Datensicherung › Umziehen'); clips and time-lapses go only into the complete backup */
/** Files for print wishes: photos (lib/guests/wish-photo.js) and uploaded models of the guests (lib/guests/wish-files.js, folder
 *  quarantine) – they belong to the wish in the database. The models grow over the years (easily > 40 GB in 5 years), so
 *  they do not go into every night backup, but like photos into the media package or the complete backup (owner 29.11.). */
const WISH_FOLDER = ['wish-photos', 'quarantine'];
const GUEST_MODELS = 'quarantine';
export const MIGRATION_FOLDER = ['library', 'archive', 'queue', 'photos', 'purchase-receipts', ...WISH_FOLDER];
/** Folders of the nightly backup: small and irreplaceable (purchase receipts, photos for wishes) – without the models of the guests */
export const NIGHT_FOLDER = ['purchase-receipts', ...WISH_FOLDER.filter((o) => o !== GUEST_MODELS)];
/** Photos and clips grow steadily – not every night (23 kept copies would otherwise fill the disk), but in the
 *  complete backup; without a complete backup once a week in a separate media package (lib/backup/backup.js, mediaDue) */
export const NIGHT_MEDIA_FOLDER = ['photos', 'clips', 'purchase-receipts', ...WISH_FOLDER];
/** Folder whose files a media package never overwrites on restore (receipts are immutable; the night packages are younger, point M) */
const NOT_OVERWRITE = ['purchase-receipts'];
/** Folders of the complete backup: everything that cannot be reloaded from the network */
export const COMPLETE_FOLDER = ['library', 'archive', 'queue', 'photos', 'purchase-receipts', 'clips', 'timelapse', ...WISH_FOLDER];
/** single files directly in the data folder (own graphics), in the nightly and complete backup */
// Deletion list (lib/db/delete-list.js): travels along, but on restore it is merged with the local one, never replaced
export const PACKAGE_FILES = ['print-graphic.png', 'background.img', DELETE_LIST_FILE];
/**
 * Capsules of the guest gateway (password hash, TOTP) together with the key (lib/gateway/gateway-link.js). They go only into ENCRYPTED packages (bt10-09:
 * otherwise secrets and key would sit side by side in plaintext) and are put back only where they do not exist yet (never overwrite).
 */
export const GATEWAY_FILES = ['gateway-capsules.json', 'gateway-capsule.key'];
/** Single files of a package: with the gateway capsules only if the package is encrypted. @param {unknown} encrypted key or null @returns {string[]} */
export const packageFilesFor = (encrypted) => (encrypted ? [...PACKAGE_FILES, ...GATEWAY_FILES] : PACKAGE_FILES);
/** File mode of the restored gateway files (service user only). */
export const GATEWAY_FILE_MODE = 0o600;
/**
 * Does this gateway file really exist locally? An empty capsule file ({} or 0 bytes, e.g. after a sync against an empty gateway, a3bd3-2)
 * does not count (an unreadable one does: it is not overwritten): it must not lock out the capsules from the backup.
 * @param {string} file
 * @returns {boolean}
 */
function gatewayFilePresent(file) {
  if (!fs.existsSync(file)) return false;
  if (!file.endsWith('.json')) return true;
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return false;
  try {
    const j = JSON.parse(text);
    return !j || typeof j !== 'object' || Object.keys(j).length > 0;
  } catch { return true; /* unreadable: do not overwrite, the app sets it aside at start */ }
}
/**
 * Put back the gateway capsules and key – only as a pair and only if neither exists locally (disk lost, new
 * installation). Existing capsules are newer and belong to their key; nothing is overwritten (bt10-09).
 * @param {string} stage intermediate folder
 * @param {string} dataDir data folder
 * @param {(from: string, to: string) => void} moveFn
 * @param {(file: string, mode: number) => void} [chmod] set permissions (replaceable: chmod has no effect on Windows, the test intercepts the call)
 * @returns {void}
 */
export function gatewayFilesPutBack(stage, dataDir, moveFn, chmod = fs.chmodSync) {
  const sources = GATEWAY_FILES.map((n) => path.join(stage, '_files', n));
  if (!sources.every((q) => fs.existsSync(q))) return;
  // An empty capsule file encrypts nothing, so the local key need not stay: both files then count as not present
  const capsules = path.join(dataDir, GATEWAY_FILES[0]);
  const empty = fs.existsSync(capsules) && !gatewayFilePresent(capsules);
  if (!empty && GATEWAY_FILES.some((n) => fs.existsSync(path.join(dataDir, n)))) return;
  GATEWAY_FILES.forEach((n, i) => { moveFn(sources[i], path.join(dataDir, n)); try { chmod(path.join(dataDir, n), GATEWAY_FILE_MODE); } catch { /* Windows */ } });
}
/** allowed on restore: all folders that any package can contain (otherwise an entry is skipped) */
const ALLOWED_FOLDER = COMPLETE_FOLDER;

/** nightly backup: layerholm-YYYY-MM-DD.tar (package) or .db (earlier versions, also under the older names in package-names.js) */
export const NIGHT_RE = new RegExp(String.raw`^${NIGHT_STEMS}-\d{4}-\d{2}-\d{2}\.(db|tar)$`);
/**
 * Earlier day package: `Jetzt sichern` (back up now) replaces today's package, the previous one stays for one tier as layerholm-YYYY-MM-DD-HHMM.tar
 * (time of the old package) – otherwise the 03:00 state was gone after an operating error and `Jetzt sichern` (audit run 9, BT9c-07).
 * Local only: NIGHT_RE does not match it, so it does not go to the NAS and does not count for the tiers.
 */
export const EARLIER_RE = new RegExp(String.raw`^layerholm-\d{4}-\d{2}-\d{2}-\d{4}\.tar$`);
/** Complete backup: layerholm-complete-YYYY-MM-DD-HHMM.tar (older word: lib/core/legacy/package-files.json) in the subfolder of the NAS target; more in the
 * same minute get -2, -3 … */
export const COMPLETE_RE = new RegExp(String.raw`^layerholm-${COMPLETE_WORDS}-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.tar$`);
/**
 * Media package: layerholm-media-YYYY-MM-DD.tar (until R32 'layerholm-medien-…') – only photos and clips, WITHOUT database (that is in the night
 * package every night). Every media package contains all photos/clips, so only the newest MEDIA_KEEP
 * stay locally and on the NAS. Restoring only puts the files back and changes no data.
 */
export const MEDIA_RE = new RegExp(String.raw`^layerholm-(media|medien)-\d{4}-\d{2}-\d{2}\.tar$`);
/** this many media packages stay: the newest and the one before it (in case something is accidentally missing in the newest) */
export const MEDIA_KEEP = 2;
/** Backups that are being restored right now – the emergency storage guard (lib/db/storage.js) leaves them alone (BT9d-09) */
export const IN_USE = new Set();
/** `Stand vorher`: before-YYYY-MM-DD-hhmmss.db, with -2, -3 … for the same second (the old prefix is read too, lib/core/package-names.js) */
export { PRE_RE, UPDATE_RE };
/** this many `Stand vorher` stay, older ones are deleted */
export const BEFORE_KEEP = 3;

/** Setting with the version the database last ran with (beforeUpdateSave) */
export const LAST_VERSION = 'last_version';

/**
 * Value of a setting at the start, also before the names switch: the row under the current name wins, else the one under the old name.
 * @param {import('./types.js').Db} db database
 * @param {string} name current name of the setting
 * @returns {{ value: string }|undefined}
 */
function settingAtStart(db, name) {
  return /** @type {{ value: string }|undefined} */ (db.prepare('SELECT value FROM settings WHERE key IN (?, ?) ORDER BY key = ? DESC').get(name, oldSettingName(name), name));
}

/**
 * First start of a new version: back up the state first (`Stand vorher`) so that every platform has a way back to the
 * previous version – even after the start has extended the database (audit run 9, BT9-09: before, only via a Proxmox backup).
 * Call before setupSchema; afterwards set LAST_VERSION to the running version. Development (`Entwicklung`, only tests) and a new,
 * empty database back up nothing. An unknown version (lib/core/version.js) cannot be compared: then one state per day is made.
 * @param {import('./types.js').Db} db database
 * @param {string} backupDir backup folder
 * @param {() => string} today date YYYY-MM-DD
 * @param {string} version running version (VERSION)
 * @param {{ names?: boolean, beforeWrite?: () => void }} [opt] beforeWrite: runs as soon as it is certain that a state will be created, and before the first file (may throw).
 *   names: the start converts the names. Then the copy is always created (also in development and with the same
 *   version), carries a marker file for the way back and needs enough free space; otherwise the function throws (bt12-8, bt12-9: one copy, not two)
 * @returns {string|null} path of the backup, null = nothing backed up
 */
export function beforeUpdateSave(db, backupDir, today, version, { names = false, beforeWrite = () => {} } = {}) {
  if (version === 'Entwicklung' && !names) return null;
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get()) return null; // new database
  const row = settingAtStart(db, LAST_VERSION);
  const unknown = version === UNKNOWN_VERSION;
  if (row && String(row.value) === JSON.stringify(version) && !names && !unknown) return null;
  // own name outside the rotation `Stand vorher` (audit run 9, BT9d-01): three restarts after a crash of the new version
  // or a rollback would otherwise push out exactly this state. In the middle of the transition (crash loop: marker `.pending` lies next to it) it stays;
  // a state from an earlier, completed transition is replaced (audit run 10 D2, f2d2-2/a2bd2-3: update, way back, update delivered old data).
  const old = row ? String(jsonOr(row.value, '')) : `unbekannt-${today()}`;
  const label = unknown ? `unbekannt-${today()}` : old.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, UPDATE_NAME_MAX);
  const pre = path.join(backupDir, `${UPDATE_PREFIX}${label}.db`);
  const openUrl = `${pre}${OPEN_MARK}`;
  const preOld = path.join(backupDir, beforeOld(path.basename(pre))); // the same state under the prefix of the previous version (after a way back)
  if ([pre, preOld].some((p) => fs.existsSync(p) && (unknown || OPEN_MARKS.some((end) => fs.existsSync(`${p}${end}`))))) return null;
  beforeWrite();
  if (names) spaceCheck(db, backupDir);
  fs.mkdirSync(backupDir, { recursive: true });
  const tmp = `${pre}.tmp`;
  try { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  fs.renameSync(tmp, pre);
  stateMarks(pre, openUrl, version, names ? old : null);
  updatesRotate(backupDir);
  return pre;
}
/**
 * Only the newest UPDATE_KEEP states before an update stay (with markers).
 * @param {string} backupDir backup folder
 * @returns {void}
 */
function updatesRotate(backupDir) {
  const updates = fs.readdirSync(backupDir).filter((f) => UPDATE_RE.test(f)).map((f) => ({ f, t: fs.statSync(path.join(backupDir, f)).mtimeMs }));
  for (const { f } of updates.sort((a, b) => b.t - a.t).slice(UPDATE_KEEP)) {
    for (const end of ['', ...OPEN_MARKS, ...NAMES_MARKS]) fs.rmSync(path.join(backupDir, f + end), { force: true });
  }
}
/**
 * The start of the new version has run through (LAST_VERSION set): the markers `.pending` (and the old `.offen`) next to the update states are dropped,
 * a later update over the same version then backs up anew.
 * @param {string} backupDir backup folder
 * @returns {void}
 */
export function beforeUpdateFinish(backupDir) {
  try {
    const markers = fs.readdirSync(backupDir).filter((f) => OPEN_MARKS.some((end) => f.endsWith(end) && UPDATE_RE.test(f.slice(0, -end.length))));
    for (const f of markers) fs.rmSync(path.join(backupDir, f), { force: true });
  } catch { /* no folder */ }
}
/**
 * Key of the package encryption from the database (at start the settings are not yet in memory).
 * @param {import('./types.js').Db} db database
 * @returns {import('../auth/encryption.js').KeyMaterial|null} null = encryption off
 */
export function keyOutDatabase(db) {
  try {
    // before the names switch (lib/db/names-migration.js) the key still has its old name: then read the old one,
    // so that the state before the switch is encrypted just like the packages
    const row = settingAtStart(db, 'backup_encryption');
    return row ? encryptionKey(row.value) : null;
  } catch { return null; } // no settings or unreadable: as without encryption
}
/**
 * Like keyOutDatabase, but for WRITING: if encryption is switched on and the key is unusable, the function throws
 * (KeyUnusableError), so that a plaintext state never appears next to encrypted packages. Without a settings table: null.
 * @param {import('./types.js').Db} db database
 * @returns {import('../auth/encryption.js').KeyMaterial|null} null = encryption off or open
 * @throws {import('../auth/encryption.js').KeyUnusableError}
 */
export function keyForWritingDatabase(db) {
  /** @type {{ value: string }|undefined} */ let row;
  try {
    row = settingAtStart(db, 'backup_encryption');
  } catch { return null; } // no settings table: nothing switched on
  return row ? encryptionKeyForWriting(row.value) : null;
}
/**
 * Like beforeUpdateTryEncrypted, but with active encryption the state is encrypted right away like the packages (audit run 10 D2, a2bd2-2:
 * it otherwise lay there as plaintext next to the encrypted packages). If encrypting fails (disk full, permissions), a plaintext state never appears:
 * the intermediate state together with the markers is deleted and the function reports false (K1c; the old rule that the way back comes first no longer applies).
 * @param {import('./types.js').Db} db database
 * @param {string} backupDir backup folder
 * @param {() => string} today date YYYY-MM-DD
 * @param {string} version running version (VERSION)
 * @param {{ names?: boolean, onError?: (e: unknown) => void }} [opt] see beforeUpdateSave; onError receives the cause of a failure (for the message of the start)
 * @returns {Promise<boolean>} true = backed up or nothing to back up, false = failed
 */
export async function beforeUpdateTryEncrypted(db, backupDir, today, version, opt = {}) {
  /** @type {string|null} */ let pre = null;
  try {
    /** @type {import('../auth/encryption.js').KeyMaterial|null} */ let key = null;
    // the key is read before the state is created: if it is unusable, it aborts without a plaintext state (K1b)
    /** Read the key as soon as a state is created. @returns {void} */
    const readKey = () => { key = keyForWritingDatabase(db); };
    pre = beforeUpdateSave(db, backupDir, today, version, { ...opt, beforeWrite: readKey });
    if (pre) await beforeEncrypt(pre, key, 'Der Stand vor dem Update');
    return true;
  } catch (e) {
    if (pre) for (const end of ['', ...OPEN_MARKS, ...NAMES_MARKS]) fs.rmSync(`${pre}${end}`, { force: true }); // no state, no markers: the next start tries again
    console.error('Stand vor dem Update nicht gesichert –', errorText(e));
    if (opt.onError) opt.onError(e);
    return false;
  }
}
// Name of the state before an update: before-update-<previous version>.db (appears under `Stand vorher`, own retention;
// UPDATE_RE is part of PRE_RE, but not in the rotation of the other states)
/** Length of the version part in the name */
const UPDATE_NAME_MAX = 60;
/** this many states before an update stay */
const UPDATE_KEEP = 2;

/**
 * Back up the current state before something big happens (restore, migration, reset everything) – appears under
 * 'Einstellungen › Datensicherung' › `Stand vorher`. One function for all paths (concept 01.12., BT8-08): unique name,
 * the newest BEFORE_KEEP stay, the new one is never deleted.
 * @param {import('./types.js').Db} db database
 * @param {string} backupDir backup folder
 * @param {() => string} today date YYYY-MM-DD
 * @param {string} [protect] file name that stays during cleanup – the state that is about to be restored (BT9b-02: otherwise
 *   backing up first cleaned up exactly the oldest one, and the restore ended with 404)
 * @returns {string} path of the backup
 */
export function beforeSave(db, backupDir, today, protect = '') {
  const pre = beforePath(backupDir, today);
  // first under .tmp, then rename: an abort would otherwise leave an empty file that counted as a valid state and during
  // cleanup pushed out a good one (audit run 9, BT9b-05)
  const tmp = `${pre}.tmp`;
  try { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  fs.renameSync(tmp, pre);
  beforeCleanup(backupDir, pre, protect);
  return pre;
}

/**
 * Like beforeSave, but the copy is created in the backup thread (vacuumInto from lib/backup/backups.js: .tmp, then rename):
 * VACUUM INTO in the main thread stopped the server – about 0.3 s at 17 MB, roughly 2 s at 100 MB, printer/MQTT processing included
 * (audit run 9, BT9-08). For the paths that are asynchronous anyway (restore, restore package, reset everything).
 * @param {(file: string) => Promise<string>} vacuumInto copy of the database into a file (worker, otherwise direct)
 * @param {string} backupDir backup folder
 * @param {() => string} today date YYYY-MM-DD
 * @param {string} [protect] file name that stays during cleanup (see beforeSave)
 * @returns {Promise<string>} path of the backup
 */
export async function beforeSaveImBackground(vacuumInto, backupDir, today, protect = '') {
  const pre = beforePath(backupDir, today);
  await vacuumInto(pre);
  beforeCleanup(backupDir, pre, protect);
  return pre;
}

/**
 * Free, unique name for a `Stand vorher`: (before-YYYY-MM-DD-HHMMSS[-n].db); creates the folder.
 * @param {string} backupDir
 * @param {() => string} today
 * @returns {string}
 */
function beforePath(backupDir, today) {
  const d = new Date(), pad = (/** @type {number} */ n) => String(n).padStart(2, '0'), at = zoneParts(TZ, d); // day and time in the display zone
  const stamp = `${BEFORE_PREFIX}${today()}-${pad(at.hour)}${pad(at.minute)}${pad(d.getSeconds())}`;
  fs.mkdirSync(backupDir, { recursive: true });
  let pre = path.join(backupDir, `${stamp}.db`);
  for (let i = 2; fs.existsSync(pre); i++) pre = path.join(backupDir, `${stamp}-${i}.db`);
  return pre;
}

/**
 * Keep only the newest BEFORE_KEEP `Stand vorher`; the new one and protect always stay. The copies before-update-…` and before-rollback-…`
 * are not counted by the rotation: they drop out after 90 days (lib/db/names-before.js beforeOldRemove, k12d2-2).
 * @param {string} backupDir
 * @param {string} pre state just written
 * @param {string} protect
 * @returns {void}
 */
function beforeCleanup(backupDir, pre, protect) {
  const older = fs.readdirSync(backupDir).filter((f) => PRE_RE.test(f) && !UPDATE_RE.test(f) && !ROLLBACK_RE.test(f) && f !== path.basename(pre) && f !== protect)
    .map((f) => ({ f, t: fs.statSync(path.join(backupDir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of older.slice(BEFORE_KEEP - 1)) fs.rmSync(path.join(backupDir, f), { force: true });
}
/**
 * Create a `Stand vorher` (in the backup thread if possible) and encrypt it right away for encrypted packages.
 * @param {((file: string) => Promise<string>)|null|undefined} vacuumInto backup in the thread (lib/backup/backups.js)
 * @param {any} db database
 * @param {string} backupDir backup folder
 * @param {() => string} today date
 * @param {import('../auth/encryption.js').KeyMaterial|null} key null = plaintext
 * @param {string} [protect] file name that stays during cleanup
 * @param {string} [what] occasion for the message if encrypting fails
 * @returns {Promise<string>} path
 * @throws {Error} HttpError 507 or 503 if encrypting fails (the plaintext state is then deleted, the operation aborts)
 */
export async function beforeStateCreate(vacuumInto, db, backupDir, today, key, protect = '', what = 'Der Stand vor dem Vorgang') {
  const pre = vacuumInto ? await beforeSaveImBackground(vacuumInto, backupDir, today, protect) : beforeSave(db, backupDir, today, protect);
  await beforeEncrypt(pre, key, what);
  return pre;
}
/**
 * Encrypt `Stand vorher` if the packages are encrypted (a1b-5: otherwise customers and password hashes lay as plaintext next to the
 * encrypted package). The name stays before-….db; the file then carries the magic bytes of encrypted files and can be restored only with a password or code.
 * Write .tmp first and verify, then replace. If it fails (disk full, permissions), a plaintext state never appears (K1c, owner decision
 * 16.12.): .tmp and the unencrypted intermediate state are deleted, the function throws with the cause, the operation aborts.
 * @param {string} pre path of the state (SQLite)
 * @param {import('../auth/encryption.js').KeyMaterial|null} key null = do nothing
 * @param {string} [what] occasion, starts the message (e.g. the state before the update)
 * @returns {Promise<boolean>} true = encrypted, false = no key, nothing to do
 * @throws {Error} HttpError 507 (storage full) or 503 with a German message and cause
 */
export async function beforeEncrypt(pre, key, what = 'Der Stand vor dem Vorgang') {
  if (!key) return false;
  const tmp = `${pre}.enc.tmp`;
  /** @type {{ out: import('node:fs').WriteStream|null, error: unknown }} */
  const state = { out: null, error: null };
  try {
    await encryptToTmp(pre, tmp, key, state);
    return true;
  } catch (e) {
    await closeStream(state.out);
    for (const file of [tmp, pre]) await removeSure(file); // the unencrypted intermediate state must never stay behind
    throw encryptFailure(what, state.error ?? e); // the error of the target shows the cause, that of the encryption stream only `Ziel geschlossen` (target closed)
  }
}
/**
 * Encrypt the state in .tmp, verify it and put it over the state.
 * @param {string} pre path of the state (SQLite)
 * @param {string} tmp target file .enc.tmp
 * @param {import('../auth/encryption.js').KeyMaterial} key key
 * @param {{ out: import('node:fs').WriteStream|null, error: unknown }} state remembers stream and first write error for the cleanup
 * @returns {Promise<void>}
 */
async function encryptToTmp(pre, tmp, key, state) {
  fs.rmSync(tmp, { force: true }); // a link to a foreign file is removed, never written to (a12bd2-2)
  const stream = state.out = fs.createWriteStream(tmp, { flags: 'wx' });
  stream.once('error', (e) => { state.error = e; });
  const closedPromise = new Promise((resolve, reject) => { stream.once('finish', () => resolve(null)); stream.once('error', reject); });
  closedPromise.catch(() => {}); // if the stream fails before waiting for it, the error is already in state.error (otherwise an unhandled promise error)
  const r = await packageOutput(stream, key, async (sink) => { await pipeline(fs.createReadStream(pre), sink, { end: false }); });
  stream.end(); await closedPromise;
  if (r) await checkWithKey(tmp, r.fileKey, r.headLength);
  fs.renameSync(tmp, pre);
}
/** Occasion in the message if the state before restoring a package cannot be encrypted (a1b-5: protected with a password if the packages are) */
const BEFORE_IMPORT = 'Der Stand vor dem Einspielen';
/** HTTP-Status `Konflikt` */
const HTTP_CONFLICT = 409;
/** Message when an unencrypted package is to be restored while encryption is active (a2bd2-1) */
const PLAINTEXT_MESSAGE = 'Dieses Paket ist NICHT verschlüsselt, die Verschlüsselung der Sicherungen ist aber eingeschaltet. Es kann vor dem Einschalten '
  + 'entstanden sein, oder jemand hat es in den Sicherungsordner oder aufs NAS gelegt und den Inhalt verändert (Kunden, Drucker). '
  + 'Spiele es nur zurück, wenn du sicher bist, dass es von dir stammt, und bestätige das ausdrücklich.';
/**
 * Plaintext package with active encryption: perhaps placed by hand or created before switching on – only after explicit confirmation (a2bd2-1).
 * @param {unknown} key key of the packages (null = encryption off)
 * @param {boolean|undefined} yes explicitly confirmed
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @returns {void}
 * @throws {Error} HttpError 409
 */
export function plaintextLock(key, yes, HttpError) { if (key && !yes) throw Object.assign(new HttpError(HTTP_CONFLICT, PLAINTEXT_MESSAGE), { reason: 'package_plain' }); }
/** Marker (`kind`, until NAMES_VERSION 8 `art`) of a media package in layerholm-migration.json; older packages carry `medien` */
export const MEDIA_KIND = 'media';
/** all markers a media package can carry (new and old) */
const MEDIA_KINDS = [MEDIA_KIND, OLD_KIND_FIELD.mediaKind];
/**
 * Kind of a package from its info file: `kind` (K1), for packages of earlier versions `art`.
 * @param {Record<string, any>|null|undefined} info content of layerholm-migration.json
 * @returns {string} the kind, empty when the package has none
 */
export function packageKind(info) {
  const old = OLD_KIND_FIELD.old;
  if (info?.kind === undefined && info?.[old] !== undefined) legacyUseNote('read', `Paketkopf: ${old}`, 'kind');
  return String(info?.kind ?? info?.[old] ?? '');
}
/** Folder for complete backups on the NAS of the user (a visible name: users browse this folder) */
export const COMPLETE_SUBFOLDER = 'Komplett';
/** Name of the marker file in the package */
const INFO_NAME = INFO_NAMES[0];
/** a restored database must have at least this many of the typical tables (spools, settings, users) */
const MIN_KNOWN_TABLES = 2;

/** tar works in blocks of 512 bytes (header, padded content, end blocks) */
const TAR_BLOCK = 512;
/** Chunk size when copying out an entry – limits the memory needed */
const COPY_CHUNK = 4 * 1024 * 1024;
/** ustar name field: 100 bytes, one of them for the terminating null */
const TAR_NAME_MAX = 99;
/** Largest PAX/GNU preamble for long names (64 KB is enough for any path) */
const LONG_NAME_MAX = 65536;
/** Position of the type field in the tar header and the types of the name preambles (PAX 'x', GNU 'L') */
const TAR_TYPE_PLACE = 156;
/** Random part in the name of the working files: base 36, characters 2 to 8 = 6 characters */
const RANDOM_BASE = 36, RANDOM_END = 8;
const TAR_TYPE_PAX = 0x78;
const TAR_TYPE_LONG = 0x4c;
/** Milliseconds per second (tar stores the modification time in seconds) */
const MS_PER_SECOND = 1000;
/** Length of the marker at the start of every SQLite file (`SQLite format 3\0`) */
const SQLITE_MAGIC_LENGTH = 16;
// ustar stores the size in 11 octal digits – larger files (over 8 GiB) do not fit and are skipped
const TAR_MAX_FILE = 8 ** 11 - 1;
// read the size from the marker file at most this large (against nonsense in foreign files)
const INFO_MAX = 64 * 1024;

/**
 * @typedef {[string, string, number]} PackageFile  name in the package, path on disk, size in bytes
 */

/* ---------------- Writing ---------------- */

/**
 * Number as octal text for a tar header field.
 * @param {number} n number
 * @param {number} len field length in bytes
 * @returns {string} octal number with a null at the end
 */
const oct = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';

/**
 * ustar header block. The numbers are the fixed field positions of the ustar format
 * (name 0, mode 100, owner 108/116, size 124, time 136, checksum 148, type 156, marker 257).
 * @param {string} name name in the package
 * @param {number} size size in bytes
 * @param {number} mtime milliseconds
 * @param {string} [type] '0' file, 'x' PAX
 * @returns {Buffer}
 */
export function tarHeader(name, size, mtime, type = '0') {
  const header = Buffer.alloc(TAR_BLOCK);
  header.write(name.slice(0, TAR_NAME_MAX), 0, 'ascii');
  header.write(oct(0o644, 8), 100); header.write(oct(0, 8), 108); header.write(oct(0, 8), 116);
  header.write(oct(size, 12), 124); header.write(oct(Math.floor(mtime / MS_PER_SECOND), 12), 136);
  header.write('        ', 148); header.write(type, TAR_TYPE_PLACE); // the checksum field counts as spaces when calculating
  header.write('ustar\u000000', 257, 'binary');
  let sum = 0;
  for (let i = 0; i < TAR_BLOCK; i++) sum += header[i];
  header.write(oct(sum, 7) + ' ', 148, 'ascii');
  return header;
}
/**
 * Null bytes up to the end of the started block.
 * @param {number} n size of the content in bytes
 * @returns {Buffer} padding to full 512-byte blocks
 */
export const tarPad = (n) => Buffer.alloc((TAR_BLOCK - (n % TAR_BLOCK)) % TAR_BLOCK);

/**
 * Header of an entry; names with umlauts or over 99 characters get a PAX preamble.
 * @param {string} name name in the package
 * @param {number} size size in bytes
 * @param {number} mtime modification time in milliseconds
 * @returns {Buffer}
 */
function tarEntryHead(name, size, mtime) {
  if (/^[\x20-\x7e]{1,99}$/.test(name)) return tarHeader(name, size, mtime);
  // PAX: `<length> path=<name>\n`, the length counts itself
  const body = ` path=${name}\n`;
  const bodyBytes = Buffer.byteLength(body);
  let len = bodyBytes + 1;
  while (String(len).length + bodyBytes !== len) len = String(len).length + bodyBytes;
  const record = Buffer.from(`${len}${body}`);
  const asciiName = name.replace(/[^\x20-\x7e]/g, '_').slice(-TAR_NAME_MAX); // substitute name for programs without PAX
  return Buffer.concat([tarHeader('PaxHeader', record.length, mtime, 'x'), record, tarPad(record.length), tarHeader(asciiName, size, mtime)]);
}

/**
 * Write into a stream and wait when the buffer is full (otherwise a large package ends up entirely in memory).
 * @param {import('node:stream').Writable} out
 * @param {Buffer} buf
 * @returns {Promise<void>}
 */
function streamWrite(out, buf) {
  if (out.destroyed) return Promise.reject(new Error('Ziel geschlossen'));
  if (out.write(buf)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = (/** @type {Error|undefined} */ e) => { out.off('drain', done); out.off('close', closed); out.off('error', done); if (e) reject(e); else resolve(); };
    const closed = () => done(new Error('Ziel geschlossen'));
    out.once('drain', done); out.once('close', closed); out.once('error', done);
  });
}

/**
 * Stream a file as an entry.
 * @param {import('node:stream').Writable} out
 * @param {string} name name in the package
 * @param {string} full path on disk
 * @param {(bytes: number) => void} [onBytes] progress
 * @returns {Promise<void>}
 */
async function writeFileEntry(out, name, full, onBytes = () => {}) {
  const stats = await fs.promises.stat(full);
  if (stats.size > TAR_MAX_FILE) { console.log('Paket: zu groß für tar, übersprungen', name); return; }
  await streamWrite(out, tarEntryHead(name, stats.size, stats.mtimeMs));
  let written = 0;
  // end: only as much as announced in the header – if the file grows in the meantime, the tar stays intact anyway
  const source = stats.size ? fs.createReadStream(full, { end: stats.size - 1 }) : [];
  for await (const chunk of source) { await streamWrite(out, chunk); written += chunk.length; onBytes(chunk.length); }
  if (written < stats.size) throw new Error(`${name} wurde beim Lesen kürzer`);
  await streamWrite(out, tarPad(stats.size));
}

/**
 * Skip an unreadable file or one deleted in the meantime instead of aborting the whole package. Only if nothing
 * of it has been written yet – otherwise the tar would be broken; then rethrow.
 * @param {import('node:stream').Writable} out target stream
 * @param {PackageFile} file name in the package, path on disk, size
 * @param {(bytes: number) => void} [onBytes] progress
 * @returns {Promise<void>}
 */
async function writeFileOrSkip(out, [name, full], onBytes) {
  try { await fs.promises.access(full, fs.constants.R_OK); } catch (e) { console.log('Paket: übersprungen', name, errorText(e)); return; }
  await writeFileEntry(out, name, full, onBytes);
}

/**
 * Write a package encrypted or in plaintext into a stream. When encrypted, the plaintext goes through an encryption stream
 * (lib/auth/encryption.js) that ends in `out`; `out` is not closed.
 * @param {import('node:stream').Writable} out target
 * @param {import('../auth/encryption.js').KeyMaterial|null|undefined} key null = unencrypted
 * @param {(sink: import('node:stream').Writable) => Promise<void>} write writes the tar into the given stream
 * @returns {Promise<{ fileKey: Buffer, headLength: number }|null>} key of this file (for checking right after) or null
 */
export async function packageOutput(out, key, write) {
  if (!key) { await write(out); return null; }
  const enc = encryptPower(key);
  enc.pipe(out, { end: false });
  /** Target closed or faulty: abort the stream with the error of the target so that the cause stays visible. @param {unknown} [e] @returns {void} */
  const abort = (e) => { enc.destroy(e instanceof Error ? e : new Error('Ziel geschlossen')); };
  out.once('error', abort); out.once('close', abort);
  const done = new Promise((resolve, reject) => { enc.once('end', () => resolve(null)); enc.once('error', reject); });
  done.catch(() => {}); // if write() fails first, done is never awaited: without this an unhandled promise error (crashed the process)
  try { await write(enc); enc.end(); await done; } finally { out.off('error', abort); out.off('close', abort); }
  return { fileKey: enc.fileKey, headLength: enc.headLength };
}

/**
 * Write the whole package: marker, database, files, end blocks. The stream is not closed.
 * @param {import('node:stream').Writable} out target stream
 * @param {{ dbFile: string|null, files: PackageFile[], info: Record<string, any>, onBytes?: (bytes: number) => void }} p
 *   database copy (null = without database, only for the media package), file list, extra details for the marker file, progress
 * @returns {Promise<void>}
 */
export async function writePackage(out, { dbFile, files, info, onBytes }) {
  const json = Buffer.from(JSON.stringify({ app: 'Layerholm', ...info, date: new Date().toISOString(), files: files.length }, null, 1));
  await streamWrite(out, tarHeader(INFO_NAME, json.length, Date.now()));
  await streamWrite(out, json); await streamWrite(out, tarPad(json.length));
  if (dbFile) await writeFileEntry(out, DB_NAME, dbFile, onBytes);
  for (const file of files) await writeFileOrSkip(out, file, onBytes);
  await streamWrite(out, Buffer.alloc(2 * TAR_BLOCK)); // tar ends with two empty blocks
}

/**
 * Walk a folder recursively (without hidden files), without blocking the server.
 * @param {string} dir folder on disk
 * @param {string} rel name in the package
 * @param {PackageFile[]} out list to append to
 * @returns {Promise<PackageFile[]>} the same list
 */
async function walk(dir, rel, out) {
  let list = [];
  try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; } // folder missing → nothing to take along
  for (const entry of list) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name), relName = `${rel}/${entry.name}`;
    if (entry.isDirectory()) await walk(full, relName, out);
    else if (entry.isFile()) out.push([relName, full, await fs.promises.stat(full).then((s) => s.size, () => 0)]);
  }
  return out;
}

/**
 * Location of a folder: the library can be elsewhere (LIBRARY_DIR), everything else is in the data folder.
 * @param {string} DATA_DIR data folder
 * @param {string} folder folder name in the package
 * @returns {string} path on disk
 */
const folderDir = (DATA_DIR, folder) => (folder === 'library' && process.env.LIBRARY_DIR ? process.env.LIBRARY_DIR : path.join(DATA_DIR, folder));

/**
 * Collect files for a package.
 * @param {string} DATA_DIR data folder
 * @param {string[]} folders folder names
 * @param {string[]} [single] single files directly in the data folder
 * @returns {Promise<PackageFile[]>}
 */
export async function collectFiles(DATA_DIR, folders, single = []) {
  /** @type {PackageFile[]} */
  const out = [];
  for (const folder of folders) await walk(folderDir(DATA_DIR, folder), folder, out);
  for (const name of single) {
    const full = path.join(DATA_DIR, name);
    const stats = await fs.promises.stat(full).catch(() => null); // file missing: do not take it along
    if (stats && stats.isFile()) out.push([name, full, stats.size]);
  }
  return out;
}

/* ---------------- Reading ---------------- */

/**
 * How many padding bytes follow content of this size?
 * @param {number} size size in bytes
 * @returns {number} tar pads every content to full 512-byte blocks
 */
const tarPadding = (size) => (TAR_BLOCK - (size % TAR_BLOCK)) % TAR_BLOCK;

/**
 * Read the size field of a tar header. Only octal digits up to TAR_MAX_FILE – a negative size made the reader
 * jump backwards endlessly (A9d-01). Name preamble (PAX 'x', GNU 'L') at most LONG_NAME_MAX, otherwise it would lie
 * entirely in memory (A9d-05).
 * @param {Buffer} header header block (512 bytes)
 * @param {import('./types.js').HttpErrorClass} HttpError error class of the app (400 to the browser)
 * @returns {number} size in bytes
 */
function tarSize(header, HttpError) {
  const field = header.toString('latin1', 124, 136).replace(/\0.*$/, '').trim() || '0';
  const size = /^[0-7]{1,11}$/.test(field) ? parseInt(field, 8) : -1;
  const preamble = [TAR_TYPE_PAX, TAR_TYPE_LONG].includes(header[TAR_TYPE_PLACE]);
  if (size < 0 || (preamble && size > LONG_NAME_MAX)) throw new HttpError(400, 'Umzugspaket beschädigt (ungültige Größe)');
  return size;
}
/**
 * Text from a fixed field, cut off at the first null (C string).
 * @param {Buffer} buf header block
 * @param {BufferEncoding} enc character set
 * @param {number} start first byte
 * @param {number} end end (exclusive)
 * @returns {string}
 */
const cString = (buf, enc, start, end) => buf.toString(enc, start, end).replace(/\0.*$/s, '');
/**
 * Does the file start with the SQLite marker?
 * @param {string} file path
 * @returns {boolean} real SQLite file?
 */
function fileIsSqlite(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const magic = Buffer.alloc(SQLITE_MAGIC_LENGTH);
    fs.readSync(fd, magic, 0, SQLITE_MAGIC_LENGTH, 0);
    return magic.toString('latin1') === 'SQLite format 3\0';
  } finally { fs.closeSync(fd); }
}

/**
 * Reader over an open file: read(len) reads from the current position, skip(len) jumps ahead.
 * @param {fs.promises.FileHandle} fh open file
 * @returns {TarReader}
 */
function tarReader(fh) {
  let pos = 0;
  /**
   * Read len bytes from the current position and advance (shorter at the end of the file).
   * @param {number} len number of bytes
   * @returns {Promise<Buffer>}
   */
  const read = async (len) => {
    const buffer = Buffer.alloc(len);
    const { bytesRead } = await fh.read(buffer, 0, len, pos);
    pos += len;
    return buffer.subarray(0, bytesRead);
  };
  const skip = (/** @type {number} */ len) => { pos += len; };
  return { read, skip, eof: false };
}
/** @typedef {{ read: (len: number) => Promise<Buffer>, skip: (len: number) => void, eof: boolean }} TarReader eof = file ended without tar end blocks */

/**
 * Read single entries of a tar archive: header, target in the target folder, copying the data.
 * Returns: parseTarHeader, tarTarget, copyTarEntry.
 * @param {{ HttpError: import('./types.js').HttpErrorClass }} deps what is needed from the main part
 */
function createTarEntries(deps) {
  const { HttpError } = deps;
  /**
   * Read the header block: size, type ('0' file, 'x' PAX, 'L' GNU long name …) and name (field positions as in tarHeader).
   * @param {Buffer} header header block (512 bytes)
   * @returns {{ size: number, type: string, name: string }}
   */
  function parseTarHeader(header) {
    if (header.toString('latin1', 257, 262) !== 'ustar') throw new HttpError(400, noDatabaseText(0));
    const size = tarSize(header, HttpError);
    const type = String.fromCharCode(header[TAR_TYPE_PLACE] || 48); // empty type field (old tar) = 48 = '0' = normal file
    const name = cString(header, 'utf8', 0, 100);
    const prefix = cString(header, 'utf8', 345, 500);
    return { size, type, name: prefix ? `${prefix}/${name}` : name };
  }

  /**
   * Where to put an entry? Only normal files, no `..`/hidden parts, no drive letters;
   * the first .db at the top = database, otherwise only into allowed folders or as an allowed single file. null = skip.
   * @param {string} name name in the package
   * @param {string} type entry type from the header
   * @param {string} dbOut target path of the database
   * @param {string} stage intermediate folder for files
   * @param {boolean} gotDb was the database already found?
   * @returns {string|null} target path or null
   */
  function tarTarget(name, type, dbOut, stage, gotDb) {
    const cleanName = name.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^layerholm-(migration|umzug)[^/]*\//, '');
    // old packages carry the German names ('kaufbelege/…', 'druck-grafik.png'): map them to the new ones
    const parts = cleanName.split('/').filter(Boolean).map((p, i) => (i === 0 ? dataNameNew(p) : p));
    const allowed = (type === '0' || type === '\0') && !parts.some((p) => p === '..' || p.startsWith('.') || p.includes(':'));
    if (!allowed || !parts.length) return null;
    if (parts.length === 1 && /\.db$/i.test(parts[0]) && !gotDb) return dbOut;
    if (parts.length === 1 && [...PACKAGE_FILES, ...GATEWAY_FILES].includes(parts[0])) return path.join(stage, '_files', parts[0]);
    if (parts.length >= 2 && ALLOWED_FOLDER.includes(parts[0])) return path.join(stage, ...parts);
    return null;
  }

  /**
   * Write the content of an entry piece by piece into an open file.
   * @param {(len: number) => Promise<Buffer>} read reader
   * @param {number} out file number
   * @param {number} size size of the entry
   * @returns {Promise<void>}
   */
  async function copyChunks(read, out, size) {
    let left = size;
    while (left > 0) {
      const chunk = await read(Math.min(left, COPY_CHUNK));
      if (!chunk.length) throw new HttpError(400, 'Umzugspaket unvollständig');
      await new Promise((resolve, reject) => fs.write(out, chunk, (e) => (e ? reject(e) : resolve(null))));
      left -= chunk.length;
    }
  }
  /**
   * Create an entry as a file (folders are created).
   * @param {(len: number) => Promise<Buffer>} read reader
   * @param {string} target target path
   * @param {number} size size of the entry
   * @returns {Promise<void>}
   */
  async function copyTarEntry(read, target, size) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const out = fs.openSync(target, 'w');
    try { await copyChunks(read, out, size); } finally { fs.closeSync(out); }
  }

  return { parseTarHeader, tarTarget, copyTarEntry };
}

/**
 * Reader and path protection – with the HttpError of the app, so that errors reach the browser as 400.
 * @param {{ HttpError: import('./types.js').HttpErrorClass }} deps
 * @returns {PackageReader}
 */
export function createPackageReader({ HttpError }) {
  const { parseTarHeader, tarTarget, copyTarEntry } = createTarEntries({ HttpError });

  /**
   * Long name from a PAX ('x') or GNU ('L') entry.
   * @param {(len: number) => Promise<Buffer>} read reader
   * @param {string} type 'x' or 'L'
   * @param {number} size size of the preamble entry
   * @returns {Promise<string|null>} name or null (none)
   */
  async function readLongName(read, type, size) {
    const body = (await read(size + tarPadding(size))).toString('utf8', 0, size);
    if (type === 'L') return body.replace(/\0.*$/s, '');
    const match = body.match(/(?<!\d)\d+ path=([^\n]*)\n/);
    return match ? match[1] : null;
  }

  /**
   * Read the next entry (PAX/GNU long names are combined); null = end.
   * @param {TarReader} r
   * @returns {Promise<{ size: number, type: string, name: string } | null>}
   */
  async function nextEntry(r) {
    const { read } = r;
    let longName = null;
    for (;;) {
      const header = await read(TAR_BLOCK);
      if (header.length < TAR_BLOCK) { r.eof = true; return null; }
      if (header.every((x) => x === 0)) return null;
      const e = parseTarHeader(header);
      if (e.type !== 'x' && e.type !== 'L') return { ...e, name: longName || e.name };
      longName = await readLongName(read, e.type, e.size);
    }
  }

  /**
   * Process all entries; returns the number of files and whether the database was among them.
   * @param {TarReader} r reader
   * @param {string} dbOut target path of the database
   * @param {string} stage intermediate folder for files
   * @param {boolean} [dbOnly] extract only the database, just count files
   * @returns {Promise<{ files: number, gotDb: boolean }>}
   */
  async function extractEntries(r, dbOut, stage, dbOnly = false) {
    let files = 0, gotDb = false;
    for (let e = await nextEntry(r); e; e = await nextEntry(r)) {
      const target = tarTarget(e.name, e.type, dbOut, stage, gotDb);
      if (target === dbOut) gotDb = true; else if (target) files++;
      if (!target || (dbOnly && target !== dbOut)) { r.skip(e.size + tarPadding(e.size)); continue; }
      await copyTarEntry(r.read, target, e.size);
      r.skip(tarPadding(e.size));
    }
    return { files, gotDb };
  }

  /**
   * Read a tar: files to stage/<folder>/… (single files to stage/_files), the database to dbOut.
   * @param {string} file package file
   * @param {string} dbOut target path of the database
   * @param {string} stage intermediate folder for files
   * @param {boolean} [dbOnly] only the database (backup check)
   * @param {boolean} [needDb] false = a package without a database is fine (media package)
   * @returns {Promise<number>} number of files (without the database)
   */
  async function untar(file, dbOut, stage, dbOnly = false, needDb = true) {
    const fh = await fs.promises.open(file, 'r');
    let result;
    try { result = await extractEntries(tarReader(fh), dbOut, stage, dbOnly); } finally { await fh.close(); }
    if (needDb && !result.gotDb) throw new HttpError(400, result.files ? ONLY_FILES : noDatabaseText(0));
    return result.files;
  }

  /**
   * Check a package: read it through completely (structure intact, end blocks there?) and extract only the database.
   * @param {string} file package file
   * @param {string} dbOut target path of the database
   * @returns {Promise<{ files: number, complete: boolean }>}
   */
  async function checkPackage(file, dbOut) {
    const fh = await fs.promises.open(file, 'r');
    try {
      const r = tarReader(fh), res = await extractEntries(r, dbOut, path.dirname(dbOut), true);
      if (!res.gotDb) throw new HttpError(400, noDatabaseText(res.files));
      return { files: res.files, complete: !r.eof };
    } finally { await fh.close(); }
  }

  /**
   * Read the marker (layerholm-migration.json, earlier layerholm-umzug.json) of a package – null if it has none.
   * @param {string} file package file
   * @returns {Promise<Record<string, any> | null>}
   */
  async function readInfo(file) {
    const fh = await fs.promises.open(file, 'r');
    try {
      const r = tarReader(fh), e = await nextEntry(r);
      if (!e || !INFO_NAMES.includes(e.name) || e.size > INFO_MAX) return null;
      return JSON.parse((await r.read(e.size)).toString('utf8'));
    } catch { return null; } finally { await fh.close(); } // not a valid tar – no marker
  }
  return { untar, tarTarget, readInfo, checkPackage };
}

/**
 * Restore a package (tar) or a database backup (.db) that already lies as a file in the container.
 * Database: tables are replaced (the current state is backed up beforehand as before-…`); files are put into the
 * folders, replacing those with the same name.
 * @param {{ db: import('./types.js').Db, DATA_DIR: string, HttpError: import('./types.js').HttpErrorClass,
 *   trash: { restoreBackup: (file: string, opt?: { keepCredentials?: boolean }) => { tables: number, test_notice?: string } }, today: () => string,
 *   keepCredentials?: boolean | (() => boolean), vacuumInto?: ((file: string) => Promise<string>)|null,
 *   key?: () => import('../auth/encryption.js').KeyMaterial|null,
 *   writeKey?: () => import('../auth/encryption.js').KeyMaterial|null }} deps
 *   key: if set, `Stand vorher` is encrypted (a1b-5); writeKey: like key, but throws on an unusable key
 *   (default: key)  keepCredentials as a
 *   function: decided only at restore time; vacuumInto: `Stand vorher` in the backup thread (BT9-08)
 * @returns {{ importFile: (file: string, opt?: { password?: string, plaintextConfirmed?: boolean, photos?: string }) =>
 *     Promise<{ tables: number, files: number, before: string, media?: boolean, receiptsMissing?: number, testNotice?: string }>, reader: PackageReader,
 *   checkBackupDatabase: (dbFile: string) => void }} checkBackupDatabase: also for .db backups before `Stand vorher` (BT9d-05)
 */
export function createPackageImport({ db, DATA_DIR, HttpError, trash, today, keepCredentials: accessesKeep = false, vacuumInto = null, key = () => null,
  writeKey = key }) {
  const BACKUP_DIR = path.join(DATA_DIR, 'backups');
  const reader = createPackageReader({ HttpError });

  /**
   * Move a file. Renaming fails across drive boundaries (e.g. LIBRARY_DIR on another volume) –
   * then copy and delete.
   * @param {string} full source
   * @param {string} target target (folders are created)
   * @returns {void}
   */
  function moveFile(full, target) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try { fs.renameSync(full, target); } catch { copyWhole(full, target); fs.rmSync(full, { force: true }); }
  }
  /**
   * Put a folder from the intermediate folder into its place. Receipts of a media package do not overwrite existing ones
   * (the night package may have brought newer receipts).
   * @param {string} stage intermediate folder
   * @param {string} folder folder name in the package
   * @param {boolean} onlyMedia media package
   * @returns {Promise<void>}
   */
  async function moveFolder(stage, folder, onlyMedia) {
    if (!fs.existsSync(path.join(stage, folder))) return;
    for (const [rel, full] of await walk(path.join(stage, folder), '', [])) {
      const target = path.join(folderDir(DATA_DIR, folder), rel);
      if (onlyMedia && NOT_OVERWRITE.includes(folder) && fs.existsSync(target)) fs.rmSync(full, { force: true });
      else moveFile(full, target);
    }
  }
  /**
   * Put files from the intermediate folder into their place.
   * @param {string} stage intermediate folder
   * @param {boolean} [onlyMedia] media package: take over only photos and clips, discard everything else in it
   * @param {boolean} [encrypted] package was encrypted: only then do the gateway files count (otherwise keys and capsules lie open in the package)
   * @returns {Promise<{ gatewayIgnored: boolean }>}
   */
  async function moveInto(stage, onlyMedia = false, encrypted = false) {
    for (const folder of onlyMedia ? NIGHT_MEDIA_FOLDER : ALLOWED_FOLDER) await moveFolder(stage, folder, onlyMedia);
    if (onlyMedia) return { gatewayIgnored: false };
    for (const name of PACKAGE_FILES) {
      const src = path.join(stage, '_files', name);
      if (!fs.existsSync(src)) continue;
      if (name === DELETE_LIST_FILE) deleteListMerge(DATA_DIR, src);
      else moveFile(src, path.join(DATA_DIR, name));
    }
    if (encrypted) { gatewayFilesPutBack(stage, DATA_DIR, moveFile); return { gatewayIgnored: false }; }
    const ignored = GATEWAY_FILES.some((n) => fs.existsSync(path.join(stage, '_files', n)));
    if (ignored) console.log('Paket ohne Verschlüsselung: Kapseln und Schlüssel des Gast-Zugangs darin wurden nicht übernommen');
    return { gatewayIgnored: ignored };
  }
  /**
   * Check the database before anything is replaced: a real SQLite file with at least two of the typical tables.
   * @param {string} dbFile database from the package
   * @returns {void}
   * @throws {Error} HttpError 400 if it is not a Layerholm database
   */
  function checkBackupDatabase(dbFile) {
    if (!fileIsSqlite(dbFile)) throw new HttpError(400, 'Die Datenbank im Paket ist beschädigt');
    db.prepare('ATTACH DATABASE ? AS chk').run(dbFile);
    let knownTables;
    try {
      knownTables = db.prepare("SELECT COUNT(*) AS n FROM chk.sqlite_master WHERE type = 'table' AND name IN ('spools', 'settings', 'users')").get().n;
    } finally { db.exec('DETACH DATABASE chk'); }
    if (knownTables < MIN_KNOWN_TABLES) throw new HttpError(400, 'Das ist keine Layerholm-Sicherung');
  }

  /**
   * Remove photos and models of wishes that do not (or no longer) exist in the database or whose photo/file is deleted there –
   * after a media package: it may contain photos of deleted guests, the database (including the deletion list) is not restored in the process.
   * @returns {number} removed files/folders
   */
  function wishFilesWithoutWishRemove() {
    // without a wish table (print wishes never used, test database) nothing is known – then delete nothing
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'wishes'").get()) return 0;
    let n = 0;
    const fotos = new Set(db.prepare('SELECT photo FROM wishes WHERE photo IS NOT NULL').all().map((r) => String(r.photo)));
    const photoDir = folderDir(DATA_DIR, 'wish-photos');
    for (const f of fs.existsSync(photoDir) ? fs.readdirSync(photoDir) : []) {
      if (!fotos.has(f)) { fs.rmSync(path.join(photoDir, f), { recursive: true, force: true }); n++; }
    }
    const withFile = new Set(db.prepare('SELECT id FROM wishes WHERE file_name IS NOT NULL').all().map((r) => String(r.id)));
    const qDir = folderDir(DATA_DIR, 'quarantine');
    for (const d of fs.existsSync(qDir) ? fs.readdirSync(qDir) : []) {
      if (!withFile.has(d)) { fs.rmSync(path.join(qDir, d), { recursive: true, force: true }); n++; }
    }
    if (n) console.log(`Medienpaket: ${n} Wunsch-Datei(en) ohne Wunsch entfernt (gelöschte Gäste bleiben gelöscht)`);
    return n;
  }

  /**
   * Restore a media package: put only photos and clips into their place – the database stays unchanged (the package has
   * none; the data comes from the night package).
   * @param {string} file media package
   * @param {string} work name for intermediate files
   * @returns {Promise<{ tables: number, files: number, before: string, media: true, receiptsMissing: number }>}
   */
  async function importMedia(file, work) {
    const stage = `${work}-files`;
    try {
      const files = await reader.untar(file, `${work}.db`, stage, false, false);
      if (files) await moveInto(stage, true);
      if (files) wishFilesWithoutWishRemove();
      return { tables: 0, files, before: '', media: true, receiptsMissing: receiptsWithoutFile(db, DATA_DIR) };
    } finally {
      fs.rmSync(`${work}.db`, { force: true }); // if a database was in it after all: it is not restored
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }

  /**
   * Restore a package or .db. The source file stays (the caller removes it).
   * @param {string} source package or database (also encrypted)
   * @param {{ password?: string, plaintextConfirmed?: boolean, photos?: string }} [opt] password: password of the backup, needed only for encrypted packages;
   *   plaintextConfirmed: an unencrypted package may also be restored when encryption is active (explicit confirmation by the admin)
   * @returns {Promise<{ tables: number, files: number, before: string, media?: boolean, receiptsMissing?: number, packageLeftOut?: string }>} replaced tables, restored files,
   *   name of the previous-state backup; media: was a media package (files only, data unchanged); receiptsMissing: receipts of the database without a file
   */
  async function importFile(source, opt = {}) {
    const work = workName(BACKUP_DIR), dbFile = `${work}.db`, stage = `${work}-files`, clear = `${work}.clear`;
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    try {
      const file = await clearFile(source, clear, opt.password, HttpError, { key: key(), plaintextConfirmed: opt.plaintextConfirmed });
      const info = fileIsSqlite(file) ? { only: 'database' } : await reader.readInfo(file);
      if (MEDIA_KINDS.includes(packageKind(info))) return await importMedia(file, work);
      const files = fileIsSqlite(file) ? (fs.copyFileSync(file, dbFile), 0) : await reader.untar(file, dbFile, stage);
      checkBackupDatabase(dbFile);
      // own deletion list unreadable → abort before anything is replaced (otherwise deleted people would come back, lib/db/delete-list.js)
      try { deleteListRead(DATA_DIR); } catch (err) { throw new HttpError(409, errorText(err)); }
      const before = path.basename(await beforeStateCreate(vacuumInto, db, BACKUP_DIR, today, writeKey(), '', BEFORE_IMPORT));
      // first the files, then the database: on restore, trash.restoreBackup applies the deletion list (lib/db/delete-list.js) –
      // it finds photos of deleted guests via their wishes and must already find the files for that (audit run 5, BT-2/K5-1).
      // The database is checked beforehand (checkBackupDatabase).
      const moved = files ? await moveInto(stage, false, isEncrypted(source)) : { gatewayIgnored: false };
      const r = trash.restoreBackup(dbFile, { keepCredentials: typeof accessesKeep === 'function' ? accessesKeep() : accessesKeep });
      const notes = { ...(moved.gatewayIgnored ? { gatewayIgnored: true } : {}), ...(r.test_notice ? { testNotice: r.test_notice } : {}) };
      const packageLeftOut = packNote(info?.only || packageKind(info), files, opt.photos);
      return { tables: r.tables, files, before, receiptsMissing: receiptsWithoutFile(db, DATA_DIR), packageLeftOut, ...notes };
    } finally {
      for (const file of [clear, dbFile]) fs.rmSync(file, { force: true });
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
  return { importFile, reader, checkBackupDatabase };
}

/**
 * Name of the working files of a restore; with a random part so that two concurrent ones do not get in each other's way.
 * @param {string} folder backup folder
 * @returns {string}
 */
function workName(folder) {
  return path.join(folder, `.restore-${Date.now()}-${Math.random().toString(RANDOM_BASE).slice(2, RANDOM_END)}`);
}
/**
 * Make the source readable: first decrypt an encrypted package (wrong/missing password: clear message, nothing is changed),
 * everything else stays as it is.
 * @param {string} source package or database
 * @param {string} clear target for the decrypted intermediate file
 * @param {string|undefined} password
 * @param {import('./types.js').HttpErrorClass} HttpError
 * @param {{ key: unknown, plaintextConfirmed?: boolean }} rule encryption is active (key) / plaintext explicitly confirmed
 * @returns {Promise<string>} file that is read like an unencrypted package
 */
async function clearFile(source, clear, password, HttpError, rule) {
  if (!isEncrypted(source)) { plaintextLock(rule.key, rule.plaintextConfirmed, HttpError); return source; }
  try { await decrypt(source, clear, password); } catch (e) {
    throw e instanceof EncryptionError ? Object.assign(new HttpError(400, e.message), { reason: e.code }) : e;
  }
  return clear;
}

/**
 * Completeness check after restoring: purchase receipts of the database whose file is missing in the folder purchase-receipts. After a night package
 * alone (without media/complete package) the older receipts are missing – the owner should learn about that (point M).
 * @param {import('./types.js').Db} db
 * @param {string} DATA_DIR
 * @returns {number} number of receipts without a file (0 even without a receipts table)
 */
export function receiptsWithoutFile(db, DATA_DIR) {
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'purchase_receipt_docs'").get()) return 0;
    const dir = path.join(DATA_DIR, 'purchase-receipts');
    const lines = db.prepare("SELECT file FROM purchase_receipt_docs WHERE file IS NOT NULL AND file <> ''").all();
    return lines.filter((r) => !fs.existsSync(path.join(dir, path.basename(String(r.file))))).length;
  } catch { return 0; /* counting is only a hint, it must not stop the restore */ }
}

/**
 * @typedef {object} PackageReader
 * @property {(file: string, dbOut: string, stage: string, dbOnly?: boolean, needDb?: boolean) => Promise<number>} untar
 * @property {(name: string, type: string, dbOut: string, stage: string, gotDb: boolean) => string|null} tarTarget
 * @property {(file: string) => Promise<Record<string, any> | null>} readInfo
 * @property {(file: string, dbOut: string) => Promise<{ files: number, complete: boolean }>} checkPackage
 */
