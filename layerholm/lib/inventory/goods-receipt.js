// Goods receipt: book a document (spools, hotends, costs, distribute shipping), import (CSV/Excel/consumption), list of
// Goods receipts, deleting and "back to incoming", plus the routes /api/receipt, /api/import, /api/purchases.
import { addShippingNet, asTyped, joinShipping, markUnits, paidAndNet, readVat, shippingColumns } from './receipt-vat.js';
import { vatConfig } from './vat-price.js';
import { today, round2, DEFAULT_SPOOL_G, errorText, parseAmount, germanDay } from '../util/util.js';
import { addDays } from '../util/time-units.js';
import { HttpError, mustExist } from '../http/http-error.js';
import { HOTEND_STATUS } from '../db/tables.js';
import { claimSlot } from '../printers/hotend-place.js';
import { once, refuseBookedNumber } from '../db/duplicate-lock.js';
import { trashChildRows } from '../db/trash.js';
import { bookSpoolPhoto, takeSpoolPhotos } from './incoming-photos.js';
import { multicolorText } from '../core/terms.js';
import { smallPartOfLine, partStockBook, partStockReturn } from './small-part-list.js';
import { detachExpenses } from './accessory-moves.js';
import { knownKind } from './own-kinds.js';
import { restoreKept, receiptExpenses, moveExpensesOut, spoolLine, hotendLine, groupIntoLines } from './receipt-carry.js';

/** Why a hotend that is not in stock cannot go back to incoming */
const HOTEND_USE = { installed: 'schon verbaut', defective: 'als defekt markiert', retired: 'schon ausgemustert' };
/** "in a multicolor unit" with the current name (AMS, CFS …). @returns {string} */
const inOneUnit = () => multicolorText('in einer Mehrfarb-Einheit');

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {import('../core/types.js').AppRequest} AppRequest request with the logged-in user */
/** @typedef {import('node:http').ServerResponse & { staticPage?: boolean }} AppResponse response */

/** Maximum quantity per line of a goods receipt */
const MAX_RECEIPT_QTY = 200;
/**
 * Check a line of a goods receipt (check run 9, F9e-05/A9e-06): quantity 0, −1 or "abc" silently became 1 piece, weight "abc"
 * silently 1000 g, a negative unit price a negative expense. Empty fields stay allowed (defaults).
 * @param {Record<string, any>} item Position
 * @param {number} idx index (for the message)
 * @returns {unknown} the quantity as it came (for itemQuantity)
 */
function positionCheck(item, idx) {
  /** empty = not given (then the default applies) @param {unknown} v @returns {boolean} */
  const empty = (/** @type {unknown} */ v) => v === undefined || v === null || v === '';
  const nr = `Position ${idx + 1}`;
  if (!empty(item.qty) && !/^\d{1,4}$/.test(String(item.qty).trim())) throw new HttpError(400, `${nr}: Menge als ganze Zahl ab 1`);
  if (!empty(item.qty) && Number(String(item.qty).trim()) < 1) throw new HttpError(400, `${nr}: Menge als ganze Zahl ab 1`);
  if (!empty(item.weight_g) && !(parseAmount(item.weight_g) > 0)) throw new HttpError(400, `${nr}: Gewicht in Gramm`);
  if (!empty(item.price) && parseAmount(item.price) < 0) throw new HttpError(400, `${nr}: Preis nicht negativ. Gutschriften als eigene Buchung erfassen`);
  return item.qty;
}
/**
 * Receipt date at most tomorrow (F9e-05: 3026 went through and then stood on top of every list for years).
 * @param {string|null} date date read
 * @returns {string|null}
 */
function receiptDate(date) {
  if (date && date > addDays(today(), 1)) throw new HttpError(400, 'Das Belegdatum liegt in der Zukunft');
  return date;
}
/** cents per euro */
const CENTS = 100;

/**
 * @typedef {object} ReceiptItem a line in the goods receipt (or in the incoming draft)
 * @property {'spool'|'hotend'|'expense'} [kind] kind (default: spool)
 * @property {number|string} [qty] quantity
 * @property {number|string} [price] price per piece or in total
 * @property {'unit'|'total'} [price_mode] 'total' = price applies to the whole line
 * @property {string} [description] description (accessories/other)
 * @property {string} [manufacturer]
 * @property {string} [material]
 * @property {string} [color]
 * @property {number} [shopping_id] shopping-list entry the line was taken from
 * @property {Record<string, any>} [keep] what a line from "back to incoming" writes back (lib/inventory/receipt-carry.js)
 */

/**
 * @typedef {object} ReceiptHead header data of a goods receipt
 * @property {string} date
 * @property {string|null} shop
 * @property {number} shipping shipping costs in euros
 * @property {boolean} distribute distribute shipping over the pieces
 * @property {string|null} notes
 * @property {string|null} orderNo
 * @property {ReturnType<typeof shippingColumns>} [columns] shipping as it is stored (paid, without VAT, kind, rate)
 */
/** @typedef {{ kind: 'spools'|'hotends'|'expenses', rec: any, photoRef?: string, line?: any, occupantTo?: string, keep?: any, shippingIn?: boolean }} ReceiptUnit
 *   one piece to be booked individually */
/** @typedef {{ cents: number, shippingIn?: boolean }} ShippingPiece price of a piece, and whether it holds its shipping already */

/**
 * Weights of a shipping split: a piece that holds its shipping already (back from a receipt, lib/inventory/receipt-carry.js) takes none,
 * unless there is no other piece.
 * @param {ShippingPiece[]} pieces
 * @returns {number[]}
 */
export function shippingWeights(pieces) {
  const all = pieces.every((p) => p.shippingIn);
  return pieces.map((p) => (p.shippingIn && !all ? 0 : p.cents));
}

/**
 * Split shipping in cents proportionally by weights – largest remainder method: round down first, then the remaining cents
 * to the pieces with the largest remainder. This way the sum is exact and no share becomes negative (formerly the last
 * piece got the rest, so with 5 × 10 € and 3 cents shipping it got −1 cent).
 * @param {number[]} weights weights per piece (price in cents); all 0 = evenly
 * @param {number} shipCents shipping in cents (integer, ≥ 0)
 * @returns {number[]} share per piece in cents
 */
export function shippingShares(weights, shipCents) {
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  const exact = weights.map((w) => (sum > 0 ? (shipCents * Math.max(0, w)) / sum : shipCents / weights.length));
  const shares = exact.map(Math.floor);
  let left = shipCents - shares.reduce((s, c) => s + c, 0);
  const byRest = exact.map((x, i) => ({ i, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of byRest) {
    if (left <= 0) break;
    shares[i] += 1; left -= 1;
  }
  return shares;
}

/**
 * Price of each piece a line becomes when booked: accessories stay one, the others split to the cent, the rest on the last ones.
 * @param {string|undefined} kind kind of the line
 * @param {number} qty quantity
 * @param {number} cents price of the whole line in cents
 * @returns {number[]} cents per piece
 */
export function pieceCents(kind, qty, cents) {
  if (kind === 'expense') return [cents];
  const base = Math.floor(cents / qty), extra = cents - base * qty;
  return Array.from({ length: qty }, (_, i) => base + (i >= qty - extra ? 1 : 0));
}

/**
 * Break the items of a goods receipt booking into units and distribute the shipping.
 * Returns: receiptUnits, distributeShipping.
 * @param {{ cleanRecord: any, applyStatusRules: any, toCents: any, itemQuantity: any, parseMoney: any,
 *   config: () => ReturnType<typeof vatConfig> }} deps what is needed from the main part
 */
function createReceiptUnits(deps) {
  const { cleanRecord, applyStatusRules, toCents, itemQuantity, parseMoney, config } = deps;
  /**
   * Accessories / other: one expense row per line.
   * @param {ReceiptItem & Record<string, any>} item Position
   * @param {number} position running number (for error messages)
   * @param {number} qty quantity
   * @param {number} total total price of the line
   * @param {ReceiptHead} head header data
   * @returns {ReceiptUnit}
   * @throws {HttpError} 400 if the description is missing
   */
  function expenseUnit(item, position, qty, total, head) {
    const description = String(item.description || '').trim();
    if (!description) throw new HttpError(400, `Position ${position}: Bezeichnung fehlt`);
    const rec = cleanRecord('expenses', {
      description: qty > 1 ? `${description} (${qty} Stück)` : description,
      category: item.category || 'Zubehör',
      price: round2(total), date: item.date || head.date, shop: item.shop || head.shop, notes: item.notes, order_no: item.order_no || head.orderNo,
      warranty_until: item.warranty_until || null, counts_for_print: item.counts_for_print,
      // spare part from a repair case (lib/core/repair.js): costs count at the printer
      printer_id: item.printer_id || null,
    }, false);
    // pack content for the accessories stock (lib/inventory/accessories.js): unit price = price ÷ quantity, the expense stays one cost row
    return { kind: 'expenses', rec: { ...rec, pack_qty: Math.max(1, Math.round(qty) || 1) }, line: item, keep: item.keep };
  }

  /**
   * One piece (spool or hotend) of a line with its share of the price.
   * @param {'spools'|'hotends'} kind table
   * @param {ReceiptItem & Record<string, any>} item line
   * @param {number} priceCents price of this piece in cents
   * @param {ReceiptHead} head header data
   * @returns {ReceiptUnit}
   */
  function stockUnit(kind, item, priceCents, head) {
    const rec = cleanRecord(kind, { ...item, price: priceCents / CENTS }, false);
    rec.purchase_date = rec.purchase_date || head.date;
    if (head.shop && !rec.shop) rec.shop = head.shop;
    if (kind === 'spools') {
      if (!rec.weight_g) rec.weight_g = DEFAULT_SPOOL_G;
      rec.status = 'new';
      // new spools almost always come shrink-wrapped – can be deselected per line ("sealed")
      rec.sealed = item.sealed === false || item.sealed === 0 || item.sealed === '0' ? 0 : 1;
    } else {
      rec.status = item.status && HOTEND_STATUS.includes(item.status) ? item.status : 'stock';
    }
    applyStatusRules(kind, rec);
    return { kind, rec, photoRef: kind === 'spools' ? item.photo_ref : undefined, occupantTo: item.occupant_to };
  }

  /**
   * Resolve a line into pieces; the price is distributed to the cent, the rest on the last pieces.
   * @param {ReceiptItem & Record<string, any>} item line (spool or hotend)
   * @param {number} qty quantity
   * @param {number} total total price of the line
   * @param {ReceiptHead} head header data
   * @returns {ReceiptUnit[]}
   */
  function stockUnits(item, qty, total, head) {
    const kind = item.kind === 'hotend' ? 'hotends' : 'spools';
    return pieceCents(item.kind, qty, toCents(total)).map((cents, i) => {
      const unit = stockUnit(kind, item, cents, head);
      // what only one piece can have goes to the first one
      if (i === 0) unit.keep = item.keep;
      else if (kind === 'hotends') unit.rec.serial = null;
      return unit;
    });
  }

  /**
   * Resolve lines into individual pieces.
   * @param {ReceiptItem[]} items lines
   * @param {ReceiptHead} head header data
   * @returns {ReceiptUnit[]}
   * @throws {HttpError} 400 for too large a quantity
   */
  function receiptUnits(items, head) {
    const units = [], settings = config();
    items.forEach((item, idx) => {
      const qty = itemQuantity(positionCheck(item, idx));
      if (qty > MAX_RECEIPT_QTY) throw new HttpError(400, `Position ${idx + 1}: Menge zu groß`);
      const price = parseMoney(item.price) || 0;
      const vat = readVat(settings, (/** @type {any} */ (item)).vat_mode, (/** @type {any} */ (item)).vat_pct);
      const typed = item.price_mode === 'total' ? price : price * qty;
      const { total, net } = paidAndNet(typed, typed ? vat : null);
      const made = item.kind === 'expense' ? [expenseUnit(item, idx + 1, qty, total, head)] : stockUnits(item, qty, total, head);
      if (net !== null) markUnits(made, pieceCents(item.kind, qty, toCents(net)), /** @type {any} */ (vat));
      units.push(...made.map((unit) => ({ ...unit, shippingIn: !!(/** @type {any} */ (item)).shipping_in })));
    });
    return units;
  }

  /**
   * Distribute shipping proportionally to the price over the pieces (evenly without prices), exact to the cent and never negative.
   * @param {ReceiptUnit[]} units pieces (prices are increased)
   * @param {{ shipping: number, shipping_net?: number|null }} shipping shipping costs in euros, paid and (if said) without VAT
   * @returns {void}
   */
  function distributeShipping(units, shipping) {
    const weights = shippingWeights(units.map((unit) => ({ cents: toCents(unit.rec.price), shippingIn: unit.shippingIn })));
    const shares = shippingShares(weights, toCents(shipping.shipping));
    const net = shipping.shipping_net ?? null;
    addShippingNet(units, shares, net === null ? null : shippingShares(weights, toCents(net)));
    units.forEach((unit, i) => { unit.rec.price = round2(unit.rec.price + shares[i] / CENTS); });
  }

  return { receiptUnits, distributeShipping };
}

/**
 * Book a goods receipt (document): read the header, form pieces, distribute shipping, write.
 * @param {object} deps dependencies from server.js
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['cleanValue']} deps.cleanValue from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['cleanRecord']} deps.cleanRecord from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['applyStatusRules']} deps.applyStatusRules from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables-rules.js').createTablesCreate>['itemQuantity']} deps.itemQuantity from createTablesCreate
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['parseMoney']} deps.parseMoney from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['insert']} deps.insert from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables-rules.js').createTablesChecks>['inheritHex']} deps.inheritHex from createTablesChecks
 * @param {ReturnType<typeof import('../db/tables-rules.js').createTablesCreate>['tickShopping']} deps.tickShopping from createTablesCreate
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 * @param {import('../core/types.js').Db} deps.db database
 */
export function createReceiptBooking({ db, cleanValue, cleanRecord, applyStatusRules, itemQuantity, parseMoney, insert, inheritHex, tickShopping, transaction }) {
  /**
   * Returns the rounded amount in cents.
   * @param {number} euros amount in euros
   * @returns {number} rounded amount in cents
   */
  const toCents = (euros) => Math.round(euros * CENTS);

  /**
   * Read the header data of the goods receipt from the input.
   * @param {Record<string, any>} body input (date, shop, shipping, distribute_shipping, notes, order_no)
   * @returns {ReceiptHead}
   */
  function readReceiptHead(body) {
    const shipping = cleanValue('price', body.shipping, 'shipping'); // shipping never negative, unreadable input gives 400 instead of a silent 0 (F9d-02/F9d-08)
    return {
      date: receiptDate(cleanValue('date', body.date, 'date')) || today(),
      shop: cleanValue('text', body.shop, 'shop'),
      shipping,
      distribute: !!body.distribute_shipping && shipping > 0,
      notes: cleanValue('text', body.notes, 'notes'),
      orderNo: cleanValue('text', body.order_no, 'order_no'),
    };
  }

  /** What the VAT switch and its settings say right now. */
  const config = () => vatConfig(db);
  const { receiptUnits, distributeShipping } = createReceiptUnits({ cleanRecord, applyStatusRules, toCents, itemQuantity, parseMoney, config });

  /**
   * Save the goods receipt and all pieces, then tick off the shopping list.
   * @param {ReceiptHead} head header data
   * @param {ReceiptUnit[]} units pieces
   * @param {ReceiptItem[]} items lines (for the shopping list)
   * @returns {{ purchase_id: number, spools: number, hotends: number, expenses: number, shopping_done: number }}
   */
  function writeReceipt(head, units, items) {
    const purchaseId = insert('purchases', {
      date: head.date, shop: head.shop, ...head.columns, shipping_distributed: head.distribute ? 1 : 0, notes: head.notes, order_no: head.orderNo,
    });
    const count = { spools: 0, hotends: 0, expenses: 0 };
    for (const unit of units) {
      // a kind deleted since the line was drafted (the draft and "Unterwegs" keep it) is dropped
      if (unit.rec.custom_kind) unit.rec.custom_kind = knownKind(db, unit.rec.custom_kind);
      if (unit.kind === 'spools') inheritHex(unit.rec);
      else if (unit.kind === 'hotends') claimSlot(db, unit.rec, {}, unit.occupantTo);
      // before the list is ticked off below: a line that buys a small part books into its stock
      const part = unit.line ? smallPartOfLine(db, unit.line) : null;
      const id = insert(unit.kind, { ...unit.rec, ...(part && { category: part.category }), ...(part?.part_id && { part_id: part.part_id }), purchase_id: purchaseId });
      if (part?.part_id) partStockBook(db, id, part.part_id, unit.rec.pack_qty);
      bookSpoolPhoto(db, id, unit.photoRef);
      restoreKept(db, unit.kind, id, unit.rec, unit.keep);
      count[unit.kind]++;
    }
    const shoppingDone = tickShopping(items);
    return { purchase_id: purchaseId, ...count, shopping_done: shoppingDone };
  }

  /**
   * A delivery from "incoming" pays its share of the order's shipping, plus what the shop charged for this one on top.
   * @param {ReceiptHead} head header data (shipping is changed)
   * @param {Record<string, any>} body input (extra_shipping, distribute_shipping)
   * @param {ReceiptUnit[]} units pieces of this booking
   * @param {NonNullable<ReturnType<ReturnType<typeof import('./inflow.js').createInflow>['openDelivery']>>} delivery from openDelivery
   * @returns {void}
   */
  function payDelivery(head, body, units, delivery) {
    const extra = cleanValue('price', body.extra_shipping, 'extra_shipping') || 0;
    head.shipping = round2(delivery.share(units.map((unit) => ({ cents: toCents(unit.rec.price), shippingIn: unit.shippingIn })), head.shipping || 0) + extra);
    head.distribute = !!body.distribute_shipping && head.shipping > 0;
  }

  /**
   * Goods receipt: book several lines at once.
   * @param {Record<string, any>} body { date, shop, shipping, distribute_shipping, notes, order_no, items: [...] }
   * @param {boolean} [useTx=true] false if a transaction is already running (import)
   * @param {Parameters<typeof payDelivery>[3]|null} [delivery] the entry of "incoming" the goods come from
   * @returns {{ purchase_id: number, spools: number, hotends: number, expenses: number, shopping_done: number }}
   */
  function bookReceipt(body, useTx = true, delivery = null) {
    const head = readReceiptHead(body);
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) throw new HttpError(400, 'Keine Positionen');
    const units = receiptUnits(items, head);
    if (delivery) payDelivery(head, body, units, delivery);
    // after the share of an order was worked out on the typed amounts
    head.columns = shippingColumns(head.shipping, readVat(config(), body.shipping_vat_mode, body.shipping_vat_pct));
    if (head.distribute) distributeShipping(units, head.columns);
    const write = () => writeReceipt(head, units, items);
    return useTx ? transaction(write) : write();
  }

  return { bookReceipt };
}

/**
 * Import of consumption and data, list of goods receipts, delete a goods receipt.
 * @param {object} deps dependencies from server.js
 * @param {import('../core/types.js').Db} deps.db database
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 * @param {ReturnType<typeof createReceiptBooking>['bookReceipt']} deps.bookReceipt from createReceiptBooking
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['insert']} deps.insert from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['cleanRecord']} deps.cleanRecord from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['cleanValue']} deps.cleanValue from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables-rules.js').createTablesCreate>['itemQuantity']} deps.itemQuantity from createTablesCreate
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['getRow']} deps.getRow from createTablesAccess
 * @param {ReturnType<typeof import('../db/trash.js').createTrash>} deps.trash trash
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['germanDate']} deps.germanDate from createTablesAccess
 * @param {(spool: DbRow) => void} deps.reelGiveBack the spool a sample is wound on goes back into the stock
 */
export function createGoodsReceiptList({ db, transaction, bookReceipt, insert, cleanRecord, cleanValue, itemQuantity, getRow, trash, germanDate, reelGiveBack }) {
  /**
   * Book a spool as used up: the oldest matching spool that is not yet empty (FIFO).
   * @param {{ manufacturer?: string, material?: string, color?: string, date: string }} consumption variety and date
   * @returns {boolean} false if there was no matching spool
   */
  function consumeSpool({ manufacturer, material, color, date }) {
    const row = db.prepare(`SELECT id FROM spools
    WHERE namekey(manufacturer) = namekey(?) AND namekey(material) = namekey(?) AND namekey(COALESCE(color,'')) = namekey(?)
      AND status <> 'empty' AND (purchase_date IS NULL OR purchase_date <= ?)
    ORDER BY CASE status WHEN 'opened' THEN 0 ELSE 1 END, purchase_date, id LIMIT 1`)
      .get(String(manufacturer || ''), String(material || ''), String(color || ''), date);
    if (!row) return false;
    // keep "status|remaining weight" for "restore" and leave 0 g behind, like the status rules of tables.js
    db.prepare(`UPDATE spools SET missing_prev = status || '|' || COALESCE(remaining_g, ''), missing_at = NULL,
      status = 'empty', remaining_g = 0, emptied_at = ? WHERE id = ?`).run(date, row.id);
    return true;
  }

  /**
   * Import the starting stock (only into an empty database, except with force).
   * @param {{ purchases?: Record<string, any>[], expenses?: Record<string, any>[], consumption?: Record<string, any>[] }} body data
   * @param {boolean} force true = also into a non-empty database
   * @returns {{ purchases: number, spools: number, hotends: number, expenses: number, consumed: number, warnings: string[] }}
   * @throws {HttpError} 409 if the database is not empty
   */
  function importData(body, force) {
    const counts = db.prepare(`SELECT (SELECT COUNT(*) FROM spools) + (SELECT COUNT(*) FROM hotends)
    + (SELECT COUNT(*) FROM expenses) + (SELECT COUNT(*) FROM purchases) AS n`).get().n;
    if (counts > 0 && !force) {
      throw new HttpError(409, 'Die Datenbank ist nicht leer. Import nur in eine leere Datenbank (oder mit ?force=1).');
    }
    const listOf = (value) => (Array.isArray(value) ? value : []);
    return transaction(() => {
      const result = { purchases: 0, spools: 0, hotends: 0, expenses: 0, consumed: 0, warnings: [] };
      for (const purchase of listOf(body.purchases)) {
        const booked = bookReceipt(purchase, false);
        result.purchases++; result.spools += booked.spools; result.hotends += booked.hotends; result.expenses += booked.expenses;
      }
      for (const expense of listOf(body.expenses)) {
        insert('expenses', cleanRecord('expenses', expense, false));
        result.expenses++;
      }
      importConsumption(listOf(body.consumption), result);
      return result;
    });
  }

  /**
   * Book one consumption entry (quantity = that many spools).
   * @param {{ date: string, qty?: number|string, manufacturer?: string, material?: string, color?: string }} entry entry
   * @param {{ consumed: number, warnings: string[] }} result counter and warnings (are extended)
   * @returns {void}
   */
  function consumeEntry(entry, result) {
    const date = cleanValue('date!', entry.date, 'date');
    const qty = itemQuantity(entry.qty);
    for (let i = 0; i < qty; i++) {
      if (consumeSpool({ ...entry, date })) result.consumed++;
      else result.warnings.push(`Keine Rolle gefunden für Verbrauch am ${germanDay(date)}: ${entry.manufacturer} ${entry.material} ${entry.color || ''}`.trim());
    }
  }

  /**
   * Book consumption in chronological order so that FIFO hits the oldest spool each time.
   * @param {Parameters<typeof consumeEntry>[0][]} consumption consumption entries
   * @param {{ consumed: number, warnings: string[] }} result counter and warnings (are extended)
   * @returns {void}
   */
  function importConsumption(consumption, result) {
    const sorted = [...consumption].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    for (const entry of sorted) consumeEntry(entry, result);
  }

  /**
   * Returns the last 200 goods receipts with the number of parts and the sum.
   * @returns {DbRow[]} the last 200 goods receipts with the number of parts and the sum
   */
  function listPurchases() {
    return db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM spools s WHERE s.purchase_id = p.id) AS spool_count,
      (SELECT COUNT(*) FROM spools s WHERE s.purchase_id = p.id AND s.status = 'opened') AS opened_count,
      (SELECT COUNT(*) FROM hotends h WHERE h.purchase_id = p.id) AS hotend_count,
      (SELECT COUNT(*) FROM expenses e WHERE e.purchase_id = p.id) AS expense_count,
      COALESCE((SELECT SUM(price) FROM spools s WHERE s.purchase_id = p.id), 0)
      + COALESCE((SELECT SUM(price) FROM hotends h WHERE h.purchase_id = p.id), 0)
      + COALESCE((SELECT SUM(price) FROM expenses e WHERE e.purchase_id = p.id), 0)
      + CASE WHEN p.shipping_distributed = 1 THEN 0 ELSE p.shipping END AS total
    FROM purchases p ORDER BY p.date DESC, p.id DESC LIMIT 200
  `).all();
  }

  /**
   * Put a goods receipt with all its parts into the trash and delete it.
   * @param {number} id goods receipt
   * @returns {{ ok: true, trash_id: number }}
   * @throws {HttpError} 404 if it does not exist
   */
  function deletePurchase(id) {
    return transaction(() => {
      const p = mustExist(getRow('purchases', id), 'Nicht gefunden');
      const rows = { purchases: [p] };
      /** Parts of the receipt in one table. */
      const partsOf = (/** @type {string} */ t) => db.prepare(`SELECT * FROM ${t} WHERE purchase_id = ?`).all(id);
      detachExpenses(db, partsOf('expenses')); // before the rows are read for the trash
      for (const t of ['spools', 'hotends', 'expenses']) rows[t] = partsOf(t);
      rows.spools.forEach(reelGiveBack);
      Object.assign(rows, trashChildRows(db, 'spools', rows.spools.map((s) => s.id)));
      const n = rows.spools.length + rows.hotends.length + rows.expenses.length;
      const trash_id = trash.put('purchase', `${p.shop || 'ohne Shop'} vom ${germanDate(p.date)} · ${n} Position${n === 1 ? '' : 'en'}`, rows);
      for (const expense of rows.expenses) partStockReturn(db, expense);
      db.prepare('DELETE FROM spools WHERE purchase_id = ?').run(id);
      db.prepare('DELETE FROM hotends WHERE purchase_id = ?').run(id);
      db.prepare('DELETE FROM expenses WHERE purchase_id = ?').run(id);
      db.prepare('DELETE FROM purchases WHERE id = ?').run(id);
      return { ok: true, trash_id };
    });
  }

  return { importData, listPurchases, deletePurchase };
}

/** @typedef {{ shipping: string|number, shipping_vat_mode?: any, shipping_vat_pct?: any }} DraftShipping text with comma, '' = none */

/** Sum of two shipping amounts of drafts. @param {{ on: boolean, pct: number }} config @param {DraftShipping} a @param {DraftShipping} b @returns {DraftShipping} */
function addShipping(config, a, b) {
  if (!a.shipping || !b.shipping) return a.shipping ? a : b;
  /** As joinShipping takes it. @param {DraftShipping} x */
  const part = (x) => ({ amount: parseAmount(x.shipping) || 0, mode: x.shipping_vat_mode, pct: x.shipping_vat_pct });
  const { amount, mode, pct } = joinShipping(config, part(a), part(b));
  return { shipping: String(amount).replace('.', ','), ...(mode && { shipping_vat_mode: mode, shipping_vat_pct: pct }) };
}

/**
 * Draft of the incoming entry for lines taken back out of a goods receipt: added to the entry of the same order, else a new one.
 * With parts left booked the order number is booked already (shipping_done). Shipping of the entry and shipping that moves along add up:
 * after part deliveries each receipt holds its own share.
 * @param {Record<string, any>|undefined} existing draft of the entry with the same order number
 * @param {Record<string, any>} purchase receipt
 * @param {object[]} items lines
 * @param {{ config: { on: boolean, pct: number }, moved: DraftShipping }} shipping shipping that moves along
 * @param {number} partsLeft parts that stay booked
 * @returns {Record<string, any>}
 */
function returnedDraft(existing, purchase, items, { config, moved }, partsLeft) {
  const part = partsLeft ? { shipping_done: true } : {};
  if (existing) {
    const before = /** @type {DraftShipping} */ ({ shipping: existing.shipping, shipping_vat_mode: existing.shipping_vat_mode, shipping_vat_pct: existing.shipping_vat_pct });
    return { ...existing, ...part, items: existing.items.concat(items), ...addShipping(config, before, moved) };
  }
  const head = { date: purchase.date, shop: purchase.shop || '', ...moved, distribute_shipping: false, notes: purchase.notes || '', order_no: purchase.order_no || '' };
  return { ...head, ...part, items };
}
/**
 * The shipping of a receipt as a draft holds it.
 * @param {import('../core/types.js').Db} db
 * @param {(v: unknown) => string} germanDecimal
 * @param {DbRow} p purchase
 * @returns {DraftShipping}
 */
function movedShipping(db, germanDecimal, p) {
  const { typed, mode, pct } = asTyped(vatConfig(db), Number(p.shipping), { mode: p.shipping_vat_mode, pct: p.shipping_vat_pct, net: p.shipping_net });
  return { shipping: germanDecimal(typed), ...(mode && { shipping_vat_mode: mode, shipping_vat_pct: pct }) };
}

/**
 * Lines of a goods receipt and "back to incoming" (only unused items).
 * @param {object} deps dependencies from server.js
 * @param {import('../core/types.js').Db} deps.db database
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['getRow']} deps.getRow from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['germanDecimal']} deps.germanDecimal from createTablesAccess
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['germanDate']} deps.germanDate from createTablesAccess
 * @param {ReturnType<typeof import('./inflow.js').createInflow>['listIncoming']} deps.listIncoming from createInflow
 * @param {ReturnType<typeof import('./inflow.js').createInflow>['saveIncoming']} deps.saveIncoming from createInflow
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 * @param {(spool: DbRow) => void} deps.reelGiveBack the spool a sample is wound on goes back into the stock
 */
export function createGoodsReceiptBack({ db, getRow, germanDecimal, germanDate, listIncoming, saveIncoming, transaction, reelGiveBack }) {
  // lines of a booked receipt – with a hint what is already in use (that cannot go back to incoming)
  /** Was it printed with? @param {DbRow} s spool @returns {boolean} */
  const printed = (s) => !!db.prepare('SELECT 1 FROM print_items WHERE spool_id = ? LIMIT 1').get(s.id);
  /**
   * Returns why it is already in use (German, shown in the window) or null.
   * @param {DbRow} s spool
   * @returns {string|null}
   */
  function spoolInUse(s) {
    if (s.status === 'empty') return 'schon verbraucht';
    if (s.status !== 'new' || s.remaining_g != null) return 'schon angebrochen';
    if (s.lent_to) return 'gerade verliehen';
    if (s.ams_unit_id) return inOneUnit();
    if (printed(s)) return 'schon bedruckt';
    return null;
  }
  /**
   * Parts of a booked goods receipt, each with in_use (accessories: free and used pieces).
   * @param {number} id goods receipt
   * @returns {{ purchase: DbRow, spools: DbRow[], hotends: DbRow[], expenses: DbRow[] }}
   * @throws {HttpError} 404 if it does not exist
   */
  function purchaseItems(id) {
    const p = mustExist(getRow('purchases', id), 'Nicht gefunden');
    return {
      purchase: p,
      spools: db.prepare('SELECT * FROM spools WHERE purchase_id = ? ORDER BY id').all(id).map((s) => ({ ...s, in_use: spoolInUse(s), printed: printed(s) })),
      hotends: db.prepare('SELECT * FROM hotends WHERE purchase_id = ? ORDER BY id').all(id).map((h) => ({ ...h, in_use: HOTEND_USE[h.status] || null })),
      expenses: receiptExpenses(db, id),
    };
  }
  /** @typedef {{ spools?: number[], hotends?: number[], expenses?: Object<string, number> }} PartSelection selection per kind (accessories: quantity per ID) */

  /**
   * Which parts should go into incoming (without selection: all).
   * @param {{ spools: DbRow[], hotends: DbRow[], expenses: DbRow[] }} all all parts of the receipt
   * @param {PartSelection|null} sel selection
   * @returns {{ spools: DbRow[], hotends: DbRow[], expenseQty: Object<number, number> }}
   */
  function selectedPurchaseParts(all, sel) {
    if (!sel) return { spools: all.spools, hotends: all.hotends, expenseQty: Object.fromEntries(all.expenses.map((e) => [e.id, e.qty])) };
    const spoolIds = (sel.spools || []).map(Number);
    const hotendIds = (sel.hotends || []).map(Number);
    return {
      spools: all.spools.filter((s) => spoolIds.includes(s.id)),
      hotends: all.hotends.filter((h) => hotendIds.includes(h.id)),
      expenseQty: Object.fromEntries(Object.entries(sel.expenses || {}).map(([k, v]) => [Number(k), Math.round(Number(v) || 0)])),
    };
  }

  /**
   * Aborts with 409 if chosen parts are already in use (then no way back into incoming).
   * @param {DbRow[]} parts chosen spools and hotends (with in_use)
   * @param {DbRow[]} expenses all expenses of the receipt
   * @param {Object<number, number>} expenseQty chosen pieces per expense
   * @param {boolean} whole true = whole receipt (different error message)
   * @returns {void}
   * @throws {HttpError} 409 if a part is already in use
   */
  function rejectPartsInUse(parts, expenses, expenseQty, whole) {
    const pieces = expenses.reduce((n, e) => n + Math.max(0, Math.min(e.qty, expenseQty[e.id] || 0) - e.free), 0);
    const used = parts.filter((x) => x.in_use).length + pieces;
    if (!used) return;
    const hint = whole ? 'den Eingang aufklappen und nur die übrigen Teile nach „Unterwegs“ schieben' : 'abwählen';
    const how = `angebrochen, ${inOneUnit()}, gedruckt, verliehen, verbaut oder aufgebraucht`;
    throw new HttpError(409, `${used} ${used === 1 ? 'Teil ist' : 'Teile sind'} schon in Benutzung (${how}): ${hint}.`);
  }

  /**
   * Receipt empty now? Then remove it; the shipping (if not distributed) moves along into incoming.
   * @param {number} id goods receipt
   * @param {DbRow} purchase goods receipt (read before moving)
   * @returns {{ partsLeft: number, shipping: DraftShipping }} remaining parts and shipping that moves along ('' = none)
   */
  function removePurchaseIfEmpty(id, purchase) {
    const partsLeft = ['spools', 'hotends', 'expenses'].reduce((n, t) => n + db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE purchase_id = ?`).get(id).n, 0);
    const shipping = !partsLeft && !purchase.shipping_distributed && purchase.shipping ? movedShipping(db, germanDecimal, purchase) : { shipping: '' };
    if (!partsLeft) {
      db.prepare('DELETE FROM purchases WHERE id = ?').run(id);
      db.prepare('UPDATE ai_jobs SET purchase_id = NULL WHERE purchase_id = ?').run(id);
    }
    return { partsLeft, shipping };
  }

  /**
   * Returns hint for the incoming entry.
   * @param {DbRow} purchase goods receipt
   * @param {number} partsLeft parts that stay booked
   * @returns {string|null} hint for the incoming entry
   */
  function incomingNoteFor(purchase, partsLeft) {
    const notes = [
      purchase.shipping_distributed && purchase.shipping ? `Versand ${germanDecimal(Number(purchase.shipping).toFixed(2))} € steckt in den Preisen` : '',
      partsLeft ? `Rest aus Eingang vom ${germanDate(purchase.date)} (der Rest ist schon gebucht)` : '',
    ];
    return notes.filter(Boolean).join(' · ') || null;
  }

  /**
   * Same order already in incoming → append there, otherwise a new incoming entry.
   * @param {DbRow} purchase goods receipt
   * @param {Record<string, any>[]} items incoming lines
   * @param {DraftShipping} shipping shipping that moves along ('' = none)
   * @param {string|null} note note
   * @param {Record<string, string>} photos images of the lines (lib/inventory/incoming-photos.js)
   * @param {number} partsLeft parts that stay booked (then the order number is booked already)
   * @returns {DbRow} incoming entry
   */
  function addToIncoming(purchase, items, shipping, note, photos, partsLeft) {
    const same = purchase.order_no ? listIncoming().find((x) => x.order_no === purchase.order_no && x.draft) : null;
    const draft = returnedDraft(same?.draft, purchase, items, { config: vatConfig(db), moved: shipping }, partsLeft);
    return same ? saveIncoming({ draft }, same.id, photos) : saveIncoming({ draft, note }, null, photos);
  }

  /**
   * Move an already booked receipt (entirely or single parts) back into incoming – e.g. partial delivery booked too early.
   * @param {number} id goods receipt
   * @param {PartSelection|null} [sel] selection; null = everything
   * @returns {Record<string, any>} the (new or extended) incoming entry
   */
  function purchaseToIncoming(id, sel = null) {
    return transaction(() => {
      const all = purchaseItems(id);
      const purchase = all.purchase;
      const { spools, hotends, expenseQty } = selectedPurchaseParts(all, sel);
      if (sel) mustStillBeThere(sel, { spools, hotends }, all.expenses);
      rejectPartsInUse([...spools, ...hotends], all.expenses, expenseQty, !sel);
      const taken = takeSpoolPhotos(db, spools), expenseLines = moveExpensesOut({ db, germanDecimal }, all.expenses, expenseQty, purchase);
      if (!spools.length && !hotends.length && !expenseLines.length) throw new HttpError(400, 'Nichts ausgewählt');
      const items = [
        ...groupIntoLines(taken.spools, (s) => spoolLine({ db, germanDecimal }, s, purchase)),
        ...groupIntoLines(hotends, (h) => hotendLine({ db, germanDecimal }, h, purchase)),
        ...expenseLines,
      ];
      spools.forEach(reelGiveBack);
      for (const s of spools) db.prepare('DELETE FROM spools WHERE id = ?').run(s.id);
      for (const h of hotends) db.prepare('DELETE FROM hotends WHERE id = ?').run(h.id);
      const { partsLeft, shipping } = removePurchaseIfEmpty(id, purchase);
      return addToIncoming(purchase, items, shipping, incomingNoteFor(purchase, partsLeft), taken.photos, partsLeft);
    });
  }

  return { purchaseItems, purchaseToIncoming };
}

/**
 * The selection for "back to incoming" comes from a window that may be old: moving only what is left of it would look like success.
 * @param {{ spools?: any[], hotends?: any[], expenses?: Record<string, any> }} sel selection
 * @param {{ spools: DbRow[], hotends: DbRow[] }} chosen chosen parts still on the receipt
 * @param {DbRow[]} expenses expenses of the receipt
 * @returns {void}
 * @throws {HttpError} 409 if a chosen part has left the receipt
 */
function mustStillBeThere(sel, chosen, expenses) {
  const short = Object.entries(sel.expenses || {}).some(([id, qty]) => (expenses.find((e) => e.id === Number(id))?.qty || 0) < Number(qty));
  if (short || chosen.spools.length < (sel.spools || []).length || chosen.hotends.length < (sel.hotends || []).length) {
    throw new HttpError(409, 'Von diesem Eingang fehlt inzwischen etwas von deiner Auswahl. Öffne das Fenster neu und wähle noch einmal.');
  }
}

/**
 * Routes /api/receipt, /api/import and /api/purchases.
 * @param {object} deps dependencies from server.js
 * @param {import('../core/types.js').ReadBodyFn} deps.readBody read the request body as JSON (lib/http/http-answer.js readBody)
 * @param {ReturnType<typeof createReceiptBooking>['bookReceipt']} deps.bookReceipt from createReceiptBooking
 * @param {ReturnType<typeof import('../ai/ai.js').createAi>} deps.ki evaluate order mails (lib/ai/ai.js)
 * @param {import('../core/types.js').Db} deps.db to see whether a number was booked before
 * @param {import('../core/types.js').SendFn} deps.send send a JSON response (lib/http/http-answer.js send)
 * @param {ReturnType<typeof createGoodsReceiptList>['importData']} deps.importData from createGoodsReceiptList
 * @param {ReturnType<typeof createGoodsReceiptList>['listPurchases']} deps.listPurchases from createGoodsReceiptList
 * @param {ReturnType<typeof createGoodsReceiptList>['deletePurchase']} deps.deletePurchase from createGoodsReceiptList
 * @param {ReturnType<typeof createGoodsReceiptBack>['purchaseItems']} deps.purchaseItems from createGoodsReceiptBack
 * @param {ReturnType<typeof createGoodsReceiptBack>['purchaseToIncoming']} deps.purchaseToIncoming from createGoodsReceiptBack
 * @param {ReturnType<typeof import('./inflow.js').createInflow>['openDelivery']} deps.openDelivery check a booking from the incoming list
 * @param {ReturnType<typeof import('./inflow.js').createInflow>['settleDelivery']} deps.settleDelivery take the booked pieces off it
 * @param {ReturnType<typeof import('../db/tables.js').createTablesAccess>['transaction']} deps.transaction from createTablesAccess
 */
export function createGoodsReceiptRoutes({
  db, readBody, bookReceipt, ki: ai, send, importData, listPurchases, deletePurchase, purchaseItems, purchaseToIncoming, openDelivery, settleDelivery, transaction,
}) {
  /** Book, but ask first if this shop's number was booked before (import keeps its own way). @param {Record<string, any>} body @returns {Record<string, any>} */
  const bookNew = (body) => transaction(() => {
    const delivery = openDelivery(body);
    const rows = db.prepare('SELECT date, shop FROM purchases WHERE namekey(trim(order_no)) = namekey(trim(?)) ORDER BY date DESC').all(String(body.order_no ?? ''));
    // the rest of a delivery booked in parts carries the number of its first part: no question
    refuseBookedNumber({ number: body.order_no, shop: body.shop, rows, allow: body.allow_duplicate || delivery?.draft.shipping_done });
    const booked = bookReceipt(body, false, delivery);
    return delivery ? { ...booked, incoming: settleDelivery(delivery) } : booked;
  });
  /**
   * Goods receipt, import and receipts.
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {string} resource first path part ('receipt', 'import', 'purchases')
   * @param {number|null} id goods receipt
   * @param {string[]} parts path parts after /api/
   * @param {URL} url address (query force=1)
   * @returns {Promise<boolean>} true if the request was answered
   */
  async function handlePurchaseRoutes(req, res, resource, id, parts, url) {
    const method = req.method;
    if (resource === 'receipt' && method === 'POST') {
      const body = await readBody(req);
      const booked = once('receipt', req.me, body, () => bookNew(body)); // no duplicate receipt by double click (F9d-10)
      // learning is only an aid for the next time – an error there must not make the booking fail
      try { ai.learn(body, booked.purchase_id); } catch (e) { console.error('KI-Lernen:', errorText(e)); }
      send(res, 201, booked);
      return true;
    }
    if (resource === 'import' && method === 'POST') { send(res, 201, importData(await readBody(req), url.searchParams.get('force') === '1')); return true; }
    if (resource !== 'purchases') return false;
    if (method === 'GET' && !id) { send(res, 200, listPurchases()); return true; }
    if (method === 'DELETE' && id) { send(res, 200, deletePurchase(id)); return true; }
    if (method === 'GET' && id && parts[2] === 'items') { send(res, 200, purchaseItems(id)); return true; }
    if (method === 'POST' && id && parts[2] === 'inflow') {
      const body = await readBody(req);
      send(res, 200, purchaseToIncoming(id, body && body.sel ? body.sel : null));
      return true;
    }
    return false;
  }

  return { handlePurchaseRoutes };
}
