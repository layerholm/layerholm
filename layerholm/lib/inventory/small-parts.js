// Small parts stock (screws, magnets, heat-set inserts …): stock with history, minimum quantity with hint,
// shopping list, assignment to expense items, bills of materials per library model, split sets and merge duplicates.
import { applyVat } from './vat-price.js';
import { germanDay, germanDecimal } from '../util/util.js';
import { readNumber, readQuantity, readText, nowIso, strictNumber } from '../core/input-values.js';
import { mustExist } from '../http/http-error.js';
import { putPartOnList } from './small-part-list.js';
import { spelledPlaces } from '../db/place-spelling.js';

/** Store unit prices with this many decimal places (fractions of a cent: screws often cost 0.0123 €) */
const UNIT_PRICE_FACTOR = 1000;
const MERGED_PRICE_FACTOR = 10000;
/** Round quantities to three decimal places when splitting (avoid floating-point remainders like 0.30000000004) */
const SPLIT_ROUND_FACTOR = 1000;
/** Calculation inaccuracy that still passes in the comparison "sum ≤ stock" */
const SPLIT_TOLERANCE = 1e-9;
/** this many history entries are shown for a small part */
const PART_LOG_LIMIT = 50;
/** this many expense items of the category "small parts" are offered by the overview for assignment */
const EXPENSES_LIMIT = 100;

/**
 * Small part for output: low = below the minimum quantity.
 * @param {Record<string, any>} part row from parts
 * @returns {Record<string, any>}
 */
const partPublic = (part) => ({ ...part, low: part.min != null && part.stock < part.min });

/** A stock number of a small part: empty stays empty, unreadable or negative is refused. @param {unknown} value @param {string} label @returns {number|null} */
const partNumber = (value, label) => strictNumber(value, label, { min: 0 });
/**
 * Fields of a small part from the form.
 * @param {Record<string, any>} body
 * @param {string|null} name already checked name
 * @param {string|null} url already checked link
 * @returns {Record<string, any>}
 */
const partFields = (body, name, url) => ({ name, category: readText(body.category, 40), unit: readText(body.unit, 10) || 'Stk', stock: partNumber(body.stock, 'Bestand') ?? 0,
  min: partNumber(body.min, 'Mindestbestand'), location: readText(body.location, 60), url, price: partNumber(body.price, 'Preis'), note: readText(body.note, 500) });

/**
 * Kind, rate and net unit price of a part, for every place that writes a price.
 * @param {import('../core/types.js').Db} db
 * @param {number} id
 * @param {{ vat_mode?: any, vat_pct?: any, price_net?: any }} vat
 */
function partVat(db, id, vat) {
  db.prepare('UPDATE parts SET vat_mode = ?, vat_pct = ?, price_net = ? WHERE id = ?').run(vat.vat_mode ?? null, vat.vat_pct ?? null, vat.price_net ?? null, id);
}

/**
 * The unit price without VAT of pieces bought as one expense.
 * @param {Record<string, any>} expense
 * @param {number} qty
 */
const unitNet = (expense, qty) => (expense.price_net === null || expense.price_net === undefined ? null
  : Math.round((expense.price_net / qty) * UNIT_PRICE_FACTOR) / UNIT_PRICE_FACTOR);

/**
 * What a merged part says about VAT: the amounts without it averaged like the price, only if both say something.
 * @param {Record<string, any>} target
 * @param {Record<string, any>} source
 * @returns {{ vat_mode: any, vat_pct: any, price_net: number|null }}
 */
function mergedVat(target, source) {
  const stock = (target.stock || 0) + (source.stock || 0);
  if (target.price_net === null || source.price_net === null || !(stock > 0)) return { vat_mode: null, vat_pct: null, price_net: null };
  const net = (target.price_net * target.stock + source.price_net * source.stock) / stock;
  return { vat_mode: target.vat_mode, vat_pct: target.vat_pct, price_net: Math.round(net * MERGED_PRICE_FACTOR) / MERGED_PRICE_FACTOR };
}

/**
 * Stock of small parts: create, change, book in and out, shopping list, overview and assignment to expense items.
 * @param {import('./stock-workshop.js').StockWorkbenchContext} ctx
 */
export function createSmallPartStock(ctx) {
  const { db, transaction, HttpError, notifyQuietly } = ctx;
  /** Read a small part by number. @param {number} id @returns {Record<string, any>|undefined} */
  const partById = (id) => db.prepare('SELECT * FROM parts WHERE id = ?').get(id);
  /** Record a stock change in the history. @param {number} partId @param {number} delta @param {string|null} reason @returns {void} */
  const logPartChange = (partId, delta, reason) => {
    db.prepare('INSERT INTO parts_log (part_id, delta, reason, ts) VALUES (?, ?, ?, ?)').run(partId, delta, reason, nowIso());
  };

  /**
   * Stock or minimum changed: a part that falls below its minimum now is reported once.
   * @param {Record<string, any>} before part so far
   * @param {Record<string, any>} after part now
   * @returns {void}
   */
  function lowReport(before, after) {
    /** Below the minimum? @param {Record<string, any>} part @returns {boolean} */
    const below = (part) => part.min != null && part.stock < part.min;
    if (!below(after) || below(before)) return;
    notifyQuietly('stock', `part:${after.id}:${after.stock}`, { title: '🔩 Kleinteil wird knapp', hash: '#small-parts',
      text: `${after.name}: noch ${after.stock} ${after.unit} (Mindestmenge ${after.min})` });
  }
  /**
   * Create a small part (id null) or change it; a changed quantity ends up in the history as a correction.
   * @param {number|null} id
   * @param {Record<string, any>} input form; a change keeps what was not sent
   * @returns {Record<string, any>}
   */
  function partSave(id, input) {
    const body = id ? { ...mustExist(partById(id), 'Nicht gefunden'), ...input } : input; // what was not sent stays
    const name = readText(body.name, 80);
    if (!id && !name) throw new HttpError(400, 'Name fehlt');
    const url = readText(body.url, 500);
    if ('url' in input && url && !/^https?:\/\//i.test(url)) throw new HttpError(400, 'Link mit https:// oder http:// angeben');
    const f = /** @type {Record<string, any>} */ (partFields(body, name, url));
    applyVat({ db, table: 'parts', body: input, rec: f, existing: id ? partById(id) : undefined });
    if (id) {
      const p = mustExist(partById(id), 'Nicht gefunden');
      if (f.stock !== p.stock) logPartChange(id, f.stock - p.stock, 'corrected');
      db.prepare('UPDATE parts SET name = ?, category = ?, unit = ?, stock = ?, min = ?, location = ?, url = ?, price = ?, note = ?, updated_at = ? WHERE id = ?')
        .run(f.name || p.name, f.category, f.unit, f.stock, f.min, f.location, f.url, f.price, f.note, nowIso(), id);
      lowReport(p, { ...p, ...f, name: f.name || p.name });
    } else {
      id = Number(db.prepare('INSERT INTO parts (name, category, unit, stock, min, location, url, price, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(f.name, f.category, f.unit, f.stock, f.min, f.location, f.url, f.price, f.note, nowIso(), nowIso()).lastInsertRowid);
    }
    if ('vat_mode' in f) partVat(db, id, f);
    return partPublic(partById(id));
  }

  /**
   * Change stock (never below 0) and log it; if it falls below the minimum quantity, a hint is raised.
   * Runs without its own transaction – see partMove.
   * @param {number} id
   * @param {unknown} delta quantity (+ book in, − book out)
   * @param {unknown} reason
   * @returns {Record<string, any>}
   */
  function partMoveInTransaction(id, delta, reason) {
    const p = mustExist(partById(id), 'Nicht gefunden');
    const d = readQuantity(delta);
    if (!d) throw new HttpError(400, 'Menge fehlt');
    const stock = Math.max(0, p.stock + d);
    db.prepare('UPDATE parts SET stock = ?, updated_at = ? WHERE id = ?').run(stock, nowIso(), id);
    logPartChange(id, stock - p.stock, readText(reason, 120));
    lowReport(p, { ...p, stock });
    return partPublic(partById(id));
  }

  /**
   * Change stock – stock and history in one transaction.
   * @param {number} id
   * @param {unknown} delta
   * @param {unknown} reason
   * @returns {Record<string, any>}
   */
  const partMove = (id, delta, reason) => transaction(() => partMoveInTransaction(id, delta, reason));

  /**
   * Small part onto the shopping list: so much that afterwards twice the minimum quantity is there (at least 1).
   * @param {number} id
   * @returns {{ ok: true, qty: number }}
   */
  function partShop(id) {
    const p = mustExist(partById(id), 'Nicht gefunden');
    const qty = Math.max(1, Math.ceil(((p.min || 0) * 2) - p.stock) || 1);
    transaction(() => putPartOnList(db, p, qty, `Kleinteil (${p.unit})`));
    return { ok: true, qty };
  }

  /**
   * Overview: all small parts, purchases of the category "small parts" (unassigned first), existing categories.
   * @returns {{ items: object[], bought: object[], categories: string[] }}
   */
  function partsOverview() {
    /** @type {Record<string, any>[]} */
    let bought = [];
    try {
      bought = db.prepare(`SELECT e.id, e.date, e.description, e.price, e.shop, e.part_id, p.name AS part_name FROM expenses e LEFT JOIN parts p ON p.id = e.part_id
        WHERE lower(e.category) = 'kleinteile' ORDER BY (e.part_id IS NOT NULL), e.date DESC LIMIT ${EXPENSES_LIMIT}`).all();
    } catch { /* without cost table (tests) */ }
    const categories = db.prepare("SELECT DISTINCT category FROM parts WHERE category IS NOT NULL AND category <> '' ORDER BY sortkey(category)")
      .all().map((x) => x.category);
    const items = spelledPlaces(db, db.prepare('SELECT * FROM parts ORDER BY sortkey(category), sortkey(name)').all()).map(partPublic);
    return { items, bought, categories };
  }

/** An expense is booked into stock once; its part may have been deleted, then it can be booked again. @param {Record<string, any>} expense @returns {void} */
  function refuseBookedExpense(expense) {
    const booked = expense.part_id ? partById(expense.part_id) : null;
    if (booked) throw new HttpError(409, `Dieser Posten liegt schon im Lager, beim Kleinteil „${booked.name}“`);
  }

  /**
   * Expense item → small part: create anew or assign to an existing one, book in the quantity. Once per expense.
   * @param {Record<string, any>} body { expense_id, qty, part_id?, name? }
   * @returns {{ ok: true, part_id: number }}
   * @throws {HttpError} 409 if the expense is in stock already
   */
  function partFromExpense(body) {
    const expense = mustExist(db.prepare('SELECT * FROM expenses WHERE id = ?').get(readNumber(body.expense_id, 1)), 'Ausgabe nicht gefunden');
    refuseBookedExpense(expense);
    const qty = partNumber(body.qty, 'Anzahl') ?? 0;
    let partId = readNumber(body.part_id, 1);
    if (partId) {
      if (!partById(partId)) throw new HttpError(404, 'Kleinteil nicht gefunden');
      if (qty) partMove(partId, qty, `gekauft ${germanDay(expense.date)}`.trim());
    } else {
      const unitPrice = qty > 0 && expense.price > 0 ? Math.round((expense.price / qty) * UNIT_PRICE_FACTOR) / UNIT_PRICE_FACTOR : null;
      const note = [expense.shop && `gekauft bei ${expense.shop}`, germanDay(expense.date)].filter(Boolean).join(', ');
      partId = partSave(null, { name: readText(body.name, 80) || readText(expense.description, 80) || 'Kleinteil', stock: qty, price: unitPrice, note }).id;
      if (unitPrice !== null && expense.vat_mode) partVat(db, partId, { ...expense, price_net: unitNet(expense, qty) });
    }
    db.prepare('UPDATE expenses SET part_id = ? WHERE id = ?').run(partId, expense.id);
    return { ok: true, part_id: partId };
  }

  /** Into the trash; its bill-of-materials rows stay and come back with it (part numbers are never reused). @param {number} id */
  const partDelete = (id) => transaction(() => {
    const row = mustExist(db.prepare('SELECT * FROM parts WHERE id = ?').get(id), 'Nicht gefunden');
    const trash_id = ctx.trash.putRow('parts', row);
    db.prepare('DELETE FROM parts WHERE id = ?').run(id);
    return { ok: true, trash_id };
  });

  return { partById, logPartChange, partSave, partMove, partShop, partsOverview, partFromExpense, partDelete };
}

/**
 * Bills of materials per library model and conversions of the stock (split a set, merge duplicates).
 * @param {import('./stock-workshop.js').StockWorkbenchContext} ctx
 * @param {ReturnType<typeof createSmallPartStock>} stock stock of the small parts
 */
function createSmallPartBoms(ctx, stock) {
  const { db, transaction, HttpError } = ctx;
  const { partById, logPartChange, partMove } = stock;

  /** Bill of materials of a library model (per print) with name, unit and stock of the parts. @param {number} modelId @returns {object[]} */
  const bomOf = (modelId) => db.prepare(`SELECT mp.part_id, mp.qty, p.name, p.unit, p.stock FROM model_parts mp JOIN parts p ON p.id = mp.part_id
    WHERE mp.model_id = ? ORDER BY sortkey(p.name)`).all(modelId);

  /**
   * Replace the bill of materials (unknown parts and quantities ≤ 0 are dropped).
   * @param {number} modelId
   * @param {unknown} items [{ part_id, qty }]
   * @returns {object[]} new bill of materials
   */
  function bomSave(modelId, items) {
    return transaction(() => {
      db.prepare('DELETE FROM model_parts WHERE model_id = ?').run(modelId);
      for (const item of Array.isArray(items) ? items : []) {
        const partId = readNumber(item.part_id, 1), qty = partNumber(item.qty, 'Anzahl');
        if (partId && qty && partById(partId)) db.prepare('INSERT OR REPLACE INTO model_parts (model_id, part_id, qty) VALUES (?, ?, ?)').run(modelId, partId, qty);
      }
      return bomOf(modelId);
    });
  }

  /**
   * Book the consumption for "times" prints of the model.
   * @param {number} modelId
   * @param {unknown} times
   * @returns {object[]} bill of materials with new stock
   */
  function bomUse(modelId, times) {
    return transaction(() => {
      const n = strictNumber(times, 'Anzahl', { min: 1, max: 999, whole: true }) ?? 1;
      const model = db.prepare('SELECT name FROM models WHERE id = ?').get(modelId);
      const missing = new Map();
      for (const item of bomOf(modelId)) {
        const short = Math.round((item.qty * n - item.stock) * SPLIT_ROUND_FACTOR) / SPLIT_ROUND_FACTOR; // the stock stops at 0: say what was not there
        if (short > 0) missing.set(item.part_id, short);
        partMove(item.part_id, -item.qty * n, `${n}× ${model ? model.name : 'Modell'}`);
      }
      return bomOf(modelId).map((x) => (missing.has(x.part_id) ? { ...x, missing: missing.get(x.part_id) } : x));
    });
  }

  /**
   * Move the rows of a bill of materials (model_parts or planned_parts) from part from to part to; add quantities for duplicates.
   * @param {'model_parts'|'planned_parts'} table
   * @param {'model_id'|'planned_id'} keyColumn
   * @param {number} from
   * @param {number} to
   * @returns {void}
   */
  function relinkPartRows(table, keyColumn, from, to) {
    for (const r of db.prepare(`SELECT ${keyColumn} AS k, qty FROM ${table} WHERE part_id = ?`).all(from)) {
      const existing = db.prepare(`SELECT qty FROM ${table} WHERE ${keyColumn} = ? AND part_id = ?`).get(r.k, to);
      if (existing) db.prepare(`UPDATE ${table} SET qty = ? WHERE ${keyColumn} = ? AND part_id = ?`).run(existing.qty + r.qty, r.k, to);
      else db.prepare(`INSERT INTO ${table} (${keyColumn}, part_id, qty) VALUES (?, ?, ?)`).run(r.k, to, r.qty);
    }
    db.prepare(`DELETE FROM ${table} WHERE part_id = ?`).run(from);
  }

  /**
   * Move all references of a small part to another one (expense purchases, bills of materials, queue, spare part of a maintenance task, history).
   * @param {number} from
   * @param {number} to
   * @returns {void}
   */
  function partRelink(from, to) {
    try { db.prepare('UPDATE expenses SET part_id = ? WHERE part_id = ?').run(to, from); } catch { /* without cost table (tests) */ }
    relinkPartRows('model_parts', 'model_id', from, to);
    relinkPartRows('planned_parts', 'planned_id', from, to);
    try { db.prepare('UPDATE maint_tasks SET part_id = ? WHERE part_id = ?').run(to, from); } catch { /* without maintenance table (tests) */ }
    db.prepare('UPDATE parts_log SET part_id = ? WHERE part_id = ?').run(to, from);
  }

  /**
   * Create new small parts from a set (location, link, unit are inherited from the set).
   * @param {Record<string, any>} set
   * @param {{ name: string, qty: number, category: string|null, price: number|null }[]} rows
   * @returns {number[]} numbers of the new parts
   */
  function createPartsFromSet(set, rows) {
    const insert = db.prepare(`INSERT INTO parts (name, category, unit, stock, min, location, url, price, note, created_at, updated_at)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`);
    return rows.map((r) => {
      const newId = Number(insert.run(r.name, r.category || set.category, set.unit, r.qty, set.location, set.url, r.price ?? set.price, `aus „${set.name}“`, nowIso(), nowIso())
        .lastInsertRowid);
      logPartChange(newId, r.qty, `aus Set „${set.name}“`);
      if (set.vat_mode && (r.price ?? set.price) === set.price) partVat(db, newId, set); // the set's price, so what it says holds as well
      return newId;
    });
  }

  /**
   * Split a set (e.g. "M3 screw set 1051 pieces" → M3×6, M3×8 …): new small parts with stock; the set gives up the quantity.
   * If the set is empty afterwards, it disappears – purchases and references then hang on the first new part.
   * @param {number} id Set
   * @param {Record<string, any>} body { items: [{ name, qty, category?, price? }] }
   * @returns {{ ids: number[], rest: number, removed: boolean }}
   */
  function partSplit(id, body) {
    const set = mustExist(partById(id), 'Nicht gefunden');
    const items = Array.isArray(body.items) ? body.items : [];
    const rows = items.map((r) => ({ name: readText(r.name, 80), qty: partNumber(r.qty, 'Anzahl'), category: readText(r.category, 40), price: partNumber(r.price, 'Preis') }))
      .filter((r) => r.name && r.qty > 0);
    if (!rows.length) throw new HttpError(400, 'Mindestens ein Teil mit Name und Anzahl');
    const sum = rows.reduce((s, r) => s + r.qty, 0);
    if (sum > set.stock + SPLIT_TOLERANCE) throw new HttpError(400, `Zusammen ${sum}: Das Set hat nur ${set.stock} ${set.unit}`);
    const ids = createPartsFromSet(set, rows);
    const rest = Math.round((set.stock - sum) * SPLIT_ROUND_FACTOR) / SPLIT_ROUND_FACTOR;
    if (rest <= 0) {
      partRelink(id, ids[0]);
      db.prepare('DELETE FROM parts WHERE id = ?').run(id);
    } else {
      db.prepare('UPDATE parts SET stock = ?, updated_at = ? WHERE id = ?').run(rest, nowIso(), id);
      logPartChange(id, -sum, 'split');
    }
    return { ids, rest: Math.max(0, rest), removed: rest <= 0 };
  }

  /**
   * Merge duplicates: add stock, unit price averaged by quantity, move references, delete the source.
   * @param {number} id source (is deleted)
   * @param {number|null} into target
   * @returns {Record<string, any>} target after the merge
   */
  function partMerge(id, into) {
    const gone = 'Dieses Kleinteil gibt es nicht mehr. Jemand hat es gelöscht oder zusammengeführt.';
    const source = mustExist(partById(id), gone), target = mustExist(partById(into), gone);
    if (source.id === target.id) throw new HttpError(400, 'Zwei verschiedene Kleinteile wählen');
    const stock = (target.stock || 0) + (source.stock || 0);
    const price = target.price != null && source.price != null && stock > 0
      ? Math.round(((target.price * target.stock + source.price * source.stock) / stock) * MERGED_PRICE_FACTOR) / MERGED_PRICE_FACTOR
      : (target.price ?? source.price);
    db.prepare('UPDATE parts SET stock = ?, price = ?, min = COALESCE(min, ?), location = COALESCE(location, ?), url = COALESCE(url, ?), updated_at = ? WHERE id = ?')
      .run(stock, price, source.min, source.location, source.url, nowIso(), target.id);
    partVat(db, target.id, mergedVat(target, source));
    partRelink(source.id, target.id);
    logPartChange(target.id, source.stock || 0, `zusammengeführt mit „${source.name}“`);
    db.prepare('DELETE FROM parts WHERE id = ?').run(source.id);
    return partPublic(partById(target.id));
  }

  return { bomOf, bomSave, bomUse, partSplit, partMerge };
}

/**
 * Small parts and routes /api/parts/…
 * @param {import('./stock-workshop.js').StockWorkbenchContext} ctx
 * @returns {{ handleRoutes: (req: any, res: any, action: string, sub: string, id: number|null) => Promise<boolean>,
 *   partMove: (id: number, delta: unknown, reason: unknown) => object, bomOf: (modelId: number) => object[] }}
 */
export function createSmallParts(ctx) {
  const { db, transaction, send, readBody } = ctx;
  const stock = createSmallPartStock(ctx);
  const { partById, partSave, partMove, partShop, partsOverview, partFromExpense, partDelete } = stock;
  const { bomOf, bomSave, bomUse, partSplit, partMerge } = createSmallPartBoms(ctx, stock);

  /**
   * Bill of materials of a library model: parts/bom/<model> (GET read, PUT replace, POST consume).
   * @param {any} req
   * @param {any} res
   * @param {number} modelId
   * @returns {Promise<boolean>}
   */
  async function handleBomRoutes(req, res, modelId) {
    mustExist(db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId), 'Modell nicht gefunden');
    if (req.method === 'GET') { send(res, 200, bomOf(modelId)); return true; }
    if (req.method === 'PUT') { send(res, 200, bomSave(modelId, (await readBody(req)).items)); return true; }
    if (req.method === 'POST') { send(res, 200, bomUse(modelId, (await readBody(req)).times)); return true; }
    return false;
  }

  /**
   * Booking by hand: taking more than is there is refused, as with accessories. Bills of materials take what is there
   * and name what was missing (bomUse).
   * @param {number} id
   * @param {unknown} delta
   * @param {unknown} reason
   * @returns {Record<string, any>}
   */
  function partMoveByHand(id, delta, reason) {
    const part = mustExist(partById(id), 'Nicht gefunden');
    if (-readQuantity(delta) > part.stock) throw new ctx.HttpError(400, `Nur ${germanDecimal(part.stock)} ${part.unit} vorhanden`);
    return partMove(id, delta, reason);
  }

  /**
   * Actions on a small part: parts/<id>/move|shop|split|merge|log.
   * @param {any} req
   * @param {any} res
   * @param {number|null} id
   * @param {string} sub
   * @returns {Promise<boolean>}
   */
  async function handlePartActions(req, res, id, sub) {
    const method = req.method;
    if (!id) return false;
    if (sub === 'move' && method === 'POST') {
      const body = await readBody(req), { reason } = body;
      send(res, 200, partMoveByHand(id, body.delta, reason));
      return true;
    }
    if (sub === 'shop' && method === 'POST') { send(res, 200, partShop(id)); return true; }
    if (sub === 'split' && method === 'POST') { const body = await readBody(req); send(res, 200, transaction(() => partSplit(id, body))); return true; }
    if (sub === 'merge' && method === 'POST') {
      const body = await readBody(req);
      send(res, 200, transaction(() => partMerge(id, readNumber(body.into, 1))));
      return true;
    }
    if (sub === 'log' && method === 'GET') {
      mustExist(partById(id), 'Nicht gefunden');
      send(res, 200, db.prepare(`SELECT * FROM parts_log WHERE part_id = ? ORDER BY id DESC LIMIT ${PART_LOG_LIMIT}`).all(id));
      return true;
    }
    return false;
  }

  /**
   * Routes /api/parts/…
   * @param {any} req
   * @param {any} res
   * @param {string} action second path part
   * @param {string} sub third path part
   * @param {number|null} id second path part as number
   * @returns {Promise<boolean>} true if answered
   */
  async function handleRoutes(req, res, action, sub, id) {
    const method = req.method;
    if (!action && method === 'GET') { send(res, 200, partsOverview()); return true; }
    if (action === 'from-expense' && method === 'POST') { send(res, 200, partFromExpense(await readBody(req))); return true; }
    if (!action && method === 'POST') { send(res, 201, partSave(null, await readBody(req))); return true; }
    if (id && !sub && method === 'PUT') { send(res, 200, partSave(id, await readBody(req))); return true; }
    if (id && !sub && method === 'DELETE') { send(res, 200, partDelete(id)); return true; }
    if (await handlePartActions(req, res, id, sub)) return true;
    if (action === 'bom' && sub && /^\d+$/.test(sub)) return handleBomRoutes(req, res, Number(sub));
    return false;
  }

  return { handleRoutes, partMove, bomOf };
}
