// A decision of the workshop counts for the wish as the window showed it. Every card carries a mark of that state (wish.seen_mark); the request that
// decides sends it back. If the wish says something else by now (the guest changed it, wrote, or another window acted), nothing is changed (409).
// A request without a mark (a page loaded before the update, a script) is judged by the status alone, as before.
// Entry: cardState (wishMark, guestAccess), createSeenCheck.
import crypto from 'node:crypto';
import { partsMark } from './wish-material.js';
import { partsLoad } from './wish-parts.js';

/** What the card shows of a wish and a decision rests on */
const SHOWN = ['status', 'title', 'link', 'color', 'color_hex', 'material', 'qty', 'note', 'purpose', 'more_colors', 'wanted_by', 'file_name', 'file_size'];
const MARK_LENGTH = 16;
const MS_PER_SEC = 1000;
export const SEEN_CHANGED = 'Der Wunsch hat sich inzwischen geändert. Nichts wurde geändert. Lies den neuen Stand und entscheide dann.';

/** Is the table there? A partial database or an older file may lack it. @param {import('../core/types.js').Db} db @param {string} name @returns {boolean} */
const hasTable = (db, name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

/**
 * Mark of the state of a wish: its shown fields, the newest guest message and the number of photos.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish row
 * @returns {string}
 */
export function wishMark(db, wish) {
  const message = hasTable(db, 'wish_messages') ? db.prepare("SELECT MAX(id) AS n FROM wish_messages WHERE wish_id = ? AND sender = 'guest'").get(wish.id) : null;
  const photos = hasTable(db, 'wish_images') ? db.prepare('SELECT COUNT(*) AS n FROM wish_images WHERE wish_id = ?').get(wish.id) : null;
  const shown = [...SHOWN.map((k) => wish[k] ?? null), Number(message?.n) || 0, Number(photos?.n) || 0];
  return crypto.createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, MARK_LENGTH);
}

/**
 * Why the guest of a wish cannot read anything right now.
 * @param {import('../core/types.js').Db} db
 * @param {number|null} userId
 * @returns {'blocked'|'expired'|null}
 */
export function guestAccess(db, userId) {
  if (!userId || !hasTable(db, 'gateway_guests')) return null;
  const guest = db.prepare('SELECT status, expires_at, permanent FROM gateway_guests WHERE user_id = ?').get(userId);
  if (!guest) return null;
  if (guest.status === 'blocked') return 'blocked';
  return !guest.permanent && guest.expires_at && Number(guest.expires_at) * MS_PER_SEC <= Date.now() ? 'expired' : null;
}

/**
 * What a card carries about the state it shows and about its guest.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish row
 * @returns {{ seen_mark: string, parts_mark: string, guest_access: 'blocked'|'expired'|null }}
 */
export const cardState = (db, wish) => ({ seen_mark: wishMark(db, wish), parts_mark: partsMark(partsLoad(db, wish)), guest_access: guestAccess(db, wish.user_id) });

/**
 * Check of the mark before a decision. For a wish from the gateway the app first fetches the guest's newest state, so a change that is
 * still on its way counts too.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, wishById: (id: number) => any,
 *   refresh?: (ref: string) => Promise<void> }} deps
 * @returns {(id: number, body: Record<string, any>) => Promise<Record<string, any>>} returns the body if the decision may go on
 */
export function createSeenCheck({ db, HttpError, wishById, refresh = async () => {} }) {
  return async (id, body) => {
    const mark = body?.seen_mark;
    if (mark === undefined) return body;
    const ref = wishById(id)?.gateway_ref;
    if (ref) await refresh(String(ref));
    const wish = wishById(id);
    // another status has its own, more telling refusal (checkState)
    if (!wish || (body.from && body.from !== wish.status)) return body;
    if (mark !== wishMark(db, wish)) throw new HttpError(409, SEEN_CHANGED);
    return body;
  };
}
