// Accessories stock when the expense behind it leaves or comes back: goods receipt cancelled or "back to incoming", expense deleted on
// the costs page. Pieces in use or used up stay booked; merged purchases share their stock rows, so every purchase takes only its own share.
import { nowIso, readText } from '../core/input-values.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */
/** @typedef {import('../core/types.js').Db} Db */

/** Used and worn pieces leave a merged item first: what still lies in storage is really there */
const SURPLUS_ORDER = { gone: 0, in_use: 1, stock: 2 };
const TEXT_MAX = 300;

/**
 * The expense a merged item counts under (itself if it was never merged or the head is gone).
 * @param {Map<number, DbRow>} byId expenses by id
 * @param {DbRow} expense
 * @returns {number}
 */
export function rootOf(byId, expense) {
  const seen = new Set();
  let row = expense;
  while (row.stock_into && byId.has(row.stock_into) && !seen.has(row.id)) {
    seen.add(row.id);
    row = /** @type {DbRow} */ (byId.get(row.stock_into));
  }
  return row.id;
}

/**
 * All expenses that share the stock of this one.
 * @param {Db} db
 * @param {DbRow} expense
 * @returns {{ root: number, members: DbRow[] }}
 */
function groupOf(db, expense) {
  const byId = new Map(db.prepare('SELECT id, stock_into, pack_qty FROM expenses').all().map((r) => [r.id, r]));
  const root = rootOf(byId, byId.get(expense.id) ?? expense); // the stored link: an earlier step may have changed it
  return { root, members: [...byId.values()].filter((r) => rootOf(byId, r) === root) };
}

/** Stock rows of several expenses. @param {Db} db @param {number[]} ids @returns {DbRow[]} */
const linesOf = (db, ids) => db.prepare(`SELECT * FROM accessory_stock WHERE expense_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids);

/** Add a stock row. @param {Db} db @param {number} expenseId @param {Record<string, any>} line @returns {void} */
function addLine(db, expenseId, line) {
  db.prepare('INSERT INTO accessory_stock (expense_id, qty, state, location, printer_id, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(expenseId, line.qty, line.state || 'stock', line.location ?? null, line.printer_id ?? null, line.note ?? null, nowIso());
}

/**
 * Take pieces out of a stock row; an emptied row goes, but the last one of an item stays (else the item counts as new again).
 * @param {Db} db
 * @param {DbRow} line
 * @param {number} qty
 * @returns {void}
 */
function reduceLine(db, line, qty) {
  const last = db.prepare('SELECT COUNT(*) AS n FROM accessory_stock WHERE expense_id = ?').get(line.expense_id).n === 1;
  if (qty >= line.qty && !last) db.prepare('DELETE FROM accessory_stock WHERE id = ?').run(line.id);
  else db.prepare('UPDATE accessory_stock SET qty = ?, updated_at = ? WHERE id = ?').run(line.qty - qty, nowIso(), line.id);
}

/**
 * Stock rows of an expense's group, null without any (never shown on the accessories page: everything is untouched).
 * @param {Db} db
 * @param {DbRow} expense
 * @returns {{ key: string, stored: number }|null}
 */
function storedPool(db, expense) {
  const { root, members } = groupOf(db, expense);
  const lines = linesOf(db, members.map((m) => m.id));
  return lines.length ? { key: `stock ${root}`, stored: lines.filter((l) => l.state === 'stock').reduce((n, l) => n + l.qty, 0) } : null;
}

/**
 * How many pieces of each expense are still unused. Purchases that share a stock (merged item, small part) share what is left of it.
 * @param {Db} db
 * @param {DbRow[]} expenses expense rows with qty
 * @param {(expense: DbRow) => { key: string, stored: number }|null} partPool stock of a small part the receipt booked (null = not one)
 * @returns {Map<number, number>} expense id → free pieces
 */
export function freePieces(db, expenses, partPool) {
  const left = new Map(), free = new Map();
  for (const expense of expenses) {
    const pool = partPool(expense) ?? storedPool(db, expense);
    if (!pool) { free.set(expense.id, expense.qty); continue; }
    const there = left.get(pool.key) ?? pool.stored, stocked = expense.pack_qty || 1, mine = Math.min(stocked, there);
    // an old booking counts its pieces only in the name: what the stock knows about says how much of them is gone
    free.set(expense.id, Math.max(0, expense.qty - (stocked - mine)));
    left.set(pool.key, there - mine);
  }
  return free;
}

/**
 * Take unused pieces of an expense out of storage.
 * @param {Db} db
 * @param {DbRow} expense
 * @param {number} qty
 * @returns {{ qty: number, location: string|null, note: string|null }[]} where they lay, for the way back
 */
export function takeStored(db, expense, qty) {
  const { members } = groupOf(db, expense);
  const lines = linesOf(db, members.map((m) => m.id)).filter((l) => l.state === 'stock').sort((a, b) => b.qty - a.qty);
  const taken = [];
  let open = qty;
  for (const line of lines) {
    const n = Math.min(open, line.qty);
    if (!n) continue;
    reduceLine(db, line, n);
    taken.push({ qty: n, location: line.location, note: line.note });
    open -= n;
  }
  return taken;
}

/**
 * Move pieces from the head's rows to rows of a leaving expense, so that they go (and come back) with it.
 * @param {Db} db
 * @param {number} head
 * @param {number} leaving
 * @param {number} qty
 * @returns {void}
 */
function moveShare(db, head, leaving, qty) {
  const lines = linesOf(db, [head]).sort((a, b) => SURPLUS_ORDER[a.state] - SURPLUS_ORDER[b.state]);
  let open = qty;
  for (const line of lines) {
    const n = Math.min(open, line.qty);
    if (!n) continue;
    reduceLine(db, line, n);
    addLine(db, leaving, { ...line, qty: n });
    open -= n;
  }
}

/**
 * Some purchases of one merged item leave, others stay: the rows move to a head that stays, each leaving purchase takes what is more
 * than the others brought, and stays linked to the head, so that the trash brings everything back.
 * @param {Db} db
 * @param {{ root: number, members: DbRow[] }} group
 * @param {DbRow[]} leaving rows of the group that leave (stock_into is updated in the objects too)
 * @returns {void}
 */
function splitGroup(db, { root, members }, leaving) {
  const out = new Set(leaving.map((e) => e.id)), stay = members.filter((m) => !out.has(m.id));
  if (!stay.length) return;
  const head = stay.some((m) => m.id === root) ? root : stay[0].id;
  for (const member of members) db.prepare('UPDATE accessory_stock SET expense_id = ? WHERE expense_id = ?').run(head, member.id);
  for (const other of stay) db.prepare('UPDATE expenses SET stock_into = ? WHERE id = ?').run(other.id === head ? null : head, other.id);
  let surplus = linesOf(db, [head]).reduce((n, l) => n + l.qty, 0) - stay.reduce((n, m) => n + (m.pack_qty || 1), 0);
  for (const expense of leaving) {
    const share = Math.max(0, Math.min(surplus, expense.pack_qty || 1));
    moveShare(db, head, expense.id, share);
    surplus -= share;
    expense.stock_into = head;
    db.prepare('UPDATE expenses SET stock_into = ? WHERE id = ?').run(head, expense.id);
  }
}

/**
 * Expenses are about to leave (deleted, or moved away completely): merged items keep only what their other purchases brought.
 * @param {Db} db
 * @param {DbRow[]} leaving expense rows
 * @returns {void}
 */
export function detachExpenses(db, leaving) {
  const done = new Set();
  for (const expense of leaving) {
    const group = groupOf(db, expense);
    if (done.has(group.root)) continue;
    done.add(group.root);
    splitGroup(db, group, leaving.filter((e) => group.members.some((m) => m.id === e.id)));
  }
}

/**
 * Stock rows of merged purchases (they come back from the trash with their own rows) move to the head.
 * @param {Db} db
 * @param {number} head
 * @param {DbRow[]} parts merged expense rows
 * @returns {boolean} true if rows moved
 */
export function absorbParts(db, head, parts) {
  let moved = 0;
  for (const part of parts) moved += Number(db.prepare('UPDATE accessory_stock SET expense_id = ? WHERE expense_id = ?').run(head, part.id).changes);
  return moved > 0;
}

/**
 * Stock rows of a line that comes back from incoming: the places it lay in, as far as the quantity reaches.
 * @param {Db} db
 * @param {number} id new expense
 * @param {number} pieces
 * @param {{ stock_into?: number, stock?: Record<string, any>[] }} kept from the line
 * @returns {void}
 */
export function restoreStored(db, id, pieces, kept) {
  const head = Number(kept.stock_into) || 0;
  const merged = !!head && !!db.prepare('SELECT 1 FROM expenses WHERE id = ? AND id <> ?').get(head, id);
  const places = (Array.isArray(kept.stock) ? kept.stock : []).filter((p) => Number.isInteger(p?.qty) && p.qty > 0);
  if (!merged && !places.length) return;
  if (merged) db.prepare('UPDATE expenses SET stock_into = ? WHERE id = ?').run(head, id);
  let open = pieces;
  for (const place of places) {
    const qty = Math.min(open, place.qty);
    if (qty) addLine(db, id, { qty, location: readText(place.location, TEXT_MAX), note: readText(place.note, TEXT_MAX) });
    open -= qty;
  }
  if (open) addLine(db, id, { qty: open });
}
