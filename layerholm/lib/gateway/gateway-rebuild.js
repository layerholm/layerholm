// "Rebuild gateway" (M7, concept 7.4): the gateway is not backed up, the app is. After a restored backup or a lost gateway, the app restores it.
// Order: deleted guests catchUp (deletion list, never bring back), accounts from the capsules (create only, never overwrite), open invitations, wishes (higher
//   revision wins).
// Started by hand (Settings > Printing for others) or automatically (switch gateway_rebuild_auto); the reservation is a file gateway-rebuild.pending next to the
//   database.
// The rebuild covers every guest for whom the app knows a shadow account (role "guest") and the gateway has a capsule.
// Entry point: createGatewayRebuild(deps) -> { run, reserve, checkReserved, newDatabase, status, handle }. Routes (admin only): GET and POST gateway/rebuild.
import fs from 'node:fs';
import path from 'node:path';
import { settingRawSet } from '../core/setting-save.js';
import { foreignText } from './gateway-client.js';
import { invitationsNewCreate, guestsSync, deletedDelete, accountsRestore, orphanedDelete, wishesBack } from './gateway-rebuild-steps.js';
import { DELETE_DAYS_DEFAULT, days } from './gateway-settings.js';
import { createTurns } from './gateway-state-check.js';
import { reportOut } from './gateway-names.js';
import { plural } from '../util/util.js';

const MARKER = 'gateway-rebuild.pending';
const REPORT_KEY = 'gateway_rebuild_report';
const DB_ID_KEY = 'gateway_db_id';
const END_TIME_PAGE = 2147483647;
const REPETITION_MS = 5 * 60 * 1000;
const DEVIATIONS_MAX = 50;
/** Without the comparison (tests of the rebuild alone) */
const NO_CHECK = { run: async () => {} };

/** Error with an HTTP status for the UI. */
class RebuildError extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) { super(text); this.status = status; }
}

/**
 * Rebuild.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {string} deps.dataDir data folder (reservation)
 * @param {(k: string) => boolean} deps.featOn
 * @param {() => Record<string, any>} deps.getSettings
 * @param {() => ({ connection: ReturnType<typeof import('./gateway-link.js').createGatewayLink>, status: () => Record<string, any>,
 *   collector: { once: (opt?: { wait?: boolean }) => Promise<number> } }|null)} deps.gateway
 * @param {{ reconcile: () => Promise<void>, afterPass: () => Promise<void> }} deps.wishes
 * @param {{ guestIds: () => number[] }} deps.deleteList delete list of this installation (numbers of the deleted guests)
 * @param {ReturnType<typeof import('./gateway-deletion-flow.js').createGatewayDeletionFlow>|null} [deps.remove]
 * @param {import('../core/types.js').HttpErrorClass} [deps.HttpError]
 * @param {Function} [deps.send]
 * @param {Function} [deps.readBody]
 * @param {(m: string) => void} [deps.log]
 * @param {() => number} [deps.nowMs]
 * @param {ReturnType<typeof import('./gateway-state-check.js').createTurns>} [deps.turn] changes of guests take turns with the rebuild
 * @param {{ run: (report: { deviations: string[] }) => Promise<void> }} [deps.check] comparison of the gateway with the app (gateway-state-check.js)
 * @returns {{ run: (opt?: { reason?: string }) => Promise<Record<string, any>>, reserve: (reason: string) => void, checkReserved: () => Promise<void>,
 *   newDatabase: (info: { dbId: string|null, rolledBack: boolean }) => void, status: () => Record<string, any>,
 *   handle: (req: any, res: any, parts: string[]) => Promise<boolean> }}
 */
export function createGatewayRebuild({ log = () => {}, db, dataDir, featOn, getSettings, gateway, wishes, deleteList,
  remove: remove = null, HttpError, send, readBody, nowMs = Date.now, turn = createTurns(), check = NO_CHECK }) {
  const markerFile = path.join(dataDir, MARKER);
  let running = false;
  let lastAttempt = 0;
  /** Read the reservation. @returns {{ reason: string, am: string }|null} */
  const reserved = () => { try { return JSON.parse(fs.readFileSync(markerFile, 'utf8')); } catch { return null; /* no or unreadable reservation */ } };
  /** Read a setting from the database (text, JSON-encoded). @param {string} key @returns {string} */
  const read = (key) => {
    const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    try { return z ? String(JSON.parse(String(z.value))) : ''; } catch { return ''; /* not a valid value */ }
  };
  /** Last report. @returns {Record<string, any>|null} */
  const lastReport = () => {
    const z = db.prepare('SELECT value FROM settings WHERE key = ?').get(REPORT_KEY);
    try { return z ? JSON.parse(String(z.value)) : null; } catch { return null; /* not a valid report */ }
  };
  /** Is the gateway ready for operation (feature on, set up)? @returns {NonNullable<ReturnType<typeof gateway>>} */
  function prepareGateway() {
    if (!featOn('guest_gateway')) throw new RebuildError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
    const p = gateway();
    if (!p) throw new RebuildError(409, 'Der Gast-Zugang ist nicht eingerichtet (GATEWAY_URL und GATEWAY_KEY_FILE)');
    return p;
  }
  /** Does the gateway respond, and do both speak the same protocol version? Throws otherwise. */
  async function connectionCheck(/** @type {NonNullable<ReturnType<typeof gateway>>} */ p) {
    try { await p.connection.client.events(END_TIME_PAGE); } catch (e) {
      throw new RebuildError(409, `Der Gast-Zugang ist nicht erreichbar oder spricht eine andere Version: ${foreignText(e instanceof Error ? e.message : e)}`);
    }
  }
  /** Process the gateway events first (a pending self-deletion must not be overrun). Throws as 409 if that is not possible. */
  async function eventsBefore(/** @type {NonNullable<ReturnType<typeof gateway>>} */ p) {
    try { await p.collector.once({ wait: true }); } catch (e) {
      throw new RebuildError(409, `Die Ereignisse des Gast-Zugangs ließen sich nicht abholen: ${foreignText(e instanceof Error ? e.message : e)}`);
    }
  }
  /** Gateway deletion period for completed wishes in days (setting, otherwise default). @returns {number} */
  const deleteDays = () => days(getSettings().gateway_delete_days, DELETE_DAYS_DEFAULT);
  /** Does the app still have a guest account with this number? @param {number} extId @returns {boolean} */
  const appAccount = (extId) => !!db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'guest'").get(extId);
  /** One run; the report collects numbers and deviations. */
  async function run(/** @type {string} */ reason) {
    const p = prepareGateway();
    await connectionCheck(p);
    await eventsBefore(p);
    const t0 = nowMs();
    const b = { time: new Date(t0).toISOString(), reason,
      accounts: { created: 0, existing: 0, skipped_deleted: 0, without_app_account: 0, deleted_in_gateway: 0, deletions_caught_up: 0,
        orphans_deleted: 0, entries_added: 0 },
      invitations: { restored: 0, without_link: 0 }, wishes: { sent_back: 0, messages: 0, too_old: 0 }, deviations: /** @type {string[]} */ ([]), duration_ms: 0 };
    const c = { db, remove, nowMs, appAccount };
    const pending = remove ? remove.list().map((z) => Number(z.user_id)) : [];
    const deleted = new Set([...deleteList.guestIds(), ...pending]);
    await deletedDelete(c, p, deleted, b);
    await orphanedDelete(c, p, deleted, b);
    guestsSync(c, p, deleted, b);
    const restored = await accountsRestore(c, p, deleted, b);
    await invitationsNewCreate(c, p, b);
    await wishes.reconcile();
    await wishesBack(c, p, restored, b, deleteDays());
    await wishes.afterPass();
    await check.run(b);
    b.deviations = b.deviations.slice(0, DEVIATIONS_MAX);
    b.duration_ms = nowMs() - t0;
    return b;
  }
  /** Reserve: the rebuild runs at the next pickup (only if the switch is on). */
  function reserve(/** @type {string} */ reason) {
    try { fs.writeFileSync(markerFile, JSON.stringify({ reason,
      am: new Date(nowMs()).toISOString() })); } catch (e) { log(`Gast-Zugang: Neuaufbau nicht vorgemerkt (${/** @type {Error} */ (e).message})`); }
  }
  /**
    * Run the rebuild (by hand or reserved).
   * @param {{ reason?: string }} [opt]
   * @returns {Promise<Record<string, any>>} report
   */
  async function runRebuild(opt = {}) {
    if (running) throw new RebuildError(409, 'Der Neuaufbau läuft schon');
    running = true;
    try {
      const b = await turn(() => run(opt.reason || 'von Hand'));
      settingRawSet(db, REPORT_KEY, JSON.stringify(b));
      fs.rmSync(markerFile, { force: true });
      log(`Gast-Zugang: neu aufgebaut (${b.accounts.created} ${plural(b.accounts.created, 'Konto', 'Konten')}, ${b.invitations.restored} ${plural(b.invitations.restored,
          'Einladung', 'Einladungen')}, `
        + `${b.wishes.sent_back} ${plural(b.wishes.sent_back, 'Wunsch', 'Wünsche')} zurück, ${b.deviations.length} ${plural(b.deviations.length, 'Abweichung', 'Abweichungen')})`);
      return b;
    } finally { running = false; }
  }
  /** Runs after every pickup: if a rebuild is reserved and allowed, it is run (after an error, again after five minutes at the earliest). */
  async function checkReserved() {
    if (running || !reserved() || String(getSettings().gateway_rebuild_auto ?? 1) === '0' || !featOn('guest_gateway')) return;
    if (nowMs() - lastAttempt < REPETITION_MS) return;
    lastAttempt = nowMs();
    try { await runRebuild({ reason: String(reserved()?.reason || 'reserved') }); lastAttempt = 0; } catch (e) {
      log(`Gast-Zugang: Neuaufbau nicht abgeschlossen (${foreignText(e instanceof Error ? e.message : e)}). Nächster Versuch in fünf Minuten`);
    }
  }
  /** The gateway reports a different or restored database: reserve a rebuild (the first report after a fresh install of the app only stores the ID). */
  function newDatabase(/** @type {{ dbId: string|null, rolledBack: boolean }} */ info) {
    const old = read(DB_ID_KEY);
    if (info.rolledBack || (old && info.dbId && old !== info.dbId)) reserve(info.rolledBack ? 'Gast-Zugang zurückgespielt' : 'Gast-Zugang neu aufgebaut');
    if (info.dbId && info.dbId !== old) { try { settingRawSet(db, DB_ID_KEY, JSON.stringify(info.dbId)); } catch { /* disk full: next time */ } }
  }
  /** State for the UI: running, reserved, last report. @returns {Record<string, any>} */
  const status = () => ({ running: running, queued: reserved(), report: lastReport(), auto: String(getSettings().gateway_rebuild_auto ?? 1) !== '0' });
  /** State for the page: the same with English names (report and reservation are stored with the German ones). @returns {Record<string, any>} */
  const statusOut = () => {
    const s = status();
    return { running: s.running, reserved: reportOut(s.queued), report: reportOut(s.report), auto: s.auto };
  };
  return {
    run: runRebuild, reserve, checkReserved, newDatabase, status,
    /** Routes gateway/rebuild (admin only; function "guest_gateway"). */
    async handle(req, res, parts) {
      if (parts[1] !== 'rebuild' || parts.length !== 2 || !HttpError || !send || !readBody) return false;
      if (!featOn('guest_gateway')) throw new HttpError(404, 'Der Gast-Zugang ist unter Einstellungen › Funktionen ausgeschaltet');
      if (req.method === 'GET') { send(res, 200, statusOut()); return true; }
      if (req.method !== 'POST') return false;
      if ((await readBody(req))?.confirmed !== true) throw new HttpError(400, 'Neuaufbau bestätigen');
      try { send(res, 200, reportOut(await runRebuild({ reason: 'von Hand' }))); } catch (e) {
        if (e instanceof RebuildError) throw new HttpError(e.status, e.message);
        throw new HttpError(502, `Neuaufbau nicht abgeschlossen: ${foreignText(e instanceof Error ? e.message : e)}`);
      }
      return true;
    },
  };
}
