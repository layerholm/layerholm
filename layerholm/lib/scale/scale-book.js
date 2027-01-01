// Book a weighed remainder onto a spool: the one place for every way of the scale (automatic booking, stock weighing, "book" in the
// scale log, "weigh with scale" in the AMS menu). Entry point: scaleBook. Needs the updateRecord of the app, so that the status rules apply.
import { countsAsOpened, DEFAULT_SPOOL_G } from '../util/util.js';
import { weighHeavierBy } from '../inventory/weigh-rules.js';
import { isOn } from '../core/features.js';

/** Grams the empty-spool value may differ from the one of the last weighing before the rest counts as not comparable */
const TARE_SAME_G = 5;

/**
 * Grams a weighing is above the last known remainder, if that deserves a question. Nothing is asked for a refill, for an unknown remainder or when the
 * empty-spool weight is not the one of the last weighing; the switch „tidy_hints“ turns the question off.
 * @param {{ db: import('../core/types.js').Db, getSettings: import('../core/types.js').GetSettingsFn }} x
 * @param {import('../core/types.js').DbRow} spool state before the measurement
 * @param {number} tare empty-spool weight used now
 * @param {number} net weighed filament in grams
 * @returns {number} 0 = plausible
 */
export function scaleHeavierBy({ db, getSettings }, spool, tare, net) {
  if (spool.refill || !isOn(getSettings(), 'tidy_hints')) return 0;
  const last = db.prepare('SELECT grams, net FROM scale_log WHERE spool_id = ? AND booked = 1 AND net > 0 ORDER BY id DESC LIMIT 1').get(spool.id);
  if (last && Math.abs(Number(last.grams) - Number(last.net) - tare) > TARE_SAME_G) return 0;
  return weighHeavierBy(spool.remaining_g, net, Number(spool.weight_g) || DEFAULT_SPOOL_G);
}

/**
 * Store the weighed remainder. A new spool with clearly less than a full load counts as opened, as on the booking ways;
 * otherwise the purchase list would still count it as an untouched reserve.
 * @param {Function} updateRecord
 * @param {import('../core/types.js').DbRow} spool state before the measurement
 * @param {number} net weighed filament in grams
 * @param {boolean} [marked] nobody was asked and the spool got much heavier: keep the old remainder for „undo“
 * @returns {void}
 */
export function scaleBook(updateRecord, spool, net, marked = false) {
  const opened = spool.status === 'new' && countsAsOpened(net, spool.weight_g);
  updateRecord('spools', spool.id, { remaining_g: net, ...(opened ? { status: 'opened' } : {}), heavier_from: marked ? spool.remaining_g : null });
}

/**
 * Adds to a row of the scale log what „Übernehmen“ would ask about: grams above the last known remainder.
 * @param {Parameters<typeof scaleHeavierBy>[0]} x
 * @param {import('../core/types.js').GetRowFn} getRow
 * @param {(spool: any) => number|null} tareOf
 * @returns {(row: any) => any}
 */
export const withHeavier = (x, getRow, tareOf) => (row) => {
  const spool = row.spool_id && !row.booked ? getRow('spools', row.spool_id) : null, tare = spool ? tareOf(spool) : null;
  return spool && tare !== null ? { ...row, more: scaleHeavierBy(x, spool, tare, Math.max(0, Math.round(row.grams - tare))) } : row;
};
