'use strict';
/* Layerholm – invoices: issue invoice, cancellation, credit note, payments, document dialog (with payments, reminders,
   related documents and project) and XRechnung (XML). Split out with the same prefix re (load right after it):
   invoice-settings.js (invoice details, text blocks), invoice-print.js (print view, PDF via the browser),
   invoice-mail.js (sending by e-mail). The invoices page (invoice ledger, search, “new invoice” button) lives in
   invoice-ledger.js. Feature “invoicing”. The documents themselves are calculated and frozen by the server (lib/billing/invoice.js). */
// Prefix: invoice – global names of this file are called invoice… or INVOICE_… (tools/global-names.mjs checks this)

const INVOICE_YEAR_DAYS = 365, INVOICE_EARLY_DAYS = 90; // beyond these the app asks once
const INVOICE_STATUS = { open: ['offen', ''], partly_paid: ['teilweise bezahlt', 'opened'], overdue: ['überfällig', 'wet'], paid: ['bezahlt', 'new'],
  refund_due: ['Erstattung offen', 'wet'], cancelled: ['storniert', ''], correction: ['Korrektur', ''] };
// tax-free delivery abroad: K = intra-community, G = export
const INVOICE_TAX_FREE_MODES = ['K', 'G'];
const INVOICE_PAY_METHODS = ['Überweisung', 'Bar', 'PayPal', 'Karte', 'Verrechnung', 'Sonstiges'];
// Source of the tax rate in the "Create invoice" window (server: mwstWithSource in lib/billing/invoice-basics.js)
const INVOICE_VAT_SOURCE = { project: 'eigener Satz dieses Projekts', customer: 'Standard des Kunden', setting: 'allgemeine Einstellung' };
const INVOICE_SMALL_AMOUNT = 250; // up to here an invoice needs no recipient (server: SMALL_AMOUNT in lib/billing/invoice-basics.js)
const INVOICE_VAT_MIN = 1; // lowest and highest tax rate in % of an invoice with VAT (like MWST_MIN and MWST_MAX on the server)
const INVOICE_VAT_MAX = 100;

/**
 * Invoice, cancellation, credit note or quote (Server: lib/billing/invoice.js)
 * @typedef {object} ReceiptRecord
 * @property {'invoice'|'cancellation'|'credit_note'|'quote'} type
 * @property {string} title e.g. the document title
 * @property {string} no document number
 * @property {string} date
 * @property {InvoiceFrom} from sender (invoice details)
 * @property {InvoiceTo} to customer
 * @property {Array<{pos:number,text:string,sub?:string,qty:number,piece:number,net:number}>} lines
 * @property {number} net
 * @property {number} tax
 * @property {number} total
 * @property {boolean} [small] small business (§ 19 UStG)
 * @property {boolean} [small_amount] small-amount invoice (up to 250 €)
 * @property {string} [tax_mode] K / G = tax-free
 * @property {{no:string,date:string}} [ref] reference invoice for cancellation/credit note
 * @property {string} [project] project name
 * @property {number} [vat] tax rate in %
 * @property {string} [due_date]
 * @property {string} [paid_on] money received before the invoice was issued
 * @property {number} [prepaid] part of the total received before the invoice was issued
 * @property {string} [valid_until] quote: valid until
 * @property {string} [service_date] service date
 * @property {string} [reason] reason for cancellation/credit note
 * @property {string} [note] own note
 * @property {string[]} [einvoice_blocked] e-invoice forms this document lacks details for
 * @property {Record<string, { message: string, gaps: string[] }>} [einvoice_why] why, in the server's words
 * @property {boolean} [preview] not issued, only shown
 * @property {boolean} [test] document of the test mode
 * @property {boolean} [sample] document of a sample project
 * @property {boolean} [legacy] older invoice, details added afterwards
 * @property {InvoiceState} [state] payment state (only rechnung/:id)
 * @property {InvoicePayment[]} [payments]
 * @property {string} [seen] mark of the money figures; a booking sends it back (only rechnung/:id)
 * @property {number} [credited] already credited
 * @property {number|null} [cancelled_by] cancelled by document
 * @property {number|null} [project_id] project of the document (only rechnung/:id)
 * @property {Array<{ caption?: string, image: string }>} [photos] product photos of a quote (feature quote_photos)
 * @property {InvoiceRelated[]} [related] related documents (cancellation/credit note or reference invoice; only rechnung/:id)
 */
/**
 * Related document in the document dialog
 * @typedef {{ id: number, no: string, type: string, title: string, date: string, total: number }} InvoiceRelated
 */
/**
 * Sender on the document
 * @typedef {object} InvoiceFrom
 * @property {string} [name]
 * @property {string} [owner]
 * @property {string} [street]
 * @property {string} [zip]
 * @property {string} [city]
 * @property {string} [country]
 * @property {string} [phone]
 * @property {string} [email]
 * @property {string} [web]
 * @property {string} [logo] data:-URL
 * @property {string} [taxno]
 * @property {string} [vatid]
 * @property {string} [register]
 * @property {string} [iban]
 * @property {string} [bic]
 * @property {string} [bank]
 * @property {string} [holder]
 * @property {string} [footer]
 */
/**
 * Recipient on the document
 * @typedef {object} InvoiceTo
 * @property {string} [name]
 * @property {string} [contact_person]
 * @property {string} [street]
 * @property {string} [zip]
 * @property {string} [city]
 * @property {string} [country]
 * @property {string} [email]
 * @property {string} [customer_no]
 * @property {string} [buyer_ref]
 * @property {string} [vat_id]
 */
/**
 * Address (part of InvoiceFrom/InvoiceTo)
 * @typedef {{ street?: string, zip?: string, city?: string, country?: string }} InvoiceAddress
 */
/**
 * Payment state of a document
 * @typedef {{ status?: string, label?: string, paid?: number, open?: number, refund_due?: number, due_date?: string, fees?: number, fees_open?: number }} InvoiceState
 */
/**
 * Payment or counter entry
 * @typedef {{ id: number, date: string, amount: number, method?: string, note?: string, reversed_of?: number|null }} InvoicePayment
 */
/**
 * Text block for sending
 * @typedef {{ name?: string, kind?: string, subject?: string, text?: string }} InvoiceMailTemplate
 */
/**
 * Response of rechnung/pruefen (missing details)
 * @typedef {{ invoice: string[], xml: string[], zugferd?: string[], hints?: string[], pdf_font?: boolean }} InvoiceBizCheck
 */
/**
 * Response of rechnung/steuerart/:id
 * @typedef {object} InvoiceTaxInfo
 * @property {boolean} [small]
 * @property {string} [country]
 * @property {string} [vat_id]
 * @property {Array<{ k: string, label: string, error?: string }>} modes
 * @property {string} suggested
 * @property {number|null} [net_hint]
 * @property {number} [calc_vat]
 * @property {number} [vat] tax rate the invoice uses (order › customer › setting)
 * @property {'project'|'customer'|'setting'} [vat_source] where the rate comes from
 */
/**
 * Row in the invoice ledger or document in the project
 * @typedef {object} InvoiceBookRow
 * @property {boolean} [test] made in test mode
 * @property {boolean} [sample] document of a sample project
 * @property {number} id
 * @property {string} type
 * @property {string} title
 * @property {string} no
 * @property {string} date
 * @property {number} total
 * @property {number} [open]
 * @property {number} [fees_open] dunning fee not paid yet
 * @property {string} status
 * @property {string} [label]
 * @property {string} [ref_no]
 * @property {string} [customer]
 * @property {string} [customer_no]
 * @property {string} [project]
 * @property {string} [due_date]
 */
/**
 * Totals in the invoice ledger
 * @typedef {{ invoiced: number, credits: number, paid: number, fees_paid?: number, open: number, overdue: number }} InvoiceBookSums
 */

/**
 * Badge with the payment status of a document.
 * @param {InvoiceBookRow|InvoiceState} r
 * @returns {string} HTML
 */
const invoicePill = (r) => {
  const status = legacyValue('invoiceState', r.status);
  const [l, c] = INVOICE_STATUS[status] || [r.label || r.status, ''];
  return `<span class="pill ${c}">${esc(status === 'refund_due' ? r.label : l)}</span>`;
};
/** A dunning fee still open, below the badge in the lists: the invoice itself can be paid. @param {InvoiceBookRow} r @returns {string} HTML */
const invoiceFeesOpenHtml = (r) => (r.fees_open ? `<small>Mahngebühr offen ${fmtEur(r.fees_open)}</small>` : '');
/** Dunning fees contained in the paid amount: without this note more than the invoice amount seems to be paid. @param {InvoiceState} s @returns {string} */
const invoiceFeesPaidText = (s) => {
  const paid = (s.fees || 0) - (s.fees_open || 0);
  return paid > 0 && (s.paid || 0) > 0 ? ` (davon ${fmtEur(paid)} Mahngebühr)` : '';
};
/** Amount of a document; cancellation and credit note with a minus sign. @param {InvoiceBookRow} r @returns {string} */
const invoiceMoney = (r) => (r.type === 'invoice' ? fmtEur(r.total) : `−${fmtEur(r.total)}`);
/**
 * Whether the tax type is a tax-free delivery abroad.
 * @param {string|undefined} taxMode K, G or empty
 * @returns {boolean}
 */
const invoiceIsTaxFree = (taxMode) => INVOICE_TAX_FREE_MODES.includes(taxMode);
/**
 * Text for HTML, line breaks stay visible
 * @param {string|null|undefined} s
 * @returns {string} HTML
 */
const invoiceHtmlLines = (s) => esc(String(s || '')).replace(/\n/g, '<br>');
/** Amount with comma for the input field, with cents as two digits @param {number|string} v @returns {string} */
const invoiceInputNum = (v) => (Number.isInteger(Number(v)) ? String(v) : Number(v).toFixed(2)).replace('.', ',');

// Settings › invoice details and text blocks for sending (invoiceBiz…, invoiceTpl…): invoice-settings.js
// Print view (invoicePrintReceipt, invoiceReceiptHtml, invoiceReceiptDownload): invoice-print.js
// Document or quote by e-mail (invoiceMailReceiptDialog): invoice-mail.js

/* ---------- Issue invoice ---------- */
/** Without „Kunden“ no address gets on an invoice: said before anything is filled in. @returns {string} HTML, empty with customers */
function invoiceNoCustomersHtml() {
  if (feat('customers')) return '';
  return `<p class="info-box small" data-css="display:block">Ohne die Funktion „Kunden“ steht keine Anschrift auf der Rechnung. Das geht bis ${fmtEur(
    INVOICE_SMALL_AMOUNT)}. Höhere Beträge brauchen „Kunden“. ${featSwitchHtml('#settings?g=features&f=f_customers')}</p>`;
}
/**
 * Customer abroad: choose the tax type (normal with VAT, tax-free intra-community, tax-free export)
 * @param {Project & { price_agreed?: number|null }} p
 * @param {InvoiceTaxInfo} tx
 * @param {boolean} isTaxFree suggested tax type is tax-free
 * @returns {string} HTML
 */
function invoiceIssueTaxHtml(p, tx, isTaxFree) {
  return `<label class="field" data-css="margin-top:8px">Steuer <small class="muted">Kunde in ${esc(tx.country)}${tx.vat_id ? `, USt-IdNr. ${esc(
    tx.vat_id)}` : ', ohne USt-IdNr.'}</small>
        <select name="tax_mode">${tx.modes.map((o) => `<option value="${o.k}"${o.k === tx.suggested ? ' selected' : ''}${o.error ? ' disabled' : ''}>${esc(o.label)}${o.error
          ? ' (geht hier nicht)' : ''}</option>`).join('')}</select></label>
        ${tx.net_hint ? `<div class="notice warn" id="is-netwarn"${isTaxFree ? '' : ' hidden'}>Steuerfrei wird der vereinbarte Preis <b>${fmtEur(
          p.price_agreed)}</b> unverändert als Nettobetrag berechnet. Stammt er aus der Kalkulation mit ${fmtNum(tx.calc_vat, 2)} % MwSt., wären es ohne MwSt. <b>${fmtEur(
            tx.net_hint)}</b>. Passe dann zuerst den vereinbarten Preis im Projekt an.</div>` : ''}
        <p class="small muted" id="is-taxhint">Bei steuerfreier Lieferung ist der vereinbarte Preis der Nettobetrag. Innergemeinschaftliche Lieferungen musst du in der
          Zusammenfassenden Meldung ans BZSt melden; bei der Ausfuhr brauchst du einen Ausfuhrnachweis (z. B. Post-/Zollbeleg). Frag im Zweifel einen Steuerberater.</p>`;
}
/**
 * Field “tax rate” in the “issue invoice” dialog: prefilled with the rate the invoice uses (order › customer ›
 * setting), including its origin. As a small business there is no rate; with a tax-free delivery it is hidden.
 * @param {InvoiceTaxInfo|null} tx
 * @param {boolean} isTaxFree suggested tax type is tax-free
 * @returns {string} HTML
 */
function invoiceIssueVatHtml(tx, isTaxFree) {
  if (tx && tx.small) {
    return '<div class="info-box small" data-css="display:block;margin-top:8px">Steuersatz: <b>keine Umsatzsteuer</b> (Kleinunternehmer, § 19 UStG)</div>';
  }
  if (!tx || tx.vat == null) return '';
  // An invoice with VAT needs 1–100 % (server: vatRateOk). 0 % is the rate of the tax-free cases and is never preselected here (L13).
  const usable = Number(tx.vat) >= INVOICE_VAT_MIN;
  const source = INVOICE_VAT_SOURCE[tx.vat_source] || INVOICE_VAT_SOURCE.setting;
  const hint = usable ? `vorausgewählt: ${source}` : 'noch keiner eingestellt';
  const choose = usable ? '' : '<option value="" selected>bitte wählen</option>';
  const smallHint = usable ? '' : '<br>Kleinunternehmer? Brich hier ab und setz den Haken unter Einstellungen › Rechnungen & Angebote.';
  return `<label class="field" id="is-vatbox" data-css="margin-top:8px"${isTaxFree ? ' hidden' : ''}>Steuersatz <small class="muted">${esc(
    hint)}; deine Wahl gilt für dieses Projekt${smallHint}</small>
      <select name="vat" data-orig="${usable ? esc(String(Number(tx.vat))) : ''}" required${isTaxFree ? ' disabled' : ''}>${choose}${taxRateOptionsHtml(
        usable ? Number(tx.vat) : null, INVOICE_VAT_MIN)}</select></label>`;
}
/**
 * Tax rate entered for issuing: unchanged → do not send it along (the server takes order › customer › setting);
 * changed → validate (0–100 %, not negative; whether 0 % is allowed is decided by the server per tax type).
 * @param {Object<string, string>} f form values
 * @returns {void}
 * @throws {Error} on an invalid rate (the dialog stays open)
 */
function invoiceIssueVatCheck(f) {
  const input = /** @type {HTMLSelectElement|null} */ ($('#modal [name="vat"]'));
  if (!input || input.closest('[hidden]') || f.vat === input.dataset.orig) { delete f.vat; return; }
  const rate = Number(String(f.vat).trim().replace(',', '.'));
  if (String(f.vat).trim() === '' || !Number.isFinite(rate) || rate < 0 || rate > INVOICE_VAT_MAX) throw new Error(`Steuersatz: 0 bis ${INVOICE_VAT_MAX} % eintragen`);
}
/**
 * Amount box of the “issue invoice” dialog; without a price only the way to get one.
 * @param {{ price_agreed?: number|null }} p
 * @param {boolean} isTaxFree
 * @returns {string} HTML
 */
function invoiceIssueAmountHtml(p, isTaxFree) {
  if (!(p.price_agreed > 0)) return '<div class="info-box small" data-css="display:block">Betrag: <b>noch kein Preis</b> (erst „Vereinbarter Preis“ im Projekt eintragen).</div>';
  const locked = ['Name', feat('customers') && 'Kunde', 'Preis', feat('quotation') && 'Kalkulation'].filter(Boolean);
  return `<div class="info-box small" data-css="display:block">Betrag: <b>${fmtEur(p.price_agreed)}</b>
        <span id="is-kind">${isTaxFree ? 'netto, ohne Umsatzsteuer' : 'brutto'}</span>.
        Danach sind ${locked.slice(0, -1).join(', ')} und ${locked.at(-1)} des Projekts gesperrt; ändern geht nur über Storno oder Gutschrift.</div>`;
}
/**
 * Content of the “issue invoice” dialog: missing details, amount, tax type, service date.
 * @param {Project & { price_agreed?: number|null }} p
 * @param {InvoiceBizCheck} check
 * @param {InvoiceTaxInfo|null} tx
 * @returns {string} HTML
 */
function invoiceIssueBodyHtml(p, check, tx) {
  const isAbroad = tx && !tx.small && tx.country && tx.country !== 'DE';
  const isTaxFree = tx && invoiceIsTaxFree(tx.suggested);
  return `${check.invoice.length ? `<div class="notice warn">In den Rechnungsangaben fehlt noch: ${check.invoice.map(esc).join(
    ' · ')}<br>${byRole('', 'Ein Admin trägt das ein unter ')}<a href="#settings?g=invoice&f=biz-form" data-biz-return>Einstellungen › Rechnungen & Angebote</a></div>` : ''}
      ${p.price_agreed > INVOICE_SMALL_AMOUNT ? invoiceNoCustomersHtml() : ''}
      ${invoiceIssueAmountHtml(p, isTaxFree)}
      ${isAbroad ? invoiceIssueTaxHtml(p, tx, isTaxFree) : ''}
      ${invoiceIssueVatHtml(tx, isTaxFree)}
      <div class="form-grid" data-css="margin-top:8px">
        <label class="field">Leistungsdatum <small class="muted">wann geliefert/fertig</small><input
          type="date" name="service_date" value="${today()}"${dateAttrs()} required></label>
        <label class="field">Ihr Zeichen / Leitweg-ID <small class="muted">optional, Behörden nennen dir diese Nummer</small>
          <input name="buyer_ref" maxlength="60" placeholder="leer = Kundennummer"></label>
        <label class="field full">Hinweis auf der Rechnung <small class="muted">optional</small><input name="note" maxlength="300"></label>
      </div>`;
}
/** The invoice somebody left to fill in the invoice details; null = nobody did. @type {{ back: () => void }|null} */
let invoiceBizReturn = null;
/** Tax type and the way to the invoice details in the open window. @param {any} p @param {() => any} after @returns {void} */
function invoiceIssueWire(p, after) {
  $('#modal [name="tax_mode"]')?.addEventListener('change', (e) => invoiceIssueTaxModeChanged(/** @type {HTMLInputElement} */ (e.target).value));
  invoiceBizReturnWire(p, after);
}
/** The link to the invoice details remembers this window and the page behind it. @param {any} p @param {() => any} after @returns {void} */
function invoiceBizReturnWire(p, after) {
  $('#modal [data-biz-return]')?.addEventListener('click', () => {
    const from = location.hash;
    /** Back to that page, then the window again. */
    invoiceBizReturn = { back: () => { location.hash = from; setTimeout(() => { invoiceIssueDialog(p, after).catch(fail); }, 0); } };
    window.addEventListener('hashchange', invoiceBizReturnLeft);
  });
}
/** Saved: offer the way back under the form, once. @param {HTMLElement} form @returns {void} */
function invoiceBizReturnShow(form) {
  const way = invoiceBizReturn;
  if (!way || $('[data-biz-back]', form)) return;
  form.insertAdjacentHTML('beforeend', '<button type="button" class="btn" data-biz-back data-css="margin:10px 0 0 8px">← Zurück zur Rechnung</button>');
  $('[data-biz-back]', form).addEventListener('click', () => { invoiceBizReturn = null; way.back(); });
}
/** Somewhere else than the settings: the way back is over. @returns {void} */
function invoiceBizReturnLeft() {
  if (location.hash.startsWith('#settings')) return;
  invoiceBizReturn = null;
  window.removeEventListener('hashchange', invoiceBizReturnLeft);
}
/** Days from one date to another (YYYY-MM-DD), negative if `to` is earlier. @param {string} from @param {string} to @returns {number} */
const invoiceDaysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_DAY);
/** A service date more than a year before or after the invoice date (today) is asked about once. @param {string} day @returns {boolean} true = go on */
function invoiceServiceDateConfirmed(day) {
  if (!day || Math.abs(invoiceDaysBetween(today(), day)) <= INVOICE_YEAR_DAYS) return true;
  const side = day < today() ? 'ein Jahr vor' : 'ein Jahr nach';
  return confirm(`Das Leistungsdatum ${fmtDate(day)} liegt mehr als ${side} dem Rechnungsdatum ${fmtDate(today())}. Stimmt das?`);
}
/** A payment dated long before its invoice is asked about once. @param {string} day @param {string} invoiceDate @returns {boolean} true = go on */
function invoicePaymentDateConfirmed(day, invoiceDate) {
  if (!day || !invoiceDate || invoiceDaysBetween(invoiceDate, day) >= -INVOICE_EARLY_DAYS) return true;
  return confirm(`Das Zahlungsdatum ${fmtDate(day)} liegt mehr als ${INVOICE_EARLY_DAYS} Tage vor dem Rechnungsdatum ${fmtDate(invoiceDate)}. `
    + `Die Jahresliste zählt die Zahlung dann für ${day.split('-')[0]}. Trotzdem eintragen?`);
}
/** What issuing and preview send. @param {{ price_agreed?: number|null }} p @param {Object<string, any>} f form values @returns {object} */
function invoiceIssueBody(p, f) {
  invoiceIssueVatCheck(f);
  return { ...f, price_seen: p.price_agreed ?? undefined };
}
/**
 * “Issue invoice” dialog for a project; after issuing it prints the invoice.
 * @param {Project & { price_agreed?: number|null, invoice_no?: string }} p
 * @param {function(any=): void} after after issuing, gets the new invoice
 * @returns {Promise<void>}
 */
async function invoiceIssueDialog(p, after) {
  let check = { invoice: [], xml: [] }, tx = null;
  try { Object.assign(p, (await api('GET', `projectsummary?id=${p.id}`))[0]); } catch (e) { fail(e); return; } // saved just now: show the stored price
  try { [check, tx] = await Promise.all([api('GET', 'invoices/check'), api('GET', `invoices/tax-mode/${p.id}`).catch(() => null)]); } // null: no abroad choice
  catch (e) { toast(`Pflichtangaben nicht prüfbar (${e.message}). Der Server prüft beim Stellen trotzdem`); }
  formOpenModal({
    title: `Rechnung stellen: ${p.name}`,
    body: invoiceIssueBodyHtml(p, check, tx),
    submitLabel: 'Rechnung stellen',
    /**
     * Issue the invoice for the project and print it right away.
     * @param {Object<string, any>} f form values
     * @returns {Promise<boolean|void>} false = keep the window
     */
    async onSubmit(f) {
      const body = invoiceIssueBody(p, f); if (!invoiceServiceDateConfirmed(f.service_date)) return false;
      const r = await api('POST', `invoices/project/${p.id}`, body);
      toast(`Rechnung ${r.no} gestellt`); p.invoice_no = r.no;
      invoicePrintReceipt(r);
      if (after) after(r); prodiAfterInvoice(p.id, r.no); // the question opens after this window is closed
    },
  });
  invoiceIssueWire(p, after);
  invoicePreviewWire(`project/${p.id}`, (f) => invoiceIssueBody(p, f));
}
/**
 * Tax type changed in the “issue invoice” dialog: adjust gross/net text, net hint and the “tax rate” field.
 * @param {string} mode chosen tax type
 * @returns {void}
 */
function invoiceIssueTaxModeChanged(mode) {
  const isTaxFree = invoiceIsTaxFree(mode);
  const kind = $('#is-kind'); // not there without a price
  if (kind) kind.textContent = isTaxFree ? 'netto, ohne Umsatzsteuer' : 'brutto';
  const warning = $('#is-netwarn');
  if (warning) warning.hidden = !isTaxFree;
  const vatBox = $('#is-vatbox');
  if (vatBox) {
    vatBox.hidden = isTaxFree;
    vatBox.querySelector('select').disabled = isTaxFree; // a hidden required field would block the window without a word
  }
}

/* ---------- View document: print, XML, payments, cancellation, credit note ---------- */
/** When the money is due, or when it came. @param {ReceiptRecord} d @param {InvoiceState} s @returns {string} */
const invoiceDueText = (d, s) => (d.paid_on ? `erhalten am ${fmtDate(d.paid_on)}` : `fällig ${fmtDate(s.due_date || d.due_date)}`);
/**
 * Customer, project, amount, state; for invoices due date and payment status
 * @param {ReceiptRecord} d
 * @param {InvoiceState} s
 * @param {boolean} isInvoice is an invoice
 * @returns {string} HTML
 */
function invoiceReceiptInfoHtml(d, s, isInvoice) {
  const paymentLine = isInvoice ? `<br><span class="small muted">${invoiceDueText(d, s)} · bezahlt ${fmtEur(s.paid || 0)}${invoiceFeesPaidText(s)}${d.credited
    ? ` · gutgeschrieben ${fmtEur(d.credited)}` : ''}${s.open ? ` · <b>offen ${fmtEur(s.open)}</b>` : ''}${s.fees_open ? ` · <b>Mahngebühr offen ${fmtEur(
    s.fees_open)}</b>` : ''}${s.refund_due ? ` · <b class="warn-txt">zu erstatten ${fmtEur(s.refund_due)}</b>` : ''}</span>` : '';
  return `<div class="info-box" data-css="display:block"><b>${esc(d.to && d.to.name ? d.to.name : 'ohne Kunde')}</b>${d.to && d.to.customer_no ? ` <span class="muted">${esc(
    d.to.customer_no)}</span>` : ''}<br>
        ${esc(d.project || '')} · ${fmtDate(d.date)} · <b>${isInvoice ? fmtEur(d.total) : `−${fmtEur(d.total)}`}</b> ${invoicePill({ ...s, type: d.type })}
        ${d.sample ? '<span class="pill warn">Beispiel, keine echte Rechnung</span>' : ''}
        ${d.ref ? `<br><span class="small">zu Rechnung ${esc(d.ref.no)}${d.reason ? `: ${esc(d.reason)}` : ''}</span>` : ''}
        ${paymentLine}</div>`;
}
/**
 * PDF (the usual case, highlighted), print, mail, credit note/cancellation; below them the e-invoice formats
 * @param {ReceiptRecord} d
 * @param {boolean} isInvoice is an invoice
 * @param {boolean} isAdminUser Admin
 * @returns {string} HTML
 */
function invoiceReceiptButtonsHtml(d, isInvoice, isAdminUser) {
  return `<div class="btn-row" data-css="margin:8px 0;flex-wrap:wrap"><button type="button" class="btn sm primary" data-bdl="pdf">${iconHtml('download')} PDF</button>` +
    `<button type="button" class="btn sm" id="receiptdialog-print">${iconHtml('printer')} Drucken</button>${feat('email') && !viewerOnly()
          ? '<button type="button" class="btn sm" id="receiptdialog-mail" data-leave>' + iconHtml('mail') + ' Per E-Mail</button>' : ''}
        ${isInvoice && !d.cancelled_by && isAdminUser
          ? '<button type="button" class="btn sm" id="receiptdialog-credit" data-leave>' + iconHtml('costs') + ' Gutschrift</button>' +
            '<button type="button" class="btn sm danger" id="receiptdialog-cancel" data-leave>Stornieren</button>' : ''}</div>${invoiceReceiptEHtml(d)}`;
}
/** A small-amount invoice without a customer has no e-invoice (as hasNoEInvoice on the server). @param {ReceiptRecord} d @returns {boolean} */
const invoiceHasNoEInvoice = (d) => !!d.small_amount && !d.to?.name;
/** The two e-invoice downloads, each with what it is for; a document without an e-invoice says so. @param {ReceiptRecord} d @returns {string} HTML */
function invoiceReceiptEHtml(d) {
  if (invoiceHasNoEInvoice(d)) return '<p class="small muted" data-css="margin:8px 0">Ohne Kunde gibt es bei einer Kleinbetragsrechnung keine E-Rechnung.</p>';
  const why = d.einvoice_why || {};
  return `<p class="small muted" data-css="margin:8px 0 4px">E-Rechnung, wenn der Kunde eine verlangt:</p>
      <div class="btn-row" data-css="margin-bottom:8px;flex-wrap:wrap"><button type="button" class="btn sm" data-bdl="pdf?zugferd=1"${why.zugferd ? ' disabled' : ''}>${
        iconHtml('download')} ZUGFeRD: PDF mit Daten, für Firmen</button>
      <button type="button" class="btn sm" data-bdl="xml"${why.xrechnung ? ' disabled' : ''}>${iconHtml('download')} XRechnung: nur Daten, für Behörden</button></div>${
    invoiceEWhyHtml(Object.values(why))}`;
}
/**
 * What the e-invoice lacks, in the server's words, and the way to where it is entered.
 * @param {Array<{ message: string, gaps: string[] }>} why
 * @returns {string} HTML
 */
function invoiceEWhyHtml(why) {
  if (!why.length) return '';
  const gaps = why.flatMap((w) => w.gaps), ofCustomer = (g) => g.includes('des Kunden');
  const links = [gaps.some(ofCustomer) && feat('customers') ? '<a class="btn sm" href="#customers">Kunden öffnen</a>' : '',
    gaps.some((g) => !ofCustomer(g)) && isAdmin() ? '<a class="btn sm" href="#settings?g=invoice&f=biz-form">Rechnungsangaben öffnen</a>' : ''].join('');
  return `${why.map((w) => `<p class="small warn-txt" data-css="margin:4px 0">${esc(w.message)}</p>`).join('')}
    ${links ? `<div class="btn-row" data-css="margin-bottom:8px;flex-wrap:wrap">${links}</div>` : ''}`;
}
/**
 * withdrawn payments stay visible (grey), the counter entry stands next to it
 * @param {ReceiptRecord} d
 * @param {boolean} isAdminUser Admin
 * @returns {string} HTML
 */
function invoicePaymentsHtml(d, isAdminUser) {
  const payments = d.payments || [];
  /** Row of a payment. */
  const row = (p) => {
    const isReversed = payments.some((q) => q.reversed_of === p.id);
    return `<div class="item pay-row" data-css="padding:6px 10px"><span class="grow small${
      isReversed ? ' muted' : ''}">${fmtDate(p.date)} · ${esc(p.method || '')}${p.note ? ` · ${esc(
      p.note)}` : ''}${isReversed ? ' · zurückgenommen' : ''}</span><b>${fmtEur(p.amount)}</b>
        ${isAdminUser && p.amount > 0 && !isReversed
          ? `<button type="button" class="btn sm" data-payrev="${p.id}" data-leave title="Gegenbuchung: die Zahlung bleibt nachvollziehbar">Zurücknehmen</button>` : ''}</div>`;
  };
  return `<div class="card">${payments.map(row).join('') || '<div class="empty small">Noch keine.</div>'}</div>`;
}
/** What the suggested payment consists of while a dunning fee is open; '' without one. @param {InvoiceState} s @returns {string} */
function invoiceFeeSplitHtml(s) {
  if (!s.fees_open) return '';
  const text = s.open ? `Der Betrag enthält ${fmtEur(s.open)} zur Rechnung und ${fmtEur(s.fees_open)} Mahngebühr.` : 'Der Betrag ist die offene Mahngebühr.';
  return `<div class="small muted" id="receiptdialog-split" data-css="grid-column:1/-1">${text}</div>`;
}
/**
 * Enter a payment (invoice) or a refund to the customer (cancellation/credit note); prefilled with the open amount plus open dunning fees
 * @param {InvoiceState} s
 * @param {boolean} isInvoice is an invoice
 * @returns {string} HTML
 */
function invoicePayFormHtml(s, isInvoice) {
  const claim = roundCent((s.open || 0) + (s.fees_open || 0));
  const amount = invoiceInputNum((isInvoice ? claim : s.refund_due) || '');
  return `<div class="form-grid" data-css="margin-top:8px" id="receiptdialog-payform">
        <label class="field">Betrag (€)<input name="pay_amount" inputmode="decimal" value="${amount}"></label>
        <label class="field">Datum<input type="date" name="pay_date" value="${today()}"${dateAttrs()}></label>
        <label class="field">Art<select name="pay_method">${INVOICE_PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></label>
        <label class="field">Notiz<input name="pay_note" maxlength="200"></label>${isInvoice ? invoiceFeeSplitHtml(s) : ''}
        <button type="button" class="btn sm primary full" id="receiptdialog-pay">${isInvoice ? '+ Zahlung eintragen' : '+ Rückzahlung eintragen'}</button>${
          isInvoice ? '' : '<div class="small warn-txt" id="receiptdialog-early" data-css="grid-column:1/-1" hidden>Das Datum liegt vor diesem Beleg. ' +
            'Die Jahresliste zählt die Rückzahlung an diesem früheren Tag.</div>'}</div>`;
}
/**
 * A refund may be dated before its document (bank statement). Show the hint of the form while the date lies before the document.
 * @param {string} docDate
 * @returns {void}
 */
function invoiceWireEarlyHint(docDate) {
  $('#modal [name="pay_date"]')?.addEventListener('input', (e) => {
    const day = /** @type {HTMLInputElement} */ (e.target).value;
    /** @type {HTMLElement} */ ($('#receiptdialog-early')).hidden = !day || day >= docDate;
  });
}
/**
 * View document: print, download, payments, cancellation, credit note.
 * @param {number} id document ID
 * @param {function(): void} after after changes
 * @returns {Promise<void>}
 */
async function invoiceReceiptDialog(id, after) {
  let d;
  try { d = await api('GET', `invoices/${id}`); } catch (e) { fail(e); return; }
  const s = d.state || {}, isInvoice = d.type === 'invoice';
  // run-off mode (invoices switched off): an admin can still book open invoices as paid and send reminders, nothing more
  const runout = !feat('invoicing');
  // nothing to refund: the server would refuse every amount. A dunning fee can be open although the invoice is paid or cancelled
  const canPay = runout ? isInvoice && s.open > 0 && isAdmin() : isInvoice ? s.open > 0 || s.fees_open > 0 : !!d.ref && s.refund_due > 0;
  // only an admin may withdraw cancellation, credit note and payment (the server checks this too); in run-off mode only
  // withdrawing an accidentally booked payment remains
  const isAdminUser = isAdmin() && !runout;
  formOpenModal({
    title: `${d.title} ${d.no}`,
    body: `${invoiceReceiptInfoHtml(d, s, isInvoice)}
      ${invoiceReceiptButtonsHtml(d, isInvoice, isAdminUser)}
      <div class="section-title"><span>${isInvoice ? 'Zahlungen' : 'Rückzahlungen an den Kunden'}</span></div>
      ${invoicePaymentsHtml(d, isAdminUser || (runout && isAdmin() && isInvoice && !d.cancelled_by))}
      ${canPay ? invoicePayFormHtml(s, isInvoice) : ''}
      <div id="receiptdialog-dun"></div>
      ${invoiceRelatedHtml(d)}`,
    submitLabel: 'Schließen', cancelLabel: 'Abbrechen', onSubmit() {},
  });
  invoiceWireReceiptDialog(d, id, after);
  invoiceWireReceiptRelated(d, id, after);
}
/**
 * Wire up related documents, project and reminders in the document dialog.
 * @param {ReceiptRecord} d
 * @param {number} id
 * @param {function(): void} after after changes
 * @returns {void}
 */
function invoiceWireReceiptRelated(d, id, after) {
  $$('#modal [data-brel]').forEach((b) => b.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => invoiceReceiptDialog(Number(b.dataset.brel), after), 0);
  }));
  $('#receiptdialog-project')?.addEventListener('click', () => {
    formModal.close();
    setTimeout(() => projectOpen(d.project_id, after || (() => route())).catch(fail), 0);
  });
  // reminders of this invoice and – if it is overdue – the “create reminder” button (reminder.js)
  if (d.type === 'invoice') dunningInvoiceDraw($('#receiptdialog-dun'), id, d.no, () => { if (after) after(); });
}
/**
 * Related items in the document dialog: cancellations/credit notes of the invoice or the reference invoice, and the project.
 * @param {ReceiptRecord} d
 * @returns {string} HTML (empty if there is nothing)
 */
function invoiceRelatedHtml(d) {
  const related = d.related || [];
  const projectButton = d.project_id ? '<div class="btn-row" data-css="margin-top:6px">'
    + '<button type="button" class="btn sm" id="receiptdialog-project" data-leave>' + iconHtml('projects') + ' Projekt öffnen</button></div>' : '';
  if (!related.length && !projectButton) return '';
  /** Row of a related document. */
  const row = (r) => `<button type="button" class="item pick" data-brel="${r.id}" data-leave><span class="grow"><b>${esc(r.title)} ${esc(r.no)}</b><div class="line2">${fmtDate(
    r.date)}</div></span><span class="price">${r.type === 'invoice' ? fmtEur(r.total) : `−${fmtEur(r.total)}`}</span></button>`;
  const list = related.length ? `<div class="card">${related.map(row).join('')}</div>` : '';
  return `<div class="section-title"><span>Zugehörige Belege und Projekt</span></div>${list}${projectButton}`;
}
/** Wire up the buttons in the document dialog. @param {ReceiptRecord} d @param {number} id @param {function(): void} after @returns {void} */
function invoiceWireReceiptDialog(d, id, after) {
  const reopen = () => { if (after) after(); invoiceReceiptDialog(id, after); };
  $('#receiptdialog-print').addEventListener('click', () => invoicePrintReceipt(d));
  if (d.type !== 'invoice') invoiceWireEarlyHint(d.date);
  $('#receiptdialog-mail')?.addEventListener('click', () => {
    formModal.close();
    invoiceMailReceiptDialog(d, id).catch(fail);
  });
  // Download: PDF, ZUGFeRD (PDF with XML) or XRechnung (XML) – if details are missing, the server's message appears instead of a broken file
  $$('#modal [data-bdl]').forEach((b) => b.addEventListener('click', () => invoiceReceiptDownload(`invoices/${id}/${b.dataset.bdl}`, `${d.title.replace(/\s+/g,
    '')}_${d.no}${b.dataset.bdl === 'xml' ? '.xml' : '.pdf'}`)));
  $('#receiptdialog-pay')?.addEventListener('click', lockedClick(() => invoiceAddPayment(d, id, after)));
  $$('[data-payrev]').forEach((b) => b.addEventListener('click', () => invoiceReversePaymentDialog(d, b.dataset.payrev, reopen)));
  $('#receiptdialog-cancel')?.addEventListener('click', () => {
    formModal.close();
    invoiceCancelDialog(d, id, after);
  });
  $('#receiptdialog-credit')?.addEventListener('click', () => {
    formModal.close();
    invoiceCreditDialog(d, id, after);
  });
}
/**
 * A booking from a window of a document. If the document changed meanwhile, the server refuses: say why and show it again, with the figures of now.
 * @param {string} path
 * @param {Object<string, any>} body
 * @param {{ d: ReceiptRecord, id: number, after: function(): void }} shown the document as the window showed it
 * @returns {Promise<any>} the answer, null if refused
 */
async function invoiceBookSeen(path, body, { d, id, after }) {
  try { return await api('POST', path, { ...body, seen: d.seen }); } catch (e) {
    if (e.status !== 409) throw e;
    fail(e);
    formNext(() => invoiceReceiptDialog(id, after)); // once this window has closed
    return null;
  }
}
/**
 * Enter the payment from the form and reopen the dialog.
 * @param {ReceiptRecord} d document of the dialog; a refund has no question about old dates
 * @param {number} id
 * @param {function(): void} after
 * @returns {Promise<void>}
 */
async function invoiceAddPayment(d, id, after) {
  const value = (name) => inputValue(`#receiptdialog-payform [name="${name}"]`);
  if (!invoicePaymentDateConfirmed(value('pay_date'), d.type === 'invoice' ? d.date : '')) return;
  const body = { amount: value('pay_amount'), date: value('pay_date'), method: value('pay_method'), note: value('pay_note') };
  const close = formOwnWindow();
  try {
    const booked = await invoiceBookSeen(`invoices/${id}/payment`, body, { d, id, after });
    if (booked) toast('Zahlung eingetragen');
    if (!close() || !booked) return; // refused: invoiceBookSeen shows the document again
    if (after) after();
    invoiceReceiptDialog(id, after);
  } catch (e) { fail(e); }
}
/**
 * The invoice says the money was received and stays as it is: ask before a payment is withdrawn.
 * @param {ReceiptRecord} d document of the payment
 * @returns {boolean} go on
 */
function invoiceReversalConfirmed(d) {
  if (!(d.paid_on || d.prepaid) || d.cancelled_by) return true;
  const says = d.paid_on ? '„Betrag erhalten“' : 'ein schon erhaltener Betrag';
  return confirm(`Auf der Rechnung steht ${says}. Storniere sie und stell sie neu, sonst liest dein Kunde etwas Falsches. Trotzdem zurücknehmen?`);
}
/**
 * “Withdraw payment” dialog (counter entry with reason), after the question of invoiceReversalConfirmed.
 * @param {ReceiptRecord} d document of the payment
 * @param {string} paymentId payment ID from data-payrev
 * @param {function(): void} reopen reopen the document dialog
 * @returns {void}
 */
function invoiceReversePaymentDialog(d, paymentId, reopen) {
  if (!invoiceReversalConfirmed(d)) return;
  formModal.close();
  formOpenModal({
    title: 'Zahlung zurücknehmen',
    body: `<p class="small" data-css="margin-top:0">Die App löscht die Zahlung nicht. Sie hebt sie mit einer Gegenbuchung (−Betrag, mit dem Datum der ursprünglichen
      Zahlung) auf, so bleibt nachvollziehbar, was passiert ist.</p>
        <label class="field full">Grund<input name="reason" maxlength="150" placeholder="z. B. doppelt erfasst, Lastschrift zurückgegeben"></label>`,
    submitLabel: 'Zurücknehmen',
    /**
     * Withdraw the payment with a reason.
     * @param {Object<string, any>} f form values (reason)
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      await api('POST', `invoices/payment/${paymentId}`, f);
      toast('Zahlung zurückgenommen');
      reopen();
    },
  });
}
/**
 * Checkbox “keep reminder fees” in the cancellation dialog: by default the fees lapse with the invoice and all
 * payments are refunded; keep them only if the customer was really in default.
 * @param {number} fees reminder fees so far
 * @returns {string} HTML
 */
function invoiceCancelFeesHtml(fees) {
  return `<label class="check full"><input type="checkbox" name="keep_fees" value="1"> Mahngebühren (${fmtEur(fees)}) einbehalten (Kunde war im Verzug)</label>
        <p class="muted small" data-css="margin:2px 0 0">Ohne Haken entfallen die Mahngebühren, und du erstattest alle Zahlungen. Frag im Zweifel die Steuerberatung.</p>`;
}
/** What happens to money received when the invoice is cancelled. @param {number} paid @returns {string} */
const invoiceKeptMoneyHint = (paid) => ` Der Kunde hat schon ${fmtEur(paid)} gezahlt. Eine neue Rechnung rechnet das Geld an. `
  + 'Zahlst du es zurück, trägst du das bei der Stornorechnung ein.';

/**
 * “Cancel invoice” dialog – creates a cancellation invoice and prints it.
 * @param {ReceiptRecord} d
 * @param {number} id
 * @param {function(): void} after
 * @returns {void}
 */
function invoiceCancelDialog(d, id, after) {
  const paid = (d.state || {}).paid, fees = (d.state || {}).fees || 0;
  formOpenModal({
    title: `Rechnung ${d.no} stornieren`,
    body: `<p class="small" data-css="margin-top:0">Die App erstellt eine <b>Stornorechnung</b> mit eigener Nummer über ${fmtEur(d.total - (d.credited || 0))}${d.credited
      ? ' (Rechnungsbetrag abzüglich Gutschriften)' : ''}. Die Rechnung bleibt erhalten, das Projekt ist danach wieder frei für eine neue Rechnung.${
        paid ? invoiceKeptMoneyHint(paid) : ''}</p>
        <label class="field full">Grund<input name="reason" maxlength="200" required placeholder="z. B. falscher Betrag, Ware zurückgegeben"></label>
        ${fees > 0 ? invoiceCancelFeesHtml(fees) : ''}`,
    submitLabel: 'Stornorechnung erstellen',
    /**
     * Create the cancellation invoice and print it.
     * @param {Object<string, any>} f form values (reason, fees)
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      const r = await invoiceBookSeen(`invoices/${id}/cancel`, f, { d, id, after });
      if (!r) return;
      toast(`Stornorechnung ${r.no} erstellt`);
      invoicePrintReceipt(r);
      if (after) after();
      prodiAfterCancel(id); // asks after this window is closed
    },
  });
}
/**
 * “Credit note” dialog for a partial amount – creates the credit note and prints it.
 * @param {ReceiptRecord} d
 * @param {number} id
 * @param {function(): void} after
 * @returns {void}
 */
function invoiceCreditDialog(d, id, after) {
  const amountKind = d.small ? '' : invoiceIsTaxFree(d.tax_mode) ? 'netto, steuerfrei ' : 'brutto ';
  formOpenModal({
    title: `Gutschrift zu Rechnung ${d.no}`,
    body: `<p class="small" data-css="margin-top:0">Für einen Teilbetrag, z. B. Preisnachlass wegen Mängeln oder ein zurückgegebenes Teil. Höchstens ${fmtEur(d.total - (d.credited
      || 0))}. Für den ganzen Betrag lieber stornieren.</p>
        <div class="form-grid"><label class="field">Betrag ${amountKind}(€)<input name="amount" inputmode="decimal" required></label>
        <label class="field full">Grund<input name="reason" maxlength="200" required placeholder="z. B. Preisnachlass wegen Kratzern"></label></div>`,
    submitLabel: 'Gutschrift erstellen',
    /**
     * Create the credit note and print it.
     * @param {Object<string, any>} f form values (amount, reason)
     * @returns {Promise<void>}
     */
    async onSubmit(f) {
      const r = await invoiceBookSeen(`invoices/${id}/credit-note`, f, { d, id, after });
      if (!r) return;
      toast(`Gutschrift ${r.no} erstellt`);
      invoicePrintReceipt(r);
      if (after) after();
    },
  });
  invoicePreviewWire(`credit-note/${id}`, (f) => f);
}

/* ---------- in the project: documents ---------- */
/**
 * Buttons for quote/invoice and the documents of a project.
 * @param {Project & { invoice_no?: string }} p
 * @returns {Promise<string>} HTML
 */
async function invoiceProjectDocsHtml(p) {
  if (!p.id || !feat('invoicing') || viewerOnly()) return '';
  let list = [], missing = '';
  // without a document list the buttons and a note – the rest of the project dialog should not fail because of it
  try { list = await api('GET', `invoices/project/${p.id}`); } catch { missing = '<p class="small warn-txt">Die Belege konnten nicht geladen werden.</p>'; }
  const offerButtons = `<button type="button" class="btn sm" id="pd-offer" data-leave>${iconHtml('printer')} Angebot drucken</button>` +
    `<button type="button" class="btn sm" id="pd-offer-pdf" data-leave>` +
    `${iconHtml('download')} Angebot als PDF</button>${feat('quote_photos') ? '<button type="button" class="btn sm" id="pd-photos" data-leave>' + iconHtml('camera') +
      ' Produktfotos …</button>' : ''}${feat('email')
      ? '<button type="button" class="btn sm" id="pd-offer-mail" data-leave>' + iconHtml('mail') + ' Angebot per E-Mail</button>' : ''}` +
    `<button type="button" class="btn sm primary" id="pd-issue" data-leave>` +
        `${iconHtml('invoices')} Rechnung stellen</button>`;
  /** Entry of a document. */
  const row = (r) => `<button type="button" class="item pick" data-receipt="${r.id}" data-leave><span class="grow"><b>${esc(r.title)} ${esc(r.no)}</b><div class="line2">${fmtDate(
    r.date)}${r.type === 'invoice' && r.open ? ` · offen ${fmtEur(r.open)}` : ''}</div></span>
      <span class="price-box"><span class="price">${invoiceMoney(r)}</span>${invoicePill(r)}${invoiceFeesOpenHtml(r)}</span></button>`;
  return `${testModeNoteHtml()}<div class="btn-row" data-css="margin-top:8px;flex-wrap:wrap">
      ${p.invoice_no ? '' : offerButtons}</div>
    ${list.length ? `<div class="card" data-css="margin-top:8px">${list.map(row).join('')}</div>` : missing}`;
}
/**
 * Values for the quote: from the currently open calculation (if for this project), otherwise empty (then the agreed price applies).
 * @param {Project} p
 * @returns {Record<string, any>}
 */
function invoiceOfferBody(p) {
  /** @type {any} */
  const quote = window.lastQuote && window.lastQuote.project_id === p.id ? window.lastQuote : null;
  if (!quote) return {};
  const extras = feat('sales_channels') ? { channel: quote.channel || '', packaging: quote.packaging || 0 } : {};
  return { total: quote.grand || quote.total, qty: quote.qty, vat: quote.vat, ...extras };
}
/** Wire up the buttons of the documents in the project dialog. @param {Project} p @param {function(): void} after @returns {void} */
function invoiceWireProjectDocs(p, after) {
  $('#pd-issue')?.addEventListener('click', () => { formModal.close(); invoiceIssueDialog(p, after); });
  $('#pd-offer')?.addEventListener('click', lockedClick(async () => invoicePrintReceipt(await api('POST', `invoices/quote/${p.id}`, invoiceOfferBody(p)))));
  $('#pd-photos')?.addEventListener('click', () => { formModal.close(); qphotoOpen(p); });
  $('#pd-offer-pdf')?.addEventListener('click', () => invoiceReceiptDownload(`invoices/quote/${p.id}?pdf=1`, `Angebot_${p.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`,
    invoiceOfferBody(p)));
  $('#pd-offer-mail')?.addEventListener('click', lockedClick(async () => {
    const close = formOwnWindow();
    try {
      const body = invoiceOfferBody(p);
      const offer = await api('POST', `invoices/quote/${p.id}`, body);
      if (!close()) return;
      await invoiceMailReceiptDialog(offer, null, { projectId: p.id, body });
    } catch (e) { fail(e); }
  }));
  $$('#modal [data-receipt]').forEach((b) => b.addEventListener('click', () => {
    formModal.close();
    invoiceReceiptDialog(Number(b.dataset.receipt), after);
  }));
}
