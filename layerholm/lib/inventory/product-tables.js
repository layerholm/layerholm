// Tables of the stock of finished products (feature `product_stock`, page #products, lib/inventory/product-stock.js).
// Only new tables and new columns that have a default, and no higher user_version, so an older version of the app ignores them.
// No foreign keys on purpose: the trash (lib/db/trash.js) and the backup restore bring rows back in any order, and a booking keeps the number of a
// project that is deleted (AUTOINCREMENT never gives the number away again). Only reservations leave with their project.
import { productStock } from './product-stock.js';

/**
 * A deleted project frees its reserved pieces: the reservations go into the trash with it and come back with it.
 * @param {import('../core/types.js').Db} db
 * @param {string} table of the deleted record
 * @param {number} id
 * @returns {{ product_moves?: Record<string, any>[] }} rows for the trash entry
 */
export function takeReservationRows(db, table, id) {
  if (table !== 'projects') return {};
  const rows = db.prepare("SELECT * FROM product_moves WHERE project_id = ? AND kind = 'reserved' ORDER BY id").all(id);
  if (!rows.length) return {};
  db.prepare("DELETE FROM product_moves WHERE project_id = ? AND kind = 'reserved'").run(id);
  return { product_moves: rows };
}

/**
 * What to say about reservations that come back from the trash: a variant that now has more reserved than stored, or that is gone.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>[]} rows bookings of the trash entry
 * @returns {string[]}
 */
export function reservationNotes(db, rows) {
  const ids = new Set(rows.filter((r) => r.kind === 'reserved').map((r) => Number(r.variant_id)));
  if (!ids.size) return [];
  const short = productStock(db).flatMap((p) => p.variants.filter((/** @type {any} */ v) => ids.delete(v.id) && v.free < 0)
    .map((/** @type {any} */ v) => [p.name, v.name].filter(Boolean).join(' · ')));
  const gone = ids.size ? ['Eine Reservierung kam nicht zurück: Das fertige Teil ist gelöscht.'] : [];
  return [...gone, ...short.map((name) => `Fehlbestand bei „${name}“: Jetzt ist mehr reserviert, als da ist. Bitte zähl nach.`)];
}

/** Columns added after the first version of the tables: [table, column, SQL type]. */
const ADDED_COLUMNS = [
  // weight of one piece in grams, only to split the cost of a plate that holds several products
  ['products', 'piece_g', 'REAL'], ['product_parts', 'piece_g', 'REAL'],
  // unit_cost: entered by hand for opening stock, frozen for a booking that takes pieces out (cost per piece with a known cost, without the part of
  // the own project); cost_unknown: pieces of that booking without a known cost (NULL = never frozen, all unknown);
  // cost_own: cost the project of the booking already has with its prints; cost_elsewhere: part of the cost that other projects have with theirs
  ['product_moves', 'unit_cost', 'REAL'], ['product_moves', 'cost_unknown', 'INTEGER'], ['product_moves', 'cost_own', 'REAL'],
  ['product_moves', 'cost_elsewhere', 'REAL'],
  // the storage location the pieces went to or left (NULL = no place)
  ['print_products', 'location_id', 'INTEGER'], ['product_moves', 'location_id', 'INTEGER'],
  // the invoice for which the pieces were taken: a cancellation can offer to give them back
  ['product_moves', 'invoice_no', 'TEXT'],
  // 1 = the pieces were reserved before that invoice took them: giving them back makes a reservation again
  ['product_moves', 'from_reservation', 'INTEGER'],
  // the market the pieces are packed for or were booked by (lib/inventory/market.js)
  ['product_moves', 'market_id', 'INTEGER'],
];

/** Add the columns an older table lacks. @param {import('../core/types.js').Db} db @returns {void} */
function addProductColumns(db) {
  for (const [table, column, type] of ADDED_COLUMNS) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

/** Create the tables of the finished products. @param {import('../core/types.js').Db} db @returns {void} */
export function createProductTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note TEXT, model_id INTEGER,
    auto_file INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS product_variants (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, name TEXT NOT NULL,
    color_hex TEXT, min_stock INTEGER, sku TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS product_parts (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, name TEXT NOT NULL,
    per_product INTEGER NOT NULL DEFAULT 1)`);
  // product_part_id 0 = whole product; good = good pieces of a partly good print (NULL = not asked)
  db.exec(`CREATE TABLE IF NOT EXISTS print_products (id INTEGER PRIMARY KEY AUTOINCREMENT, print_id INTEGER NOT NULL, variant_id INTEGER NOT NULL,
    product_part_id INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL, good INTEGER)`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS print_products_once ON print_products(print_id, variant_id, product_part_id)');
  // product_part_id != 0: only the pieces taken over from a print that was removed for good
  db.exec(`CREATE TABLE IF NOT EXISTS product_moves (id INTEGER PRIMARY KEY AUTOINCREMENT, variant_id INTEGER NOT NULL, product_part_id INTEGER NOT NULL DEFAULT 0,
    kind TEXT NOT NULL, qty INTEGER NOT NULL, date TEXT NOT NULL, project_id INTEGER, note TEXT, created_at TEXT NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS product_moves_variant ON product_moves(variant_id)');
  // pieces moved from one place to another (0 = no place); the stock itself does not change
  db.exec(`CREATE TABLE IF NOT EXISTS product_transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, variant_id INTEGER NOT NULL, from_id INTEGER NOT NULL DEFAULT 0,
    to_id INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL, date TEXT NOT NULL, created_at TEXT NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS product_transfers_variant ON product_transfers(variant_id)');
  createMarketTables(db);
  addProductColumns(db);
  createMarketLeftTrigger(db);
  detachMarketStrays(db);
}

/**
 * v2026.12.29 knows no markets: there a packed reservation can be handed over, billed or moved like any other and would keep its `market_id`.
 * The market would then stand still, and taking a closing back would delete that sale. The trigger lets such a booking leave the market at once.
 * Plain SQL only, it has to run under the earlier version too.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createMarketLeftTrigger(db) {
  db.exec(`CREATE TRIGGER IF NOT EXISTS product_moves_market_left AFTER UPDATE OF kind, variant_id, project_id ON product_moves
    WHEN OLD.market_id IS NOT NULL AND (OLD.kind = 'reserved' OR NEW.kind = 'reserved')
      AND (NEW.kind <> OLD.kind OR NEW.variant_id <> OLD.variant_id OR NEW.project_id IS NOT NULL)
    BEGIN UPDATE product_moves SET market_id = NULL WHERE id = NEW.id; END`);
}

/** Markets that are not closed (or gone) have booked nothing: what is no reservation there is a sale of its own. */
const STRAY_OPEN = `UPDATE product_moves SET market_id = NULL WHERE market_id IS NOT NULL AND kind <> 'reserved'
  AND NOT EXISTS (SELECT 1 FROM markets m WHERE m.id = product_moves.market_id AND m.closed_at IS NOT NULL)`;

/**
 * A closing books at most one sale per variant, as the newest row, and none if nothing was sold. Every other sale of a closed market
 * is a handed-over reservation. A single sale of a variant the closing did sell stays: nothing tells the two apart.
 */
const STRAY_CLOSED = `UPDATE product_moves SET market_id = NULL WHERE market_id IS NOT NULL AND kind = 'sold' AND (
  EXISTS (SELECT 1 FROM product_moves n WHERE n.market_id = product_moves.market_id AND n.variant_id = product_moves.variant_id
    AND n.kind = 'sold' AND n.id > product_moves.id)
  OR EXISTS (SELECT 1 FROM market_items i WHERE i.market_id = product_moves.market_id AND i.variant_id = product_moves.variant_id
    AND i.qty - i.rest - i.gifted - i.broken = 0))`;

/**
 * Set right what happened before the trigger existed, or what a restored backup brings: only the clear cases.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function detachMarketStrays(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'markets'").get()) return;
  db.exec(STRAY_OPEN);
  db.exec(STRAY_CLOSED);
}

/**
 * Markets and their packed lines. `rev` rises with every change, the three *_top/_from numbers tell whether a closing can be taken back.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
function createMarketTables(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS markets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, date TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0, closed_at TEXT, booked_on TEXT, cash_amount REAL, card_amount REAL, income_amount REAL, vat_pct REAL,
    booked_top INTEGER, moved_from INTEGER, moved_top INTEGER, created_at TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS market_items (id INTEGER PRIMARY KEY AUTOINCREMENT, market_id INTEGER NOT NULL, variant_id INTEGER NOT NULL,
    name TEXT NOT NULL, qty INTEGER NOT NULL, price REAL NOT NULL DEFAULT 0, rest INTEGER, gifted INTEGER,
    broken INTEGER)`);
  db.exec('CREATE INDEX IF NOT EXISTS market_items_market ON market_items(market_id)');
}
