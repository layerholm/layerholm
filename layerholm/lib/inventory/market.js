// Market sales (feature `market_sales`, under finished parts): pack a box for a market, count what is left, book stock and income once.
//   GET    products/markets                 { markets } open ones first, each with its items
//   POST   products/markets                 { name, date, items: [{ variant_id, qty, price }] }
//   PUT    products/markets/<id>            the same plus rev (refused when someone else changed it meanwhile)
//   DELETE products/markets/<id>            an open market into the trash; its pieces are free again
//   POST   products/markets/<id>/preview    { rows: [{ item_id, rest, gifted, broken }], cash, card } -> what closing would book
//   POST   products/markets/<id>/close      the same plus rev; books once
//   POST   products/markets/<id>/undo       takes the closing back while nothing was booked on top
//   GET    products/markets/<id>/list.html  packing list to print
// Packed pieces are reservations with `market_id`: they stay in stock and are not free. An older version shows them as ordinary reservations.
// One market is one day, because cash is written down per day; several days are several markets.
// The app is no cash register: it records no single sale, no payment and writes no receipt.
import { productStock } from './product-stock.js';
import { createMarketBooks, money } from './market-books.js';
import { whole } from './product-input.js';
import { packingListHtml } from './market-list.js';
import { nowIso } from '../core/input-values.js';
import { checkText } from '../http/text-limits.js';
import { HttpError, mustExist } from '../http/http-error.js';
import { netOutGross } from '../billing/invoice-basics.js';
import { isOn, usageKindOut } from '../core/features.js';
import { purchaseHidden, moneyHidden } from '../core/view-visibility.js';
import { isRealDate, round2 } from '../util/util.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow */

const MAX_ITEMS = 200;

/** The packed lines of a market under the names the parts have now; a deleted part keeps the name it was packed with. */
export const MARKET_ITEMS_SQL = `SELECT i.id, i.market_id, i.variant_id, i.qty, i.price, i.rest, i.gifted, i.broken,
  COALESCE(p.name || CASE WHEN v.name <> '' THEN ' · ' || v.name ELSE '' END, i.name) AS name
  FROM market_items i LEFT JOIN product_variants v ON v.id = i.variant_id LEFT JOIN products p ON p.id = v.product_id`;

/** The open market a variant is packed for, undefined without one. @param {Db} db @param {number} variantId @returns {string|undefined} its name */
export function openMarketOf(db, variantId) {
  const row = db.prepare(`SELECT m.name FROM market_items i JOIN markets m ON m.id = i.market_id
    WHERE i.variant_id = ? AND m.closed_at IS NULL LIMIT 1`).get(variantId);
  return row ? String(row.name) : undefined;
}

/**
 * Closed markets of a period (year or month) by the day their income counts; none in a database without the tables of the finished parts.
 * @param {Db} db
 * @param {string} period
 * @returns {DbRow[]}
 */
export function marketsBooked(db, period) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'markets'").get()) return [];
  return db.prepare(`SELECT m.*, (SELECT COALESCE(SUM(qty - rest - gifted - broken), 0) FROM market_items i
    WHERE i.market_id = m.id) AS sold FROM markets m WHERE m.closed_at IS NOT NULL AND substr(m.booked_on, 1, ?) = ? ORDER BY m.booked_on, m.id`).all(period.length, period);
}

/**
 * Income rows of the annual list: [date, kind, category, description, amount, of which VAT].
 * @param {Db} db
 * @param {string} year
 * @returns {any[][]}
 */
export function marketYearRows(db, year) {
  return marketsBooked(db, year).filter((m) => Number(m.income_amount) > 0).map((m) => {
    const amount = Number(m.income_amount), vat = Number(m.vat_pct);
    return [m.booked_on, 'Einnahme', 'Marktverkauf', `${m.name}: ${m.sold} Stück`, amount, vat ? round2(amount - netOutGross(amount, vat)) : 0];
  });
}

/** Head of a market as typed. @param {Record<string, any>} body @param {string} today */
function headInput(body, today) {
  const name = checkText(body.name ?? '', 'name');
  if (!name) throw new HttpError(400, 'Der Markt braucht einen Namen');
  const date = String(body.date || today);
  if (!isRealDate(date)) throw new HttpError(400, 'Datum: bitte ein gültiges Datum');
  return { name, date };
}

/** The packed lines as typed, one per variant. @param {unknown} value @returns {{ variant_id: number, qty: number, price: number }[]} */
function itemsInput(value) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_ITEMS) throw new HttpError(400, 'Pack mindestens ein Teil ein');
  const items = value.map((row) => ({ variant_id: Number(row?.variant_id) || 0, qty: whole(row?.qty, 'Menge', 1) ?? 0,
    price: money(row?.price, 'Preis je Stück') ?? 0 }));
  if (items.some((i) => !i.qty)) throw new HttpError(400, 'Menge: bitte eine ganze Zahl ab 1');
  if (new Set(items.map((i) => i.variant_id)).size !== items.length) throw new HttpError(400, 'Jedes Teil nur einmal');
  return items;
}

/**
 * The market store.
 * @param {{ db: Db, transaction: (fn: () => any) => any, send: import('../core/types.js').SendFn, readBody: (req: any) => Promise<any>,
 *   trash: { put: Function }, today: () => string, getSettings: () => Record<string, any> }} deps
 */
export function createMarket({ db, transaction, send, readBody, trash, today, getSettings }) {
  /** The market or 404. @param {number} id @returns {DbRow} */
  const marketOf = (id) => mustExist(db.prepare('SELECT * FROM markets WHERE id = ?').get(id), 'Markt nicht gefunden');
  /** @param {number} id @returns {DbRow[]} */
  const itemsOf = (id) => db.prepare(`${MARKET_ITEMS_SQL} WHERE i.market_id = ? ORDER BY i.id`).all(id);
  /** @param {unknown} id @returns {boolean} */
  const variantThere = (id) => !!db.prepare('SELECT 1 FROM product_variants WHERE id = ?').get(/** @type {number} */ (id));

  /** The open market in the state the sender saw. @param {number} id @param {Record<string, any>} body @returns {DbRow} */
  function openSeen(id, body) {
    const m = marketOf(id);
    if (m.closed_at) throw new HttpError(409, 'Dieser Markt ist schon abgeschlossen');
    if (Number(body.rev) !== m.rev) throw new HttpError(409, 'Jemand hat diesen Markt inzwischen geändert. Öffne ihn neu');
    return m;
  }

  /** Name of a variant with its product; fails when not so many pieces are free. @param {Record<string, any>[]} stock @param {{ variant_id: number, qty: number }} want */
  function packedName(stock, want) {
    for (const p of stock) {
      const v = p.variants.find((/** @type {any} */ x) => x.id === want.variant_id);
      if (!v) continue;
      const name = [p.name, v.name].filter(Boolean).join(' · ');
      if (want.qty > v.free) throw new HttpError(409, `„${name}“: Frei sind nur ${Math.max(0, v.free)} Stück`);
      return name;
    }
    throw new HttpError(404, 'Variante nicht gefunden');
  }

  /** Reserve the packed pieces. @param {number} id @param {string} market @param {Record<string, any>[]} items @returns {void} */
  function reserve(id, market, items) {
    const insert = db.prepare(`INSERT INTO product_moves (variant_id, kind, qty, date, note, created_at, market_id)
      VALUES (?, 'reserved', ?, ?, ?, ?, ?)`);
    for (const i of items.filter((x) => variantThere(x.variant_id))) insert.run(i.variant_id, i.qty, today(), `Markt: ${market}`, nowIso(), id);
  }

  /** @param {number} id @returns {void} */
  const release = (id) => { db.prepare("DELETE FROM product_moves WHERE market_id = ? AND kind = 'reserved'").run(id); };

  /** Write the box of a market (new or changed). @param {number} id @param {string} name @param {ReturnType<typeof itemsInput>} items */
  function pack(id, name, items) {
    release(id);
    db.prepare('DELETE FROM market_items WHERE market_id = ?').run(id);
    const stock = productStock(db);
    const insert = db.prepare('INSERT INTO market_items (market_id, variant_id, name, qty, price) VALUES (?, ?, ?, ?, ?)');
    for (const i of items) insert.run(id, i.variant_id, packedName(stock, i), i.qty, i.price);
    reserve(id, name, items);
  }

  /** New market. @param {Record<string, any>} body @returns {number} id */
  function create(body) {
    const head = headInput(body, today()), items = itemsInput(body.items);
    return transaction(() => {
      const id = Number(db.prepare('INSERT INTO markets (name, date, created_at) VALUES (?, ?, ?)')
        .run(head.name, head.date, nowIso()).lastInsertRowid);
      pack(id, head.name, items);
      return id;
    });
  }

  /** Change an open market. @param {number} id @param {Record<string, any>} body @returns {void} */
  function change(id, body) {
    openSeen(id, body);
    const head = headInput(body, today()), items = itemsInput(body.items);
    transaction(() => {
      db.prepare('UPDATE markets SET name = ?, date = ?, rev = rev + 1 WHERE id = ?').run(head.name, head.date, id);
      pack(id, head.name, items);
    });
  }

  /** An open market into the trash, its pieces are free again. @param {number} id @returns {number} trash id */
  function remove(id) {
    const m = marketOf(id);
    if (m.closed_at) throw new HttpError(409, 'Ein abgeschlossener Markt bleibt als Aufzeichnung. Nimm erst den Abschluss zurück');
    return transaction(() => {
      const moves = db.prepare('SELECT * FROM product_moves WHERE market_id = ?').all(id);
      const stored = db.prepare('SELECT * FROM market_items WHERE market_id = ?').all(id);
      const trashId = trash.put('markets', String(m.name), { markets: [m], market_items: stored, product_moves: moves });
      release(id);
      db.prepare('DELETE FROM market_items WHERE market_id = ?').run(id);
      db.prepare('DELETE FROM markets WHERE id = ?').run(id);
      return trashId;
    });
  }

  /** A market for the page, without amounts for who may not see them. @param {DbRow} m @param {Parameters<typeof purchaseHidden>[0]} me */
  function shown(m, me) {
    const hidden = purchaseHidden(me);
    const items = itemsOf(Number(m.id)).map(({ price, ...i }) => ({ ...i, ...(!hidden && { price }), gone: !variantThere(i.variant_id) }));
    const { cash_amount, card_amount, income_amount, vat_pct: _vat, booked_top: _top, moved_from: _from, moved_top: _to, ...head } = m;
    return { ...head, items, ...(!hidden && { cash_amount, card_amount, income_amount }) };
  }

  /** @param {Parameters<typeof purchaseHidden>[0]} me */
  const list = (me) => ({ markets: db.prepare('SELECT * FROM markets ORDER BY closed_at IS NOT NULL, date DESC, id DESC').all().map((m) => shown(m, me)) });

  /** Send the packing list as a page to print. @param {any} res @param {number} id @param {boolean} hidden no prices @returns {true} */
  function listPage(res, id, hidden) {
    const html = packingListHtml(marketOf(id), itemsOf(id), !hidden);
    res.printPage = true;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
    return true;
  }

  /** Is the feature on for this installation? @param {string} key @returns {boolean} */
  const on = (key) => isOn(getSettings(), key) && usageKindOut(getSettings()) === 'selling';

  const books = createMarketBooks({ db, transaction, today, getSettings, marketOf, openSeen, itemsOf, variantThere, release, reserve });

  /** The actions of one market. @type {Record<string, (id: number, body: Record<string, any>) => object>} */
  const actions = { preview: books.preview, close: books.close, undo: (id) => { books.undo(id); return { ok: true }; } };

  /** Answer a request that writes. @param {any} req @param {any} res @param {number} id @param {string} [action] @returns {Promise<boolean>} */
  async function write(req, res, id, action) {
    if (moneyHidden(req.me)) throw new HttpError(403, 'Für den Marktverkauf brauchst du das Recht für Preise');
    if (req.method === 'DELETE' && !action) { send(res, 200, { ok: true, trash_id: remove(id) }); return true; }
    if (req.method === 'PUT' && !action) { change(id, await readBody(req)); send(res, 200, { ok: true }); return true; }
    if (req.method !== 'POST') return false;
    if (!id) { send(res, 201, { id: create(await readBody(req)) }); return true; }
    if (!Object.hasOwn(actions, action || '')) return false;
    send(res, 200, actions[String(action)](id, await readBody(req)));
    return true;
  }

  /** /api/products/markets… @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function handle(req, res, parts) {
    if (!on('market_sales')) throw new HttpError(404, 'Der Marktverkauf ist ausgeschaltet');
    const [, , rawId, action] = parts, id = Number(rawId) || 0;
    if (req.method !== 'GET') return write(req, res, id, action);
    if (!rawId) { send(res, 200, list(req.me)); return true; }
    return action === 'list.html' && listPage(res, id, purchaseHidden(req.me));
  }

  return { handle };
}
