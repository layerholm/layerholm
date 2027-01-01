// Booking from the incoming list: every order line has an id, the goods receipt sends it back, and the server alone
// takes the booked pieces off the entry. So two devices can never count a delivery twice, and a shortened line stays open.
import { randomUUID } from 'node:crypto';
import { round2 } from '../util/util.js';
import { HttpError } from '../http/http-error.js';
import { pieceCents, shippingShares, shippingWeights } from './goods-receipt.js';
import { paidOf } from './receipt-vat.js';
import { vatConfig } from './vat-price.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {Record<string, any>} Line line of a draft */

/** Length of a new line id */
const ID_LENGTH = 8;
/** Cents of a euro */
const CENTS = 100;

/**
 * Lines with a line_id each. Reading fills gaps by position (stable until saved), saving gives new and copied lines their own id.
 * @param {Line[]} items lines
 * @param {boolean} [save] true when the lines are about to be stored
 * @returns {Line[]}
 */
export function withLineIds(items, save = false) {
  const seen = new Set();
  return items.map((item, i) => {
    const kept = item?.line_id && !seen.has(item.line_id) ? item.line_id : null;
    const id = kept || (save ? randomUUID().slice(0, ID_LENGTH) : `i${i}`);
    seen.add(id);
    return { ...item, line_id: id };
  });
}

/**
 * Check and settle the incoming entry of a goods receipt.
 * @param {object} deps dependencies from createInflow
 * @param {import('../core/types.js').Db} deps.db database
 * @param {(table: string, id: number) => DbRow|null|undefined} deps.getRow read one record
 * @param {(value: any) => number|null} deps.parseMoney amount with comma
 * @param {(value: any) => number} deps.itemQuantity quantity of a line
 * @param {(draft: Line) => number} deps.draftTotal sum of a draft
 */
export function createIncomingBooking({ db, getRow, parseMoney, itemQuantity, draftTotal }) {
  /** Pieces per line id in the booked lines. @param {Line[]} items @returns {Map<string, number>} */
  function bookedPieces(items) {
    const pieces = new Map();
    for (const item of items) if (item?.line_id) pieces.set(item.line_id, (pieces.get(item.line_id) || 0) + itemQuantity(item.qty));
    return pieces;
  }

  /** What stays of an order line after k pieces; a price for the whole line is split to the cent. @param {Line} line @param {number} k @returns {Line[]} */
  function restOfLine(line, k) {
    const { arrived, arrived_qty, ...rest } = line;
    const qty = itemQuantity(rest.qty);
    if (k >= qty) return [];
    if (k <= 0) return [rest];
    if (rest.price_mode !== 'total') return [{ ...rest, qty: qty - k }];
    const price = parseMoney(rest.price) || 0;
    return [{ ...rest, qty: qty - k, price: String(round2(price - round2(price * k / qty))).replace('.', ',') }];
  }

  /** What stays of the order after the booked pieces. @param {Line[]} lines @param {Map<string, number>} pieces @returns {Line[]} */
  const restLines = (lines, pieces) => lines.flatMap((line) => restOfLine(line, pieces.get(line.line_id) || 0));

  /** Each piece of an open line, priced as booking it would split it. @param {Line} line @returns {import('./goods-receipt.js').ShippingPiece[]} */
  function linePieces(line) {
    const qty = itemQuantity(line.qty), price = parseMoney(line.price) || 0;
    const typed = line.price_mode === 'total' ? price : price * qty;
    const paid = paidOf(vatConfig(db), typed, line.vat_mode, line.vat_pct); // the booked pieces weigh with the amount paid as well
    return pieceCents(line.kind, qty, Math.round(paid * CENTS)).map((cents) => ({ cents, shippingIn: !!line.shipping_in }));
  }

  /**
   * Shipping this booking pays of what is open on the order, split like in one booking of everything; what stays is kept in delivery.left.
   * @param {NonNullable<ReturnType<typeof openDelivery>>} delivery from openDelivery
   * @param {import('./goods-receipt.js').ShippingPiece[]} booked the booked pieces
   * @param {number} sent shipping of the goods receipt in euros
   * @returns {number} euros
   */
  function shippingShare(delivery, booked, sent) {
    // nothing of the order is booked: it stays as it is, the receipt keeps its own shipping
    if (!delivery.pieces.size) return sent;
    // a part was booked since this receipt was loaded: its shipping field is out of date
    const open = Math.round((delivery.moved ? parseMoney(delivery.draft.shipping) || 0 : sent) * CENTS);
    const rest = restLines(delivery.lines, delivery.pieces).flatMap(linePieces);
    const paid = rest.length ? shippingShares(shippingWeights([...booked, ...rest]), open).slice(0, booked.length).reduce((sum, c) => sum + c, 0) : open;
    delivery.left = (open - paid) / CENTS;
    return paid / CENTS;
  }

  /**
   * The entry a goods receipt comes from, checked against what is still open.
   * @param {Line} body goods receipt with incoming_id
   * @returns {{ id: number, draft: Line, lines: Line[], pieces: Map<string, number>, moved: boolean, left: number,
   *   share: (booked: import('./goods-receipt.js').ShippingPiece[], sent: number) => number }|null} null without incoming_id
   * @throws {HttpError} 409 if the entry is gone, or (unless allow_duplicate) more is booked than is open
   */
  function openDelivery(body) {
    const id = Number(body.incoming_id);
    if (!id) return null;
    const row = getRow('incoming', id) || entryFormerly(id);
    if (!row) throw new HttpError(409, 'Diese Lieferung ist schon gebucht oder nicht mehr unter „Unterwegs“.');
    let draft = /** @type {Line} */ ({});
    try { draft = JSON.parse(row.draft) || {}; } catch { /* broken draft: nothing to compare with */ }
    const lines = withLineIds(Array.isArray(draft.items) ? draft.items : []);
    const pieces = bookedPieces(Array.isArray(body.items) ? body.items : []);
    if (lines.length && !body.allow_duplicate) refuseOver(lines, pieces);
    const delivery = { id: row.id, draft, lines, pieces, moved: row.id !== id, left: 0,
      share: (/** @type {import('./goods-receipt.js').ShippingPiece[]} */ booked, /** @type {number} */ sent) => shippingShare(delivery, booked, sent) };
    return delivery;
  }

  /** The entry that holds the rest of this one (it moved when a part was booked). @param {number} id @returns {DbRow|undefined} */
  const entryFormerly = (id) => db.prepare(`SELECT i.* FROM incoming i, json_each(CASE WHEN json_valid(i.draft) THEN i.draft ELSE '{}' END, '$.former_ids') f
    WHERE f.value = ?`).get(id);

  /**
   * Store what stays under a new number. An app page from before the update goes on to shorten or delete the entry it booked from;
   * its number is gone by then, so it cannot take the open rest with it.
   * @param {number} id entry so far
   * @param {Line} draft rest
   * @returns {number} new number
   */
  function moveRest(id, draft) {
    const next = { ...draft, former_ids: [...(draft.former_ids || []), id] };
    const moved = db.prepare(`INSERT INTO incoming (created_at, date, shop, order_no, total, draft, note, expected)
      SELECT created_at, date, shop, order_no, ?, ?, note, expected FROM incoming WHERE id = ?`).run(draftTotal(next), JSON.stringify(next), id);
    db.prepare('DELETE FROM incoming WHERE id = ?').run(id);
    return Number(moved.lastInsertRowid);
  }

  /** Ask before more pieces of a line are booked than are still open. @param {Line[]} lines @param {Map<string, number>} pieces @returns {void} */
  function refuseOver(lines, pieces) {
    for (const [lineId, count] of pieces) {
      const line = lines.find((x) => x.line_id === lineId), open = line ? itemQuantity(line.qty) : 0;
      if (count <= open) continue;
      const text = open ? `Von dieser Position sind nur noch ${open} Stück offen, du buchst ${count}.` : 'Diese Position der Bestellung ist schon gebucht.';
      throw Object.assign(new HttpError(409, text), { duplicate: true });
    }
  }

  /**
   * Take the booked pieces off the entry; an empty entry goes, the shipping not paid yet stays with the rest.
   * @param {NonNullable<ReturnType<typeof openDelivery>>} delivery from openDelivery, after its share was taken
   * @returns {{ id: number, rest: number }} pieces still on the way
   */
  function settleDelivery({ id, draft, lines, pieces, left }) {
    /** Pieces of the lines. */
    const count = (/** @type {Line[]} */ list) => list.reduce((n, line) => n + itemQuantity(line.qty), 0);
    // lines the app cannot name (an old draft, or only new lines) leave the order as it is
    if (lines.length && !pieces.size) return { id, rest: count(lines) };
    const rest = restLines(lines, pieces), shipping = left ? left.toFixed(2).replace('.', ',') : '';
    // shipping_done: a part is booked, so its order number is too
    if (rest.length) return { id: moveRest(id, { ...draft, items: rest, shipping, shipping_done: true }), rest: count(rest) };
    db.prepare('DELETE FROM incoming WHERE id = ?').run(id);
    return { id, rest: 0 };
  }

  return { openDelivery, settleDelivery };
}
