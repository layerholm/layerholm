// Building blocks of the documents (this file, createReceiptBlocks; used by lib/billing/invoice.js): seller and buyer, gross → net + tax, document number, mandatory details,
// lines, logo as a reference, reading frozen documents.
import crypto from 'node:crypto';
import { round2 } from '../util/util.js';
import { TYPES, docType, withDocType, SMALL_AMOUNT, isTaxFree, parseJsonOr, countryCode, vatCountry, streetZipCity, addDays, vatRate, netOutGross } from './invoice-basics.js';
import { settingSet } from '../core/setting-save.js';
import { mustExist } from '../http/http-error.js';
import { testActive, testFlag, nextTestInvoiceNo } from './test-data.js';
import { sampleFlag } from '../db/sample-marks.js';
import { cutText } from '../../shared/cut-text.js';

/** Characters of the logo reference 'logo:<hash>' */
const LOGO_HASH_CHARS = 32;
/** Payment term in days if the invoice details contain none */
const DEFAULT_PAY_DAYS = 14;
/** Length of the note from the project in the line description */
const LINE_NOTE_CHARS = 120;

/** The rate a document from before version 2 carries itself, otherwise null. @param {any} inv @returns {number|null} */
const storedRate = (inv) => (Number.isFinite(inv.data?.vat) ? inv.data.vat : null);

/**
 * Builds the helper functions for documents: seller and buyer, gross → net + tax, document number, lines, reading frozen documents.
 * @param {object} ctx
 * @param {import('../core/types.js').Db} ctx.db
 * @param {import('../core/types.js').HttpErrorClass} ctx.HttpError
 * @param {import('../core/types.js').GetSettingsFn} ctx.getSettings
 * @param {import('../core/types.js').TodayFn} ctx.today
 * @returns {Record<string, any>} the functions logoRef, withLogo, seller, buyer, split, nextNo, missing, projectOf, customerFrom, vatOf, docBase, linesFor,
 *   singleLine, getInv, dataOf, credited
 */
export function createReceiptBlocks({ db, HttpError, getSettings, today }) {
  /**
   * Save the logo only as a reference 'logo:<hash>' in the document (once in invoice_logos) – otherwise it would take up to 400 KB in
   * every invoice.
   * @param {string} logo data: URL or already a reference
   * @returns {string}
   */
  function logoRef(logo) {
    if (!logo || !String(logo).startsWith('data:')) return logo || '';
    const hash = crypto.createHash('sha256').update(logo).digest('hex').slice(0, LOGO_HASH_CHARS);
    db.prepare('INSERT OR IGNORE INTO invoice_logos (hash, data) VALUES (?, ?)').run(hash, logo);
    return `logo:${hash}`;
  }
  /** Document with the real logo (data: URL) instead of the reference – for display and PDF. @param {any} doc @returns {any} */
  function withLogo(doc) {
    if (!doc || !doc.from || !/^logo:[0-9a-f]+$/.test(doc.from.logo || '')) return doc;
    const row = db.prepare('SELECT data FROM invoice_logos WHERE hash = ?').get(doc.from.logo.slice('logo:'.length));
    return { ...doc, from: { ...doc.from, logo: row ? row.data : '' } };
  }
  /**
   * Save a setting as JSON.
   * @param {string} key
   * @param {any} value
   * @returns {void}
   */
  const setKey = (key, value) => { settingSet(db, key, value); };

  /**
   * Returns own company data for a new document (frozen into the document when it is issued)
   * @returns {Record<string, any>} own company data for a new document (frozen into the document when it is issued)
   */
  function seller() {
    const st = getSettings();
    return {
      name: st.biz_name || '', owner: st.biz_owner || '', ...streetZipCity(st.biz_street, st.biz_zip, st.biz_city, st.biz_address), country: st.biz_country || 'DE',
      email: st.biz_email || '', phone: st.biz_phone || '', web: st.biz_web || '', taxno: st.biz_taxno || '', vatid: st.biz_vatid || '',
      small: ['1', 'on', 'true'].includes(String(st.biz_small)),
      iban: String(st.biz_iban || '').replace(/\s+/g, '').toUpperCase(), // without spaces – groups of four only in the display
      bic: String(st.biz_bic || '').replace(/\s+/g, '').toUpperCase(), bank: st.biz_bank || '',
      holder: st.biz_holder || st.biz_name || '', register: st.biz_register || '', pay_days: Number(st.biz_pay_days ?? DEFAULT_PAY_DAYS) || 0,
      logo: st.biz_logo || '', footer: st.biz_footer || '', contact_text: st.biz_contact || '',
    };
  }
  /** Buyer from the customer card of the project (without a customer: only the name from the offer). @param {any} project @returns {Record<string, any>} */
  function buyer(project) {
    const customer = project.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(project.customer_id) : null;
    if (!customer) {
      return { customer_id: null, customer_no: '', name: project.quote_for || '', contact_person: '', street: '', zip: '', city: '', country: 'DE', email: '',
        vat_id: '', buyer_ref: '' };
    }
    const vat_id = String(customer.vat_id || '').replace(/\s+/g, '').toUpperCase();
    // without a country on the customer card: country from the VAT ID (otherwise a company in AT would silently go out with 19 %)
    const country = customer.country ? countryCode(customer.country) : vatCountry(vat_id) || 'DE';
    return { customer_id: customer.id, customer_no: customer.customer_no || '', name: customer.name, contact_person: customer.contact_person || '',
      ...streetZipCity(customer.street, customer.zip, customer.city, customer.address), country,
      email: customer.email || '', vat_id, buyer_ref: customer.buyer_ref || '', customer_type: customer.customer_type || 'private' };
  }
  /**
   * Gross → net + tax: tax calculated out of the gross amount so that the invoice amount is always exactly the
   * agreed price (EN 16931 BR-CO-17 / BR-S-09 allow ±1 cent against net × rate here).
   * @param {number} large
   * @param {number} rate Tax rate in percent
   * @returns {{ net: number, tax: number, total: number }}
   */
  function split(large, rate) {
    large = round2(large);
    if (!rate) return { net: large, tax: 0, total: large };
    const net = netOutGross(large, rate);
    return { net, tax: round2(large - net), total: large };
  }
  /**
   * Next document number of the year: highest of counter and existing numbers + 1 (never duplicated, even after a restore).
   * @returns {string} YYYY-NNN
   */
  function nextNo() {
    const year = today().slice(0, 4), key = `invoice_seq_${year}`;
    if (testActive(db)) return nextTestInvoiceNo(db, year); // own counter, the real range stays untouched
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    // deleted documents count too: their number is never issued again (invoice_numbers_issued, lib/billing/invoice.js)
    const used = db.prepare('SELECT no FROM invoice_numbers_issued WHERE no LIKE ? UNION SELECT no FROM invoices WHERE no LIKE ?')
      .all(`${year}-%`, `${year}-%`).map((r) => Number(String(r.no).split('-')[1]) || 0);
    const next = Math.max(row ? Number(JSON.parse(row.value)) || 0 : 0, ...used, 0) + 1;
    setKey(key, next);
    const no = `${year}-${String(next).padStart(3, '0')}`;
    db.prepare('INSERT OR IGNORE INTO invoice_numbers_issued (no) VALUES (?)').run(no); // block it right away, not only on saving
    return no;
  }

  // ---------- Mandatory details ----------
  /**
   * Missing mandatory details.
   * @param {any} s Seller
   * @param {any} b Buyer
   * @param {number} total Gross amount
   * @param {string} [kind] 'invoice' (paper/PDF, § 14 UStG), 'zugferd' (EN 16931) or 'xml' (additionally what XRechnung requires)
   * @param {string} [mode] Tax mode
   * @returns {string[]}
   */
  function missing(s, b, total, kind = 'invoice', mode = 'S') {
    const smallAmount = total <= SMALL_AMOUNT && !isTaxFree(mode);
    return [...missingBasics(s, b, kind, mode, smallAmount),
      ...(kind === 'zugferd' ? missingForZugferd(s, b, mode, smallAmount) : []),
      ...(kind === 'xml' ? missingForXml(s, b) : [])];
  }
  /**
   * Returns missing name or address.
   * @param {any} b Buyer
   * @returns {string[]} missing name or address
   */
  function missingBuyerAddress(b) {
    const list = [];
    if (!b.name) list.push('Name des Kunden');
    if (!b.street || !b.zip || !b.city) list.push('Anschrift des Kunden (Straße und Nr., PLZ, Ort)');
    return list;
  }
  /**
   * Mandatory details of every invoice (§ 14 Abs. 4 UStG); small-amount invoice without recipient and tax number.
   * @param {any} s
   * @param {any} b
   * @param {string} kind
   * @param {string} mode
   * @param {boolean} smallAmount
   * @returns {string[]}
   */
  function missingBasics(s, b, kind, mode, smallAmount) {
    const list = [];
    if (mode === 'K' && !s.vatid) list.push('Deine USt-IdNr. (Pflicht bei innergemeinschaftlichen Lieferungen)');
    if (mode === 'G' && kind === 'xml' && !s.vatid) list.push('Deine USt-IdNr. (XRechnung verlangt sie bei der Ausfuhr, BR-G-02)');
    if (mode === 'K' && !b.vat_id) list.push('USt-IdNr. des Kunden');
    if (!s.name) list.push('Dein Name bzw. Firmenname');
    if (!s.street || !s.zip || !s.city) list.push('Deine vollständige Anschrift (Straße und Nr., PLZ, Ort)');
    if (!smallAmount && !s.taxno && !s.vatid) list.push('Steuernummer oder USt-IdNr.');
    if (!smallAmount || kind === 'xml') list.push(...missingBuyerAddress(b));
    return list;
  }
  /**
   * ZUGFeRD (EN 16931): tax number/VAT ID and addresses also for small amounts.
   * @param {any} s
   * @param {any} b
   * @param {string} mode
   * @param {boolean} smallAmount
   * @returns {string[]}
   */
  function missingForZugferd(s, b, mode, smallAmount) {
    const list = [];
    if (!s.taxno && !s.vatid) list.push('Steuernummer oder USt-IdNr. (die E-Rechnung verlangt sie auch bei kleinen Beträgen)');
    if (smallAmount) list.push(...missingBuyerAddress(b));
    if (mode === 'G' && !s.vatid) list.push('Deine USt-IdNr. (bei der Ausfuhr verlangt, BR-G-02)');
    return list;
  }
  /** Email and phone are only required by XRechnung. @param {any} s @param {any} b @returns {string[]} */
  function missingForXml(s, b) {
    const list = [];
    if (!s.taxno && !s.vatid) list.push('Steuernummer oder USt-IdNr. (XRechnung verlangt sie auch bei kleinen Beträgen)');
    if (!s.email) list.push('Deine E-Mail-Adresse');
    if (!s.phone) list.push('Deine Telefonnummer');
    if (!b.email) list.push('E-Mail-Adresse des Kunden (elektronische Adresse für die XRechnung)');
    return list;
  }

  // ---------- Project, lines, documents ----------
  /**
   * Returns the project, throws 404.
   * @param {number} id
   * @returns {any} project, throws 404
   */
  function projectOf(id) {
    const project = mustExist(db.prepare('SELECT * FROM projects WHERE id = ?').get(id), 'Projekt nicht gefunden');
    return project;
  }
  /**
   * Default tax rate of the customer of a project (for the precedence order › customer › setting).
   * @param {any} project Project
   * @returns {Record<string, any>|null} Row with vat_pct; null without a customer
   */
  function customerFrom(project) {
    if (!project.customer_id) return null;
    return db.prepare('SELECT vat_pct FROM customers WHERE id = ?').get(project.customer_id) || null;
  }
  /**
   * VAT rate for a document of the project (small business according to the frozen seller: 0).
   * @param {any} project Project
   * @param {any} s Seller
   * @returns {number}
   */
  function vatOf(project, s) {
    if (s.small) return 0;
    const rate = vatRate(project, getSettings(), customerFrom(project));
    return Number.isFinite(rate) ? rate : 0; // infinite (conceivable only with broken data) counts as 0
  }
  /**
   * Skeleton of a document (version 2, with frozen seller and buyer).
   * @param {string} type
   * @param {any} s Seller
   * @param {any} b Buyer
   * @param {Record<string, any>} extra
   * @returns {Record<string, any>}
   */
  function docBase(type, s, b, extra) {
    return { v: 2, type, title: TYPES[type] ? TYPES[type].title : 'Angebot', from: { ...s, logo: logoRef(s.logo) }, to: b, ...extra, ...testFlag(db), ...sampleFlag(db, extra) };
  }
  /**
   * One line for printing. If the unit price does not divide evenly, one line 'quantity × …' – so that quantity × price
   * = amount is correct. Calculate in whole cents: with decimals, e.g. 0.70 € / 7 pieces would not be 'even' (0.1 × 7 ≠ 0.7).
   * @param {string} name
   * @param {string|null} notes
   * @param {any} qty
   * @param {number} net
   * @param {number} large
   * @returns {Array<Record<string, any>>}
   */
  function linesFor(name, notes, qty, net, large) {
    qty = Math.max(1, Math.round(Number(qty) || 1));
    const cents = (value) => Math.round(Number(value) * 100);
    const even = cents(net) % qty === 0 && cents(large) % qty === 0;
    const lineQty = even ? qty : 1;
    const sub = `3D-Druck${notes ? `: ${cutText(String(notes), LINE_NOTE_CHARS)}` : ''}`;
    return [{ pos: 1, text: even || qty === 1 ? name : `${qty} × ${name}`, sub, qty: lineQty, unit: 'H87',
      piece: round2(net / lineQty), piece_gross: round2(large / lineQty), net: round2(net), total: round2(large) }];
  }
  /**
   * One line for the whole amount (cancellation for a rest, credit note).
   * @param {string} text
   * @param {string} sub
   * @param {{ net: number, total: number }} amounts
   * @returns {Array<Record<string, any>>}
   */
  const singleLine = (text, sub, amounts) => [{ pos: 1, text, sub, qty: 1, unit: 'H87', piece: amounts.net, piece_gross: amounts.total, net: amounts.net, total: amounts.total }];
  /**
   * Returns the document with data read, throws 404.
   * @param {number} id
   * @returns {any} document with data read, throws 404
   */
  function getInv(id) {
    const row = mustExist(db.prepare('SELECT * FROM invoices WHERE id = ?').get(id), 'Rechnung nicht gefunden');
    return { ...row, type: docType(row.type), data: row.data ? withDocType(parseJsonOr(row.data, null)) : null };
  }
  /** Frozen document data; older invoice (before v2) without complete details: complete it from the project as well as possible. @param {any} inv @returns {any} */
  function dataOf(inv) {
    if (inv.data && inv.data.v === 2) return withDocType(inv.data);
    const project = inv.project_id ? db.prepare('SELECT * FROM projects WHERE id = ?').get(inv.project_id) : null;
    const s = seller(), b = project ? buyer(project) : (inv.data && inv.data.to) || {};
    const vat = storedRate(inv) ?? (project ? vatOf(project, s) : 0), amounts = split(inv.total, vat), small = vat > 0 ? false : s.small;
    const lines = linesFor(project ? project.name : 'Leistung', project && project.notes, project && project.quote_qty, amounts.net, amounts.total);
    return docBase(inv.type, s, b, { no: inv.no, date: inv.date, service_date: inv.date, due_date: addDays(inv.date, s.pay_days), project_id: inv.project_id,
      project: project ? project.name : '', ref: null, lines, vat, small, ...amounts, small_amount: amounts.total <= SMALL_AMOUNT, legacy: true });
  }
  /**
   * Returns the sum of credit notes for an invoice.
   * @param {number} invId
   * @returns {number} sum of credit notes for an invoice
   */
  function credited(invId) { return round2(db.prepare("SELECT COALESCE(SUM(total), 0) AS t FROM invoices WHERE ref_id = ? AND type = 'credit_note'").get(invId).t); }

  return { logoRef, withLogo, seller, buyer, split, nextNo, missing, projectOf, customerFrom, vatOf, docBase, linesFor, singleLine, getInv, dataOf, credited };
}
