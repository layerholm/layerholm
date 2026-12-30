// Rebuild of the gateway from the app (M7, concept 7.4): hand back accounts from the capsules and wishes with their history. Entry:
// createRebuild({ db, nowSec }) → { rebuildAccounts, wishes } (internal port, POST /sync/rebuild-accounts and /sync/rebuild-wishes, signed by the app only).
// The app is the truth (concept 7.1): it creates accounts only if they do not exist yet; wishes are created only once (by ref).
// Every row is checked on its own: an unusable one is listed with the reason in "rejected" and does not stop the others. No events to the app arise
// (it knows everything already). Files do not move; they stay in the app.
import { SECRET_FORM } from './totp.js';
import { inTransaction, newId } from './helpers.js';
import { smallName } from './accounts.js';
import { RequestError } from './sync.js';
import { refForm, wishFields, messagesText } from './wish-input.js';
import { STATES } from './wish-states.js';
import { MESSAGE_KINDS } from './wish-sync.js';

/** Maximum number of accounts and wishes per request (the body must not grow arbitrarily large) */
export const ACCOUNTS_PER_REQUEST = 100;
export const WISHES_PER_REQUEST = 20;
const MESSAGES_PER_WISH = 200;
const NAME_MAX = 60;
const INT_MAX = 4102444800;
const HASH_FORM = /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/;
const CODE_FORM = /^[0-9a-f]{64}$/;
const CODES_MAX = 32;
const PARTS_MAX = 1000;
const ACCOUNT_FIELDS = ['ext_id', 'name', 'pass_hash', 'password_strong', 'totp_secret', 'totp_last', 'recovery_hashes', 'status', 'expires_at', 'permanent'];
const WISH_FIELDS = ['app_id', 'ref', 'ext_id', 'title', 'link', 'colors', 'material', 'quantity', 'note', 'purpose', 'wanted_by', 'state', 'parts_done', 'parts_total',
  'created_at', 'messages'];
const MESSAGE_FIELDS = ['sender', 'text', 'created_at', 'app_msg_id', 'kind'];
/** States that exist in the gateway (without "partial", which is only a display) */
const STATE_ALLOWED = new Set(STATES);

/** A row is unusable: short reason for the report, the row is skipped. */
class Rejected extends Error {}

/**
 * Integer in range (or null if allowed).
 * @param {unknown} v
 * @param {string} name
 * @param {number} min
 * @param {number} max
 * @param {boolean} [nullAllowed]
 * @returns {number|null}
 * @throws {Rejected}
 */
function ganz(v, name, min, max, nullAllowed = false) {
  if (v === null && nullAllowed) return null;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new Rejected(`Feld ${name} ungültig`);
  return v;
}

/**
 * Only known fields: an unknown one is an error (the form is part of the protocol).
 * @param {unknown} o
 * @param {string[]} fields
 * @param {string} what
 * @returns {Record<string, any>}
 * @throws {Rejected}
 */
function checkedObject(o, fields, what) {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some((k) => !fields.includes(k))) throw new Rejected(`${what} ungültig (Form)`);
  return /** @type {Record<string, any>} */ (o);
}

/**
 * Check an account from the app.
 * @param {unknown} raw
 * @returns {{ ext_id: number, name: string, pass_hash: string, password_strong: number, totp_secret: string|null, totp_last: number|null, recovery: string,
 *   status: string, expires_at: number|null, permanent: number }}
 * @throws {Rejected}
 */
function checkAccount(raw) {
  const k = checkedObject(raw, ACCOUNT_FIELDS, 'Konto');
  const extId = /** @type {number} */ (ganz(k.ext_id, 'ext_id', 1, Number.MAX_SAFE_INTEGER));
  if (typeof k.name !== 'string' || !k.name.trim() || k.name.length > NAME_MAX || /\p{Cc}/u.test(k.name)) throw new Rejected('Feld name ungültig');
  if (typeof k.pass_hash !== 'string' || !HASH_FORM.test(k.pass_hash)) throw new Rejected('Feld pass_hash ungültig');
  if (k.totp_secret !== null && (typeof k.totp_secret !== 'string' || !SECRET_FORM.test(k.totp_secret))) throw new Rejected('Feld totp_secret ungültig');
  if (k.status !== 'active' && k.status !== 'blocked') throw new Rejected('Feld status ungültig');
  if (!Array.isArray(k.recovery_hashes) || k.recovery_hashes.length > CODES_MAX || !k.recovery_hashes.every((c) => typeof c === 'string' && CODE_FORM.test(c))) {
    throw new Rejected('Feld recovery_hashes ungültig');
  }
  return { ext_id: extId, name: k.name.trim(), pass_hash: k.pass_hash, password_strong: ganz(k.password_strong, 'password_strong', 0, 1) ?? 0, totp_secret: k.totp_secret,
    totp_last: ganz(k.totp_last, 'totp_last', 0, INT_MAX, true), recovery: JSON.stringify(k.recovery_hashes), status: k.status,
    expires_at: ganz(k.expires_at, 'expires_at', 0, INT_MAX, true), permanent: ganz(k.permanent, 'permanent', 0, 1) ?? 0 };
}

/**
 * Check the messages of a wish.
 * @param {unknown} list
 * @returns {Array<{ sender: 'guest'|'workshop', text: string, created_at: number, app_msg_id: number|null, kind: string|null }>}
 * @throws {Rejected}
 */
function checkMessages(list) {
  if (!Array.isArray(list) || list.length > MESSAGES_PER_WISH) throw new Rejected('Feld nachrichten ungültig');
  return list.map((raw) => {
    const n = checkedObject(raw, MESSAGE_FIELDS, 'Nachricht');
    if (n.sender !== 'guest' && n.sender !== 'workshop') throw new Rejected('Nachricht: Feld von ungültig');
    let text;
    try { text = messagesText(n.text); } catch (e) { throw new Rejected(`Nachricht: ${e instanceof Error ? e.message : 'Text ungültig'}`); }
    if (n.kind !== undefined && (n.sender !== 'workshop' || !MESSAGE_KINDS.includes(n.kind))) throw new Rejected('Nachricht: Feld art ungültig');
    const appId = n.sender === 'workshop' ? ganz(n.app_msg_id, 'app_msg_id', 1, Number.MAX_SAFE_INTEGER) : null;
    const created = /** @type {number} */ (ganz(n.created_at, 'created_at', 0, INT_MAX));
    return { sender: n.sender, text, created_at: created, app_msg_id: appId, kind: n.kind ?? null };
  });
}

/**
 * Check a wish from the app: the fields of the guest form go through the same strict check as a wish from the guest.
 * @param {unknown} raw
 * @param {number} now seconds
 * @returns {{ app_id: number, ref: string, ext_id: number, f: ReturnType<typeof wishFields>, state: string, parts_done: number, parts_total: number,
 *   created_at: number, messages: ReturnType<typeof checkMessages> }}
 * @throws {Rejected}
 */
function checkWish(raw, now) {
  const w = checkedObject(raw, WISH_FIELDS, 'Wunsch');
  if (!refForm(w.ref)) throw new Rejected('Feld ref ungültig');
  if (typeof w.state !== 'string' || !STATE_ALLOWED.has(w.state)) throw new Rejected('Feld stand ungültig');
  const partsTotal = /** @type {number} */ (ganz(w.parts_total, 'parts_total', 0, PARTS_MAX));
  const partsDone = /** @type {number} */ (ganz(w.parts_done, 'parts_done', 0, PARTS_MAX));
  if (partsDone > partsTotal) throw new Rejected('parts_done größer als parts_total');
  let f;
  try {
    f = wishFields({ title: w.title, link: w.link, colors: w.colors, material: w.material, quantity: w.quantity, note: w.note, purpose: w.purpose, wanted_by: w.wanted_by }, now);
  } catch (e) { throw new Rejected(e instanceof Error ? e.message : 'Wunsch ungültig'); }
  return { app_id: /** @type {number} */ (ganz(w.app_id, 'app_id', 1, Number.MAX_SAFE_INTEGER)), ref: w.ref,
    ext_id: /** @type {number} */ (ganz(w.ext_id, 'ext_id', 1, Number.MAX_SAFE_INTEGER)), f, state: w.state, parts_done: partsDone, parts_total: partsTotal,
    created_at: /** @type {number} */ (ganz(w.created_at, 'created_at', 0, INT_MAX)), messages: checkMessages(w.messages) };
}

/**
 * Get the list from the body: an object with exactly this field, a list with 1 to max entries.
 * @param {unknown} body
 * @param {string} field
 * @param {number} max
 * @returns {unknown[]}
 * @throws {RequestError} 400
 */
function listField(body, field, max) {
  const o = /** @type {Record<string, unknown>} */ (body);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(o).length !== 1 || !Array.isArray(o[field]) || o[field].length < 1 || o[field].length > max) {
    throw new RequestError(400, `Ungültige Anfrage (Feld ${field}: Liste mit 1 bis ${max} Einträgen).`);
  }
  return /** @type {unknown[]} */ (o[field]);
}

/**
 * Insert a wish with its messages (rev 1, led by the app: app_rev equal to rev, so that the app does not read it as a change by the guest).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} accountId
 * @param {ReturnType<typeof checkWish>} w
 * @returns {void}
 */
function wishInsert(db, accountId, w) {
  const f = w.f;
  db.prepare(`INSERT INTO wishes (ref, account_id, title, link, colors, material, quantity, note, purpose, wish_until, state, rev, app_rev, parts_done, parts_total,
    created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`).run(w.ref, accountId, f.title, f.link, JSON.stringify(f.colors), f.material, f.quantity,
    f.note, f.purpose, f.wanted_by, w.state, w.parts_done, w.parts_total, w.created_at, w.created_at);
  const message = db.prepare('INSERT OR IGNORE INTO messages (wish_ref, sender, text, created_at, app_msg_id, kind) VALUES (?, ?, ?, ?, ?, ?)');
  for (const n of w.messages) message.run(w.ref, n.sender, n.text, n.created_at, n.app_msg_id, n.kind);
}

/**
 * Run every row on its own: a rejected one (Rejected) is listed with the reason in the result and does not stop the others, any other error aborts.
 * @param {unknown[]} lines
 * @param {string} id Field that names the row in the result (ext_id or app_id)
 * @param {(row: unknown) => void} doIt
 * @returns {Array<Record<string, unknown>>}
 */
function perLine(lines, id, doIt) {
  /** @type {Array<Record<string, unknown>>} */
  const rejected = [];
  for (const raw of lines) {
    try { doIt(raw); } catch (e) { rejected.push(reject(e, raw, id)); }
  }
  return rejected;
}

/**
 * Entry for a rejected row; an error that is not a rejection is thrown on.
 * @param {unknown} e
 * @param {unknown} raw
 * @param {string} id
 * @returns {Record<string, unknown>}
 */
function reject(e, raw, id) {
  if (!(e instanceof Rejected)) throw e;
  return { [id]: raw && typeof raw === 'object' ? /** @type {any} */ (raw)[id] ?? null : null, reason: e.message };
}

/**
 * Rebuild for the app.
 * @param {{ db: import('node:sqlite').DatabaseSync, nowSec: () => number }} ctx
 * @returns {{ rebuildAccounts: (body: unknown) => { created: number, present: number, rejected: Array<{ ext_id: unknown, reason: string }> },
 *   wishes: (body: unknown) => { created: number, present: number, result: Array<{ app_id: number, ref: string, rev: number, guest_messages_until: number }>,
 *   rejected: Array<{ app_id: unknown, reason: string }> } }}
 */
export function createRebuild({ db, nowSec }) {
  /**
   * Create an account if the ext_id does not exist yet; an existing one stays untouched (the gateway may have newer passwords than the app's capsule).
   * @returns {'created'|'present'}
   */
  const account = (/** @type {ReturnType<typeof checkAccount>} */ k, /** @type {number} */ now) => {
    const small = smallName(k.name);
    const sameName = db.prepare('SELECT id, ext_id FROM accounts WHERE name_lower = ?').get(small);
    const present = db.prepare('SELECT id, pass_hash, status FROM accounts WHERE ext_id = ?').get(k.ext_id);
    if (sameName && (!present || sameName.id !== present.id)) throw new Rejected('Der Name ist im Gast-Zugang schon vergeben');
    if (present) return 'present';
    db.prepare(`INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, strong_password, totp_secret, totp_last, recovery_hashes, status, expires_at, permanent, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(newId(), k.ext_id, k.name, small, k.pass_hash, k.password_strong, k.totp_secret, k.totp_last, k.recovery,
      k.status, k.expires_at, k.permanent, now);
    return 'created';
  };

  /** Create a wish if the number does not exist yet (otherwise unchanged); returns number, rev and highest guest message. */
  const wish = (/** @type {ReturnType<typeof checkWish>} */ w) => {
    const k = db.prepare('SELECT id FROM accounts WHERE ext_id = ?').get(w.ext_id);
    if (!k) throw new Rejected('Das Konto zum Wunsch fehlt im Gast-Zugang');
    const known = db.prepare('SELECT account_id, rev FROM wishes WHERE ref = ?').get(w.ref);
    if (known && known.account_id !== k.id) throw new Rejected('Die Nummer gehört im Gast-Zugang zu einem anderen Konto');
    const fresh = !known;
    if (fresh) {
      wishInsert(db, String(k.id), w);
      // adopted messages count as read (the guest knows them from the app; otherwise every wish would show "new")
      db.prepare('UPDATE wishes SET guest_read_until = COALESCE((SELECT MAX(id) FROM messages WHERE wish_ref = ?), 0) WHERE ref = ?').run(w.ref, w.ref);
    }
    const z = db.prepare(`SELECT rev, COALESCE((SELECT MAX(id) FROM messages WHERE wish_ref = ? AND sender = 'guest'), 0) AS read_until
      FROM wishes WHERE ref = ?`).get(w.ref, w.ref);
    return { is_new: fresh, app_id: w.app_id, ref: w.ref, rev: Number(z?.rev), guest_messages_until: Number(z?.read_until) };
  };

  return {
    /**
     * Restore accounts from the app's capsules after the gateway was lost (M7): only accounts that do not exist yet; existing ones stay as they are.
     * The app does not send accounts that are on its deletion list.
     */
    rebuildAccounts(body) {
      const answer = { created: 0, present: 0, rejected: /** @type {Array<{ ext_id: unknown, reason: string }>} */ ([]) };
      answer.rejected = /** @type {any} */ (perLine(listField(body, 'accounts', ACCOUNTS_PER_REQUEST), 'ext_id', (raw) => {
        const kind = inTransaction(db, () => account(checkAccount(raw), nowSec()));
        answer[kind === 'created' ? 'created' : 'present'] += 1;
      }));
      return answer;
    },

    /** Take over wishes with history (one transaction per wish; a wish that already exists stays unchanged). */
    wishes(body) {
      const answer = { created: 0, present: 0, result: /** @type {Array<{ app_id: number, ref: string, rev: number, guest_messages_until: number }>} */ ([]),
        rejected: /** @type {Array<{ app_id: unknown, reason: string }>} */ ([]) };
      answer.rejected = /** @type {any} */ (perLine(listField(body, 'wishes', WISHES_PER_REQUEST), 'app_id', (raw) => {
        const w = checkWish(raw, nowSec());
        const r = inTransaction(db, () => wish(w));
        answer[r.is_new ? 'created' : 'present'] += 1;
        answer.result.push({ app_id: r.app_id, ref: r.ref, rev: r.rev, guest_messages_until: r.guest_messages_until });
      }));
      return answer;
    },
  };
}
