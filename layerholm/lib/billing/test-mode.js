// Routes of the test mode for selling: GET invoices/test-mode (state and counts), POST invoices/test-mode { action: 'start' | 'finish' }.
// Switching is for admins at the screen only (never with an API key). Going live saves a backup first and then deletes the test data in one transaction.
import { testActive, testSwitch, hasRealReceipts, testCounts, purgeTestData } from './test-data.js';

/** Why a test can no longer be started. */
const LOCKED_REASON = 'Du hast hier schon eine echte Rechnung oder Rechnungsnummer vergeben. Der Testmodus geht nur davor.';

/**
 * The counts of purgeTestData as words for the log: numbers only, no names.
 * @param {Record<string, number>} n
 * @returns {string}
 */
const countsText = (n) => `Rechnungen: ${n.invoices}, Korrekturen: ${n.corrections}, Zahlungen: ${n.payments}, Mahnungen: ${n.dunnings}, Kunden: ${n.customers}`;

/**
 * Recipient of every document mail in the test mode: the own address.
 * @param {Record<string, any>} settings
 * @param {string} mailFrom sender address of the mail settings
 * @returns {string}
 */
export const testRecipient = (settings, mailFrom) => String(settings.biz_email || mailFrom || '').trim();

/**
 * Routes of the test mode.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {import('../core/types.js').HttpErrorClass} ctx.HttpError
 * @param {import('../core/types.js').SendFn} ctx.send
 * @param {(req: any) => Promise<any>} ctx.readBody
 * @param {(fn: () => any) => any} ctx.transaction
 * @param {() => Promise<string>} ctx.backupBefore safety copy of the database
 * @param {() => string} ctx.recipient own mail address (empty = none)
 * @param {(level: string, area: string, text: string, user?: string|null) => void} ctx.logEvent
 * @returns {{ handle: (req: any, res: any, method: string) => Promise<boolean> }}
 */
export function createTestMode({ db, HttpError, send, readBody, transaction, backupBefore, recipient, logEvent }) {
  /** State as the pages show it. @returns {Record<string, any>} */
  function state() {
    const on = testActive(db), locked = !on && hasRealReceipts(db);
    return { on, allowed: !on && !locked, reason: locked ? LOCKED_REASON : '', recipient: recipient(), counts: testCounts(db) };
  }
  /** Switch the test on. @param {any} user @returns {Record<string, any>} */
  function start(user) {
    if (testActive(db)) return state();
    if (hasRealReceipts(db)) throw new HttpError(409, LOCKED_REASON);
    testSwitch(db, true);
    logEvent('info', 'Rechnungen', 'Testmodus eingeschaltet', user.name);
    return state();
  }
  /**
   * Go live: safety copy, then delete the test data. Without the copy nothing happens.
   * @param {any} body { confirm: true }
   * @param {any} user
   * @returns {Promise<Record<string, any>>}
   */
  async function finish(body, user) {
    if (body.confirm !== true) throw new HttpError(400, 'Bestätige zuerst, dass die App die Testdaten löschen soll');
    if (!testActive(db)) throw new HttpError(409, 'Der Testmodus ist nicht eingeschaltet');
    try { await backupBefore(); } catch (e) {
      throw new HttpError(409, `Die Sicherung davor ist fehlgeschlagen, deshalb hat die App nichts gelöscht: ${e.message}`);
    }
    // checked again: a second click may have finished while the copy was written
    if (!testActive(db)) throw new HttpError(409, 'Der Testmodus ist schon beendet');
    const deleted = transaction(() => purgeTestData(db));
    logEvent('info', 'Rechnungen', `Testmodus beendet, Testdaten gelöscht (${countsText(deleted)})`, user.name);
    return { ...state(), deleted };
  }
  /** GET/POST invoices/test-mode. @param {any} req @param {any} res @param {string} method @returns {Promise<boolean>} */
  async function handle(req, res, method) {
    if (method === 'GET') { send(res, 200, state()); return true; }
    if (method !== 'POST') return false;
    if (req.me?.role !== 'admin' || req.me.api) throw new HttpError(403, 'Den Testmodus schaltet nur ein Admin in der App um');
    const body = await readBody(req);
    if (body.action === 'start') { send(res, 200, start(req.me)); return true; }
    if (body.action === 'finish') { send(res, 200, await finish(body, req.me)); return true; }
    throw new HttpError(400, 'Unbekannte Aktion');
  }
  return { handle };
}
