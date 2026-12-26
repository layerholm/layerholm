// Wishes for the app (internal port, M3): GET /sync/wish, POST /sync/state, GET /sync/reconcile. Entry point: createWishSync({ db, nowSec }).
// The app is authoritative: /sync/state sets state and parts, raises rev and sets app_rev to the new rev; the workshop's message is idempotent via
// (ref, app_msg_id). One call is one transaction. Everything is checked strictly; unknown fields and unknown states are an error.
import { inTransaction } from './helpers.js';
import { RequestError } from './sync.js';
import { PICKUP_FIELDS, pickupInput, pickupSame, pickupNew } from './wish-pickup.js';
import { jsonOr, newestTime } from './wish-data.js';
import { colorsField, LIMITS, messagesText, partsField, refForm, textField, purposeField } from './wish-input.js';
import { STATES } from './wish-states.js';

const PAGE_MAX = 500;
const PARTS_MAX = 1000;
/**
 * Fields of a workshop message; kind comes only with a change of material/color or a question after acceptance. written_at and after_id place the message
 * in the history (see placeOf). An older gateway rejects unknown fields, so the app sends again without them.
 */
const MESSAGE_FIELDS = ['text', 'app_msg_id', 'kind', 'written_at', 'after_id'];
const MESSAGE_KIND_CHANGE = 'change';
/** art of a question of the workshop after the acceptance: the guest sees "Antwort erwartet" until he answers (an info message carries no art) */
export const MESSAGE_KIND_QUESTION = 'question';
export const MESSAGE_KINDS = [MESSAGE_KIND_CHANGE, MESSAGE_KIND_QUESTION];
const STATE_FIELDS = ['ref', 'state', 'parts_done', 'parts_total', 'message', 'expected_rev', 'edition', 'reject_reason', 'parts', ...PICKUP_FIELDS];
/** Fields of the app's edition (f11-5, D12): how the wish looks in the workshop after acceptance */
const VERSION_FIELDS = ['title', 'link', 'material', 'quantity', 'colors', 'note', 'purpose', 'wanted_by'];
const DATE_FORM = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DATE_LENGTH = 10;
/** States in which a wish is not yet "ready for pickup": then there is no time for it either. */
const BEFORE_READY_FOR_PICKUP = ['received', 'query', 'accepted', 'finished'];

/** @typedef {{ text: string, app_msg_id: number, kind?: string, written_at?: number, after_id?: number }} WorkshopMessage */

/**
 * Whole number from 0 to "max" from a field of the app (not given = undefined).
 * @param {unknown} v
 * @param {string} name
 * @param {number} max
 * @returns {number|undefined}
 * @throws {RequestError} 400
 */
function integerField(v, name, max) {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > max) throw new RequestError(400, `Feld ${name} ungültig.`);
  return v;
}

/**
 * Check the workshop message: text (at most 1000 characters, cleaned) and app_msg_id (whole number from 1); optional kind "change" (change of
 * material/color) or "question" (question after acceptance), written_at (seconds on the clock of the gateway) and after_id (message number).
 * @param {unknown} n
 * @returns {WorkshopMessage|undefined}
 * @throws {RequestError} 400
 */
function messageField(n) {
  if (n === undefined) return undefined;
  const o = /** @type {Record<string, unknown>} */ (n);
  if (!n || typeof n !== 'object' || Array.isArray(n) || Object.keys(o).some((k) => !MESSAGE_FIELDS.includes(k))) throw new RequestError(400, 'Feld nachricht ungültig.');
  if (o.kind !== undefined && !MESSAGE_KINDS.includes(/** @type {string} */ (o.kind))) throw new RequestError(400, 'Feld nachricht.art ungültig.');
  const id = integerField(o.app_msg_id, 'app_msg_id', Number.MAX_SAFE_INTEGER);
  if (!id) throw new RequestError(400, 'Feld app_msg_id ungültig (ganze Zahl ab 1).');
  return { text: messagesText(o.text), app_msg_id: id, ...(o.kind === undefined ? {} : { kind: /** @type {string} */ (o.kind) }),
    written_at: integerField(o.written_at, 'written_at', Number.MAX_SAFE_INTEGER), after_id: integerField(o.after_id, 'after_id', Number.MAX_SAFE_INTEGER) };
}

/**
 * Desired date of the edition: empty or a real date YYYY-MM-DD (the app leads, so no check against today).
 * @param {unknown} v
 * @returns {string|null}
 * @throws {RequestError} 400
 */
function versionDate(v) {
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !DATE_FORM.test(v)
    || new Date(`${v}T00:00:00Z`).toISOString().slice(0, DATE_LENGTH) !== v) throw new RequestError(400, 'Feld edition.wanted_by ungültig.');
  return v;
}

/**
 * Check the app's edition (title, link, material, quantity, plus optional colors, note, purpose, desired date): same limits as for the guest's input.
 * A missing optional field stays untouched in the gateway (older app); null or empty deletes the value.
 * @param {unknown} f
 * @returns {{ title: string, link: string|null, material: string|null, quantity: number, colors?: Array<{ name: string, hex: string|null }>, note?: string|null,
 *   purpose?: string|null, wanted_by?: string|null }|undefined}
 * @throws {RequestError} 400
 */
function versionField(f) {
  if (f === undefined) return undefined;
  const o = /** @type {Record<string, unknown>} */ (f);
  if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(o).some((k) => !VERSION_FIELDS.includes(k))) throw new RequestError(400, 'Feld edition ungültig.');
  const count = o.quantity;
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > LIMITS.quantity) throw new RequestError(400, 'Feld edition.quantity ungültig.');
  const base = { title: /** @type {string} */ (textField(o.title, 'Titel', LIMITS.title, { required: true })), link: textField(o.link, 'Link', LIMITS.link),
    material: textField(o.material, 'Material', LIMITS.material), quantity: count };
  return { ...base, ...('colors' in o ? { colors: colorsField(o.colors) } : {}),
    ...('note' in o ? { note: textField(o.note, 'Notiz', LIMITS.note, { multiline: true }) } : {}),
    ...('purpose' in o ? { purpose: purposeField(o.purpose) } : {}), ...('wanted_by' in o ? { wanted_by: versionDate(o.wanted_by) } : {}) };
}

/**
 * Check a request to /sync/state.
 * @param {unknown} b
 * @returns {{ ref: string, state?: string, parts_done?: number, parts_total?: number, message?: WorkshopMessage, expected_rev?: number,
 *   pickup: Record<string, string|null>, edition?: ReturnType<typeof versionField>, reason?: string|null, parts?: ReturnType<typeof partsField> }}
 * @throws {RequestError} 400
 */
function stateInput(b) {
  const o = /** @type {Record<string, unknown>} */ (b);
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(o).some((k) => !STATE_FIELDS.includes(k))) throw new RequestError(400, 'Ungültige Anfrage.');
  if (!refForm(o.ref)) throw new RequestError(400, 'Feld ref ungültig.');
  if (o.state !== undefined && (typeof o.state !== 'string' || !STATES.includes(o.state))) throw new RequestError(400, 'Feld state ungültig.');
  const p = { ref: /** @type {string} */ (o.ref), state: /** @type {string|undefined} */ (o.state), parts_done: integerField(o.parts_done, 'parts_done', PARTS_MAX),
    parts_total: integerField(o.parts_total, 'parts_total', PARTS_MAX), message: messageField(o.message),
    expected_rev: integerField(o.expected_rev, 'expected_rev', Number.MAX_SAFE_INTEGER), pickup: pickupInput(o), edition: versionField(o.edition),
    reason: o.reject_reason === undefined ? undefined : textField(o.reject_reason, 'Grund', LIMITS.reject_reason, { multiline: true }), parts: partsField(o.parts) };
  const nothing = [p.state, p.parts_done, p.parts_total, p.message, p.edition, p.reason, p.parts].every((v) => v === undefined) && !Object.keys(p.pickup).length;
  if (nothing) throw new RequestError(400, 'Nichts zu ändern angegeben.');
  return p;
}

/**
 * Read the number from the query (ref); if it is missing or has the wrong form, the answer is 400.
 * @param {URL} url
 * @param {string} name
 * @param {boolean} emptyOk empty or missing allowed (then '')
 * @returns {string}
 * @throws {RequestError} 400
 */
function refParam(url, name, emptyOk) {
  const raw = url.searchParams.get(name) || '';
  if (!raw && emptyOk) return '';
  if (!refForm(raw)) throw new RequestError(400, `Wert für „${name}“ ungültig.`);
  return raw;
}

/**
 * Page size from the query: whole number from 1 to 500, default 500.
 * @param {URL} url
 * @returns {number}
 * @throws {RequestError} 400
 */
function limitParam(url) {
  const raw = url.searchParams.get('limit');
  if (raw === null) return PAGE_MAX;
  if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1 || Number(raw) > PAGE_MAX) throw new RequestError(400, 'Ungültiger Wert für „limit“ (1 bis 500).');
  return Number(raw);
}

/**
 * Time under which a workshop message enters the history: when it was written in the app. Never in the future, and never before what the app knew
 * then (the guest message after_id and everything older, plus earlier workshop messages). Without written_at (an older app): now.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {WorkshopMessage} n
 * @param {number} now Seconds
 * @returns {number}
 */
function placeOf(db, ref, n, now) {
  const written = n.written_at;
  if (written === undefined) return newestTime(db, ref, now);
  const known = db.prepare('SELECT MAX(created_at) AS t FROM messages WHERE wish_ref = ? AND (id <= ? OR app_msg_id < ?)').get(ref, n.after_id ?? 0, n.app_msg_id);
  return Math.max(Number(known?.t ?? 0), Math.min(written, now));
}

/**
 * Store the workshop message; the same app_msg_id takes effect only once.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {WorkshopMessage|undefined} n
 * @param {number} now Seconds
 * @returns {boolean} true if the message was new
 */
function workshopMessage(db, ref, n, now) {
  if (!n) return false;
  return Number(db.prepare("INSERT OR IGNORE INTO messages (wish_ref, sender, text, created_at, app_msg_id, kind) VALUES (?, 'workshop', ?, ?, ?, ?)")
    .run(ref, n.text, placeOf(db, ref, n, now), n.app_msg_id, n.kind ?? null).changes) > 0;
}

/**
 * Does the row already match the app's edition (without an edition: yes)?
 * @param {Record<string, any>} w
 * @param {ReturnType<typeof versionField>} f
 * @returns {boolean}
 */
function versionSame(w, f) {
  return !f || (w.title === f.title && (w.link ?? null) === f.link && (w.material ?? null) === f.material && Number(w.quantity) === f.quantity
    && (f.colors === undefined || w.colors === JSON.stringify(f.colors)) && (f.note === undefined || (w.note ?? null) === f.note)
    && (f.purpose === undefined || (w.purpose ?? null) === f.purpose) && (f.wanted_by === undefined || (w.wish_until ?? null) === f.wanted_by));
}

/**
 * New state of a wish from the row and the app's request, including whether anything changes.
 * @param {Record<string, any>} w Row from wishes
 * @param {ReturnType<typeof stateInput>} p
 * @returns {{ state: string, done: number, total: number, pickup: Record<string, string|null>, reason: string|null,
 *   edition?: ReturnType<typeof versionField>, parts?: string|null, same: boolean, unchanged: boolean }}
 * @throws {RequestError} 400
 */
function newState(w, p) {
  const state = p.state ?? String(w.state);
  // the reason belongs to the state 'abgelehnt': any other state drops it, a request without the field keeps the stored one
  const reason = state === 'rejected' ? (p.reason === undefined ? (w.reject_reason ?? null) : p.reason) : null;
  const fresh = { state, done: p.parts_done ?? Number(w.parts_done), total: p.parts_total ?? Number(w.parts_total),
    pickup: pickupNew(w, p.pickup), edition: p.edition, reason,
    // the list as stored text; undefined = not given (kept), null = dropped
    parts: p.parts === undefined ? undefined : p.parts === null ? null : JSON.stringify(p.parts) };
  if (fresh.done > fresh.total) throw new RequestError(400, 'parts_done darf nicht größer sein als parts_total.');
  const numbersSame = fresh.done === Number(w.parts_done) && fresh.total === Number(w.parts_total);
  const unchanged = fresh.state === w.state && numbersSame && pickupSame(w, fresh.pickup) && versionSame(w, fresh.edition) && reason === (w.reject_reason ?? null)
    && (fresh.parts === undefined || fresh.parts === (w.parts ?? null));
  return { ...fresh, same: !p.message && unchanged, unchanged };
}

/**
 * Time "ready for pickup" after a state: set anew when switching to ready for pickup, cleared before pickup, otherwise unchanged.
 * @param {Record<string, any>} w
 * @param {string} state
 * @param {number} now Seconds
 * @returns {number|null}
 */
function readyForPickupAt(w, state, now) {
  if (state === 'ready_for_pickup') return w.state === 'ready_for_pickup' && w.ready_at ? Number(w.ready_at) : now;
  return BEFORE_READY_FOR_PICKUP.includes(state) ? null : (w.ready_at ? Number(w.ready_at) : null);
}

/**
 * Write state, parts and pickup into the row (rev and app_rev equal: from the app).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} ref
 * @param {ReturnType<typeof newState>} n
 * @param {number} rev
 * @param {number} now Seconds
 * @param {number|null} readyAt Time "ready for pickup"
 * @returns {void}
 */
function writeState(db, ref, n, rev, now, readyAt) {
  const a = n.pickup;
  db.prepare(`UPDATE wishes SET state = ?, parts_done = ?, parts_total = ?, pickup_note = ?, ready_at = ?, appointment_day = ?, appointment_time = ?, appointment_by = ?,
    appointment_state = ?, reject_reason = ?, rev = ?, app_rev = ?, updated_at = ? WHERE ref = ?`)
    .run(n.state, n.done, n.total, a.pickup_hint, readyAt, a.appointment_day, a.appointment_time,
    a.appointment_by, a.appointment_state, n.reason, rev, rev, now, ref);
  if (n.parts !== undefined) db.prepare('UPDATE wishes SET parts = ? WHERE ref = ?').run(n.parts, ref);
  const f = n.edition;
  if (!f) return;
  db.prepare('UPDATE wishes SET title = ?, link = ?, material = ?, quantity = ? WHERE ref = ?').run(f.title, f.link, f.material, f.quantity, ref);
  if (f.colors !== undefined) db.prepare('UPDATE wishes SET colors = ? WHERE ref = ?').run(JSON.stringify(f.colors), ref);
  if (f.note !== undefined) db.prepare('UPDATE wishes SET note = ? WHERE ref = ?').run(f.note, ref);
  if (f.purpose !== undefined) db.prepare('UPDATE wishes SET purpose = ? WHERE ref = ?').run(f.purpose, ref);
  if (f.wanted_by !== undefined) db.prepare('UPDATE wishes SET wish_until = ? WHERE ref = ?').run(f.wanted_by, ref);
}

/**
 * Wishes for the app.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number, files?: (ref: string) => object[], images?: (ref: string) => object[] }} ctx
 *   files: file list of a wish (lib/file-sync.js), images: photos of a wish (lib/images.js)
 * @returns {{ read: (url: URL) => object, state: (body: unknown) => { ok: boolean, rev: number }, reconcile: (url: URL) => object }}
 */
export function createWishSync({ db, nowSec, files = () => [], images = () => [] }) {
  return {
    /** A wish with all fields and the whole history (also times and the app's numbers); unknown gives 404. */
    read(url) {
      const ref = refParam(url, 'ref', false);
      const w = db.prepare(`SELECT w.*, k.ext_id, k.name, (SELECT 1 FROM workshop_wishes ww WHERE ww.wish_ref = w.ref) AS workshop_entered
        FROM wishes w JOIN accounts k ON k.id = w.account_id WHERE w.ref = ?`).get(ref);
      if (!w) throw new RequestError(404, 'Wunsch unbekannt.');
      const messages = db.prepare('SELECT id, sender, text, created_at, app_msg_id FROM messages WHERE wish_ref = ? ORDER BY created_at, id').all(ref);
      return { wish: { ref: w.ref, account_id: w.account_id, ext_id: w.ext_id, name: w.name, title: w.title, link: w.link, colors: jsonOr(w.colors, []), material: w.material,
        quantity: Number(w.quantity), note: w.note, purpose: w.purpose, catalog_answers: jsonOr(w.catalog_answers, null), suggestion: jsonOr(w.proposal, null),
        catalog_version: w.catalog_version, wanted_by: w.wish_until, state: w.state, rev: Number(w.rev), app_rev: Number(w.app_rev), parts_done: Number(w.parts_done),
        parts_total: Number(w.parts_total), pickup_hint: w.pickup_note, appointment_day: w.appointment_day, appointment_time: w.appointment_time, appointment_by: w.appointment_by,
        appointment_state: w.appointment_state, ...(w.workshop_entered ? { entered_by_workshop: true } : {}) }, messages, files: files(ref), images: images(ref) };
    },

    /** Set state, parts, pickup and workshop message; if nothing changes (a repeat), rev stays. */
    state(body) {
      const p = stateInput(body);
      return inTransaction(db, () => {
        const w = db.prepare('SELECT * FROM wishes WHERE ref = ?').get(p.ref);
        if (!w) throw new RequestError(404, 'Wunsch unbekannt.');
        const fresh = newState(w, p);
        // optimistic lock: if the guest changed something since the last pickup (for example withdrew), the app does not overwrite it
        // (a repeat of the app's own state is answered; but with a change of the guest on top its number would pass as seen, and the change were lost)
        const guestOnTop = Number(w.rev) > Number(w.app_rev);
        if ((!fresh.same || guestOnTop) && (p.expected_rev ?? Number(w.rev)) !== Number(w.rev)) throw new RequestError(409, 'Der Wunsch hat sich inzwischen geändert.');
        const now = nowSec();
        const message = workshopMessage(db, p.ref, p.message, now);
        if (!message && fresh.unchanged) return { ok: true, rev: Number(w.rev) };
        const rev = Number(w.rev) + 1;
        writeState(db, p.ref, fresh, rev, now, readyForPickupAt(w, fresh.state, now));
        return { ok: true, rev };
      });
    },

    /** List of all wishes with numbers and states only (no text), ordered by number, in pages; "more" says whether another page follows. */
    reconcile(url) {
      const since = refParam(url, 'since_ref', true);
      const limit = limitParam(url);
      const lines = db.prepare(`SELECT w.ref, w.account_id, k.ext_id, w.rev, w.app_rev, w.state AS state, w.parts_done, w.parts_total,
        COALESCE((SELECT MAX(n.id) FROM messages n WHERE n.wish_ref = w.ref AND n.sender = 'guest'), 0) AS guest_messages,
        COALESCE((SELECT MAX(n.app_msg_id) FROM messages n WHERE n.wish_ref = w.ref), 0) AS workshop_messages_app,
        (SELECT 1 FROM workshop_wishes ww WHERE ww.wish_ref = w.ref) AS workshop_entered
        FROM wishes w JOIN accounts k ON k.id = w.account_id WHERE w.ref > ? ORDER BY w.ref LIMIT ?`).all(since, limit + 1);
      return { wishes: lines.slice(0, limit).map(({ workshop_entered: entered, ...z }) => ({ ...z, ...(entered ? { entered_by_workshop: true } : {}),
        rev: Number(z.rev), app_rev: Number(z.app_rev), parts_done: Number(z.parts_done),
        parts_total: Number(z.parts_total), guest_messages: Number(z.guest_messages), workshop_messages_app: Number(z.workshop_messages_app) })),
      more: lines.length > limit };
    },
  };
}
