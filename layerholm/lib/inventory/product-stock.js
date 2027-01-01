// The one place that computes the stock of finished products. Nothing is stored as a sum: the numbers come from the prints assigned to a variant
// (print_products) and the bookings by hand (product_moves), so they stay right after a correction, a deletion or a restore from the trash.
//   printed  finished products from prints        stored   = printed + opening + correction - sold - own_use - gift - scrap
//   free     = stored - reserved                  waiting  pieces of prints that are not rated yet (count nowhere)
// A product made of parts is finished as often as its scarcest part allows (pieces of the part ÷ pieces per product).

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */

/** Kinds of a booking by hand; all but `correction` take a positive quantity. */
export const MOVE_KINDS = Object.freeze(['opening', 'reserved', 'sold', 'own_use', 'gift', 'scrap', 'correction']);
/** Kinds that take pieces out of the storage. */
export const OUT_KINDS = Object.freeze(['sold', 'own_use', 'gift', 'scrap']);

/**
 * How many good pieces does one assignment of a print count? `waiting` = the print is not rated yet or the good pieces of a partly good print
 * with several assignments have not been entered.
 * @param {{ qty: number, good: number|null, review: number, success: number, parts_ok: number|null, parts_total: number|null, print_rows: number }} row
 * @returns {{ count: number, waiting: boolean }}
 */
export function goodPieces(row) {
  if (Number(row.review)) return { count: 0, waiting: true };
  if (Number(row.success)) return { count: row.qty, waiting: false };
  // failed print: no parts, or only the number of parts on the plate
  if (!(Number(row.parts_total) > 0) || (row.parts_ok === null && (row.good ?? null) === null)) return { count: 0, waiting: false };
  if (row.good !== null && row.good !== undefined) return { count: Math.min(row.good, row.qty), waiting: false };
  if (row.print_rows > 1) return { count: 0, waiting: true };
  return { count: Math.floor((row.qty * Number(row.parts_ok || 0)) / Number(row.parts_total)), waiting: false };
}

/**
 * The assignments of prints with the state of their print.
 * @param {import('../core/types.js').Db} db
 * @param {string} where extra condition on pp (fixed text from the code)
 * @param {number[]} args
 * @param {string} [columns] further columns (fixed text from the code)
 * @returns {DbRow[]}
 */
export const printRows = (db, where = '1', args = [], columns = 'p.id AS print_no') => db.prepare(`SELECT pp.*, p.review, p.success, p.parts_ok, p.parts_total, p.date,
    ${columns}, (SELECT COUNT(*) FROM print_products x WHERE x.print_id = pp.print_id) AS print_rows
  FROM print_products pp JOIN prints p ON p.id = pp.print_id WHERE ${where}`).all(...args);

/** Add n to the entry of a map. @param {Map<number, number>} map @param {number} key @param {number} n @returns {void} */
const addTo = (map, key, n) => { map.set(key, (map.get(key) || 0) + n); };

/**
 * Raw sums of one variant: pieces per part (0 = whole product) from prints and opening bookings, the other bookings by kind, waiting pieces.
 * @param {DbRow[]} prints assignments of the variant
 * @param {DbRow[]} moves bookings of the variant
 * @returns {{ printed: Map<number, number>, opening: Map<number, number>, kinds: Record<string, number>, waiting: number }}
 */
function rawSums(prints, moves) {
  const printed = new Map(), opening = new Map(), kinds = Object.fromEntries(MOVE_KINDS.map((k) => [k, 0]));
  let waiting = 0;
  for (const row of prints) {
    const { count, waiting: open } = goodPieces(/** @type {any} */ (row));
    if (open) waiting += Number(row.qty);
    else addTo(printed, Number(row.product_part_id), count);
  }
  for (const m of moves) {
    if (m.kind === 'opening') addTo(opening, Number(m.product_part_id), Number(m.qty));
    else kinds[String(m.kind)] += Number(m.qty);
  }
  return { printed, opening, kinds, waiting };
}

/** Finished products the parts make: the scarcest part counts. @param {DbRow[]} parts @param {(id: number) => number} have @returns {number} */
export const setsOf = (parts, have) => (parts.length ? Math.max(0, Math.min(...parts.map((p) => Math.floor(have(Number(p.id)) / Number(p.per_product))))) : 0);

/**
 * The numbers of one variant.
 * @param {DbRow} variant
 * @param {DbRow[]} parts parts of the product ([] = one piece is one product)
 * @param {DbRow[]} prints assignments of the variant
 * @param {DbRow[]} moves bookings of the variant
 * @returns {Record<string, any>}
 */
export function variantStock(variant, parts, prints, moves) {
  const { printed, opening, kinds, waiting } = rawSums(prints, moves);
  const printSets = setsOf(parts, (id) => printed.get(id) || 0);
  const allSets = setsOf(parts, (id) => (printed.get(id) || 0) + (opening.get(id) || 0));
  const made = (printed.get(0) || 0) + printSets, start = (opening.get(0) || 0) + allSets - printSets;
  const out = OUT_KINDS.reduce((sum, k) => sum + kinds[k], 0);
  const stored = made + start + kinds.correction - out, free = stored - kinds.reserved;
  const market = moves.filter((m) => m.kind === 'reserved' && m.market_id).reduce((sum, m) => sum + Number(m.qty), 0);
  const partStock = parts.map((p) => ({ id: p.id, name: p.name, pieces: (printed.get(Number(p.id)) || 0) + (opening.get(Number(p.id)) || 0) }));
  return { ...variant, printed: made, ...kinds, market, opening: start, stored, free, waiting, parts: partStock,
    low: variant.min_stock !== null && variant.min_stock !== undefined && free < Number(variant.min_stock) };
}

/** Rows grouped by a column. @param {DbRow[]} rows @param {string} column @returns {Map<number, DbRow[]>} */
export function grouped(rows, column) {
  const map = new Map();
  for (const r of rows) {
    const list = map.get(Number(r[column]));
    if (list) list.push(r); else map.set(Number(r[column]), [r]);
  }
  return map;
}

/**
 * All products with their parts, variants and numbers.
 * @param {import('../core/types.js').Db} db
 * @param {Map<number, number>|null} [perPart] other pieces per product per part id, for the preview before saving
 * @returns {Record<string, any>[]}
 */
export function productStock(db, perPart = null) {
  const parts = grouped(db.prepare('SELECT * FROM product_parts ORDER BY id').all()
    .map((p) => (perPart?.has(Number(p.id)) ? { ...p, per_product: perPart.get(Number(p.id)) } : p)), 'product_id');
  const variants = grouped(db.prepare('SELECT * FROM product_variants ORDER BY id').all(), 'product_id');
  const prints = grouped(printRows(db), 'variant_id');
  const moves = grouped(db.prepare('SELECT * FROM product_moves').all(), 'variant_id');
  return db.prepare('SELECT * FROM products ORDER BY sortkey(name), id').all().map((product) => {
    const own = parts.get(Number(product.id)) || [];
    return { ...product, parts: own, variants: (variants.get(Number(product.id)) || [])
      .map((v) => variantStock(v, own, prints.get(Number(v.id)) || [], moves.get(Number(v.id)) || [])) };
  });
}
