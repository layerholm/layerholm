// Issuing documents (lib/billing/invoice.js): invoice for a project, cancellation invoice, credit note and offer (preview only).
// Every document gets a number from the same number range and is frozen on creation (invoices.data).
import { round2, parseAmount, isPlausibleDate, dateProblem, formatEuro } from '../util/util.js';
import { documentLines } from './offer-extras.js';
import { agreedPrice, offerBasis } from './agreed-price.js';
import { SMALL_AMOUNT, isTaxFree, parseJsonOr, taxModeFor, addDays, vatRateOk, mwstInputOk, MWST_ERROR, DUPLICATE_SECONDS,
  netOutGross, frozenField } from './invoice-basics.js';
import { trackProject, markIfTest, fitsMode, testActive } from './test-data.js';
import { projectBook } from './project-money.js';
import { setProjectPaid } from './invoice-payments.js';
import { cutText } from '../../shared/cut-text.js';

// Tax may deviate by one cent from net × rate (BR-S-09) – with some leeway for floating point
const TAX_MATCH_TOLERANCE = 0.0101;
const OFFER_VALID_DAYS = 30;
const MAX_NOTE_CHARS = 300;
const MAX_REASON_CHARS = 200;
const MAX_BUYER_REF_CHARS = 60;

/**
 * Number of the valid (not cancelled) invoice of a project according to the invoice ledger – in addition to the note on the project,
 * which may be missing after a backup is restored (audit run 9, F9-01).
 * @param {import('../core/types.js').Db} db
 * @param {number} projectId
 * @returns {string|undefined}
 */
const validInvoice = (db, projectId) => /** @type {any} */ (db.prepare("SELECT no FROM invoices WHERE type = 'invoice' AND project_id = ? AND cancelled_by IS NULL")
  .get(projectId))?.no;
/**
 * The invoice counts for the amount the window showed. Changed elsewhere since then: nothing is issued. Without price_seen (API, a page
 * loaded before the update) the stored price counts, as before.
 * @param {any} project
 * @param {any} body
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function assertPriceSeen(project, body, HttpError) {
  if (body.price_seen === undefined) return;
  const stored = round2(Number(agreedPrice(project)));
  if (round2(parseAmount(body.price_seen)) === stored) return;
  throw new HttpError(409, `Der vereinbarte Preis ist inzwischen ${formatEuro(stored)}. Es wurde keine Rechnung gestellt. Schließe das Fenster und öffne es neu.`);
}
/** Day on which the money came: "paid on" of the order, otherwise the invoice date. @param {any} project @param {string} date @returns {string} */
function paidOn(project, date) {
  return isPlausibleDate(project.paid_at) && project.paid_at < date ? project.paid_at : date;
}
/**
 * Cancelled invoices of this order and customer that still hold money of the customer.
 * @param {import('../core/types.js').Db} db
 * @param {any} project
 * @returns {Record<string, any>[]}
 */
const keptInvoices = (db, project) => (projectBook(db, testActive(db) ? 'test' : 'real').cancelled.get(project.id) || [])
  .filter((i) => i.customer_id === project.customer_id && i.kept > 0);
/**
 * What the new invoice says about money received already: all of it (day it came in) or the part still held from a cancelled invoice.
 * @param {import('../core/types.js').Db} db
 * @param {any} project
 * @param {string} date of the invoice
 * @param {number} total
 * @returns {{ paid_on?: string, prepaid?: number }}
 */
function received(db, project, date, total) {
  if (Number(project.paid)) return { paid_on: paidOn(project, date) };
  const earlier = keptInvoices(db, project), kept = round2(earlier.reduce((sum, i) => sum + i.kept, 0));
  if (kept <= 0) return {};
  if (kept < total) return { prepaid: kept };
  const came = db.prepare(`SELECT MAX(date) AS day FROM payments WHERE amount > 0 AND invoice_id IN (${earlier.map(() => '?').join(',')})`)
    .get(...earlier.map((i) => i.id));
  return { paid_on: paidOn({ paid_at: came?.day }, date) };
}
/**
 * Books the money the order has already brought in on the new invoice. Money still kept on a cancelled invoice of this order is moved over
 * (refunded there and paid here, dated today), so the annual list counts it once and in the year it came.
 * @param {import('../core/types.js').Db} db
 * @param {any} project
 * @param {number} id new invoice
 * @param {any} data Document data
 * @returns {void}
 */
function bookEarlierPayment(db, project, id, data) {
  const pay = db.prepare('INSERT INTO payments (invoice_id, date, amount, method, note) VALUES (?, ?, ?, ?, ?)');
  let rest = data.total;
  for (const old of keptInvoices(db, project)) {
    const amount = round2(Math.min(old.kept, rest));
    if (amount <= 0) break;
    pay.run(old.cancelled_by, data.date, amount, 'Sonstiges', `auf Rechnung ${data.no} umgebucht`);
    pay.run(id, data.date, amount, 'Sonstiges', `von Rechnung ${old.no} umgebucht`);
    rest = round2(rest - amount);
  }
  if (rest > 0 && data.paid_on) pay.run(id, data.paid_on, rest, 'Sonstiges', 'vor der Rechnung als bezahlt markiert');
  if (data.paid_on && !Number(project.paid)) setProjectPaid(db, { project_id: project.id, no: data.no }, true);
}

/**
 * Issue documents.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {import('../core/types.js').HttpErrorClass} ctx.HttpError
 * @param {import('../core/types.js').TodayFn} ctx.today
 * @param {(fn: Function) => any} ctx.transaction all or nothing (invoice + project, cancellation + mark)
 * @param {Record<string, any>} ctx.blocks lib/billing/invoice-blocks.js plus HttpError, getSettings, functionAn for offer-extras.js
 * @returns {Record<string, any>} issue, cancel, creditNote, offer, suggestedTaxMode
 */
export function createReceiptCreation({ db, HttpError, today, transaction, blocks }) {
  const { seller, buyer, split, nextNo, missing, projectOf, vatOf, docBase, singleLine, getInv, dataOf, credited } = blocks;

  // ---------- Issue invoice ----------
  /** Throws 409 if the project already has a valid invoice, 400 without an agreed price. @param {any} project @returns {void} */
  function assertInvoiceable(project) {
    const existingNo = project.invoice_no || validInvoice(db, project.id);
    if (existingNo) throw new HttpError(409, `Zu diesem Projekt gibt es schon die Rechnung ${existingNo}. Erst stornieren, dann neu stellen`);
    if (agreedPrice(project) === null) throw new HttpError(400, 'Erst den vereinbarten Preis eintragen und speichern. Die Rechnung übernimmt diesen Betrag');
  }
  /**
   * Tax mode and rate of a new invoice: normal (S), small business (E), tax-free to EU foreign countries to companies (K)
   * or to third countries (G).
   * @param {any} project
   * @param {any} s Seller
   * @param {any} b Buyer
   * @param {any} body
   * @returns {{ tax_mode: string, vat: number }}
   */
  function invoiceTax(project, s, b, body) {
    const tax_mode = taxModeFor(HttpError, s, b, body.tax_mode ? String(body.tax_mode) : '');
    const vat = tax_mode === 'S' ? vatOf(project, s) : 0;
    if (tax_mode === 'S' && !vat) {
      throw new HttpError(400, 'Kein MwSt.-Satz: in der Kalkulation oder unter Einstellungen eintragen, oder unter Rechnungsangaben „Kleinunternehmer“ ankreuzen');
    }
    if (tax_mode === 'S' && !vatRateOk(vat)) throw new HttpError(400, `${MWST_ERROR} (eingetragen: ${vat} %)`);
    return { tax_mode, vat };
  }
  /**
   * Project for which an invoice may be issued. If the 'issue invoice' window brings its own tax rate
   * (vat), it is saved on the order – it then overrides customer and setting, also when the offer is
   * reprinted. As a small business there is no rate (stays unchanged).
   * @param {number} pid
   * @param {any} body Request (vat optional)
   * @param {any} s Seller
   * @returns {any} Project, with a new quote_vat if applicable
   * @throws {HttpError} 400 on an invalid rate
   */
  function invoiceableProject(pid, body, s) {
    const project = projectOf(pid);
    assertInvoiceable(project);
    assertPriceSeen(project, body, HttpError);
    if (s.small || body.vat === undefined || body.vat === null || body.vat === '') return project;
    const rate = parseAmount(body.vat);
    if (!Number.isFinite(rate) || !mwstInputOk(rate)) throw new HttpError(400, `${MWST_ERROR} (eingetragen: ${body.vat})`);
    db.prepare('UPDATE projects SET quote_vat = ? WHERE id = ?').run(rate, project.id);
    return { ...project, quote_vat: rate };
  }
  /**
   * Issue an invoice for a project (without a transaction).
   * @param {number} pid
   * @param {any} [body] { service_date, buyer_ref?, note?, tax_mode?, vat?, price_seen? }
   * @returns {Record<string, any>} Document with id
   */
  function issueRaw(pid, body = {}) {
    const s = seller();
    const project = invoiceableProject(pid, body, s);
    const b = buyer(project);
    if (body.buyer_ref) b.buyer_ref = cutText(String(body.buyer_ref).trim(), MAX_BUYER_REF_CHARS);
    const { tax_mode, vat } = invoiceTax(project, s, b, body);
    // tax-free: the agreed price is the net amount (no VAT)
    const amounts = split(agreedPrice(project), vat);
    const gaps = missing(s, b, amounts.total, 'invoice', tax_mode);
    if (gaps.length) throw new HttpError(400, `Für eine Rechnung fehlt noch: ${gaps.join(' · ')}`);
    if (body.service_date && !isPlausibleDate(body.service_date)) throw new HttpError(400, dateProblem(body.service_date, 'Leistungsdatum'));
    const service = body.service_date || today();
    const date = today();
    const no = nextNo();
    const data = docBase('invoice', s, b, {
      no, date, service_date: service, due_date: addDays(date, s.pay_days), project_id: project.id, project: project.name, ref: null,
      lines: documentLines(blocks, project, project.quote_qty, amounts, vat, body), vat, small: s.small, tax_mode, ...amounts,
      // There is no small-amount invoice for tax-free deliveries abroad (VAT ID and address are mandatory)
      small_amount: amounts.total <= SMALL_AMOUNT && (tax_mode === 'S' || tax_mode === 'E'),
      note: cutText(String(body.note || '').trim(), MAX_NOTE_CHARS),
      // money received already is frozen on the document, which then asks for no transfer or only for the rest
      ...received(db, project, date, amounts.total),
    });
    return { id: markIfTest(db, data.no, saveInvoice(project, b, data)), ...data };
  }
  /**
   * Save the invoice and note it on the project.
   * @param {any} project
   * @param {any} b Buyer
   * @param {any} data Document data
   * @returns {number} id
   */
  function saveInvoice(project, b, data) {
    const id = Number(db.prepare('INSERT INTO invoices (no, type, project_id, customer_id, date, total, data, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(data.no, 'invoice', project.id, b.customer_id, data.date, data.total, JSON.stringify(data), data.due_date).lastInsertRowid);
    db.prepare('UPDATE projects SET invoice_no = ?, invoice_date = ? WHERE id = ?').run(data.no, data.date, project.id);
    // Money received before the invoice (cash on pickup, or left on a cancelled invoice) becomes a payment, so the ledger and status are correct
    bookEarlierPayment(db, project, id, data);
    return id;
  }


  // ---------- Cancellation and credit note ----------
  /**
   * Invoice that can still be corrected.
   * @param {number} id
   * @param {string} notInvoiceText Error if it is not an invoice
   * @param {string} cancelledText Error if it is cancelled
   * @returns {any}
   */
  function correctableInvoice(id, notInvoiceText, cancelledText) {
    const inv = getInv(id);
    if (!fitsMode(db, id)) throw new HttpError(409, 'Testrechnungen und echte Rechnungen lassen sich nicht mischen');
    if (inv.type !== 'invoice') throw new HttpError(400, notInvoiceText);
    if (inv.cancelled_by) throw new HttpError(409, cancelledText);
    return inv;
  }
  /**
   * Save a correction document (cancellation, credit note) referring to the invoice.
   * @param {string} type
   * @param {any} inv Invoice
   * @param {any} data
   * @returns {number} id
   */
  function insertCorrection(type, inv, data) {
    return markIfTest(db, data.no, Number(db.prepare('INSERT INTO invoices (no, type, project_id, customer_id, date, total, ref_id, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(data.no, type, inv.project_id, inv.customer_id, data.date, data.total, inv.id, JSON.stringify(data)).lastInsertRowid));
  }
  /**
   * Amounts of the cancellation: rest = original minus credit notes – subtract net and tax likewise (do not split anew),
   * so that cancellation + credit notes together cancel the original invoice exactly, down to the cent.
   * @param {number} invoiceId
   * @param {any} orig Data of the invoice
   * @param {number} rest open gross amount
   * @returns {{ net: number, tax: number, total: number }}
   */
  function cancelAmounts(invoiceId, orig, rest) {
    const credits = db.prepare("SELECT data FROM invoices WHERE ref_id = ? AND type = 'credit_note'").all(invoiceId).map((r) => parseJsonOr(r.data || '{}', {}));
    const creditedPart = (field) => credits.reduce((sum, c) => sum + (Number(c[field]) || 0), 0);
    const amounts = { net: round2(orig.net - creditedPart('net')), tax: round2(orig.tax - creditedPart('tax')), total: rest };
    // After several credit notes, rounding can add up: tax must match net (± 1 cent, BR-S-09) –
    // otherwise split the rest anew (gross stays exact, net/tax then deviate at most 1–2 cents from the sum); likewise tax on net 0 (F9c-12)
    if (orig.vat && ((amounts.net === 0 && amounts.tax !== 0) || Math.abs(amounts.tax - round2(amounts.net * orig.vat / 100)) > TAX_MATCH_TOLERANCE)) return split(rest, orig.vat);
    return amounts;
  }
  /**
   * Cancellation invoice for the full open amount; the project is free again afterwards. Dunning fees lapse unless
   * `keep_fees` is set (customer was in default) – saved on the invoice (status) and in the cancellation document.
   * @param {number} id Invoice
   * @param {any} [body] { reason, keep_fees? }
   * @returns {Record<string, any>}
   */
  function cancelRaw(id, body = {}) {
    const inv = correctableInvoice(id, 'Stornieren geht nur bei einer Rechnung', 'Diese Rechnung ist schon storniert');
    const reason = cutText(String(body.reason || '').trim(), MAX_REASON_CHARS);
    if (!reason) throw new HttpError(400, 'Grund für das Storno angeben');
    const keepFees = [true, 1, '1', 'on', 'true'].includes(body.keep_fees);
    const orig = dataOf(inv);
    // amounts already credited are already refunded → cancel only the rest
    const rest = round2(orig.total - credited(id));
    if (rest <= 0) throw new HttpError(409, 'Diese Rechnung ist durch Gutschriften vollständig erstattet');
    const s = seller();
    const amounts = cancelAmounts(id, orig, rest);
    const no = nextNo(), date = today();
    const data = docBase('cancellation', s, orig.to, {
      no, date, service_date: orig.service_date, project_id: orig.project_id, project: orig.project, ref: { id, no: inv.no, date: inv.date }, reason, sample: orig.sample,
      lines: rest === orig.total ? orig.lines : singleLine(`Storno Rechnung ${inv.no}`, orig.project, amounts),
      vat: orig.vat, small: orig.small, tax_mode: orig.tax_mode, ...amounts, small_amount: frozenField(orig, 'small_amount'), ...(keepFees ? { keep_fees: true } : {}),
    });
    const cancelId = insertCorrection('cancellation', inv, data);
    db.prepare('UPDATE invoices SET cancelled_by = ?, keep_fees = ? WHERE id = ?').run(cancelId, keepFees ? 1 : 0, id);
    // Project is free again (new invoice possible) if this invoice was the current one
    // … and reset 'paid', otherwise the payment of the cancelled invoice would count for the next one
    if (inv.project_id) db.prepare('UPDATE projects SET invoice_no = NULL, invoice_date = NULL, paid = 0 WHERE id = ? AND invoice_no = ?').run(inv.project_id, inv.no);
    return { id: cancelId, ...data };
  }
  /**
   * Check amount and reason of a credit note.
   * @param {any} body { amount, reason }
   * @returns {{ amount: number, reason: string }}
   */
  function creditNoteInput(body) {
    const amount = round2(parseAmount(body.amount));
    const reason = cutText(String(body.reason || '').trim(), MAX_REASON_CHARS);
    if (!(amount > 0)) throw new HttpError(400, 'Betrag der Gutschrift (brutto) angeben');
    if (!reason) throw new HttpError(400, 'Grund der Gutschrift angeben (z. B. Preisnachlass wegen Mängeln)');
    return { amount, reason };
  }
  /**
   * Credit note for a partial amount (refers to the invoice).
   * @param {number} id Invoice
   * @param {any} [body] { amount, reason }
   * @returns {Record<string, any>}
   */
  function creditNoteRaw(id, body = {}) {
    const inv = correctableInvoice(id, 'Eine Gutschrift bezieht sich immer auf eine Rechnung', 'Diese Rechnung ist storniert');
    const { amount, reason } = creditNoteInput(body);
    // the same credit note twice in quick succession (double click, two tabs) is a mistake – it could not be cancelled
    if (db.prepare(`SELECT 1 FROM invoices WHERE type = 'credit_note' AND ref_id = ? AND ABS(total) = ? AND json_extract(data, '$.reason') = ?
      AND created_at >= datetime('now', '-${DUPLICATE_SECONDS} seconds')`).get(id, amount, reason)) {
      throw new HttpError(409, 'Diese Gutschrift wurde gerade schon erstellt');
    }
    const orig = dataOf(inv);
    const rest = round2(orig.total - credited(id));
    if (amount > rest) throw new HttpError(400, `Höchstens ${formatEuro(rest)} (Rechnungsbetrag abzüglich bisheriger Gutschriften)`);
    // credit the whole rest = cancel the invoice → that is what the cancellation is for (it also frees the project again)
    if (amount === rest) throw new HttpError(400, 'Das wäre der gesamte offene Rechnungsbetrag. Nimm dafür „Stornieren“');
    const s = seller(), amounts = split(amount, orig.vat);
    const no = nextNo(), date = today();
    const data = docBase('credit_note', s, orig.to, {
      no, date, service_date: orig.service_date, project_id: orig.project_id, project: orig.project, ref: { id, no: inv.no, date: inv.date }, reason, sample: orig.sample,
      lines: singleLine(reason, `zu Rechnung ${inv.no}: ${orig.project}`, amounts),
      vat: orig.vat, small: orig.small, tax_mode: orig.tax_mode, ...amounts, small_amount: frozenField(orig, 'small_amount'),
    });
    return { id: insertCorrection('credit_note', inv, data), ...data };
  }

  /**
   * Returns issue invoice (in one transaction)
   * @param {number} pid
   * @param {any} body
   * @returns {Record<string, any>} issue invoice (in one transaction)
   */
  const issue = (pid, body) => transaction(() => trackProject(db, pid, () => issueRaw(pid, body)));
  /** Cancellation (in one transaction). @param {number} id @param {any} body @returns {Record<string, any>} */
  const cancel = (id, body) => transaction(() => trackProject(db, getInv(id).project_id, () => cancelRaw(id, body)));
  /**
   * Returns credit note (in one transaction)
   * @param {number} id
   * @param {any} body
   * @returns {Record<string, any>} credit note (in one transaction)
   */
  const creditNote = (id, body) => transaction(() => creditNoteRaw(id, body));

  /** Tax mode suggestion that never throws (if something is missing: normal with VAT or small business). @param {any} s @param {any} b @returns {string} */
  function suggestedTaxMode(s, b) {
    try { return taxModeFor(HttpError, s, b, ''); } catch { return s.small ? 'E' : 'S'; }
  }
  /**
   * Offer (preview, not saved).
   * @param {number} pid
   * @param {any} [body] { total?, qty?, vat?, channel?, packaging? }; total is ignored while a price is agreed
   * @returns {Record<string, any>}
   */
  function offer(pid, body = {}) {
    const project = projectOf(pid);
    const s = seller(), b = buyer(project);
    const { total, calc } = offerBasis(project, body, HttpError);
    // Offer to a customer abroad: suggest the tax mode as for the later invoice
    const tax_mode = suggestedTaxMode(s, b);
    const vat = tax_mode === 'S' ? parseAmount(calc.vat ?? vatOf(project, s)) || 0 : 0;
    // taxed normally at 0 %: the later invoice rejects that – so do not create the offer that way either
    if (tax_mode === 'S' && !(vat > 0)) {
      throw new HttpError(400, 'Angebot mit Umsatzsteuer braucht einen Steuersatz über 0 %. Als Kleinunternehmer stellst du das unter Einstellungen › Rechnungen & Angebote ein');
    }
    if (tax_mode === 'S' && !vatRateOk(vat)) throw new HttpError(400, `${MWST_ERROR} (eingetragen: ${vat} %)`);
    // tax-free (K/G) or small business: the amount from the calculation may include VAT (stale page) – take it out again
    const calcVat = parseAmount(calc.vat) || 0;
    const large = (isTaxFree(tax_mode) || s.small) && calc.total != null && calcVat > 0 ? netOutGross(total, calcVat) : total;
    const amounts = split(large, vat);
    return docBase('quote', s, b, { date: today(), valid_until: addDays(today(), OFFER_VALID_DAYS), project_id: project.id, project: project.name,
      lines: documentLines(blocks, project, calc.qty ?? project.quote_qty, amounts, vat, calc), vat, small: s.small, tax_mode, ...amounts });
  }
  return { issue, cancel, creditNote, offer, suggestedTaxMode };
}
