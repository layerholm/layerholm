// Own order of the storage locations (column position), set in Settings by hand. Without it (every position empty) the list is by name;
// „Nach Name sortieren“ empties the positions again. Positions are compared only among places with the same parent.
import { HttpError } from '../http/http-error.js';
import { TABLES } from '../db/tables.js';

/** Gap between two positions */
const POSITION_GAP = 10;

/**
 * Store the order in one transaction. Places deleted meanwhile are ignored; places created meanwhile (not in the list) stay behind it.
 * @param {{ db: import('../core/types.js').Db, transaction: <T>(action: () => T) => T }} deps
 * @param {unknown} ids location ids in the wanted order
 * @returns {{ ok: true }}
 * @throws {HttpError} 400 without a list of numbers
 */
function saveLocationOrder({ db, transaction }, ids) {
  if (!Array.isArray(ids) || !ids.every((id) => Number.isSafeInteger(id))) throw new HttpError(400, 'Die Liste der Lagerorte fehlt');
  return transaction(() => {
    const known = db.prepare(`SELECT id FROM locations ORDER BY ${TABLES.locations.order}`).all().map((r) => Number(r.id));
    const wanted = [...new Set(ids)].filter((id) => known.includes(id)), listed = new Set(wanted);
    const update = db.prepare('UPDATE locations SET position = ? WHERE id = ?');
    [...wanted, ...known.filter((id) => !listed.has(id))].forEach((id, i) => update.run((i + 1) * POSITION_GAP, id));
    return { ok: true };
  });
}

/** Back to the list by name. @param {import('../core/types.js').Db} db @returns {{ ok: true }} */
function dropLocationOrder(db) {
  db.prepare('UPDATE locations SET position = NULL').run();
  return { ok: true };
}

/**
 * Route POST locations/order { ids } or { by_name: true }: same rights as editing a location (lib/auth/auth.js checks the method and the first
 * path part).
 * @param {{ db: import('../core/types.js').Db, transaction: <T>(action: () => T) => T, send: import('../core/types.js').SendFn,
 *   readBody: import('../core/types.js').ReadBodyFn }} deps
 * @returns {(req: import('../core/types.js').AppRequest, res: import('node:http').ServerResponse) => Promise<void>}
 */
export const locationOrderRoute = ({ db, transaction, send, readBody }) => async (req, res) => {
  const body = await readBody(req);
  send(res, 200, body.by_name === true ? dropLocationOrder(db) : saveLocationOrder({ db, transaction }, body.ids));
};
