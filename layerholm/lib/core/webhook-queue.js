// Webhook messages that did not arrive yet (lib/core/interface.js). Like the phone notifications (lib/mail/notify-queue.js) they wait
// and are sent again until the receiver answers with success, in the order they came in, with growing pauses (lib/mail/retry-pace.js).
// Urgent ones are also tried right away. A message the receiver refuses for its content waits aside, so the next ones go out, and
// is given up after a few attempts (lib/mail/retry-pace.js). One row per webhook in alert_state (key hook:…, no new table, an older
// version never reads it): written before the first attempt, so a restart in between loses nothing, and removed after success.
import { randomUUID } from 'node:crypto';
import { errorText } from '../util/util.js';
import { QUEUE_MAX_DAYS, QUEUE_MAX_DAYS_URGENT, DAY_MS } from '../mail/notify-queue.js';
import { paceDue, paceFailed, paceReset, paceHeld, isDue, nextTry, droppedAdd, droppedClear, CONTENT_STATUS, CONTENT_TRIES } from '../mail/retry-pace.js';

const PREFIX = 'hook:';
const RETRY_INTERVAL_MS = 60_000;
/** Lane of a webhook for the pace of its attempts. @param {number} id @returns {string} */
export const hookLane = (id) => `${PREFIX}${id}`;

/**
 * @typedef {object} WaitingHook one message still owed to one webhook
 * @property {string} ref key in alert_state
 * @property {string} ts first attempt
 * @property {number} hook id of the webhook
 * @property {boolean} urgent kept longer
 * @property {Record<string, any>} payload what is sent
 * @property {{ tries: number, next: number }} [aside] the receiver refused its content: waits without holding the others
 */

/**
 * Put a message into the queue of a webhook.
 * @param {any} db database
 * @param {number} hook id of the webhook
 * @param {Record<string, any>} payload
 * @param {boolean} urgent
 * @returns {WaitingHook}
 */
export function hookEnqueue(db, hook, payload, urgent) {
  const entry = { ts: new Date().toISOString(), hook, urgent, payload };
  const ref = `${PREFIX}${randomUUID()}`;
  db.prepare('INSERT INTO alert_state (key, value) VALUES (?, ?)').run(ref, JSON.stringify(entry));
  return { ref, ...entry };
}

/** Is the message kind chosen for this webhook („*“ = every kind)? @param {any} hook webhook row @param {string} event */
export function hookWants(hook, event) {
  const events = JSON.parse(hook.events || '["*"]');
  return events.includes('*') || events.includes(event);
}

/**
 * Does the webhook get this message? Safety messages always; a message that moved to another kind also under its former one (msg.formerly).
 * @param {any} hook webhook row
 * @param {string} type message kind
 * @param {any} msg
 * @returns {boolean}
 */
export const hookGets = (hook, type, msg) => !!msg.safety || hookWants(hook, type) || (!!msg.formerly && hookWants(hook, msg.formerly));

/** Event name for this webhook: the former one for safety messages and for a webhook that chose only that. @param {any} hook @param {string} type @param {any} msg */
export const hookEvent = (hook, type, msg) => (msg.formerly && (msg.safety || !hookWants(hook, type)) ? msg.formerly : type);

/**
 * Its kind was switched off for this webhook while it waited: it goes. If no webhook ever got it, its one-time key is released.
 * @param {any} db database
 * @param {WaitingHook} entry
 */
function hookUnwanted(db, entry) {
  db.prepare('DELETE FROM alert_state WHERE key = ?').run(entry.ref);
  if (entry.payload.key) db.prepare("DELETE FROM alert_state WHERE key = ? AND value NOT GLOB 'sent:*'").run(`w:${entry.payload.key}`);
}

/** Every waiting message in the order it came in; unreadable rows are deleted. @param {any} db @returns {WaitingHook[]} */
export function hooksWaiting(db) {
  const out = [];
  for (const row of db.prepare('SELECT key, value FROM alert_state WHERE key GLOB ? ORDER BY rowid').all(`${PREFIX}*`)) {
    let entry = null;
    try { entry = JSON.parse(row.value); } catch { /* deleted below */ }
    if (entry?.payload) out.push({ ref: row.key, ...entry });
    else db.prepare('DELETE FROM alert_state WHERE key = ?').run(row.key);
  }
  return out;
}

/**
 * The receiver has the message: remove it. A message with a one-time key keeps its marker as "sent", so nothing releases it later.
 * @param {any} db database
 * @param {WaitingHook} entry
 * @returns {void}
 */
export function hookDelivered(db, entry) {
  db.prepare('DELETE FROM alert_state WHERE key = ?').run(entry.ref);
  if (entry.payload.key) db.prepare('UPDATE alert_state SET value = ? WHERE key = ?').run(`sent:${new Date().toISOString()}`, `w:${entry.payload.key}`);
}

/**
 * Give up a message that is older than its deadline. If no webhook ever got it, its one-time key is released, so a condition that
 * still holds is reported again.
 * @param {any} db database
 * @param {WaitingHook} entry
 * @returns {boolean} true if it was given up
 */
export function hookExpired(db, entry) {
  if ((Date.now() - Date.parse(entry.ts)) / DAY_MS <= (entry.urgent ? QUEUE_MAX_DAYS_URGENT : QUEUE_MAX_DAYS)) return false;
  db.prepare('DELETE FROM alert_state WHERE key = ?').run(entry.ref);
  if (entry.payload.key) db.prepare("DELETE FROM alert_state WHERE key = ? AND value NOT GLOB 'sent:*'").run(`w:${entry.payload.key}`);
  return true;
}

/** Did the receiver refuse this one message and not the webhook as a whole? @param {string} status line of post */
const contentRefused = (status) => CONTENT_STATUS.includes(Number(/^HTTP (\d+)/.exec(status)?.[1]));

/**
 * A refused message waits aside; after the last attempt it is given up. Its one-time key stays taken, it would be refused again.
 * @param {any} db database
 * @param {any} hook webhook row
 * @param {WaitingHook} entry
 * @param {string} status
 */
function setAside(db, hook, entry, status) {
  const tries = (entry.aside?.tries ?? 0) + 1;
  const { ref, ...stored } = entry;
  if (tries < CONTENT_TRIES) {
    db.prepare('UPDATE alert_state SET value = ? WHERE key = ?').run(JSON.stringify({ ...stored, aside: { tries, next: nextTry(tries) } }), ref);
    if (tries === 1) console.error(`Webhook „${hook.name}“: ${status}, lehnt eine Meldung ab, die nächsten gehen weiter: ${entry.payload.title}`);
    return;
  }
  db.prepare('DELETE FROM alert_state WHERE key = ?').run(ref);
  droppedAdd(db, hookLane(hook.id), status);
  console.error(`Webhook „${hook.name}“: Meldung nach ${tries} Versuchen verworfen, der Empfänger lehnt ihren Inhalt ab (${status}): ${entry.payload.title}`);
}

/** The webhook is deleted or starts over: its pause and its note go. @param {any} db @param {number} id */
export function hookForget(db, id) {
  paceReset(db, hookLane(id));
  droppedClear(db, hookLane(id));
}

/**
 * The webhook was changed or tested by hand: pause and note go, what waits aside is tried again from the start.
 * @param {any} db database
 * @param {number} id webhook
 */
export function hookFresh(db, id) {
  hookForget(db, id);
  const fresh = db.prepare('UPDATE alert_state SET value = ? WHERE key = ?');
  for (const { ref, aside, ...entry } of hooksWaiting(db)) if (entry.hook === id && aside) fresh.run(JSON.stringify(entry), ref);
}

/**
 * The sending side of the queue: per webhook one message after the other, and once a minute a look at what is due.
 * @param {{ db: any, post: (hook: any, payload: any, note?: { waitMs?: number }) => Promise<string>, featureOn: () => boolean }} deps
 *   post: one request, result „ok …“ on success; note.waitMs = the receiver asked to wait
 * @returns {{ send: (hook: any, entry: WaitingHook) => Promise<void>, flush: () => Promise<void>, recovered: (id: number) => Promise<unknown> }}
 */
export function createHookSender({ db, post, featureOn }) {
  /** Rows on their way, so that no message goes out twice at once. @type {Set<string>} */
  const sending = new Set();
  /** The run of each webhook that is busy; its value is the message that did not arrive. @type {Map<number, Promise<string|null>>} */
  const running = new Map();
  /**
   * One attempt for one waiting message; it leaves the queue only after a success.
   * @param {any} hook webhook row
   * @param {WaitingHook} entry
   * @returns {Promise<boolean>} false if the webhook does not take messages at the moment
   */
  async function attempt(hook, entry) {
    if (sending.has(entry.ref)) return false;
    sending.add(entry.ref);
    try { return await deliver(hook, entry); } catch (e) { console.error(`Webhook „${hook.name}“:`, errorText(e)); return false; } finally {
      sending.delete(entry.ref);
    }
  }
  /** The request and what follows from its answer. @param {any} hook @param {WaitingHook} entry @returns {Promise<boolean>} as attempt */
  async function deliver(hook, entry) {
    const note = { waitMs: 0 };
    const status = await post(hook, entry.payload, note);
    if (status.startsWith('ok')) { hookDelivered(db, entry); paceReset(db, hookLane(hook.id)); return true; }
    // the receiver answers, it only does not want this one: the webhook works
    if (contentRefused(status)) { paceReset(db, hookLane(hook.id)); setAside(db, hook, entry, status); return true; }
    if (paceFailed(db, hookLane(hook.id), status, note.waitMs)) console.error(`Webhook „${hook.name}“: ${status}, wird noch einmal versucht`);
    return false;
  }
  /** Oldest message of a webhook that may be sent now. @param {number} id */
  const oldest = (id) => hooksWaiting(db).find((e) => e.hook === id && !sending.has(e.ref) && (!e.aside || isDue(e.aside.next)));
  /** The webhook, if it may be called. @param {number} id */
  const callable = (id) => featureOn() ? db.prepare('SELECT * FROM webhooks WHERE id = ? AND active = 1').get(id) : undefined;
  /**
   * The next message of a webhook, then the one after it. The run ends in the same step that finds nothing to do: a message that comes
   * in right after that starts a new run instead of joining one that is over.
   * @param {number} id
   * @returns {Promise<string|null>} the one that did not arrive
   */
  async function sendNext(id) {
    const hook = callable(id), entry = oldest(id);
    if (!hook || !entry) return ended(id, null);
    if (!entry.payload.safety && !hookWants(hook, entry.payload.event)) { hookUnwanted(db, entry); return sendNext(id); }
    return await attempt(hook, entry) ? sendNext(id) : ended(id, entry.ref);
  }
  /** The run of a webhook is over. @param {number} id @param {string|null} stuck @returns {string|null} */
  function ended(id, stuck) {
    running.delete(id);
    return stuck;
  }
  /** Start the run of a webhook, or join the one that is busy. @param {number} id @returns {Promise<string|null>} */
  function drain(id) {
    const busy = running.get(id);
    if (busy) return busy;
    if (!callable(id) || !oldest(id)) return Promise.resolve(null);
    if (paceHeld(db, hookLane(id))) return Promise.resolve('held'); // Retry-After
    // starts in the next step: the run is noted before it can end
    const run = Promise.resolve().then(() => sendNext(id)).catch((e) => { running.delete(id); throw e; });
    running.set(id, run);
    return run;
  }
  /**
   * A new message: try the webhook now. An urgent one does not wait behind an older one that does not arrive.
   * @param {any} hook webhook row
   * @param {WaitingHook} entry
   * @returns {Promise<void>}
   */
  async function send(hook, entry) {
    const stuck = await drain(hook.id);
    if (entry.urgent && stuck && stuck !== entry.ref && hooksWaiting(db).some((e) => e.ref === entry.ref) && await attempt(hook, entry)) await drain(hook.id);
  }
  /** The receiver answered again (test message): send what waits. @param {number} id */
  const recovered = async (id) => { hookFresh(db, id); return drain(id); };
  /** Drop what is too old or belongs to a deleted webhook, then send what is due. @returns {Promise<void>} */
  async function flush() {
    const due = new Set();
    for (const entry of hooksWaiting(db)) {
      const hook = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(entry.hook);
      if (!hook) { db.prepare('DELETE FROM alert_state WHERE key = ?').run(entry.ref); paceReset(db, hookLane(entry.hook)); continue; }
      if (hookExpired(db, entry)) console.error(`Webhook „${hook.name}“: Meldung verworfen, Versand ging nie: ${entry.payload.title}`);
      else if (paceDue(db, hookLane(hook.id))) due.add(hook.id);
    }
    await Promise.all([...due].map(drain));
  }
  setInterval(() => flush().catch((e) => console.error('Webhook (erneut senden):', errorText(e))), RETRY_INTERVAL_MS).unref();
  return { send, flush, recovered };
}
