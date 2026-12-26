// Printer lock: a person marks a printer as "do not use" with a reason (for example "nozzle clogged").
// The app then keeps the queue and print jobs away from that printer. Nothing is sent to the printer.
import { HttpError } from '../http/http-error.js';

/** Longest reason that is stored (characters). */
export const LOCK_REASON_MAX = 120;

/**
 * @typedef {object} PrinterLock
 * @property {string} reason Why the printer is locked
 * @property {string} by Name of the person who locked it
 * @property {string} at Time of locking (ISO)
 */

/**
 * Lock of one printer.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @returns {PrinterLock|null} null when the printer is free or unknown
 */
export function lockOf(db, printerId) {
  const row = /** @type {any} */ (db.prepare('SELECT lock_reason, locked_by, locked_at FROM printers WHERE id = ?').get(printerId));
  if (!row || !row.lock_reason) return null;
  return { reason: row.lock_reason, by: row.locked_by || '', at: row.locked_at || '' };
}

/**
 * Ids of all locked printers with their lock.
 * @param {import('../core/types.js').Db} db
 * @returns {Map<number, PrinterLock>}
 */
export function lockedPrinters(db) {
  const rows = /** @type {any[]} */ (db.prepare("SELECT id, lock_reason, locked_by, locked_at FROM printers WHERE COALESCE(lock_reason, '') <> ''").all());
  return new Map(rows.map((r) => [r.id, { reason: r.lock_reason, by: r.locked_by || '', at: r.locked_at || '' }]));
}

/**
 * Message for a locked printer, shown to the user.
 * @param {string} name Printer name
 * @param {PrinterLock} lock
 * @returns {string}
 */
export function lockText(name, lock) {
  return `${name} ist gesperrt: ${lock.reason}${lock.by ? ` (von ${lock.by})` : ''}. Hebe die Sperre auf, wenn der Drucker wieder frei ist`;
}

/**
 * Refuse to use a locked printer.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @param {string} name Printer name for the message
 * @returns {void}
 * @throws {HttpError} 409 when the printer is locked
 */
export function assertNotLocked(db, printerId, name) {
  const lock = lockOf(db, printerId);
  if (lock) throw new HttpError(409, lockText(name, lock));
}

/**
 * Lock a printer, or change the reason of an existing lock.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @param {unknown} reason Text from the user
 * @param {string} by Name of the user
 * @returns {PrinterLock}
 * @throws {HttpError} 400 when the printer is unknown or the reason is empty or too long
 */
export function lockPrinter(db, printerId, reason, by) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) throw new HttpError(400, 'Schreibe einen Grund für die Sperre');
  if (text.length > LOCK_REASON_MAX) throw new HttpError(400, `Der Grund darf höchstens ${LOCK_REASON_MAX} Zeichen haben`);
  const known = db.prepare('SELECT 1 AS ok FROM printers WHERE id = ?').get(printerId);
  if (!known) throw new HttpError(404, 'Drucker nicht gefunden');
  const at = new Date().toISOString();
  db.prepare('UPDATE printers SET lock_reason = ?, locked_by = ?, locked_at = ? WHERE id = ?').run(text, by, at, printerId);
  return { reason: text, by, at };
}

/**
 * Remove the lock of a printer.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @returns {boolean} true when there was a lock
 */
export function unlockPrinter(db, printerId) {
  const had = !!lockOf(db, printerId);
  db.prepare('UPDATE printers SET lock_reason = NULL, locked_by = NULL, locked_at = NULL WHERE id = ?').run(printerId);
  return had;
}

/**
 * Routes POST printer/lock { id, reason } (lock or change the reason) and DELETE printer/lock?id= (unlock). Admin and workshop may use them,
 * not view-only and not API keys (lib/auth/auth.js).
 * @param {{ db: import('../core/types.js').Db, getRow: Function, HttpError: import('../core/types.js').HttpErrorClass, readBody: Function, reply: Function, logEvent: Function,
 *   functionAn: (key: string) => boolean }} deps what the route table passes in
 * @returns {{ POST: (route: any) => Promise<boolean>, DELETE: (route: any) => boolean }}
 */
export function createLockRoutes({ db, getRow, HttpError: Err, readBody, reply, logEvent, functionAn }) {
  /** The printer to lock; feature must be on. @param {number} id @returns {any} */
  function lockable(id) {
    if (!functionAn('printer_lock')) throw new Err(403, 'Drucker sperren ist unter Einstellungen › Funktionen ausgeschaltet');
    const printer = getRow('printers', id);
    if (!printer || !printer.active) throw new Err(404, 'Drucker nicht gefunden');
    return printer;
  }
  /**
   * POST: lock a printer or change the reason.
   * @param {{ req: any, res: any }} route
   * @returns {Promise<boolean>}
   */
  async function post({ req, res }) {
    const body = await readBody(req);
    const printer = lockable(Number(body.id));
    const who = (req.me && req.me.name) || '';
    const lock = lockPrinter(db, printer.id, body.reason, who);
    logEvent('info', 'Drucker', `${printer.name} gesperrt: ${lock.reason}`, who || null);
    return reply(res, 200, lock);
  }
  /**
   * DELETE: remove the lock.
   * @param {{ req: any, res: any, url: URL }} route
   * @returns {boolean}
   */
  function remove({ req, res, url }) {
    const printer = lockable(Number(url.searchParams.get('id')));
    if (unlockPrinter(db, printer.id)) logEvent('info', 'Drucker', `${printer.name} wieder frei`, (req.me && req.me.name) || null);
    return reply(res, 200, { ok: true });
  }
  return { POST: post, DELETE: remove };
}
