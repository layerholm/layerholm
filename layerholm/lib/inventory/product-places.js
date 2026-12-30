// Where the finished pieces lie (feature `product_stock`): quantity per variant and storage location, computed from the prints assigned to a place,
// the bookings with a place and the moves between places. The rest of the stock has no place, so the places always add up to the stock. A place that
// is deleted counts as no place; it gets its pieces back when it comes back from the trash.
import { goodPieces, printRows, setsOf, OUT_KINDS } from './product-stock.js';
import { nowIso } from '../core/input-values.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {Map<number, { whole: number, parts: Map<number, number> }>} Pieces pieces per place: finished ones and single parts */

/** Add pieces to a place; part 0 = finished product. @param {Pieces} places @param {unknown} location @param {number} part @param {number} n @returns {void} */
function addAt(places, location, part, n) {
  const id = Number(location);
  if (!id) return;
  const at = places.get(id) || { whole: 0, parts: new Map() };
  places.set(id, at);
  if (part) at.parts.set(part, (at.parts.get(part) || 0) + n);
  else at.whole += n;
}

/** Signed pieces of a booking by hand, 0 for a reservation. @param {Record<string, any>} m @returns {number} */
const moveSign = (m) => (OUT_KINDS.includes(m.kind) ? -Number(m.qty) : m.kind === 'reserved' ? 0 : Number(m.qty));

/** Finished pieces per place from prints and bookings, before moves between places.
 * @param {Record<string, any>[]} prints assignments of the variant
 * @param {Record<string, any>[]} moves bookings of the variant
 * @param {DbRow[]} parts parts of the product
 * @returns {Map<number, number>} */
function booked(prints, moves, parts) {
  const places = /** @type {Pieces} */ (new Map());
  for (const row of prints) addAt(places, row.location_id, Number(row.product_part_id), goodPieces(/** @type {any} */ (row)).count);
  for (const m of moves) addAt(places, m.location_id, Number(m.product_part_id), moveSign(m));
  return new Map([...places].map(([id, at]) => [id, at.whole + setsOf(parts, (part) => at.parts.get(part) || 0)]));
}

/**
 * Bring the places to the stock: no place gets a negative number, and together they never hold more than there is.
 * @param {Map<number, number>} qty
 * @param {number} stored
 * @returns {{ places: Map<number, number>, none: number }}
 */
function fitted(qty, stored) {
  const places = new Map([...qty].filter(([, n]) => n > 0));
  let over = [...places.values()].reduce((sum, n) => sum + n, 0) - Math.max(0, stored);
  for (const [id, n] of [...places].sort((a, b) => b[1] - a[1])) {
    if (over <= 0) break;
    const cut = Math.min(n, over);
    over -= cut;
    if (n > cut) places.set(id, n - cut);
    else places.delete(id);
  }
  return { places, none: stored - [...places.values()].reduce((sum, n) => sum + n, 0) };
}

/** Rows grouped by variant. @param {Record<string, any>[]} rows @returns {Map<number, Record<string, any>[]>} */
function byVariant(rows) {
  const map = new Map();
  for (const r of rows) map.set(Number(r.variant_id), [...(map.get(Number(r.variant_id)) || []), r]);
  return map;
}

/** The names of the storage locations that exist. @param {Db} db @returns {Map<number, string>} */
const placeNames = (db) => new Map(db.prepare('SELECT id, name FROM locations').all().map((l) => [Number(l.id), String(l.name)]));

/** Apply the moves between places. @param {Map<number, number>} qty @param {Record<string, any>[]} transfers @returns {Map<number, number>} */
function moved(qty, transfers) {
  for (const t of transfers) {
    if (t.from_id) qty.set(Number(t.from_id), (qty.get(Number(t.from_id)) || 0) - Number(t.qty));
    if (t.to_id) qty.set(Number(t.to_id), (qty.get(Number(t.to_id)) || 0) + Number(t.qty));
  }
  return qty;
}

/**
 * Quantities per existing place as booked, before they are brought to the stock.
 * @param {Db} db
 * @param {Record<string, any>[]} products as productStock answers them
 * @returns {{ names: Map<number, string>, raw: { variant: Record<string, any>, qty: Map<number, number> }[] }}
 */
function rawPlaces(db, products) {
  const names = placeNames(db), prints = byVariant(printRows(db));
  const moves = byVariant(db.prepare('SELECT * FROM product_moves').all());
  const transfers = byVariant(db.prepare('SELECT * FROM product_transfers ORDER BY id').all());
  const raw = products.flatMap((p) => p.variants.map((/** @type {Record<string, any>} */ v) => {
    const qty = moved(booked(prints.get(v.id) || [], moves.get(v.id) || [], p.parts), transfers.get(v.id) || []);
    return { variant: v, qty: new Map([...qty].filter(([id]) => names.has(id))) };
  }));
  return { names, raw };
}

/**
 * The places of every variant.
 * @param {Db} db
 * @param {Record<string, any>[]} products as productStock answers them
 * @returns {Map<number, { places: { id: number, name: string, qty: number }[], unplaced: number }>}
 */
export function variantPlaces(db, products) {
  const { names, raw } = rawPlaces(db, products);
  return new Map(raw.map(({ variant, qty }) => {
    const { places, none } = fitted(qty, variant.stored);
    const list = [...places].map(([id, n]) => ({ id, name: /** @type {string} */ (names.get(id)), qty: n }));
    return [variant.id, { places: list.sort((a, b) => a.name.localeCompare(b.name, 'de')), unplaced: none }];
  }));
}

/**
 * Write down what a booking without a place (or with more pieces than its place holds) took from the places, so that a later booking or count
 * starts from what the page shows. Without any place in use nothing is written.
 * @param {Db} db
 * @param {Record<string, any>[]} products as productStock answers them
 * @param {number} variantId
 * @param {string} day date of the booking that causes it
 * @returns {void}
 */
export function settlePlaces(db, products, variantId, day) {
  const entry = rawPlaces(db, products).raw.find((r) => r.variant.id === variantId);
  if (!entry) return;
  const { places } = fitted(entry.qty, entry.variant.stored);
  const insert = db.prepare('INSERT INTO product_transfers (variant_id, from_id, to_id, qty, date, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  for (const [id, n] of entry.qty) {
    const diff = n - (places.get(id) || 0);
    if (diff) insert.run(variantId, diff > 0 ? id : 0, diff > 0 ? 0 : id, Math.abs(diff), day, nowIso());
  }
}
