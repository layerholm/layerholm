// What is left on a spool is worth: the remaining grams at the price per gram that the print costs use.
// The one place for this amount (spool card, sum of the stock).
import { pricePerGram } from '../printing/print-costs.js';
import { moneyHidden } from '../core/view-visibility.js';
import { round2 } from '../util/util.js';

/**
 * Residual value of a spool in euros. Visible where the price of the spool is visible: gone only without the area 'prices'. Without a price
 * or a known remainder there is no value (not 0 €).
 * @param {{ price?: number|null, weight_g?: number|null }} spool spool
 * @param {number|null} grams remaining grams (effRemaining), null = unknown
 * @param {import('../core/view-visibility.js').Reader} [me] reader
 * @returns {number|null}
 */
export function restValue(spool, grams, me) {
  if (moneyHidden(me) || grams === null || !(Number(spool.price) > 0)) return null;
  return round2(grams * pricePerGram(spool));
}
