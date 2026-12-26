// Take over wishes from the guest gateway into the app (M3): new wish, change by the guest, withdrawal, guest messages. Belongs to lib/gateway/gateway-wishes.js.
// The input is an already validated wish (lib/gateway/gateway-wish-form.js checkWish). Entry point: createWishImport({ db, notify, log }) -> { adopt, wishByRef }.
import { nowIso } from '../core/input-values.js';
import { isRealDate } from '../util/util.js';
import { addDays } from '../util/time-units.js';
import { zonedNow } from '../util/local-time.js';
import { MAX_APPOINTMENT_DAYS } from '../guests/wish-appointment.js';
import { messageSave, FROM_GUEST, FROM_WORKSHOP } from '../guests/wish-history.js';
import { purposeOut } from '../inventory/material-help.js';
import { colorsToApp } from './gateway-wish-form.js';
import { pickupAdopt } from './gateway-pickup.js';
import { MS_PER_DAY } from './gateway-time.js';
import { MS_PER_SECOND } from '../util/time-units.js';

/** @typedef {ReturnType<typeof import('./gateway-wish-form.js').checkWish>} CheckedWish */

/** States in which the guest may still change their wish (like lib/guests/wish-guest.js GUEST_OPEN) */
const OPEN = ['new', 'changed', 'query'];
const WITHDRAWN_TEXT = 'Ich ziehe meinen Wunsch zurück. Bitte nicht weiter daran arbeiten.';
/** Wish fields with a simple comparison, in which a too-late change by the guest stands out: app column, gateway field, name for the guest */
const GUEST_FIELDS = [['title', 'title', 'Titel'], ['link', 'link', 'Link'], ['material', 'material', 'Material'], ['qty', 'quantity', 'Anzahl']];

/** New wishes per guest and 24 hours and open wishes per guest that the app accepts from the gateway: twice what the gateway itself allows (10 and 30), a11b-2 */
const NEW_PER_DAY = 20;
const OPEN_MAX = 60;
/** States in which a wish is no longer open */
const DONE = ['collected', 'rejected', 'withdrawn', 'printed'];

/**
  * Place of a guest message in the history, which is sorted by time: when the guest wrote it, not when the app fetched it. The time of the gateway is
  * converted to the app's clock; it is never later than now and never before a workshop message that stands above it in the gateway.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {CheckedWish['messages'][number]} message the guest's message
 * @param {{ all: CheckedWish['messages'], offset: number }} from history of the gateway in its order, and the seconds its clock is ahead
 * @returns {string} ISO time
 */
function writtenAt(db, wishId, message, { all, offset }) {
  const now = nowIso(), wrote = message.at ? new Date((message.at - offset) * MS_PER_SECOND).toISOString() : now;
  const own = db.prepare("SELECT created_at AS t FROM wish_messages WHERE id = ? AND wish_id = ? AND sender = 'workshop'");
  const above = all.slice(0, all.indexOf(message)).filter((n) => n.sender === 'workshop' && n.appId).map((n) => String(own.get(n.appId, wishId)?.t ?? ''));
  return above.reduce((last, t) => (t > last ? t : last), wrote < now ? wrote : now);
}

/**
  * Is one of the new guest messages the first one that reached the gateway after the workshop's latest question? A message the guest wrote before
  * the question arrived is no answer, wherever it stands in the history.
 * @param {import('../core/types.js').Db} db
 * @param {CheckedWish['messages']} all history of the gateway
 * @param {number} taken highest guest message number the app already has
 * @returns {boolean}
 */
function answersQuestion(db, all, taken) {
  let question = 0;
  try {
    const asks = db.prepare("SELECT 1 FROM wish_messages WHERE id = ? AND kind = 'question'");
    question = Math.max(0, ...all.filter((n) => n.sender === 'workshop' && n.appId && asks.get(n.appId)).map((n) => n.id));
  } catch { return false; /* partial database without the column: no questions of this kind */ }
  const replies = all.filter((n) => n.sender === 'guest' && n.id > question).map((n) => n.id);
  return question > 0 && replies.length > 0 && Math.min(...replies) > taken;
}

/**
  * Does the guest already have so many wishes from the gateway that the app accepts no more? The gateway keeps to its own limits; a taken-over gateway does not.
 * @param {import('../core/types.js').Db} db
 * @param {number} userId
 * @returns {string|null} reason or null
 */
export function wishLimitViolated(db, userId) {
  const since = new Date(Date.now() - MS_PER_DAY).toISOString();
  const fresh = Number(db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE user_id = ? AND gateway_ref IS NOT NULL AND created_at > ?').get(userId, since)?.n);
  if (fresh >= NEW_PER_DAY) return `mehr als ${NEW_PER_DAY} neue Wünsche in 24 Stunden`;
  const pendingCount = Number(db.prepare(`SELECT COUNT(*) AS n FROM wishes WHERE user_id = ? AND gateway_ref IS NOT NULL
    AND status NOT IN (${DONE.map(() => '?').join(', ')})`).get(userId, ...DONE)?.n);
  return pendingCount >= OPEN_MAX ? `mehr als ${OPEN_MAX} offene Wünsche` : null;
}

/** Wish date of the guest, if it is a real date YYYY-MM-DD no further ahead than the app allows. @param {CheckedWish} w @returns {string|null} */
const wishUntilFrom = (w) => (isRealDate(w.wantedBy || '') && w.wantedBy <= addDays(zonedNow().ymd, MAX_APPOINTMENT_DAYS) ? w.wantedBy : null);

/** App note from the guest's note and advice (this is how it is written on create and update). @param {CheckedWish} w @returns {string|null} */
const noteFrom = (w) => [w.note, w.advice].filter(Boolean).join('\n') || null;

/**
  * Names of all fields in which the guest says something different from what is in the app (f2-2: every field they can change).
 * @param {Record<string, any>} old wish of the app
 * @param {CheckedWish} w
 * @returns {string[]}
 */
function deviatingFields(old, w) {
  const w2 = /** @type {Record<string, any>} */ (w);
  const f = colorsToApp(w.colors);
  const other = GUEST_FIELDS.filter(([column, field]) => String(old[column] ?? '') !== String(w2[field] ?? '')).map(([, , name]) => name);
  if (String(old.color ?? '') !== String(f.color ?? '') || String(old.color_hex ?? '').toLowerCase() !== String(f.color_hex ?? '').toLowerCase()
    || String(old.more_colors ?? '') !== String(f.more_colors ?? '')) other.push('Farben');
  if (String(old.note ?? '') !== String(noteFrom(w) ?? '')) other.push('Notiz');
  if (String(old.purpose ?? '') !== String(purposeOut(w.purpose) ?? '')) other.push('Zweck');
  if (String(old.wanted_by ?? '') !== String(wishUntilFrom(w) ?? '')) other.push('Wunschtermin');
  return other;
}

/**
  * Taking over wishes from the gateway.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {(kind: 'new'|'answer'|'message'|'changed'|'withdrawn'|'withdrawn_new'|'appointment'|'appointment_conflict', wishId: number) => void} deps.notify
 * @param {(m: string) => void} deps.log
 * @param {() => boolean} [deps.pickupOn] function "guest_gateway_pickup" (M8): take over the guest's appointment
 * @param {() => number} [deps.clockOffset] seconds the clock of the gateway is ahead of the app's
 * @returns {{ adopt: (w: CheckedWish) => void, wishByRef: (ref: string) => any }}
 */
export function createWishImport({ db, notify, log, pickupOn: pickupAn = () => false, clockOffset = () => 0 }) {
  /** Wish of the app for this gateway number. */
  const wishFor = (/** @type {string} */ ref) => db.prepare('SELECT * FROM wishes WHERE gateway_ref = ?').get(ref);
  /**
    * Create a new wish from the gateway; if the guest does not belong to a guest account of the app, it is reported and skipped (the reconciliation fetches it later).
   * @param {CheckedWish} w
    * @returns {number|null} number of the wish in the app
   */
  function create(w) {
    const u = db.prepare("SELECT id, name FROM users WHERE id = ? AND role = 'guest'").get(w.extId);
    if (!u) { log(`Gast-Pforte: Wunsch ${w.ref} gehört zu keinem Gast-Konto der App (Nummer ${w.extId}), bitte den Gast über „Gäste“ einladen`); return null; }
    const limit = wishLimitViolated(db, u.id);
    if (limit) {
      log(`Gast-Pforte: Wunsch ${w.ref} nicht übernommen (Gast ${w.extId}: ${limit}). Die Pforte hält diese Grenzen selbst ein, das sieht nach einer fehlerhaften Pforte aus`);
      return null;
    }
    // D11: the workshop determines the state, not the gateway; a new wish is always "new", even with a restored gateway.
    // The one exception is the guest's own withdrawal: it may have happened before the app saw the wish at all.
    const gone = w.state === 'withdrawn';
    const f = colorsToApp(w.colors);
    const t = nowIso();
    const note = [w.note, w.advice].filter(Boolean).join('\n') || null;
    const id = Number(db.prepare(`INSERT INTO wishes (user_id, user_name, link, title, color, color_hex, material, qty, note, purpose, more_colors, status, created_at, updated_at,
      wanted_by, gateway_ref, gateway_rev, gateway_guest_msg_until, entered_by_workshop, guest_hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
      .run(u.id, u.name, w.link, w.title, f.color, f.color_hex, w.material, w.quantity, note, purposeOut(w.purpose), f.more_colors, gone ? 'withdrawn' : 'new', t, t,
        wishUntilFrom(w), w.ref, w.rev, w.enteredByWorkshop ? 1 : 0, gone ? 'withdrawn' : null).lastInsertRowid);
    if (!gone) notify('new', id);
    return id;
  }
  /**
    * Update the guest's fields (only while the wish is still open) and mark it as "changed".
   * @param {Record<string, any>} old
   * @param {CheckedWish} w
   * @returns {void}
   */
  function fieldsUpdate(old, w) {
    if (!OPEN.includes(old.status)) { tooLate(old, w); return; }
    const f = colorsToApp(w.colors);
    const note = [w.note, w.advice].filter(Boolean).join('\n') || null;
    db.prepare(`UPDATE wishes SET title = ?, link = ?, color = ?, color_hex = ?, material = ?, qty = ?, note = ?, purpose = ?, more_colors = ?, wanted_by = ?, status = 'changed',
      guest_hint = CASE WHEN guest_hint IN ('answer', 'both') THEN 'both' ELSE 'changed' END, seen = 0, updated_at = ? WHERE id = ?`)
      .run(w.title, w.link, f.color, f.color_hex, w.material, w.quantity, note, purposeOut(w.purpose), f.more_colors, wishUntilFrom(w), nowIso(), old.id);
    notify('changed', old.id);
  }
  /**
    * The guest changed a wish that is already accepted or further along (f11-5): the workshop's version applies, the guest learns it in the history (without retrying their text).
   * @param {Record<string, any>} old
   * @param {CheckedWish} w
   * @returns {void}
   */
  function tooLate(old, w) {
    if (old.status === 'withdrawn') return;
    const other = deviatingFields(old, w);
    if (!other.length) return;
    messageSave(db, old.id, FROM_WORKSHOP,
      `Deine Änderung (${other.join(', ')}) kam zu spät: der Wunsch ist schon angenommen und gilt so, wie er in der Werkstatt steht. `
      + 'Schreib uns hier, wenn etwas anders sein soll.');
    // D12: the admin sees it on the wish (flag "spaet"; another notice or "Gesehen" takes precedence and clears it like the others)
    db.prepare("UPDATE wishes SET guest_hint = 'late', seen = 0 WHERE id = ? AND guest_hint IS NULL").run(old.id);
  }
  /**
    * Withdrawn in the gateway: so is the wish. After acceptance a sentence from the guest is in the history, as with withdrawal in the app.
   * @param {Record<string, any>} old
   * @returns {void}
   */
  function withdrawn(old) {
    if (old.status === 'withdrawn') return;
    if (old.status === 'accepted') messageSave(db, old.id, FROM_GUEST, WITHDRAWN_TEXT);
    db.prepare("UPDATE wishes SET status = 'withdrawn', guest_hint = 'withdrawn', seen = 0, updated_at = ? WHERE id = ?").run(nowIso(), old.id);
    notify(OPEN.includes(old.status) ? 'withdrawn_new' : 'withdrawn', old.id);
  }
  /**
    * New messages from the guest into the history. The state stays: only changed fields, photos or files make a wish "changed" (the admin sees the
    * message as unread and gets the notice).
   * @param {Record<string, any>} old
   * @param {CheckedWish} w
   * @param {boolean} [still] true on the first import: the wish is new anyway, no "changed" state and no second notification
   * @returns {void}
   */
  function messagesAdopt(old, w, still = false, asked = false) {
    const fresh = w.messages.filter((n) => n.sender === 'guest' && n.id > old.gateway_guest_msg_until && n.text);
    if (!fresh.length) return;
    const answers = asked || answersQuestion(db, w.messages, old.gateway_guest_msg_until);
    const from = { all: w.messages, offset: clockOffset() };
    for (const n of fresh) {
      const id = messageSave(db, old.id, FROM_GUEST, n.text, writtenAt(db, old.id, n, from));
      try { db.prepare('UPDATE wish_messages SET gateway_id = ? WHERE id = ?').run(n.id, id); } catch { /* partial database without the column: no link to photos */ }
    }
    if (still) { db.prepare('UPDATE wishes SET gateway_guest_msg_until = ? WHERE id = ?').run(Math.max(...fresh.map((n) => n.id)), old.id); return; }
    // in a new wish nothing was asked, so there is nothing to call an answer; the unread message counts there
    db.prepare(`UPDATE wishes SET gateway_guest_msg_until = ?,
      guest_hint = CASE WHEN status = 'new' OR guest_hint = 'withdrawn' THEN guest_hint WHEN guest_hint IN ('changed', 'both') THEN 'both' ELSE 'answer' END,
      seen = 0, updated_at = ? WHERE id = ?`).run(Math.max(...fresh.map((n) => n.id)), nowIso(), old.id);
    notify(answers ? 'answer' : 'message', old.id);
  }
  /**
    * Change by the guest to a wish that is not withdrawn: update the fields and, with the function "guest_gateway_pickup", the pickup appointment.
   * @param {Record<string, any>} old
   * @param {CheckedWish} w
   * @returns {void}
   */
  function guestChange(old, w) {
    fieldsUpdate(old, w);
    const r = pickupAn() ? pickupAdopt(db, old, w.pickup) : false;
    if (r) notify(r === 'conflict' ? 'appointment_conflict' : 'appointment', old.id);
  }
  /**
    * Take over a validated gateway wish: create or update (only if the gateway has a newer change by the guest), guest messages into the history.
   * @param {CheckedWish} w
   * @returns {void}
   */
  function adopt(w) {
    const old = wishFor(w.ref);
    if (!old) {
      const id = create(w);
      const fresh = id ? db.prepare('SELECT * FROM wishes WHERE id = ?').get(id) : null;
      if (fresh) messagesAdopt(fresh, w, true);
      return;
    }
    if (w.enteredByWorkshop && !Number(old.entered_by_workshop)) db.prepare('UPDATE wishes SET entered_by_workshop = 1 WHERE id = ?').run(old.id);
    // New is only what the guest changed: rev also rises with every app state, then app_rev equals rev (nothing unseen)
    if (w.rev > Number(old.gateway_rev) && w.rev > w.appRev) {
      if (w.state === 'withdrawn') withdrawn(old);
      else guestChange(old, w);
    }
    if (w.rev !== Number(old.gateway_rev)) db.prepare('UPDATE wishes SET gateway_rev = ? WHERE id = ?').run(w.rev, old.id);
    messagesAdopt(wishFor(w.ref) || old, w, false, old.status === 'query'); // the change above may already have moved it on
  }
  return { adopt, wishByRef: wishFor };
}
