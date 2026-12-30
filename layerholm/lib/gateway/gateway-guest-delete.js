// Self-deletion of a guest in the gateway, or an expired account (l11 E1, E4): the app deletes its part as for the admin (all wishes with message, link, photo,
// file, history; deletion list and deletion log without names). Switchable: gateway_guest_delete (0 = the app does not touch its data).
// Protection against a taken-over gateway (a3bd3-3): only known guest accounts, at most 3 self-deletions per hour (more wait in gateway_delete_pending).
// createGatewayGuestDeleter({ db, getSettings, transaction, guestRemove, protocol, log }) → (GuestDeletion) => 'deleted'|'off'|'skipped'|'waiting' (+ .catchUp()).

import { plural } from '../util/util.js';
import { solveSlips } from '../billing/job-slip-tables.js';

/** @typedef {{ extId: number, name: string, kind?: 'self'|'expired', counters?: unknown }} GuestDeletion Report from the gateway: account deleted (kind, counter of the gateway) */
/** Name that stands in place of the guest */
export const DELETED_NAME = 'gelöschter Gast';
/** Maximum self-deletions from the gateway per hour (a taken-over gateway must not be able to delete guests in bulk) */
export const DELETIONS_PER_HOUR = 3;
/** Accepted wishes the workshop still had something to do with: accepted, or printed and not yet picked up */
const ACCEPTED_STATES = ['accepted', 'printed'];
const KEPT_TEXT = 'Ein Gast hat sein Konto gelöscht. In der App bleiben die Daten, weil du das so eingestellt hast.';
/** Message about a self-deletion: no name, nothing of a wish. @param {number} lost accepted wishes that are gone with it @returns {string} */
const lostText = (lost) => {
  if (!lost) return 'Ein Gast hat sein Konto gelöscht. Offene angenommene Wünsche gab es keine.';
  return `Ein Gast hat sein Konto gelöscht. Damit ${lost === 1 ? 'ist 1 angenommener Wunsch' : `sind ${lost} angenommene Wünsche`} weggefallen.`;
};
const HOUR_MS = 3600000;
const MS_PER_SEC = 1000;
const COUNTER_MAX = 10;

/**
 * Name for comparison: Unicode-normalized, without control, format and space characters, lower case. The gateway passes names through as foreign text
 * (foreignText turns joiners and control characters into spaces, f3d3-05), so both sides must be compared this way.
 * @param {unknown} name
 * @returns {string}
 */
export function namesKey(name) {
  return String(name ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu, '').toLowerCase();
}

/**
 * Clean up note lines: lines that fully match a line of the guest's message or link are dropped; a line that is entirely the name is replaced.
 * @param {string} notes
 * @param {unknown[]} guestTexts message and link of the guest
 * @param {string} name
 * @returns {string|null} cleaned notes, null if nothing is left
 */
function noteLines(notes, guestTexts, name) {
  const way = new Set(guestTexts.flatMap((t) => String(t ?? '').split('\n')).map((z) => z.trim()).filter(Boolean));
  const lines = notes.split('\n').filter((z) => !way.has(z.trim()))
    .map((z) => (namesKey(z) === namesKey(name) ? DELETED_NAME : z));
  return lines.join('\n').replace(/\n{2,}/g, '\n').trim() || null;
}

/**
 * Remove name, message and link of the guest from their wishes and the projects made from them (call before the guest removal: afterwards
 * message and link of the wishes are already empty).
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @param {string} name account name of the guest
 * @returns {{ wishes: number, projects: number }}
 */
export function guestNamesRemove(db, userId, name) {
  const wishes = db.prepare('SELECT id, note, link, project_id FROM wishes WHERE user_id = ?').all(userId);
  let projects = 0;
  for (const w of wishes) {
    const p = w.project_id ? db.prepare('SELECT id, person, notes FROM projects WHERE id = ?').get(w.project_id) : null;
    if (!p) continue;
    const notes = p.notes == null || !String(p.notes).trim() ? null : noteLines(String(p.notes), [w.note, w.link], name);
    const person = p.person && namesKey(p.person) === namesKey(name) ? DELETED_NAME : p.person;
    if (notes !== p.notes || person !== p.person) {
      db.prepare('UPDATE projects SET notes = ?, person = ? WHERE id = ?').run(notes, person, p.id);
      projects += 1;
    }
  }
  solveSlips(db, wishes.map((w) => Number(w.project_id)).filter(Boolean)); // where the parcel went and its number
  const z = db.prepare('UPDATE wishes SET user_name = ? WHERE user_id = ?').run(DELETED_NAME, userId);
  return { wishes: Number(z.changes), projects: projects };
}

/**
 * Counter from the gateway's report (whole numbers only, at most ten fields; anything else does not count).
 * @param {unknown} z
 * @returns {Record<string, number>|null}
 */
export function gatewayCounter(z) {
  if (!z || typeof z !== 'object' || Array.isArray(z)) return null;
  const out = Object.fromEntries(Object.entries(z).filter(([k, v]) => /^[a-z_]{1,24}$/.test(k) && Number.isSafeInteger(v) && /** @type {number} */ (v) >= 0).slice(0, COUNTER_MAX));
  return Object.keys(out).length ? /** @type {Record<string, number>} */ (out) : null;
}

/**
 * Waiting self-deletions (k11-1, D1): the gateway has already deleted the account and reports it only once. Above the hourly limit the app notes the deletion
 * (table gateway_delete_pending) and catches up in the next free hour; nothing expires.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function waitingCreate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS gateway_delete_pending (user_id INTEGER PRIMARY KEY, name TEXT NOT NULL, counters TEXT, marked_at INTEGER NOT NULL)');
  // f3d3-6: the times of the last hour's self-deletions are kept in the database (a restart does not reset the limit); only times, no names
  db.exec('CREATE TABLE IF NOT EXISTS gateway_delete_times (time INTEGER NOT NULL)');
}

/**
 * Build the deleter for the gateway.
 * @param {{ db: import('../core/types.js').Db, getSettings: () => Record<string, any>, transaction: (fn: () => void) => void, log?: (m: string) => void,
 *   nowMs?: () => number, guestRemove: (id: number, name: string) => void, rememberList?: (id: number, name: string) => void,
 *   protocol?: (e: { kind: string, accountNo: number, gateway?: object|null, app?: object|null, listed?: boolean, notice?: string }) => void,
 *   announce?: (text: string) => void }} opt
 *   guestRemove: deletion list, wish data, sessions and user of the app (throws if the deletion list cannot be written: then everything stays);
 *   rememberList: writes the guest to the deletion list already when queuing (f2-3: the queue lives in the app database and goes back with a restore;
  *     if it throws, nothing is queued and the gateway reports again);
 *   protocol: line in the deletion log; log: message to the event log (every deletion and every rejection is recorded there);
 *   announce: message to the workshop about a self-deletion (no name, nothing of a wish)
 * @returns {((g: GuestDeletion) => 'deleted'|'off'|'skipped'|'waiting') & { catchUp: () => number }}
 */
export function createGatewayGuestDeleter({ db, getSettings, transaction, guestRemove, rememberList: listRemember, protocol = () => {}, log = () => {}, announce = () => {},
  nowMs: nowMs = Date.now }) {
  waitingCreate(db);
  /** Has the gateway already reported too many self-deletions in the last hour? Counts every attempt that passed the check. */
  const tooMany = () => {
    const now = nowMs();
    db.prepare('DELETE FROM gateway_delete_times WHERE time <= ?').run(now - HOUR_MS);
    if (Number(db.prepare('SELECT COUNT(*) AS n FROM gateway_delete_times').get()?.n) >= DELETIONS_PER_HOUR) return true;
    db.prepare('INSERT INTO gateway_delete_times (time) VALUES (?)').run(now);
    return false;
  };
  /** Is the account really expired according to the app's data (time-limited, term over)? */
  const expired = (/** @type {number} */ id) => {
    const g = db.prepare('SELECT expires_at, permanent FROM gateway_guests WHERE user_id = ?').get(id);
    return !!g && !g.permanent && g.expires_at !== null && Number(g.expires_at) * MS_PER_SEC <= nowMs();
  };
  /** Delete the app part, log, and report. */
  const run = (/** @type {Record<string, any>} */ user, /** @type {number} */ extId, /** @type {'self'|'expired'} */ kind, /** @type {unknown} */ counter) => {
    const before = db.prepare('SELECT * FROM wishes WHERE user_id = ?').all(user.id).map((w) => String(w.status));
    const sessions = Number(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(user.id)?.n);
    transaction(() => guestRemove(user.id, String(user.name)));
    const app = { account: 1, sessions, wishes_deleted: before.length };
    const reason = kind === 'expired' ? 'Das Konto ist abgelaufen und wurde im Gast-Zugang gelöscht' : 'Der Gast hat sein Konto im Gast-Zugang selbst gelöscht';
    try { protocol({ kind, accountNo: extId, gateway: gatewayCounter(counter), app, listed: true, notice: reason }); } catch { /* the log itself is broken */ }
    log(`Gast-Zugang: ${kind === 'expired' ? 'ein Konto ist abgelaufen' : 'ein Gast hat sein Konto im Gast-Zugang gelöscht'} (App-Konto ${extId}): `
      + `${app.wishes_deleted} ${plural(app.wishes_deleted, 'Wunsch', 'Wünsche')} samt Nachrichten, Links, Fotos und Dateien gelöscht, Löschliste ergänzt`);
    if (kind === 'self') announce(lostText(before.filter((status) => ACCEPTED_STATES.includes(status)).length));
  };
  /** Self-deletion over the limit goes to the queue (D1): the next free hour catches up. */
  const reserve = (/** @type {number} */ extId, /** @type {string} */ name, /** @type {unknown} */ counter) => {
    // f2-3: onto the deletion list at once (it survives a restore), but only on the first queuing
    if (listRemember && !db.prepare('SELECT 1 FROM gateway_delete_pending WHERE user_id = ?').get(extId)) listRemember(extId, name);
    db.prepare('INSERT OR REPLACE INTO gateway_delete_pending (user_id, name, counters, marked_at) VALUES (?, ?, ?, ?)')
      .run(extId, name, JSON.stringify(gatewayCounter(counter)), nowMs());
    log(`Gast-Zugang: Konto ${extId} im Gast-Zugang gelöscht, aber schon ${DELETIONS_PER_HOUR} Selbstlöschungen in dieser Stunde. Die App löscht später`);
  };
  /** Handle the gateway's report: check, then delete, queue or reject. */
  const remove = (/** @type {GuestDeletion} */ { extId, name, kind: kind = 'self', counters: counter }) => {
    const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(extId);
    const known = user?.role === 'guest' && namesKey(user.name) === namesKey(name);
    if (String(getSettings().gateway_guest_delete ?? 1) === '0') {
      if (known && kind === 'self') announce(KEPT_TEXT);
      return 'off';
    }
    if (!known) {
      log(`Gast-Zugang: Konto ${extId} im Gast-Zugang gelöscht, in der App passt kein Gast-Konto dazu. Nichts gelöscht`);
      return 'skipped';
    }
    if (kind === 'expired' && !expired(user.id)) {
      log(`Gast-Zugang: Konto ${extId} im Gast-Zugang als abgelaufen gelöscht, nach den Angaben der App ist es nicht abgelaufen. In der App nichts gelöscht`);
      return 'skipped';
    }
    if (kind !== 'expired' && tooMany()) { reserve(extId, String(user.name), counter); return 'waiting'; }
    run(user, extId, kind, counter);
    return 'deleted';
  };
  /** Work off queued self-deletions as far as the limit allows; returns the number of deleted accounts. */
  const catchUp = () => {
    if (String(getSettings().gateway_guest_delete ?? 1) === '0') return 0;
    let n = 0;
    for (const z of db.prepare('SELECT user_id, counters FROM gateway_delete_pending ORDER BY marked_at, user_id').all()) {
      const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(z.user_id);
      const dran = Boolean(user) && user?.role === 'guest';
      if (dran && tooMany()) break;
      if (dran) run(user, Number(z.user_id), 'self', z.counters ? JSON.parse(String(z.counters)) : null);
      n += dran ? 1 : 0;
      db.prepare('DELETE FROM gateway_delete_pending WHERE user_id = ?').run(z.user_id);
    }
    return n;
  };
  return Object.assign(remove, { catchUp });
}
