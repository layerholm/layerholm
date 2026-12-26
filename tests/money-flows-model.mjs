// Independent bookkeeping for tests/money-flows-test.mjs: the rules of invoices, payments and reminders written from scratch, in whole cents.
// Nothing here imports app code, so a wrong rule in the app and a wrong rule here would have to be wrong in the same way.

/** Cents from a number of euros. @param {number} euros @returns {number} */
export const cents = (euros) => Math.round(Number(euros) * 100);
/** Euros from cents. @param {number} c @returns {number} */
export const euros = (c) => c / 100;
/** '1.234,50' as the app writes amounts in CSV and texts (no thousands dot). @param {number} c @returns {string} */
export const euroText = (c) => (c / 100).toFixed(2).replace('.', ',');

/**
 * Net of a gross amount in cents: gross / (1 + rate), half up, with integer arithmetic (rate in hundredths of a percent).
 * @param {number} gross cents
 * @param {number} rate percent, 0 = no tax
 * @returns {number}
 */
export function netOfGross(gross, rate) {
  if (!rate) return gross;
  const scaled = 10000 + Math.round(rate * 100);
  return Math.floor((gross * 20000 + scaled) / (2 * scaled));
}

/** Random numbers with a fixed seed (mulberry32). @param {number} seed @returns {() => number} 0 ≤ x < 1 */
export function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @typedef {{ id: number, date: string, amount: number, doc: number, reversedOf: number|null, at: number }} Pay amount in cents
 * @typedef {{ id: number, no: string, type: string, total: number, net: number, tax: number, date: string, prepaid?: boolean }} Doc amounts in cents
 * @typedef {{ level: number, fee: number, date: string }} Dunning fee in cents
 * @typedef {{ inv: Doc & { due: string }, rate: number, corrections: Doc[], cancelled: boolean, keepFees: boolean, pays: Pay[], dunnings: Dunning[],
 *   retained: number, kind: string, test: boolean, project: number }} Ledger one invoice with everything that happened to it
 */

/** Sum of a field. @param {Array<any>} list @param {string} field @returns {number} */
export const sumOf = (list, field) => list.reduce((sum, x) => sum + x[field], 0);

/** Money booked on one document. @param {Ledger} l @param {number} docId @returns {number} */
export const paidOnDoc = (l, docId) => sumOf(l.pays.filter((p) => p.doc === docId), 'amount');

/**
 * Where an invoice stands: open = total − credit notes − cancellation − payments + refunds. Money above that first covers the dunning fees.
 * @param {Ledger} l
 * @param {string} today
 * @returns {{ due: number, paid: number, refunded: number, open: number, fees: number, feesOpen: number, refundDue: number, status: string }}
 */
export function stateOf(l, today) {
  const due = l.inv.total - sumOf(l.corrections, 'total');
  const paid = paidOnDoc(l, l.inv.id);
  const refunded = l.corrections.reduce((sum, c) => sum + paidOnDoc(l, c.id), 0);
  const open = due - paid + refunded;
  const fees = l.cancelled && !l.keepFees ? 0 : sumOf(l.dunnings, 'fee');
  const feesPaid = Math.min(fees, Math.max(0, -open));
  const refundDue = Math.max(0, -open) - feesPaid;
  return { due, paid, refunded, open: Math.max(0, open), fees, feesOpen: fees - feesPaid, refundDue, status: statusOf(l, today, open, refundDue, paid) };
}

/** Status word of an invoice. @param {Ledger} l @param {string} today @param {number} open @param {number} refundDue @param {number} paid @returns {string} */
function statusOf(l, today, open, refundDue, paid) {
  if (refundDue > 0) return 'refund_due';
  if (open <= 0) return l.cancelled ? 'cancelled' : 'paid';
  if (l.inv.due < today) return 'overdue';
  return paid > 0 ? 'partly_paid' : 'open';
}

/**
 * VAT that must be booked in the annual list for all money of one invoice together: the money that stays, without the part that paid a
 * dunning fee, carries the tax of the invoice (up to the owed amount in its own proportion, money above it at the invoice rate).
 * @param {Ledger} l
 * @returns {number} cents, unrounded
 */
export function taxOfKeptMoney(l) {
  const s = stateOf(l, '9999-12-31');
  const kept = s.paid - s.refunded;
  const owed = Math.max(0, s.due);
  const owedTax = owed <= 0 ? 0 : l.inv.tax - l.corrections.reduce((sum, c) => sum + c.tax, 0);
  const feeMoney = Math.min(s.fees, Math.max(0, kept - owed));
  const taxed = kept - feeMoney;
  if (taxed <= 0) return 0;
  if (taxed >= owed) return owedTax + ((taxed - owed) * l.inv.tax) / l.inv.total;
  return (taxed * owedTax) / owed;
}
