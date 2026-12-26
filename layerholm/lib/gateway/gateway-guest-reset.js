// Reset link for a guest who lost his password or his authenticator ("reset access"). Belongs to lib/gateway/gateway-guests.js; switch guest_gateway_reset.
// The owner makes a one-time link that lives 24 hours; the gateway sends nothing, the owner passes the link on himself. The old access works unchanged until the guest
// redeems the link: only then the gateway ends the old password, the old second factor, the old recovery codes and all sessions (gateway/lib/reset-redeem.js).
// The app makes the token and sends only its hash, like with an invitation; the token is shown once in the reply and kept nowhere (not in the log, not in the table).
// A new link of a guest replaces his older one (the gateway ends it in the same step). One row per guest in gateway_reset_links: state open, used or withdrawn.
// A gateway without this command answers "Unbekannter Befehl": the app says so clearly and writes nothing (the old gateway stays as it was).
// Entry: resetTableCreate(db), resetWithdrawAll(db), createGuestReset({ ... }) → { create, revoke, openFor, close, onEvent, catchUp, routes, route, show }.
import crypto from 'node:crypto';
import { TZ } from '../util/util.js';
import { settingDelete, settingSet } from '../core/setting-save.js';
import { createReportThrottle } from './gateway-report-throttle.js';
import { TAG_SEC } from './gateway-time.js';

/** At most this many new links per guest and hour */
const PER_GUEST_PER_HOUR = 3;
/** At most this many new links for all guests together per hour */
const ALL_PER_HOUR = 20;
/** A reset link lives 24 hours */
const LINK_SEC = TAG_SEC;
const TOKEN_BYTES = 32;
const MS_PER_SEC = 1000;
const CREATED = 201;
const DONE = 200;
/** Retry the switch at an old gateway only every 10 minutes */
const OLD_RETRY_SEC = 600;
const FLAG_KEY = 'gateway_reset_flag';
const OLD_GATEWAY = 'Die Gast-Pforte ist zu alt für diese Funktion, bitte aktualisieren.';

/**
 * Table of the reset links of the app (one row per guest). No token is stored, only its hash.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function resetTableCreate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS gateway_reset_links (user_id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT '', valid_until INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'open', closed_at INTEGER)`);
  // a guest row that goes away (deleted by the owner, by the deletion queue or by himself) takes the reset link with it, whatever path removed it
  db.exec(`CREATE TRIGGER IF NOT EXISTS gateway_reset_links_cleanup AFTER DELETE ON gateway_guests
    BEGIN DELETE FROM gateway_reset_links WHERE user_id = OLD.user_id; END`);
}

/**
 * Does the table exist? It is created only when the feature is switched on, so an app with the feature off leaves the database as before.
 * @param {import('../core/types.js').Db} db
 * @returns {boolean}
 */
export function resetTableExists(db) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gateway_reset_links'").get());
}

/**
 * Mark every open reset link as withdrawn (emergency lock, feature off, gateway rebuilt).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function resetWithdrawAll(db) {
  if (!resetTableExists(db)) return;
  db.prepare("UPDATE gateway_reset_links SET state = 'withdrawn', closed_at = ? WHERE state = 'open'").run(Math.floor(Date.now() / MS_PER_SEC));
}

/**
 * Seconds since 1970 as a time stamp for the log line, as people read it.
 * @param {number} sec
 * @returns {string}
 */
function timeText(sec) {
  return new Date(sec * MS_PER_SEC).toLocaleString('de-DE', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Does the error say the gateway does not know the command?
 * @param {unknown} e
 * @returns {boolean}
 */
function isOldGateway(e) {
  return e instanceof Error && /Unbekannter Befehl/.test(e.message);
}

/**
 * Why a guest in this state gets no reset link (text for the owner), or null if he may.
 * @param {string} state state of the guest in the list (invited, active, blocked, expired, deletion_pending)
 * @returns {string|null}
 */
function refusal(state) {
  const reasons = {
    invited: 'Dieser Gast hat noch kein Konto. Für ihn gibt es einen neuen Einladungslink statt eines Reset-Links',
    blocked: 'Dieser Gast ist gesperrt. Gib ihn erst frei, dann kannst du seinen Zugang zurücksetzen',
    expired: 'Das Konto dieses Gasts ist abgelaufen. Verlängere es erst, dann kannst du seinen Zugang zurücksetzen',
    deletion_pending: 'Die Löschung dieses Gasts steht aus. Ein Reset-Link hilft nicht mehr' };
  return state === 'active' ? null : (/** @type {Record<string, string>} */ (reasons))[String(state)] || 'Dieser Gast kann seinen Zugang jetzt nicht zurücksetzen';
}

/**
 * Reset links of the app.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, log: (m: string) => void, featOn: (k: string) => boolean,
 *   getSettings: () => Record<string, any>, nowSec: () => number, displayLine: (g: Record<string, any>, now: number) => Record<string, any>,
 *   lineOf: (id: number) => Record<string, any>|undefined, command: (f: () => Promise<any>) => Promise<any>,
 *   emergency: { assertOpen: () => void }, needGateway: () => any,
 *   gateway: () => ({ connection: any, status: () => Record<string, any> }|null) }} deps
 *   needGateway returns the connected gateway or throws; gateway returns it or null (for the switch, no error)
 * @returns {ReturnType<typeof createGuestResetApi>}
 */
export function createGuestReset(deps) {
  return createGuestResetApi(deps);
}

/**
 * Body of createGuestReset (kept apart so that the typed result is one name).
 * @param {Parameters<typeof createGuestReset>[0]} deps
 * @returns {{ create: (id: number, who: string) => Promise<Record<string, any>>, revoke: (id: number, who: string) => Promise<{ ok: true }>,
 *   openFor: () => Map<number, { until: number, by: string }>, close: (id: number, state: string) => void,
 *   reopen: (id: number, sinceSec: number) => void,
 *   onEvent: (e: { kind: string, extId: number|null }) => void, catchUp: () => Promise<void>,
 *   routes: (m: string) => boolean, route: (m: string, id: number, who: string) => Promise<[number, Record<string, any>]>,
 *   show: (list: Record<string, any>[]) => Record<string, any>[] }}
 */
function createGuestResetApi({ db, HttpError, log, featOn, getSettings, nowSec, displayLine, lineOf, command, emergency, needGateway, gateway }) {
  const { assertOpen: ensureFree } = emergency;
  /** The commands of the connection to the gateway. @param {any} p @returns {any} */
  const commandsOf = (p) => p.connection.commands;
  /** State of a guest as the list of the page names it (German key of the list lines). @param {Record<string, any>} g @returns {string} */
  const stateOf = (g) => g.state;
  /** Both caps (per guest and for all) at once; the second cap is not touched when the first refuses. @param {string} key @returns {boolean} */
  const withinCaps = (key) => perGuest(key).permitted && all('all').permitted;
  /** The table exists once the feature has been on; with the feature on it is created here. @returns {boolean} */
  const have = () => {
    if (featOn('guest_gateway_reset')) resetTableCreate(db);
    return resetTableExists(db);
  };
  have();
  const perGuest = createReportThrottle({ max: PER_GUEST_PER_HOUR });
  const all = createReportThrottle({ max: ALL_PER_HOUR });
  const sentState = { key: '', dbId: /** @type {string|null} */ (null), retryAt: 0, old: false };
  /** Did the app ever switch the function on at a gateway (a switch-off is only worth sending then)? */
  const flagKnown = () => Boolean(db.prepare('SELECT 1 FROM settings WHERE key = ?').get(FLAG_KEY));
  /** Send the switch to the gateway; an old gateway turns into the clear message (and a pause before the next try). */
  const sendSwitch = async (/** @type {any} */ p, /** @type {boolean} */ want, /** @type {string} */ key) => {
    try {
      await commandsOf(p).accessResetSet(want);
      sentState.key = key; sentState.old = false;
      if (want) settingSet(db, FLAG_KEY, 1); else settingDelete(db, FLAG_KEY);
    } catch (e) {
      if (!isOldGateway(e)) throw e;
      sentState.old = true; sentState.retryAt = nowSec() + OLD_RETRY_SEC;
      throw new HttpError(409, OLD_GATEWAY);
    }
  };
  /** Bring the switch in the gateway in line with the function switch of the app (called after every poll and before a new link). */
  async function sync(/** @type {boolean} */ strict) {
    const want = featOn('guest_gateway') && featOn('guest_gateway_reset');
    if (!want) resetWithdrawAll(db);
    if (!want && !flagKnown()) return;
    const p = strict ? needGateway() : gateway();
    if (!p) return;
    const dbId = p.status().dbId || null;
    if (sentState.dbId !== null && dbId !== sentState.dbId) resetWithdrawAll(db); // gateway rebuilt: its open reset links are gone
    sentState.dbId = dbId;
    const key = `${want}|${dbId}`;
    if (key === sentState.key || (!strict && sentState.retryAt > nowSec())) return;
    await sendSwitch(p, want, key);
  }
  /** Run a command at the gateway; "unknown command" becomes the clear message, any other error the usual 502. */
  const run = async (/** @type {() => Promise<any>} */ f) => {
    try { return await f(); } catch (e) {
      if (!isOldGateway(e) && !(e instanceof HttpError && e.status === 502 && /Unbekannter Befehl/.test(e.message))) throw e;
      sentState.old = true;
      throw new HttpError(409, OLD_GATEWAY);
    }
  };
  /** Check the guest and the caps before a new link. @param {number} id @returns {Record<string, any>} */
  function checked(id) {
    const g = lineOf(id);
    if (!g) throw new HttpError(404, 'Gast nicht gefunden');
    const no = refusal(stateOf(displayLine(g, nowSec())));
    if (no) throw new HttpError(409, no);
    if (!withinCaps(`guest-${id}`)) throw new HttpError(429, 'Du hast gerade schon mehrere Reset-Links erzeugt. Warte eine Stunde');
    return g;
  }
  /** Close the row of a guest (withdrawn when he is blocked or deleted, used after the redeem). */
  const close = (/** @type {number} */ id, /** @type {string} */ state) => {
    if (!have()) return;
    db.prepare("UPDATE gateway_reset_links SET state = ?, closed_at = ? WHERE user_id = ? AND state = 'open'").run(state, nowSec(), id);
  };
  return {
    /** New reset link: the gateway stores the hash and ends the older link of this guest; then the app notes it. The token is only in the reply. */
    async create(id, who) {
      if (!featOn('guest_gateway_reset')) throw new HttpError(404, 'Das Zurücksetzen ist unter Einstellungen › Funktionen ausgeschaltet');
      ensureFree();
      const p = needGateway();
      const g = checked(id);
      have();
      await sync(true);
      const now = nowSec();
      const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      await run(() => command(() => commandsOf(p).accessResetCreate({ extId: id, tokenHash: hash, validUntil: now + LINK_SEC, createdBy: who })));
      db.prepare("INSERT OR REPLACE INTO gateway_reset_links (user_id, token_hash, created_at, created_by, valid_until, state) VALUES (?, ?, ?, ?, ?, 'open')")
        .run(id, hash, now, who, now + LINK_SEC);
      log(`Gast-Pforte: Reset-Link für Gast ${id} erzeugt${who ? ` durch ${who}` : ''}, gültig 24 Stunden; der alte Zugang gilt, bis der Link eingelöst ist`);
      const { gateway_guest_address: address = '' } = getSettings();
      const base = String(address);
      return { guest: displayLine(lineOf(id) || {}, now), token, path: `/reset/${token}`, url: base ? `${base}/reset/${token}` : null, guest_address: base,
        valid_until: now + LINK_SEC };
    },
    /** Withdraw the open link of a guest: the gateway ends it, then the app marks it. */
    async revoke(id, who) {
      if (!featOn('guest_gateway_reset')) throw new HttpError(404, 'Das Zurücksetzen ist unter Einstellungen › Funktionen ausgeschaltet');
      const row = have() && db.prepare("SELECT 1 FROM gateway_reset_links WHERE user_id = ? AND state = 'open'").get(id);
      if (!row) throw new HttpError(404, 'Für diesen Gast gibt es keinen offenen Reset-Link');
      const p = needGateway();
      await run(() => command(() => commandsOf(p).accessResetRevoke(id)));
      close(id, 'withdrawn');
      log(`Gast-Pforte: Reset-Link von Gast ${id} zurückgezogen${who ? ` (durch ${who})` : ''}`);
      return { ok: true };
    },
    /** Open links that are still valid: user id → { until, by }. */
    openFor() {
      if (!have()) return new Map();
      const rows = db.prepare("SELECT user_id, valid_until, created_by FROM gateway_reset_links WHERE state = 'open' AND valid_until > ?").all(nowSec());
      return new Map(rows.map((r) => [Number(r.user_id), { until: Number(r.valid_until), by: String(r.created_by) }]));
    },
    close,
    /** A lock that never reached the gateway was withdrawn: the link it closed in the app still works there, so show it as open again. */
    reopen(id, sinceSec) {
      if (!have()) return;
      db.prepare("UPDATE gateway_reset_links SET state = 'open', closed_at = NULL WHERE user_id = ? AND state = 'withdrawn' AND closed_at >= ?").run(id, sinceSec);
    },
    /** The gateway tells: the guest redeemed his link. The log line names who made the link and when, without token. */
    onEvent({ kind, extId }) {
      if (kind !== 'account_reset' || extId === null || !have()) return;
      const row = db.prepare('SELECT created_at, created_by, state FROM gateway_reset_links WHERE user_id = ?').get(extId);
      if (row?.state === 'used') return; // the same event again (acknowledgement lost): already noted
      db.prepare("UPDATE gateway_reset_links SET state = 'used', closed_at = ? WHERE user_id = ?").run(nowSec(), extId);
      const from = row ? `Link erzeugt von ${row.created_by || 'unknown'} am ${timeText(Number(row.created_at))}, ` : '';
      log(`Gast-Pforte: Zugang von Gast ${extId} zurückgesetzt (${from}eingelöst am ${timeText(nowSec())})`);
    },
    /** Keep the switch in the gateway in line after every poll; a failure is logged, never thrown (the poll must go on). */
    catchUp: () => sync(false).catch((e) => {
      if (!(e instanceof HttpError)) log(`Gast-Pforte: Schalter fürs Zurücksetzen nicht gesendet: ${e instanceof Error ? e.message : String(e)}`);
    }),
    /** Is the method one of the two routes of the reset link (POST creates, DELETE withdraws)? */
    routes: (m) => m === 'POST' || m === 'DELETE',
    /** Route reset-link of a guest: [status, answer]. */
    async route(m, id, who) {
      return m === 'POST' ? [CREATED, await this.create(id, who)] : [DONE, await this.revoke(id, who)];
    },
    /** Guests for the list: with the function on, a guest with an open link shows until when it is valid and who made it. */
    show(list) {
      if (!featOn('guest_gateway_reset')) return list;
      const open = this.openFor();
      return list.map((g) => {
        const state = stateOf(g);
        const r = open.get(Number(g.user_id));
        return { ...g, reset_possible: state === 'active', ...(r ? { reset_until: r.until, reset_by: r.by } : {}) };
      });
    },
  };
}
