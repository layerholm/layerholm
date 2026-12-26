// Daily counters for uploads (M4, concept Q11): uploads per wish and day, bytes per account and day, in the gateway database (table quota), so a restart
// resets nothing. Entry point: countUpload, countAppend, checkBytes, countBytes, roomsQuota, withUploadPlace. The day is the calendar day in German local time (tagFrom).
// Every attempt counts, also a rejected one (as in the app); counting happens before reading the body, so an abort frees nothing.
import { RequestError } from './sync.js';
import { tagFrom } from './wish-states.js';

/** Counter: uploads per wish (or per account for loose files) and day */
const KIND_UPLOADS = 'upload_wish';
/** Uploads that may run at the same time */
const CONCURRENT_MAX = 4;
/** Counter: uploaded bytes per account and day */
const KIND_BYTES = 'bytes_account';

/**
 * Raise a counter by "to" (creates it if missing).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} kind
 * @param {string} key
 * @param {string} tag
 * @param {number} to
 * @returns {void}
 */
function raise(db, kind, key, tag, to) {
  db.prepare('INSERT INTO quota (kind, key, day, value) VALUES (?, ?, ?, ?) ON CONFLICT (kind, key, day) DO UPDATE SET value = value + excluded.value')
    .run(kind, key, tag, to);
}

/**
 * Value of a counter (0 if it does not exist).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} kind
 * @param {string} key
 * @param {string} tag
 * @returns {number}
 */
function read(db, kind, key, tag) {
  const z = db.prepare('SELECT value FROM quota WHERE kind = ? AND key = ? AND day = ?').get(kind, key, tag);
  return z ? Number(z.value) : 0;
}

/**
 * Count an upload to this wish; if the limit is reached, the answer is 429 and nothing is counted.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} key Wish number or "lose:<account>"
 * @param {number} now Seconds
 * @param {number} max Uploads per wish and day
 * @returns {void}
 * @throws {RequestError} 429
 */
export function countUpload(db, key, now, max) {
  const tag = tagFrom(now);
  if (read(db, KIND_UPLOADS, key, tag) >= max) throw new RequestError(429, `Zu diesem Wunsch gehen höchstens ${max} Uploads am Tag. Versuche es morgen wieder.`);
  raise(db, KIND_UPLOADS, key, tag, 1);
}

/**
 * Does a file count as an upload of a wish when attached to it (no limit: the loose uploads were already limited)?
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {number} now Seconds
 * @returns {void}
 */
export function countAppend(db, ref, now) {
  raise(db, KIND_UPLOADS, ref, tagFrom(now), 1);
}

/**
 * Would the account go over its limit today with "to" bytes? Then 429.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {number} to announced size
 * @param {number} now Seconds
 * @param {number} max Bytes per account and day
 * @returns {void}
 * @throws {RequestError} 429
 */
export function checkBytes(db, accountId, to, now, max) {
  if (read(db, KIND_BYTES, accountId, tagFrom(now)) + to > max) throw new RequestError(429, 'Für heute ist dein Upload-Kontingent aufgebraucht. Versuche es morgen wieder.');
}

/**
 * Count received bytes for today.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {number} bytes
 * @param {number} now Seconds
 * @returns {void}
 */
export function countBytes(db, accountId, bytes, now) {
  raise(db, KIND_BYTES, accountId, tagFrom(now), bytes);
}

/**
 * Delete counters of past days.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} now Seconds
 * @returns {number} Number of deleted counters
 */
export function roomsQuota(db, now) {
  return Number(db.prepare('DELETE FROM quota WHERE day < ?').run(tagFrom(now)).changes);
}

/**
 * Reserve a place for one upload (one upload per guest, at most four at the same time) and release it again.
 * @param {{ accounts: Set<string>, count: number, bytes: number }} running uploads running right now
 * @param {{ kid: string }} account
 * @param {number} len bytes the upload holds in memory (0 if not tracked)
 * @param {() => Promise<any>} f the upload
 * @returns {Promise<any>}
 */
export async function withUploadPlace(running, account, len, f) {
  if (running.accounts.has(account.kid)) throw Object.assign(new RequestError(429, 'Es läuft schon ein Upload von dir. Warte, bis er fertig ist.'), { closeAfter: true });
  if (running.count >= CONCURRENT_MAX) throw Object.assign(new RequestError(429, 'Gerade laufen schon mehrere Uploads. Versuche es gleich noch einmal.'), { closeAfter: true });
  running.accounts.add(account.kid);
  running.count += 1;
  running.bytes += len;
  try { return await f(); } finally { running.accounts.delete(account.kid); running.count -= 1; running.bytes -= len; }
}
