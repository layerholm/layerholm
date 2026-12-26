// Waiting phone notifications (lib/mail/notifications.js). A message has up to three destinations: 'main' (the channel: ntfy, Telegram or email),
// 'group' (Telegram group) and 'mail' (the additional email). Each is delivered on its own; only those still owed stay waiting, in `msg.to`
// (absent = all destinations). Two places, because of an app version from before after a way back: it reads the table notify_queue and sends every
// row to phone and mail again. So a row stays there only while 'main' is owed; what is owed to the group or the additional mail alone waits in
// alert_state (key resend:…), which that version never reads.
import { randomUUID } from 'node:crypto';
import { allOrNothing } from '../db/all-or-nothing.js';

/** Days a waiting message is retried before it is given up; urgent ones (safety, emergency, data breach) longer */
export const QUEUE_MAX_DAYS = 3, QUEUE_MAX_DAYS_URGENT = 14;
/** Milliseconds per day */
export const DAY_MS = 24 * 3600 * 1000;
/** Key prefix of the waiting destinations in alert_state */
const SIDE_PREFIX = 'resend:';

/**
 * @typedef {object} Waiting one waiting message
 * @property {number|string} ref id in notify_queue, or key in alert_state
 * @property {string} ts when it was collected or first tried
 * @property {string} type message kind
 * @property {any} msg message (with `to` if only some destinations are owed)
 * @property {string} raw stored text, to notice that a newer message replaced it meanwhile
 */

/**
 * Stored text of JSON, or null.
 * @param {string} text
 * @returns {any}
 */
const parsed = (text) => { try { return JSON.parse(text); } catch { return null; /* unreadable rows are deleted by the caller */ } };

/** Messages that arrive in the same millisecond still get different times, so that their order stays known */
const SAME_TIME_MS = 1000;
let lastTime = 0;
/** Time of a new row, later than the one before. @returns {string} */
function stamp() {
  const now = Date.now();
  lastTime = now > lastTime || lastTime - now > SAME_TIME_MS ? now : lastTime + 1; // a clock set back is followed, not frozen
  return new Date(lastTime).toISOString();
}

/** Store a new row. @param {any} db @param {string} type @param {string} raw @returns {Waiting} */
function addRow(db, type, raw) {
  const ts = stamp();
  const added = db.prepare('INSERT INTO notify_queue (ts, type, msg) VALUES (?, ?, ?)').run(ts, type, raw);
  return { ref: Number(added.lastInsertRowid), ts, type, msg: parsed(raw), raw };
}

/** Stored form of a message: photos and videos are not kept. @param {any} msg @param {string|undefined} url @param {string|null} key */
function storedText(msg, url, key) {
  const { photo, video, ...rest } = msg;
  return JSON.stringify({ ...rest, url, ...(key ? { queue_key: key } : {}) });
}

/** SQL for a stored message without what its sending added (aside, and to with it), NULL if unreadable */
const PLAIN = "CASE WHEN NOT json_valid(msg) THEN NULL WHEN json_type(msg, '$.aside') IS NULL THEN msg ELSE json_remove(msg, '$.aside', '$.to') END";

/**
 * A row for a message that goes out right now: always its own, so that the sending of another one cannot take it away. It is written
 * before the first attempt; a process that ends in between leaves it for the next start.
 * @param {any} db database
 * @param {string} type message type
 * @param {any} msg message
 * @param {string} [url] link into the app
 * @param {string|null} [key] one-time key of the message
 * @returns {Waiting}
 */
export function enqueueOwn(db, type, msg, url, key = null) {
  if (key) db.prepare("DELETE FROM notify_queue WHERE json_extract(msg, '$.queue_key') = ?").run(key);
  return addRow(db, type, storedText(msg, url, key));
}

/**
 * Keep the same message only once: a row without key whose text already waits goes. Rows that are on their way do not count.
 * @param {any} db database
 * @param {Waiting} entry row in the table
 * @param {(e: Waiting) => boolean} onItsWay
 * @returns {void}
 */
export function dropTwin(db, entry, onItsWay) {
  if (typeof entry.ref !== 'number' || entry.msg.queue_key) return;
  // compared without what the sending added: the other one may wait aside since another moment
  const rows = db.prepare(`SELECT id, ts, type, msg FROM notify_queue WHERE type IS ? AND id <> ? AND ${PLAIN} = (SELECT ${PLAIN} FROM notify_queue WHERE id = ?)`)
    .all(entry.type, entry.ref, entry.ref);
  if (rows.some((r) => !onItsWay({ ref: Number(r.id), ts: r.ts, type: r.type, msg: parsed(r.msg), raw: r.msg }))) dropWaiting(db, entry);
}

/**
 * Drop everything still waiting of the message with this one-time key, for every destination.
 * @param {any} db database
 * @param {string} key one-time key of the message
 * @returns {void}
 */
export function dropKeyed(db, key) {
  db.prepare("DELETE FROM notify_queue WHERE CASE WHEN json_valid(msg) THEN json_extract(msg, '$.queue_key') = ? END").run(key);
  db.prepare("DELETE FROM alert_state WHERE key GLOB ? AND CASE WHEN json_valid(value) THEN json_extract(value, '$.msg.about') = ? END").run(`${SIDE_PREFIX}*`, key);
}

/** Is the row still in the table, not taken back or replaced? @param {any} db @param {Waiting} entry @returns {boolean} */
export const stillQueued = (db, entry) => !!db.prepare('SELECT 1 FROM notify_queue WHERE id = ? AND ts = ?').get(entry.ref, entry.ts);

/**
 * Put the message in the queue for (later) sending; photos and videos are not kept. A message with a one-time key waits only once:
 * a newer text with the same key replaces the waiting one.
 * @param {any} db database
 * @param {string} type message type
 * @param {any} msg message
 * @param {string} [url] link into the app
 * @param {string|null} [key] one-time key of the message
 * @returns {Waiting} the row in the queue
 */
export function enqueueMessage(db, type, msg, url, key = null) {
  const raw = storedText(msg, url, key);
  // keep the same message only once; one that waits aside meanwhile (lib/mail/notifications.js) carries the fields aside and to in addition
  const same = db.prepare(`SELECT id, ts, msg FROM notify_queue WHERE type IS ? AND ${PLAIN} = ?`).get(type, raw);
  if (same) return { ref: Number(same.id), ts: same.ts, type, msg: parsed(same.msg), raw: same.msg };
  return enqueueOwn(db, type, msg, url, key);
}

/**
 * The waiting messages of the table; unreadable rows are deleted in the process.
 * @param {any} db database
 * @returns {Waiting[]}
 */
function queueRows(db) {
  const out = [];
  for (const row of db.prepare('SELECT * FROM notify_queue ORDER BY id').all()) {
    const msg = parsed(row.msg);
    if (msg) out.push({ ref: Number(row.id), ts: row.ts, type: row.type, msg, raw: row.msg });
    else db.prepare('DELETE FROM notify_queue WHERE id = ?').run(row.id);
  }
  return out;
}

/**
 * The messages that only the group or the additional mail still waits for.
 * @param {any} db database
 * @returns {Waiting[]}
 */
function sideRows(db) {
  const out = [];
  for (const row of db.prepare('SELECT key, value FROM alert_state WHERE key GLOB ?').all(`${SIDE_PREFIX}*`)) {
    const value = parsed(row.value);
    if (value && value.msg) out.push({ ref: row.key, ts: value.ts, type: value.type, msg: value.msg, raw: row.value });
    else db.prepare('DELETE FROM alert_state WHERE key = ?').run(row.key);
  }
  return out;
}

/**
 * All waiting messages in order of arrival.
 * @param {any} db database
 * @returns {Waiting[]}
 */
export const waitingMessages = (db) => [...queueRows(db), ...sideRows(db)].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));

/**
 * Take a waiting message out, unless a newer one has replaced it meanwhile.
 * @param {any} db database
 * @param {Waiting} entry
 * @returns {boolean} it was still there as it is
 */
export function dropWaiting(db, entry) {
  if (typeof entry.ref !== 'number') return Number(db.prepare('DELETE FROM alert_state WHERE key = ? AND value = ?').run(entry.ref, entry.raw).changes) > 0;
  return Number(db.prepare('DELETE FROM notify_queue WHERE id = ? AND msg = ? AND ts = ?').run(entry.ref, entry.raw, entry.ts).changes) > 0;
}

/**
 * A destination has the message: only the others stay owed (in the same place, so that a restart in between sends nothing twice).
 * @param {any} db database
 * @param {Waiting} entry changed in place
 * @param {string[]} to destinations still owed (not empty)
 * @returns {void}
 */
export function keepOwed(db, entry, to) {
  const msg = { ...entry.msg, to };
  const inQueue = typeof entry.ref === 'number';
  const raw = JSON.stringify(inQueue ? msg : { ts: entry.ts, type: entry.type, msg });
  const sql = inQueue ? 'UPDATE notify_queue SET msg = ? WHERE id = ? AND msg = ? AND ts = ?' : 'UPDATE alert_state SET value = ? WHERE key = ? AND value = ?';
  const args = inQueue ? [raw, entry.ref, entry.raw, entry.ts] : [raw, entry.ref, entry.raw];
  if (Number(db.prepare(sql).run(...args).changes) > 0) Object.assign(entry, { msg, raw });
}

/**
 * The sending is over and something is still owed: put it where it belongs (see the head of the file).
 * @param {any} db database
 * @param {Waiting} entry
 * @param {string[]} to destinations still owed (not empty)
 * @returns {void}
 */
export function settleWaiting(db, entry, to) {
  if (typeof entry.ref !== 'number' || to.includes('main')) { keepOwed(db, entry, to); return; }
  allOrNothing(db, () => moveAside(db, entry, to)); // gone from the table and stored beside it, or neither
}

/** Move a row the phone already has from the table to alert_state. @param {any} db @param {Waiting} entry @param {string[]} to */
function moveAside(db, entry, to) {
  if (!dropWaiting(db, entry)) return; // a newer message took its place: that one is sent to everyone
  const { queue_key, ...msg } = entry.msg; // the one-time key stays taken: the phone has the message
  const owed = { ...msg, to, ...(queue_key ? { about: queue_key } : {}) }; // about: what it is about, to take it back (dropKeyed)
  const same = "SELECT 1 FROM alert_state WHERE key GLOB ? AND json_extract(value, '$.type') IS ? AND json_extract(value, '$.msg') = ?";
  if (db.prepare(same).get(`${SIDE_PREFIX}*`, entry.type, JSON.stringify(owed))) return; // keep the same message only once
  const value = JSON.stringify({ ts: entry.ts, type: entry.type, msg: owed });
  db.prepare('INSERT INTO alert_state (key, value) VALUES (?, ?)').run(`${SIDE_PREFIX}${randomUUID()}`, value);
}
