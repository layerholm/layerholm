// The one place that says which price of a project counts: the agreed one. The calculation is only a suggestion while nothing is agreed.
// Used by the quote, the invoice, the board, the customer overview and the guest of the request. The browser twin is projectAgreedPrice (public/projects.js).

import { parseAmount } from '../util/util.js';

/**
 * The price agreed for a project, null while nothing is agreed. 0 counts as nothing agreed: an empty field is stored as 0, and no document
 * can be made over 0 €.
 * @param {{ price_agreed?: number|string|null }} project
 * @returns {number|null}
 */
export function agreedPrice(project) {
  const price = Number(project.price_agreed);
  return price > 0 ? price : null;
}

/**
 * Amount and calculation a quote uses. An agreed price wins over the sum the browser sends; tax rate, pieces, channel and packaging of the
 * open window stay.
 * @param {{ price_agreed?: number|string|null }} project
 * @param {Record<string, any>} body calculation of the open project window { total, qty, vat, channel, packaging }
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {{ total: number, calc: Record<string, any> }}
 * @throws {Error} HttpError 400 without any price
 */
export function offerBasis(project, body, HttpError) {
  const agreed = agreedPrice(project);
  if (agreed !== null) return { total: agreed, calc: { ...body, total: undefined } }; // without its sum: no VAT is taken out of the agreed price
  const total = parseAmount(body.total ?? ''); // API: '1.234' = 1234 €, '19,5' % as everywhere; previously '1.234' was read as 1.234 € (F9c-05)
  if (!(total > 0)) throw new HttpError(400, 'Erst einen Preis festlegen (Kalkulation oder „Vereinbarter Preis“)');
  return { total, calc: body };
}
