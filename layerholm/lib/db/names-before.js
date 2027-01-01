// States before an update: exactly one copy `before-update-<previous version>.db` per update (lib/core/package-info.js, beforeUpdateSave), with a
// marker while the start is not finished, and the retention period (after BEFORE_DAYS days the app deletes them). Copies from before the beta may
// carry a second marker `….db.names` next to them: it goes with its copy.
import fs from 'node:fs';
import path from 'node:path';
import { ROLLBACK_RE, MARK_SUFFIX } from '../core/package-names.js';

/** Extensions of the second marker of copies from before the beta: the current one first, then the one of the earlier versions */
export const NAMES_MARKS = [MARK_SUFFIX.names.new, MARK_SUFFIX.names.old];
/** For this many days states before an update and the "rollback" backup of earlier versions are kept, after that the app deletes them (retention period for answering guests) */
export const BEFORE_DAYS = 90;
/** Backup of the running database that the rollback sets aside: before-rollback-YYYY-MM-DD-hhmmss.db (restores the new version again; the old prefix is read too) */
export { ROLLBACK_RE };
export const DAY_MS = 24 * 60 * 60 * 1000;
/** Marker "transition not yet finished" next to the copy (lib/core/package-info.js) */
export const OPEN_MARK = MARK_SUFFIX.open.new;
/** Extensions of that marker that are read: the current one first, then the old one */
export const OPEN_MARKS = [MARK_SUFFIX.open.new, MARK_SUFFIX.open.old];
/** an open-transition marker protects its copy only this long: a crash loop or a development build must not keep a copy beyond the 90 days forever (k12d3-3) */
export const OPEN_MARK_DAYS = 14;

/**
 * Write the marker of a fresh state before the update. Without it the copy would count as taken at the next start: if it cannot be written
 * (disk full), the copy goes too and the next start tries again.
 * @param {string} pre path of the copy
 * @param {string} openUrl marker of an open transition
 * @param {string} version new version
 * @returns {void}
 */
export function stateMarks(pre, openUrl, version) {
  try {
    fs.writeFileSync(openUrl, String(version));
  } catch (e) {
    for (const end of ['', ...OPEN_MARKS]) fs.rmSync(`${pre}${end}`, { force: true });
    throw e;
  }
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
