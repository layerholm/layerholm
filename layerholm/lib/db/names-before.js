// State before the names migration (way back to the old version, audit run 12). At the first start of a new version exactly one copy
// `before-update-<previous version>.db` is created (lib/core/package-info.js, beforeUpdateSave). If this start also migrates the names, the copy carries a
// marker file `….db.names` (earlier `….db.namen`): it is the state that the rollback (lib/db/names-rollback.js) restores. The helpers for it live here:
// space check before the migration, reading and writing the marker file, retention period for old states (after BEFORE_DAYS days the app deletes them).
import fs from 'node:fs';
import path from 'node:path';
import { beforeOld, ROLLBACK_RE, MARK_SUFFIX } from '../core/package-names.js';

/** Extension of the marker file next to the copy before the migration (new; NAMES_MARKS lists new and old) */
export const NAMES_MARK = MARK_SUFFIX.names.new;
/** Extensions of that marker file that are read: the current one first, then the one of the earlier versions */
export const NAMES_MARKS = [MARK_SUFFIX.names.new, MARK_SUFFIX.names.old];
/** For this many days states before an update and the "rollback" backup are kept, after that the app deletes them (retention period for answering guests) */
export const BEFORE_DAYS = 90;
/** Backup of the running database that the rollback sets aside: before-rollback-YYYY-MM-DD-hhmmss.db (restores the new version again; the old prefix is read too) */
export { ROLLBACK_RE };
/** Space the migration needs in the backup folder, relative to the database: copy plus encrypted intermediate file */
const SPACE_FACTOR = 2;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** Marker "transition not yet finished" next to the copy (lib/core/package-info.js) */
export const OPEN_MARK = MARK_SUFFIX.open.new;
/** Extensions of that marker that are read: the current one first, then the old one */
export const OPEN_MARKS = [MARK_SUFFIX.open.new, MARK_SUFFIX.open.old];
/** an open-transition marker protects its copy only this long: a crash loop or a development build must not keep a copy beyond the 90 days forever (k12d3-3) */
export const OPEN_MARK_DAYS = 14;

/**
 * Size of the database in bytes (pages times page size).
 * @param {import('../core/types.js').Db} db
 * @returns {number}
 */
function databaseSize(db) {
  const count = /** @type {{ page_count: number }} */ (db.prepare('PRAGMA page_count').get()).page_count;
  const size = /** @type {{ page_size: number }} */ (db.prepare('PRAGMA page_size').get()).page_size;
  return Number(count) * Number(size);
}

/**
 * Is there enough free space in the backup folder for the copy before the migration? If not, it throws before anything happens (bt12-8).
 * @param {import('../core/types.js').Db} db
 * @param {string} backupDir Backup folder (created if needed)
 * @param {(dir: string) => { bavail: number|bigint, bsize: number|bigint }} [statfs] Drive information (tests)
 * @returns {void}
 * @throws {Error} Not enough space
 */
export function spaceCheck(db, backupDir, statfs = (dir) => fs.statfsSync(dir)) {
  fs.mkdirSync(backupDir, { recursive: true });
  const need = databaseSize(db) * SPACE_FACTOR;
  const free = Number(statfs(backupDir).bavail) * Number(statfs(backupDir).bsize);
  if (free < need) throw new Error(`zu wenig freier Platz im Sicherungsordner (${Math.round(free / MB)} MB frei, ${Math.round(need / MB)} MB nötig)`);
}
const MB = 1024 * 1024;

/**
 * Write the marker file next to the copy.
 * @param {string} copy Path of the copy (….db)
 * @param {{ fromVersion: string, toVersion: string }} info Version before and after the update
 * @returns {void}
 */
export function markWrite(copy, info) {
  fs.writeFileSync(`${copy}${NAMES_MARK}`, JSON.stringify({ kind: 'names', ...info, savedAt: new Date().toISOString() }));
}

/**
 * Write the markers of a fresh state before the update. Without them the copy would count as taken at the next start, and without the way
 * back: if they cannot be written (disk full), the copy goes too and the next start tries again.
 * @param {string} pre path of the copy
 * @param {string} openUrl marker of an open transition
 * @param {string} version new version
 * @param {string|null} from old version when the names change too, otherwise null
 * @returns {void}
 */
export function stateMarks(pre, openUrl, version, from) {
  try {
    fs.writeFileSync(openUrl, String(version));
    if (from !== null) markWrite(pre, { fromVersion: from, toVersion: version });
  } catch (e) {
    for (const end of ['', ...OPEN_MARKS, ...NAMES_MARKS]) fs.rmSync(`${pre}${end}`, { force: true });
    throw e;
  }
}

/** Largest marker file that the rollback reads (real ones are under 300 bytes) */
const MARK_MAX_BYTES = 4096;
/** Longest version string in a marker file */
const MARK_VERSION_MAX = 100;
/**
 * Is this a regular file, not a link and not a device? (The service user may write in the backup folder, the rollback runs as root.)
 * @param {string} file Path
 * @returns {fs.Stats|null} File information, otherwise null (missing, link, folder …)
 */
export function plainFile(file) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  return st && st.isFile() ? st : null;
}

/**
 * Is this a short text without control characters?
 * @param {unknown} v Value from the marker file
 * @returns {boolean}
 */
function shortText(v) {
  return typeof v === 'string' && v.length <= MARK_VERSION_MAX && !/[\u0000-\u001f\u007f]/.test(v);
}

/**
 * Read the marker file strictly: regular file (no link), small, JSON with exactly the known fields and a valid time. Nothing in it is a path.
 * @param {string} copy Path of the copy (….db)
 * @returns {{ kind: string, fromVersion: string, toVersion: string, savedAt: string }|null} null if there is none or it is unusable
 */
export function markRead(copy) {
  const file = NAMES_MARKS.map((end) => `${copy}${end}`).find((f) => plainFile(f)) ?? `${copy}${NAMES_MARK}`, st = plainFile(file);
  if (!st || st.size > MARK_MAX_BYTES) return null;
  try {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    const valid = m && m.kind === 'names' && typeof m.savedAt === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(m.savedAt) && !Number.isNaN(Date.parse(m.savedAt))
      && shortText(m.fromVersion) && shortText(m.toVersion);
    return valid ? { kind: m.kind, fromVersion: m.fromVersion, toVersion: m.toVersion, savedAt: m.savedAt } : null;
  } catch { return null; /* no marker file or unreadable: the copy does not count as the state before the migration */ }
}

/**
 * Is there a fresh marker "open transition" next to the copy?
 * @param {string} backupDir
 * @param {string[]} names files in the backup folder
 * @param {string} base name of the copy
 * @param {number} now
 * @returns {boolean}
 */
function openMarkFresh(backupDir, names, base, now) {
  const mark = OPEN_MARKS.map((end) => `${base}${end}`).find((m) => names.includes(m));
  if (!mark) return false;
  return now - fs.statSync(path.join(backupDir, mark)).mtimeMs <= OPEN_MARK_DAYS * DAY_MS;
}

/**
 * Delete states before an update and rollback backups that are older than BEFORE_DAYS, together with marker files; orphaned marker files too.
 * A state in the middle of a transition (marker `.pending`, earlier `.offen`) stays, but only while the marker is at most OPEN_MARK_DAYS old.
 * @param {string} backupDir Backup folder
 * @param {RegExp} updateRe Names of the states before an update (UPDATE_RE from lib/core/package-info.js)
 * @param {number} [now] Point in time (ms)
 * @param {number} [days] Retention period in days
 * @returns {string[]} Deleted files
 */
export function beforeOldRemove(backupDir, updateRe, now = Date.now(), days = BEFORE_DAYS) {
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(backupDir); } catch { return []; /* folder does not exist yet */ }
  const removed = [];
  for (const name of names) {
    const end = NAMES_MARKS.find((e) => name.endsWith(e));
    const base = end ? name.slice(0, -end.length) : name;
    const isCopy = updateRe.test(base) || ROLLBACK_RE.test(base);
    if (!isCopy || openMarkFresh(backupDir, names, base, now)) continue;
    const full = path.join(backupDir, name);
    const orphan = base !== name && !names.includes(base);
    const old = now - fs.statSync(full).mtimeMs > days * DAY_MS;
    if (!orphan && !(old && base === name)) continue;
    fs.rmSync(full, { force: true });
    removed.push(name);
  }
  for (const name of removed) for (const end of [...NAMES_MARKS, ...OPEN_MARKS]) fs.rmSync(path.join(backupDir, `${name}${end}`), { force: true });
  return removed;
}

/**
 * beforeOldRemove with a line in the log.
 * @param {string} backupDir Backup folder
 * @param {RegExp} updateRe Names of the states before an update
 * @returns {void}
 */
export function beforeOldClean(backupDir, updateRe) {
  const old = beforeOldRemove(backupDir, updateRe);
  if (old.length) console.log(`Sicherung: ${old.length} Datei(en) vor einem Update, älter als ${BEFORE_DAYS} Tage, gelöscht (${old.join(', ')})`);
}

/**
 * Does the previous version know the new prefixes and marker suffixes of the state copies (before-…, .names, .pending)? Decided by what that version can do, like
 * previousNamesVersion: it carries the table lib/core/legacy/package-files.json with the entry markerSuffixes. Without a folder (only --names-version) the answer is no.
 * @param {string} previousDir folder of the previous version ('' = unknown)
 * @returns {boolean}
 */
export function previousKnowsBeforeNames(previousDir) {
  const table = previousDir && path.join(previousDir, 'lib', 'core', 'legacy', 'package-files.json');
  try { return !!table && fs.readFileSync(table, 'utf8').includes('markerSuffixes'); } catch { return false; /* no such table: it knows none of the new names */ }
}

/**
 * The name under which a state copy will be found by the previous version: the old prefix unless that version knows the new one.
 * @param {string} previousDir folder of the previous version ('' = unknown)
 * @param {string} name file name (new or old prefix)
 * @returns {string}
 */
export const beforeNameFor = (previousDir, name) => (previousKnowsBeforeNames(previousDir) ? name : beforeOld(name));

/**
 * The way back: the state copies in the backup folder (before-…db, before-update-…db, before-rollback-…db and the marker files next to them) get the old
 * prefixes, because a previous version that does not know the new ones would not list them under "Stand vorher" and would never delete them. A copy whose old
 * name is taken stays and is reported. Links and folders are left alone.
 * @param {string} dataDir data folder
 * @param {string} previousDir folder of the previous version ('' = unknown, counts as not knowing the new prefixes)
 * @param {(line: string) => void} [log] output
 * @returns {number} number of files renamed
 */
export function beforeCopiesBack(dataDir, previousDir, log = console.log) {
  if (previousKnowsBeforeNames(previousDir)) return 0;
  const dir = path.join(dataDir, 'backups');
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; /* no backup folder */ }
  let moved = 0;
  for (const name of names.filter((n) => beforeOld(n) !== n)) {
    const [from, to] = [path.join(dir, name), path.join(dir, beforeOld(name))];
    if (!fs.lstatSync(from).isFile()) continue;
    if (fs.existsSync(to)) { log(`WARNUNG: Im Ordner backups liegen „${name}“ und „${beforeOld(name)}“. „${name}“ bleibt stehen.`); continue; }
    fs.renameSync(from, to);
    moved++;
  }
  if (moved) log(`Sicherungen: ${moved} Datei(en) im Ordner backups heißen wieder wie in der vorigen Fassung („before-“ wird „vorher-“).`);
  return moved;
}
