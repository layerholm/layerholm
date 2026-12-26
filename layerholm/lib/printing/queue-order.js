// Queue order: priority per entry (0 normal, 1 high, 2 urgent) and moving an entry up or down inside its priority group.
// Sorting rule: open entries by priority (highest first), then position, then id. Entries without a position sort by their id.
// Feature switch: queue_order. Stored in planned_prints.priority and planned_prints.position (both added columns, safe to leave in place).

import { allOrNothing } from '../db/all-or-nothing.js';

/** Priority values: 0 normal, 1 high, 2 urgent */
export const PRIORITY_MAX = 2;

/** SQL order for the queue list (open entries last in list stays as before: done entries after open ones). */
export const QUEUE_ORDER_SQL = 'done, priority DESC, COALESCE(position, id), id';
/** SQL order without the feature: plain creation order */
export const QUEUE_PLAIN_SQL = 'done, id';

/**
 * Priority from a request value.
 * @param {unknown} value number 0..2
 * @returns {number|null} null = invalid
 */
export function priorityOf(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= PRIORITY_MAX ? n : null;
}

/**
 * Open entries in list order.
 * @param {import('../core/types.js').Db} db
 * @returns {Array<{ id: number, priority: number }>}
 */
function openOrder(db) {
  return /** @type {any[]} */ (db.prepare(`SELECT id, priority FROM planned_prints WHERE COALESCE(done, 0) = 0 ORDER BY ${QUEUE_ORDER_SQL}`).all())
    .map((r) => ({ id: Number(r.id), priority: Number(r.priority) || 0 }));
}

/**
 * Write positions 1..n in the given order.
 * @param {import('../core/types.js').Db} db
 * @param {number[]} ids
 * @returns {void}
 */
function renumber(db, ids) {
  const set = db.prepare('UPDATE planned_prints SET position = ? WHERE id = ?');
  allOrNothing(db, () => ids.forEach((id, i) => set.run(i + 1, id))); // also inside the step of a save (updatePlanned)
}

/**
 * Queue order functions (priority and moving).
 * @param {{ db: import('../core/types.js').Db, HttpError: any, functionAn: (key: string) => boolean }} deps
 * @returns {{ setPriority: (id: number, value: unknown) => { ok: boolean }, move: (id: number, direction: unknown) => { ok: boolean, moved: boolean } }}
 */
export function createQueueOrder(deps) {
  const { db, HttpError, functionAn } = deps;
  /** Fail unless the feature is on. @returns {void} */
  const needOn = () => { if (!functionAn('queue_order')) throw new HttpError(403, 'Priorität und Reihenfolge sind unter Einstellungen › Funktionen ausgeschaltet'); };
  /** Open entry or 404. @param {number} id @returns {Record<string, any>} */
  const openEntry = (id) => {
    const row = /** @type {any} */ (db.prepare('SELECT id, priority, done FROM planned_prints WHERE id = ?').get(id));
    if (!row) throw new HttpError(404, 'Eintrag nicht gefunden');
    if (row.done) throw new HttpError(400, 'Erledigte Einträge lassen sich nicht umsortieren');
    return row;
  };
  /**
   * Set the priority; the entry goes to the end of its new priority group.
   * @param {number} id
   * @param {unknown} value
   * @returns {{ ok: boolean }}
   */
  function setPriority(id, value) {
    needOn();
    const priority = priorityOf(value);
    if (priority === null) throw new HttpError(400, 'Priorität: 0 (normal), 1 (hoch) oder 2 (eilig)');
    const row = openEntry(id);
    if (Number(row.priority) === priority) return { ok: true };
    db.prepare('UPDATE planned_prints SET priority = ? WHERE id = ?').run(priority, id);
    const last = /** @type {any} */ (db.prepare('SELECT MAX(COALESCE(position, id)) AS m FROM planned_prints WHERE COALESCE(done, 0) = 0').get());
    db.prepare('UPDATE planned_prints SET position = ? WHERE id = ?').run(Number(last.m || 0) + 1, id);
    renumber(db, openOrder(db).map((r) => r.id));
    return { ok: true };
  }
  /**
   * Move an entry one place up or down inside its priority group.
   * @param {number} id
   * @param {unknown} direction 'up' or 'down'
   * @returns {{ ok: boolean, moved: boolean }} moved false = already first or last in the group
   */
  function move(id, direction) {
    needOn();
    if (direction !== 'up' && direction !== 'down') throw new HttpError(400, 'Richtung: up oder down');
    const row = openEntry(id);
    const order = openOrder(db);
    const at = order.findIndex((r) => r.id === id);
    const next = at + (direction === 'up' ? -1 : 1);
    if (!order[next] || order[next].priority !== Number(row.priority)) return { ok: true, moved: false };
    [order[at], order[next]] = [order[next], order[at]];
    renumber(db, order.map((r) => r.id));
    return { ok: true, moved: true };
  }
  return { setPriority, move };
}
