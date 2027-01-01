// Output of documents (lib/billing/invoice.js): XRechnung (UBL), ZUGFeRD (CII-XML in PDF/A-3), PDF, quote as PDF and the
// attachments for sending by email. Mandatory details are checked before every e-invoice.
import { ciiXml } from './invoice-cii.js';
import { ublDocument } from './invoice-ubl.js';
import { SMALL_HINT, TAX_MODES, isTaxFree } from './invoice-basics.js';
import { TEST_MARK } from './test-data.js';
import { SAMPLE_MARK, fileMark } from '../db/sample-marks.js';
import { receiptPdf } from '../pdf/receipt-pdf.js';
import { findFonts } from '../pdf/ttf.js';
import { cutText } from '../../shared/cut-text.js';

/** Maximum length of the project name in the file name of a quote */
const OFFER_NAME_CHARS = 40;

/**
 * Tax category, notes and exemption reason – shared by XRechnung (UBL) and ZUGFeRD (CII).
 * @param {any} d document data
 * @returns {{ cat: string, notes: string[], exempt: { code?: string, reason?: string } }}
 */
function taxInfo(d) {
  const cat = d.small ? 'E' : TAX_MODES[d.tax_mode] ? d.tax_mode : 'S';
  const modeHint = TAX_MODES[cat] && TAX_MODES[cat].hint ? TAX_MODES[cat].hint : '';
  const notes = [d.test ? TEST_MARK : '', d.sample ? SAMPLE_MARK : '', d.small ? SMALL_HINT : '', modeHint, d.reason ? `${d.title}: ${d.reason}` : '',
    d.note || '', d.from.register || ''].filter(Boolean);
  const exempt = cat === 'E' ? { reason: 'Kleinunternehmer gemäß § 19 UStG' } : isTaxFree(cat) ? { code: TAX_MODES[cat].code, reason: TAX_MODES[cat].reason } : {};
  return { cat, notes, exempt };
}
/**
 * Returns the file name without extension, e.g. <document type>_2026-001.
 * @param {any} d
 * @returns {string} file name without extension, e.g. <document type>_2026-001
 */
export const fileBase = (d) => `${fileMark(d)}${(d.title || 'Beleg').replace(/\s+/g, '')}_${d.no || d.date}`;
/**
 * Why an issued document cannot become an e-invoice, and the way out. Its data is frozen: only a new invoice picks up what was added since.
 * @param {any} inv stored document
 * @param {string} format name of the e-invoice
 * @param {string[]} gaps missing details
 * @param {boolean} [otherForm] the document can go out as ZUGFeRD or PDF as it is
 * @returns {string}
 */
function frozenGaps(inv, format, gaps, otherForm = false) {
  const way = inv.type === 'invoice' && !inv.cancelled_by ? 'Trag es nach, storniere die Rechnung und stell sie neu.'
    : 'Trag es nach, damit neue Rechnungen es enthalten. Diesen Beleg gibst du als PDF weiter.';
  const again = inv.type === 'invoice' && !inv.cancelled_by ? ' Braucht dein Kunde die XRechnung, trag es nach, storniere die Rechnung und stell sie neu.' : '';
  const out = otherForm ? `Nimm stattdessen die E-Rechnung (ZUGFeRD) oder das PDF.${again}` : way;
  return `Für ${format} fehlt noch etwas im Beleg: ${gaps.join(' · ')}. Er ist schon gestellt, neue Angaben ändern ihn nicht mehr. ${out}`;
}
/**
 * A small-amount invoice without a recipient is valid on paper, but an e-invoice needs the buyer: it has none.
 * @param {{ small_amount?: unknown, to?: { name?: string|null } }} d document data
 * @returns {boolean}
 */
export const hasNoEInvoice = (d) => !!d.small_amount && !d.to?.name;
/** The answer for a document that has no e-invoice (marked, so that the archive does not warn about it). @param {string} format @returns {string} */
const noEInvoiceText = (format) => `Für eine Kleinbetragsrechnung ohne Kunde gibt es keine ${format}. Sie ist gültig, gib sie als PDF weiter.`;

/**
 * Output.
 * @param {object} ctx
 * @param {import('../core/types.js').HttpErrorClass} ctx.HttpError
 * @param {import('../core/types.js').GetSettingsFn} ctx.getSettings
 * @param {string|null} ctx.dataDir data folder (fonts folder)
 * @param {Record<string, Function>} ctx.blocks lib/billing/invoice-blocks.js
 * @param {(pid: number, body: any) => any} ctx.offer create a quote (lib/billing/invoice-issue.js)
 * @returns {Record<'eInvoiceState'|'xml'|'cii'|'pdf'|'fonts'|'offer'|'offerPdf'|'previewPdf'|'defaultFormat'|'attachmentsFor', Function>}
 */
export function createReceiptOutput({ HttpError, getSettings, dataDir, blocks, offer }) {
  const { missing, getInv, dataOf, withLogo } = blocks;
  /** What the e-invoice form `kind` ('xml' = XRechnung, 'zugferd') is missing on this document. @param {any} d @param {string} kind @returns {string[]} */
  const gapsOf = (d, kind) => missing(d.from, d.to, d.total, kind, taxInfo(d).cat);
  /**
   * Refuses an XRechnung of this document, with the reason.
   * @param {any} inv stored document
   * @param {any} d its data
   * @returns {void}
   * @throws {HttpError} 400, with the missing details as `gaps`
   */
  function assertXml(inv, d) {
    if (hasNoEInvoice(d)) throw new HttpError(400, noEInvoiceText('XRechnung'));
    const gaps = gapsOf(d, 'xml'), otherForm = !gapsOf(d, 'zugferd').length;
    if (gaps.length) throw Object.assign(new HttpError(400, frozenGaps(inv, 'die XRechnung', gaps, otherForm)), { otherForm, gaps });
  }
  /**
   * The same for ZUGFeRD.
   * @param {any} inv
   * @param {any} d
   * @returns {void}
   * @throws {HttpError} 400, with the missing details as `gaps`
   */
  function assertCii(inv, d) {
    if (hasNoEInvoice(d)) throw new HttpError(400, noEInvoiceText('E-Rechnung (ZUGFeRD)'));
    const gaps = gapsOf(d, 'zugferd');
    if (gaps.length) throw Object.assign(new HttpError(400, frozenGaps(inv, 'die E-Rechnung (ZUGFeRD)', gaps)), { gaps });
  }
  /**
   * The e-invoice forms a document cannot take, each with what a download would answer; the window says it before the click.
   * @param {number} id
   * @returns {{ einvoice_blocked: string[], einvoice_why: Record<string, any> }}
   */
  function eInvoiceState(id) {
    const inv = getInv(id), d = dataOf(inv);
    /** @type {Array<[string, { message: string, gaps: string[] }|null]>} */
    const found = [['xrechnung', refusal(() => assertXml(inv, d))], ['zugferd', refusal(() => assertCii(inv, d))]];
    const why = Object.fromEntries(found.filter(([, said]) => said));
    return { einvoice_blocked: Object.keys(why), einvoice_why: why };
  }
  /** What a check refuses with, null if it passes. @param {() => void} check @returns {{ message: string, gaps: string[] }|null} */
  function refusal(check) {
    try { check(); return null; } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      return { message: e.message, gaps: /** @type {any} */ (e).gaps || [] };
    }
  }
  /**
   * XRechnung 3.0 (UBL 2.1); tax category, notes and exemption reason follow the same rules as ZUGFeRD.
   * @param {number} id
   * @returns {{ name: string, xml: string }}
   */
  function xml(id) {
    const inv = getInv(id), d = dataOf(inv);
    assertXml(inv, d);
    return { name: `${fileBase(d)}.xml`, xml: ublDocument(d, taxInfo(d)) };
  }
  /** ZUGFeRD-XML (CII, Factur-X EN 16931). @param {number} id @returns {{ d: any, xml: string }} */
  function cii(id) {
    const inv = getInv(id), d = dataOf(inv);
    assertCii(inv, d);
    return { d, xml: ciiXml(d, taxInfo(d)) };
  }
  /**
   * Returns fonts for PDF documents; throws 501 if there are none.
   * @returns {any} fonts for PDF documents; throws 501 if there are none
   */
  const fonts = () => {
    const found = findFonts(dataDir);
    if (found) return found;
    throw new HttpError(501, 'Für PDF-Belege fehlt eine Schrift: im Container „apt install fonts-dejavu-core“ (install.sh macht das beim nächsten Update), '
      + 'oder eine Regular.ttf und Bold.ttf in den Ordner „fonts“ im Datenordner legen');
  };
  /**
   * Document as PDF; zugferd = with embedded e-invoice (only invoice, cancellation, credit note).
   * @param {number} id
   * @param {{ zugferd?: boolean }} [opts]
   * @returns {{ name: string, pdf: Buffer, zugferd: boolean }}
   */
  function pdf(id, { zugferd = false } = {}) {
    if (zugferd) {
      const { d, xml: ciiText } = cii(id);
      return { name: `${fileBase(d)}.pdf`, pdf: receiptPdf(withLogo(d), { fonts: fonts(), xml: ciiText }), zugferd: true };
    }
    const d = dataOf(getInv(id));
    return { name: `${fileBase(d)}.pdf`, pdf: receiptPdf(withLogo(d), { fonts: fonts() }), zugferd: false };
  }
  /** A preview as PDF: never with e-invoice data. @param {any} d document with logo @returns {{ name: string, pdf: Buffer }} */
  const previewPdf = (d) => ({ name: `Vorschau_${d.type === 'credit_note' ? 'Gutschrift' : 'Rechnung'}.pdf`, pdf: receiptPdf(d, { fonts: fonts() }) });
  /** Quote as PDF. @param {number} pid @param {any} body @returns {{ name: string, pdf: Buffer, data: any }} */
  const offerPdf = (pid, body) => {
    const d = withLogo(offer(pid, body));
    const namepart = d.project ? cutText(d.project.replace(/[^\wäöüÄÖÜß-]+/g, '_'), OFFER_NAME_CHARS) : d.date;
    return { name: `${fileMark(d)}Angebot_${namepart}.pdf`, pdf: receiptPdf(d, { fonts: fonts() }), data: d };
  };
  /**
   * Returns the default format of the e-invoice (invoice details): "xrechnung" (XML only) or "zugferd" (PDF with XML)
   * @returns {string} default format of the e-invoice (invoice details): "xrechnung" (XML only) or "zugferd" (PDF with XML)
   */
  const defaultFormat = () => (getSettings().einvoice_format === 'zugferd' ? 'zugferd' : 'xrechnung');
  /**
   * Attachments for sending by email; throws with a hint if mandatory details are missing.
   * @param {number} id
   * @param {string} format "xrechnung" (XML), "zugferd" (PDF with XML) or "pdf" (PDF only)
   * @returns {Array<{ filename: string, contentType: string, content: Buffer }>}
   */
  function attachmentsFor(id, format) {
    if (format === 'xrechnung') { const r = xml(id); return [{ filename: r.name, contentType: 'application/xml', content: Buffer.from(r.xml, 'utf8') }]; }
    const r = pdf(id, { zugferd: format === 'zugferd' });
    return [{ filename: r.name, contentType: 'application/pdf', content: r.pdf }];
  }
  return { eInvoiceState, xml, cii, pdf, fonts, offer, offerPdf, previewPdf, defaultFormat, attachmentsFor };
}
