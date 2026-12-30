// The question about finished pieces when an invoice is issued or cancelled (feature `invoice_stock`). The invoice itself is never touched: these
// are bookings of the stock only, made after the answer. While the test mode runs, nothing is offered and nothing is booked.
//   offer       reservations of the project, plus free pieces that were printed for it or from the same file as its prints and planned prints,
//               less what the project has already taken
//   take        hands reservations over (a partly taken one is split) and books the rest as handed over, each marked with the invoice number
//   give back   after a cancellation: removes exactly the bookings of that invoice
import { testActive } from '../billing/test-data.js';
import { productStock, printRows, variantStock } from './product-stock.js';
import { whole } from './product-input.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {{ variant_id: number, product_id: number, name: string, qty: number, max: number, reserved: number }} Offer */

/** Files of the prints and planned prints of a project. @param {Db} db @param {number} projectId @returns {Set<string>} */
function filesOf(db, projectId) {
  const rows = db.prepare(`SELECT file_name AS file FROM prints WHERE project_id = ?
    UNION SELECT COALESCE(file, name) FROM planned_prints WHERE project_id = ?`).all(projectId, projectId);
  return new Set(rows.map((r) => String(r.file || '')).filter(Boolean));
}

/**
 * The prints of each variant the project could want: what was printed for it, else one print of a matching file per part.
 * @param {Db} db
 * @param {number} projectId
 * @returns {Map<number, Record<string, any>[]>}
 */
function wantedPrints(db, projectId) {
  const files = filesOf(db, projectId), own = new Map(), same = new Map();
  for (const row of printRows(db, '1', [], 'p.project_id, p.file_name')) {
    const variant = Number(row.variant_id);
    if (Number(row.project_id) === projectId) own.set(variant, [...(own.get(variant) || []), row]);
    else if (files.has(String(row.file_name))) same.set(variant, (same.get(variant) || new Map()).set(Number(row.product_part_id), row));
  }
  return new Map([...[...same].map(([variant, byPart]) => /** @type {[number, any[]]} */ ([variant, [...byPart.values()]])), ...own]);
}

/** Finished products per variant that these prints make, counted like the stock. @param {Db} db @param {number} projectId @returns {Map<number, number>} */
function wanted(db, projectId) {
  const parts = db.prepare('SELECT * FROM product_parts WHERE product_id = (SELECT product_id FROM product_variants WHERE id = ?)');
  return new Map([...wantedPrints(db, projectId)].map(([variant, prints]) => [variant, variantStock({ id: variant }, parts.all(variant), prints, []).printed]));
}

/** Bookings of a project with one kind, oldest first. @param {Db} db @param {number} projectId @param {string} kind @returns {Record<string, any>[]} */
const movesOf = (db, projectId, kind) => db.prepare('SELECT * FROM product_moves WHERE project_id = ? AND kind = ? ORDER BY id').all(projectId, kind);

/** Sum of the pieces of the bookings of one variant. @param {Record<string, any>[]} moves @param {number} variant @returns {number} */
const pieces = (moves, variant) => moves.filter((m) => m.variant_id === variant).reduce((sum, m) => sum + m.qty, 0);

/** What could be taken for the invoice of a project. @param {Db} db @param {number} projectId @returns {Offer[]} */
function offersOf(db, projectId) {
  const reserved = movesOf(db, projectId, 'reserved'), sold = movesOf(db, projectId, 'sold'), want = wanted(db, projectId);
  /** The offer of one variant, null when nothing is to take. @param {Record<string, any>} p @param {Record<string, any>} v @returns {Offer|null} */
  const offerOf = (p, v) => {
    const held = pieces(reserved, v.id), free = Math.max(0, v.free);
    const qty = held + Math.max(0, Math.min(free, (want.get(v.id) || 0) - pieces(sold, v.id) - held));
    return qty ? { variant_id: v.id, product_id: p.id, name: [p.name, v.name].filter(Boolean).join(' · '), qty, max: held + free, reserved: held } : null;
  };
  return productStock(db).flatMap((p) => /** @type {Record<string, any>[]} */ (p.variants).map((v) => offerOf(p, v))).filter((o) => o !== null);
}

/**
 * Offer, take and give back.
 * @param {{ db: Db, transaction: (fn: () => any) => any, HttpError: import('../core/types.js').HttpErrorClass,
 *   moves: { add: (productId: number, body: Record<string, any>) => number, handOver: (id: number) => void, remove: (id: number) => void } }} deps
 */
export function createProductInvoice({ db, transaction, HttpError, moves }) {
  /** Throw with status. @param {number} status @param {string} text @returns {never} */
  const fail = (status, text) => { throw new HttpError(status, text); };

  /** A valid invoice of the project. @param {number} projectId @param {unknown} no @returns {string} its number */
  function validNo(projectId, no) {
    const row = db.prepare("SELECT no FROM invoices WHERE no = ? AND project_id = ? AND type = 'invoice' AND cancelled_by IS NULL").get(String(no), projectId);
    return row ? String(row.no) : fail(404, 'Zu diesem Projekt gibt es diese Rechnung nicht.');
  }

  /** The place if it still holds finished pieces, else none. @param {unknown} id @returns {unknown} */
  const stillStore = (id) => (db.prepare('SELECT 1 FROM locations WHERE id = ? AND product_store > 0').get(/** @type {number} */ (id)) ? id : null);

  /**
   * Take up to `left` pieces from the reservations, the rest as a new booking.
   * @param {Offer} offer
   * @param {number} left
   * @param {{ project_id: number, invoice_no: string }} at
   * @returns {void}
   */
  function takeOne(offer, left, { project_id, invoice_no }) {
    const mark = db.prepare('UPDATE product_moves SET invoice_no = ?, from_reservation = ? WHERE id = ?');
    /** New booking over the rest, at the place of the reservation it comes from. @param {number} qty @param {unknown} place @returns {number} id */
    const sell = (qty, place) => moves.add(offer.product_id,
      { variant_id: offer.variant_id, kind: 'sold', qty, project_id, note: `Rechnung ${invoice_no}`, location_id: stillStore(place) });
    let place = null, fromReservation = null;
    for (const m of movesOf(db, project_id, 'reserved').filter((x) => x.variant_id === offer.variant_id)) {
      if (!left) return;
      if (m.qty <= left) { moves.handOver(m.id); mark.run(invoice_no, 1, m.id); left -= m.qty; continue; }
      db.prepare('UPDATE product_moves SET qty = ? WHERE id = ?').run(m.qty - left, m.id);
      place = m.location_id;
      fromReservation = 1;
      break;
    }
    if (left) mark.run(invoice_no, fromReservation, sell(left, place));
  }

  /** What the question shows; empty in the test mode. @param {number} projectId @returns {{ offers: Offer[] }} */
  const offer = (projectId) => ({ offers: testActive(db) ? [] : offersOf(db, projectId) });

  /**
   * Book the answer.
   * @param {number} projectId
   * @param {Record<string, any>} body { invoice_no, rows: [{ variant_id, qty }] }
   * @returns {{ taken: number }}
   */
  function take(projectId, body) {
    if (testActive(db)) fail(409, 'Im Testmodus bleibt der Bestand, wie er ist.');
    const no = validNo(projectId, body.invoice_no);
    if (db.prepare('SELECT 1 FROM product_moves WHERE invoice_no = ?').get(no)) fail(409, 'Zu dieser Rechnung ist schon gebucht.');
    const offers = offersOf(db, projectId), rows = Array.isArray(body.rows) ? body.rows : [];
    return transaction(() => {
      let taken = 0;
      for (const row of rows) {
        const qty = whole(row.qty, 'Stückzahl'), found = offers.find((o) => o.variant_id === Number(row.variant_id));
        if (qty === null || (qty && (!found || qty > found.max))) fail(400, 'So viele Stück sind nicht frei.');
        if (qty) takeOne(/** @type {Offer} */ (found), qty, { project_id: projectId, invoice_no: no });
        taken += qty;
      }
      return { taken };
    });
  }

  /** The bookings of a cancelled invoice. @param {number} invoiceId @returns {Record<string, any>[]} */
  const bookedFor = (invoiceId) => (testActive(db) ? [] : db.prepare(`SELECT m.id, m.qty, m.from_reservation, p.name AS product, v.name AS variant FROM invoices i
    JOIN product_moves m ON m.invoice_no = i.no AND m.kind = 'sold' JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id
    WHERE i.id = ? AND i.type = 'invoice' AND i.cancelled_by IS NOT NULL ORDER BY m.id`).all(invoiceId));

  /** Sum of the pieces of bookings. @param {Record<string, any>[]} rows @returns {number} */
  const countOf = (rows) => rows.reduce((sum, r) => sum + r.qty, 0);

  /** What a cancelled invoice had taken. @param {number} invoiceId @returns {{ pieces: number, reserved: number, names: string[] }} */
  function returns(invoiceId) {
    const rows = bookedFor(invoiceId), names = rows.map((r) => `${r.qty}× ${[r.product, r.variant].filter(Boolean).join(' · ')}`);
    return { pieces: countOf(rows), reserved: countOf(rows.filter((r) => r.from_reservation)), names };
  }

  /** Put the pieces of a cancelled invoice back; what was reserved is reserved again. @param {number} invoiceId @returns {{ ok: true }} */
  function giveBack(invoiceId) {
    const reserve = db.prepare(`UPDATE product_moves SET kind = 'reserved', invoice_no = NULL, from_reservation = NULL, unit_cost = NULL,
      cost_unknown = NULL, cost_own = NULL, cost_elsewhere = NULL, note = CASE WHEN note = 'Rechnung ' || invoice_no THEN NULL ELSE note END WHERE id = ?`);
    return transaction(() => {
      for (const r of bookedFor(invoiceId)) {
        if (r.from_reservation) reserve.run(r.id);
        else moves.remove(Number(r.id));
      }
      return { ok: /** @type {const} */ (true) };
    });
  }

  return { offer, take, returns, giveBack };
}
