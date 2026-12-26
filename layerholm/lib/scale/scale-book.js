// Book a weighed remainder onto a spool: the one place for every way of the scale (automatic booking, stock weighing, "book" in the
// scale log, "weigh with scale" in the AMS menu). Entry point: scaleBook. Needs the updateRecord of the app, so that the status rules apply.
import { countsAsOpened } from '../util/util.js';

/**
 * Store the weighed remainder. A new spool with clearly less than a full load counts as opened, as on the booking ways;
 * otherwise the purchase list would still count it as an untouched reserve.
 * @param {Function} updateRecord
 * @param {import('../core/types.js').DbRow} spool state before the measurement
 * @param {number} net weighed filament in grams
 * @returns {void}
 */
export function scaleBook(updateRecord, spool, net) {
  const opened = spool.status === 'new' && countsAsOpened(net, spool.weight_g);
  updateRecord('spools', spool.id, { remaining_g: net, ...(opened ? { status: 'opened' } : {}) });
}
