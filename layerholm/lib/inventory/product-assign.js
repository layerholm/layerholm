// Which pieces of a print go into the stock of finished products (table print_products). The window of a print reads and replaces the rows of one
// print as a whole, so saving twice counts once. A product with the switch "count this file every time" (one variant only) takes over its rows
// for a new print of the same file, also for prints nobody enters by hand.
import { goodPieces, printRows } from './product-stock.js';
import { whole } from './product-input.js';
import { productPlace } from './product-transfer.js';
import { isOn } from '../core/features.js';
import { onePlateFile, platesOfFile, severalPlates } from '../util/print-plate.js';

/** @typedef {import('../core/types.js').Db} Db */

/** Rows one print can have (several plates parts, colours). */
const MAX_ROWS = 30;

/** Products to choose from: names, variants and parts, no numbers and no notes. @param {Db} db */
function choices(db) {
  const variants = db.prepare('SELECT id, product_id, name FROM product_variants ORDER BY id').all();
  const parts = db.prepare('SELECT id, product_id, name, per_product FROM product_parts ORDER BY id').all();
  /** The entries of one product, without the product id. @param {Record<string, any>[]} list @param {unknown} productId */
  const of = (list, productId) => list.filter((x) => x.product_id === productId).map(({ product_id: _id, ...rest }) => rest);
  return db.prepare('SELECT id, name FROM products ORDER BY name COLLATE NOCASE, id').all()
    .map((p) => ({ id: p.id, name: p.name, variants: of(variants, p.id), parts: of(parts, p.id) }));
}

/** Good pieces of these rows: whole products, or pieces of parts. @param {Record<string, any>[]} rows @param {boolean} parts @returns {number} */
const countedPieces = (rows, parts) => rows.filter((row) => Boolean(row.product_part_id) === parts)
  .reduce((sum, row) => sum + goodPieces(/** @type {any} */ (row)).count, 0);

/** Rows of a print as the window takes them; rows whose variant or part is gone stay out. @param {Db} db @param {number} printId */
const rowsOfPrint = (db, printId) => db.prepare(`SELECT pp.variant_id, pp.product_part_id, pp.qty, pp.good, pp.location_id FROM print_products pp
  JOIN product_variants v ON v.id = pp.variant_id
  WHERE pp.print_id = ? AND (pp.product_part_id = 0 OR EXISTS (SELECT 1 FROM product_parts t WHERE t.id = pp.product_part_id)) ORDER BY pp.id`).all(printId);

/** The assigned prints of a file, newest first, optionally those of one variant. @param {Db} db @param {string} file @param {number} [variantId] */
function assignedPrints(db, file, variantId) {
  const onVariant = variantId ? 'AND pp.variant_id = ?' : '';
  return db.prepare(`SELECT DISTINCT p.id FROM prints p JOIN print_products pp ON pp.print_id = p.id JOIN product_variants v ON v.id = pp.variant_id
    WHERE p.file_name = ? ${onVariant} ORDER BY p.id DESC`).all(file, ...(variantId ? [variantId] : [])).map((r) => Number(r.id));
}

/** Do these prints name different things or numbers? @param {Db} db @param {number[]} ids @param {number} [variantId] */
function differ(db, ids, variantId) {
  const kinds = ids.map((id) => rowsOfPrint(db, id).filter((r) => !variantId || r.variant_id === variantId)
    .map((r) => `${r.variant_id}:${r.product_part_id}:${r.qty}`).sort().join(' '));
  return new Set(kinds).size > 1;
}

/**
 * The print to take the assignment from: the newest assigned one of the same file and plate. A file of several plates needs the plate on both sides.
 * While a plate is unknown and the earlier assignments differ, nothing is guessed (0).
 * @param {Db} db
 * @param {string} file
 * @param {number|null} plate of the new print
 * @param {{ variantId?: number, skip?: number }} [only] one variant; a print that does not count
 * @returns {number}
 */
function sameFilePrint(db, file, plate, { variantId, skip } = {}) {
  const ids = assignedPrints(db, file, variantId).filter((id) => id !== skip);
  const plates = platesOfFile(db, file);
  if (severalPlates(file, plates)) return (plate && ids.find((id) => plates.get(id) === plate)) || 0;
  const unsure = !onePlateFile(file) && (!plate || ids.some((id) => !plates.get(id)));
  return unsure && differ(db, ids, variantId) ? 0 : ids[0] ?? 0;
}

/**
 * A new print of a file that a product counts every time (feature on): take over the pieces of the last print of this file and plate (the good pieces are
 * asked again). Without a clear plate the print stays without an assignment.
 * @param {Db} db
 * @param {Record<string, any>} settings
 * @param {number} printId the new print
 * @param {string|null|undefined} file its file name
 * @returns {number} the print
 */
export function autoAssign(db, settings, printId, file) {
  if (!file || !isOn(settings, 'product_stock')) return printId;
  const counted = db.prepare(`SELECT MIN(v.id) AS variant_id FROM products p JOIN product_variants v ON v.product_id = p.id
    WHERE p.auto_file = 1 GROUP BY p.id HAVING COUNT(*) = 1`).all();
  const insert = db.prepare('INSERT OR IGNORE INTO print_products (print_id, variant_id, product_part_id, qty, location_id) VALUES (?, ?, ?, ?, ?)');
  const plate = platesOfFile(db, file).get(printId) ?? null;
  for (const { variant_id: variantId } of counted) {
    const last = sameFilePrint(db, file, plate, { variantId: Number(variantId), skip: printId });
    for (const r of last ? rowsOfPrint(db, last).filter((x) => x.variant_id === variantId) : []) {
      insert.run(printId, variantId, r.product_part_id, r.qty, r.location_id);
    }
  }
  return printId;
}

/**
 * Read and replace the assignments of a print.
 * @param {{ db: Db, transaction: (fn: () => any) => any, HttpError: import('../core/types.js').HttpErrorClass }} deps
 */
export function createProductAssign({ db, transaction, HttpError }) {
  /** Throw with status. @param {number} status @param {string} text @returns {never} */
  const fail = (status, text) => { throw new HttpError(status, text); };

  /** The print must be there. @param {number} printId @returns {void} */
  const needPrint = (printId) => { if (!db.prepare('SELECT 1 FROM prints WHERE id = ?').get(printId)) fail(404, 'Diesen Druck gibt es nicht.'); };

  /** What the window of a print shows. @param {number} printId */
  function forPrint(printId) {
    needPrint(printId);
    const rows = printRows(db, 'pp.print_id = ?', [printId]);
    return { products: choices(db), rows: rowsOfPrint(db, printId), counted: countedPieces(rows, false), counted_parts: countedPieces(rows, true) };
  }

  /** What the form of a new print shows: the rows of the last print of the same file and plate as a suggestion. @param {string} file @param {number|null} plate */
  function forFile(file, plate) {
    const last = file ? sameFilePrint(db, file, plate) : 0;
    return { products: choices(db), rows: last ? rowsOfPrint(db, last).map((r) => ({ ...r, good: null })) : [], counted: 0, counted_parts: 0 };
  }

  /** One row of the input, checked against products, variants and parts. @param {Record<string, any>} input */
  function cleanRow(input) {
    const variant = db.prepare('SELECT id, product_id FROM product_variants WHERE id = ?').get(Number(input?.variant_id) || 0)
      || fail(404, 'Diese Ausführung gibt es nicht.');
    const parts = db.prepare('SELECT id FROM product_parts WHERE product_id = ?').all(variant.product_id);
    const partId = Number(input.product_part_id) || 0;
    if (parts.length ? !parts.some((p) => p.id === partId) : partId !== 0) fail(400, 'Wähle, welches Teil gedruckt wurde.');
    const qty = whole(input.qty, 'Stück', 1) ?? fail(400, 'Gib an, wie viele Stück der Druck hat.');
    const good = whole(input.good, 'Gute Stück', 0);
    if (good !== null && good > qty) fail(400, 'Mehr gute Stück als gedruckte Stück.');
    return { variantId: Number(variant.id), partId, qty, good, place: input.location_id };
  }

  /**
   * The place of a row: what was sent, else the one the row had before (a client that does not know places keeps them).
   * @param {Record<string, any>[]} before rows of the print
   * @param {{ variantId: number, partId: number, place: unknown }} row
   * @returns {number|null}
   */
  function placeOf(before, row) {
    const old = before.find((o) => o.variant_id === row.variantId && o.product_part_id === row.partId)?.location_id ?? null;
    if (row.place === undefined) return old;
    return Number(row.place) === old ? old : productPlace(db, row.place) || null;
  }

  /** Replace all rows of a print. @param {number} printId @param {unknown} list */
  function set(printId, list) {
    needPrint(printId);
    if (!Array.isArray(list) || list.length > MAX_ROWS) fail(400, 'Die Zuordnung zum Vorrat fehlt oder ist zu lang.');
    const rows = list.map(cleanRow);
    if (new Set(rows.map((r) => `${r.variantId}:${r.partId}`)).size !== rows.length) fail(400, 'Dasselbe steht zweimal in der Liste.');
    transaction(() => {
      const before = db.prepare('SELECT * FROM print_products WHERE print_id = ?').all(printId);
      db.prepare('DELETE FROM print_products WHERE print_id = ?').run(printId);
      const insert = db.prepare('INSERT INTO print_products (print_id, variant_id, product_part_id, qty, good, location_id) VALUES (?, ?, ?, ?, ?, ?)');
      for (const r of rows) insert.run(printId, r.variantId, r.partId, r.qty, r.good, placeOf(before, r));
    });
  }

  return { forPrint, forFile, set };
}
