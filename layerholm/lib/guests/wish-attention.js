// Which wishes wait for the workshop: one rule for the red number in the menu and the tile on the dashboard
// (public/print-wishes.js wishCounts says the same for the request page).

/** New, changed and not seen, withdrawn or changed too late and not seen, or a guest message nobody has read */
const WAITS = `status = 'new' OR (status = 'changed' AND COALESCE(seen, 0) = 0) OR (guest_hint IN ('withdrawn', 'late') AND COALESCE(seen, 0) = 0)
  OR EXISTS (SELECT 1 FROM wish_messages m WHERE m.wish_id = wishes.id AND m.sender = 'guest' AND m.id > COALESCE(wishes.workshop_read_until, 0))`;
/** The guest proposed a pickup date and nobody has answered it (feature "guest_gateway_pickup") */
const PROPOSAL = "status = 'printed' AND appointment_by = 'guest' AND appointment_state = 'proposed'";

/**
 * Only the admin may confirm a proposed pickup date (lib/gateway/gateway-pickup-routes.js): a number must not ask for what the reader cannot do.
 * @param {{ role?: string }|null} [me] reader; none = the owner (status page, Home Assistant)
 * @returns {boolean}
 */
export const decidesPickup = (me) => !me || me.role === 'admin';

/** The pickup columns come with the first contact to the gateway; before that nobody can have proposed a date. @param {import('../core/types.js').Db} db */
const pickupKnown = (db) => db.prepare('PRAGMA table_info(wishes)').all().some((c) => c.name === 'appointment_state');

/**
 * How many wishes wait for the workshop?
 * @param {import('../core/types.js').Db} db
 * @param {boolean} pickupOn feature "guest_gateway_pickup" is on and the reader may decide a proposal
 * @returns {number}
 */
export function wishesWaiting(db, pickupOn) {
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM wishes WHERE ${WAITS}${pickupOn && pickupKnown(db) ? ` OR (${PROPOSAL})` : ''}`).get()?.n ?? 0);
}

/**
 * The wishes counted by wishesWaiting, each with what the list "Wartet auf dich" says about it.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} pickupOn as for wishesWaiting
 * @returns {Record<string, any>[]} id, title, status, seen, guest_hint, created_at, updated_at, proposal, unread, unread_id, unread_at
 */
export function waitingWishes(db, pickupOn) {
  const proposal = pickupOn && pickupKnown(db) ? PROPOSAL : '0';
  const unread = "SELECT %s FROM wish_messages m WHERE m.wish_id = wishes.id AND m.sender = 'guest' AND m.id > COALESCE(wishes.workshop_read_until, 0)";
  return db.prepare(`SELECT id, title, status, seen, guest_hint, created_at, updated_at, (${proposal}) AS proposal,
    (${unread.replace('%s', 'COUNT(*)')}) AS unread, (${unread.replace('%s', 'MAX(m.id)')}) AS unread_id, (${unread.replace('%s', 'MIN(m.created_at)')}) AS unread_at
    FROM wishes WHERE ${WAITS} OR (${proposal})`).all();
}

/**
 * Projects whose wish the guest has withdrawn: the workshop goes on seeing it there (nothing is deleted by itself).
 * @param {import('../core/types.js').Db} db
 * @returns {Set<number>}
 */
export function withdrawnProjects(db) {
  try {
    const rows = db.prepare("SELECT project_id FROM wishes WHERE status = 'withdrawn' AND guest_hint = 'withdrawn' AND project_id IS NOT NULL").all();
    return new Set(rows.map((r) => Number(r.project_id)));
  } catch { return new Set(); /* partial database without wishes */ }
}
