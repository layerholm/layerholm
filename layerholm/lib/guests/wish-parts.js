// Parts list of a print wish (owner decision 15.12.): one row per kind of part (quantity, material, colour, state printed/open). The sum of the rows is the
// quantity of the wish; material and colour of the wish itself stay as the short form of the first row (older paths, the guest's own version).
// Rows only count from the acceptance on: before that the guest edits one line himself, the list is derived from the wish (partsLoad). Progress of the queue
// (reminder entry per row, planned_prints.wish_part_id; entries without a link, e.g. sliced plates, belong to the first row) flows into the rows (partsFollow).
// This file holds the data side (read, progress, text); the editing is in wish-material.js.
import { listScope } from '../util/read-scope.js';
import { GUEST_OPEN, colorLine } from './wish-guest.js';
import { cutText } from '../../shared/cut-text.js';

/** Most rows in one list (a printer holds only so many kinds anyway) */
export const PARTS_MAX = 10;
/** Largest total quantity (same limit as the quantity of a wish) */
export const TOTAL_MAX = 99;
/** States in which the parts list is the truth (before: the guest edits, the list is derived from the wish) */
export const LIST_STATES = ['accepted', 'printed', 'collected'];
/** Text for a row without material and colour */
const NOTHING_SET = 'nicht festgelegt';
/** Longest text of the change lines in the history (note of the workshop and the lines together stay below the message limit) */
const LINES_TEXT_MAX = 450;
const LINES_MAX = 12;

/**
 * @typedef {{ id: number|null, qty: number, material: string|null, color: string|null, color_hex: string|null, done_qty: number, position: number,
 *   reprint: number, given_up: number }} WishPart
 */

/**
 * Stored rows of a wish, in order; none if there are none or the table is missing (partial database of a test).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {WishPart[]}
 */
export function partsStored(db, wishId) {
  try {
    const sql = 'SELECT id, qty, material, color, color_hex, done_qty, position, reprint, given_up FROM wish_parts WHERE wish_id = ? ORDER BY position, id';
    return db.prepare(sql).all(wishId)
      .map((r) => ({ id: Number(r.id), qty: Number(r.qty), material: r.material ?? null, color: r.color ?? null, color_hex: r.color_hex ?? null,
        done_qty: Number(r.done_qty) || 0, position: Number(r.position) || 0, reprint: Number(r.reprint) || 0,
        given_up: Number(r.given_up) || 0 }));
  } catch { return []; /* table missing (partial database): then the list is derived from the wish */ }
}

/**
 * The one row that a wish without a stored list is made of.
 * @param {Record<string, any>} wish
 * @returns {WishPart}
 */
function derivedRow(wish) {
  const qty = Math.max(1, Number(wish.qty) || 1);
  return { id: null, qty, material: wish.material || null, color: wish.color || null, color_hex: wish.color_hex || null, position: 0, reprint: 0, given_up: 0,
    done_qty: ['printed', 'collected'].includes(wish.status) ? qty : 0 };
}

/**
 * Copies of the first row that the queue has finished: loose entries (without a link to a row, e.g. the plates of a sliced file) each count `qty` copies,
 * finished copies are what is not open any more (a finished print counts the entry down, queueDone).
 * @param {Array<{ qty: number, done: number }>} loose
 * @param {number} qty quantity of the first row
 * @returns {number}
 */
function looseCopies(loose, qty) {
  if (!loose.length) return 0;
  const open = loose.reduce((sum, e) => sum + (e.done ? 0 : Number(e.qty) || 0), 0);
  return Math.max(0, Math.min(qty, Math.floor((loose.length * qty - open) / loose.length)));
}

/**
 * Pieces of a row that still have to be printed: quantity minus printed minus given up ("do not print again").
 * @param {{ qty: number, done_qty: number, given_up?: number }} r
 * @returns {number}
 */
export const openOf = (r) => Math.max(0, r.qty - r.done_qty - (r.given_up || 0));

/**
 * Finished copies of one row out of the queue: its own entry (done = all, otherwise what the entry counted down), for the first row also the loose entries.
 * @param {WishPart} row
 * @param {boolean} first is it the first row
 * @param {Array<{ qty: number, done: number, wish_part_id: number|null, file?: string|null, plate?: number|null }>} entries all entries of the wish
 * @param {Array<{ qty: number, done: number }>} loose entries without a row
 * @returns {number}
 */
function queueCopies(row, first, entries, loose) {
  const own = entries.filter((e) => e.wish_part_id !== null && Number(e.wish_part_id) === row.id);
  return Math.max(plateCopies(own, row.qty), first ? looseCopies(loose, row.qty) : 0);
}

/**
 * Finished pieces of the own entries of a row. Several plates of one file are all needed for one piece, so the plate that is furthest behind counts;
 * several entries of the same plate (a reprint) count the one that is furthest.
 * @param {Array<{ qty: number, done: number, file?: string|null, plate?: number|null }>} own
 * @param {number} qty quantity of the row
 * @returns {number}
 */
function plateCopies(own, qty) {
  /** @type {Map<string, number>} */
  const plates = new Map();
  for (const e of own) {
    const key = e.file ? `${e.plate}` : '';
    plates.set(key, Math.max(plates.get(key) ?? 0, e.done ? qty : Math.max(0, qty - (Number(e.qty) || 0))));
  }
  return plates.size ? Math.min(...plates.values()) : 0;
}

/** Entries that print missing pieces again (lib/printing/reprint.js) and are still open. */
const REPRINTS_SQL = `SELECT e.qty, e.wish_part_id FROM planned_prints e JOIN print_reprints r ON r.planned_id = e.id AND r.planned_created = e.created_at
  WHERE e.wish_id = ? AND r.again = 1 AND e.done = 0`;

/** Rows whose reprint was deleted (again = 2): their pieces stay open, only what is stored counts (lib/printing/reprint-tables.js). */
const DELETED_SQL = `SELECT t.qty - t.done_qty - t.given_up AS qty, t.id AS wish_part_id FROM print_reprints r JOIN wish_parts t ON t.id = r.planned_id
  WHERE t.wish_id = ? AND r.again = 2`;

/** Those entries of a wish; none without the table (partial database). @param {import('../core/types.js').Db} db @param {number} wishId @returns {any[]} */
function reprintsOpen(db, wishId) {
  try {
    return [...db.prepare(REPRINTS_SQL).all(wishId), ...db.prepare(DELETED_SQL).all(wishId)];
  } catch { return []; /* no print_reprints table (partial database) */ }
}

/**
 * The open pieces of a row are covered otherwise (queued again, a file linked): a deleted reprint of it is no longer asked about.
 * @param {import('../core/types.js').Db} db
 * @param {number|null} partId
 * @returns {void}
 */
export function deletedCovered(db, partId) {
  try {
    db.prepare("UPDATE print_reprints SET again = 1, planned_id = NULL, planned_created = NULL WHERE again = 2 AND planned_id = ?").run(partId);
  } catch { /* no print_reprints table (partial database) */ }
}

/**
 * A person says anew what is printed in a row: earlier answers "do not print again" no longer belong to it.
 * @param {import('../core/types.js').Db} db
 * @param {number|null} partId
 * @returns {void}
 */
export function givenForget(db, partId) {
  try {
    db.prepare('UPDATE print_reprints SET planned_id = NULL, planned_created = NULL WHERE again = 0 AND planned_id = ?').run(partId);
  } catch { /* no print_reprints table (partial database) */ }
}

/** Is nothing printed at all because pieces were given up? Then the wish is not printed. @param {WishPart[]} rows @returns {boolean} */
export const nothingPrinted = (rows) => rows.some((r) => r.given_up > 0) && rows.every((r) => r.done_qty <= 0);

/** The same as a condition on a row of `wishes`. */
export const NOTHING_PRINTED_SQL = `(EXISTS (SELECT 1 FROM wish_parts g WHERE g.wish_id = wishes.id AND g.given_up > 0)
  AND NOT EXISTS (SELECT 1 FROM wish_parts d WHERE d.wish_id = wishes.id AND d.done_qty > 0))`;

/**
 * Most pieces of a row the queue may count as finished while pieces of it are printed again: all but what the reprint still has open. Without this a
 * second entry of the row (ticked off before, or the other plates) would count the lost pieces as printed.
 * @param {WishPart} row
 * @param {boolean} first is it the first row (it owns the entries without a row)
 * @param {Array<{ qty: number, wish_part_id: number|null }>} again open reprint entries of the wish
 * @param {WishPart[]} rows
 * @returns {number}
 */
function reprintCap(row, first, again, rows) {
  /** Is it the link of no row? @param {number|null} id */
  const loose = (id) => !rows.some((r) => id !== null && Number(id) === r.id);
  const mine = again.filter((e) => (first && loose(e.wish_part_id)) || Number(e.wish_part_id) === row.id);
  return Math.min(row.qty, ...mine.map((e) => row.qty - (Number(e.qty) || 0)));
}

/**
 * Rows with the progress of the queue: what the workshop marked, or what the queue finished, whichever is more.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @param {WishPart[]} rows
 * @returns {WishPart[]} copies with done_qty as effective value
 */
function withQueue(db, wishId, rows) {
  const entries = /** @type {any[]} */ (db.prepare('SELECT * FROM planned_prints WHERE wish_id = ?').all(wishId));
  const loose = entries.filter((e) => !rows.some((r) => e.wish_part_id !== null && Number(e.wish_part_id) === r.id));
  const again = reprintsOpen(db, wishId);
  /** Finished pieces the queue knows of; its entries count only what is not given up. @param {WishPart} r @param {number} i */
  const queued = (r, i) => {
    const need = { ...r, qty: r.qty - r.given_up };
    return Math.min(reprintCap(need, i === 0, again, rows), queueCopies(need, i === 0, entries, loose));
  };
  return rows.map((r, i) => ({ ...r, done_qty: Math.max(0, Math.min(r.qty - r.given_up, Math.max(r.done_qty, queued(r, i)))) }));
}

/**
 * Parts list of a wish as the workshop sees it: stored rows with the progress of the queue; before the acceptance (or without stored rows) one row
 * derived from the wish.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @returns {WishPart[]}
 */
export function partsLoad(db, wish) {
  const rows = GUEST_OPEN.includes(wish.status) ? [] : partsStored(db, Number(wish.id));
  if (!rows.length) return [derivedRow(wish)];
  try { return withQueue(db, Number(wish.id), rows); } catch { return rows; /* partial database without the link column */ }
}

/**
 * Progress for the guest: total and finished pieces. From the acceptance on out of the rows, before that (and without rows) out of the entries in the
 * queue as before (each entry counts the quantity of the wish).
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {{ total: number, done: number }}
 */
export function partsProgress(db, wishId) {
  const wish = db.prepare('SELECT status, qty FROM wishes WHERE id = ?').get(wishId);
  const rows = wish && LIST_STATES.includes(wish.status) ? partsStored(db, wishId) : [];
  if (rows.length) {
    let effective = rows;
    try { effective = withQueue(db, wishId, rows); } catch { /* partial database: marked state only */ }
    return { total: effective.reduce((s, r) => s + r.qty, 0), done: effective.reduce((s, r) => s + Math.min(r.qty, r.done_qty), 0) };
  }
  const z = db.prepare('SELECT COUNT(*) AS entries, COALESCE(SUM(CASE WHEN done = 0 THEN qty ELSE 0 END), 0) AS open_qty FROM planned_prints WHERE wish_id = ?').get(wishId) || {};
  const each = Math.max(1, Number(wish?.qty) || 1);
  const total = (Number(z.entries) || 0) * each;
  return { total, done: Math.max(0, Math.min(total, total - (Number(z.open_qty) || 0))) };
}

/**
 * Write the progress of the queue into the rows of accepted wishes (the state in the database follows what the queue knows, so the guest and the
 * list read the same). Only upward.
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function partsFollow(db) {
  let ids = [];
  const sql = "SELECT id FROM wishes WHERE status = 'accepted' AND id IN (SELECT wish_id FROM wish_parts)";
  try { ids = db.prepare(sql).all().map((r) => Number(r.id)); } catch { return; /* none */ }
  const update = db.prepare('UPDATE wish_parts SET done_qty = ? WHERE id = ?');
  const reads = /** @type {any} */ (listScope(db)); // each wish only changes its own rows, after they were read
  for (const id of ids) {
    const stored = partsStored(reads, id);
    withQueue(reads, id, stored).forEach((r, i) => { if (r.done_qty > stored[i].done_qty) update.run(r.done_qty, r.id); });
  }
}

/**
 * All rows of a wish count as printed (the wish is printed or handed over): the quantity of every row is done.
 * @param {import('../core/types.js').Db} db
 * @param {number} wishId
 * @returns {void}
 */
export function partsAllDone(db, wishId) {
  try {
    // "printed" by hand although nothing counted as printed: then nothing is given up either
    for (const r of nothingPrinted(partsStored(db, wishId)) ? partsStored(db, wishId) : []) {
      db.prepare('UPDATE wish_parts SET given_up = 0 WHERE id = ?').run(r.id);
      givenForget(db, r.id);
    }
  } catch { /* partial database */ }
  try { db.prepare('UPDATE wish_parts SET done_qty = qty - given_up WHERE wish_id = ? AND done_qty < qty - given_up').run(wishId); } catch { /* no table (partial database) */ }
}

/**
 * Rows of wishes that reached "printed" or "handed over" count as printed (the status of the queue or the project moved the wish on).
 * @param {import('../core/types.js').Db} db
 * @returns {void}
 */
export function partsDoneForPrinted(db) {
  const sql = `UPDATE wish_parts SET done_qty = qty - given_up WHERE done_qty < qty - given_up
    AND wish_id IN (SELECT id FROM wishes WHERE status IN ('printed', 'collected'))`;
  try { db.prepare(sql).run(); } catch { /* no table */ }
}

/**
 * Start the list at the acceptance: one row from the wish (the guest's own version), replaces whatever stands there from before. Returns its number.
 * @param {import('../core/types.js').Db} db
 * @param {Record<string, any>} wish
 * @param {string} status status of the wish after the acceptance
 * @returns {number|null} id of the row (null without the table)
 */
export function partsReset(db, wish, status) {
  try {
    db.prepare('DELETE FROM wish_parts WHERE wish_id = ?').run(wish.id);
    const row = derivedRow({ ...wish, status });
    return Number(db.prepare('INSERT INTO wish_parts (wish_id, qty, material, color, color_hex, done_qty, position) VALUES (?, ?, ?, ?, ?, ?, 0)')
      .run(wish.id, row.qty, row.material, row.color, row.color_hex, row.done_qty).lastInsertRowid);
  } catch { return null; /* no table (partial database) */ }
}

/**
 * Short text of a row: "PLA Red" (material and colour); nothing set reads "nicht festgelegt".
 * @param {{ material: string|null, color: string|null }} row
 * @returns {string}
 */
export const rowLabel = (row) => [row.material, row.color].filter(Boolean).join(' ') || NOTHING_SET;

/** "1 Teil" or "3 Teile". @param {number} n @returns {string} */
const pieces = (n) => `${n} ${n === 1 ? 'Teil' : 'Teile'}`;

/**
 * What the rows gave away and what they took: a shrunk or removed row gives pieces, a new or grown row takes them; a row with new material or colour is a line.
 * @param {WishPart[]} before
 * @param {Array<Partial<WishPart> & { qty: number }>} after
 * @returns {{ give: Array<{ label: string, left: number }>, take: Array<{ label: string, qty: number }>, lines: string[] }}
 */
function sidesOf(before, after) {
  const old = new Map(before.map((r) => [r.id, r]));
  const kept = /** @type {Set<unknown>} */ (new Set(after.map((r) => r.id).filter((id) => id !== null && id !== undefined)));
  const give = before.filter((r) => !kept.has(r.id)).map((r) => ({ label: rowLabel(r), left: r.qty }));
  /** @type {Array<{ label: string, qty: number }>} */
  const take = [];
  const lines = [];
  for (const r of after) {
    const o = r.id === null || r.id === undefined ? null : old.get(r.id);
    const label = rowLabel(/** @type {any} */ (r));
    if (!o) take.push({ label, qty: r.qty });
    else if (rowLabel(o) !== label) lines.push(`${pieces(Math.min(o.qty, r.qty))} jetzt ${label} statt ${rowLabel(o)}`);
    if (o && r.qty < o.qty) give.push({ label: rowLabel(o), left: o.qty - r.qty });
    if (o && r.qty > o.qty) take.push({ label, qty: r.qty - o.qty });
  }
  return { give, take, lines };
}

/**
 * Pieces a taker gets from a giver: both lose that many; a different label reads as a change.
 * @param {{ label: string, qty: number }} t
 * @param {{ label: string, left: number }} g
 * @returns {string[]}
 */
function swap(t, g) {
  const m = Math.min(t.qty, g.left);
  if (m <= 0) return [];
  t.qty -= m;
  g.left -= m;
  return g.label === t.label ? [] : [`${pieces(m)} jetzt ${t.label} statt ${g.label}`];
}

/**
 * Lines for the history of the guest: what changed, as short sentences (e.g. one part now PETG red instead of PLA white). A row that gave pieces away and a new row that
 * took them read as one change; what is only added reads as added, what is only dropped as dropped.
 * @param {WishPart[]} before
 * @param {Array<Partial<WishPart> & { qty: number }>} after rows after the change (id empty: new)
 * @returns {string[]}
 */
export function changeLines(before, after) {
  const { give, take, lines } = sidesOf(before, after);
  for (const t of take) {
    for (const g of give) lines.push(...swap(t, g));
    if (t.qty > 0) lines.push(`Hinzugefügt: ${t.qty}× ${t.label}`);
  }
  for (const g of give) if (g.left > 0) lines.push(`Entfällt: ${g.left}× ${g.label}`);
  return lines;
}

/**
 * Text of the history entry from the lines (cut to a length that leaves room for the note); empty without lines.
 * @param {string[]} lines
 * @returns {string}
 */
export function changeLinesText(lines) {
  const text = lines.slice(0, LINES_MAX).join('\n');
  return cutText((lines.length > LINES_MAX ? `${text}\n…` : text), LINES_TEXT_MAX);
}

/**
 * Colour lines for the notes of the project: one line "Farbe: …" for a single row (the form as before, with the further colours of the wish), for
 * several rows one line per row with quantity (e.g. color: 2× PLA white); rows without material and color have no line.
 * @param {WishPart[]} rows
 * @param {Record<string, any>} wish wish with more_colors
 * @returns {string[]}
 */
export function partsColorLines(rows, wish) {
  if (rows.length <= 1) {
    const one = colorLine({ ...wish, material: rows[0] ? rows[0].material : wish.material, color: rows[0] ? rows[0].color : wish.color });
    return one ? [one] : [];
  }
  return rows.filter((r) => r.material || r.color).map((r) => `Farbe: ${r.qty}× ${[r.material, r.color].filter(Boolean).join(' ')}`);
}
