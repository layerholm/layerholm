// How often something that did not arrive is tried again: after 1, 5 and 15 minutes, then every hour. One state per lane (a webhook, a
// destination of the phone notifications) in alert_state (key pace:…), so a restart keeps the pace. A success removes it, and what still
// waits for that lane goes out at once. Used by lib/core/webhook-queue.js and lib/mail/notifications.js.
// A message the receiver refuses because of its content does not hold the lane: it waits aside and is given up after CONTENT_TRIES
// attempts, with a note per lane (key dropped:…).
import { TZ } from '../util/util.js';

/** Minutes until the next attempt after the first, second, third and every later failure */
export const PACE_MINUTES = [1, 5, 15, 60];
/** Attempts for a message whose content the receiver refuses */
export const CONTENT_TRIES = 5;
/** HTTP statuses of a webhook that refuse the content of one message, not the receiver as a whole */
export const CONTENT_STATUS = [400, 413, 415, 422];
/** Statuses whose Retry-After header counts (https://www.rfc-editor.org/rfc/rfc9110#field.retry-after) */
const WAIT_STATUS = [429, 503];
const MINUTE_MS = 60_000;
const SECOND_MS = 1000;
const MAX_WAIT_MS = 60 * MINUTE_MS;
// The retry timers tick once a minute: without this slack a one minute pause would often become two
const EARLY_MS = 5000;

/**
 * @typedef {object} Pace state of a lane that does not take messages
 * @property {number} fails scheduled attempts that failed in a row
 * @property {number} next earliest time of the next attempt (ms since 1970)
 * @property {string} reason why the last attempt failed
 * @property {number} [hold] the receiver asked to wait until then (Retry-After)
 */

/** State of a lane, null while it works. @param {any} db @param {string} lane @returns {Pace|null} */
export function paceOf(db, lane) {
  const row = db.prepare('SELECT value FROM alert_state WHERE key = ?').get(`pace:${lane}`);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; /* unreadable: as if it worked, the next failure writes it again */ }
}

/** Is this time reached? A time further away than the longest pause (clock set back) does not count. @param {number} next ms since 1970 */
export function isDue(next) {
  const left = next - Date.now();
  return left <= EARLY_MS || left > PACE_MINUTES[PACE_MINUTES.length - 1] * MINUTE_MS;
}

/** May the lane be tried now? @param {any} db @param {string} lane */
export const paceDue = (db, lane) => isDue(paceOf(db, lane)?.next ?? 0);

/** Did the receiver ask to wait, and is that time not over? Not even a new message tries then. @param {any} db @param {string} lane */
export function paceHeld(db, lane) {
  const left = (paceOf(db, lane)?.hold ?? 0) - Date.now();
  return left > 0 && left <= MAX_WAIT_MS;
}

/** Time of the next attempt after this many failures. @param {number} fails at least 1 @returns {number} ms since 1970 */
export const nextTry = (fails) => Date.now() + PACE_MINUTES[Math.min(fails, PACE_MINUTES.length) - 1] * MINUTE_MS;

/**
 * How long an answer asks to wait, at most one hour.
 * @param {number} status HTTP status
 * @param {unknown} value content of Retry-After: seconds or HTTP date
 * @returns {number} milliseconds, 0 = nothing asked
 */
export function retryAfterMs(status, value) {
  const text = String(value ?? '').trim();
  if (!WAIT_STATUS.includes(status) || !text) return 0;
  const ms = /^\d+$/.test(text) ? Number(text) * SECOND_MS : Date.parse(text) - Date.now();
  return ms > 0 ? Math.min(ms, MAX_WAIT_MS) : 0;
}

/**
 * Note a failed attempt. An attempt before its time (a new message, a test) does not lengthen the pause.
 * @param {any} db database
 * @param {string} lane
 * @param {string} reason
 * @param {number} [waitMs] the receiver asked to wait this long
 * @returns {boolean} true if it is worth a log line: the first failure or another reason
 */
export function paceFailed(db, lane, reason, waitMs = 0) {
  const old = paceOf(db, lane);
  const scheduled = !old || paceDue(db, lane);
  const fails = scheduled ? (old?.fails ?? 0) + 1 : old.fails;
  const asked = waitMs ? Date.now() + waitMs : 0;
  const next = Math.max(scheduled ? nextTry(fails) : old.next, asked);
  const state = { fails, next, reason, hold: Math.max(old?.hold ?? 0, asked) };
  db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(`pace:${lane}`, JSON.stringify(state));
  return old?.reason !== reason;
}

/** @typedef {{ count: number, at: string, reason: string }} Dropped messages given up for their content since the note was last removed */

/** Note of a lane, null if none. @param {any} db @param {string} lane @returns {Dropped|null} */
export function droppedOf(db, lane) {
  const row = db.prepare('SELECT value FROM alert_state WHERE key = ?').get(`dropped:${lane}`);
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; /* unreadable: the next given up message writes it again */ }
}

/** A message was given up: count it. No title is kept (it can hold a guest's name). @param {any} db @param {string} lane @param {string} reason */
export function droppedAdd(db, lane, reason) {
  const value = { count: (droppedOf(db, lane)?.count ?? 0) + 1, at: new Date().toISOString(), reason };
  db.prepare('INSERT OR REPLACE INTO alert_state (key, value) VALUES (?, ?)').run(`dropped:${lane}`, JSON.stringify(value));
}

/** The user tested or changed the receiver: the note goes. @param {any} db @param {string} lane @returns {void} */
export function droppedClear(db, lane) {
  db.prepare('DELETE FROM alert_state WHERE key = ?').run(`dropped:${lane}`);
}

/** Sentence for the interface, null without a note. @param {any} db @param {string} lane @returns {string|null} */
export function droppedText(db, lane) {
  const note = droppedOf(db, lane);
  if (!note) return null;
  const at = new Date(note.at).toLocaleString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const count = note.count === 1 ? '1 Meldung' : `${note.count} Meldungen`;
  return `${count} verworfen, weil der Empfänger ihren Inhalt ablehnt (${note.reason}). Zuletzt ${at}.`;
}

/** The lane works again, or its settings changed. @param {any} db @param {string} lane @returns {void} */
export function paceReset(db, lane) {
  db.prepare('DELETE FROM alert_state WHERE key = ?').run(`pace:${lane}`);
}
