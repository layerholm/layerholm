// Routes of the shopping list: list with price comparison, number of open entries, price history, shop links, check prices.
//   GET  /api/shopping · /api/shopping/count · /api/shopping/<id>/history
//   POST /api/shopping/<id>/find · /api/shopping/<id>/links · /api/shopping/check   DELETE /api/shopping/<id>/links/<link>
// Core part createPurchasingRoutes (lib/core/core.js); the logic lives in lib/inventory/purchasing.js. Creating, changing and deleting entries
// goes through the general table routes (TABLES.shopping).
// Why a separate file: lib/inventory/purchasing.js is already large at over 850 lines; this way the routes sit right next to it.
import { HISTORY_PACK_SQL } from './purchase-index.js';
import { errorText } from '../util/util.js';
import { mustExist } from '../http/http-error.js';

/**
 * What createPurchasingRoutes registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CorePurchaseRoutes
 * @property {(route: ApiRoute) => Promise<boolean>} shoppingRoutes /api/shopping/…
 */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * API routes of the shopping list.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPurchasingRoutes(core) {
  const { db, getRow, readBody, reply, listShopping, checkPrices, findShops, addLinks, removeLink, setLinkPack, checkPriceAlerts } = core;

  /**
   * Check prices (one or all), then price hints.
   * @param {JsonBody} body id (optional)
   * @returns {Promise<Record<string, any>[]>} shopping list afterwards
   */
  async function checkShoppingPrices(body) {
    await checkPrices({ id: body.id ? Number(body.id) : null });
    checkPriceAlerts().catch((e) => console.error('Preis-Hinweise:', errorText(e)));
    return listShopping();
  }
  /** /api/shopping/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function shoppingRoutes({ req, res, parts, method, action, sub, numericId: id }) {
    if (method === 'GET' && !action) return reply(res, 200, listShopping());
    // number on the "Purchasing" tab: only count instead of building the whole list including the price comparison
    if (method === 'GET' && action === 'count') return reply(res, 200, { open: db.prepare('SELECT COUNT(*) AS n FROM shopping WHERE COALESCE(wish, 0) = 0').get().n });
    if (method === 'GET' && id && sub === 'history') return reply(res, 200,
      mustExist(getRow('shopping', id), 'Nicht gefunden')
        && db.prepare(`SELECT link, date, ROUND(price / ${HISTORY_PACK_SQL}, 2) AS price, available FROM price_history WHERE shopping_id = ? ORDER BY date, link`).all(id));
    if (id && sub === 'find' && method === 'POST') return reply(res, 200, await findShops(id, await readBody(req)));
    if (id && sub === 'links' && method === 'POST') return reply(res, 201, addLinks(id, await readBody(req)));
    const [, , , linkPart] = parts;
    const linkId = /^\d+$/.test(linkPart || '') ? Number(linkPart) : null;
    if (id && sub === 'links' && method === 'DELETE' && linkId) return reply(res, 200, removeLink(id, linkId));
    if (id && sub === 'links' && method === 'PUT' && linkId) return reply(res, 200, setLinkPack(id, linkId, await readBody(req)));
    if (action === 'check' && method === 'POST') return reply(res, 200, await checkShoppingPrices(await readBody(req)));
    return false;
  }

  Object.assign(core, /** @satisfies {CorePurchaseRoutes} */ ({ shoppingRoutes }));
}
