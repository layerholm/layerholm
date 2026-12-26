// Guest messages on their wishes (M3): write and mark as read. The workshop's messages arrive via /sync/state (wish-sync.js).
// Entry point: createMessages({ db, nowSec }). Rules as before in the app: in "received" and "query" always; after acceptance only as a reply
// (the last message is from the workshop) or once per 24 hours on their own; never when finished. Plus volume limits against flooding.
import { inTransaction } from './helpers.js';
import { RequestError } from './sync.js';
import { getOwn, newestTime, wishEvent } from './wish-data.js';
import { imageIdsField, messagesText } from './wish-input.js';
import { FINISHED, mayGuestWrite } from './wish-states.js';
import { DAY_SEC } from './time.js';

/** A guest writes at most this many messages per 24 hours (all wishes together) and this many in total per wish. */
const PER_DAY_MAX = 30;
const PER_WISH_MAX = 100;

/** Text of a message that has only photos (the app and the history need a text). */
const PHOTO_ONLY_TEXT = '(Foto)';

/**
 * Message from the request body: an object with the field "text" and, if photos are attached, "images" (a photo alone is enough without text).
 * @param {unknown} body
 * @returns {{ text: string, images: string[] }}
 * @throws {RequestError} 400
 */
function messageOut(body) {
  const b = /** @type {Record<string, unknown>} */ (body);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(b).some((k) => k !== 'text' && k !== 'images')) throw new RequestError(400, 'Ungültige Anfrage.');
  const images = imageIdsField(b.images);
  const photoOnly = images.length > 0 && (b.text === undefined || b.text === null || b.text === '');
  return { text: photoOnly ? PHOTO_ONLY_TEXT : messagesText(b.text), images };
}

/**
 * Volume limit: too many messages per day or per wish give 429.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {string} ref
 * @param {number} now Seconds
 * @returns {void}
 * @throws {RequestError} 429
 */
function checkQuantity(db, accountId, ref, now) {
  const today = db.prepare(`SELECT COUNT(*) AS n FROM messages n JOIN wishes w ON w.ref = n.wish_ref
    WHERE w.account_id = ? AND n.sender = 'guest' AND n.created_at > ?`).get(accountId, now - DAY_SEC);
  const total = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE wish_ref = ?').get(ref);
  if (Number(today?.n) >= PER_DAY_MAX || Number(total?.n) >= PER_WISH_MAX) {
    throw new RequestError(429, 'Du hast sehr viele Nachrichten geschrieben. Warte ab, bis die Werkstatt antwortet.');
  }
}

/** The same message again within this time is the same send (double tap, a repeated request). */
const REPEAT_SEC = 10;

/**
 * Id of the wish's last message if the guest just sent exactly this one (same text, same photos), else 0.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {{ text: string, images: string[] }} message
 * @param {number} now Seconds
 * @returns {number}
 */
function repeatOf(db, ref, { text, images }, now) {
  const last = db.prepare('SELECT id, sender, text, created_at FROM messages WHERE wish_ref = ? ORDER BY id DESC LIMIT 1').get(ref);
  if (!last || last.sender !== 'guest' || last.text !== text || now - Number(last.created_at) >= REPEAT_SEC) return 0;
  const sent = db.prepare('SELECT id FROM guest_images WHERE message_id = ?').all(last.id).map((row) => String(row.id));
  return sent.length === images.length && images.every((id) => sent.includes(id)) ? Number(last.id) : 0;
}

/**
 * Messages of the guest.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number,
 *   images?: { attach: (accountId: string, ref: string, ids: string[], messageId: number|null) => number } }} ctx
 * @returns {{ post: (account: any, ref: unknown, body: unknown) => { id: number }, markRead: (account: any, ref: unknown) => { ok: boolean } }}
 */
export function createMessages({ db, nowSec, images = { attach: () => 0 } }) {
  return {
    /** Store the guest's message (event message_new); forbidden gives 409, too many give 429. */
    post(account, ref, body) {
      const { text, images: imageIds } = messageOut(body);
      return inTransaction(db, () => {
        const w = getOwn(db, account.kid, ref);
        const now = nowSec();
        const repeated = repeatOf(db, String(w.ref), { text, images: imageIds }, now);
        if (repeated) return { id: repeated };
        const last = w.last_by ? { sender: String(w.last_by), time: Number(w.last_time) } : null;
        if (!mayGuestWrite(w.state, last, now)) {
          throw new RequestError(409, FINISHED.includes(w.state) ? 'Dieser Wunsch ist abgeschlossen. Du kannst nichts mehr schreiben.'
            : 'Du kannst einmal am Tag schreiben. Antwortet die Werkstatt, geht es sofort wieder.');
        }
        checkQuantity(db, account.kid, w.ref, now);
        const insert = db.prepare("INSERT INTO messages (wish_ref, sender, text, created_at) VALUES (?, 'guest', ?, ?)");
        const id = Number(insert.run(w.ref, text, newestTime(db, String(w.ref), now)).lastInsertRowid);
        images.attach(account.kid, String(w.ref), imageIds, id);
        wishEvent(db, 'message_new', account.kid, w.ref, { message_row_id: id }, now);
        return { id };
      });
    },

    /** Mark all previous messages of the wish as read (the state never jumps back). */
    markRead(account, ref) {
      const w = getOwn(db, account.kid, ref);
      db.prepare(
        'UPDATE wishes SET guest_read_until = MAX(guest_read_until, (SELECT COALESCE(MAX(id), 0) FROM messages WHERE wish_ref = ?)) WHERE ref = ?').run(w.ref, w.ref);
      return { ok: true };
    },
  };
}
