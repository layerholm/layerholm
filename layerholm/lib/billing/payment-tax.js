// VAT per payment of an invoice for the annual list (cash-basis principle). Entry point: invoiceTaxes; used by
// invoice-book.js. Payments of the invoice, refunds of its correction documents, the corrections and the dunning fees are walked
// through in the order they happened, so the tax of everything that is paid back fits the tax of what is left.
// The rule: on every day the VAT of an invoice is the VAT of the money that counts for the invoice. A dunning fee carries none.
// When money changes sides without flowing (into the fee by a credit note or a cancellation with kept fees; back into the invoice by
// a reversal) the walk notes a "shift": the tax it takes off or puts on that day.
// Credit notes carry their own rounded tax, so money that covers exactly what is left can be a cent off. From EVEN_FROM on that cent is evened out.
import { round2 } from '../util/util.js';
import { HALF_CENT } from './invoice-basics.js';

/** Sorts after every creation time: a correction without one (old data) counts after the payments of its day */
const NO_TIME_LAST = '~';
/** Events from this day on are evened out to the cent; the lists of the years before stay as they were */
const EVEN_FROM = '2027-01-01';
const NOTHING = { money: 0, untaxed: 0, tax: 0 };
/** Order of kinds of events at the same moment */
const FEE = -1, PAYMENT = 0, CORRECTION = 1, REFUND = 2;

/**
 * @typedef {{ id: number, date: string, created_at?: string|null }} Stamped
 * @typedef {Stamped & { invoice_id: number, amount: number, reversed_of?: number|null }} PaymentRow
 * @typedef {Stamped & { total: number, tax: number, voidsFees?: boolean }} CorrectionRow cancellation or credit note of the invoice;
 *   voidsFees: the cancellation that drops the dunning fees
 * @typedef {Stamped & { fee: number }} FeeRow dunning of the invoice
 * @typedef {{ date: string, tax: number, returned: boolean, rounding: boolean }} Shift VAT that changes without money on one day (negative: money turned into
 *   the dunning fee); returned: a fee payment was reversed whose money had meanwhile counted for the invoice; rounding: only the cent evened out
 * @typedef {{ date: string, at: string, rank: number }} When day, creation time and kind of an event
 * @typedef {{ total: number, tax: number }} Owed
 * @typedef {{ money: number, untaxed: number, tax: number }} Held money received so far, its part without VAT (dunning fee) and the VAT booked on it
 * @typedef {{ owed: Owed, held: Held, fees: number }} Walk state while walking through the events of an invoice
 */

/** Order of two texts by character codes (dates and times in the database format). @param {string} a @param {string} b @returns {number} */
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Order of two events: day, then creation time (what was really there first), then kind. @param {When} a @param {When} b @returns {number} */
const byWhen = (a, b) => byText(a.date, b.date) || byText(a.at, b.at) || a.rank - b.rank;

/** The later of some moments. @param {When[]} moments @returns {When} */
const latest = (moments) => moments.reduce((a, b) => (byWhen(a, b) < 0 ? b : a));

/**
 * When each refund counts. It can be dated back, but not behind what it pays back: its correction document, the money already
 * recorded for the invoice and, for a reversal, the reversed refund.
 * @param {PaymentRow[]} refunds oldest entry first
 * @param {Map<number, When>} documents correction ID → when
 * @param {{ id: number, when: When }[]} money payments of the invoice
 * @returns {{ id: number, when: When, payment: PaymentRow }[]}
 */
function refundEvents(refunds, documents, money) {
  const known = new Map();
  return refunds.map((p) => {
    const before = money.filter((m) => m.id < p.id).map((m) => m.when);
    const bounds = [documents.get(p.invoice_id), known.get(p.reversed_of), ...before].flatMap((w) => (w ? [w] : []));
    const when = latest([{ date: p.date, at: p.created_at || '', rank: REFUND }, ...bounds.map((w) => ({ ...w, rank: REFUND }))]);
    known.set(p.id, when);
    return { id: p.id, when, payment: p };
  });
}

/**
 * Payments, corrections, refunds and dunning fees in the order they happened: by day, on the same day by creation time. Same second or
 * no time: the money first, because the usual way is to be paid and to correct afterwards.
 * @param {number} invoiceId
 * @param {PaymentRow[]} payments of the invoice and of its correction documents
 * @param {CorrectionRow[]} corrections
 * @param {FeeRow[]} fees
 * @returns {{ id: number, when: When, payment?: PaymentRow, correction?: CorrectionRow, fee?: number }[]}
 */
function timeline(invoiceId, payments, corrections, fees) {
  const sorted = [...payments].sort((a, b) => a.id - b.id);
  const money = sorted.filter((p) => p.invoice_id === invoiceId).map((p) => ({ id: p.id, when: { date: p.date, at: p.created_at || '', rank: PAYMENT }, payment: p }));
  const noted = corrections.map((c) => ({ id: c.id, when: { date: c.date, at: c.created_at || NO_TIME_LAST, rank: CORRECTION }, correction: c }));
  const refunds = refundEvents(sorted.filter((p) => p.invoice_id !== invoiceId), new Map(noted.map((n) => [n.id, n.when])), money);
  const dunned = fees.map((f) => ({ id: f.id, when: { date: f.date, at: f.created_at || '', rank: FEE }, fee: Number(f.fee) || 0 }));
  return [...money, ...noted, ...refunds, ...dunned].sort((a, b) => byWhen(a.when, b.when) || a.id - b.id);
}

/**
 * What the invoice still asks for after a correction. Nothing left: no tax left either (cancellation amounts split anew can be a cent off).
 * @param {Owed} owed
 * @param {CorrectionRow} correction
 * @returns {Owed}
 */
function lessCorrection(owed, correction) {
  const total = round2(owed.total - (Number(correction.total) || 0));
  return total <= HALF_CENT ? { total: 0, tax: 0 } : { total, tax: round2(owed.tax - (Number(correction.tax) || 0)) };
}

/**
 * Money received for the invoice: it fills up what is owed; anything beyond that (dunning fee) contains no VAT. The payment that
 * completes the amount gets the rest of the tax, so partial payments add up to exactly the tax.
 * @param {Held} held
 * @param {Owed} owed
 * @param {number} amount
 * @returns {Held} change
 */
function received(held, owed, amount) {
  const part = Math.max(0, Math.min(amount, round2(owed.total - held.money)));
  const completes = part > 0 && held.money + part >= owed.total - HALF_CENT;
  const tax = part <= 0 ? 0 : completes ? round2(owed.tax - held.tax) : round2(part * owed.tax / owed.total);
  return { money: amount, untaxed: round2(amount - part), tax };
}

/**
 * VAT that stays booked when the money with VAT drops from `taxed` to `left`. Money above what is owed gives back its share of the
 * tax above the owed tax, so that at the owed amount exactly the owed tax remains.
 * @param {number} tax booked so far
 * @param {Owed} owed
 * @param {number} taxed
 * @param {number} left
 * @returns {number}
 */
function taxKept(tax, owed, taxed, left) {
  if (left <= HALF_CENT) return 0;
  if (taxed > owed.total + HALF_CENT && left >= owed.total - HALF_CENT) return round2(owed.tax + (tax - owed.tax) * (left - owed.total) / (taxed - owed.total));
  return round2(tax * left / taxed);
}

/**
 * Money paid back: it takes the money with VAT first; what goes beyond that (a dunning fee dropped on cancellation) had no VAT.
 * Once everything is paid back, no VAT remains.
 * @param {Held} held
 * @param {Owed} owed
 * @param {number} amount
 * @returns {Held} change
 */
function refunded(held, owed, amount) {
  const taxed = Math.max(0, round2(held.money - held.untaxed));
  const taken = Math.min(amount, taxed);
  const kept = held.money - amount <= HALF_CENT ? 0 : taxKept(held.tax, owed, taxed, round2(taxed - taken));
  return { money: -amount, untaxed: round2(taken - amount), tax: round2(kept - held.tax) };
}

/**
 * A reversal entry takes back exactly what the original booked. Exception: the other money still covers the invoice (a dunning fee
 * turned into invoice money), then the invoice keeps its tax and the reversal takes back only what is above it.
 * @param {Held} held
 * @param {Owed} owed
 * @param {Held} original change of the reversed entry
 * @returns {Held} change
 */
function reversed(held, owed, original) {
  const covered = held.money - original.money >= owed.total - HALF_CENT && original.money > 0 && owed.total > 0;
  const tax = covered ? Math.max(-original.tax, Math.min(0, round2(owed.tax - held.tax))) : -original.tax;
  return { money: -original.money, untaxed: -original.untaxed, tax };
}

/**
 * VAT of `taxed` money of the invoice: up to what is owed in the proportion of the owed amount, money above it (credit balance) at
 * the rate of the invoice.
 * @param {Owed} invoice
 * @param {Owed} owed
 * @param {number} taxed
 * @returns {number}
 */
function taxFor(invoice, owed, taxed) {
  if (taxed <= HALF_CENT) return 0;
  if (taxed > owed.total + HALF_CENT) return round2(owed.tax + (taxed - owed.total) * invoice.tax / invoice.total);
  return taxed >= owed.total - HALF_CENT ? owed.tax : round2(taxed * owed.tax / owed.total);
}

/**
 * Puts the money on the right side after an event. Money without VAT can only be what is above the owed amount, and of that at
 * least the open dunning fee. If that moves money from one side to the other, the tax follows.
 * @param {Owed} invoice
 * @param {Walk} w
 * @returns {number} VAT change
 */
function settle(invoice, w) {
  const { held, owed } = w;
  const over = Math.max(0, round2(held.money - owed.total));
  const untaxed = round2(Math.min(over, Math.max(held.untaxed, Math.min(w.fees, over))));
  if (Math.abs(untaxed - held.untaxed) <= HALF_CENT) return 0;
  const tax = taxFor(invoice, owed, round2(held.money - untaxed));
  w.held = { ...held, untaxed, tax };
  return round2(tax - held.tax);
}

/**
 * Book one payment or refund into the state.
 * @param {Walk} w
 * @param {PaymentRow} p
 * @param {boolean} refund
 * @param {Map<number, Held>} changes what each entry booked so far
 * @returns {number} VAT change of the entry
 */
function book(w, p, refund, changes) {
  const original = p.reversed_of == null ? null : changes.get(p.reversed_of) || NOTHING;
  const change = original ? reversed(w.held, w.owed, original) : (refund ? refunded : received)(w.held, w.owed, Math.abs(p.amount));
  changes.set(p.id, change);
  w.held = { money: round2(w.held.money + change.money), untaxed: round2(w.held.untaxed + change.untaxed), tax: round2(w.held.tax + change.tax) };
  return change.tax;
}

/** Add the shift of one event to its day. @param {Map<string, Shift>} days @param {Shift} shift */
function note(days, shift) {
  const day = days.get(shift.date);
  days.set(shift.date, day ? { date: shift.date, tax: round2(day.tax + shift.tax), returned: day.returned || shift.returned,
    rounding: day.rounding && shift.rounding } : shift);
}

/**
 * The cent the VAT is off: the money with VAT covers exactly what is owed but carries another tax, or there is none and tax is left.
 * @param {Walk} w
 * @param {string} date of the event
 * @returns {number} VAT change
 */
function roundingRest(w, date) {
  if (date < EVEN_FROM) return 0;
  const taxed = round2(w.held.money - w.held.untaxed);
  if (Math.abs(taxed) <= HALF_CENT) return -w.held.tax || 0;
  return Math.abs(taxed - w.owed.total) <= HALF_CENT ? round2(w.owed.tax - w.held.tax) : 0;
}

/**
 * Even out the cent after an event: a payment takes it itself (so a reversal takes it back with it), else it is a shift of the day.
 * @param {{ w: Walk, taxes: Map<number, number>, changes: Map<number, Held>, days: Map<string, Shift> }} state of the walk
 * @param {string} date
 * @param {PaymentRow|undefined} p payment or refund of the event
 * @param {boolean} refund
 */
function evenOut({ w, taxes, changes, days }, date, p, refund) {
  const tax = roundingRest(w, date);
  if (!tax) return;
  w.held = { ...w.held, tax: round2(w.held.tax + tax) };
  if (!p) { note(days, { date, tax, returned: false, rounding: true }); return; }
  const change = /** @type {Held} */ (changes.get(p.id));
  changes.set(p.id, { ...change, tax: round2(change.tax + tax) });
  taxes.set(p.id, round2(Number(taxes.get(p.id)) + (refund ? -tax : tax)));
}

/**
 * VAT of every payment of an invoice and every refund of its correction documents (positive for a refund: the annual list
 * subtracts it), and the shifts between invoice and dunning fee. See reversed() for reversal entries.
 * @param {{ total: number, tax: number }} d frozen data of the invoice
 * @param {number} invoiceId
 * @param {PaymentRow[]} payments of the invoice and of its correction documents (invoice_id tells them apart)
 * @param {CorrectionRow[]} corrections of the invoice
 * @param {FeeRow[]} [fees] dunnings of the invoice
 * @returns {{ taxes: Map<number, number>, shifts: Shift[] }} taxes: payment ID → tax
 */
export function invoiceTaxes(d, invoiceId, payments, corrections, fees = []) {
  const taxes = new Map(), changes = new Map(), days = new Map();
  /** @type {Walk} */
  const w = { owed: { total: d.total, tax: d.tax }, held: NOTHING, fees: 0 };
  for (const { when, payment: p, correction, fee = 0 } of timeline(invoiceId, payments, corrections, fees)) {
    w.fees = correction && correction.voidsFees ? 0 : round2(w.fees + fee);
    if (correction) w.owed = lessCorrection(w.owed, correction);
    const refund = !!p && p.invoice_id !== invoiceId;
    if (p) {
      const tax = book(w, p, refund, changes);
      taxes.set(p.id, refund ? -tax : tax);
    }
    const returned = w.held.untaxed < -HALF_CENT;
    const shift = settle(d, w);
    if (shift) note(days, { date: when.date, tax: shift, returned, rounding: false });
    evenOut({ w, taxes, changes, days }, when.date, p, refund);
  }
  return { taxes, shifts: [...days.values()].filter((s) => s.tax) };
}
