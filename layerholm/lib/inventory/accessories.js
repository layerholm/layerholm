// Accessories stock (feature "accessories", page #accessories): stock for the expense items of the categories accessories,
// spare parts, tools and consumables. The expense (expenses) stays the one outlay with a pack price;
// the stock lives in rows (accessory_stock): so many pieces in storage (with location), in use (on printer X),
// used up/disposed of. Withdrawing, splitting and merging only change these rows – costs and reports still count every
// outlay exactly once. Small parts (category "small parts" or assigned to a small part) do not belong here.
//   GET  accessories                      items with stock (also used-up ones – the page hides them)
//   POST accessories                      new accessory: fields like expenses + { pack_qty, location }
//   PUT  accessories/<id>                 pack content { pack_qty } (stock in storage grows/shrinks with it) and/or description
//                                         { description } (changes expenses.description of the item, also applies in costs); a missing field stays
//   POST accessories/<id>/withdrawal      move pieces { qty, state, location, printer_id, note, from }
//   PUT  accessories/<id>/stock/<line>    correct row { qty, state, location, printer_id, note }
//   POST accessories/<id>/merge           merge item <id> into { into } (stock added up, unit price averaged)
import { applyVat } from './vat-price.js';
import { TABLES, createTablesAccess } from '../db/tables.js';
import { rootOf, absorbParts } from './accessory-moves.js';
import { spelledPlaces } from '../db/place-spelling.js';
import { round2 } from '../util/util.js';
import { readNumber, readQuantity, readText, nowIso } from '../core/input-values.js';
import { mustExist } from '../http/http-error.js';
import { checkText } from '../http/text-limits.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */

/** Expense categories that count as accessories with stock (suggestions of the costs page, lib/core/info-routes.js) */
const ACCESSORIES_CATEGORIES = ['Zubehör', 'Ersatzteile', 'Werkzeug', 'Verbrauchsmaterial'];
/** States of a stock row: in storage, in use (on a printer), used up/disposed of */
const ACCESSORIES_STATES = ['stock', 'in_use', 'gone'];
const CATEGORIES_SMALL = new Set(ACCESSORIES_CATEGORIES.map((k) => k.toLocaleLowerCase('de')));
/** largest piece count per pack or booking (protection against typos like 1000000) */
const MAX_PIECE = 100000;
const PLACE_MAX = 60;
const NOTE_MAX = 300;

/** Does the expense category belong in the accessories stock? (case-insensitive) @param {unknown} category @returns {boolean} */
export const isAccessoriesCategory = (category) => CATEGORIES_SMALL.has(String(category ?? '').trim().toLocaleLowerCase('de'));

/**
 * Unit price to the cent: pack price ÷ pieces (e.g. 9.99 € ÷ 10 = 1.00 €).
 * @param {number} sum price of all packs of the item
 * @param {number} piece pieces of all packs
 * @returns {number}
 */
export const unitPrice = (sum, piece) => (piece > 0 ? round2(sum / piece) : 0);

/**
 * Value of a number of pieces, rounded to the cent only at the end (10 of 10 pieces at 0.999 € each = 9.99 €, not 10.00 €).
 * @param {number} count pieces
 * @param {number} sum price of all packs of the item
 * @param {number} piece pieces of all packs
 * @returns {number}
 */
export const valueFrom = (count, sum, piece) => (piece > 0 ? round2((count * sum) / piece) : 0);

/** Key of a stock row: rows with the same state, location and printer become one. @param {DbRow} line @returns {string} */
const linesKey = (line) => `${line.state}|${line.location || ''}|${line.printer_id || ''}`;

/** The goods receipt writes the count into the name ("M3 (10 Stück)"): it follows the pack content. @param {any} db @param {DbRow} head @param {number} pieces @returns {string} */
function renamedPieces(db, head, pieces) {
  const counted = ` (${head.pack_qty} Stück)`, name = String(db.prepare('SELECT description FROM expenses WHERE id = ?').get(head.id).description); // maybe renamed just now
  if (!name.endsWith(counted)) return name;
  return name.slice(0, -counted.length) + (pieces > 1 ? ` (${pieces} Stück)` : '');
}

/**
 * Read and change stock rows (withdraw, correct, pack content, merge).
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass }} deps
 */
function createAccessoriesStock({ db, HttpError }) {
  /**  /** Rows of an item, oldest first. @type {(expenseId: number) => DbRow[]} */
  const linesFrom = (expenseId) => db.prepare('SELECT * FROM accessory_stock WHERE expense_id = ? ORDER BY id').all(expenseId);

  /**
   * Create a new stock row.
   * @param {number} expenseId item
   * @param {{ qty: number, state: string, location?: string|null, printer_id?: number|null, note?: string|null }} z
   * @returns {void}
   */
  function lineNew(expenseId, z) {
    db.prepare('INSERT INTO accessory_stock (expense_id, qty, state, location, printer_id, note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(expenseId, z.qty, z.state, z.location ?? null, z.printer_id ?? null, z.note ?? null, nowIso());
  }

  /**
   * Merge equal rows (state, location, printer), remove empty ones – one row always stays, so that the item is not
   * created again as "new" with full stock on the next call.
   * @param {number} expenseId
   * @returns {void}
   */
  function cleanup(expenseId) {
    const first = new Map();
    for (const z of linesFrom(expenseId)) {
      const k = linesKey(z);
      if (!first.has(k)) { first.set(k, z); continue; }
      first.get(k).qty += z.qty;
      db.prepare('UPDATE accessory_stock SET qty = ? WHERE id = ?').run(first.get(k).qty, first.get(k).id);
      db.prepare('DELETE FROM accessory_stock WHERE id = ?').run(z.id);
    }
    const empty = [...first.values()].filter((z) => z.qty <= 0);
    if (empty.length === first.size) empty.shift();
    for (const z of empty) db.prepare('DELETE FROM accessory_stock WHERE id = ?').run(z.id);
  }

  /**
   * State, location and printer from the input; location only in storage, printer only in use.
   * @param {Record<string, any>} body
   * @param {string} [defaults] state if none is passed
   * @returns {{ state: string, location: string|null, printer_id: number|null, note: string|null }}
   * @throws {HttpError} 400 for an unknown state or printer
   */
  function targetOut(body, defaults = 'in_use') {
    const state = body.state || defaults;
    if (!ACCESSORIES_STATES.includes(state)) throw new HttpError(400, 'Unbekannter Zustand');
    const printerId = state === 'in_use' ? readNumber(body.printer_id, 1) : null;
    if (printerId && !db.prepare('SELECT 1 FROM printers WHERE id = ?').get(printerId)) throw new HttpError(400, 'Drucker nicht gefunden');
    return { state, location: state === 'stock' ? readText(body.location, PLACE_MAX) : null, printer_id: printerId ? Math.round(printerId) : null,
      note: readText(body.note, NOTE_MAX) };
  }

  /**
   * Piece count from the input (whole pieces, 0 only if allowed).
   * @param {unknown} value
   * @param {number} min smallest value (0 or 1)
   * @returns {number}
   * @throws {HttpError} 400 for a missing or invalid number
   */
  function pieceOut(value, min) {
    const n = readQuantity(value, -Infinity, MAX_PIECE);
    if (n === null || n < min || !Number.isInteger(n)) throw new HttpError(400, min ? 'Anzahl als ganze Zahl ab 1' : 'Anzahl als ganze Zahl ab 0');
    return n;
  }

  /**
   * Largest "in storage" row of an item (or the requested row).
   * @param {number} expenseId
   * @param {unknown} fromLine requested row (empty = largest in storage)
   * @returns {DbRow|undefined}
   */
  function sourceFrom(expenseId, fromLine) {
    const lines = linesFrom(expenseId);
    const wish = readNumber(fromLine, 1);
    if (wish) return lines.find((z) => z.id === wish);
    return lines.filter((z) => z.state === 'stock').sort((a, b) => b.qty - a.qty)[0];
  }

  /**
   * Move pieces: from a row (default: storage) into a state, e.g. "1 piece in use on printer X".
   * @param {number} expenseId item (head)
   * @param {Record<string, any>} body { qty, state, location, printer_id, note, from }
   * @returns {void}
   * @throws {HttpError} 400 if the row does not have that many pieces
   */
  function take(expenseId, body) {
    const qty = pieceOut(body.qty ?? 1, 1);
    const source = sourceFrom(expenseId, body.from);
    if (!source) throw new HttpError(400, 'Nichts mehr im Lager');
    if (source.qty < qty) throw new HttpError(400, `Nur ${source.qty} Stück vorhanden`);
    db.prepare('UPDATE accessory_stock SET qty = qty - ?, updated_at = ? WHERE id = ?').run(qty, nowIso(), source.id);
    lineNew(expenseId, { qty, ...targetOut(body) });
    cleanup(expenseId);
  }

  /**
   * Correct a row (count, state, location, printer, note).
   * @param {number} expenseId item (head)
   * @param {number} lineId
   * @param {Record<string, any>} body
   * @returns {void}
   * @throws {HttpError} 404 if the row does not belong to the item
   */
  function lineChange(expenseId, lineId, body) {
    const line = mustExist(linesFrom(expenseId).find((z) => z.id === lineId), 'Bestandszeile nicht gefunden');
    const target = targetOut({ ...line, ...body }, line.state); // what was not sent stays
    const qty = 'qty' in body ? pieceOut(body.qty, 0) : line.qty;
    db.prepare('UPDATE accessory_stock SET qty = ?, state = ?, location = ?, printer_id = ?, note = ?, updated_at = ? WHERE id = ?')
      .run(qty, target.state, target.location, target.printer_id, target.note, nowIso(), lineId);
    cleanup(expenseId);
  }

  /**
   * Change pack content (e.g. 1 → 10 pieces): the difference goes into or out of storage.
   * @param {DbRow} head expense item
   * @param {unknown} value new pack content
   * @returns {void}
   * @throws {HttpError} 400 if there is not enough in storage for it
   */
  function packChange(head, value) {
    const fresh = pieceOut(value, 1);
    const diff = fresh - (head.pack_qty || 1);
    const stock = sourceFrom(head.id, null);
    if (diff < 0 && (!stock || stock.qty < -diff)) throw new HttpError(400, 'So viele Stück liegen nicht mehr im Lager. Korrigiere zuerst den Bestand');
    if (stock) db.prepare('UPDATE accessory_stock SET qty = qty + ?, updated_at = ? WHERE id = ?').run(diff, nowIso(), stock.id);
    else if (diff > 0) lineNew(head.id, { qty: diff, state: 'stock' });
    db.prepare('UPDATE expenses SET pack_qty = ?, description = ? WHERE id = ?').run(fresh, renamedPieces(db, head, fresh), head.id);
    cleanup(head.id);
  }

  /**
   * Merge item source into target: expense items stay (one outlay each), stock moves to the target.
   * @param {number} sourceId head that is merged away
   * @param {number} targetId head that stays
   * @returns {void}
   */
  function merge(sourceId, targetId) {
    db.prepare('UPDATE expenses SET stock_into = ? WHERE id = ? OR stock_into = ?').run(targetId, sourceId, sourceId);
    db.prepare('UPDATE accessory_stock SET expense_id = ? WHERE expense_id = ?').run(targetId, sourceId);
    cleanup(targetId);
  }

  return { linesFrom, lineNew, cleanup, take, lineChange, packChange, merge, pieceOut };
}

/**
 * PUT on the item: description (expenses.description) and/or pack content; a missing field stays unchanged, without either field it behaves as
 * before with pack_qty. The description is checked like on the costs page (cleanValue 'text'): trim, strip control characters, maximum length.
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass }} deps
 * @param {{ packChange: (head: DbRow, value: unknown) => void }} stock
 * @param {DbRow} head expense item
 * @param {Record<string, any>} body { description, pack_qty }
 * @returns {void}
 * @throws {HttpError} 400 if the description is empty or not text
 */
function itemChange({ db, HttpError }, stock, head, body) {
  const withName = 'description' in body;
  if (withName) {
    const name = body.description !== null && typeof body.description === 'object' ? '' : checkText(body.description, 'description');
    if (!name) throw new HttpError(400, 'Die Bezeichnung darf nicht leer sein');
    db.prepare('UPDATE expenses SET description = ? WHERE id = ?').run(name, head.id);
  }
  if (!withName || 'pack_qty' in body) stock.packChange(head, body.pack_qty);
}

/**
 * Output of an accessories entry: group parts, count them and prepare the rows for the overview.
 * Returns: group, itemOutput, listReads.
 * @param {{ db: import('../core/types.js').Db }} deps what is needed from the main part
 */
function createAccessoryOutput(deps) {
  const { db } = deps;
  /**  /** Heads (standalone items) and their merged items. @param {DbRow[]} item @returns {{ heads: DbRow[], parts: Map<number, DbRow[]> }} */
  function group(item) {
    const byId = new Map(item.map((p) => [p.id, p]));
    const parts = new Map(), heads = [];
    for (const p of item) {
      const root = rootOf(byId, p); // an entry back from the trash may point at a purchase that is merged itself meanwhile
      if (root === p.id) heads.push(p);
      else parts.set(root, [...(parts.get(root) || []), p]);
    }
    return { heads, parts };
  }

  /**
   * Totals per state and value of the pieces in storage.
   * @param {DbRow[]} lines
   * @param {number} sum price of all packs
   * @param {number} piece pieces of all packs
   * @returns {{ stock: number, in_use: number, gone: number, stock_value: number }}
   */
  function count(lines, sum, piece) {
    const n = { stock: 0, in_use: 0, gone: 0 };
    for (const z of lines) n[z.state] = (n[z.state] || 0) + z.qty;
    return { ...n, stock_value: valueFrom(n.stock, sum, piece) };
  }

  /**
   * One item for the page: head, merged purchases, stock rows, unit price, goods receipt.
   * @param {DbRow} head
   * @param {DbRow[]} parts merged expense items
   * @param {ReturnType<typeof listReads>} reads printer names, stock rows and purchases, read once for all items
   * @returns {Record<string, any>}
   */
  function itemOutput(head, parts, { printer, linesOf, purchaseOf }) {
    const purchases = [head, ...parts];
    const sum = round2(purchases.reduce((s, e) => s + (e.price || 0), 0));
    const piece = purchases.reduce((s, e) => s + (e.pack_qty || 1), 0);
    const lines = linesOf(head.id).map((z) => ({ ...z, printer_name: z.printer_id ? printer.get(z.printer_id) || null : null }));
    const purchase = head.purchase_id ? purchaseOf(head.purchase_id) || null : null;
    return { ...head, price_total: sum, pack_total: piece, unit_price: unitPrice(sum, piece), purchase, rows: lines,
      purchases: purchases.map((e) => ({ id: e.id, date: e.date, price: e.price, pack_qty: e.pack_qty || 1, shop: e.shop, order_no: e.order_no })),
      counts: count(lines, sum, piece) };
  }

  /** Printer names, stock rows per item and purchases, each table read once. */
  function listReads() {
    const printer = new Map(db.prepare('SELECT id, name FROM printers').all().map((p) => [p.id, p.name]));
    const rows = new Map();
    for (const z of spelledPlaces(db, db.prepare('SELECT * FROM accessory_stock ORDER BY id').all())) {
      const list = rows.get(z.expense_id);
      if (list) list.push(z); else rows.set(z.expense_id, [z]);
    }
    const purchases = new Map(db.prepare('SELECT id, date, shop, order_no FROM purchases').all().map((p) => [p.id, p]));
    return { printer, linesOf: (/** @type {number} */ id) => rows.get(id) ?? [], purchaseOf: (/** @type {number} */ id) => purchases.get(id) };
  }

  return { group, itemOutput, listReads };
}

/**
 * Accessories stock: overview, creating and routes /api/accessories/…
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn, transaction: <T>(fn: () => T) => T }} deps
 * @returns {{ handle: (req: any, res: any, parts: string[]) => Promise<boolean>, overview: () => { items: object[], categories: string[] } }}
 */
export function createAccessories({ db, HttpError, send, readBody, transaction }) {
  const stock = createAccessoriesStock({ db, HttpError });
  // same field check as the CRUD of the costs page (lib/db/tables.js cleanValue via TABLES.expenses)
  const { cleanValue } = createTablesAccess({ db });
  const { lineNew } = stock;

  /**  /** Does expenses have the column part_id (small parts, lib/inventory/stock-workshop-tables.js)? @returns {boolean} */
  const withSmallParts = () => db.prepare('PRAGMA table_info(expenses)').all().some((c) => c.name === 'part_id');

  /**  /** Expense items of the accessories stock: matching category, no small part, no credit note. @returns {DbRow[]} */
  function accessoriesItem() {
    const part = withSmallParts() ? 'part_id' : 'NULL AS part_id';
    return db.prepare(`SELECT id, date, category, description, price, shop, notes, order_no, warranty_until, printer_id, purchase_id, pack_qty, stock_into, ${part}
      FROM expenses ORDER BY date DESC, id DESC`).all().filter((e) => isAccessoriesCategory(e.category) && !e.part_id && e.price >= 0);
  }

  /** Items with stock rows, by expense number. @returns {Set<unknown>} */
  const itemsWithLines = () => new Set(db.prepare('SELECT DISTINCT expense_id AS id FROM accessory_stock').all().map((r) => r.id));

  /** Items without a stock row (new or from the time before the accessories stock) get one: everything in storage. @param {DbRow[]} heads @returns {void} */
  function missingLinesCreate(heads) {
    const withLines = itemsWithLines();
    for (const k of heads) if (!withLines.has(k.id)) lineNew(k.id, { qty: k.pack_qty || 1, state: 'stock' });
  }

  const { group, itemOutput, listReads } = createAccessoryOutput({ db });

  /** Rows that came back from the trash with a merged purchase belong to its head. @param {Map<number, DbRow[]>} parts @returns {void} */
  function absorb(parts) {
    const withLines = itemsWithLines(); // only an item with stock rows has rows to move
    for (const [head, merged] of parts) if (absorbParts(db, head, merged.filter((p) => withLines.has(p.id)))) stock.cleanup(head);
  }

  /**  /** All items with stock (creates missing stock rows). @returns {{ items: Record<string, any>[], categories: string[] }} */
  function overview() {
    const { heads, parts } = group(accessoriesItem());
    transaction(() => { missingLinesCreate(heads); absorb(parts); });
    const reads = listReads();
    return { items: heads.map((k) => itemOutput(k, parts.get(k.id) || [], reads)), categories: ACCESSORIES_CATEGORIES };
  }

  /**
   * Head of an item (a merged item leads to its head).
   * @param {number} id expense item
   * @returns {DbRow}
   * @throws {HttpError} 404 if it is not an accessories item
   */
  function headFrom(id) {
    const { heads, parts } = group(accessoriesItem());
    transaction(() => absorb(parts));
    const head = mustExist(heads.find((k) => k.id === id || (parts.get(k.id) || []).some((t) => t.id === id)), 'Zubehör nicht gefunden');
    return head;
  }

  /**  /** An item after a change (for the response). @param {number} id @returns {Record<string, any>} */
  const itemTo = (id) => overview().items.find((p) => p.id === headFrom(id).id);

  /**
   * New accessory: expense item with the same field checks as the costs page, plus pack content and storage location.
   * @param {Record<string, any>} body
   * @returns {number} id of the new expense item
   * @throws {HttpError} 400 for missing fields or a foreign category
   */
  function create(body) {
    const rec = {};
    for (const [field, type] of Object.entries(TABLES.expenses.fields)) rec[field] = cleanValue(type, body[field], field);
    if (!isAccessoriesCategory(rec.category)) throw new HttpError(400, `Erlaubte Kategorien: ${ACCESSORIES_CATEGORIES.join(', ')}`);
    applyVat({ db, table: 'expenses', body, rec });
    const piece = stock.pieceOut(body.pack_qty ?? 1, 1);
    const columns = Object.keys(rec);
    const id = Number(db.prepare(`INSERT INTO expenses (${columns.join(', ')}, pack_qty) VALUES (${columns.map(() => '?').join(', ')}, ?)`)
      .run(...columns.map((k) => rec[k]), piece).lastInsertRowid);
    lineNew(id, { qty: piece, state: 'stock', location: readText(body.location, PLACE_MAX) });
    return id;
  }

  /**
   * A window may still name an item that another device merged away meanwhile: merging or rewriting it would hit the whole item it went into.
   * @param {DbRow} head item that holds the named one now
   * @param {number} id item as named by the request
   * @returns {void}
   * @throws {HttpError} 409 if the named item is no longer one of its own
   */
  function mustBeHead(head, id) {
    if (head.id !== id) throw new HttpError(409, 'Diesen Posten hat inzwischen jemand mit einem anderen zusammengelegt. Prüf die Liste.');
  }

  /**
   * Check and perform the merge.
   * @param {number} id item that is merged away
   * @param {unknown} into item that stays
   * @returns {number} head that stays
   * @throws {HttpError} 400 for the same item
   */
  function mergeCheck(id, into) {
    const source = headFrom(id), target = headFrom(Number(readNumber(into, 1)));
    mustBeHead(target, Number(readNumber(into, 1)));
    if (source.id === target.id) throw new HttpError(400, 'Zwei verschiedene Posten wählen');
    stock.merge(source.id, target.id);
    return target.id;
  }

  /**
   * Writing routes on an item (description/pack, withdrawal, row, merge).
   * @param {string} method
   * @param {number} id expense item
   * @param {string|undefined} action
   * @param {number} lineId
   * @param {Record<string, any>} body
   * @returns {Record<string, any>|null} changed item, null = no matching route
   */
  function change(method, id, action, lineId, body) {
    const head = headFrom(id);
    if (!action || action === 'merge') mustBeHead(head, id);
    if (method === 'PUT' && !action) return transaction(() => (itemChange({ db, HttpError }, stock, head, body), itemTo(head.id)));
    if (method === 'POST' && action === 'withdrawal') return transaction(() => (stock.take(head.id, body), itemTo(head.id)));
    if (method === 'PUT' && action === 'stock' && lineId) return transaction(() => (stock.lineChange(head.id, lineId, body), itemTo(head.id)));
    if (method === 'POST' && action === 'merge') return transaction(() => itemTo(mergeCheck(head.id, body.into)));
    return null;
  }

  /**
   * Routes /api/accessories/… (server.js checks rights: write like costs, "view only" read only).
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true if answered
   */
  async function handle(req, res, parts) {
    const [, idPart, action, linePart] = parts;
    const method = req.method;
    if (!idPart && method === 'GET') return send(res, 200, overview()), true;
    if (!idPart && method === 'POST') {
      const body = await readBody(req);
      return send(res, 201, transaction(() => itemTo(create(body)))), true;
    }
    const id = Number(idPart);
    if (!Number.isInteger(id) || id <= 0 || !['PUT', 'POST'].includes(method)) return false;
    const answer = change(method, id, action, Number(linePart) || 0, await readBody(req));
    return answer ? (send(res, 200, answer), true) : false;
  }

  return { handle, overview };
}
