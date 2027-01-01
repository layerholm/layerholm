// /api/vat-prices: the bulk change of purchase prices that say nothing about VAT (lib/inventory/vat-bulk.js). Only while the feature is on;
// changing is for admins (lib/auth/auth.js), reading needs the area "prices".
import { HttpError } from '../http/http-error.js';
import { createVatBulk } from './vat-bulk.js';
import { vatConfig } from './vat-price.js';

/**
 * The route of the bulk change.
 * @param {{ db: import('../core/types.js').Db, transaction: <T>(fn: () => T) => T, reply: Function, readBody: Function }} core
 */
export function createVatRoutes({ db, transaction, reply, readBody }) {
  const bulk = createVatBulk({ db, transaction });
  /** GET = overview; POST preview, apply or undo. @param {{ req: any, res: any, method: string, action: string }} route */
  return async function vatRoutes({ req, res, method, action }) {
    if (!vatConfig(db).on) throw new HttpError(404, 'Nicht gefunden');
    if (method === 'GET' && !action) return reply(res, 200, bulk.overview());
    if (method !== 'POST') return false;
    if (action === 'undo') return reply(res, 200, bulk.undo());
    const body = await readBody(req);
    if (action === 'preview') return reply(res, 200, bulk.preview(body));
    return action === 'apply' ? reply(res, 200, bulk.apply(body)) : false;
  };
}
