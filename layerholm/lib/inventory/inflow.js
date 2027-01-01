// Incoming: ordered but not there yet (table incoming = draft of the goods receipt; booked only on arrival).
import { paidOf } from './receipt-vat.js';
import { vatConfig } from './vat-price.js';
import { round2, today } from '../util/util.js';
import { draftPhotos, draftWithoutPhotos } from './incoming-photos.js';
import { createIncomingBooking, withLineIds } from './incoming-booking.js';
import { HttpError, mustExist } from '../http/http-error.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {import('./goods-receipt.js').ReceiptItem} ReceiptItem line of a goods receipt (or incoming draft) */
/** @typedef {import('../core/types.js').AppRequest} AppRequest request with the signed-in user */
/** @typedef {import('node:http').ServerResponse & { staticPage?: boolean }} AppResponse response */

/**
 * List, save, delete incoming and the route /api/incoming.
 * @param {object} deps dependencies from server.js
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['parseMoney']} deps.parseMoney from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables-rules.js').createTablesCreate>['itemQuantity']} deps.itemQuantity from createTablesCreate
 * @param {import('../core/types.js').Db} deps.db database
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['cleanValue']} deps.cleanValue from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['getRow']} deps.getRow from createTablesAccess
 * @param {ReturnType<typeof import('../db/trash.js').createTrash>} deps.trash trash
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['germanDate']} deps.germanDate from createTablesAccess
 * @param {import('../core/types.js').SendFn} deps.send send a JSON response (lib/http/http-answer.js send)
 * @param {import('../core/types.js').ReadBodyFn} deps.readBody read the request body as JSON (lib/http/http-answer.js readBody)
 */
export function createInflow({ parseMoney, itemQuantity, db, cleanValue, getRow, trash, germanDate, send, readBody }) {
  // ---------- Incoming: ordered but not there yet ----------
  // The draft of the goods receipt is stored (table incoming, lib/db/schema.js); it is booked only when the goods have arrived.
  /**
   * Returns the price of the whole line.
   * @param {ReceiptItem} item line of a draft
   * @returns {number} price of the whole line
   */
  function draftLineTotal(item) {
    const price = parseMoney(item.price) || 0;
    const typed = item.price_mode === 'total' ? price : price * itemQuantity(item.qty);
    return paidOf(vatConfig(db), typed, (/** @type {any} */ (item)).vat_mode, (/** @type {any} */ (item)).vat_pct);
  }

  /**
   * Returns the sum of all lines plus shipping.
   * @param {{ items?: ReceiptItem[], shipping?: number|string }} draft draft of a goods receipt
   * @returns {number} sum of all lines plus shipping
   */
  function draftTotal(draft) {
    const items = Array.isArray(draft.items) ? draft.items : [];
    const sum = items.reduce((total, item) => total + draftLineTotal(item), 0);
    const { shipping_vat_mode: mode, shipping_vat_pct: pct } = /** @type {any} */ (draft);
    return round2(sum + paidOf(vatConfig(db), parseMoney(draft.shipping) || 0, mode, pct));
  }

  /**
   * Returns all incoming entries, draft as object (null if unreadable)
   * @returns {DbRow[]} all incoming entries, draft as object (null if unreadable)
   */
  function listIncoming() {
    return db.prepare('SELECT * FROM incoming ORDER BY COALESCE(date, created_at) DESC, id DESC').all()
      .map((r) => {
        let d = null;
        try { d = JSON.parse(draftWithoutPhotos(r.draft)); } catch { /* broken draft: show as null instead of letting the list fail */ }
        if (d && Array.isArray(d.items)) d.items = withLineIds(d.items);
        return { ...r, draft: d };
      });
  }

  /**
   * Create or change an incoming entry.
   * @param {{ draft: Record<string, any>, note?: string, expected?: string }} body draft, note, expected date
   * @param {number|null} [id] existing entry (null = new)
   * @param {Record<string, string>} [photos] new images for the lines (only the server passes them)
   * @returns {DbRow} saved entry
   * @throws {HttpError} 400 without lines, 404 for an unknown ID
   */
  function saveIncoming(body, id = null, photos = {}) {
    const d = body && body.draft;
    if (!d || !Array.isArray(d.items) || !d.items.length) throw new HttpError(400, 'Keine Positionen');
    const stored = id ? getRow('incoming', id)?.draft : undefined;
    const clean = {
      ...d, items: withLineIds(d.items, true), ki: d.ki ? { ...d.ki, next: undefined } : undefined, incoming_id: undefined,
      former_ids: id ? d.former_ids : undefined,
      photos: draftPhotos(stored, photos, d.items),
    };
    const row = {
      date: cleanValue('date', d.date, 'date') || today(), shop: cleanValue('text', d.shop, 'shop'), order_no: cleanValue('text', d.order_no, 'order_no'),
      total: draftTotal(d), draft: JSON.stringify(clean), note: cleanValue('text', body.note, 'note'), expected: cleanValue('date', body.expected, 'expected'),
    };
    if (id) {
      if (!getRow('incoming', id)) throw new HttpError(404, 'Nicht gefunden');
      // a field the request does not send stays; an empty one clears it
      const old = /** @type {DbRow} */ (getRow('incoming', id)), keep = (/** @type {'note'|'expected'} */ key) => (key in body ? row[key] : old[key]);
      db.prepare('UPDATE incoming SET date = ?, shop = ?, order_no = ?, total = ?, draft = ?, note = ?, expected = ? WHERE id = ?')
        .run(row.date, row.shop, row.order_no, row.total, row.draft, keep('note'), keep('expected'), id);
      return getRow('incoming', id);
    }
    const r = db.prepare('INSERT INTO incoming (date, shop, order_no, total, draft, note, expected) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.date, row.shop, row.order_no, row.total, row.draft, row.note, row.expected);
    return getRow('incoming', Number(r.lastInsertRowid));
  }

  /**
   * Delete an incoming entry, always into the trash. ?booked=1 comes only from an app page from before the update, after booking: the
   * server has taken the booked pieces off itself, so whatever it could not tell apart must stay recoverable.
   * @param {number} id incoming entry
   * @returns {number|null} trash ID
   * @throws {HttpError} 404 if it does not exist
   */
  function deleteIncoming(id) {
    const row = mustExist(getRow('incoming', id), 'Nicht gefunden');
    const trashId = trash.put('incoming', `Unterwegs:${row.shop || 'ohne Shop'} vom ${germanDate(row.date || '')}`, { incoming: [row] });
    db.prepare('DELETE FROM incoming WHERE id = ?').run(id);
    return trashId;
  }

  /**
   * Incoming (ordered, not there yet).
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {number|null} id incoming entry
   * @returns {Promise<boolean>} true if the request was answered
   */
  async function handleIncoming(req, res, id) {
    const method = req.method;
    if (method === 'GET' && !id) { send(res, 200, listIncoming()); return true; }
    if (method === 'POST' && !id) { send(res, 201, saveIncoming(await readBody(req))); return true; }
    if (method === 'PUT' && id) { send(res, 200, saveIncoming(await readBody(req), id)); return true; }
    if (method === 'DELETE' && id) { send(res, 200, { ok: true, trash_id: deleteIncoming(id) }); return true; }
    return false;
  }

  const booking = createIncomingBooking({ db, getRow, parseMoney, itemQuantity, draftTotal });

  return { listIncoming, saveIncoming, handleIncoming, ...booking };
}
