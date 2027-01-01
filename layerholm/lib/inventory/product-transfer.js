// Moving finished pieces between storage locations and counting a product store (feature `product_stock`):
//   POST products/<id>/transfer   { variant_id, from_id, to_id, qty } – 0 = no place; the stock itself does not change
//   POST products/count           { location_id, counts: [{ variant_id, qty }] } – differences become corrections at this place
import { productStock } from './product-stock.js';
import { variantPlaces, settlePlaces } from './product-places.js';
import { freezeCost } from './product-costs.js';
import { whole } from './product-input.js';
import { openMarketOf } from './market.js';
import { nowIso } from '../core/input-values.js';
import { HttpError, mustExist } from '../http/http-error.js';

/** @typedef {import('../core/types.js').Db} Db */

/** Note of a correction that comes from counting a storage location. */
export const COUNT_NOTE = 'Inventur im Produktlager';

/** Most lines of one count. */
const MAX_COUNTS = 500;

/** The place finished pieces are put into: a storage location of kind product store. 0 = no place. @param {Db} db @param {unknown} id @returns {number} */
export function productPlace(db, id) {
  const place = Number(id) || 0;
  if (place && !db.prepare('SELECT 1 FROM locations WHERE id = ? AND product_store > 0').get(place)) {
    throw new HttpError(400, 'Dieser Lagerort nimmt keine fertigen Teile auf');
  }
  return place;
}

/**
 * Transfer and count.
 * @param {{ db: Db, transaction: (fn: () => any) => any, today: () => string }} deps
 */
export function createProductTransfer({ db, transaction, today }) {
  /** Where the pieces of a variant lie now. @param {number} variantId @returns {{ places: { id: number, qty: number }[], unplaced: number }} */
  const placesOf = (variantId) => mustExist(variantPlaces(db, productStock(db)).get(variantId), 'Variante nicht gefunden');

  /** Pieces of a variant at a place (0 = without a place). @param {number} variantId @param {number} place @returns {number} */
  function at(variantId, place) {
    settlePlaces(db, productStock(db), variantId, today());
    const { places, unplaced } = placesOf(variantId);
    return place ? places.find((p) => p.id === place)?.qty || 0 : unplaced;
  }

  /** Move pieces from one place to another. @param {number} productId @param {Record<string, any>} body @returns {void} */
  function transfer(productId, body) {
    const variantId = Number(body.variant_id) || 0, from = Number(body.from_id) || 0, to = productPlace(db, body.to_id);
    mustExist(db.prepare('SELECT 1 FROM product_variants WHERE id = ? AND product_id = ?').get(variantId, productId), 'Variante nicht gefunden');
    const qty = whole(body.qty, 'Menge', 1);
    if (!qty) throw new HttpError(400, 'Menge: bitte eine ganze Zahl ab 1');
    if (from === to) throw new HttpError(400, 'Wähle zwei verschiedene Orte');
    const there = at(variantId, from);
    if (qty > there) throw new HttpError(409, there === 1 ? 'Dort liegt nur 1 Stück' : `Dort liegen nur ${there} Stück`);
    db.prepare('INSERT INTO product_transfers (variant_id, from_id, to_id, qty, date, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(variantId, from, to, qty, today(), nowIso());
  }

  /** Book the difference of one counted line. @param {number} place @param {Record<string, any>} line @returns {number} the difference */
  function countLine(place, line) {
    const variantId = Number(line?.variant_id) || 0;
    const counted = whole(line?.qty, 'Gezählt', 0);
    if (counted === null) return 0;
    const diff = counted - at(variantId, place);
    if (!diff) return 0;
    const market = openMarketOf(db, variantId);
    if (market) throw new HttpError(409, `Teile davon sind gerade auf dem Markt „${market}“. Zähl diese Zeile nach dem Abrechnen`);
    const id = db.prepare("INSERT INTO product_moves (variant_id, kind, qty, date, note, created_at, location_id) VALUES (?, 'correction', ?, ?, ?, ?, ?)")
      .run(variantId, diff, today(), COUNT_NOTE, nowIso(), place).lastInsertRowid;
    freezeCost(db, Number(id));
    return diff;
  }

  /** The count of a product store. @param {Record<string, any>} body @returns {{ changed: number }} */
  function count(body) {
    const place = productPlace(db, body.location_id);
    const lines = Array.isArray(body.counts) ? body.counts : [];
    if (!place || !lines.length || lines.length > MAX_COUNTS) throw new HttpError(400, 'Wähle ein Produktlager und trag deine Zahlen ein');
    return transaction(() => ({ changed: lines.filter((line) => countLine(place, line)).length }));
  }

  return { transfer, count };
}
