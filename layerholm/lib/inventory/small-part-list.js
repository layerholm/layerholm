// Small parts on the shopping list and back again: one entry per part (kind 'other'), a goods receipt books the bought pieces into the stock of the part,
// and every way that takes the expense away again (receipt deleted, back to incoming, expense deleted, trash) takes the pieces out with it.
// Nothing new is stored: the booking of an expense is in the history of the part (parts_log), the expense itself carries part_id and pack_qty.
import { nowIso } from '../core/input-values.js';

/** Category of the expense of a small part; the receipt line carries the category of the previous line or "Zubehör" by default */
const SMALL_PARTS = 'Kleinteile';
const DEFAULT_CATEGORIES = new Set(['', 'Zubehör', SMALL_PARTS].map((c) => c.toLowerCase()));
/** Notes of the entries the small parts put on the list themselves (partShop, queue) */
const PART_NOTE_RE = /Kleinteil \(/;

/** Name as compared: no outer blanks, upper and lower case do not matter. @param {unknown} value @returns {string} */
const same = (value) => String(value ?? '').trim().toLowerCase();
/** Is the table there? (tests with a partial database) @param {any} db @param {string} name @returns {boolean} */
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
/** Entries of the shopping list (not the wish list) with this name. @param {any} db @param {unknown} name @returns {any[]} */
const listEntries = (db, name) => db.prepare("SELECT * FROM shopping WHERE kind = 'other' AND COALESCE(wish, 0) = 0 ORDER BY (group_id IS NOT NULL), id").all()
  .filter((/** @type {any} */ r) => same(r.description) === same(name));

/**
 * Put a small part onto the shopping list: an entry that is there gets raised if it is too small, otherwise a new one.
 * @param {any} db
 * @param {Record<string, any>} part name, url, price
 * @param {number} qty pieces that have to be on the list
 * @param {string} note
 * @returns {boolean} true if the list changed
 */
export function putPartOnList(db, part, qty, note) {
  const rows = listEntries(db, part.name);
  const there = rows.reduce((n, r) => n + (r.qty || 0), 0);
  if (there >= qty) return false;
  if (rows.length) db.prepare('UPDATE shopping SET qty = ?, notes = COALESCE(notes, ?) WHERE id = ?').run((rows[0].qty || 0) + qty - there, note, rows[0].id);
  else {
    db.prepare("INSERT INTO shopping (kind, description, qty, url, price, notes, created_at) VALUES ('other', ?, ?, ?, ?, ?, ?)")
      .run(part.name, qty, part.url ?? null, part.price ?? null, note, nowIso());
  }
  return true;
}

/** Keep the links of a merged entry: the second link if free, otherwise a further shop link. @param {any} db @param {any} keep @param {any} drop */
function keepLink(db, keep, drop) {
  if (!drop.url || drop.url === keep.url || drop.url === keep.url2) return;
  if (!keep.url) keep.url = drop.url;
  else if (!keep.url2) keep.url2 = drop.url;
  else if (hasTable(db, 'shop_links')) db.prepare('INSERT INTO shop_links (shopping_id, url) VALUES (?, ?)').run(keep.id, drop.url);
}

/** Move what hangs on a merged entry to the entry that stays. @param {any} db @param {number} from @param {number} to */
function moveAttached(db, from, to) {
  for (const table of ['shop_links', 'price_history']) {
    if (!hasTable(db, table)) continue;
    db.prepare(`UPDATE OR IGNORE ${table} SET shopping_id = ? WHERE shopping_id = ?`).run(to, from);
    db.prepare(`DELETE FROM ${table} WHERE shopping_id = ?`).run(from);
  }
}

/** Add the entry drop to keep (amounts add up, nothing gets lost) and delete it. @param {any} db @param {any} keep @param {any} drop */
function mergeEntry(db, keep, drop) {
  keepLink(db, keep, drop);
  const notes = [...new Set([keep.notes, drop.notes].filter(Boolean))].join(' · ') || null;
  Object.assign(keep, { qty: (keep.qty || 1) + (drop.qty || 1), price: keep.price ?? drop.price, notes });
  db.prepare('UPDATE shopping SET qty = ?, price = ?, notes = ?, url = ?, url2 = ? WHERE id = ?').run(keep.qty, keep.price, keep.notes, keep.url, keep.url2, keep.id);
  moveAttached(db, drop.id, keep.id);
  db.prepare('DELETE FROM shopping WHERE id = ?').run(drop.id);
}

/**
 * Older versions stored the entries of small parts as kind 'item', which nothing else knows: turn them into 'other' and merge equal ones.
 * Runs at every start, after a restore and after bringing entries back from the trash; without such rows it does nothing.
 * @param {any} db
 */
export function partListConvert(db) {
  if (!hasTable(db, 'shopping') || !db.prepare("SELECT 1 FROM shopping WHERE kind = 'item' LIMIT 1").get()) return;
  const groups = new Map();
  for (const row of db.prepare("SELECT * FROM shopping WHERE kind IN ('item', 'other') ORDER BY (kind = 'item'), id").all()) {
    const key = JSON.stringify([same(row.description), row.wish || 0, row.group_id || 0]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const [keep, ...rest] of groups.values()) {
    for (const drop of rest.filter((/** @type {any} */ r) => r.kind === 'item')) mergeEntry(db, keep, drop);
    if (keep.kind === 'item') db.prepare("UPDATE shopping SET kind = 'other' WHERE id = ?").run(keep.id);
  }
}

/**
 * After entries came back from the trash: booked pieces go into the stock again, and an entry deleted before the update gets the kind of today.
 * @param {any} db
 * @param {Array<{ id: number }>} [expenses] the restored expenses
 */
export function smallPartsBack(db, expenses) {
  for (const expense of expenses || []) partStockAgain(db, expense.id);
  partListConvert(db);
}

/** The entry of the list a receipt line ticks off (the one it came from, otherwise by name). @param {any} db @param {any} line @returns {any} */
function entryOfLine(db, line) {
  const linked = line.shopping_id && db.prepare("SELECT * FROM shopping WHERE id = ? AND kind = 'other' AND COALESCE(wish, 0) = 0").get(Number(line.shopping_id) || 0);
  return linked || listEntries(db, line.description)[0];
}

/**
 * What a receipt line that buys a small part adds to its expense. Must run before the list is ticked off.
 * @param {any} db
 * @param {any} line receipt line (description, category, shopping_id, part_id from "back to incoming")
 * @returns {{ category: string, part_id: number|null }|null} null = an ordinary expense
 */
export function smallPartOfLine(db, line) {
  if (!hasTable(db, 'parts') || !DEFAULT_CATEGORIES.has(same(line.category))) return null;
  const parts = db.prepare('SELECT id, name FROM parts').all();
  const carried = parts.find((/** @type {any} */ p) => p.id === Number(line.part_id));
  if (carried) return { category: SMALL_PARTS, part_id: carried.id };
  const entry = entryOfLine(db, line);
  if (!entry || !(PART_NOTE_RE.test(entry.notes || '') || parts.some((/** @type {any} */ p) => same(p.name) === same(entry.description)))) return null;
  const named = parts.filter((/** @type {any} */ p) => same(p.name) === same(line.description));
  return { category: SMALL_PARTS, part_id: named.length === 1 ? named[0].id : null }; // not unique: it is offered for assignment
}

/** Reason in the history of a part for the booking of this expense (and, with " zurück", its way back). @param {number} id @returns {string} */
const bookedReason = (id) => `Einkauf #${id}`;
/** Latest booking or way back of this expense. @param {any} db @param {number} id @returns {any} */
const lastBooking = (db, id) => (hasTable(db, 'parts_log') ? db.prepare('SELECT * FROM parts_log WHERE reason IN (?, ?) ORDER BY id DESC LIMIT 1')
  .get(bookedReason(id), `${bookedReason(id)} zurück`) : null);

/** Change the stock of a part (never below 0) and log it. @param {any} db @param {number} partId @param {number} delta @param {string} reason */
function moveStock(db, partId, delta, reason) {
  const part = db.prepare('SELECT stock FROM parts WHERE id = ?').get(partId);
  if (!part) return;
  const stock = Math.max(0, part.stock + delta);
  db.prepare('UPDATE parts SET stock = ?, updated_at = ? WHERE id = ?').run(stock, nowIso(), partId);
  db.prepare('INSERT INTO parts_log (part_id, delta, reason, ts) VALUES (?, ?, ?, ?)').run(partId, stock - part.stock, reason, nowIso());
}

/** The goods receipt booked this expense with a part: the bought pieces go into its stock. @param {any} db @param {number} id @param {number} partId @param {number} qty */
export const partStockBook = (db, id, partId, qty) => moveStock(db, partId, qty, bookedReason(id));

/**
 * Pieces of a booked expense leave the stock again: all of them (expense deleted) or a part (back to incoming). Expenses assigned by hand stay as they are.
 * @param {any} db
 * @param {Record<string, any>} expense
 * @param {number} [qty] only this many; the rest of the expense stays booked
 * @returns {number|null} number of the part if this expense had been booked by a receipt
 */
export function partStockReturn(db, expense, qty) {
  const last = lastBooking(db, expense.id);
  if (!last || last.reason !== bookedReason(expense.id)) return null;
  const all = expense.pack_qty || 1;
  const whole = qty === undefined || qty >= all;
  moveStock(db, last.part_id, -(whole ? all : qty), `${bookedReason(expense.id)} ${whole ? 'zurück' : 'teilweise zurück'}`);
  return last.part_id;
}

/** Stock of the part a receipt booked this expense into (null = not booked that way). @param {any} db @param {any} expense @returns {{ key: string, stored: number }|null} */
export function partPool(db, expense) {
  const last = lastBooking(db, expense.id);
  if (!last || last.reason !== bookedReason(expense.id)) return null;
  const part = db.prepare('SELECT stock FROM parts WHERE id = ?').get(last.part_id);
  return part ? { key: `part ${last.part_id}`, stored: part.stock } : null;
}

/** The expense is back from the trash: the pieces come into the stock again. @param {any} db @param {number} id */
export function partStockAgain(db, id) {
  const last = lastBooking(db, id);
  if (last && last.reason === `${bookedReason(id)} zurück`) moveStock(db, last.part_id, -last.delta, bookedReason(id));
}
