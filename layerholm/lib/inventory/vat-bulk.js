// Entries from before the feature "purchase_vat" have a price but say nothing about VAT. They are never converted on their own; here is the
// change for all of them at once: count, preview, apply, undo (table vat_undo keeps the last run only).
import { VAT_TABLES } from '../db/vat-columns.js';
import { HttpError } from '../http/http-error.js';
import { cleanVatMode, cleanVatPct, priceDigits, priceParts, vatConfig } from './vat-price.js';

/** What can be converted: the price of each table and the shipping of a goods receipt, each with its own columns */
const TARGETS = [...VAT_TABLES.map((table) => ({ table, price: 'price', net: 'price_net', mode: 'vat_mode', pct: 'vat_pct' })),
  { table: 'purchases', price: 'shipping', net: 'shipping_net', mode: 'shipping_vat_mode', pct: 'shipping_vat_pct' }];
/** Examples the preview shows */
const EXAMPLES = 5;

/** @typedef {typeof TARGETS[number]} Target */

/** Rows of one table that carry an amount but no kind. @param {import('../core/types.js').Db} db @param {Target} t */
const openRows = (db, t) => db.prepare(`SELECT id, ${t.price} AS price FROM ${t.table} WHERE ${t.mode} IS NULL AND ${t.price} IS NOT NULL AND ${t.price} <> 0`).all();

/** The new values of every open row. @param {import('../core/types.js').Db} db @param {'gross'|'net'} mode @param {number} pct */
function planned(db, mode, pct) {
  return TARGETS.flatMap((t) => openRows(db, t).map((row) => ({ t, id: Number(row.id), before: Number(row.price),
    after: priceParts(Number(row.price), mode, pct, priceDigits(t.table)) })));
}
/** Cents per euro */
const CENTS = 100;
/** Sum in whole cents. @param {number[]} amounts @returns {number} */
const sum = (amounts) => Math.round(amounts.reduce((total, a) => total + Math.round(a * CENTS), 0)) / CENTS;

/** The choice of the request. @param {Record<string, any>} body @param {number} usual @returns {{ mode: 'gross'|'net', pct: number }} */
function choice(body, usual) {
  const mode = cleanVatMode(body.mode);
  if (!mode) throw new HttpError(400, 'Wähle „mit MwSt.“ oder „ohne MwSt.“');
  return { mode, pct: cleanVatPct(body.pct, usual) };
}

/** Write one row and note how to take it back. @param {import('../core/types.js').Db} db @param {ReturnType<typeof planned>[number]} row */
function writeRow(db, { t, id, before, after }) {
  db.prepare(`UPDATE ${t.table} SET ${t.price} = ?, ${t.net} = ?, ${t.mode} = ?, ${t.pct} = ? WHERE id = ?`)
    .run(Number(after.price), after.price_net, after.vat_mode, after.vat_pct, id);
  db.prepare('INSERT INTO vat_undo (table_name, row_id, old_price, new_price) VALUES (?, ?, ?, ?)').run(t.table, id, before, Number(after.price));
}

/** Take back one noted row, unless its amount was changed since. @param {import('../core/types.js').Db} db @param {Record<string, any>} note */
function undoRow(db, note) {
  const t = TARGETS.find((x) => x.table === note.table_name);
  if (!t) return 0;
  return Number(db.prepare(`UPDATE ${t.table} SET ${t.price} = ?, ${t.net} = NULL, ${t.mode} = NULL, ${t.pct} = NULL
    WHERE id = ? AND ${t.price} = ? AND ${t.mode} IS NOT NULL`).run(note.old_price, note.row_id, note.new_price).changes);
}

/**
 * The bulk change of old entries.
 * @param {{ db: import('../core/types.js').Db, transaction: <T>(fn: () => T) => T }} core
 */
export function createVatBulk({ db, transaction }) {
  /** How many entries say nothing, per table, and whether a run can be taken back. */
  function overview() {
    const counts = Object.fromEntries(TARGETS.map((t) => [t.table, openRows(db, t).length]));
    const undo = Number(db.prepare('SELECT COUNT(*) AS n FROM vat_undo').get()?.n);
    return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0), undo };
  }
  /** What a run would do. @param {Record<string, any>} body */
  function preview(body) {
    const { mode, pct } = choice(body, vatConfig(db).pct);
    const rows = planned(db, mode, pct);
    return { rows: rows.length, paid_before: sum(rows.map((r) => r.before)), paid_after: sum(rows.map((r) => Number(r.after.price))),
      net_after: sum(rows.map((r) => Number(r.after.price_net))),
      examples: rows.slice(0, EXAMPLES).map((r) => ({ before: r.before, paid: r.after.price, net: r.after.price_net })) };
  }
  /** Convert all open rows. The number the preview showed must still hold. @param {Record<string, any>} body */
  function apply(body) {
    const { mode, pct } = choice(body, vatConfig(db).pct);
    return transaction(() => {
      const rows = planned(db, mode, pct);
      if (body.rows !== undefined && Number(body.rows) !== rows.length) throw new HttpError(409, 'Inzwischen hat sich etwas geändert. Sieh die Vorschau neu an.');
      db.exec('DELETE FROM vat_undo');
      for (const row of rows) writeRow(db, row);
      return { changed: rows.length };
    });
  }
  /** Take the last run back. */
  function undo() {
    return transaction(() => {
      const notes = db.prepare('SELECT * FROM vat_undo').all();
      const restored = notes.reduce((n, note) => n + undoRow(db, note), 0);
      db.exec('DELETE FROM vat_undo');
      return { restored, skipped: notes.length - restored };
    });
  }
  return { overview, preview, apply, undo };
}
