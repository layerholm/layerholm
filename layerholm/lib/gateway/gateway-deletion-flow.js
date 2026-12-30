// Delete a guest across both parts (M7, concept 7.5): first the gateway (command account_delete, counters), then the app (deletion list before the data, data, account).
// If the gateway fails, the command waits in gateway_deletion, the account is marked "deletion pending", every pickup beat tries again. Switchable:
//   gateway_delete_queue (0 = old way).
// Every deletion is logged with time and counters per part in the deletion log (gateway_deletion_log, never with names, one year).
// Entry point: createGatewayDeletionFlow({ db, gateway, featOn, getSettings, guestRemove, log }) →
//   { requestDeletion, reserve, accountDeleted, catchUp, list, protocol, logEntry, queueOn, pending }.
import { foreignText } from './gateway-client.js';
import { MS_PER_DAY } from './gateway-time.js';
import { cutText } from '../../shared/cut-text.js';

const LOG_DAYS = 365;
const LOG_MAX = 500;
/** Lines of the kind "orphaned" (rebuild) are counted apart: invented accounts of a taken-over gateway so do not push out real proofs (a11b-3) */
const LOG_ORPHANED_MAX = 50;
const LOG_STANDARD = 50;
const ERROR_MAX = 200;
const CATCH_UP_PER_TICK = 20;

/**
 * Create the tables of the deletion queue and the deletion log (once).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function deleteTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS gateway_deletion (ext_id INTEGER PRIMARY KEY, kind TEXT NOT NULL, app_part INTEGER NOT NULL DEFAULT 1, since TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, gateway_counter TEXT);
    CREATE TABLE IF NOT EXISTS gateway_deletion_log (id INTEGER PRIMARY KEY AUTOINCREMENT, time TEXT NOT NULL, kind TEXT NOT NULL, account_no INTEGER NOT NULL,
      gateway TEXT, app TEXT, listed INTEGER NOT NULL DEFAULT 0, notice TEXT)`);
}

/**
 * Shorten the deletion log: nothing over one year, at most 500 lines, lines "orphaned" counted apart at most 50 (a11b-3).
 * @param {import('../core/types.js').Db} db
 * @param {number} now time in milliseconds
 * @returns {void}
 */
function logShorten(db, now) {
  db.prepare('DELETE FROM gateway_deletion_log WHERE time < ?').run(new Date(now - LOG_DAYS * MS_PER_DAY).toISOString());
  for (const [comparison, max] of [['=', LOG_ORPHANED_MAX], ['<>', LOG_MAX]]) {
    db.prepare(`DELETE FROM gateway_deletion_log WHERE kind ${comparison} 'orphaned'
      AND id <= (SELECT MAX(id) FROM gateway_deletion_log WHERE kind ${comparison} 'orphaned') - ?`).run(max);
  }
}

/**
 * Number from an answer of the gateway (anything else counts as 0).
 * @param {unknown} r answer of /sync/command
 * @returns {Record<string, number>}
 */
function counterOut(r) {
  const e = /** @type {any} */ (r)?.result;
  /** @type {Record<string, number>} */
  const out = {};
  if (e && typeof e === 'object') for (const [k, v] of Object.entries(e)) if (Number.isSafeInteger(v)) out[k] = /** @type {number} */ (v);
  return out; // stored and shown with the English names of the gateway answer
}

/**
 * f3d3-7: self deletions that wait above the limit per hour (the gateway has deleted the account already, the app catches up its part later).
 * @param {any} db
 * @returns {Array<Record<string, any>>}
 */
function waitingSelfDeletions(db) {
  try {
    const lines = db.prepare('SELECT user_id, name, marked_at FROM gateway_delete_pending ORDER BY marked_at, user_id').all();
    return lines.map((/** @type {any} */ z) => ({
      user_id: z.user_id, kind: 'self_waiting', app_part: true, since: new Date(Number(z.marked_at)).toISOString(),
      attempts: 0, last_error: /** @type {string|null} */ (null), name: z.name }));
  } catch { return []; } // the queue table does not exist yet
}

/**
 * No gateway (switched off or not set up): the app deletes its part at once; only the command for the gateway stays in the queue.
 * @param {{ db: import('../core/types.js').Db, appRemove: (extId: number) => Record<string, any>,
 *   reserve: (extId: number, opt: { kind: string, appPart: boolean }) => void, logEntry: (e: any) => void }} flow parts of the deletion flow
 * @param {number} extId
 * @returns {{ error?: string }} error = nothing was deleted
 */
function deleteNow({ db, appRemove, reserve, logEntry }, extId) {
  const r = appRemove(extId);
  if (r.error) return { error: r.error };
  db.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(extId);
  db.prepare('DELETE FROM gateway_deletion WHERE ext_id = ?').run(extId); // an older command with app part is done with this
  reserve(extId, { kind: 'admin', appPart: false });
  logEntry({ kind: 'admin', accountNo: extId, app: r.app, listed: r.listed, notice: 'Ohne Gast-Zugang gelöscht. Die Löschung dort steht aus' });
  return {};
}

/**
 * Deletion flow.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {() => ({ connection: ReturnType<typeof import('./gateway-link.js').createGatewayLink>, status: () => Record<string, any> }|null)} deps.gateway
 * @param {(k: string) => boolean} deps.featOn
 * @param {() => Record<string, any>} deps.getSettings
 * @param {(id: number, name: string) => void} deps.guestRemove deletion list, data of the wishes, sessions and user of the app (throws if the list cannot be
 *   written)
 * @param {(id: number, name: string) => void} [deps.rememberList] writes the guest to the deletion list (when queuing, so that a restore does not lose the deletion)
 * @param {(m: string) => void} [deps.log]
 * @param {() => number} [deps.nowMs]
 * @returns {{ requestDeletion: (extId: number, kind?: string) => Promise<{ ok: true, pending: boolean, error?: string }>,
 *   deleteWithoutGateway: (extId: number) => { error?: string },
 *   reserve: (extId: number, opt?: { kind?: string, appPart?: boolean }) => void, accountDeleted: (extId: number) => Promise<number>, catchUp: () => Promise<number>,
 *   list: () => Array<Record<string, any>>, protocol: (limit?: number) => Array<Record<string, any>>,
 *   logEntry: (e: { kind: string, accountNo: number, gateway?: object|null, app?: object|null, listed?: boolean, notice?: string }) => void,
 *   queueOn: () => boolean, pending: (extId: number) => boolean }}
 */
export function createGatewayDeletionFlow({ db, gateway: gateway, featOn, getSettings, guestRemove, rememberList: listRemember, log = () => {}, nowMs:
  nowMs = Date.now }) {
  deleteTables(db);
  /** Switch of the queue. @returns {boolean} */
  const queueAn = () => String(getSettings().gateway_delete_queue ?? 1) !== '0';
  /** Line in the deletion log; old lines (over one year) and surplus fall away. */
  const logEntry = (/** @type {{ kind: string, accountNo: number, gateway?: object|null, app?: object|null, listed?: boolean, notice?: string }} */ e) => {
    db.prepare('INSERT INTO gateway_deletion_log (time, kind, account_no, gateway, app, listed, notice) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(new Date(nowMs()).toISOString(), e.kind, e.accountNo, e.gateway ? JSON.stringify(e.gateway) : null, e.app ? JSON.stringify(e.app) : null, e.listed ? 1 : 0,
        e.notice ?? null);
    logShorten(db, nowMs());
  };
  /** Does the command of this account still run? @param {number} extId @returns {boolean} */
  const pending = (extId) => !!db.prepare('SELECT 1 FROM gateway_deletion WHERE ext_id = ?').get(extId);
  /** Lock the account in the app and mark it as "deletion pending" (sessions end at once). */
  function lock(/** @type {number} */ extId) {
    db.prepare("UPDATE gateway_guests SET status = 'deleting' WHERE user_id = ?").run(extId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(extId);
    try { db.prepare("UPDATE users SET blocked_at = COALESCE(blocked_at, ?) WHERE id = ? AND role = 'guest'").run(new Date(nowMs()).toISOString(),
      extId); } catch { /* older database */ }
  }
  /** Put into the queue (a second time changes nothing); with the app part the account is locked at once. */
  function reserve(/** @type {number} */ extId, /** @type {{ kind?: string, appPart?: boolean }} */ opt = {}) {
    const appPart = opt.appPart !== false;
    // With the app part the guest is on the deletion list at once (it survives a restore; the queue comes from the backup and does not)
    const fresh = !db.prepare('SELECT 1 FROM gateway_deletion WHERE ext_id = ?').get(extId);
    const u = appPart && fresh && listRemember ? db.prepare('SELECT name FROM users WHERE id = ?').get(extId) : null;
    if (u && listRemember) listRemember(extId, String(u.name));
    db.prepare('INSERT OR IGNORE INTO gateway_deletion (ext_id, kind, app_part, since) VALUES (?, ?, ?, ?)').run(extId, opt.kind || 'admin', appPart ? 1 : 0,
      new Date(nowMs()).toISOString());
    if (appPart) lock(extId);
  }
  /** Numbers of the wishes and number of the sessions of a guest (before the deletion). */
  const appBefore = (/** @type {number} */ id) => ({ wishes: db.prepare('SELECT id FROM wishes WHERE user_id = ?').all(id).map((w) => Number(w.id)),
    sessions: Number(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(id)?.n) });
  /**
   * App part: deletion list, data and account. Throws nothing; an error is noted in the queue.
   * @param {Record<string, any>} z row of the queue
   * @param {Record<string, number>} gatewayCounter
   * @returns {{ done: boolean, error?: string }}
   */
  function appPart(z, gatewayCounter) {
    const id = Number(z.ext_id);
    // without app part it is done before (the admin deleted the account himself, or catching up after a backup)
    const r = z.app_part ? appRemove(id) : { app: { already_gone: 1 }, listed: true };
    if (r.error) return { done: false, error: r.error };
    db.prepare('DELETE FROM gateway_guests WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM gateway_deletion WHERE ext_id = ?').run(id);
    // orphaned accounts without app part are not logged one by one (a11b-3): one summary line per rebuild, so they do not push out real proofs
    if (!(z.kind === 'orphaned' && !z.app_part)) logEntry({ kind: String(z.kind), accountNo: id, gateway: gatewayCounter, app: r.app, listed: r.listed });
    return { done: true };
  }
  /**
   * Remove account, data and deletion list of the app; the guest removal deletes all wishes of the guest with message, link, photo and file.
   * @param {number} id
   * @returns {{ app?: Record<string, number>, listed?: boolean, error?: string }}
   */
  function appRemove(id) {
    const u = db.prepare('SELECT name FROM users WHERE id = ?').get(id);
    if (!u) return { app: { account: 0 }, listed: false };
    const before = appBefore(id);
    try { guestRemove(id, String(u.name)); } catch (e) { return { error: foreignText(`App-Teil: ${e instanceof Error ? e.message : e}`).slice(0, ERROR_MAX) }; }
    return { app: { account: 1, sessions: before.sessions, wishes_deleted: before.wishes.length }, listed: true };
  }
  /** Note an error in the queue. */
  const errorNote = (/** @type {number} */ extId, /** @type {unknown} */ e) => {
    const text = cutText(foreignText(e instanceof Error ? e.message : String(e)), ERROR_MAX);
    db.prepare('UPDATE gateway_deletion SET attempts = attempts + 1, last_error = ? WHERE ext_id = ?').run(text, extId);
    return text;
  };
  /**
   * Run one entry of the queue: gateway, then app.
   * @param {number} extId
   * @returns {Promise<{ done: boolean, error?: string }>}
   */
  async function tryOnce(extId) {
    const z = db.prepare('SELECT * FROM gateway_deletion WHERE ext_id = ?').get(extId);
    if (!z) return { done: true };
    let counter = z.gateway_counter ? JSON.parse(String(z.gateway_counter)) : null;
    if (!counter) {
      const p = featOn('guest_gateway') ? gateway() : null;
      if (!p) return { done: false, error: errorNote(extId, 'Der Gast-Zugang ist ausgeschaltet oder nicht eingerichtet') };
      try { counter = counterOut(await p.connection.commands.purge(extId)); } catch (e) { return { done: false, error: errorNote(extId, e) }; }
      db.prepare('UPDATE gateway_deletion SET gateway_counter = ? WHERE ext_id = ?').run(JSON.stringify(counter), extId);
    }
    const r = appPart(z, counter);
    if (!r.done) errorNote(extId, r.error);
    return r;
  }
  /**
   * If an attempt for the same number already runs (beat and button at the same time), both wait for it: otherwise there would be two commands and two log lines.
   * @type {Map<number, Promise<{ done: boolean, error?: string }>>}
   */
  const running = new Map();
  /**
   * Run one entry of the queue, never twice at the same time.
   * @param {number} extId
   * @returns {Promise<{ done: boolean, error?: string }>}
   */
  function attempt(extId) {
    const l = running.get(extId) || tryOnce(extId).finally(() => running.delete(extId));
    running.set(extId, l);
    return l;
  }
  return {
    queueOn: queueAn, pending, reserve, logEntry,
    deleteWithoutGateway: (extId) => deleteNow({ db, appRemove, reserve, logEntry }, extId),
    /**
     * Delete a guest: reserve and try at once. If the gateway cannot be reached, the command stays in the queue and the account is locked.
     * @param {number} extId
     * @param {string} [kind]
     * @returns {Promise<{ ok: true, pending: boolean, error?: string }>}
     */
    async requestDeletion(extId, kind = 'admin') {
      reserve(extId, { kind });
      const r = await attempt(extId);
      if (!r.done) log(`Gast-Zugang: Löschung des Gast-Kontos ${extId} steht aus (${r.error}). Jedes Abholen wiederholt den Versuch`);
      return r.done ? { ok: true, pending: false } : { ok: true, pending: true, error: r.error };
    },
    /** Try waiting deletions once more (after every successful pickup). @returns {Promise<number>} number of completed ones */
    async catchUp() {
      let n = 0;
      const p = featOn('guest_gateway') ? gateway() : null;
      const pendingRows = db.prepare('SELECT ext_id FROM gateway_deletion ORDER BY since LIMIT ?').all(CATCH_UP_PER_TICK);
      if (!p || !pendingRows.length) return 0;
      for (const z of pendingRows) if ((await attempt(Number(z.ext_id))).done) { n += 1; log(`Gast-Zugang: Löschung des Gast-Kontos ${z.ext_id} nachgeholt`); }
      return n;
    },
    /** The admin deleted the app account himself: only the gateway part is left (queue, a first attempt at once). @param {number} extId @returns {Promise<number>} */
    accountDeleted(extId) {
      reserve(extId, { kind: 'admin_account', appPart: false });
      return this.catchUp();
    },
    /** Waiting deletions for the page (name only while the account exists in the app). @returns {Array<Record<string, any>>} */
    list() {
      const pendingRows = db.prepare(`SELECT l.ext_id AS user_id, l.kind, l.app_part, l.since, l.attempts, l.last_error, u.name FROM gateway_deletion l
        LEFT JOIN users u ON u.id = l.ext_id ORDER BY l.since`).all().map((z) => ({ ...z, app_part: !!z.app_part }));
      return [...pendingRows, ...waitingSelfDeletions(db)];
    },
    /** Deletion log, newest first. @param {number} [limit] @returns {Array<Record<string, any>>} */
    protocol(limit = LOG_STANDARD) {
      const n = Math.max(1, Math.min(LOG_MAX, limit));
      return db.prepare('SELECT id, time, kind, account_no, gateway, app, listed, notice FROM gateway_deletion_log ORDER BY id DESC LIMIT ?').all(n)
        .map((z) => ({ ...z, gateway: z.gateway ? JSON.parse(String(z.gateway)) : null, app: z.app ? JSON.parse(String(z.app)) : null, listed: !!z.listed }));
    },
  };
}
