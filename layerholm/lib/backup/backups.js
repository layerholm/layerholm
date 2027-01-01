// Core › data backup: nightly backup, pre-action snapshot, restore, cleanup (see lib/core/core.js).
// The package and the complete backup themselves live in lib/backup/backup.js.
// Core parts createBackups and createBackupRoutes (/api/backups/…, POST offsite/run via runOffsiteNow).
import fs from 'node:fs';
import { errorText, quietReport, hourInTimeZone, TZ, counted } from '../util/util.js';
import { databasePath } from '../db/database-name.js';
import { sendFileStream } from '../http/routes-helper.js';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { HttpError as LockError } from '../http/http-error.js';
import { createBackup, cleanBackupLeftovers } from './backup.js';
import { replacedLeft, restoreFailed } from '../core/restore-files.js';
import { zoneParts } from '../util/local-time.js';
import { namesAsideExpire } from '../db/names-aside.js';
import { writeCause } from '../core/write-failure.js';
import { createBackupKey } from '../auth/backup-key.js';
import { isEncrypted } from '../auth/encryption.js';
import { plainSummary, plainDelete, hasEncryptedPackage } from './plain-packages.js';
import { createPackageImport, MEDIA_RE, PRE_RE, EARLIER_RE, IN_USE, beforeStateCreate, plaintextLock } from '../core/package-info.js';
import { NIGHT_STEMS, packageNote } from '../core/package-names.js';
import { receiptsHint } from './migration-ha-copy.js';
/**
 * Log line of a restore, with what the app did with test data.
 * @param {string} name
 * @param {string} what
 * @param {{ before?: string, test_notice?: string }} r
 * @param {boolean} [plaintext]
 * @returns {string}
 */
const restoreLine = (name, what, r, plaintext) => `Sicherung „${name}“ zurückgespielt (${what}; Stand vorher: ${r.before || '–'})`
  + `${plaintext ? ' – Klartext' : ''}${r.test_notice ? `. ${r.test_notice}` : ''}`;
/** Space needed for a restore: when encrypted, the decrypted temporary file comes on top (otherwise package + unpacking = 2) */
const PLACE_FACTOR_ENCRYPTED = 3;
const MB = 1048576, MINUTES_PER_HOUR = 60, HOURS_PER_DAY = 24;
/** Reason in the message when the pre-restore/pre-reset snapshot cannot be encrypted (K1c: then it aborts) */
const BEFORE_RESTORE = 'Der Stand vor dem Zurückspielen', BEFORE_RESET = 'Der Stand vor dem Zurücksetzen';

/**
 * Name, size and time of a file in the backup folder; encrypted packages are flagged.
 * @param {string} folder backup folder
 * @param {string} f file name in the backup folder
 * @param {boolean} [encryptionActive] package encryption is enabled
 * @returns {{ name: string, size: number, mtime: string, encrypted?: true, plaintext?: true }}
 */
function backupFileInfo(folder, f, encryptionActive = false) {
  const s = fs.statSync(path.join(folder, f));
  const enc = (f.endsWith('.tar') || PRE_RE.test(f)) && isEncrypted(path.join(folder, f));
  // with encryption active, an unencrypted package stands out: older than the encryption or placed there from outside (a2bd2-1)
  return { name: f, size: s.size, mtime: s.mtime.toISOString(), ...(enc ? { encrypted: true } : encryptionActive ? { plaintext: true } : {}) };
}

/**
 * What createBackups registers in the core (sections: see Core in lib/core/core.js).
 * @typedef {object} CoreBackups
 * @property {RegExp} BACKUP_RE
 * @property {RegExp} PRE_RE
 * @property {RegExp} MEDIA_RE
 * @property {() => { name: string; size: number; mtime: string; }[]} listBackups Nightly backups (packages and earlier plain databases), newest first.
 * @property {() => { name: string; size: number; mtime: string; media: true; }[]} listMedia Media packages (photos and clips only, lib/backup/backup.js buildMedia),
 *   newest first. Kept separate from listBackups: the
 * @property {() => { name: string; size: number; mtime: string; }[]} listPre
 * @property {(name: string, who?: string|null, opt?: { password?: string, plaintextConfirmed?: boolean }) => Promise<{ ok: true; tables: number; before: string;
 *   files?: number; media?: boolean; receipts_missing?: number;
 *   }>} restoreBackup Restore a backup (snapshot the current state first). Packages (.tar) like a migration package - including receipts; a
 * @property {ReturnType<typeof plainPackagesApi>} plainPackages Unencrypted packages in the backups folder: count them and delete on click
 * @property {() => Promise<string>} backupBefore
 * @property {(file: string) => Promise<string>} vacuumInto
 * @property {ReturnType<typeof import('../core/package-info.js').createPackageImport>} packageImport
 * @property {ReturnType<typeof import('./backup.js').createBackup>} backup
 * @property {ReturnType<typeof import('../auth/backup-key.js').createBackupKey>} encryption key of the backup packages
 * @property {(force?: boolean) => Promise<string | null>} runBackup Write the nightly backup package (once a day; force = replace today's),
 *   then prune by tiers.
 */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * The app started empty because the database was damaged, and nobody restored a backup or created an account yet: a nightly backup now
 * would hold nothing and stand above the good ones in the list to restore from.
 * @param {import('../core/types.js').Db} db
 * @returns {boolean}
 */
const emptyAfterDamage = (db) => !db.prepare('SELECT 1 FROM users LIMIT 1').get() && !!db.prepare("SELECT 1 FROM settings WHERE key = 'database_aside'").get();

/** Reason in the message when buildNightly wrote nothing because storage is almost full */
export const NIGHTLY_SKIPPED = 'Übersprungen: Der Speicher ist fast voll.';

/**
 * One run of the nightly backup from the timer: write the package, then copy it to the network drive; if the package fails
 * or is skipped (null although none exists yet today), report it through the normal notification channel. Separate function,
 * so the reporting can be tested without the timer and a full disk.
 * @param {object} deps
 * @param {(force?: boolean) => Promise<string|null>} deps.runBackup write the nightly package (null = nothing written)
 * @param {{ run: Function }} deps.offsite copy to the network drive (run(file) -> Promise, reports its own errors)
 * @param {() => boolean} deps.todaysBackupExists today's package already exists (then null is not an error)
 * @param {(reason: string) => void} deps.report report with a reason
 * @returns {Promise<void>}
 */
export function nightRun({ runBackup, offsite, todaysBackupExists, report }) {
  return runBackup(false).then((f) => {
    if (f) offsite.run(f).catch(() => { /* offsite reports it itself and shows it in the settings */ });
    else if (!todaysBackupExists()) report(NIGHTLY_SKIPPED);
  }).catch((e) => { console.error('Backup fehlgeschlagen:', errorText(e)); report(`Fehler: ${writeCause(e)}`); });
}

/**
 * Run backups one after another instead of twice: if one is running, a normal call waits for it. "Back up now"
 * (force) then starts a fresh one - the running one has the state from its start; someone who just changed something would get
 * a backup without that change (found 01.12.: the startup backup was still running, "back up now" returned its
 * empty state). Several force calls during one run share the single follow-up backup.
 * @param {(force: boolean) => Promise<string|null>|null} build null = skipped (already backed up today)
 * @returns {(force?: boolean) => Promise<string|null>} runBackup
 */
export function backupRun(build) {
  /** @type {Promise<string|null>|null} */ let running = null;
  /** @type {Promise<string|null>|null} */ let after = null;
  /** Begin a run (or report it as skipped). @param {boolean} force @returns {Promise<string|null>} */
  const start = (force) => {
    const p = build(force);
    if (!p) return Promise.resolve(null);
    running = p.finally(() => { running = null; });
    return running;
  };
  /**
   * Trigger a backup (see above).
   * @param {boolean} [force] replace today's backup ("back up now")
   * @returns {Promise<string|null>}
   */
  return function runBackup(force = false) {
    if (!running) return start(force);
    if (!force) return running; // already running - wait for it
    // the running one's own caller reports its errors - the requested fresh backup runs anyway
    after ||= running.catch(() => null /* reported by the caller of the running backup */).then(() => { after = null; return start(true); });
    return after;
  };
}

/**
 * Set the current daily package aside before replacing it (audit run 9, BT9c-07): layerholm-YYYY-MM-DD-HHMM.tar with the time (display zone) of the
 * old package - otherwise after a user error and "back up now" the 03:00 state was gone locally.
 * If an earlier package with the same encryption state is already set aside today, exactly that one (the earliest of the day) stays and is
 * returned: otherwise a second "back up now" or a restart after an abort would delete the 03:00 state after all (BT9d-02). A package
 * from today with a different state (encryption switched on or off in between) is never replaced, but always set aside.
 * @param {string} file today's package
 * @returns {string|null} path of the earlier package from today, null = there was none yet today
 */
function earlierAside(file) {
  const dir = path.dirname(file), prefix = `${path.basename(file, '.tar')}-`;
  const seenBefore = fs.readdirSync(dir).filter((n) => EARLIER_RE.test(n) && n.startsWith(prefix)).sort();
  if (!fs.existsSync(file)) return seenBefore[0] ? path.join(dir, seenBefore[0]) : null; // none yet today (or only the one set aside)
  const same = seenBefore.find((n) => isEncrypted(path.join(dir, n)) === isEncrypted(file));
  if (same) return path.join(dir, same); // same state: the new package replaces today's, the earlier state stays
  const at = zoneParts(TZ, fs.statSync(file).mtime); // the time in the name is display-zone time, like the day in the name of the package
  let minutes = at.hour * MINUTES_PER_HOUR + at.minute, target = '';
  do { // a free name: never overwrite a package that lies there already
    const hhmm = `${String(Math.floor(minutes / MINUTES_PER_HOUR) % HOURS_PER_DAY).padStart(2, '0')}${String(minutes % MINUTES_PER_HOUR).padStart(2, '0')}`;
    target = file.replace(/\.tar$/, `-${hhmm}.tar`);
    minutes++;
  } while (fs.existsSync(target));
  fs.renameSync(file, target);
  return target;
}
/**
 * Prune earlier daily packages: from today, the earliest per encryption state stays (and the one just set aside); older ones go - the
 * previous days are covered by the normal retention.
 * @param {string} dir backup folder
 * @param {string|null} keep path of the package just set aside
 * @param {string} today start of today's name (layerholm-YYYY-MM-DD-)
 * @returns {void}
 */
function earlierCleanup(dir, keep, today) {
  /** @type {Set<string>} */
  const kept = new Set(keep ? [keep] : []);
  const names = fs.readdirSync(dir).filter((x) => EARLIER_RE.test(x)).sort();
  for (const n of names.filter((x) => x.startsWith(today))) {
    const state = isEncrypted(path.join(dir, n));
    if (![...kept].some((k) => isEncrypted(k) === state)) kept.add(path.join(dir, n));
  }
  for (const n of names) if (!kept.has(path.join(dir, n))) fs.rmSync(path.join(dir, n), { force: true });
}
/**
 * Build the daily package; an existing one from today stays as the earlier state (BT9c-07), then prune by tiers.
 * @param {{ buildNightly: (file: string) => Promise<string|null>, pruneLocal: () => string[] }} backup from createBackup
 * @param {string} file today's package
 * @returns {Promise<string|null>} path of the package, null = not built
 */
export function dayPacketBuild(backup, file) {
  const earlier = earlierAside(file);
  /** Without a new package, the previous one goes back to its place. @param {unknown} [error] @returns {null} */
  const back = (error) => {
    if (earlier && !fs.existsSync(file)) fs.renameSync(earlier, file);
    if (error) throw error;
    return null;
  };
  return backup.buildNightly(file).then((f) => {
    if (!f) return back();
    try { backup.pruneLocal(); } catch (e) { console.error('Aufräumen nach der Sicherung gescheitert:', errorText(e)); } // package exists (BT9e-04)
    earlierCleanup(path.dirname(file), earlier, `${path.basename(file, '.tar')}-`);
    return f;
  }, back);
}
/**
 * Remove a partial copy; if that fails (Windows: file locked), it stays until the next startup
 * (cleanBackupLeftovers) - the error must not swallow the actual response (BT9d-03).
 * @param {string} file path
 * @returns {void}
 */
function remove(file) {
  try { fs.rmSync(file, { force: true }); } catch (e) { console.error('Teilkopie bleibt liegen:', path.basename(file), errorText(e)); }
}
/**
 * Only one run at a time: a second restore while one is running gets 409 instead of fighting the first over the same
 * pre-restore snapshot and the same .tmp file (audit run 9, BT9d-03: both 500 or one request hung).
 * @param {import('../core/types.js').HttpErrorClass} HttpError error class of the app
 * @returns {<T>(run: () => Promise<T>) => Promise<T>}
 */
function onlyInRun(HttpError) {
  let running = false;
  return async (run) => {
    if (running) throw new HttpError(409, 'Es läuft gerade schon eine Rückspielung. Kurz warten.');
    running = true;
    try { return await run(); } finally { running = false; }
  };
}
/**
 * Backup to restore: exists and enough space for the unpacked database and the pre-restore snapshot (each about as large
 * as the backup). Previously, on a full disk, an internal error only appeared in the middle of the restore (audit run 9, BT9d-08).
 * @param {string} dir backup folder
 * @param {string} name file name (already validated)
 * @param {{ canWrite: (bytes?: number, fresh?: boolean) => boolean }|null|undefined} storage storage guard
 * @param {{ key: unknown, plaintextConfirmed?: boolean }} rule encryption active (key) / plaintext explicitly confirmed (a2bd2-1)
 * @returns {string} path
 * @throws {Error} HttpError 404 (missing), 409 (plaintext with active encryption without confirmation) or 507 (not enough space)
 */
function backupToRestore(dir, name, storage, rule) {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) throw new LockError(404, 'Sicherung nicht gefunden');
  if (!isEncrypted(file)) plaintextLock(rule.key, rule.plaintextConfirmed, LockError);
  // encrypted: plus the decrypted temporary file
  const factor = isEncrypted(file) ? PLACE_FACTOR_ENCRYPTED : 2;
  if (storage && !storage.canWrite(factor * fs.statSync(file).size, true)) {
    throw new LockError(507, 'Zu wenig Platz zum Zurückspielen (nötig ist etwa die doppelte Größe der Sicherung). Erst Platz schaffen.');
  }
  return file;
}
/**
 * Mark a backup as in use while it is being restored: the emergency storage guard would otherwise, on a full disk, delete
 * exactly this package in the middle of reading (audit run 9, BT9d-09).
 * @template T
 * @param {string} name file name of the backup
 * @param {() => Promise<T>} run restore
 * @returns {Promise<T>}
 */
async function inUse(name, run) {
  IN_USE.add(name);
  try { return await run(); } finally { IN_USE.delete(name); }
}
/**
 * Turning encryption off or on: write it to the log and send an urgent notification (a1b-4).
 * @param {Core} core shared store
 * @param {Function} notify notification channel
 * @param {string} text message text
 * @returns {void}
 */
function keyChanged(core, notify, text) {
  core.logEvent('warn', 'Sicherung', text);
  notify('backup', `encryption:${Date.now()}`, { title: '🔐 Sicherungsverschlüsselung geändert', text, hash: '#settings?g=backup', urgent: true });
}
/** A restore that was stopped half way left the previous files aside (lib/core/restore-files.js): say where. @param {Core} core @param {string} dir */
function interruptedReport(core, dir) {
  for (const folder of replacedLeft(dir)) {
    core.logEvent('warn', 'Sicherung', 'Ein Zurückspielen wurde unterbrochen. Spiele die Sicherung noch einmal ein. Die Dateien von vorher liegen in '
      + `backups/${folder}. Lösche den Ordner, wenn alles stimmt.`);
  }
}
/** A plain database backup: the database rolls itself back, the error says so. @param {any} trash @param {string} file @param {any} HttpError */
function databaseRestore(trash, file, HttpError) {
  try { return trash.restoreBackup(file); } catch (e) { throw restoreFailed(e, '', HttpError); }
}
/** Lock for restores - one server per process, so one for the module */
const inRun = onlyInRun(LockError);
/** A backup folder removed while the server runs comes back. @param {string} dir @returns {string} the folder */
function backupFolderEnsure(dir) { fs.mkdirSync(dir, { recursive: true }); return dir; }
/** Names in the backup folder. @param {string} dir @returns {string[]} */
function backupNames(dir) { backupFolderEnsure(dir); return fs.readdirSync(dir); }

/**
 * Data backup: nightly packages, snapshot before risky actions, restore, daily database cleanup.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createBackups(core) {
  const { trash, HttpError, today, db, DATA_DIR, BACKUP_DIR, storage, offsite, getSettings, isBusy } = core;
  // Parts created only later: looked up at call time (the call without arguments returns the values)
  const { notify, runtimes: getRuntimes, appVersion: getVersion, backupTest: getBackupTest } = core.late;

  // ---------- Backups ----------
  // nightly backups: layerholm-YYYY-MM-DD.db (older ones carry earlier names, remain valid)
  // since the backup package: layerholm-YYYY-MM-DD.tar (database + receipts); .db remains restorable.
  // Photos and clips are in the separate media package layerholm-media-YYYY-MM-DD.tar (MEDIA_RE, listMedia) - BACKUP_RE does not match it.
  const BACKUP_RE = new RegExp(String.raw`^${NIGHT_STEMS}-\d{4}-\d{2}-\d{2}(-\d{4})?\.(db|tar)$`); // with -HHMM: earlier daily package (EARLIER_RE)
  /** File in the backup folder. @param {string} f @returns {ReturnType<typeof backupFileInfo>} */
  const backupInfo = (f) => backupFileInfo(BACKUP_DIR, f, !!encryption.active());
  /** Nightly backups (packages and earlier plain databases), newest first. @returns {{ name: string, size: number, mtime: string }[]} */
  function listBackups() {
    /** Date from the name of a backup (without prefix). @param {string} f @returns {string} */
    const day = (f) => f.replace(/^[a-z]+-/, '');
    return backupNames(BACKUP_DIR).filter((f) => BACKUP_RE.test(f)).sort((a, b) => day(b).localeCompare(day(a))).map(backupInfo);
  }
  /**
   * Media packages (photos and clips only, lib/backup/backup.js buildMedia), newest first. Kept separate from listBackups: the
   * backup verification and "latest backup" always mean a package with a database.
   * @returns {{ name: string, size: number, mtime: string, media: true }[]}
   */
  function listMedia() {
    return backupNames(BACKUP_DIR).filter((f) => MEDIA_RE.test(f)).sort().reverse().map((f) => ({ ...backupInfo(f), media: /** @type {true} */ (true) }));
  }
  // State right before a restore (for undoing it), the last 3 are kept
  /** Pre-restore snapshots with size and time. @returns {{ name: string, size: number, mtime: string }[]} */
  function listPre() {
    return backupNames(BACKUP_DIR).filter((f) => PRE_RE.test(f)).map(backupInfo).sort((a, b) => b.mtime.localeCompare(a.mtime));
  }
  /**
   * Restore a backup (snapshot the current state first). Packages (.tar) like a migration package - including receipts; a
   * media package restores only photos and clips and leaves the database as it is.
   * Afterwards the log records which backup was restored by whom (audit run 6, K6-8 - the log itself is not replaced).
   * @param {string} name file name of the backup
   * @param {string|null} [who] account performing the restore
   * @param {{ password?: string, plaintextConfirmed?: boolean }} [opt] password (encrypted packages only); plaintextConfirmed: plaintext despite active encryption
   * @returns {Promise<{ ok: true, tables: number, before: string, files?: number, media?: boolean, receipts_missing?: number, test_notice?: string }>}
   */
  async function restoreBackup(name, who = null, opt = {}) {
    const r = await inRun(() => inUse(name, () => restore(name, opt)));
    const what = r.media ? `${r.files || 0} Foto(s)/Clip(s)` : `${counted(r.tables, 'Tabelle', 'Tabellen')}${r.files ? `, ${counted(r.files, 'Datei', 'Dateien')}` : ''}`;
    core.logEvent('warn', 'Sicherung', restoreLine(name, what, r, opt.plaintextConfirmed), who);
    return r;
  }
  /**
   * Restore a backup or package (without logging, see restoreBackup).
   * @param {string} name file name of the backup
   * @param {{ password?: string, plaintextConfirmed?: boolean }} [opt] password (encrypted packages only), confirmation (see restoreBackup)
   * @returns {Promise<{ ok: true, tables: number, before: string, files?: number, media?: boolean, receipts_missing?: number, test_notice?: string, package_note?: string }>}
   */
  async function restore(name, opt = {}) {
    const photos = await backup.photoNoteChecked(); // read before the database is replaced
    if (!trash) throw new HttpError(500, 'Wiederherstellen nicht verfügbar');
    if (!BACKUP_RE.test(name) && !PRE_RE.test(name) && !MEDIA_RE.test(name)) throw new HttpError(404, 'Sicherung nicht gefunden');
    const file = backupToRestore(BACKUP_DIR, name, storage, { key: encryption.active(), plaintextConfirmed: opt.plaintextConfirmed });
    if (name.endsWith('.tar') || isEncrypted(file)) { // a1b-5: also an encrypted pre-restore snapshot (before-….db with marker)
      const r = await packageImport.importFile(file, { ...opt, photos });
      return { ok: true, tables: r.tables, files: r.files, before: r.before, ...(r.media && { media: true }), ...receiptsHint(r) };
    }
    packageImport.checkBackupDatabase(file); // validate first, then take the pre-restore snapshot - otherwise failed attempts displace real snapshots (BT9d-05)
    const pre = await beforeStateCreate(vacuumInto, db, BACKUP_DIR, today, encryption.writeKey(), name, BEFORE_RESTORE); // in the thread (BT9-08), encrypted like the packages
    return { ...databaseRestore(trash, file, HttpError), before: path.basename(pre), package_note: packageNote('database', photos) };
  }
  /**
   * Snapshot the state before something big happens (restore, reset everything) - same rule as the package import (lib/core/package-info.js).
   * @returns {Promise<string>} path of the backup
   */
  function backupBefore() { backupFolderEnsure(BACKUP_DIR); return beforeStateCreate(vacuumInto, db, BACKUP_DIR, today, encryption.writeKey(), '', BEFORE_RESET); }
  // Backup in the background: a separate thread with its own connection (backup-worker.js), the server stays reachable; first .tmp, then rename.
  // If no thread can be started, back up directly in the main thread (slower for requests, but the backup gets made).
  /**
   * Returns the path of the backup.
   * @param {string} file target
   * @returns {Promise<string>} path of the backup
   */
  const vacuumInto = (file) => new Promise((resolve, reject) => {
    const tmp = `${file}.tmp`;
    remove(tmp);
    /** Rename the finished copy and report the result. @returns {void} */
    const done = () => { fs.renameSync(tmp, file); resolve(file); };
    /** Back up directly in the main thread (when the backup thread does not work); if it fails, the partial copy is removed (BT9c-05). @returns {void} */
    const direct = () => { try { db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); done(); } catch (e) { remove(tmp); reject(e); } }; // BT9d-03: a response always comes
    let w;
    // no thread possible: back up directly
    try { w = new Worker(new URL('./backup-worker.js', import.meta.url), { workerData: { src: databasePath(DATA_DIR), dst: tmp } }); } catch { direct(); return; }
    let answered = false;
    w.once('message', (m) => { answered = true; if (m && m.ok) { try { done(); } catch (e) { reject(e); } } else { console.error('Sicherung im Hintergrund:', m && m.error,
      '– jetzt direkt'); direct(); } });
    w.once('error', (e) => { if (!answered) { answered = true; console.error('Sicherung im Hintergrund:', errorText(e), '– jetzt direkt'); direct(); } });
  });
  // Import packages like a migration (same reader, path protection); an own backup keeps accounts, keys and invitations current (A1-01), a migration does not
  const encryption = createBackupKey({ db, getSettings: () => getSettings(), HttpError, notice: (text) => keyChanged(core, notify, text) });
  const packageImport = createPackageImport({ db, DATA_DIR, HttpError, trash, today, keepCredentials: true, vacuumInto,
    key: encryption.active, writeKey: encryption.writeKey });
  // Data backup: nightly package, complete backup to the NAS, retention by tiers, overview (lib/backup/backup.js)
  const backup = createBackup({ db, DATA_DIR, BACKUP_DIR, encryption, getSettings: () => getSettings(),
    notify: (/** @type {Parameters<typeof notify>} */ ...a) => notify(...a),
    HttpError, storage, offsite,
    anyPrinting: () => [...getRuntimes().values()].some((rt) => !rt.sample && isBusy(rt.conn.live())), vacuumInto, version: () => getVersion(), today, listBackups,
    checkResult: () => getBackupTest().lastResult() });
  /**
   * Write today's backup package (once a day; force = replace today's), then prune by tiers.
   * @param {boolean} force
   * @returns {Promise<string|null>|null} null = already backed up today (skipped)
   */
  function build(force) {
    const file = path.join(backupFolderEnsure(BACKUP_DIR), `layerholm-${today()}.tar`);
    // already backed up today (even as .db from the version before the package) -> only redone with force; the new package
    // replaces the old one only when it is finished (rename), so there is never a day without a backup
    if (!force && (fs.existsSync(file) || fs.existsSync(file.replace(/\.tar$/, '.db')))) return null;
    return dayPacketBuild(backup, file);
  }
  const runBackup = backupRun(build);
  // nightly backup only from 3 a.m. in the app's zone (like the day name today()) - usually nobody is printing then
  const BACKUP_FROM_HOUR = 3;
  // once a day: prune whatever would grow without limit, and let SQLite refine its query plans
  const DAILY_CLEANUP_SQL = [
    "DELETE FROM sessions WHERE last_seen < datetime('now', '-400 days')", // abandoned sessions (valid for a rolling year)
    "DELETE FROM scale_log WHERE ts < datetime('now', '-180 days')", // weighings - only the latest are displayed
    'DELETE FROM shop_links WHERE shopping_id NOT IN (SELECT id FROM shopping)', // leftovers of deleted shopping-list entries
    "DELETE FROM price_history WHERE shopping_id NOT IN (SELECT id FROM shopping) OR date < date('now', local_offset(), '-400 days')",
    // "already notified" markers of the notifications (lib/mail/notifications.js: key n:..., value = ISO timestamp):
    // almost all keys contain a date or a job ID and are never needed again - without cleanup
    // the table grows endlessly. Delete only real ISO timestamps (do not touch other values).
    "DELETE FROM alert_state WHERE key LIKE 'n:%' AND value GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T*' AND value < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-180 days')",
    // Events per print job (start, pause, error ...): shown only on the job, after 2 years nobody looks
    // at them any more - without a deadline the table would grow with every print. ts is an ISO timestamp (UTC), text comparison suffices.
    "DELETE FROM job_events WHERE ts < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-730 days')",
    // The color and slot history of a job (print animation, substitute spool when booking) is needed by nobody after a year;
    // the job row itself stays (statistics, traceability)
    `UPDATE printer_jobs SET color_log = NULL, tray_log = NULL WHERE (color_log IS NOT NULL OR tray_log IS NOT NULL)
      AND ended_at IS NOT NULL AND ended_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-365 days')`,
    'PRAGMA optimize',
  ];
  let cleanedDay = '';
  /** Daily cleanup (only on the first call of a day). @returns {void} */
  function dailyCleanup() {
    const day = today();
    if (cleanedDay === day) return;
    cleanedDay = day;
    for (const sql of DAILY_CLEANUP_SQL) {
      try { db.exec(sql); } catch { /* table/column does not exist in this installation - nothing to clean up then */ }
    }
    removeLeftovers(); asideClean(db);
  }
  /**
   * Delete temporary files that a crash or power failure in the middle of a backup left in the backup folder
   * (at startup and daily). They never carry the name of a real backup, but often take up as much space
   * as the whole database.
   * @returns {void}
   */
  function removeLeftovers(atStart = false) {
    try {
      const n = cleanBackupLeftovers(BACKUP_DIR, Date.now(), atStart ? 0 : undefined);
      if (n) console.log(`Sicherung: ${n} liegengebliebene Zwischendatei(en) gelöscht`);
    } catch (e) { console.error('Sicherung aufräumen:', errorText(e)); }
  }
  /** Timer every 30 minutes: backup (from 3 a.m., once a day), copy to the network drive, trash, cleanup. @returns {void} */
  function backupTick() {
    if (hourInTimeZone(TZ) >= BACKUP_FROM_HOUR && !emptyAfterDamage(db)) {
      // offsite reports errors of the network drive copy itself and shows them in the settings
      nightRun({ runBackup, offsite, todaysBackupExists, report: notifyNightly });
    }
    try { if (trash) trash.purgeOld(); } catch (e) { console.error('Papierkorb aufräumen:', errorText(e)); }
    dailyCleanup();
  }
  // Like the NAS copy and complete backup: a failed nightly backup should be noticed, not only seen after 36 h on
  // the status page - by then a day of data may already be missing
  const NIGHTLY_FAILURE_PRIORITY = 4;
  /** Does today's nightly package (or today's plain database backup) already exist? @type {() => boolean} */
  const todaysBackupExists = () => ['tar', 'db'].some((ext) => fs.existsSync(path.join(BACKUP_DIR, `layerholm-${today()}.${ext}`)));
  /**
   * Report a failed or skipped nightly backup through the normal notification channel (once per day, key with date).
   * @param {string} reason error message or reason
   * @returns {void}
   */
  function notifyNightly(reason) {
    quietReport(notify, 'backup', `nacht:${today()}`, {
      title: '💾 Nächtliche Sicherung fehlgeschlagen', hash: '#settings?g=backup&f=backup-list',
      text: `${reason}\nDie letzte gute Sicherung steht unter Einstellungen › Datensicherung & Export. Speicherplatz und Rechte des Ordners „backups“ prüfen.`,
      priority: NIGHTLY_FAILURE_PRIORITY,
    });
  }
  removeLeftovers(true); interruptedReport(core, BACKUP_DIR); // leftovers also right at startup, without an age limit (dailyCleanup: once a day)
  backupTick();
  setInterval(backupTick, 30 * 60 * 1000).unref();
  backup.start();
  Object.assign(core, /** @satisfies {CoreBackups} */ ({
    BACKUP_RE, PRE_RE, MEDIA_RE, listBackups, listMedia, listPre, restoreBackup, backupBefore, vacuumInto, packageImport, backup: backup, encryption:
      encryption, runBackup, plainPackages: plainPackagesApi(core, BACKUP_DIR, () => !!encryption.active()),
  }));
}

/**
 * Unencrypted packages in the backup folder: the numbers for the settings page and the delete on click (admins only, route backup-plan).
 * @param {Core} core shared store
 * @param {string} dir backup folder
 * @param {() => boolean} encryptionOn encryption is active
 * @returns {{ summary: () => ReturnType<typeof plainSummary>, remove: (who: string|null) => ReturnType<typeof plainDelete> & ReturnType<typeof plainSummary> }}
 */
function plainPackagesApi(core, dir, encryptionOn) {
  return {
    summary: () => plainSummary(dir),
    /**
     * Deletes the unencrypted packages (only with encryption and an encrypted nightly package).
     * @param {string|null} who account for the log
     * @returns {ReturnType<typeof plainDelete> & ReturnType<typeof plainSummary>}
     */
    remove(who) {
      if (!encryptionOn()) throw new core.HttpError(409, 'Die Verschlüsselung ist nicht eingeschaltet. Layerholm löscht nichts.');
      if (!hasEncryptedPackage(dir)) throw new core.HttpError(409, 'Es gibt noch kein verschlüsseltes Paket. Erst „Jetzt sichern“, dann löschen.');
      const done = plainDelete(dir);
      const text = `Unverschlüsselte Pakete gelöscht: ${done.deleted} (${Math.round(done.freed / MB)} MB)${done.failed ? `, ${done.failed} nicht löschbar` : ''}`;
      core.logEvent('warn', 'Sicherung', text, who);
      return { ...done, ...plainSummary(dir) };
    },
  };
}

/**
 * Delete set-aside old tables of the name migration after the retention period (lib/db/names-migration.js, daily).
 * @param {import('../core/types.js').Db} db database
 * @returns {void}
 */
function asideClean(db) {
  try {
    const gone = namesAsideExpire(db);
    if (gone.length) console.log(`Aufräumen: ${gone.length} beiseitegelegte alte Tabelle(n) nach Ablauf der Frist gelöscht (${gone.join(', ')})`);
  } catch (e) { console.error('Beiseitegelegte Tabellen aufräumen:', errorText(e)); }
}

/**
 * What createBackupRoutes registers in the core (sections: see Core in lib/core/core.js).
 * @typedef {object} CoreBackupRoutes
 * @property {() => Promise<Record<string, any>>} runOffsiteNow
 * @property {({ res, method, action, sub }: ApiRoute) => Promise<boolean>} backupRoutes /api/backups/…
 */
/** @typedef {import('../core/types.js').AppResponse} AppResponse */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/**
 * API routes of the data backup: list, back up now, download, restore, verify backup; plus "copy to the NAS now"
 * (POST offsite/run, route in lib/http/routes-table.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createBackupRoutes(core) {
  const { HttpError, BACKUP_DIR, offsite, reply, readBody, BACKUP_RE, listBackups, listMedia, listPre, restoreBackup, runBackup, backupTest } = core;

  // copy the newest nightly backup (if none exists yet today, create one now)
  /**
   * Returns the settings of the NAS copy including status.
   * @returns {Promise<Record<string, any>>} settings of the NAS copy including status
   */
  async function runOffsiteNow() {
    const file = (await runBackup(false)) || (listBackups()[0] && path.join(BACKUP_DIR, listBackups()[0].name));
    if (!file) throw new HttpError(400, 'Keine Sicherung vorhanden. Erst „Jetzt sichern“ ausführen');
    try { await offsite.run(file, { manual: true }); } catch (e) { throw new HttpError(400, e.message); }
    return offsite.publicConfig();
  }
  /** Back up now (replaces today's), then copy to the NAS. @returns {Promise<{ name: string, size: number, mtime: string }[]>} */
  async function backupNow() {
    const file = await runBackup(true);
    // nothing written (with force only on lack of space): do not report it as created (audit run 9, BT9b-06)
    if (!file) throw new HttpError(507, 'Nicht gesichert: Speicher fast voll. Erst Platz schaffen');
    if (file && offsite.enabled()) offsite.run(file).catch(() => { /* offsite reports errors itself (notice/log) */ });
    return listBackups();
  }
  /**
   * Download a backup (valid names only).
   * @param {AppResponse} res
   * @param {string} rawName path part (URL-encoded)
   * @returns {true}
   */
  function downloadBackup(res, rawName) {
    const name = path.basename(decodeURIComponent(rawName));
    const full = path.join(BACKUP_DIR, name);
    if (!(BACKUP_RE.test(name) || PRE_RE.test(name) || MEDIA_RE.test(name)) || !fs.existsSync(full)) throw new HttpError(404, 'Backup nicht gefunden');
    return sendFileStream(res, { 'Content-Type': name.endsWith('.tar') ? 'application/x-tar' : 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${name}"` }, full);
  }
  /** /api/backups/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function backupRoutes({ req, res, method, action, sub }) {
    if (action === 'check' && method === 'GET') return reply(res, 200, backupTest.lastResult() || {});
    if (action === 'check' && method === 'POST') {
      const body = await readBody(req).catch(() => ({})); // without a body: verification without a password
      return reply(res, 200, await backupTest.run(true, typeof body?.password === 'string' ? body.password : ''));
    }
    // nightly backups, then the media packages (photos, clips - rows with media: true)
    if (method === 'GET' && !action) return reply(res, 200, [...listBackups(), ...listMedia()]);
    if (method === 'GET' && action === 'pre') return reply(res, 200, listPre());
    if (method === 'POST' && !action) return reply(res, 201, await backupNow());
    if (method === 'POST' && action && sub === 'restore') {
      const body = await readBody(req).catch(() => ({})); // password only for encrypted packages
      const opt = { password: typeof body?.password === 'string' ? body.password : '', plaintextConfirmed: body?.plaintext_confirmed === true };
      return reply(res, 200, await restoreBackup(path.basename(decodeURIComponent(action)), req.me ? req.me.name : null, opt));
    }
    if (method === 'GET' && action) return downloadBackup(res, action);
    return false;
  }

  Object.assign(core, /** @satisfies {CoreBackupRoutes} */ ({ runOffsiteNow, backupRoutes }));
}
