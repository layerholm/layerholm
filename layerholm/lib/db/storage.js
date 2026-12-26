// Storage guard: check free space in the data directory, warn in time, clean up old files
// and stop writing large files before the disk fills up (otherwise the database can break).
//
// Levels:  ok      – enough free space
//          low     – less than `Warnen ab` free: notice + gentle cleanup
//          full    – less than `Mindestens frei`: no new print files/photos/archive copies, thorough cleanup
// Cleanup runs in this order (never the database, never the newest backup):
//   1. Print files in the share that were archived more than 30 days ago (hourly, even without a space shortage)
//   2. Archive above the configured maximum size (oldest files first)
//   3. only at `voll`: camera photos older than 180 days, then older nightly backups (the 3 newest stay)
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { NIGHT_RE, MEDIA_RE, EARLIER_RE, IN_USE } from '../core/package-info.js';
import { BEFORE_PLAIN_RE } from '../core/package-names.js';
import { cleanBackupLeftovers } from '../backup/backup.js';
import { MS_PER_DAY as DAY_MS, MS_PER_MINUTE } from '../util/time-units.js';
import { createCleanup } from '../core/cleanup.js';

/** "State before" when restoring (lib/backup/backups.js, lib/core/package-info.js) */
const BEFORE_RE = BEFORE_PLAIN_RE; // before-YYYY-MM-DD-hhmmss.db (old prefix too)
/** Emergency order in the backup folder: name pattern and how many of the newest stay
 * @type {{ pattern: RegExp, keep: number }[]} */
/**
 * When storage is full, leftovers of aborted runs may go after this idle time instead of after a day (audit run 9, BT9c-05: otherwise
 * a half backup of 80–150 MB occupied the space for a day). A running backup keeps writing its file, so it stays younger.
 */
const EMERGENCY_LEFTOVERS_MS = 15 * MS_PER_MINUTE;
const EMERGENCY_BACKUPS = [{ pattern: EARLIER_RE, keep: 0 }, { pattern: BEFORE_RE, keep: 1 }, { pattern: MEDIA_RE, keep: 1 }, { pattern: NIGHT_RE, keep: 3 }];

/**
 * Delete older files of one kind until enough is free; the newest `keep` always stay.
 * @param {StorageFile[]} list Files of one kind
 * @param {number} keep This many newest stay
 * @param {() => boolean} enough true as soon as enough is free again
 * @returns {Promise<number>} Deleted bytes
 */
async function olderDelete(list, keep, enough) {
  let free = 0;
  for (const f of [...list].sort((a, b) => b.mtime - a.mtime).slice(keep).reverse()) {
    if (enough()) break;
    if (IN_USE.has(f.name)) continue; // just restored: leave the file alone, it must not be deleted again (BT9e-03)
    free += await removeFile(f);
  }
  return free;
}

const MB = 1024 * 1024;
/**
 * Total and free space of a folder via statfs (Node ≥ 18.15); otherwise "unknown", then nothing is blocked.
 * @param {string} dir Folder
 * @returns {{ total: number, free: number }|null} Bytes or null = unknown
 */
function statfsMeasure(dir) {
  try {
    const stats = fs.statfsSync(dir);
    return { total: stats.blocks * stats.bsize, free: stats.bavail * stats.bsize };
  } catch { return null; }
}
/**
 * Emergency level only if cleanup can reach the target at all. If `Warnen ab` is above the whole disk (typo,
 * audit run 9, BT9c-03), the disk would never be "free enough": the level would then delete nightly backups, states and photos without
 * helping at all. Unknown disk: allowed as before.
 * @param {{ total: number }|null} space Disk
 * @param {number} target Target in bytes
 * @param {() => Promise<void>} emergency Emergency level
 * @returns {Promise<void>}
 */
async function ifReachable(space, target, emergency) {
  if (!space || target < space.total) return emergency();
  console.warn('Speicherwächter: „Mindestens frei“/„Warnen ab“ größer als die Platte. Notfall-Löschen ausgelassen, Einstellung prüfen');
}
// Count folder sizes anew only every 10 minutes: walking all folders (tens of thousands of photos, archive) takes time,
// but the count changes only slowly. Free space (statfs) is cheap by comparison and always current.
const SIZE_CACHE_MS = 10 * 60000;
const FREE_CACHE_MS = 30000;      // remember free space this long so canWrite() does not keep asking the disk
const MIN_WARN_GAP_MB = 100;      // `Warnen ab` is at least this far above `Mindestens frei`
const FIRST_TICK_MS = 20000;      // first check shortly after startup
const TICK_INTERVAL_MS = 3600000; // then hourly
const PRIORITY_FULL = 4;          // urgency of the notice at `full` (ntfy scale 1–5)
const PRIORITY_LOW = 3;           // … at `low`
/** Prefixes of print photos on disk: the new one and the old one of files that were written before (both are cleaned up). */
const PRINT_PHOTO_PREFIXES = ['print-', ...JSON.parse(fs.readFileSync(new URL('./legacy/file-prefixes.json', import.meta.url), 'utf8')).printPhoto];
const STORAGE_DEFAULTS = { storage_min_free_mb: 300, storage_warn_free_mb: 1000, storage_archive_max_mb: 2000 };
// when walking large folders, let other requests go ahead after this many files (setImmediate)
const YIELD_EVERY_FILES = 200;

/** Briefly give other requests precedence. @returns {Promise<void>} */
const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

/** @typedef {{ path: string, name: string, size: number, mtime: number }} StorageFile  File with size and modification time (ms) */

/**
 * All files of a folder including subfolders, asynchronously (fs.promises) so the server keeps
 * answering meanwhile. On an SMB share each stat takes noticeable time; synchronously this blocked
 * the whole server for seconds with a few thousand files. After every YIELD_EVERY_FILES files, waiting requests get their turn.
 * @param {string} dir Folder
 * @returns {Promise<StorageFile[]>} Files (missing folder: empty)
 */
export async function files(dir) {
  /** @type {StorageFile[]} */
  const out = [];
  await walkInto(dir, out);
  return out;
}
/**
 * Walk a folder recursively and append files to out.
 * @param {string} dir Folder
 * @param {StorageFile[]} out Result list (is extended)
 * @returns {Promise<void>}
 */
async function walkInto(dir, out) {
  let list = [];
  try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; } // folder missing or not readable; empty
  for (const entry of list) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) await walkInto(p, out);
    else if (entry.isFile()) await addFileInfo(p, entry.name, out);
  }
}
/**
 * Record a file with size and modification time; after every YIELD_EVERY_FILES files give the event loop some air.
 * @param {string} p Path
 * @param {string} name File name
 * @param {StorageFile[]} out Result list
 * @returns {Promise<void>}
 */
async function addFileInfo(p, name, out) {
  try {
    const s = await fs.promises.stat(p);
    out.push({ path: p, name, size: s.size, mtime: s.mtimeMs });
  } catch { return; } // deleted in the meantime; do not count
  if (out.length % YIELD_EVERY_FILES === 0) await yieldToEventLoop();
}
/**
 * Total size of a file list.
 * @param {StorageFile[]} list
 * @returns {number} Bytes
 */
const sizeOf = (list) => list.reduce((s, f) => s + f.size, 0);
/**
 * Delete a file; true if it worked.
 * @param {string} p Path
 * @returns {Promise<boolean>} true = deleted (false: already gone or locked)
 */
const unlinkOk = (p) => fs.promises.unlink(p).then(() => true, () => false);
/**
 * Delete a file (asynchronously; on a share even this can take time).
 * @param {{ path: string, size: number }} f File
 * @returns {Promise<number>} Freed bytes (0 on error: file already gone or locked)
 */
const removeFile = async (f) => ((await unlinkOk(f.path)) ? f.size : 0);
/**
 * May the print file leave the share? Only if it is older than 30 days and either was archived more than 30 days ago
 * (same size) or; without a mark, e.g. archived before the mark table was introduced; is still in the archive.
 * @param {{ name: string, size: number, mtime: number }} f
 * @param {Set<string>} inArchive File names in the archive
 * @param {Map<string, { size: number, at: number }>} marks
 * @param {number} before Time limit (ms)
 * @returns {boolean}
 */
function printFileDone(f, inArchive, marks, before) {
  if (f.mtime >= before) return false;
  const m = marks.get(f.name);
  if (m && m.size === f.size && m.at < before) return true;
  return inArchive.has(f.name);
}

/**
 * @typedef {object} StorageDeps
 * @property {import('../core/types.js').Db} db
 * @property {string} DATA_DIR
 * @property {string} PRINTFILES_DIR  Share folder of the print files
 * @property {() => Record<string, any>} getSettings
 * @property {(kind: string, key: string, message: object) => Promise<any>} notify
 * @property {() => string} today  Date YYYY-MM-DD
 * @property {(level: string, area: string, text: string, user?: string|null) => void} [logEvent]  Log (cleanup with selection, lib/core/cleanup.js)
 * @property {(dir: string) => { total: number, free: number }|null} [measure]  Measure the disk (default statfs; tests supply one)
 */
/**
 * Shared, mutable state of the storage guard; exactly one object that all parts of createStorage share.
 * @typedef {object} StorageState
 * @property {{ ts: number, d: { total: number, free: number }|null }} cache Last measured free space (ts = time in ms)
 * @property {{ ts: number, parts: Record<string, number>|null }} sizeCache Last counted folder sizes (ts = -Infinity: count anew)
 */

/**
 * Free space and storage level: limits from the settings, statfs with a short cache, write lock.
 * @param {Pick<StorageDeps, 'DATA_DIR' | 'getSettings' | 'measure'> & { state: StorageState }} deps state = shared state (cache)
 */
function createStoragePlace({ DATA_DIR, getSettings, state, measure = statfsMeasure }) {
  /**
   * Setting value as a non-negative number, otherwise the default.
   * @param {any} v Setting value
   * @param {number} fallback Default
   * @returns {number} Number
   */
  const numberOr = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) >= 0 && v !== '' && v !== null ? Number(v) : fallback);
  /**
   * Limits from the settings (in MB).
   * @returns {{ min: number, warn: number, archiveMax: number }} `Mindestens frei`, `Warnen ab`, maximum archive size
   */
  const limitsMb = () => {
    const s = getSettings();
    const min = numberOr(s.storage_min_free_mb, STORAGE_DEFAULTS.storage_min_free_mb);
    return {
      min,
      warn: Math.max(min + MIN_WARN_GAP_MB, numberOr(s.storage_warn_free_mb, STORAGE_DEFAULTS.storage_warn_free_mb)),
      archiveMax: numberOr(s.storage_archive_max_mb, STORAGE_DEFAULTS.storage_archive_max_mb),
    };
  };
  /**
   * Total and free space of the data directory. Node ≥ 18.15 supports statfs; otherwise (e.g. an older runtime)
   * "unknown" applies and nothing is blocked.
   * @returns {{ total: number, free: number }|null} Bytes or null = unknown
   */
  const disk = () => measure(DATA_DIR);
  // state.cache: a small cache so canWrite() does not query the disk on every call
  /** Free space, at most FREE_CACHE_MS old. @returns {{ total: number, free: number }|null} Bytes or null */
  const freeNow = () => {
    if (monoMs() - state.cache.ts > FREE_CACHE_MS) state.cache = { ts: monoMs(), d: disk() };
    return state.cache.d;
  };
  /**
   * Storage level for the free space.
   * @param {{ free: number }|null} [space] Free space (default: remembered state)
   * @returns {string} 'ok' | 'low' | 'full' (unknown space counts as ok)
   */
  function level(space = freeNow()) {
    if (!space) return 'ok';
    const limits = limitsMb();
    if (space.free < limits.min * MB) return 'full';
    if (space.free < limits.warn * MB) return 'low';
    return 'ok';
  }
  /**
   * May a file of this size still be written? (The rest must stay above `Mindestens frei`)
   * @param {number} [bytes=0] File size
   * @param {boolean} [fresh=false] Measure the disk anew now; before large backups, so the package just written counts (BT9b-08)
   * @returns {boolean} true = enough space (or space unknown)
   */
  function canWrite(bytes = 0, fresh = false) {
    const space = fresh ? (state.cache = { ts: monoMs(), d: disk() }).d : freeNow();
    return !space || space.free - bytes > limitsMb().min * MB;
  }
  return { limitsMb, disk, freeNow, level, canWrite };
}

/**
 * Level 3 of the storage guard, only when storage is full (audit run 8, BT8-01: before, the original photos went first). Order:
 * intermediate files of aborted runs, older "state before" files except the newest, older media packages except the newest, older
 * nightly backups except the newest three; original camera photos (older than photoLimit) only at the very end.
 * @param {{ db: import('../core/types.js').Db, DIRS: Record<string, string> }} deps
 * @param {Record<string, number>} freed Deleted bytes per area (is increased)
 * @param {() => boolean} enough true as soon as enough is free again
 * @param {number} photoLimit Older photos (timestamp ms) may go
 * @returns {Promise<void>}
 */
async function emergencyCleanup({ db, DIRS }, freed, enough, photoLimit) {
  cleanBackupLeftovers(DIRS.backups, Date.now(), EMERGENCY_LEFTOVERS_MS);
  const backups = (await files(DIRS.backups)).filter((x) => !IN_USE.has(x.name)); // not what is being restored right now (BT9d-09)
  for (const { pattern, keep } of EMERGENCY_BACKUPS) {
    if (enough()) return;
    freed.backups += await olderDelete(backups.filter((x) => pattern.test(x.name)), keep, enough);
  }
  if (!enough()) await oldFotosDelete(db, DIRS.photos, { freed, enough, photoLimit, inPackage: backups.some((x) => MEDIA_RE.test(x.name)) });
}

/**
 * Delete old original photos (thumbnails stay, they are small). If a media package exists, the reference on the print
 * stays; after restoring the media package the photo is back; without a package it is cleared (the photo is gone for good).
 * @param {import('../core/types.js').Db} db
 * @param {string} fotos Folder of the photos
 * @param {{ freed: Record<string, number>, enough: () => boolean, photoLimit: number, inPackage: boolean }} run
 * @returns {Promise<void>}
 */
async function oldFotosDelete(db, fotos, { freed, enough, photoLimit, inPackage: imPackage }) {
  for (const f of (await files(fotos)).filter((x) => PRINT_PHOTO_PREFIXES.some((p) => x.name.startsWith(p)) && x.mtime < photoLimit).sort((a, b) => a.mtime - b.mtime)) {
    if (enough()) break;
    const removed = await removeFile(f);
    freed.photos += removed;
    if (removed && !imPackage) db.prepare('UPDATE prints SET photo = NULL WHERE photo = ?').run(f.name);
  }
}

/**
 * Archive marks for print files: remember, read, forget and delete expired files.
 * Provides: markArchived, cleanPrintFiles.
 * @param {{ db: StorageDeps['db'], daysAgo: (days: number) => number, PART_FILE_DAYS: number, PRINTFILE_ARCHIVED_DAYS: number,
 *   DIRS: Record<string, string> }} deps What is needed from the main part
 */
function createArchiveMarks(deps) {
  const { db, daysAgo, PART_FILE_DAYS, PRINTFILE_ARCHIVED_DAYS, DIRS } = deps;
  /**
   * Remember that a print file was copied to the archive (table printfile_archived, lib/db/schema.js). 30 days later
   * it may leave the share; even if the archive has since deleted the copy because of its maximum size
   * (otherwise the file would stay in the share forever and the folder would grow without limit).
   * @param {string} name File name in the share
   * @param {number} size Size in bytes (a newer file of the same name usually has a different size)
   * @param {boolean} copied true = just copied (set the time anew); false = was already in the archive (keep the time)
   * @returns {void}
   */
  function markArchived(name, size, copied) {
    const sql = copied
      ? 'INSERT INTO printfile_archived (name, size, archived_at) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET size = excluded.size, archived_at = excluded.archived_at'
      : 'INSERT OR IGNORE INTO printfile_archived (name, size, archived_at) VALUES (?, ?, ?)';
    try { db.prepare(sql).run(name, size, new Date().toISOString()); } catch (e) { console.error('Archiv-Vermerk:', errorText(e)); }
  }
  /**
   * Returns recorded archivings per file name (empty if the table is missing)
   * @returns {Map<string, { size: number, at: number }>} Recorded archivings per file name (empty if the table is missing)
   */
  function archivedMarks() {
    try {
      return new Map(db.prepare('SELECT name, size, archived_at FROM printfile_archived').all().map((r) => [r.name, { size: r.size, at: Date.parse(r.archived_at) }]));
    } catch { return new Map(); } // older database without the table (tests); then only "is in the archive" counts
  }
  /**
   * Should the file in the share go? (archived and expired, or a .part leftover of an aborted transfer)
   * @param {StorageFile} f
   * @param {Set<string>} inArchive
   * @param {Map<string, { size: number, at: number }>} marks
   * @param {number} before Time limit of the archive rule (ms)
   * @returns {boolean}
   */
  const printFileExpired = (f, inArchive, marks, before) => printFileDone(f, inArchive, marks, before)
    || (f.name.endsWith('.part') && f.mtime < daysAgo(PART_FILE_DAYS));
  /**
   * Level 1: delete print files in the share that were archived more than 30 days ago, and .part leftovers.
   * @param {Record<string, number>} freed Deleted bytes per area (is increased)
   * @param {StorageFile[]} archive Files in the archive (listed once per run, needed several times)
   * @returns {Promise<void>}
   */
  async function cleanPrintFiles(freed, archive) {
    const inArchive = new Set(archive.map((f) => f.name));
    const marks = archivedMarks();
    const before = daysAgo(PRINTFILE_ARCHIVED_DAYS);
    const present = await files(DIRS.printfiles);
    const removed = new Set();
    for (const f of present.filter((x) => printFileExpired(x, inArchive, marks, before))) {
      if (!(await unlinkOk(f.path))) continue;
      freed.printfiles += f.size;
      removed.add(f.path);
    }
    forgetMarks(marks, present, removed);
  }
  /**
   * Delete marks for files that are no longer in the share (deleted or just cleaned up); otherwise the table would
   * grow with every print. If someone puts the same file back later, the next print marks it anew.
   * What is still there is already known (list before cleanup minus the files just deleted); no existsSync per file.
   * @param {Map<string, { size: number, at: number }>} marks
   * @param {{ path: string, name: string }[]} present Files before the cleanup
   * @param {Set<string>} removed Paths just deleted
   * @returns {void}
   */
  function forgetMarks(marks, present, removed) {
    const still = new Set(present.filter((f) => !removed.has(f.path)).map((f) => f.name));
    const gone = [...marks.keys()].filter((name) => !still.has(name));
    if (!gone.length) return;
    try {
      db.prepare('DELETE FROM printfile_archived WHERE name IN (SELECT value FROM json_each(?))').run(JSON.stringify(gone));
    } catch { /* table missing; nothing to forget */ }
  }

  return { markArchived, cleanPrintFiles };
}

/**
 * Cleanup in three levels (share, archive, emergency) and marks of archived print files; runs never at the same time.
 * @param {Pick<StorageDeps, 'db'> & { DIRS: Record<string, string>, place: ReturnType<typeof createStoragePlace>, state: StorageState }} deps
 *   DIRS = folder per area (the same object as in createStorage); state = shared state (cache, sizeCache)
 */
function createStorageCleanup({ db, DIRS, place, state }) {
  const { limitsMb, disk, level } = place;
  const PRINTFILE_ARCHIVED_DAYS = 30; // archived print files stay in the share this long
  const PART_FILE_DAYS = 1;           // .part leftovers of aborted transfers
  const PHOTO_KEEP_DAYS = 180;        // younger camera photos are never deleted
  /**
   * Point in time this many days ago.
   * @param {number} days Days
   * @returns {number} Timestamp in ms
   */
  const daysAgo = (days) => Date.now() - days * DAY_MS;

  const { markArchived, cleanPrintFiles } = createArchiveMarks({ db, daysAgo, PART_FILE_DAYS, PRINTFILE_ARCHIVED_DAYS, DIRS });

  /**
   * Level 2: trim the archive to its maximum size (oldest first).
   * @param {Record<string, number>} freed Deleted bytes per area (is increased)
   * @param {number} archiveMaxMb Maximum size in MB (0 = no limit)
   * @param {StorageFile[]} archive Files in the archive (from the same run)
   * @returns {Promise<void>}
   */
  async function trimArchive(freed, archiveMaxMb, archive) {
    if (!(archiveMaxMb > 0)) return;
    let total = sizeOf(archive);
    for (const f of [...archive].sort((a, b) => a.mtime - b.mtime)) {
      if (total <= archiveMaxMb * MB) break;
      const removed = await removeFile(f);
      freed.archive += removed;
      total -= removed;
    }
  }

  /**
   * Level 3, only when storage is full; for the order see emergencyCleanup (module level).
   * @param {Record<string, number>} freed Deleted bytes per area (is increased)
   * @param {() => boolean} enough true as soon as enough is free again
   * @returns {Promise<void>}
   */
  const freeEmergencySpace = (freed, enough) => emergencyCleanup({ db, DIRS }, freed, enough, daysAgo(PHOTO_KEEP_DAYS));

  /**
   * Clean up storage (share, archive; when storage is full or with force also photos and old backups).
   * The state afterwards is delivered by status(true); the caller asks for it when needed (counting the folders takes time).
   * Never runs at the same time as the hourly run (exclusive); otherwise two runs would delete the same files.
   * @param {boolean} [force=false] Run the emergency level even without full storage
   * @returns {Promise<{ freed: Record<string, number>, freed_mb: number }>}
   */
  function cleanup(force = false) {
    return exclusive(async () => cleanupNow(force, await files(DIRS.archive)));
  }
  /**
   * Cleanup without a lock (the caller already holds it).
   * @param {boolean} force Emergency level even without full storage
   * @param {StorageFile[]} archive Files in the archive; listed once, shared by levels 1 and 2
   * @returns {Promise<{ freed: Record<string, number>, freed_mb: number }>}
   */
  async function cleanupNow(force, archive) {
    const levelNow = level(disk());
    const limits = limitsMb();
    const freed = { printfiles: 0, archive: 0, photos: 0, backups: 0 };
    const target = limits.warn * MB; // at least this much should be free afterwards
    /** Measure anew after every deletion. @returns {boolean} true = at least target free */
    const enough = () => { state.cache.ts = -Infinity; const space = disk(); return space && space.free >= target; };
    await cleanPrintFiles(freed, archive);
    await trimArchive(freed, limits.archiveMax, archive);
    if ((levelNow === 'full' || force) && !enough()) await ifReachable(disk(), target, () => freeEmergencySpace(freed, enough));
    state.cache.ts = -Infinity;
    return { freed, freed_mb: logFreed(freed) };
  }
  /** @type {Promise<any>} End of the last queued run (cleanup or hourly check) */
  let lastRun = Promise.resolve();
  /** Run jobs one after another: a new one waits until the previous one is done. @template T @param {() => Promise<T>} job @returns {Promise<T>} */
  function exclusive(job) {
    const run = lastRun.then(job);
    lastRun = run.catch(() => {}); // an error in one run must not prevent the next
    return run;
  }
  /**
   * Log the amount cleaned up; if files were deleted, count the folder sizes anew on the next call.
   * @param {Record<string, number>} freed Bytes per area
   * @returns {number} MB in total (rounded)
   */
  function logFreed(freed) {
    const sum = Object.values(freed).reduce((a, b) => a + b, 0);
    if (!sum) return 0;
    state.sizeCache.ts = -Infinity;
    console.log(`Speicher: ${Math.round(sum / MB)} MB aufgeräumt`, JSON.stringify(Object.fromEntries(Object.entries(freed).map(([k, v]) => [k, Math.round(v / MB)]))));
    return Math.round(sum / MB);
  }
  /**
   * Returns deleted bytes (print files only)
   * @param {StorageFile[]} archive Files in the archive
   * @returns {Promise<Record<string, number>>} Deleted bytes (print files only)
   */
  async function cleanPrintFilesOnly(archive) {
    const freed = { printfiles: 0 };
    await cleanPrintFiles(freed, archive);
    return freed;
  }
  return { markArchived, cleanup, cleanupNow, exclusive, logFreed, cleanPrintFilesOnly };
}

/**
 * Display for Settings › Storage and Home Assistant: drives, folder sizes (remembered for 10 minutes), free space.
 * @param {Pick<StorageDeps, 'DATA_DIR'> & { DIRS: Record<string, string>, place: ReturnType<typeof createStoragePlace>, state: StorageState }} deps
 *   DIRS = folder per area (the same object as in createStorage); state = shared state (cache, sizeCache)
 */
function createStorageDisplay({ DATA_DIR, DIRS, place, state }) {
  const { limitsMb, disk, freeNow, level } = place;
  // display names of the folders for the drive overview
  const LABELS = {
    data: 'Datenordner', archive: 'Druckarchiv', library: 'Modell-Bibliothek', queue: 'Warteschlange', photos: 'Fotos',
    purchase_receipts: 'Kaufbelege', backups: 'Sicherungen', printfiles: 'Druckdateien (Druckordner)', timelapse: 'Zeitraffer-Videos', clips: 'Clips',
  };
  /**
   * Drives: every folder of the app with size and free space; folders on the same drive combined.
   * @returns {{ path: string, total: number, free: number, used_by: string[] }[]} Drives
   */
  function drives() {
    const out = new Map();
    for (const [k, dir] of [['data', DATA_DIR], ...Object.entries(DIRS)]) {
      let stat, fsStats;
      try { stat = fs.statSync(dir); fsStats = fs.statfsSync(dir); } catch { continue; }
      const total = fsStats.blocks * fsStats.bsize, free = fsStats.bavail * fsStats.bsize;
      const key = `${stat.dev}|${total}`;
      const drive = out.get(key) || { path: dir, total, free, used_by: [] };
      drive.used_by.push(LABELS[k] || k);
      out.set(key, drive);
    }
    return [...out.values()];
  }
  // ---------- Folder sizes (for the display): counted asynchronously and remembered for 10 minutes (state.sizeCache) ----------
  /** @type {Promise<Record<string, number>>|null} running count; simultaneous calls wait for the same one */
  let measuring = null;
  /**
   * Size of a folder including subfolders, without blocking the server (fs.promises instead of …Sync).
   * @param {string} dir
   * @returns {Promise<number>} Bytes (missing folder: 0)
   */
  async function dirSize(dir) {
    let list = [];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return 0; } // folder missing; empty
    let sum = 0;
    for (const e of list) sum += await entrySize(path.join(dir, e.name), e);
    return sum;
  }
  /**
   * Returns the bytes of a file or subfolder.
   * @param {string} full
   * @param {fs.Dirent} e
   * @returns {Promise<number>} Bytes of a file or subfolder
   */
  async function entrySize(full, e) {
    if (e.isDirectory()) return dirSize(full);
    if (!e.isFile()) return 0;
    return fs.promises.stat(full).then((s) => s.size, () => 0); // deleted in the meantime; do not count
  }
  /**
   * Returns the bytes of the database files (.db, -wal, -shm) directly in the data folder.
   * @returns {Promise<number>} Bytes of the database files (.db, -wal, -shm) directly in the data folder
   */
  async function dbFilesSize() {
    let names = [];
    try { names = await fs.promises.readdir(DATA_DIR); } catch { return 0; } // data folder missing (tests)
    let sum = 0;
    for (const n of names.filter((x) => /\.db(-wal|-shm)?$/.test(x))) sum += await fs.promises.stat(path.join(DATA_DIR, n)).then((s) => (s.isFile() ? s.size : 0), () => 0);
    return sum;
  }
  /**
   * Returns bytes per area, freshly counted (and remembered)
   * @returns {Promise<Record<string, number>>} Bytes per area, freshly counted (and remembered)
   */
  async function measureParts() {
    /** @type {Record<string, number>} */
    const parts = {};
    for (const [k, dir] of Object.entries(DIRS)) parts[k] = await dirSize(dir);
    parts.database = await dbFilesSize();
    state.sizeCache = { ts: monoMs(), parts };
    return parts;
  }
  /**
   * Used storage per area (database, photos, archive …) in bytes.
   * @param {boolean} fresh Do not take the remembered state
   * @returns {Promise<Record<string, number>>}
   */
  function partSizes(fresh) {
    if (!fresh && state.sizeCache.parts && monoMs() - state.sizeCache.ts < SIZE_CACHE_MS) return Promise.resolve(state.sizeCache.parts);
    if (!measuring) measuring = measureParts().finally(() => { measuring = null; });
    return measuring;
  }
  /**
   * State for Settings › Storage: free space (always current) and size per area (at most 10 minutes old).
   * @param {boolean} [fresh=false] Count the folders anew now (e.g. right after cleanup)
   * @returns {Promise<Record<string, any>>}
   */
  async function status(fresh = false) {
    const parts = await partSizes(fresh);
    const d = disk();
    state.cache = { ts: monoMs(), d };
    const limits = limitsMb();
    return {
      level: level(d), total: d ? d.total : null, free: d ? d.free : null, parts,
      min_free_mb: limits.min, warn_free_mb: limits.warn, archive_max_mb: limits.archiveMax,
    };
  }
  /**
   * Only free space and level; cheap (statfs, remembered for 30 s), without counting folders. For Home Assistant (every minute).
   * @returns {{ level: string, total: number|null, free: number|null }}
   */
  function diskStatus() {
    const d = freeNow();
    return { level: level(d), total: d ? d.total : null, free: d ? d.free : null };
  }
  return { drives, status, diskStatus };
}

/** Marker "remind tomorrow" for the storage notice in the start dialog (table alert_state, like the price notices) */
const STORAGE_HINT_KEY = 'storage:later';

/**
 * Notice "storage low/full" in the start dialog for admins (request of 01.12., like the price reminder). "Remind tomorrow" applies per
 * level and day: if it goes from `low` to `full` on the same day, the notice appears again anyway.
 * @param {{ db: import('../core/types.js').Db, place: ReturnType<typeof createStoragePlace>, today: () => string }} deps
 * @returns {{ startHint: (me: any) => Record<string, any>|null, hintLater: (me: any) => { ok: boolean } }}
 */
function createStorageHint({ db, place, today }) {
  /**
   * State for the start dialog; or null (all fine, not an admin, already dismissed today for this level).
   * @param {any} me Signed-in account
   * @returns {Record<string, any>|null}
   */
  function startHint(me) {
    if (!me || me.role !== 'admin') return null;
    const space = place.disk(), level = place.level(space);
    if (level === 'ok' || !space) return null;
    const seenRow = db.prepare('SELECT value FROM alert_state WHERE key = ?').get(STORAGE_HINT_KEY);
    if (seenRow && seenRow.value === `${level}:${today()}`) return null;
    const limits = place.limitsMb();
    return { level: level, free_mb: Math.round(space.free / MB), warn_mb: limits.warn, min_mb: limits.min };
  }
  /**
   * "Remind tomorrow": do not show again today for the current level (admin only).
   * @param {any} me Signed-in account
   * @returns {{ ok: boolean }}
   */
  function hintLater(me) {
    if (!me || me.role !== 'admin') return { ok: false };
    db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(STORAGE_HINT_KEY, `${place.level(place.disk())}:${today()}`);
    return { ok: true };
  }
  return { startHint, hintLater };
}

/**
 * Storage guard (levels ok/low/full, cleanup, write lock).
 * Parts: createStoragePlace (free space, level), createStorageCleanup (levels 1–3), createStorageDisplay (overview),
 * createStorageHint (start dialog for admins); the hourly check including the notice and changing the folders stay here.
 * @param {StorageDeps} deps
 * @returns {{ canWrite: Function, level: () => string, status: (fresh?: boolean) => Promise<Record<string, any>>,
 *   diskStatus: () => { level: string, total: number|null, free: number|null },
 *   cleanup: (force?: boolean) => Promise<{ freed: Record<string, number>, freed_mb: number }>, tick: () => Promise<void>,
 *   drives: Function, setDir: (key: string, dir: string) => void, markArchived: (name: string, size: number, copied: boolean) => void,
 *   startHint: (me: any) => Record<string, any>|null, hintLater: (me: any) => { ok: boolean },
 *   fileList: ReturnType<typeof createCleanup>['list'], fileDelete: ReturnType<typeof createCleanup>['remove'] }}
 */
export function createStorage({ db, DATA_DIR, PRINTFILES_DIR, getSettings, notify, today, measure, logEvent = () => {} }) {
  // timelapse and clips are for display only: their own modules clean them up (retention days)
  const DIRS = {
    archive: path.join(DATA_DIR, 'archive'),
    library: process.env.LIBRARY_DIR || path.join(DATA_DIR, 'library'),
    queue: path.join(DATA_DIR, 'queue'),
    photos: path.join(DATA_DIR, 'photos'),
    purchase_receipts: path.join(DATA_DIR, 'purchase-receipts'),
    backups: path.join(DATA_DIR, 'backups'),
    printfiles: PRINTFILES_DIR,
    timelapse: path.join(DATA_DIR, 'timelapse'),
    clips: path.join(DATA_DIR, 'clips'),
  };
  /** @type {StorageState} */
  const state = { cache: { ts: -Infinity, d: null }, sizeCache: { ts: -Infinity, parts: null } };
  const place = createStoragePlace({ DATA_DIR, getSettings, state, measure });
  const cleanup = createStorageCleanup({ db, DIRS, place, state });
  const display = createStorageDisplay({ DATA_DIR, DIRS, place, state });
  const { limitsMb, disk, level, canWrite } = place;
  const { cleanupNow, exclusive, logFreed, cleanPrintFilesOnly } = cleanup;

  // check hourly; at `low`/`full` clean up and notify (at most once a day per level)
  let lastLevel = 'ok';
  /** @type {Promise<void>|null} running hourly check; a second trigger meanwhile waits for the same one */
  let ticking = null;
  /** Trigger the hourly check (never two at once: on slow shares a run can take longer). @returns {Promise<void>} */
  function tick() {
    if (!ticking) {
      ticking = exclusive(tickNow).catch((e) => console.error('Speicherwächter:', errorText(e))).finally(() => { ticking = null; });
    }
    return ticking;
  }
  /** One check: clean up, notify, log level changes. @returns {Promise<void>} */
  async function tickNow() {
    let levelNow = level(disk());
    const limits = limitsMb();
    const archive = await files(DIRS.archive); // once per run; for size, "is in the archive" and trimming
    // keep to the maximum archive size even without a space shortage
    if (levelNow !== 'ok' || (limits.archiveMax > 0 && sizeOf(archive) > limits.archiveMax * MB)) {
      await cleanupNow(false, archive);
      levelNow = level(disk());
    } else logFreed(await cleanPrintFilesOnly(archive)); // archived print files leave the share after 30 days; even without a space shortage
    if (levelNow !== 'ok') warnLevel(levelNow);
    if (levelNow !== lastLevel) console.log(`Speicher: Stufe ${lastLevel} → ${levelNow}`);
    lastLevel = levelNow;
  }
  /** Notice `low`/`full` (at most once a day per level, via the key). @param {string} levelNow @returns {void} */
  function warnLevel(levelNow) {
    const space = disk();
    const freeMb = space ? Math.round(space.free / MB) : '?';
    notify('storage', `storage:${levelNow}:${today()}`, {
      title: levelNow === 'full' ? '💾 Speicher fast voll: keine neuen Druckdateien und Fotos' : '💾 Speicherplatz wird knapp',
      text: `Noch ${freeMb} MB frei im Datenverzeichnis. ${levelNow === 'full'
        ? 'Die App überspringt neue Druckdateien, Kamerafotos und Archivkopien, bis wieder Platz ist. Drucke bucht sie weiter.'
        : 'Die App räumt alte Druckdateien und das Archiv auf.'}\nAbhilfe: Platte des Containers vergrößern oder unter Einstellungen › Speicherplatz aufräumen.`,
      hash: '#settings?g=storage', priority: levelNow === 'full' ? PRIORITY_FULL : PRIORITY_LOW,
    }).catch(() => {}); // the notice is only a hint; a delivery error must not disturb the guard
  }
  setTimeout(tick, FIRST_TICK_MS).unref();
  setInterval(tick, TICK_INTERVAL_MS).unref();

  /**
   * Change the folder of an area (e.g. library on another drive); folder sizes are counted anew.
   * @param {string} k Area (key in DIRS)
   * @param {string} p New path
   * @returns {void}
   */
  const setDir = (k, p) => { if (k in DIRS && p) { DIRS[k] = p; state.sizeCache.ts = -Infinity; } };
  const { status, diskStatus, drives } = display;
  const { startHint, hintLater } = createStorageHint({ db, place, today });
  // Cleanup with selection: deletion never runs at the same time as the storage guard, afterwards the folder sizes are counted anew
  /** Count folder sizes anew on the next call. @returns {void} */
  const sizesNew = () => { state.sizeCache.ts = -Infinity; };
  const fileCleanup = createCleanup({ db, DIRS, logEvent, deleted: sizesNew });
  /**
   * Delete the chosen files (cleanup with selection); never at the same time as the storage guard.
   * @param {string} kind kind
   * @param {unknown} ids file names
   * @param {{ withLinked?: boolean, who?: string|null }} options Confirmation of the follow-up question and account for the log
   * @returns {Promise<Record<string, any>>}
   */
  const fileDelete = (kind, ids, options) => exclusive(() => fileCleanup.remove(kind, ids, options));
  return { fileList: fileCleanup.list, fileDelete,
    canWrite, level: () => level(), status, diskStatus, cleanup: cleanup.cleanup, tick, drives, setDir, markArchived: cleanup.markArchived,
    startHint, hintLater };
}
