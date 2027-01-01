// Invoices, cancellation invoices and credit notes (invoice corrections) – function 'invoicing'.
// Every document gets a number from the same number range (YYYY-NNN, starting at 001 each year, never duplicated) and is frozen
// on creation (invoices.data): reprints and XRechnung always show exactly this state.
//   GET  invoices/check                   → missing mandatory details (Settings › Invoice details)
//   GET  invoices/project/<pid>           → all documents of the project
//   POST invoices/project/<pid>           → issue invoice { service_date, buyer_ref?, note? }
//   POST invoices/preview/project/<pid>   → the same document without number, nothing stored (?pdf=1; also preview/credit-note/<id>)
//   POST invoices/quote/<pid>             → offer (preview only, not saved) { total?, qty?, vat? }; total is ignored while a price is agreed
//   GET  invoices/<id>                    → document (frozen)
//   GET  invoices/<id>/xml                → XRechnung 3.0 (UBL 2.1): Invoice 380 or CreditNote 381
//   GET  invoices/<id>/pdf[?zugferd=1]    → document as PDF/A-3, with ?zugferd=1 incl. e-invoice (CII, Factur-X EN 16931)
//   GET  invoices/<id>/cii                → only the ZUGFeRD XML (for checking)
//   POST invoices/quote/<pid>?pdf=1       → offer as PDF
//   POST invoices/<id>/cancel { reason }  → cancellation invoice for the full amount; the project is free again afterwards
//   POST invoices/<id>/credit-note { amount, reason } → credit note (partial amount, refers to the invoice; if it makes the invoice 'paid', the project too – F9b-02)
// Mandatory details under § 14 Abs. 4 UStG; small-amount invoice up to 250 € gross (§ 33 UStDV) without recipient and tax number;
// small business (§ 19 UStG) without tax shown, with a notice. No tax advice.
// Split into: invoice-basics.js (document types, tax modes, countries), invoice-blocks.js (seller, buyer,
// mandatory details, lines), invoice-issue.js (invoice, cancellation, credit note, offer), invoice-payments.js
// (payments, status), invoice-book.js (outgoing invoice ledger, yearly list), payment-tax.js (VAT per payment), invoice-output.js (XML, PDF),
// invoice-ubl.js (XRechnung) and invoice-cii.js (ZUGFeRD). This file: tables and routes.
//
// WARNING when changing: XRechnung (UBL) and ZUGFeRD (CII) are approved by the KoSIT validator. Do not 'improve' the order of elements,
// rounding (round2, tax from the gross amount) and number assignment without checking again.
import { attachmentHeader } from '../util/util.js';
import { TYPES, TAX_MODES, countryCode, vatCountry, taxModeFor, mwstWithSource, netOutGross, vatAnswered } from './invoice-basics.js';
import { usageKindOut } from '../core/features.js';
import { createReceiptBlocks } from './invoice-blocks.js';
import { createReceiptCreation } from './invoice-issue.js';
import { createPayments } from './invoice-payments.js';
import { createInvoiceBook } from './invoice-book.js';
import { createInvoiceSelection } from './invoice-selection.js';
import { createReceiptOutput, fileBase } from './invoice-output.js';
import { withQuotePhotos } from './quote-photos.js';
import { agreedPrice } from './agreed-price.js';
import { TEST_PREFIX, testActive } from './test-data.js';
import { findFonts } from '../pdf/ttf.js';
import { ledgerDownloadName } from '../util/user-file-names.js';
import { mustHaveRow } from '../http/http-error.js';

export { TAX_MODES, countryCode, vatCountry };

/** States of an invoice on which money is still expected (lib/billing/invoice-payments.js statusLabel) */
const OPEN_STATES = ['open', 'partly_paid', 'overdue'];
/** Amount with which checkResponse queries the mandatory details of a normal (not small-amount) invoice */
const CHECK_AMOUNT = 1000;

/**
 * @typedef {object} ReceiptData  Frozen document (invoices.data, version v: 2)
 * @property {string} type       invoice | cancellation | credit note | offer (| reminder, only in the PDF)
 * @property {string} title
 * @property {string} no         Document number YYYY-NNN
 * @property {object} from       Seller (see seller())
 * @property {object} to         Buyer (see buyer())
 * @property {Array<object>} lines  Lines { pos, text, sub, qty, unit, piece, piece_gross, net, total }
 * @property {number} vat        VAT rate in percent
 * @property {number} net
 * @property {number} tax
 * @property {number} total
 */

/**
 * Notice for "I sell" without an answered tax rate (existing installations; they are not asked).
 * @param {Record<string, any>} st settings
 * @returns {string} text or ''
 */
function vatHint(st) {
  return usageKindOut(st) === 'selling' && !vatAnswered(st) ? 'Du hast „Ich verkaufe“ gewählt, aber noch keinen Steuersatz festgelegt. Trag ihn unter '
    + 'Einstellungen › Preise für die Berechnung ein (MwSt. in der Kalkulation) oder hake hier „Kleinunternehmer“ an. Im Zweifel fragst du deine Steuerberatung.' : '';
}
/** Header data of a document. @param {any} inv row @param {Record<string, any>} d its frozen data @returns {Record<string, any>} */
const headerOf = (inv, d) => ({ id: inv.id, no: inv.no, type: inv.type, title: d.title, to: d.to || {}, total: inv.total,
  ...(d.sample ? { sample: true } : {}) });

/**
 * Related documents: for an invoice its cancellation invoices and credit notes, for a correction document the invoice and the
 * other corrections for it.
 * @param {import('../core/types.js').Db} db
 * @param {any} inv Document
 * @returns {Record<string, any>[]}
 */
function relatedOf(db, inv) {
  const refId = inv.ref_id || 0;
  return db.prepare('SELECT id, no, type, date, total FROM invoices WHERE id <> ? AND (ref_id = ? OR id = ? OR ref_id = ?) ORDER BY id').all(inv.id, inv.id, refId, refId)
    .map((r) => ({ ...r, title: TYPES[r.type].title }));
}

/**
 * The check a booking from a window passes. The window sends the mark it was drawn with: another device may have booked since,
 * then nothing is added unseen. The mark holds the money figures, so it changes with every payment, refund, credit note,
 * cancellation and dunning fee.
 * @param {object} deps
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {import('../core/types.js').ReadBodyFn} deps.readBody
 * @param {(inv: any) => any} deps.stateOf
 * @param {(id: number) => any} deps.getInv
 * @param {(id: number) => number} deps.credited
 */
function createSeenCheck({ HttpError, readBody, stateOf, getInv, credited }) {
  /** The mark of a document as it is now. @param {any} inv @returns {string} */
  const mark = (inv) => {
    const s = stateOf(inv);
    return [s.paid, s.open, s.refund_due, s.fees, s.fees_open, inv.cancelled_by, inv.type === 'invoice' ? credited(inv.id) : 0].join('|');
  };
  /** The body of a booking; 409 if the document has changed. @param {any} req @param {number} id @returns {Promise<any>} */
  const body = async (req, id) => {
    const sent = await readBody(req);
    if (sent.seen !== undefined && sent.seen !== mark(getInv(id))) {
      throw new HttpError(409, 'Am Beleg hat sich inzwischen etwas geändert, zum Beispiel durch eine Zahlung. Prüf die Zahlen und versuch es noch einmal.');
    }
    return sent;
  };
  return { mark, body };
}

/**
 * POST invoices/preview/project/<pid> or .../credit-note/<invoice>: the document as it would be, as data or with ?pdf=1 as PDF. Stores nothing.
 * Its own path, so that a server without previews answers 404 instead of issuing.
 * @param {{ places: Record<string, any>, withLogo: Function, output: Record<string, any>, HttpError: any, readBody: Function, send: Function, sendFile: Function }} deps
 * @param {any} req
 * @param {any} res
 * @param {string} kind
 * @param {URL} url
 * @returns {Promise<void>}
 */
async function sendPreview({ places, withLogo, output, HttpError, readBody, send, sendFile }, req, res, kind, url) {
  const draw = { project: places.previewInvoice, 'credit-note': places.previewCreditNote }[kind];
  if (!draw) throw new HttpError(404, 'Nicht gefunden');
  const doc = withLogo(draw(Number(url.pathname.split('/').pop()), await readBody(req)));
  if (url.searchParams.get('pdf') !== '1') { send(res, 200, doc); return; }
  const r = output.previewPdf(doc);
  sendFile(res, 'application/pdf', attachmentHeader(r.name), r.pdf);
}
/**
 * Invoice module: create documents, output (XML/PDF), payments, outgoing invoice ledger.
 * @param {object} deps  { db, HttpError, send, readBody, getSettings, today, transaction, dataDir, featOn }
 *   featOn: function switch – 'New invoice' only looks up customers with the function 'customers'
 * @returns {Record<string, any>} Routes and helpers (see return value at the end)
 */
export function createInvoice({ db, HttpError, send, readBody, getSettings, today, transaction, dataDir = null, featOn = () => true }) {
  const blocks = createReceiptBlocks({ db, HttpError, getSettings, today });
  const { withLogo, seller, buyer, missing, projectOf, customerFrom, getInv, dataOf, credited } = blocks;
  // all or nothing (invoice + project, cancellation + mark, payment + 'paid') – shared helper from server.js
  const places = createReceiptCreation({ db, HttpError, today, transaction, blocks: { ...blocks, HttpError, getSettings, featOn, db } });
  const paymentApi = createPayments({ db, HttpError, today, transaction, getInv });
  const { loadMaps, status, payments } = paymentApi;
  const invoiceBook = createInvoiceBook({ db, status, loadMaps });
  const invoiceSelection = createInvoiceSelection({ db });
  const output = createReceiptOutput({ HttpError, getSettings, dataDir, blocks, offer: withQuotePhotos(db, featOn, places.offer) }); // quote with the product photos
  createTables();

  // ---------- Tables and one-time imports ----------
  /**
   * Returns: create tables and import older data once (order matters)
   * @returns {void} create tables and import older data once (order matters)
   */
  function createTables() {
    db.exec(`CREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL UNIQUE, type TEXT NOT NULL,
      project_id INTEGER, customer_id INTEGER, date TEXT NOT NULL, total REAL NOT NULL DEFAULT 0, ref_id INTEGER, cancelled_by INTEGER,
      data TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    // Payments: money received for an invoice, or money paid back for a cancellation/credit note
    db.exec(`CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL,
      method TEXT, note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    importLegacyInvoices();
    if (!hasColumn('payments', 'reversed_of')) db.exec('ALTER TABLE payments ADD COLUMN reversed_of INTEGER');
    // Logos of the documents (once per image) and due date as its own column (status/lists without reading the whole document)
    db.exec('CREATE TABLE IF NOT EXISTS invoice_logos (hash TEXT PRIMARY KEY, data TEXT NOT NULL)');
    if (!hasColumn('invoices', 'due_date')) transaction(addDueDateAndMoveLogos);
    if (!hasColumn('invoices', 'keep_fees')) db.exec('ALTER TABLE invoices ADD COLUMN keep_fees INTEGER'); // cancellation that keeps the dunning fees
    db.exec('CREATE INDEX IF NOT EXISTS payments_inv ON payments(invoice_id)');
    // Every document number ever issued stays here, even if the document is deleted (remove sample data, reset):
    // unique key, entered by trigger on creation – number assignment skips everything listed here (F8-1)
    db.exec(`CREATE TABLE IF NOT EXISTS invoice_numbers_issued (no TEXT PRIMARY KEY, issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TRIGGER IF NOT EXISTS invoice_number_remember AFTER INSERT ON invoices
        BEGIN INSERT OR IGNORE INTO invoice_numbers_issued (no) VALUES (NEW.no); END;
      INSERT OR IGNORE INTO invoice_numbers_issued (no) SELECT no FROM invoices WHERE no NOT LIKE '${TEST_PREFIX}%';`);
    if (!hasColumn('invoices', 'is_test')) db.exec('ALTER TABLE invoices ADD COLUMN is_test INTEGER'); // test mode, deleted again when going live
    db.exec('CREATE INDEX IF NOT EXISTS invoices_project ON invoices(project_id)');
    db.exec('CREATE INDEX IF NOT EXISTS invoices_customer ON invoices(customer_id)');
    db.exec('CREATE INDEX IF NOT EXISTS invoices_ref ON invoices(ref_id)');
  }
  /**
   * Checks whether the table already has the column.
   * @param {string} table
   * @param {string} column
   * @returns {boolean} does the column already exist?
   */
  function hasColumn(table, column) { return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column); }
  /** Import invoices that were stored only in the project, once; if the project was marked 'paid', import the payment as well. @returns {void} */
  function importLegacyInvoices() {
    const legacy = db.prepare('SELECT * FROM projects WHERE invoice_no IS NOT NULL AND invoice_no NOT IN (SELECT no FROM invoices)').all();
    if (!legacy.length) return;
    transaction(() => { for (const p of legacy) importLegacyInvoice(p); });
  }
  /**
   * Import an invoice from an old project (invoice number only) as a document.
   * @param {any} p Project with invoice number
   * @returns {void}
   */
  function importLegacyInvoice(p) {
    const invoiceId = Number(db.prepare('INSERT INTO invoices (no, type, project_id, customer_id, date, total, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(p.invoice_no, 'invoice', p.id, p.customer_id, p.invoice_date || today(), Number(p.price_agreed) || 0, p.invoice_data || null).lastInsertRowid);
    if (!p.paid || !(Number(p.price_agreed) > 0)) return;
    db.prepare('INSERT INTO payments (invoice_id, date, amount, method, note) VALUES (?, ?, ?, ?, ?)')
      .run(invoiceId, p.paid_at || p.invoice_date || today(), Number(p.price_agreed), 'Sonstiges', 'übernommen, Projekt war als bezahlt markiert');
  }
  /** Existing documents: move the logo out, take over the due date as a column; the duplicate copy in the project is dropped. @returns {void} */
  function addDueDateAndMoveLogos() {
    db.exec('ALTER TABLE invoices ADD COLUMN due_date TEXT');
    for (const row of db.prepare('SELECT id, data FROM invoices WHERE data IS NOT NULL').all()) {
      let data;
      try { data = JSON.parse(row.data); } catch { continue; } // unreadable old document stays as it is
      if (data && data.from && String(data.from.logo || '').startsWith('data:')) data.from.logo = blocks.logoRef(data.from.logo);
      db.prepare('UPDATE invoices SET data = ?, due_date = ? WHERE id = ?').run(JSON.stringify(data), (data && data.due_date) || null, row.id);
    }
    db.exec('UPDATE projects SET invoice_data = NULL WHERE invoice_data IS NOT NULL');
  }

  /** All documents of a project with status. @param {number} pid @returns {Record<string, any>[]} */
  function list(pid) {
    const maps = loadMaps();
    return db.prepare('SELECT * FROM invoices WHERE project_id = ? ORDER BY id').all(pid)
      .map((r) => ({ id: r.id, no: r.no, type: r.type, title: TYPES[r.type].title, date: r.date, total: r.total, ref_id: r.ref_id, cancelled_by: r.cancelled_by,
        credited: r.type === 'invoice' ? credited(r.id) : 0, ...status(r, maps) }));
  }
  // ---------- Routes ----------
  /**
   * File as response (do not cache).
   * @param {any} res
   * @param {string} contentType
   * @param {string} disposition
   * @param {string|Buffer} body
   * @returns {void}
   */
  function sendFile(res, contentType, disposition, body) {
    res.writeHead(200, { 'Content-Type': contentType, 'Content-Disposition': disposition, 'Cache-Control': 'no-store' });
    res.end(body);
  }
  /**
   * Returns missing mandatory details per document type, font, format, notices.
   * @returns {Record<string, any>} missing mandatory details per document type, font, format, notices
   */
  function checkResponse() {
    const s = seller();
    const fakeBuyer = { name: 'x', street: 'x', zip: 'x', city: 'x', email: 'x' };
    const hints = [s.iban ? '' : 'Ohne IBAN steht auf der Rechnung keine Bankverbindung (XRechnung: Zahlungsart „bar“).',
      !s.owner && !s.register ? 'Ohne Handelsregister gehört auch dein Vor- und Nachname auf die Rechnung: Feld „Inhaber“ ausfüllen.' : '', vatHint(getSettings())].filter(Boolean);
    return { invoice: missing(s, fakeBuyer, CHECK_AMOUNT), xml: missing(s, fakeBuyer, CHECK_AMOUNT, 'xml'), zugferd: missing(s, fakeBuyer, CHECK_AMOUNT, 'zugferd'),
      pdf_font: !!findFonts(dataDir), format: output.defaultFormat(), hints, small: s.small };
  }
  /** Tax mode for the invoice of a project: suggestion and possible modes (customer abroad). @param {number} pid @returns {Record<string, any>} */
  function taxModeOptions(pid) {
    const project = projectOf(pid), s = seller(), b = buyer(project);
    const errorFor = (mode) => { try { taxModeFor(HttpError, s, b, mode); return null; } catch (e) { return e.message; } };
    // Rate with origin (order › customer › setting) – the 'issue invoice' window shows it and lets you change it
    const { rate: calcVat, source } = mwstWithSource(project, getSettings(), customerFrom(project));
    return { country: b.country, vat_id: b.vat_id, small: s.small, suggested: places.suggestedTaxMode(s, b), vat: calcVat, vat_source: source,
      // if the agreed price comes from the calculation including VAT: this much would it be without
      net_hint: calcVat > 0 && agreedPrice(project) !== null ? netOutGross(agreedPrice(project) ?? 0, calcVat) : null, calc_vat: calcVat,
      modes: s.small ? [] : Object.entries(TAX_MODES).map(([k, v]) => ({ k, label: v.label, error: errorFor(k) })) };
  }
  /**
   * Named routes (ledger, payment, check, project, tax-mode, quote).
   * @param {any} req
   * @param {any} res
   * @param {string} a first path part
   * @param {string} b second path part
   * @param {string} m Method
   * @param {URL} url
   * @returns {Promise<boolean>} true if handled
   */
  async function handleNamedRoute(req, res, a, b, m, url) {
    const query = url.searchParams;
    const filter = { year: query.get('year'), state: query.get('status') ?? '', q: query.get('q') };
    if (a === 'ledger' && m === 'GET') { send(res, 200, invoiceBook.ledger({ ...filter, customer: query.get('customer') })); return true; }
    if (a === 'selection' && m === 'GET') {
      send(res, 200, invoiceSelection.lookup({ q: query.get('q'), customer: query.get('customer'), withCustomers: featOn('customers') }));
      return true;
    }
    if (a === 'ledger.csv' && m === 'GET') {
      const csv = invoiceBook.bookCsv(filter);
      sendFile(res, 'text/csv; charset=utf-8', `attachment; filename="${testActive(db) ? 'TEST_' : ''}${ledgerDownloadName(today())}"`, csv);
      return true;
    }
    if (a === 'payment' && b && m === 'POST') { send(res, 200, paymentApi.reversePayment(Number(b), await readBody(req))); return true; }
    if (a === 'check' && m === 'GET') { send(res, 200, checkResponse()); return true; }
    if (a === 'project' && b && m === 'GET') { mustHaveRow(db, 'projects', Number(b), 'Projekt nicht gefunden'); send(res, 200, list(Number(b))); return true; }
    if (a === 'project' && b && m === 'POST') { send(res, 201, withLogo(places.issue(Number(b), await readBody(req)))); return true; }
    if (a === 'preview' && m === 'POST') { await sendPreview({ places, withLogo, output, HttpError, readBody, send, sendFile }, req, res, b, url); return true; }
    if (a === 'tax-mode' && b && m === 'GET') { send(res, 200, taxModeOptions(Number(b))); return true; }
    if (a !== 'quote' || !b || m !== 'POST') return false;
    if (query.get('pdf') !== '1') { send(res, 200, withLogo(output.offer(Number(b), await readBody(req)))); return true; }
    const offer = output.offerPdf(Number(b), await readBody(req));
    sendFile(res, 'application/pdf', attachmentHeader(offer.name), offer.pdf);
    return true;
  }
  const seen = createSeenCheck({ HttpError, readBody, stateOf: paymentApi.stateOf, getInv, credited });
  /** Document with status, payments, related documents and project. @param {number} id @returns {Record<string, any>} */
  function invoiceResponse(id) {
    const inv = getInv(id);
    return { id, cancelled_by: inv.cancelled_by, credited: inv.type === 'invoice' ? credited(id) : 0, ...withLogo(dataOf(inv)),
      state: paymentApi.stateOf(inv), payments: payments(id), project_id: inv.project_id || null, related: relatedOf(db, inv),
      ...output.eInvoiceState(id), seen: seen.mark(inv) };
  }
  /**
   * Routes of one document: invoices/<id>/…
   * @param {any} req
   * @param {any} res
   * @param {number} id
   * @param {string} b second path part
   * @param {string} m Method
   * @param {URL} url
   * @returns {Promise<boolean>} true if handled
   */
  async function handleInvoiceRoute(req, res, id, b, m, url) {
    if (!b && m === 'GET') { send(res, 200, invoiceResponse(id)); return true; }
    if (b === 'payment' && m === 'POST') { send(res, 201, paymentApi.addPayment(id, await seen.body(req, id))); return true; }
    // PDF of the document; ?zugferd=1 = with embedded e-invoice (ZUGFeRD/Factur-X)
    if (b === 'pdf' && m === 'GET') {
      const r = output.pdf(id, { zugferd: url.searchParams.get('zugferd') === '1' });
      sendFile(res, 'application/pdf', attachmentHeader(r.name), r.pdf);
      return true;
    }
    // only the ZUGFeRD XML (CII) – for checking
    if (b === 'cii' && m === 'GET') {
      const { d, xml: ciiText } = output.cii(id);
      sendFile(res, 'application/xml; charset=utf-8', attachmentHeader(`${fileBase(d)}_factur-x.xml`), ciiText);
      return true;
    }
    if (b === 'xml' && m === 'GET') { const r = output.xml(id); sendFile(res, 'application/xml; charset=utf-8', attachmentHeader(r.name), r.xml); return true; }
    if (b === 'cancel' && m === 'POST') { send(res, 201, withLogo(places.cancel(id, await seen.body(req, id)))); return true; }
    if (b === 'credit-note' && m === 'POST') { const g = places.creditNote(id, await seen.body(req, id)); paymentApi.syncProjectPaid(id); send(res, 201, withLogo(g)); return true;}
    return false;
  }
  /**
   * Routes under /api/invoices/…: a, b = path parts, m = method.
   * @param {any} req
   * @param {any} res
   * @param {string} a
   * @param {string} b
   * @param {string} m
   * @param {URL} url
   * @returns {Promise<boolean>} true if handled
   */
  async function handle(req, res, a, b, m, url) {
    const id = Number(a);
    return id ? handleInvoiceRoute(req, res, id, b, m, url) : handleNamedRoute(req, res, a, b, m, url);
  }
  /**
   * Returns header data of a document (sending, dunning list)
   * @param {number} id
   * @returns {Record<string, any>} header data of a document (sending, dunning list)
   */
  const receiptInfo = (id) => { const inv = getInv(id); return headerOf(inv, dataOf(inv)); };
  /**
   * Returns invoice data for dunning (lib/billing/dunning.js)
   * @param {number} id
   * @returns {any} invoice data for dunning (lib/billing/dunning.js)
   */
  const invoiceData = (id) => dataOf(getInv(id));
  /**
   * Ids of the invoices on which money is still expected (open, partially paid, overdue) – for the phase-out mode after
   * downgrading (lib/http/routes-sales.js: these may still be booked as paid and dunned).
   * @returns {number[]}
   */
  function openInvoices() {
    const maps = loadMaps();
    return db.prepare("SELECT * FROM invoices WHERE type = 'invoice' AND cancelled_by IS NULL").all()
      .filter((r) => OPEN_STATES.includes(status(r, maps).status)).map((r) => r.id);
  }
  /**
   * Does the payment belong to a non-cancelled invoice? (Phase-out mode: the admin may only reverse these payments;
   * whether one can be reversed is checked by reversePayment.)
   * @param {number} paymentId
   * @returns {boolean}
   */
  function paymentOfInvoice(paymentId) {
    return !!db.prepare("SELECT 1 FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.id = ? AND i.type = 'invoice' AND i.cancelled_by IS NULL")
      .get(paymentId);
  }
  // bookCsv also for the document archive (lib/billing/receipt-archive.js: outgoing invoice ledger with the customer data)
  return { handle, offer: places.offer, yearRows: invoiceBook.yearRows, customerSums: invoiceBook.customerSums,
    status, loadMaps, attachmentsFor: output.attachmentsFor, offerPdf: output.offerPdf, receiptInfo, defaultFormat: output.defaultFormat, invoiceData,
    withLogo, fonts: output.fonts, bookCsv: invoiceBook.bookCsv, openInvoices, paymentForInvoice: paymentOfInvoice };
}
