// Dates that cannot be: a cost entry bought after tomorrow or with a warranty that ends before the purchase, a day still to come for something done, a return before the lending.
import { HttpError } from '../http/http-error.js';
import { latestDocumentDate, today } from '../util/util.js';
import { fieldLabel } from '../util/field-labels.js';

/** Days of spools, hotends, printers and dry boxes that have already happened when somebody enters them. */
const PAST_FIELDS = ['purchase_date', 'opened_at', 'emptied_at', 'dried_at', 'missing_at', 'unpacked_at', 'airtight_since', 'airtight_base', 'lent_at',
  'desiccant_at'];

/**
 * Refuse a day after today (time zone of the app) and a return before the lending. Only a changed value is checked, so old entries stay saveable.
 * @param {Record<string, any>} rec cleaned fields of the request
 * @param {Record<string, any>} [existing] the entry that is changed
 * @returns {void}
 * @throws {HttpError} 400 on a day in the future or a return before the lending
 */
export function checkPastDates(rec, existing = {}) {
  const future = PAST_FIELDS.find((key) => rec[key] && rec[key] !== existing[key] && rec[key] > today());
  if (future) throw new HttpError(400, `„${fieldLabel(future)}“ liegt in der Zukunft`);
  const back = rec.lent_until, lent = 'lent_at' in rec ? rec.lent_at : existing.lent_at;
  if (back && back !== existing.lent_until && lent && back < lent) throw new HttpError(400, '„Verliehen bis“ liegt vor dem Tag des Verleihens');
}

/**
 * Only a changed date is checked: an old entry outside the rule stays editable, the form sends every field back.
 * @param {Record<string, any>} rec cleaned fields of the request
 * @param {Record<string, any>} [existing] the entry that is changed
 * @returns {void}
 * @throws {HttpError} 400 on an impossible date
 */
export function checkExpenseDates(rec, existing = {}) {
  const all = { ...existing, ...rec };
  /** @param {string} key */
  const changed = (key) => key in rec && rec[key] !== existing[key];
  if (changed('date') && all.date > latestDocumentDate()) throw new HttpError(400, 'Das Datum liegt in der Zukunft');
  if ((changed('date') || changed('warranty_until')) && all.warranty_until && all.date && all.warranty_until < all.date) {
    throw new HttpError(400, '„Garantie bis“ liegt vor dem Kaufdatum');
  }
}
