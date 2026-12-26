// What has to be computed from existing rows: once when an update adds a column or a table (lib/db/schema.js) and again when a backup from
// before that is restored (migrateRestored in schema.js).
import fs from 'node:fs';
import { customerKindDetect } from '../billing/dunning-fees.js';

/** The former table of the receipts per device */
export const OLD_RECEIPT_TABLE = JSON.parse(fs.readFileSync(new URL('./legacy/schema-old.json', import.meta.url), 'utf8')).purchaseReceiptsTable;

// SQL condition: does one of the columns contain a refill hint (see REFILL_RE in lib/db/tables-rules.js)
const REFILL_WORDS = ['refill', 'nachfüll', 'ohne spule', 'spulenlos', 'masterspool', 'master spool'];
/**
 * Returns the SQL condition.
 * @param {string[]} columns
 * @returns {string} SQL condition
 */
const refillSql = (columns) => `(${columns.map((c) => REFILL_WORDS.map((word) => `LOWER(COALESCE(${c}, '')) LIKE '%${word}%'`).join(' OR ')).join(' OR ')})`;

/** A storage location whose name starts like this counts as dry */
export const DRY_LOCATION_PREFIX = 'Schrank';

// Order numbers of known shops (Amazon, Bambu, Sunlu, Hozo, `Bestellung 123456`, `#1234`) in the notes
const ORDER_NO_RE = /(EN\d{10,}|\d{3}-\d{7}-\d{7}|SL\d+DE\d+|HOZO\d+|Bestellung \d{6,}|#\d{4,})/;

// Costs: pre-mark consumables, back-fill warranty and order numbers (once)
/** Back-fill consumables, warranty and order numbers on costs. @param {import('../core/types.js').Db} db @returns {void} */
function backfillExpenseFlags(db) {
  db.exec(`UPDATE expenses SET counts_for_print = 1 WHERE
      description LIKE '%Super Lube%' OR description LIKE '%Synthetik%' OR description LIKE '%Mikrofaser%'
      OR description LIKE '%AAwipes%' OR description LIKE '%ROGGE%' OR description LIKE '%Isopropanol%'`);
  db.exec(`UPDATE expenses SET warranty_until = date(date, '+2 years')
      WHERE warranty_until IS NULL AND price >= 50 AND category IN ('Drucker', 'Zubehör', 'Werkzeug')`);
  const rows = db.prepare(`SELECT e.id, e.notes, p.notes AS pnotes FROM expenses e LEFT JOIN purchases p ON p.id = e.purchase_id`).all();
  const update = db.prepare('UPDATE expenses SET order_no = ? WHERE id = ? AND order_no IS NULL');
  for (const row of rows) {
    const match = String(row.notes || '').match(ORDER_NO_RE) || String(row.pnotes || '').match(ORDER_NO_RE);
    if (match) update.run(match[1].replace(/^Bestellung /, ''), row.id);
  }
}

/** Preset the type of every customer (when in doubt private). @param {import('../core/types.js').Db} db @returns {void} */
function presetCustomerKinds(db) {
  const set = db.prepare('UPDATE customers SET customer_type = ? WHERE id = ?');
  for (const k of db.prepare('SELECT id, name, vat_id, buyer_ref FROM customers').all()) {
    const kind = customerKindDetect(k);
    if (kind !== 'private') set.run(kind, k.id);
  }
}

/**
 * Take over previous receipts per device as receipts with one assignment (amount = previous price, total amount likewise).
 * @param {import('../core/types.js').Db} db
 * @param {string} [from] old table, with a schema if it is not the own database
 * @returns {void}
 */
export function purchaseReceiptsAdopt(db, from = OLD_RECEIPT_TABLE) {
  const printer = db.prepare('SELECT purchase_date, price FROM printers WHERE id = ?');
  const doc = db.prepare(`INSERT INTO purchase_receipt_docs (shop, receipt_no, purchase_date, warranty_months, total, file, file_name, file_type, file_size,
    created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const link = db.prepare('INSERT OR IGNORE INTO purchase_receipt_devices (receipt_id, kind, ref_id, amount) VALUES (?, ?, ?, ?)');
  for (const r of db.prepare(`SELECT * FROM ${from} ORDER BY kind, ref_id`).all()) {
    const p = r.kind === 'printer' ? printer.get(r.ref_id) || {} : null;
    const date = p ? p.purchase_date || null : r.purchase_date || null;
    const price = p ? (Number(p.price) > 0 ? Number(p.price) : null) : r.price ?? null;
    const id = Number(doc.run(r.shop ?? null, r.receipt_no ?? null, date, r.warranty_months ?? null, price, r.file ?? null, r.file_name ?? null,
      r.file_type ?? null, r.file_size ?? null, r.updated_at ?? null, r.updated_at ?? null).lastInsertRowid);
    link.run(id, r.kind, r.ref_id, price);
  }
}

/** A backup from before the receipts for several devices, restored into an installation without receipts. @param {import('../core/types.js').Db} db */
export function adoptBackupReceipts(db) {
  /** Has the attached backup this table? */
  const inBackup = (/** @type {string} */ name) => !!db.prepare("SELECT 1 FROM bk.sqlite_master WHERE type = 'table' AND name = ?").get(name);
  if (!inBackup(OLD_RECEIPT_TABLE) || inBackup('purchase_receipt_docs')) return;
  if (!db.prepare('SELECT 1 FROM main.purchase_receipt_docs LIMIT 1').get()) purchaseReceiptsAdopt(db, `bk.${OLD_RECEIPT_TABLE}`);
}

/**
 * What an update computes once, when it adds the column; a restored backup without the column needs it too (migrateRestored).
 * @type {Record<string, (db: import('../core/types.js').Db) => void>}
 */
export const COLUMN_BACKFILLS = {
  'plates.color': (db) => db.exec(`UPDATE plates SET color = CASE
    WHEN name LIKE '%Glacier%' OR type LIKE '%Glacier%' THEN '#b9d3df'
    WHEN type LIKE '%PEI%' OR name LIKE '%PEI%' THEN '#b8893f'
    WHEN type LIKE '%Cool%' OR name LIKE '%Cool%' THEN '#3a3d40'
    ELSE '#9aa0a6' END`),
  'locations.is_dry': (db) => db.prepare("UPDATE locations SET is_dry = 1 WHERE name LIKE ? || '%'").run(DRY_LOCATION_PREFIX),
  'spools.refill': (db) => db.exec(`UPDATE spools SET refill = 1 WHERE ${refillSql(['material', 'color', 'notes'])}`),
  'shopping.refill': (db) => db.exec(`UPDATE shopping SET refill = 1 WHERE ${refillSql(['material', 'color', 'description', 'notes', 'shop_title'])}`),
  'customers.customer_type': (db) => presetCustomerKinds(db),
  'expenses.counts_for_print': (db) => backfillExpenseFlags(db),
};
