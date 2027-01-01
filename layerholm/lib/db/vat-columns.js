// VAT details beside the purchase prices (feature "purchase_vat", lib/inventory/vat-price.js). The price columns keep their meaning (the amount
// paid), so an older version calculates on as before. Only additions: three columns per table, three for the shipping of a goods receipt.

/** Tables whose column price is a purchase price (the shopping list: the own price of a wanted item) */
export const VAT_TABLES = ['spools', 'hotends', 'expenses', 'shopping', 'parts', 'printers'];

/** Columns beside price: kind the price was typed in ('gross' | 'net', NULL = not said), rate in percent, amount without VAT */
const PRICE_COLUMNS = [['vat_mode', 'TEXT'], ['vat_pct', 'REAL'], ['price_net', 'REAL']];
const SHIPPING_COLUMNS = [['shipping_net', 'REAL'], ['shipping_vat_mode', 'TEXT'], ['shipping_vat_pct', 'REAL']];

/** Names of the columns of a table, empty = no such table. @param {import('../core/types.js').Db} db @param {string} table @returns {Set<string>} */
const columnNames = (db, table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => String(c.name)));

/**
 * A price changed by someone who knows nothing about these columns (an older version after going back) is the amount paid: the stored net
 * amount no longer fits and goes. A change that keeps both amounts together passes (half a cent of rounding).
 * @param {import('../core/types.js').Db} db
 * @param {string} table
 * @returns {void}
 */
function priceTrigger(db, table) {
  db.exec(`CREATE TRIGGER IF NOT EXISTS vat_price_${table} AFTER UPDATE OF price ON ${table}
    WHEN NEW.price IS NOT OLD.price AND NEW.price_net IS NOT NULL AND NEW.price_net IS OLD.price_net
      AND ABS(NEW.price_net * (100 + COALESCE(NEW.vat_pct, 0)) / 100.0 - COALESCE(NEW.price, 0)) > 0.011
    BEGIN UPDATE ${table} SET price_net = NULL, vat_mode = 'gross' WHERE id = NEW.id; END`);
}

/** Add what is missing, to tables that exist. @param {import('../core/types.js').Db} db @param {string} table @param {string[][]} columns */
function addMissing(db, table, columns) {
  const there = columnNames(db, table);
  if (!there.size) return false;
  for (const [name, type] of columns) if (!there.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  return true;
}

/**
 * Columns, triggers and the table for "undo" of the bulk change. Safe to repeat; a table that is created later calls this again.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function addVatColumns(db) {
  for (const table of VAT_TABLES) if (addMissing(db, table, PRICE_COLUMNS)) priceTrigger(db, table);
  addMissing(db, 'purchases', SHIPPING_COLUMNS);
  db.exec(`CREATE TABLE IF NOT EXISTS vat_undo (
    id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL, row_id INTEGER NOT NULL, old_price REAL, new_price REAL)`);
}
