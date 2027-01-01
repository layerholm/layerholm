// What the shopping list and the order suggestion ask per entry, read once per request and sorted by variety: with hundreds of
// entries one query per entry reads the whole stock hundreds of times. Entry: purchaseIndex. Nothing is kept beyond the request.
import { nameKey } from '../util/name-key.js';
import { NORMAL_SPOOL_SQL } from '../util/util.js';
import { expensePieces } from './pack-price.js';

/** @typedef {import('../core/types.js').DbRow} DbRow */

/** A price per piece keeps fractions of a cent: this many steps per euro */
const PIECE_PRICE_STEPS = 1e4;

/** Spools per pack of the link a row of the price history belongs to (1 if unknown). */
export const HISTORY_PACK_SQL = `MAX(1, COALESCE((SELECT CASE price_history.link WHEN 1 THEN s.pack_qty WHEN 2 THEN s.pack_qty2 END FROM shopping s
  WHERE s.id = price_history.shopping_id), (SELECT l.pack_qty FROM shop_links l WHERE l.id = price_history.link - 100), 1))`;

/** Key of a variety or of a manufacturer and material, compared like namekey() in SQL. @param {unknown[]} parts @returns {string} */
const keyOf = (parts) => JSON.stringify(parts.map(nameKey));

/** Name as compared: exactly this item, only upper and lower case do not matter. @param {unknown} v @returns {string} */
const sameName = (v) => nameKey(String(v ?? '').trim());

/**
 * Rows by key, in the order of the rows.
 * @param {DbRow[]} rows
 * @param {(row: DbRow) => string|null} keyFor null = the row belongs to no key
 * @returns {Map<string, DbRow[]>}
 */
function grouped(rows, keyFor) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    if (key === null) continue;
    const list = map.get(key);
    if (list) list.push(row); else map.set(key, [row]);
  }
  return map;
}

/** Key of a spool row by variety; without manufacturer or material it matches nothing (as in SQL). @param {DbRow} s @returns {string|null} */
const spoolVariety = (s) => (s.manufacturer === null || s.material === null ? null : keyOf([s.manufacturer, s.material, s.color ?? '']));
/** Key of a spool row by manufacturer and material. @param {DbRow} s @returns {string|null} */
const spoolMaterial = (s) => (s.manufacturer === null || s.material === null ? null : keyOf([s.manufacturer, s.material]));

/** Value built on first use. @template T @param {() => T} make @returns {() => T} */
function lazy(make) {
  /** @type {{ value: T }|null} */
  let made = null;
  return () => (made ??= { value: make() }).value;
}

/**
 * Priced expenses by item name, newest first, with the price per piece (the expense holds the price of the whole line).
 * @param {DbRow[]} rows expenses, newest first
 * @returns {Map<string, { price: number, list_price: null, purchase_date: string, shop: string }[]>}
 */
function pricesByName(rows) {
  const map = new Map();
  for (const e of rows.filter((r) => r.price > 0)) {
    const found = expensePieces(e), name = sameName(found.name);
    const price = Math.round((e.price / found.pieces) * PIECE_PRICE_STEPS) / PIECE_PRICE_STEPS;
    const list = map.get(name) ?? [];
    map.set(name, list);
    list.push({ price, list_price: null, purchase_date: e.date, shop: e.shop });
  }
  return map;
}

/**
 * Spool purchases, stock counts, expenses and price history, each table read at most once.
 * @param {import('../core/types.js').Db} db
 */
export function purchaseIndex(db) {
  const bought = lazy(() => db.prepare(`SELECT manufacturer, material, color, price, list_price, purchase_date, shop, color_hex, more_colors, weight_g FROM spools
    WHERE ${NORMAL_SPOOL_SQL} ORDER BY purchase_date DESC, id DESC`).all());
  const byVariety = lazy(() => grouped(bought(), spoolVariety));
  const byMaterial = lazy(() => grouped(bought(), spoolMaterial));
  const stocked = lazy(() => grouped(db.prepare("SELECT manufacturer, material, color FROM spools WHERE status <> 'empty' AND COALESCE(is_sample,0) = 0").all(),
    spoolVariety));
  const expenses = lazy(() => pricesByName(db.prepare('SELECT description, price, pack_qty, created_at, date, shop FROM expenses WHERE price > 0'
    + ' ORDER BY date DESC, id DESC').all()));
  const history = lazy(() => new Map(db.prepare(`SELECT shopping_id, MIN(price / ${HISTORY_PACK_SQL}) AS low, MAX(price / ${HISTORY_PACK_SQL}) AS high,
    COUNT(DISTINCT date) AS days FROM price_history WHERE date >= date('now', local_offset(),'-90 day') GROUP BY shopping_id`).all().map((r) => [r.shopping_id, r])));
  return {
    /** Purchases of the variety, newest first. @param {unknown[]} variety manufacturer, material, color @returns {DbRow[]} */
    same: (variety) => byVariety().get(keyOf(variety)) ?? [],
    /** Purchases of manufacturer and material in any color (without color_hex). @param {unknown[]} variety @returns {DbRow[]} */
    similar: (variety) => (byMaterial().get(keyOf(variety.slice(0, 2))) ?? []).map(({ color_hex: _hex, more_colors: _more, ...row }) => row),
    /** Spools of the variety in stock. @param {unknown[]} variety @returns {number} */
    stock: (variety) => stocked().get(keyOf(variety))?.length ?? 0,
    /** Earlier purchases of the item with exactly this name. @param {string} name @returns {object[]} */
    expenses: (name) => expenses().get(sameName(name)) ?? [],
    /** Lowest and highest price per spool of an entry in the last 90 days. @param {number} id shopping entry @returns {DbRow} */
    histStat: (id) => history().get(id) ?? { low: null, high: null, days: 0 },
  };
}
