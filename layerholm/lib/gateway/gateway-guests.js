// Manage guests in the app (function "guest_gateway", admin only): invite, link, account list with lock, release, extend, permanent, delete.
// Guests exist only through the gateway (M9). Each guest has a shadow account in the app (role 'guest', no usable password, can never sign in; ext_id of the gateway = users.id)
// and a row in gateway_guests. Locking, extending and deleting always go through this file; the gateway keeps the secrets (concept 7.2): deleting goes to the gateway first,
// locking with a queue (lib/gateway/gateway-lock.js).
// Entry: createGatewayGuests({ db, HttpError, send, readBody, featOn, getSettings, gateway, guestRemove }) → { handle, accountEvent, catchUpBlocks, catchUpEmergency }.
//   Routes (admin only, lib/auth/auth.js ADMIN_ALWAYS): GET gateway/status, GET|POST gateway/guests, PUT|DELETE gateway/guests/<userId>, POST gateway/guests/<userId>/link,
//   GET|PUT gateway/access (outside access, lib/gateway/gateway-access.js), GET|POST gateway/emergency (emergency lock, lib/gateway/gateway-emergency.js)
import crypto from 'node:crypto';
import { createGuestActions } from './gateway-guest-actions.js';
import { createGatewayEmergency } from './gateway-emergency.js';
import { createGatewayLock } from './gateway-lock.js';
import { VERSIONS_TEXT } from './gateway-client.js';
import { hashPassword } from '../../shared/password-hash.js';
import { nowIso, readText } from '../core/input-values.js';
import { oldNamesOf, guestPageOf } from './gateway-legacy.js';
import { mustExist } from '../http/http-error.js';
import { TAG_SEC } from './gateway-time.js';
import { createGatewayAccess } from './gateway-access.js';
import { logLineOut } from './gateway-names.js';
import { createGuestRenewal } from './gateway-guest-renew.js';
import { createGuestReset } from './gateway-guest-reset.js';
import { createWishForGuest } from './gateway-wish-for-guest.js';
import { brokenAddress, schemeMissing, schemeMissingText } from '../util/util.js';
import { userByName } from '../util/name-key.js';
import { createTurns } from './gateway-state-check.js';

const MS_PER_SEC = 1000;
const NAME_MAX = 64;
const LINK_DAYS_DEFAULT = 7;
const LINK_DAYS_MAX = 30;
const ACCOUNT_DAYS_DEFAULT = 30;
const ACCOUNT_DAYS_MAX = 730;
/** Reply while a guest has no account yet (not redeemed or not yet fetched; f3, np) */
const STILL_NO_ACCOUNT = 'Es gibt noch kein Konto: Die Einladung ist noch nicht angenommen oder wird gerade erst übernommen (das dauert bis zu 20 Sekunden). '
  + 'Versuche es gleich noch einmal. Eine nicht angenommene Einladung kannst du nur löschen.';

/** This many entries of the deletion log (default) */
const LOG_DEFAULT = 100;
/** Upper limit of the deletion log (equal to LOG_MAX in gateway-deletion-flow.js) */
const LOG_ALL = 500;

/**
 * How many entries of the deletion log the route returns: with ?all=1 (or the old query parameter, see aliases-p2.tsv) all up to the upper limit,
 * otherwise the last 100.
 * @param {string} [url] request address
 * @returns {number}
 */
export function logCount(url) {
  const params = new URL(url || '/', 'http://x').searchParams;
  return ['all', ...oldNamesOf('field', 'all')].some((name) => params.get(name) === '1') ? LOG_ALL : LOG_DEFAULT;
}

/** Upper limit for an expiry time in seconds (year 2100) that the gateway reports */
const FLOW_MAX = 4102444800;
const NAME_FORM = /^[\p{L}\p{N} ._-]{2,32}$/u;
const RANDOM_BYTES = 24;
const GUESTS_MAX = 500;
const ADDRESS_FORM = /^https?:\/\/[^\s/?#]+$/i;

/**
 * Now in seconds (times of the gateway are seconds).
 * @returns {number}
 */
const nowSec = () => Math.floor(Date.now() / MS_PER_SEC);

/**
 * Whole days from 1 to max; without a value the default, anything else is an error (never silently a different term).
 * @param {unknown} value
 * @param {number} defaults
 * @param {number} max
 * @param {string} what name for the error message
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {number}
 */
function days(value, defaults, max, what, HttpError) {
  const n = value === undefined || value === null || value === '' ? defaults : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `${what}: ganze Tage von 1 bis ${max}`);
  return n;
}

/**
 * State of a guest for display: invited (account not yet created), active, blocked or expired.
 * @param {{ status: string, expires_at: number|null, permanent: number }} z
 * @param {number} now seconds
 * @returns {'invited'|'active'|'blocked'|'expired'|'deletion_pending'}
 */
export function guestState(z, now) {
  if (z.status === 'deleting') return 'deletion_pending';
  if (z.status === 'invited') return 'invited';
  if (z.status === 'blocked') return 'blocked';
  return !z.permanent && z.expires_at !== null && Number(z.expires_at) <= now ? 'expired' : 'active';
}

/**
 * Address under which guests reach the gateway (setting gateway_guest_address): only protocol, host and port, without path; otherwise error 400.
 * @param {unknown} value
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {string} [stored] Address stored so far
 * @returns {string} empty = not entered
 */
export function guestAddress(value, HttpError, stored = '') {
  const a = String(value ?? '').trim().replace(/\/+$/, '');
  if (schemeMissing(a)) throw new HttpError(400, schemeMissingText('Adresse des Gast-Zugangs für Gäste', 'https://gast.example.de'));
  if (a && !ADDRESS_FORM.test(a)) throw new HttpError(400, 'Adresse des Gast-Zugangs für Gäste: nur http(s)://Rechner oder http(s)://Rechner:Port, ohne Pfad');
  if (brokenAddress(a, stored)) throw new HttpError(400, 'Adresse des Gast-Zugangs für Gäste ungültig (Beispiel: https://gast.example.de)');
  return a;
}

/**
 * Create the table of the gateway guests (one row per guest user that belongs to the gateway).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function tableCreate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', invitation_until INTEGER NOT NULL,
    expires_at INTEGER, permanent INTEGER NOT NULL DEFAULT 0, account_id TEXT, account_created_at TEXT NOT NULL, token_hash TEXT,
    account_days INTEGER)`);
  // token_hash (M7): the hash of the invitation link (never the link itself), so that a gateway rebuild can return open invitations with the same link
  // account_days (f11-1, D13): duration of the account in days; it counts from redeeming, not from the invitation (empty = fixed term expires_at)
}

/**
 * Row of the guest with the user's name; if the user is missing, the guest counts as nonexistent.
 * @param {import('../core/types.js').Db} db
 * @param {number} id
 * @returns {Record<string, any>|undefined}
 */
const guestLine = (db, id) => db.prepare('SELECT g.*, u.name FROM gateway_guests g JOIN users u ON u.id = g.user_id WHERE g.user_id = ?').get(id);

/**
 * Display form of a guest (without the gateway's account ID).
 * @param {Record<string, any>} g
 * @param {number} now seconds
 * @returns {Record<string, any>}
 */
const displayLine = (g, now) => ({ user_id: g.user_id, name: g.name, state: guestState(/** @type {any} */ (g), now),
  invitation_until: g.invitation_until, expires_at: g.expires_at, permanent: !!g.permanent, account_created_at: g.account_created_at });

/**
 * All guests, newest first.
 * @param {import('../core/types.js').Db} db
 * @returns {Record<string, any>[]}
 */
function guestsList(db) {
  const now = nowSec();
  const waiting = new Map(db.prepare('SELECT user_id, attempts FROM gateway_block_pending').all().map((z) => [Number(z.user_id), Number(z.attempts)]));
  return db.prepare('SELECT g.*, u.name FROM gateway_guests g JOIN users u ON u.id = g.user_id ORDER BY g.user_id DESC').all()
    .map((g) => ({ ...displayLine(g, now), block_pending: waiting.has(Number(g.user_id)), block_unsent: waiting.get(Number(g.user_id)) === 0 }));
}

/**
 * Create the app's guest user: role guest, permanent (the terms apply in the gateway), password without a value (only the gateway knows the real one).
 * @param {import('../core/types.js').Db} db
 * @param {string} name
 * @returns {number} users.id
 */
export const newGuestUser = (db, name) => Number(db.prepare("INSERT INTO users (name, pass, role, created_at, permanent) VALUES (?, ?, 'guest', ?, 1)")
  .run(name, hashPassword(crypto.randomBytes(RANDOM_BYTES).toString('hex')), nowIso()).lastInsertRowid);

/**
 * Create the row for a newly invited guest.
 * @param {import('../core/types.js').Db} db
 * @param {number} id user ID in the app
 * @param {{ linkUntil: number, expiry: number|null, permanent: boolean, accountDays: number|null }} a checked details of the invitation
 * @returns {void}
 */
function guestLineCreate(db, id, a) {
  db.prepare('INSERT INTO gateway_guests (user_id, invitation_until, expires_at, permanent, account_created_at, account_days) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, a.linkUntil, a.expiry, a.permanent ? 1 : 0, nowIso(), a.accountDays);
}

/**
 * Check the name: same form as account names of the app, free in app and gateway.
 * @param {import('../core/types.js').Db} db
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {unknown} raw
 * @returns {string}
 */
function nameRead(db, HttpError, raw) {
  const name = String(readText(raw, NAME_MAX) || '').trim();
  if (!NAME_FORM.test(name)) throw new HttpError(400, 'Name: 2–32 Zeichen (Buchstaben, Ziffern, Leerzeichen, . _ -)');
  if (userByName(db, name)) throw new HttpError(409, 'Den Namen gibt es schon. Wähl einen anderen');
  if (db.prepare('SELECT COUNT(*) AS n FROM gateway_guests').get()?.n >= GUESTS_MAX) throw new HttpError(400, `Höchstens ${GUESTS_MAX} Gäste`);
  return name;
}

/**
 * Check the details of an invitation: name, validity of the link and end of the account (or permanent).
 * @param {import('../core/types.js').Db} db
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @param {Record<string, any>} body { name, link_days?, permanent?, account_days? }
 * @param {number} now seconds
 * @returns {{ name: string, linkUntil: number, linkDays: number, permanent: boolean, expiry: number|null, accountDays: number|null }}
 */
function invitationDetailsRead(db, HttpError, body, now) {
  const name = nameRead(db, HttpError, body.name);
  const linkDays = days(body.link_days, LINK_DAYS_DEFAULT, LINK_DAYS_MAX, 'Link gültig', HttpError);
  const permanent = body.permanent === true || body.permanent === 1;
  const accountDays = permanent ? 0 : days(body.account_days, ACCOUNT_DAYS_DEFAULT, ACCOUNT_DAYS_MAX, 'Konto läuft ab nach', HttpError);
  return { name, linkDays, linkUntil: now + linkDays * TAG_SEC, permanent, expiry: permanent ? null : now + accountDays * TAG_SEC, accountDays: permanent ?
    null : accountDays };
}

/**
 * The gateway reports an account: created (invitation redeemed) or deleted. On deletion the row disappears, the app's user stays
 * (a self-deleted guest is cleaned up beforehand by lib/gateway/gateway-guest-delete.js).
 * @param {import('../core/types.js').Db} db
 * @param {{ kind: string, extId: number|null, accountId: string|null, fromGateway?: boolean, expiresAt?: number|null }} e
 * @param {(e: { kind: string, extId: number|null }) => void} [after] further receiver of the same report (access reset)
 *   fromGateway: the gateway names self-deletion or expiry as the reason (a11b-6); expiresAt: real expiry of the new account (f11-1)
 * @returns {void}
 */
export function accountMessage(db, e, after = () => {}) {
  after(e);
  if (e.extId === null || !Number.isInteger(e.extId)) return;
  if (e.kind === 'account_created') {
    // the gateway names the real expiry (counted from redeeming, f11-1); if it is missing (older gateway), the term from the invitation stays
    const ab = Number(e.expiresAt);
    const flow = Number.isSafeInteger(ab) && ab > 0 && ab < FLOW_MAX ? ab : null;
    const r = db.prepare("UPDATE gateway_guests SET status = 'active', account_id = ? WHERE user_id = ? AND status = 'invited'").run(e.accountId, e.extId);
    if (r.changes && flow) db.prepare('UPDATE gateway_guests SET expires_at = ? WHERE user_id = ?').run(flow, e.extId);
  } else if (e.kind === 'account_deleted' && e.fromGateway === true) { // without this reason the report does not count: the app deletes its accounts itself
    db.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(e.extId);
  }
}

/**
 * Self-test of the gateway for the interface (the four fields, without further internal details).
 * @param {{ permission_system: boolean|null, separation: string, checked_at: number|null, clamd: string }|null|undefined} t self-test of the connection
 * @returns {{ permission_system: boolean|null, separation: string, checked_at: number|null, clamd: string }|null} null while the gateway has reported none
 */
function selfTestOut(t) {
  if (!t) return null;
  return { permission_system: t.permission_system, separation: t.separation, checked_at: t.checked_at, clamd: t.clamd };
}

/**
 * Action name of a request: the current name, or an old name from the alias table (kind "value").
 * @param {unknown} raw
 * @returns {string}
 */
export const actionName = (raw) => {
  const name = String(raw || '');
  return ['block', 'release', 'extend', 'permanent', 'limit'].find((a) => a === name || oldNamesOf('value', a).includes(name)) ?? name;
};
/**
 * Reply to deleting when the deletion is in the queue.
 * @param {{ ok: true, pending: boolean, error?: string }} r result of the deletion queue
 * @returns {{ ok: true, pending: boolean, error?: string }}
 */
const queuedOut = (r) => ({ ok: true, pending: r.pending, ...(r.error ? { error: r.error } : {}) });

/**
 * State of the connection for the interface (without keys and paths).
 * @param {() => ({ status: () => Record<string, any> }|null)} gateway
 * @param {(k: string) => boolean} featOn
 * @param {() => Record<string, any>} getSettings
 * @returns {Record<string, any>}
 */
function linkStatus(gateway, featOn, getSettings) {
  const p = gateway();
  const s = p ? p.status() : null;
  const version = !!(s && !s.connected && String(s.lastError || '').includes(VERSIONS_TEXT));
  return { enabled: featOn('guest_gateway'), configured: !!p, connected: !!(s && s.connected), address: s ? s.address : '', last_sync: s ? s.lastSync : null,
    last_error: s ? s.lastError : '', protocol: s ? s.protocol : null, version_mismatch: version, self_test: s ? selfTestOut(s.selfTest) : null,
    gateway_files: s && typeof s.filesOn === 'boolean' ? s.filesOn : null,
    home_network_unknown: s && typeof s.homeUnknown === 'boolean' ? s.homeUnknown : null,
    guest_address: String(getSettings().gateway_guest_address || ''), guest_page: guestPageOf(s) };
}

/**
 * Mirror a change at the gateway into the app's user (see appMirror in createGatewayGuests).
 * @param {import('../core/types.js').Db} db
 * @param {{ close: (id: number, why: 'withdrawn') => void }} reset access reset
 * @param {number} id
 * @param {string} action
 * @param {string} stamp
 * @returns {void}
 */
function appMirrorRaw(db, reset, id, action, stamp) {
  if (action === 'block') {
    reset.close(id, 'withdrawn'); // the gateway ended the open reset link with the block
    db.prepare("UPDATE users SET blocked_at = COALESCE(blocked_at, ?) WHERE id = ? AND role = 'guest'").run(stamp, id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  } else if (action === 'release') db.prepare("UPDATE users SET blocked_at = NULL WHERE id = ? AND role = 'guest'").run(id);
  else if (action === 'permanent') db.prepare("UPDATE users SET permanent = 1 WHERE id = ? AND role = 'guest'").run(id);
  else {
    db.prepare(`UPDATE users SET permanent = 0, extended_at = CASE WHEN extended_at > ? THEN extended_at ELSE ? END
      WHERE id = ? AND role = 'guest'`).run(stamp, stamp, id);
  }
}

/**
 * The two ways of an action that meet a waiting lock: passing it to the gateway, and taking the lock back without the gateway.
 * @param {object} d parts of createGatewayGuests
 * @param {import('../core/types.js').Db} d.db
 * @param {import('../core/types.js').HttpErrorClass} d.HttpError
 * @param {ReturnType<typeof createGatewayLock>} d.lock
 * @param {ReturnType<typeof createGuestReset>} d.reset
 * @param {() => any} d.needGateway
 * @param {Record<string, any>} d.actions table of the guest actions
 * @param {(id: number, action: string, stamp: string) => void} d.mirror
 */
function createLockedActions({ db, HttpError, lock, reset, needGateway, actions, mirror }) {
  /** Run an action that needs the gateway; a release takes the waiting lock with it and puts it back if the gateway refuses. */
  async function passOn(/** @type {string} */ action, /** @type {Record<string, any>} */ g, /** @type {Record<string, any>} */ body, /** @type {number} */ now) {
    const p = needGateway();
    const held = action === 'release' ? lock.release(g.user_id) : undefined;
    try {
      await actions[action](p, g, body, now);
    } catch (e) {
      lock.restore(held);
      throw e;
    }
  }
  /** Take back a lock that never went out, without the gateway: the app counts the guest as active again. */
  function withdraw(/** @type {number} */ id, /** @type {number} */ now) {
    const held = lock.row(id);
    if (!held || Number(held.attempts) > 0) {
      throw new HttpError(409, 'Die App hat die Sperre schon zu senden versucht. Freigeben geht erst, wenn der Gast-Zugang antwortet');
    }
    lock.release(id);
    db.prepare("UPDATE gateway_guests SET status = 'active' WHERE user_id = ?").run(id);
    mirror(id, 'release', '');
    reset.reopen(id, Math.floor(Date.parse(held.since) / MS_PER_SEC));
    return { ...displayLine(/** @type {any} */ (guestLine(db, id)), now), block_pending: false };
  }
  return { passOn, withdraw };
}

/**
 * Switched off: only list and delete work, the data stays stored (GDPR).
 * @param {{ on: boolean, HttpError: import('../core/types.js').HttpErrorClass }} feature
 * @param {string} m method
 * @param {string|undefined} a guest number of the path
 * @param {string|undefined} sub part after the number
 */
function mustBeOn({ on, HttpError }, m, a, sub) {
  if (on || (m === 'GET' && !a) || (m === 'DELETE' && !sub)) return;
  throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
}

/**
 * Routes of one guest (/api/gateway/guests/<number>): each change takes its turn.
 * @param {{ m: string, id: number, sub: string|undefined, req: any, res: any }} r
 * @param {string} who name of the account that asks
 * @param {{ send: Function, readBody: Function, turn: ReturnType<typeof createTurns>, reset: any, renewal: any, change: Function, deleteGuest: Function }} d
 * @returns {Promise<boolean>} false = no such route
 */
async function guestRoute({ m, id, sub, req, res }, who, { send, readBody, turn, reset, renewal, change, deleteGuest }) {
  /** Run the change in its turn and answer with its result. */
  const answer = async (/** @type {number} */ code, /** @type {() => any} */ run) => { send(res, code, await turn(run)); return true; };
  // reset access (gateway-guest-reset.js)
  if (sub === 'reset-link' && reset.routes(m)) {
    const [code, result] = await turn(() => reset.route(m, id, who));
    send(res, code, result);
    return true;
  }
  if (m === 'POST' && sub === 'link') { const body = await readBody(req); return answer(201, () => renewal.renew(id, body, who)); }
  if (m === 'PUT') { const body = await readBody(req); return answer(200, () => change(id, body)); }
  if (m === 'DELETE') return answer(200, () => deleteGuest(id));
  return false;
}

/**
 * Guest accounts of the gateway in the app.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {Function} deps.send
 * @param {Function} deps.readBody
 * @param {(k: string) => boolean} deps.featOn
 * @param {() => Record<string, any>} deps.getSettings
 * @param {() => ({ connection: ReturnType<typeof import('./gateway-link.js').createGatewayLink>, status: () => Record<string, any> }|null)} deps.gateway
 *   the running connection (null while the gateway is not set up or the function is off)
 * @param {(id: number, name: string) => void} deps.guestRemove delete the app account with the guest's data (deletion list, wishes, sessions)
 * @param {(m: string) => void} [deps.log]
 * @param {() => string[]} [deps.stateRejected] wishes whose state the gateway rejected (j11-13); the number appears in the status
 * @param {ReturnType<typeof import('./gateway-deletion-flow.js').createGatewayDeletionFlow>|null} [deps.remove] deletion queue and deletion log (M7); null = old way
 * @param {() => ReturnType<typeof import('./gateway-settings.js').createSettingsSend>|null}
 *   [deps.settings] sender of the settings to the gateway (outside access)
 * @param {(ref: string, extId: number) => Promise<void>} [deps.wishFetch] fetches a wish from the gateway and takes it over (switch guest_gateway_wish_for)
 * @param {ReturnType<typeof createTurns>} [deps.turn] a change of a guest waits for a running comparison with the gateway, and the other way round
 * @returns {{ handle: (req: any, res: any, parts: string[], me?: { name?: string }|null) => Promise<boolean>,
 *   accountEvent: (e: { kind: string, extId: number|null, accountId: string|null }) => void,
 *   catchUpBlocks: () => Promise<number>, catchUpEmergency: () => Promise<void> }}
 */
export function createGatewayGuests({ db, HttpError, send, readBody, featOn, getSettings, gateway, guestRemove, log = () => {}, remove: remove = null,
  stateRejected: stateRejected = () => [],
  settings: settings = () => null, wishFetch: fetchWish, turn = createTurns() }) {
  tableCreate(db);
  const access = createGatewayAccess({ db, HttpError, getSettings, settings: settings, log });
  const lock = createGatewayLock({ db, featOn, gateway, log });
  const emergency = createGatewayEmergency({ db, HttpError, featOn, settings: settings, gateway: /** @type {any} */ (gateway), log });
  /** State of the connection with the number of wishes whose state was rejected. */
  const status = () => ({ ...linkStatus(gateway, featOn, getSettings), state_rejected: stateRejected().length, delete_queued: Boolean(remove?.queueOn()) });
  /** The running gateway, otherwise 409 with a reason (function off, not set up, not connected). @type {() => NonNullable<ReturnType<typeof gateway>>} */
  const needGateway = () => {
    if (!featOn('guest_gateway')) throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
    const p = gateway();
    if (!p) throw new HttpError(409, 'Der Gast-Zugang ist nicht eingerichtet (GATEWAY_URL und GATEWAY_KEY_FILE)');
    const st = p.status();
    // bt11-7: in the version window (app and gateway at different versions) the connection is not the problem, but the state of the versions
    const version = String(st.lastError || '').includes(VERSIONS_TEXT);
    if (!st.connected) throw new HttpError(409, version ? VERSIONS_TEXT : 'Der Gast-Zugang ist gerade nicht erreichbar. Versuche es später noch einmal');
    return p;
  };
  /** Command to the gateway; an error there is passed to the admin as 502 with the reason. */
  const command = async (/** @type {() => Promise<any>} */ f) => {
    try { return await f(); } catch (e) { throw new HttpError(502, `Der Gast-Zugang hat den Befehl nicht angenommen: ${e instanceof Error ? e.message : String(e)}`); }
  };
  /**
   * Invite a guest: create user and row, send the invitation to the gateway; if that fails, everything is rolled back.
   * @param {Record<string, any>} body { name, link_days?, permanent?, account_days? }
   * @returns {Promise<Record<string, any>>}
   */
  async function invite(body) {
    emergency.assertOpen();
    const p = needGateway();
    const now = nowSec();
    const a = invitationDetailsRead(db, HttpError, body, now);
    const id = newGuestUser(db, a.name);
    try {
      guestLineCreate(db, id, a);
      const { token } = await command(() => p.connection.commands.invitation({ name: a.name, extId: id, validUntil: a.linkUntil, accountExpiresAt: a.expiry,
        permanent: a.permanent, accountDays: a.accountDays }));
      db.prepare('UPDATE gateway_guests SET token_hash = ? WHERE user_id = ?').run(crypto.createHash('sha256').update(token).digest('hex'), id);
      const base = String(getSettings().gateway_guest_address || '');
      return { guest: displayLine(guestLine(db, id) || {}, now), token, path: `/e/${token}`, url: base ? `${base}/e/${token}` : null,
        guest_address: base, link_days: a.linkDays };
    } catch (e) {
      db.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      throw e;
    }
  }
  const reset = createGuestReset({ db, HttpError, log, featOn, getSettings, nowSec, displayLine, lineOf: (id) => guestLine(db, id), command, emergency, needGateway,
    gateway: /** @type {any} */ (gateway) });
  const wishFor = createWishForGuest({ db, HttpError, log, featOn, list: () => guestsList(db), emergency, needGateway, fetchWish });
  const renewal = createGuestRenewal({ db, HttpError, log, getSettings, nowSec, displayLine, guestLine: (id) => guestLine(db, id), command, emergency, needGateway,
    linkDays: (value) => days(value, LINK_DAYS_DEFAULT, LINK_DAYS_MAX, 'Link gültig', HttpError) });
  /**
   * After a successful change in the gateway, record the same state in the app's user (the user list shows it; a guest who is blocked is blocked everywhere).
   * @param {number} id
   * @param {string} action
   * @param {string} stamp
   * @returns {void}
   */
  const appMirror = (id, action, stamp) => {
    try { appMirrorRaw(db, reset, id, action, stamp); } catch { /* older database without the guest-term columns: nothing to mirror */ }
  };
  const ACTIONS = createGuestActions({ db, HttpError, runCommand: command, extendDays: (value) => days(value, ACCOUNT_DAYS_DEFAULT, ACCOUNT_DAYS_MAX, 'Verlängern um',
    HttpError) });
  const locked = createLockedActions({ db, HttpError, lock, reset, needGateway, actions: ACTIONS, mirror: appMirror });
  /**
   * Change the account in the gateway and, if the gateway agreed, in the app too. A guest who has not redeemed yet has no account: delete only.
   * @param {number} id
   * @param {Record<string, any>} body { action: block|release|extend|permanent|limit (old names are accepted), days? }
   * @returns {Promise<Record<string, any>>}
   */
  async function change(id, body) {
    const g = mustExist(guestLine(db, id), 'Gast nicht gefunden');
    const action = actionName(body.action);
    if (!Object.hasOwn(ACTIONS, action)) throw new HttpError(400, 'Unbekannte Aktion (block, release, extend, permanent oder limit)');
    if (g.status === 'deleting') throw new HttpError(409, 'Die Löschung dieses Gasts steht aus. Layerholm holt sie nach, sobald der Gast-Zugang erreichbar ist');
    if (g.status === 'invited') throw new HttpError(409, STILL_NO_ACCOUNT);
    const now = nowSec();
    // D15: locking also works when the gateway is unreachable (queue), and so does taking a waiting lock back; all other actions need it at once
    if (action === 'release' && lock.pending(id) && !lock.connected()) return locked.withdraw(id, now);
    const sp = action === 'block' ? await lock.requestDeletion(id) : { pending: false, unknown: false };
    if (sp.unknown) throw new HttpError(409, 'Der Gast-Zugang kennt dieses Konto nicht (neu aufgebaut?). Lade den Gast neu ein');
    if (action !== 'block') await locked.passOn(action, g, body, now);
    appMirror(id, action, new Date(now * MS_PER_SEC).toISOString());
    return { ...displayLine(/** @type {any} */ (guestLine(db, id)), now), block_pending: sp.pending };
  }
  /**
   * Delete a guest: first in the gateway (account, invitations, sessions, wishes), then in the app (deletion list, guest data, user).
   * @param {number} id
   * @returns {Promise<{ ok: true, pending?: boolean, error?: string }>}
   */
  async function deleteGuest(id) {
    const g = mustExist(guestLine(db, id), 'Gast nicht gefunden');
    if (remove && !(featOn('guest_gateway') && gateway())) return deleteHere(id);
    // M7: if the command does not reach the gateway, it stays in the queue and the account is "blocked, deletion pending" (no silent partial result, no error)
    if (remove && remove.queueOn()) {
      const queued = queuedOut(await remove.requestDeletion(id, 'admin'));
      lock.release(id);
      return queued;
    }
    const p = needGateway();
    await command(() => p.connection.commands.purge(id));
    lock.release(id); // only after the gateway agreed: a failed delete keeps the waiting lock
    guestRemove(id, String(g.name));
    db.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(id);
    return { ok: true };
  }
  /** No gateway (switched off or not set up): the app deletes its part now, the gateway gets the command when it is back. */
  function deleteHere(/** @type {number} */ id) {
    const done = /** @type {NonNullable<typeof remove>} */ (remove).deleteWithoutGateway(id);
    if (done.error) throw new HttpError(500, done.error);
    lock.release(id);
    return /** @type {{ ok: true }} */ ({ ok: true });
  }
  /** Routes /api/gateway/… (admin only; the function "guest_gateway" checks every route itself; wish for a guest: gateway-wish-for-guest.js). */
  async function handle(/** @type {any} */ req, /** @type {any} */ res, /** @type {string[]} */ parts, /** @type {{ name?: string }|null} */ me = null) {
    const [, what, a, sub] = parts, m = req.method, id = Number(a);
    if (what === 'status' && m === 'GET') { send(res, 200, { ...status(), deletions_open: remove ? remove.list() : [] }); return true; }
    if (what === 'deletion-log' && m === 'GET') { send(res, 200, { entries: remove ? remove.protocol(logCount(req.url)).map(logLineOut) : [] }); return true; }
    if (what === 'emergency' && !a && (m === 'GET' || m === 'POST')) { // Emergency button 'Gast-Zugang sperren' (lib/gateway/gateway-emergency.js)
      if (!featOn('guest_gateway')) throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
      send(res, 200, await emergency.route(m, m === 'POST' ? await readBody(req) : null, String(me?.name || ''))); return true;
    }
    if (what === 'access' && !a && (m === 'GET' || m === 'PUT')) {
      if (!featOn('guest_gateway')) throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
      if (m === 'GET') { send(res, 200, access.state()); return true; }
      const body = await readBody(req);
      send(res, 200, await turn(() => access.applyChange(body, String(me?.name || '')))); return true;
    }
    if (wishFor.matches(what, a, sub, m)) return wishFor.run(m, id, req, readBody, String(me?.name || '')).then(([code, answer]) => { send(res, code, answer); return true; });
    if (what !== 'guests') return false;
    mustBeOn({ on: featOn('guest_gateway'), HttpError }, m, a, sub);
    if (m === 'GET' && !a) { send(res, 200, { guests: reset.show(guestsList(db)), status: status() }); return true; }
    if (m === 'POST' && !a) { const body = await readBody(req); send(res, 201, await turn(() => invite(body))); return true; }
    if (!Number.isInteger(id) || id < 1) return false;
    return guestRoute({ m, id, sub, req, res }, String(me?.name || ''), { send, readBody, turn, reset, renewal, change, deleteGuest });
  }
  /** After every poll catch up on what is still pending at the gateway: emergency lock and the switch for the reset. @returns {Promise<void>} */
  async function catchUpAll() { await emergency.catchUp(); await reset.catchUp(); }
  return { handle, accountEvent: (e) => accountMessage(db, e, reset.onEvent), catchUpBlocks: lock.catchUp,
    catchUpEmergency: catchUpAll };
}
