// Dunning fees (lib/billing/dunning.js): how much may be added per reminder? Pure calculation functions, no database.
// Rules (as of 2026, no legal advice – the app supports you, you must check them yourself):
//   - The first level (payment reminder, or the reminder that first establishes default) is always free of charge.
//   - Private customer and club: actual costs only (postage, paper), all fees of one invoice together at most 5 €.
//   - Company, authority: flat rate under § 288 Abs. 5 BGB once per invoice, at most 40 € (setting dun_flat_fee,
//     can only be lowered); no further fees after that.
// The customer kind is a fixed field on the customer (customers.customer_type, selectable in the customer dialog, default 'private'). It is
// not guessed from name, contact person or 'Ihr Zeichen'.
import { round2, parseAmount } from '../util/util.js';
import { frozenField, frozenWord, euroText } from './invoice-basics.js';

/** Maximum total of all fees per invoice for private customers and clubs (actual costs only) */
export const MAX_PRIVATE_TOTAL = 5;
/** Flat rate under § 288 Abs. 5 BGB: at most 40 € per invoice */
export const MAX_FLAT_RATE = 40;
/** Customer kinds on the customer (order = selection in the customer dialog) */
export const CUSTOMER_KINDS = ['private', 'company', 'club', 'authority'];
/** Customer kinds with a flat rate under § 288 Abs. 5 BGB */
const WITH_FLAT_RATE = ['company', 'authority'];

// Only for the one-time prefill: legal forms in fixed spelling (otherwise 'KG' would also match '5 kg'), club words,
// routing ID ('Leitweg-ID': coarse address 2–12 digits, optional fine address, check digits 2 digits, e.g. 04011000-1234512345-06).
// The form alone is not enough (otherwise 'Ihr Zeichen' 12-34 would be an authority); the check digits must also be correct.

/**
 * Customer kind of an invoice or customer: only customer_type counts (old documents: 'kundenart' via frozenField); missing or unknown → private.
 * @param {{ customer_type?: string|null }|null|undefined} to Invoice recipient or customer row
 * @returns {'private'|'company'|'club'|'authority'}
 */
export function customerKindFrom(to) {
  // issued documents keep their own data: a receipt written before E1b3 carries the German word in its field customer_type (read through frozenField)
  const kind = to && frozenWord('customer_type', frozenField(to, 'customer_type'));
  return kind && CUSTOMER_KINDS.includes(String(kind)) ? /** @type {any} */ (kind) : 'private';
}

/** Name of the customer kind for notices. @type {(kind: string) => string} */
export const customerKindName = (kind) => ({ private: 'Privatkunde', company: 'Firma', club: 'Verein', authority: 'Behörde' })[kind] || 'Privatkunde';

/**
 * Flat rate from the settings: number between 0 and 40 €, 40 € if not given.
 * @param {unknown} value stored value (dun_flat_fee)
 * @returns {number}
 */
export function flatRateOut(value) {
  if (value === undefined || value === null || value === '') return MAX_FLAT_RATE;
  const n = parseAmount(value); // '1.000' = 1000 € as with all amounts; previously the check read the thousands dot as a comma (F9b-04)
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_FLAT_RATE, n)) : MAX_FLAT_RATE;
}

/**
 * Frame for the fee of a dunning level: suggestion and maximum amount.
 * @param {object} frame
 * @param {string} frame.kind Customer kind from customerKindFrom
 * @param {number} frame.level Dunning level 1–3
 * @param {number} frame.earlier Sum of the fees of earlier reminders for this invoice
 * @param {number[]} frame.fees Configured fees per level (private customers and clubs)
 * @param {number} frame.flatFee Configured flat rate (company/authority)
 * @returns {{ suggestion: number, max: number, reason: string }}
 */
export function feeFrame({ kind, level, earlier, fees, flatFee }) {
  if (level <= 1) return { suggestion: 0, max: 0, reason: 'Die erste Stufe ist gebührenfrei' };
  const so = Math.max(0, Number(earlier) || 0);
  if (!WITH_FLAT_RATE.includes(kind)) {
    const max = round2(Math.max(0, MAX_PRIVATE_TOTAL - so));
    return { suggestion: Math.min(round2(Number(fees[level - 1]) || 0), max), max,
      reason: `Bei ${kind === 'club' ? 'Vereinen' : 'Privatkunden'} zählen nur die tatsächlichen Kosten.` };
  }
  if (so > 0) return { suggestion: 0, max: 0, reason: 'Die Pauschale ist für diese Rechnung schon berechnet' };
  const max = round2(flatRateOut(flatFee));
  const most = Number.isInteger(max) ? max : euroText(max);
  return { suggestion: max, max, reason: `${customerKindName(kind)}: Pauschale nach § 288 Abs. 5 BGB einmal je Rechnung, höchstens ${most} €` };
}
