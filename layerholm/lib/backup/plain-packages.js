// Unencrypted packages in the local backup folder (Settings › Backup › encrypt packages). Turning encryption on leaves older plain packages
// where they are; this module counts them and, on an admin's click, deletes them. Only the local folder `backups`, only top-level regular
// files, and only files that are surely a Layerholm package: the file head is checked, not just the name. Never an encrypted package,
// never a subfolder (the receipt archive lives elsewhere), never a "before update" copy that the rollback still needs.
// The other `before-…db` copies (state before a restore or a reset) go too, but only when they are older than YOUNG_BEFORE_DAYS:
// a young one is the way back from the last restore.
import fs from 'node:fs';
import path from 'node:path';
import { isEncrypted } from '../auth/encryption.js';
import { NIGHT_RE, EARLIER_RE, MEDIA_RE, PRE_RE, IN_USE } from '../core/package-info.js';
import { NAMES_MARKS, OPEN_MARKS } from '../db/names-before.js';
import { INFO_NAMES } from '../core/package-names.js';

/** First bytes of an SQLite file */
const SQLITE_HEAD = Buffer.from('SQLite format 3\0', 'latin1');
/** a state copy (`before-…db`) younger than this many days stays, it is the way back from a restore or reset just done */
export const YOUNG_BEFORE_DAYS = 7;
const MS_PER_DAY = 86400000;
/** tar block size and the place of the magic `ustar` in the header */
const TAR_BLOCK = 512, USTAR_AT = 257, USTAR_LENGTH = 5, TAR_NAME_LENGTH = 100;

/**
 * First bytes of a file (empty buffer when it cannot be read).
 * @param {string} file
 * @param {number} length
 * @returns {Buffer}
 */
function headOf(file, length) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(length);
    return buf.subarray(0, fs.readSync(fd, buf, 0, length, 0));
  } catch { return Buffer.alloc(0); /* unreadable: not surely a package */ } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/**
 * Is the file surely an unencrypted Layerholm package? Name and head must both fit: a tar starts with the info entry of a package, a
 * database copy with the SQLite head.
 * @param {string} file full path
 * @returns {boolean}
 */
export function isPlainPackage(file) {
  const name = path.basename(file);
  if (!(NIGHT_RE.test(name) || EARLIER_RE.test(name) || MEDIA_RE.test(name) || PRE_RE.test(name))) return false;
  if (isEncrypted(file)) return false;
  if (name.endsWith('.db')) return headOf(file, SQLITE_HEAD.length).equals(SQLITE_HEAD);
  const head = headOf(file, TAR_BLOCK);
  return head.length === TAR_BLOCK && head.toString('latin1', USTAR_AT, USTAR_AT + USTAR_LENGTH) === 'ustar'
    && INFO_NAMES.includes(head.toString('latin1', 0, TAR_NAME_LENGTH).replace(/\0.*$/s, ''));
}

/**
 * A copy the update rollback or an open transition still needs (marker file next to it) or a package in use by a restore stays.
 * @param {string} dir backup folder
 * @param {string} name file name
 * @returns {boolean}
 */
function isProtected(dir, name) {
  return IN_USE.has(name) || [...NAMES_MARKS, ...OPEN_MARKS].some((end) => fs.existsSync(path.join(dir, `${name}${end}`)));
}

/**
 * Kind of a package by its name.
 * @param {string} name file name
 * @returns {'night'|'earlier'|'media'|'before'} before = state copy before a restore, reset or update
 */
function kindOf(name) {
  if (MEDIA_RE.test(name)) return 'media';
  if (EARLIER_RE.test(name)) return 'earlier';
  return PRE_RE.test(name) ? 'before' : 'night';
}

/**
 * Is the file a state copy (`before-…db`) that is younger than YOUNG_BEFORE_DAYS?
 * @param {{ name: string, mtimeMs: number }} f
 * @returns {boolean}
 */
function isYoungBefore(f) {
  return PRE_RE.test(f.name) && Date.now() - f.mtimeMs < YOUNG_BEFORE_DAYS * MS_PER_DAY;
}

/**
 * Regular files directly in the folder (no links, no subfolders).
 * @param {string} dir
 * @returns {{ name: string, full: string, size: number, mtimeMs: number }[]}
 */
function topFiles(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; /* folder not there yet */ }
  return names.flatMap((name) => {
    try {
      const full = path.join(dir, name), s = fs.lstatSync(full);
      return s.isFile() ? [{ name, full, size: s.size, mtimeMs: s.mtimeMs }] : [];
    } catch { return []; /* gone meanwhile */ }
  });
}

/**
 * Every package still counts as the only copy of its kind while no encrypted one of that kind exists: the media package holds the photos and
 * clips, and the next encrypted one comes only once a week. Deleting the plain one before would leave the photos without a backup.
 * @param {string} dir backup folder
 * @param {string} name file name
 * @returns {boolean} the plain media package is the only one
 */
function isLastMedia(dir, name) {
  return MEDIA_RE.test(name) && !topFiles(dir).some((f) => MEDIA_RE.test(f.name) && isEncrypted(f.full));
}

/**
 * Unencrypted packages that a click may delete, and how many plain packages stay for now (a rollback or the photo backup still needs them).
 * @param {string} dir backup folder
 * @returns {{ files: { name: string, full: string, size: number, mtimeMs: number }[], kept: number }}
 */
export function plainPackages(dir) {
  const plain = topFiles(dir).filter((f) => isPlainPackage(f.full));
  const files = plain.filter((f) => !isProtected(dir, f.name) && !isLastMedia(dir, f.name) && !isYoungBefore(f));
  return { files, kept: plain.length - files.length };
}

/**
 * Is there an encrypted package of the nightly kind? Deleting the plain ones is only allowed when this is the case.
 * @param {string} dir backup folder
 * @returns {boolean}
 */
export function hasEncryptedPackage(dir) {
  return topFiles(dir).some((f) => (NIGHT_RE.test(f.name) || EARLIER_RE.test(f.name)) && f.name.endsWith('.tar') && isEncrypted(f.full));
}

/**
 * Count, size and oldest date of the unencrypted packages, and how many of each kind go (the question before deleting names them all).
 * @param {string} dir backup folder
 * @returns {{ count: number, bytes: number, oldest: string|null, kept: number, kinds: { night: number, earlier: number, media: number, before: number } }}
 *   oldest = ISO time of the oldest file
 */
export function plainSummary(dir) {
  const { files, kept } = plainPackages(dir);
  const oldest = files.length ? new Date(Math.min(...files.map((f) => f.mtimeMs))).toISOString() : null;
  const kinds = { night: 0, earlier: 0, media: 0, before: 0 };
  for (const f of files) kinds[kindOf(f.name)]++;
  return { count: files.length, bytes: files.reduce((sum, f) => sum + f.size, 0), oldest, kept, kinds };
}

/**
 * Delete the unencrypted packages. Each file is checked again right before it goes.
 * @param {string} dir backup folder
 * @returns {{ deleted: number, freed: number, failed: number }} freed = bytes of the deleted files
 */
export function plainDelete(dir) {
  const out = { deleted: 0, freed: 0, failed: 0 };
  for (const f of plainPackages(dir).files) {
    if (!isPlainPackage(f.full) || isProtected(dir, f.name) || isLastMedia(dir, f.name) || isYoungBefore(f)) continue;
    try { fs.rmSync(f.full); out.deleted++; out.freed += f.size; } catch { out.failed++; /* locked (Windows) or gone: counted, the rest goes on */ }
  }
  return out;
}
