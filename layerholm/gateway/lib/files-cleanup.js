// Cleanup of the files (M4, concept "an upload without submitting is deleted after 24 h" and 5 "file in the gateway at most 7 days"): loose files (without a wish) after
// 24 hours, files not picked up after 7 days, bytes without a row in the database and leftover temp files (after one hour), daily counters of past days.
// Entry point: roomsFiles(db, folder, now) → numbers. Runs with the rest of the cleanup (cleanup.js).
import fs from 'node:fs';
import { roomsQuota } from './files-quota.js';

const HOUR_SEC = 3600;
/** Loose files (still without a wish) stay at most this long */
export const LOOSE_SEC = 24 * HOUR_SEC;
/** Files not picked up stay at most this long (data protection, concept section 5) */
export const PICKUP_SEC = 7 * 24 * HOUR_SEC;
/** Bytes without a row and temp files: this grace period, because an upload may be between rename and insert right now */
const GRACE_SEC = HOUR_SEC;
const MS_PER_SECOND = 1000;

/**
 * Delete files from the database and from disk.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} folder Folder with the .bin files
 * @param {string[]} ids
 * @returns {void}
 */
function remove(db, folder, ids) {
  for (const id of ids) {
    db.prepare('DELETE FROM files WHERE id = ?').run(id);
    fs.rmSync(`${folder}/${id}.bin`, { force: true });
  }
}

/**
 * Delete files in the folder that are older than the grace period and have no row (wish or account deleted, crash while inserting), and old temp files.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} folder
 * @param {number} now Seconds
 * @returns {number} Number of deleted files
 */
function roomsOrphaned(db, folder, now) {
  if (!fs.existsSync(folder)) return 0;
  const known = new Set(db.prepare('SELECT id FROM files').all().map((z) => String(z.id)));
  /** Is the file older than the grace period (a running upload or a result just created stays)? @param {string} path @returns {boolean} */
  const old = (path) => now - fs.statSync(path).mtimeMs / MS_PER_SECOND > GRACE_SEC;
  let n = 0;
  for (const name of fs.readdirSync(folder)) {
    const m = /^([0-9a-f]{16})\.bin$/.exec(name);
    if (m && !known.has(m[1]) && old(`${folder}/${name}`)) { fs.rmSync(`${folder}/${name}`, { force: true }); n += 1; }
  }
  if (fs.existsSync(`${folder}/tmp`)) {
    for (const name of fs.readdirSync(`${folder}/tmp`)) if (old(`${folder}/tmp/${name}`)) { fs.rmSync(`${folder}/tmp/${name}`, { force: true }); n += 1; }
  }
  return n;
}

/**
 * Remove everything overdue among the files.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} folder Folder with the .bin files
 * @param {number} now Seconds
 * @returns {{ loose: number, old: number, orphaned: number, counters: number }}
 */
export function roomsFiles(db, folder, now) {
  const loose = db.prepare('SELECT id FROM files WHERE wish_ref IS NULL AND created_at < ?').all(now - LOOSE_SEC).map((z) => String(z.id));
  remove(db, folder, loose);
  const old = db.prepare('SELECT id FROM files WHERE collected_at IS NULL AND created_at < ?').all(now - PICKUP_SEC).map((z) => String(z.id));
  remove(db, folder, old);
  return { loose: loose.length, old: old.length, orphaned: roomsOrphaned(db, folder, now), counters: roomsQuota(db, now) };
}
