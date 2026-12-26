// Cleanup of the gateway (c2d2-02/03): expired accounts, unused invitations (with real names), used invitations, expired
// sessions, finished wishes (E9: picked up, rejected, withdrawn; after "delete_days", with their messages) and old log entries with an IP address.
// Deadline: setting "delete_days" (from the app, default 30 days after expiry),
// log: "ip_days" (default 7). Permanent accounts and accounts without a deadline are never touched. Runs at start and then every six hours.
// Files (M4: loose after 24 hours, not picked up after 7 days, orphans, counters of old days): files-cleanup.js.
// Entry: rooms(db, nowSec, filesFolder) → counts; startCleanup({ db, nowSec, log, filesFolder }) → stop().
import { LOOSE_SEC, roomsFiles } from './files-cleanup.js';
import { bytesRemove, accountRemove } from './account-remove.js';
import { setting, inTransaction, writeEvent, walClear } from './helpers.js';
import { roomsIpLog } from './ip-log.js';
import { FINISHED } from './wish-states.js';
import { DAY_SEC } from './time.js';
import { marksClean } from './wish-for-guest.js';

/** Default deadline after expiry in days (setting delete_days) */
export const DELETE_DAYS_STANDARD = 30;
const INTERVAL_MS = 6 * 3600 * 1000;
const START_DELAY_MS = 60000;
/** How long a real name may stay in an event the app has not yet acknowledged (bk2-c5) */
const NAME_EVENT_DAYS = 7;

/**
 * Remove everything expired and overdue.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} nowSec
 * @param {string|null} [filesFolder] Folder of the files; without it (null) files stay untouched
 * @returns {{ accounts: number, invitations: number, sessions: number, protocol: number, wishes: number, files: number, images: number }}
 */
export function rooms(db, nowSec, filesFolder = null) {
  const days = Number(setting(db, 'delete_days', '')) || DELETE_DAYS_STANDARD;
  const limit = nowSec - days * DAY_SEC;
  const result = { accounts: 0, invitations: 0, sessions: 0, protocol: 0, wishes: 0, files: 0, images: 0 };
  result.accounts = roomsAccounts(db, limit, nowSec, filesFolder);
  // Invitations: unused and expired since the deadline (blocked ones too); used ones if the use is longer ago than the deadline
  result.invitations = Number(db.prepare('DELETE FROM invitations WHERE (used_at IS NULL AND valid_until < ?) OR (used_at IS NOT NULL AND used_at < ?)')
    .run(limit, limit).changes);
  db.prepare('DELETE FROM invitation_duration WHERE token_hash NOT IN (SELECT token_hash FROM invitations)').run();
  db.prepare('DELETE FROM reset_links WHERE valid_until < ? OR (used_at IS NOT NULL AND used_at < ?)').run(limit, limit);
  result.sessions = Number(db.prepare('DELETE FROM sessions WHERE valid_until < ?').run(nowSec).changes);
  result.protocol = roomsIpLog(db, nowSec);
  // bk2-c5: a real name (self-deletion) stays only briefly, even if the app does not acknowledge; the acknowledgement removes it right away anyway
  db.prepare(`UPDATE events SET payload = json_remove(payload, '$.name') WHERE acked = 0 AND created_at < ? AND json_valid(payload)
    AND json_type(payload, '$.name') IS NOT NULL`).run(nowSec - NAME_EVENT_DAYS * DAY_SEC);
  result.wishes = Number(db.prepare(`DELETE FROM wishes WHERE state IN (${FINISHED.map(() => '?').join(', ')}) AND updated_at < ?`).run(...FINISHED, limit).changes);
  // images that were uploaded but never sent with a wish or a message go after the same 24 hours as loose files
  result.images = Number(db.prepare('DELETE FROM guest_images WHERE wish_ref IS NULL AND created_at < ?').run(nowSec - LOOSE_SEC).changes);
  marksClean(db); // marks of wishes that went (workshop_wishes has no foreign key)
  if (filesFolder) {
    const d = roomsFiles(db, filesFolder, nowSec);
    result.files = d.loose + d.old + d.orphaned;
  }
  return result;
}

/**
 * Delete expired accounts: only those with a deadline, not permanent; with everything attached to them (files, addresses in the log, wishes; a11a-4). The app
 * is told (remove capsule, E4: it cleans up its part too if the account has expired by its own data) and gets the counters.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} limit Seconds: accounts that expired before this time
 * @param {number} nowSec
 * @param {string|null} [filesFolder]
 * @returns {number} Number of deleted accounts
 */
function roomsAccounts(db, limit, nowSec, filesFolder = null) {
  const accounts = db.prepare('SELECT id, ext_id FROM accounts WHERE permanent = 0 AND expires_at IS NOT NULL AND expires_at < ?').all(limit);
  let n = 0;
  for (const k of accounts) {
    try {
      const way = inTransaction(db, () => {
        const w = k.ext_id === null ? { counters: {}, fileIds: [] } : accountRemove(db, Number(k.ext_id));
        db.prepare('DELETE FROM accounts WHERE id = ?').run(k.id);
        writeEvent(db, 'account_deleted', { ext_id: k.ext_id, self: false, expired: true, counters: w.counters }, nowSec);
        return w;
      });
      bytesRemove(filesFolder, way.fileIds);
      n += 1;
    } catch { break; /* queue full: continue on the next run */ }
  }
  return n;
}

/**
 * Clean up at start (slightly delayed) and then every six hours.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, log: (kind: string, fields?: Record<string, unknown>) => void, filesFolder?: string|null }} ctx
 * @returns {() => void} Stop function
 */
export function startCleanup({ db, nowSec, log, filesFolder = null }) {
  /** One run; errors appear only in the log. */
  const run = () => {
    try {
      const e = rooms(db, nowSec(), filesFolder);
      if (e.accounts || e.invitations || e.sessions || e.protocol || e.wishes || e.files || e.images) log('cleaned_up', e);
      walClear(db); // bk3-B
    } catch (err) { log('cleanup_failed', { reason: err instanceof Error ? err.message : 'unknown' }); }
  };
  const first = setTimeout(run, START_DELAY_MS);
  const timer = setInterval(run, INTERVAL_MS);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
