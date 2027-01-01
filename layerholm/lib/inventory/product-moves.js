// Bookings by hand on a variant of a finished product (lib/inventory/product-routes.js). No booking touches invoices, payments or project amounts.
import { moveInput } from './product-input.js';
import { freezeCost } from './product-costs.js';
import { productPlace } from './product-transfer.js';
import { settlePlaces } from './product-places.js';
import { productStock } from './product-stock.js';
import { nowIso } from '../core/input-values.js';
import { HttpError, mustExist, mustChange, mustHaveRow } from '../http/http-error.js';
import { restricted } from '../core/view-visibility.js';

/** @typedef {import('../core/types.js').DbRow} DbRow record as SQLite returns it */

/** Columns of a booking with the name of its project (empty if the project is gone). */
const LIST_SQL = `SELECT m.*, v.name AS variant_name, p.name AS product_name, pr.name AS project_name FROM product_moves m
  JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id
  LEFT JOIN projects pr ON pr.id = m.project_id`;

/** A booking as `Nur ansehen` sees it: no note, no project, no invoice. @param {DbRow} row @returns {DbRow} */
const moveForView = ({ note: _note, project_id: _id, project_name: _name, cost_own: _own, cost_elsewhere: _else, invoice_no: _no,
  from_reservation: _reserved, ...row }) => row;

/** Fields whose change makes a booking a new one for its cost. */
const COSTED = ['variant_id', 'kind', 'qty', 'date', 'project_id'];

/**
 * Store of the bookings.
 * @param {{ db: import('../core/types.js').Db, today: () => string }} deps
 */
export function createProductMoves({ db, today }) {
  /** The variant, which must belong to the product. @param {number} variantId @param {number|null} [productId] @returns {DbRow} */
  function variantOf(variantId, productId = null) {
    const v = mustExist(db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId), 'Variante nicht gefunden');
    if (productId !== null && v.product_id !== productId) throw new HttpError(404, 'Variante nicht gefunden');
    return v;
  }

  /** The booking or 404. @param {number} id @returns {DbRow} */
  const moveOf = (id) => mustExist(db.prepare('SELECT * FROM product_moves WHERE id = ?').get(id), 'Buchung nicht gefunden');

  /**
   * Bookings of a product, newest first.
   * @param {number} productId
   * @param {Parameters<typeof restricted>[0]} me
   * @returns {DbRow[]}
   */
  function list(productId, me) {
    mustExist(db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId), 'Produkt nicht gefunden');
    const rows = db.prepare(`${LIST_SQL} WHERE v.product_id = ? ORDER BY m.date DESC, m.id DESC`).all(productId);
    return restricted(me) ? rows.map(moveForView) : rows;
  }

  /** What was taken from the stock for a project; nothing for `Nur ansehen`. @param {number} projectId @param {Parameters<typeof restricted>[0]} me @returns {DbRow[]} */
  const ofProject = (projectId, me) => (restricted(me) ? [] : db.prepare(`${LIST_SQL} WHERE m.project_id = ? ORDER BY m.id`).all(projectId));

  /** Check the project of a booking. @param {number|null} projectId @returns {void} */
  const checkProject = (projectId) => { if (projectId) mustHaveRow(db, 'projects', projectId, 'Projekt nicht gefunden'); };

  /** A booking of a market is changed there, or stock and market drift apart. @param {DbRow} move @returns {void} */
  function notOfMarket(move) {
    const market = move.market_id ? db.prepare('SELECT name FROM markets WHERE id = ?').get(move.market_id) : null;
    if (market) throw new HttpError(409, `Diese Buchung gehört zum Markt „${market.name}“. Ändere sie dort`);
  }

  /** Keep the places in step with the stock after a booking. @param {unknown} variantId @returns {void} */
  const settle = (variantId) => settlePlaces(db, productStock(db), Number(variantId), today());

  /** New booking. @param {number} productId @param {Record<string, any>} body @returns {number} id */
  function add(productId, body) {
    const m = moveInput(body, today());
    variantOf(m.variant_id, productId);
    checkProject(m.project_id);
    productPlace(db, m.location_id);
    const columns = 'variant_id, kind, qty, date, project_id, note, created_at, unit_cost, location_id';
    const id = Number(db.prepare(`INSERT INTO product_moves (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(m.variant_id, m.kind, m.qty, m.date, m.project_id, m.note, nowIso(), m.unit_cost, m.location_id).lastInsertRowid);
    freezeCost(db, id);
    settle(m.variant_id);
    return id;
  }

  /** Change a booking; fields that are not sent stay. @param {number} id @param {Record<string, any>} body @returns {void} */
  function change(id, body) {
    const old = moveOf(id);
    notOfMarket(old);
    const m = moveInput({ ...old, unit_cost: old.kind === 'opening' ? old.unit_cost : null, ...body }, today());
    variantOf(m.variant_id, Number(variantOf(Number(old.variant_id)).product_id));
    if (m.project_id !== old.project_id) checkProject(m.project_id);
    if (m.location_id !== old.location_id) productPlace(db, m.location_id);
    const part = m.kind === 'opening' && m.variant_id === old.variant_id ? Number(old.product_part_id) : 0; // a part only for opening stock
    db.prepare('UPDATE product_moves SET variant_id = ?, product_part_id = ?, kind = ?, qty = ?, date = ?, project_id = ?, note = ?, location_id = ? WHERE id = ?')
      .run(m.variant_id, part, m.kind, m.qty, m.date, m.project_id, m.note, m.location_id, id);
    if (m.kind === 'opening') db.prepare('UPDATE product_moves SET unit_cost = ? WHERE id = ?').run(m.unit_cost, id);
    const now = moveOf(id);
    if (COSTED.some((column) => now[column] !== old[column])) freezeCost(db, id);
    settle(now.variant_id);
  }

  /** Delete a booking. @param {number} id @returns {void} */
  function remove(id) {
    notOfMarket(moveOf(id));
    mustChange(db.prepare('DELETE FROM product_moves WHERE id = ?').run(id), 'Buchung nicht gefunden');
  }

  /** Hand over a reservation: it becomes a sale with today's date. A second call is refused. @param {number} id @returns {void} */
  function handOver(id) {
    const move = moveOf(id);
    notOfMarket(move);
    if (move.kind !== 'reserved') throw new HttpError(409, 'Diese Buchung ist keine Reservierung mehr');
    db.prepare("UPDATE product_moves SET kind = 'sold', date = ? WHERE id = ?").run(today(), id);
    freezeCost(db, id);
    settle(db.prepare('SELECT variant_id FROM product_moves WHERE id = ?').get(id)?.variant_id);
  }

  return { list, ofProject, add, change, remove, handOver };
}
