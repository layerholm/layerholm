// Note slip per printer (feature printer_memo): a short text with date and name, shown on the tile, the printer page and before a start.
// The text lives in printers.notes, which older data may already hold (import, API, demo): it then shows as a slip without date and name.
// Ticking a slip off keeps the text and only sets notes_done, so nothing is lost. Only signed-in accounts see it, never guests.
import { HttpError } from '../http/http-error.js';

/** @typedef {{ text: string, at: string, by: string }} PrinterMemo */

/** Longest slip that can be written here (characters). Longer old texts stay as they are. */
export const MEMO_MAX = 500;

/**
 * The open slip of a printer row.
 * @param {{ notes?: string|null, notes_at?: string|null, notes_by?: string|null, notes_done?: string|null }} row
 * @returns {PrinterMemo|null} null = no text or ticked off
 */
export function memoOf(row) {
  const text = String(row.notes || '').trim();
  if (!text || row.notes_done) return null;
  return { text, at: row.notes_at || '', by: row.notes_by || '' };
}

/**
 * A text changed somewhere else (import, API): date, name and "ticked off" belong to the old text.
 * @param {Record<string, any>} existing printer before
 * @param {Record<string, any>} change fields to write, gets the empty stamps
 * @returns {void}
 */
export function forgetMemoStamp(existing, change) {
  if ('notes' in change && change.notes !== existing.notes) Object.assign(change, { notes_at: null, notes_by: null, notes_done: null });
}

/**
 * Write the slip of a printer.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @param {unknown} input text from the user
 * @param {string} by name of the user
 * @returns {{ memo: PrinterMemo, replaced: string }} replaced = earlier text that this one overwrites
 */
function writeMemo(db, printerId, input, by) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) throw new HttpError(400, 'Schreib etwas auf den Zettel');
  if (text.length > MEMO_MAX) throw new HttpError(400, `Der Zettel fasst höchstens ${MEMO_MAX} Zeichen`);
  const row = /** @type {any} */ (db.prepare('SELECT notes FROM printers WHERE id = ?').get(printerId));
  const at = new Date().toISOString();
  db.prepare('UPDATE printers SET notes = ?, notes_at = ?, notes_by = ?, notes_done = NULL WHERE id = ?').run(text, at, by, printerId);
  const old = String(row?.notes || '').trim();
  return { memo: { text, at, by }, replaced: old === text ? '' : old };
}

/**
 * Tick the slip off.
 * @param {import('../core/types.js').Db} db
 * @param {number} printerId
 * @param {unknown} seen text the person saw: another device may have written a new one in between
 * @returns {string} the ticked off text
 */
function tickMemo(db, printerId, seen) {
  const memo = memoOf(/** @type {any} */ (db.prepare('SELECT notes, notes_done FROM printers WHERE id = ?').get(printerId)) || {});
  if (!memo || memo.text !== String(seen || '').trim()) throw new HttpError(409, 'Der Zettel hat sich geändert. Lade die Seite neu');
  db.prepare('UPDATE printers SET notes_done = ? WHERE id = ?').run(new Date().toISOString(), printerId);
  return memo.text;
}

/**
 * Route POST printer/note { id, text } writes the slip, { id, done: true, seen } ticks it off.
 * @param {{ db: any, getRow: Function, readBody: Function, reply: Function, logEvent: Function, functionAn: (key: string) => boolean }} deps
 * @returns {{ POST: (route: { req: any, res: any }) => Promise<any> }}
 */
export function createMemoRoutes({ db, getRow, readBody, reply, logEvent, functionAn }) {
  /**
   * Write or tick off.
   * @param {{ req: any, res: any }} route
   */
  async function post({ req, res }) {
    if (!functionAn('printer_memo')) throw new HttpError(403, 'Der Notizzettel ist unter Einstellungen › Funktionen ausgeschaltet');
    const body = await readBody(req);
    const printer = getRow('printers', Number(body.id));
    if (!printer || !printer.active) throw new HttpError(404, 'Drucker nicht gefunden');
    const who = req.me?.name || '';
    if (body.done === true) {
      logEvent('info', 'Drucker', `${printer.name}: Zettel erledigt: ${tickMemo(db, printer.id, body.seen)}`, who || null);
      return reply(res, 200, { ok: true });
    }
    const { memo, replaced } = writeMemo(db, printer.id, body.text, who);
    if (replaced) logEvent('info', 'Drucker', `${printer.name}: Zettel ersetzt, vorher: ${replaced}`, who || null);
    return reply(res, 200, memo);
  }
  return { POST: post };
}
