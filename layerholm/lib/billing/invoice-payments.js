// Payments and status of documents (lib/billing/invoice.js): money received for invoices, refunds for cancellation and
// credit note, counter-entries instead of deletion (GoBD) and the resulting status (open, paid, overdue, refund).
import { round2, parseAmount, isPlausibleDate, dateProblem, germanDay, formatEuro } from '../util/util.js';
import { HALF_CENT, METHODS, DUPLICATE_SECONDS } from './invoice-basics.js';
import { mustExist } from '../http/http-error.js';
import { trackProject } from './test-data.js';
import { cutText } from '../../shared/cut-text.js';

/** Project counts as paid: 'refund open' means the customer has paid more than enough (audit run 9, F9c-04) */
const COUNTS_AS_PAID = new Set(['paid', 'refund_due']);
/** The columns of invoices that status() reads. A query that hands rows to status() selects at least these. */
export const STATUS_COLUMNS = ['id', 'type', 'total', 'cancelled_by', 'keep_fees', 'due_date'];

/**
 * A row without one of these columns would read as "not cancelled" or "the fees lapse" and show money that is not owed: refuse it.
 * @param {Record<string, any>} r
 * @returns {Record<string, any>} the row
 */
function requireStatusColumns(r) {
  const missing = STATUS_COLUMNS.filter((column) => r[column] === undefined);
  if (missing.length) throw new Error(`Invoice status needs the columns ${missing.join(', ')}`);
  return r;
}

const CANCELLED_NOTHING_DUE = 'Die Rechnung ist storniert, es ist nichts mehr zu zahlen (Erstattung über den Stornobeleg)';
const PAID_NOTHING_DUE = 'Die Rechnung ist schon bezahlt, es ist nichts mehr offen. Zu viel gezahltes Geld zahlst du zurück oder vermerkst es außerhalb der App';

/** More than is open: what to do instead. @param {number} claim @param {string} feeHint @returns {string} */
const overClaimText = (claim, feeHint) => `Offen sind nur noch ${formatEuro(claim)}${feeHint}. Buch diesen Betrag. `
  + 'Den Rest zahlst du zurück oder vermerkst ihn außerhalb der App';

const MAX_PAYMENT = 1e6;
const MAX_PAYMENT_NOTE_CHARS = 200;
const MAX_REVERSAL_REASON_CHARS = 150;

/**
 * @typedef {object} NumberCards Payments per document, corrections per invoice, dunning fees per invoice
 * @property {Map<number, number>} paid
 * @property {Map<number, any[]>} credits
 * @property {Map<number, number>} fees
 */

/**
 * A project that was handed over after its wish was picked up closes as soon as it is paid (f12d3-6): the pickup left it open because the invoice was open.
 * Does nothing while the project is not paid.
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @returns {void}
 */
export function closeProject(db, projectId) {
  db.prepare(`UPDATE projects SET closed = 1 WHERE id = ? AND closed = 0 AND paid = 1 AND stage = 'delivered'
    AND EXISTS (SELECT 1 FROM wishes w WHERE w.project_id = projects.id AND w.status = 'collected')`).run(projectId);
}

/**
 * "paid" on the project of an invoice (only while the invoice is the current one), then close it if it was only waiting for the payment.
 * @param {import('../core/types.js').Db} db
 * @param {any} main invoice
 * @param {boolean} paid
 * @returns {void}
 */
export function setProjectPaid(db, main, paid) {
  db.prepare('UPDATE projects SET paid = ? WHERE id = ? AND invoice_no = ?').run(paid ? 1 : 0, main.project_id, main.no);
  closeProject(db, main.project_id);
}

/**
 * Status of a document as the page shows it. A correction document also says what can still be refunded on it (the limit of checkRefundAmount):
 * the page prefills the refund with it.
 * @param {any} inv document
 * @param {{ getInv: (id: number) => any, status: (inv: any) => any, paidOn: (id: number) => number }} deps
 * @returns {any}
 */
function documentState(inv, { getInv, status, paidOn }) {
  const state = status(inv);
  if (inv.type === 'invoice' || !inv.ref_id) return state;
  const main = getInv(inv.ref_id);
  const due = status(main).refund_due;
  const full = inv.type === 'cancellation' && Number(main.cancelled_by) === Number(inv.id);
  return { ...state, refund_due: full ? due : Math.max(0, Math.min(due, round2(inv.total - paidOn(inv.id)))) };
}

/**
 * Payments and status.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {import('../core/types.js').HttpErrorClass} ctx.HttpError
 * @param {import('../core/types.js').TodayFn} ctx.today
 * @param {(fn: Function) => any} ctx.transaction Payment + 'paid' on the project together
 * @param {(id: number) => any} ctx.getInv Read document
 * @returns {Record<string, any>} loadMaps, status, addPayment, reversePayment, payments
 */
export function createPayments({ db, HttpError, today, transaction, getInv }) {
  /**
   * Returns payments per document and corrections per invoice – load them once in bulk for lists (instead of queries per row)
   * @returns {NumberCards} payments per document and corrections per invoice – load them once in bulk for lists (instead of queries per row)
   */
  function loadMaps() {
    const paid = new Map(db.prepare('SELECT invoice_id, SUM(amount) AS t FROM payments GROUP BY invoice_id').all().map((r) => [r.invoice_id, round2(r.t)]));
    const credits = new Map();
    for (const c of db.prepare('SELECT id, ref_id, total FROM invoices WHERE ref_id IS NOT NULL').all()) {
      if (!credits.has(c.ref_id)) credits.set(c.ref_id, []);
      credits.get(c.ref_id).push(c);
    }
    return { paid, credits, fees: dunningFees() };
  }
  /**
   * Dunning fees per invoice (the table dunnings only exists once dunning has been used).
   * @param {number} [invoiceId] only this invoice
   * @returns {Map<number, number>}
   */
  function dunningFees(invoiceId) {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dunnings'").get()) return new Map();
    const rows = invoiceId === undefined
      ? db.prepare('SELECT invoice_id, SUM(fee) AS t FROM dunnings GROUP BY invoice_id').all()
      : db.prepare('SELECT invoice_id, SUM(fee) AS t FROM dunnings WHERE invoice_id = ? GROUP BY invoice_id').all(invoiceId);
    return new Map(rows.map((row) => [row.invoice_id, round2(row.t)]));
  }
  /**
   * Status as code and text.
   * @param {number} open open (negative = to be refunded)
   * @param {number} paid paid
   * @param {number|null} cancelledBy Cancellation
   * @param {string|null} dueDate due on
   * @returns {{ st: string, label: string }}
   */
  function statusLabel(open, paid, cancelledBy, dueDate) {
    if (open < -HALF_CENT) return { st: 'refund_due', label: `Erstattung offen (${formatEuro(-open)})` };
    if (open <= HALF_CENT) return cancelledBy ? { st: 'cancelled', label: 'storniert' } : { st: 'paid', label: 'bezahlt' };
    // overdue takes precedence over 'partially paid' – otherwise a partially paid, overdue invoice would drop out of the dunning list
    if (dueDate && dueDate < today()) return { st: 'overdue', label: paid > HALF_CENT ? 'teilweise bezahlt, überfällig' : 'überfällig' };
    if (paid > HALF_CENT) return { st: 'partly_paid', label: 'teilweise bezahlt' };
    return { st: 'open', label: 'offen' };
  }
  /**
   * Status of an invoice: owed = amount − credit notes − cancellation; open = owed − paid + already refunded.
   * Dunning fees stand alongside: what the customer pays beyond the invoice first covers the fees, only the rest
   * is to be refunded. The status depends only on the invoice (an unpaid fee does not keep it open).
   * @param {any} r Row from invoices
   * @param {NumberCards} [maps]
   * @returns {Record<string, any>}
   */
  function status(r, maps = loadMapsFor(r)) {
    const paidOnDoc = (id) => maps.paid.get(id) || 0;
    if (requireStatusColumns(r).type !== 'invoice') return { status: 'correction', label: r.type === 'cancellation' ? 'Storno' : 'Gutschrift', paid: paidOnDoc(r.id), open: 0 };
    const credits = maps.credits.get(r.id) || [];
    const due = round2(r.total - credits.reduce((sum, c) => sum + c.total, 0));
    const paid = paidOnDoc(r.id);
    const refunded = round2(credits.reduce((sum, c) => sum + paidOnDoc(c.id), 0));
    const open = round2(due - paid + refunded);
    // A cancellation cancels the invoice – the dunning fees lapse with it (full refund of all payments). They only remain if
    // 'keep dunning fees' was explicitly chosen at cancellation (customer was in default).
    const feesVoid = !!r.cancelled_by && !r.keep_fees;
    const fees = feesVoid ? 0 : (maps.fees && maps.fees.get(r.id)) || 0;
    const feesPaid = round2(Math.min(fees, Math.max(0, -open)));
    const refundDue = round2(Math.max(0, -open) - feesPaid);
    const dueDate = r.due_date || null;
    const { st, label } = statusLabel(open < 0 ? -refundDue : open, paid, r.cancelled_by, dueDate);
    return { status: st, label, due, paid, refunded, open: Math.max(0, open), refund_due: refundDue, fees, fees_open: round2(fees - feesPaid), due_date: dueDate };
  }
  /** Only the figures for one invoice (and its corrections) – for single queries. @param {any} r @returns {NumberCards} */
  function loadMapsFor(r) {
    const credits = r.type === 'invoice' ? db.prepare('SELECT id, ref_id, total FROM invoices WHERE ref_id = ?').all(r.id) : [];
    const ids = [r.id, ...credits.map((c) => c.id)];
    const rows = db.prepare(`SELECT invoice_id, SUM(amount) AS t FROM payments WHERE invoice_id IN (${ids.map(() => '?').join(',')}) GROUP BY invoice_id`).all(...ids);
    const paid = new Map(rows.map((row) => [row.invoice_id, round2(row.t)]));
    return { paid, credits: new Map([[r.id, credits]]), fees: dunningFees(r.id) };
  }
  /**
   * Sum of the payments on exactly this document.
   * @param {number} invId
   * @returns {number} paid on this document (single value, for the refund per document)
   */
  const paidOn = (invId) => round2(db.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM payments WHERE invoice_id = ?').get(invId).t);
  /**
   * Set 'paid' on the project according to the status of the associated invoice.
   * @param {number} invId Invoice or correction document
   * @returns {void}
   */
  function syncProjectPaid(invId) {
    const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invId);
    const main = row && row.type === 'invoice' ? row : row && row.ref_id ? db.prepare('SELECT * FROM invoices WHERE id = ?').get(row.ref_id) : null;
    if (!main || !main.project_id || main.cancelled_by) return;
    trackProject(db, main.project_id, () => setProjectPaid(db, main, COUNTS_AS_PAID.has(status(main).status)));
  }
  /**
   * Check the amount of a payment: for an invoice at most what is open including dunning fees; refund to the customer
   * at most what they overpaid – and at most the amount of this correction document.
   * @param {any} inv Document
   * @param {number} id
   * @param {number} amount
   * @returns {void}
   */
  function checkPaymentAmount(inv, id, amount) {
    if (inv.type === 'invoice') {
      const state = status(inv);
      const claim = round2(state.open + state.fees_open); // invoice plus still-open dunning fees
      const feeHint = state.fees_open > 0 ? ` (davon ${formatEuro(state.fees_open)} Mahngebühr)` : '';
      if (amount > claim + HALF_CENT && claim <= HALF_CENT) {
        throw new HttpError(400, inv.cancelled_by ? CANCELLED_NOTHING_DUE : PAID_NOTHING_DUE);
      }
      if (amount > claim + HALF_CENT) throw new HttpError(400, overClaimText(claim, feeHint));
      return;
    }
    checkRefundAmount(inv, id, amount);
  }
  /**
   * Refund for a cancellation or credit note: at most what the customer overpaid. A credit note refunds
   * at most its own amount. The cancellation document that cancels the invoice may also refund paid dunning
   * fees – they lapse with the cancellation but belong to no document; otherwise the invoice would stay on
   * 'refund open' forever without the rest being bookable anywhere.
   * @param {any} inv Correction document
   * @param {number} id Correction document
   * @param {number} amount Refund
   * @returns {void}
   */
  function checkRefundAmount(inv, id, amount) {
    const main = getInv(inv.ref_id);
    const state = status(main);
    if (amount > state.refund_due + HALF_CENT) {
      throw new HttpError(400, state.refund_due > 0 ? `Zu erstatten sind ${formatEuro(state.refund_due)}`
        : 'Es ist nichts zu erstatten (der Kunde hat nicht mehr gezahlt, als er schuldet)');
    }
    if (inv.type === 'cancellation' && Number(main.cancelled_by) === Number(id)) return;
    const docRest = round2(inv.total - paidOn(id));
    if (amount > docRest + HALF_CENT) throw new HttpError(400, `Zu diesem Beleg lassen sich höchstens ${formatEuro(docRest)} erstatten`);
  }
  /**
   * Record a payment.
   * @param {number} id Document
   * @param {any} [body] { amount, date?, method?, note? }
   * @returns {any[]} Payments of the document
   */
  function addPayment(id, body = {}) {
    return transaction(() => {
      const inv = getInv(id);
      const amount = round2(parseAmount(body.amount));
      if (!(amount > 0) || amount > MAX_PAYMENT) throw new HttpError(400, 'Betrag angeben');
      if (body.date && !isPlausibleDate(body.date)) throw new HttpError(400, dateProblem(body.date, 'Zahlungsdatum'));
      const date = body.date || today();
      if (date > today()) throw new HttpError(400, 'Zahlungsdatum liegt in der Zukunft');
      const method = METHODS.includes(body.method) ? body.method : 'Überweisung';
      checkPaymentAmount(inv, id, amount);
      // the same payment twice within a few seconds (double click, two tabs) is a mistake
      // (a payment that has since been reversed does not count – pay, reverse, pay again is a normal flow)
      if (db.prepare(`SELECT 1 FROM payments p WHERE invoice_id = ? AND amount = ? AND date = ? AND reversed_of IS NULL
        AND created_at >= datetime('now', '-${DUPLICATE_SECONDS} seconds') AND NOT EXISTS (SELECT 1 FROM payments r WHERE r.reversed_of = p.id)`)
        .get(id, amount, date)) throw new HttpError(409, 'Diese Zahlung wurde gerade schon gebucht');
      const note = cutText(String(body.note || '').trim(), MAX_PAYMENT_NOTE_CHARS) || null;
      db.prepare('INSERT INTO payments (invoice_id, date, amount, method, note) VALUES (?, ?, ?, ?, ?)').run(id, date, amount, method, note);
      syncProjectPaid(id);
      return payments(id);
    });
  }
  /**
   * Reverse a payment: do not delete, but make a counter-entry (−amount) with a reason – the record stays
   * traceable (GoBD).
   * @param {number} paymentId
   * @param {any} [body] { reason?, date? }
   * @returns {any[]} Payments of the document
   */
  function reversePayment(paymentId, body = {}) {
    return transaction(() => {
      const payment = reversiblePayment(paymentId);
      const reason = cutText(String(body.reason || '').trim(), MAX_REVERSAL_REASON_CHARS) || 'irrtümlich erfasst';
      const inv = getInv(payment.invoice_id);
      // for an invoice: afterwards no more may be refunded than remains paid
      if (inv.type === 'invoice') {
        const state = status(inv);
        if (round2(state.paid - payment.amount) < state.refunded - HALF_CENT) throw new HttpError(409, 'Dazu gibt es schon Rückzahlungen. Erst diese zurücknehmen');
      }
      const date = reversalDate(payment, body);
      db.prepare('INSERT INTO payments (invoice_id, date, amount, method, note, reversed_of) VALUES (?, ?, ?, ?, ?, ?)')
        .run(payment.invoice_id, date, -payment.amount, payment.method, `Zurückgenommen: Zahlung vom ${germanDay(payment.date)}, ${reason}`, paymentId);
      syncProjectPaid(payment.invoice_id);
      return payments(payment.invoice_id);
    });
  }
  /** Payment that can be reversed (positive, not yet reversed). @param {number} paymentId @returns {any} */
  function reversiblePayment(paymentId) {
    const payment = mustExist(db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId), 'Zahlung nicht gefunden');
    if (!(payment.amount > 0)) throw new HttpError(400, 'Eine Gegenbuchung lässt sich nicht zurücknehmen');
    if (db.prepare('SELECT 1 FROM payments WHERE reversed_of = ?').get(paymentId)) throw new HttpError(409, 'Diese Zahlung ist schon zurückgenommen');
    return payment;
  }
  /**
   * Date of the counter-entry: selectable; without a value that of the original payment (recorded by mistake → cancel in the same
   * period, otherwise the yearly list would show income that never flowed, and a minus in the following year).
   * @param {any} payment
   * @param {any} body
   * @returns {string}
   */
  function reversalDate(payment, body) {
    if (body.date && !isPlausibleDate(body.date)) throw new HttpError(400, dateProblem(body.date, 'Datum der Gegenbuchung'));
    const date = body.date || payment.date;
    if (date > today()) throw new HttpError(400, 'Datum liegt in der Zukunft');
    if (date < payment.date) throw new HttpError(400, 'Die Gegenbuchung kann nicht vor der Zahlung liegen');
    return date;
  }
  /**
   * Returns payments, oldest first.
   * @param {number} id Document
   * @returns {any[]} Payments, oldest first
   */
  const payments = (id) => db.prepare('SELECT * FROM payments WHERE invoice_id = ? ORDER BY date, id').all(id);

  return { loadMaps, status, stateOf: (/** @type {any} */ inv) => documentState(inv, { getInv, status, paidOn }), addPayment, reversePayment, payments, syncProjectPaid };
}
