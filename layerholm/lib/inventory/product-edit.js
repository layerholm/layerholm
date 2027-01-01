// Write products, variants, parts and bookings (lib/inventory/product-routes.js). Removing a product or a variant puts it into the trash with
// everything that counts for it; the print assignments stay in one piece with it.
import { openMarketOf } from './market.js';
import { nowIso } from '../core/input-values.js';
import { HttpError, mustExist, mustChange } from '../http/http-error.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */

/**
 * Store of the finished products.
 * @param {{ db: import('../core/types.js').Db, transaction: (fn: () => any) => any, trash: { put: Function } }} deps
 */
export function createProductEdit({ db, transaction, trash }) {
  /** Rows of a table with this value in a column (column names from the code only). @type {(table: string, column: string, value: number) => DbRow[]} */
  const rowsOf = (table, column, value) => db.prepare(`SELECT * FROM ${table} WHERE ${column} = ? ORDER BY id`).all(value);
  /** The product or 404. @param {number} id @returns {DbRow} */
  const productOf = (id) => mustExist(db.prepare('SELECT * FROM products WHERE id = ?').get(id), 'Produkt nicht gefunden');

  /**
   * Names of the variants and the auto switch must fit the number of variants.
   * @param {number} autoFile
   * @param {Record<string, any>[]} variants all variants after saving
   * @returns {void}
   * @throws {HttpError} 400
   */
  function checkVariants(autoFile, variants) {
    if (variants.length < 2) return;
    if (variants.some((v) => !v.name)) throw new HttpError(400, 'Bei mehreren Varianten braucht jede einen Namen');
    if (autoFile) throw new HttpError(400, '„Diese Datei immer mitzählen“ geht nur bei einer Variante. Schalte es aus oder lösche die anderen Varianten');
  }

  /** Insert or update the variants of the input; variants that are not named stay. @param {number} productId @param {Record<string, any>[]} list @returns {void} */
  function writeVariants(productId, list) {
    for (const v of list) {
      const args = [v.name, v.color_hex, v.min_stock, v.sku];
      if (!v.id) db.prepare('INSERT INTO product_variants (product_id, name, color_hex, min_stock, sku) VALUES (?, ?, ?, ?, ?)').run(productId, ...args);
      else mustChange(db.prepare('UPDATE product_variants SET name = ?, color_hex = ?, min_stock = ?, sku = ? WHERE id = ? AND product_id = ?')
        .run(...args, v.id, productId), 'Variante nicht gefunden');
    }
  }

  /** Insert or update the parts of the input; parts that are not named stay. @param {number} productId @param {Record<string, any>[]} list @returns {void} */
  function writeParts(productId, list) {
    for (const p of list) {
      if (!p.id) db.prepare('INSERT INTO product_parts (product_id, name, per_product, piece_g) VALUES (?, ?, ?, ?)').run(productId, p.name, p.per_product, p.piece_g);
      else mustChange(db.prepare('UPDATE product_parts SET name = ?, per_product = ?, piece_g = ? WHERE id = ? AND product_id = ?')
        .run(p.name, p.per_product, p.piece_g, p.id, productId), 'Teil nicht gefunden');
    }
  }

  /** New product; without a variant it gets one without a name. @param {Record<string, any>} input @returns {number} */
  function create(input) {
    const variants = input.variants.length ? input.variants : [{ id: 0, name: '', color_hex: null, min_stock: null, sku: null }];
    checkVariants(input.auto_file, variants);
    return transaction(() => {
      const id = Number(db.prepare('INSERT INTO products (name, note, model_id, auto_file, piece_g, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(input.name, input.note, input.model_id, input.auto_file, input.piece_g, nowIso()).lastInsertRowid);
      writeVariants(id, variants.map((/** @type {any} */ v) => ({ ...v, id: 0 })));
      writeParts(id, input.parts.map((/** @type {any} */ p) => ({ ...p, id: 0 })));
      return id;
    });
  }

  /** Change a product. @param {number} id @param {Record<string, any>} input @returns {void} */
  function update(id, input) {
    productOf(id);
    const kept = rowsOf('product_variants', 'product_id', id).filter((v) => !input.variants.some((/** @type {any} */ x) => x.id === v.id));
    checkVariants(input.auto_file, [...kept, ...input.variants]);
    transaction(() => {
      db.prepare('UPDATE products SET name = ?, note = ?, model_id = ?, auto_file = ?, piece_g = ? WHERE id = ?')
        .run(input.name, input.note, input.model_id, input.auto_file, input.piece_g, id);
      writeVariants(id, input.variants);
      writeParts(id, input.parts);
    });
  }

  /** Delete rows of a table by id. @param {string} table @param {DbRow[]} rows @returns {void} */
  const drop = (table, rows) => { for (const r of rows) db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(r.id); };

  /** Bookings and print assignments of variants. @param {DbRow[]} variants @returns {Record<string, DbRow[]>} */
  const countedRows = (variants) => ({ product_moves: variants.flatMap((v) => rowsOf('product_moves', 'variant_id', Number(v.id))),
    print_products: variants.flatMap((v) => rowsOf('print_products', 'variant_id', Number(v.id))),
    product_transfers: variants.flatMap((v) => rowsOf('product_transfers', 'variant_id', Number(v.id))) });

  /** Put rows into the trash and delete them. @param {string} kind @param {string} label @param {Record<string, DbRow[]>} rows @returns {number} trash id */
  function trashRows(kind, label, rows) {
    return transaction(() => {
      const trashId = trash.put(kind, label, rows);
      for (const [table, list] of Object.entries(rows)) drop(table, list);
      return trashId;
    });
  }

  /** Packed pieces cannot lose their variant. @param {DbRow[]} variants @returns {void} */
  function notPacked(variants) {
    const name = variants.map((v) => openMarketOf(db, Number(v.id))).find(Boolean);
    if (name) throw new HttpError(409, `Teile davon sind für den Markt „${name}“ eingepackt. Rechne den Markt erst ab oder pack sie aus`);
  }

  /** Delete a product with all its variants, parts, bookings and assignments. @param {number} id @returns {number} trash id */
  function removeProduct(id) {
    const product = productOf(id), variants = rowsOf('product_variants', 'product_id', id);
    notPacked(variants);
    return trashRows('products', String(product.name), { products: [product], product_variants: variants,
      product_parts: rowsOf('product_parts', 'product_id', id), ...countedRows(variants) });
  }

  /** Delete one variant (the last one stays). @param {number} id @returns {number} trash id */
  function removeVariant(id) {
    const variant = mustExist(db.prepare('SELECT * FROM product_variants WHERE id = ?').get(id), 'Variante nicht gefunden');
    if (rowsOf('product_variants', 'product_id', Number(variant.product_id)).length < 2) throw new HttpError(400, 'Ein Produkt braucht mindestens eine Variante');
    notPacked([variant]);
    const label = `${productOf(Number(variant.product_id)).name} · ${variant.name || 'Variante'}`;
    return trashRows('product_variants', label, { product_variants: [variant], ...countedRows([variant]) });
  }

  /** Drop assignments of this part whose print is gone for good (not in the trash either): they count nowhere. @param {number} id @returns {void} */
  function dropLostPrints(id) {
    db.prepare(`DELETE FROM print_products WHERE product_part_id = ? AND print_id NOT IN (SELECT id FROM prints) AND print_id NOT IN
      (SELECT json_extract(p.value, '$.id') FROM trash t, json_each(t.data, '$.rows.prints') p WHERE t.restored_at IS NULL)`).run(id);
  }

  /** Delete a part. Refused once pieces are booked for it: they would vanish from the stock. @param {number} id @returns {void} */
  function removePart(id) {
    mustExist(db.prepare('SELECT 1 FROM product_parts WHERE id = ?').get(id), 'Teil nicht gefunden');
    dropLostPrints(id);
    if (db.prepare('SELECT 1 FROM print_products WHERE product_part_id = ? UNION ALL SELECT 1 FROM product_moves WHERE product_part_id = ? LIMIT 1').get(id, id)) {
      throw new HttpError(409, 'Für dieses Teil gibt es schon Drucke oder Buchungen. Benenne es um, statt es zu löschen');
    }
    db.prepare('DELETE FROM product_parts WHERE id = ?').run(id);
  }

  return { create, update, removeProduct, removeVariant, removePart };
}
