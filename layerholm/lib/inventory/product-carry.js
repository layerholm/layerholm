// Prints that are removed for good (undo of an import) must not lower the stock of finished products: the pieces they
// counted become opening stock of the variant, at the level of the part. Deleting one print by hand goes to the trash and lowers the stock on
// purpose, so it does not come here, and neither do sample prints: their pieces never existed (lib/core/demo.js). Call it inside the
// transaction that removes the prints, before they are gone.
import { goodPieces, printRows } from './product-stock.js';
import { printCostPerPiece } from './product-costs.js';

/** Note of a booking that stands for a removed print. */
export const CARRY_NOTE = 'Aus gelöschtem Druck übernommen';

/**
 * Turn the counted pieces of these prints into opening stock and drop their assignments.
 * @param {import('../core/types.js').Db} db
 * @param {(number|string)[]} printIds prints that are about to be removed
 * @returns {void}
 */
export function carryPrintStock(db, printIds) {
  const book = db.prepare(`INSERT INTO product_moves (variant_id, product_part_id, kind, qty, date, note, created_at, unit_cost, location_id)
    VALUES (?, ?, 'opening', ?, ?, ?, ?, ?, ?)`);
  const drop = db.prepare('DELETE FROM print_products WHERE print_id = ?');
  const now = new Date().toISOString();
  const costs = printCostPerPiece(db);
  /** One assignment as a booking, if it counted anything, with its cost per piece. @param {Record<string, any>} row */
  const keep = (row) => {
    const { count } = goodPieces(/** @type {any} */ (row));
    if (count > 0) book.run(row.variant_id, row.product_part_id, count, String(row.date), CARRY_NOTE, now, costs.get(Number(row.id)) ?? null, row.location_id);
  };
  for (const id of printIds.map(Number)) {
    printRows(db, 'pp.print_id = ?', [id]).forEach(keep);
    drop.run(id);
  }
}
