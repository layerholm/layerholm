// Read e-invoices (receipt reader): XRechnung or ZUGFeRD/Factur-X as XML – UBL 2.1 (Invoice, CreditNote) and
// UN/CEFACT CII (CrossIndustryInvoice). What is needed: invoice date, invoice number, name of the seller and
// gross amount, plus the line items (name and gross amount, for assigning them to devices). A small
// partial reader is enough for that; it finds elements by their name without prefix
// (ram:, cbc:, rsm: … differ per generator). Not a full XML parser – DTDs/entities are not
// evaluated (so there are no entity bombs either).

import { round2 } from '../../util/util.js';
import { withoutTags } from '../../util/html-reader.js';
import { cutText } from '../../../shared/cut-text.js';

/**
 * E-invoice as read; for a credit note (type 381) total is negative.
 * @typedef {{ date: string|null, number: string|null, vendor: string|null, total: number|null, format: 'CII'|'UBL',
 *   currency: string|null, credit: boolean, positions: Array<{ text: string, amount: number }> }} EInvoice
 */
/** @typedef {{ start: number, end: number }} Span  content of an element (between start and end tag) */

/** largest XML invoice that is read – real ones are a few hundred KB */
const MAX_XML_CHARS = 5 * 1024 * 1024;
const MAX_FIELD = 120;
/** at most this much raw text (with tags) of a field is evaluated – a multiple of MAX_FIELD */
const FIELD_RAW_FACTOR = 20;
const MAX_CODE_POINT = 0x10ffff;   // largest valid Unicode code point
const XML_SNIFF_BYTES = 200;       // this much from the start is enough to recognise XML
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const YMD_RE = /^(\d{4})(\d{2})(\d{2})$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Text without comments and CDATA wrappers (CDATA content stays, but masked). @param {string} xml @returns {string} */
function stripXml(xml) {
  return withoutSections(withoutSections(xml, '<!--', '-->', () => ''), '<![CDATA[', ']]>', (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
}
/**
 * Replace sections from the opening marker to the closing marker – linear via indexOf (audit run 5, A2-01: the regex ran
 * quadratically with many open comment starts). A section without an end stays as it is, like with the regex.
 * @param {string} xml
 * @param {string} on start marker
 * @param {string} close end marker
 * @param {(content: string) => string} replacement
 * @returns {string}
 */
function withoutSections(xml, on, close, replacement) {
  let out = '', i = 0;
  for (;;) {
    const a = xml.indexOf(on, i);
    const e = a < 0 ? -1 : xml.indexOf(close, a + on.length);
    if (e < 0) return out + xml.slice(i);
    out += xml.slice(i, a) + replacement(xml.slice(a + on.length, e));
    i = e + close.length;
  }
}
/**
 * Returns the text with character entities resolved and whitespace collapsed.
 * @param {string} t
 * @returns {string} text with character entities resolved and whitespace collapsed
 */
function decodeText(t) {
  return t.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e] ?? m;
    const codePoint = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return codePoint > 0 && codePoint <= MAX_CODE_POINT ? String.fromCodePoint(codePoint) : '';
  }).replace(/\s+/g, ' ').trim();
}
/**
 * Returns the name for use in a regular expression (dot and hyphen escaped)
 * @param {string} name
 * @returns {string} name for use in a regular expression (dot and hyphen escaped)
 */
const reName = (name) => name.replace(/[.-]/g, (c) => `\\${c}`);

/**
 * First element with this name (without prefix) in the range; nested elements of the same name are counted along.
 * @param {string} xml
 * @param {string} name
 * @param {Span} [within]
 * @returns {Span|null}
 */
function findEl(xml, name, within = { start: 0, end: xml.length }) {
  const open = new RegExp(`<(?:[\\w.-]+:)?${reName(name)}(?=[\\s/>])[^>]*?(/?)>`, 'g');
  open.lastIndex = within.start;
  const m = open.exec(xml);
  if (!m || m.index >= within.end) return null;
  if (m[1] === '/') return { start: open.lastIndex, end: open.lastIndex }; // <x/> = empty
  const tags = new RegExp(`<(/?)(?:[\\w.-]+:)?${reName(name)}(?=[\\s/>])[^>]*?(/?)>`, 'g');
  tags.lastIndex = open.lastIndex;
  for (let depth = 1, t = tags.exec(xml); t && t.index < within.end; t = tags.exec(xml)) {
    if (t[2] === '/') continue;
    depth += t[1] ? -1 : 1;
    if (depth === 0) return { start: open.lastIndex, end: t.index };
  }
  return null;
}

/** Element via a path of names (each searched within the previous one). @param {string} xml @param {string[]} names @returns {Span|null} */
function findPath(xml, names) {
  let span = { start: 0, end: xml.length };
  for (const n of names) {
    span = findEl(xml, n, span);
    if (!span) return null;
  }
  return span;
}
/**
 * Returns the text of an element (child tags removed)
 * @param {string} xml
 * @param {string[]} names
 * @returns {string|null} text of an element (child tags removed)
 */
function textAt(xml, names) {
  const span = findPath(xml, names);
  // Limit the excerpt and remove tags linearly – /<[^<>]*>/g ran quadratically with many "<" without ">" (audit run 6, A2-18)
  const t = span ? decodeText(withoutTags(xml.slice(span.start, Math.min(span.end, span.start + MAX_FIELD * FIELD_RAW_FACTOR)))) : '';
  return t ? cutText(t, MAX_FIELD) : null;
}
/**
 * Returns the first text found.
 * @param {string} xml
 * @param {string[][]} paths
 * @returns {string|null} first text found
 */
const firstText = (xml, paths) => paths.map((p) => textAt(xml, p)).find(Boolean) || null;

/** Date '20261125' (CII format 102) or '2026-11-25' → YYYY-MM-DD. @param {string|null} t @returns {string|null} */
function isoDate(t) {
  const m = YMD_RE.exec(t || '') || ISO_RE.exec(t || '');
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
/**
 * Returns the amount (XML always writes with a decimal point)
 * @param {string|null} t
 * @returns {number|null} amount (XML always writes with a decimal point)
 */
function amount(t) {
  const v = Number(String(t ?? '').trim());
  return t !== null && Number.isFinite(v) ? round2(v) : null;
}

/** this many line items are read from an e-invoice */
const MAX_LINES = 60;
const PERCENT = 100;
/** All elements with this name (not nested), in order. @param {string} xml @param {string} name @returns {Span[]} */
function findAll(xml, name) {
  const out = [];
  for (let span = findEl(xml, name); span && out.length < MAX_LINES; span = findEl(xml, name, { start: span.end, end: xml.length })) out.push(span);
  return out;
}
/** Text of an element within a range. @param {string} xml @param {Span} within @param {string[]} names @returns {string|null} */
function textIn(xml, within, names) {
  return textAt(xml.slice(within.start, within.end), names);
}
/**
 * Line item gross: net amount of the line plus its tax rate (e-invoices keep lines net).
 * @param {string|null} name
 * @param {string|null} net
 * @param {string|null} rate
 * @returns {{ text: string, amount: number }|null}
 */
function largeLine(name, net, rate) {
  const value = amount(net), pct = Number(rate || 0);
  if (!name || value === null) return null;
  return { text: name, amount: round2(value * (1 + (Number.isFinite(pct) ? pct : 0) / PERCENT)) };
}
/** Line items of a CII invoice (IncludedSupplyChainTradeLineItem). @param {string} xml @returns {Array<{ text: string, amount: number }>} */
function linesCii(xml) {
  const settle = 'SpecifiedLineTradeSettlement';
  return findAll(xml, 'IncludedSupplyChainTradeLineItem').map((sp) => largeLine(textIn(xml, sp, ['SpecifiedTradeProduct', 'Name']),
    textIn(xml, sp, [settle, 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount']),
    textIn(xml, sp, [settle, 'ApplicableTradeTax', 'RateApplicablePercent']))).filter(Boolean);
}
/** Line items of a UBL invoice (InvoiceLine or CreditNoteLine). @param {string} xml @returns {Array<{ text: string, amount: number }>} */
function linesUbl(xml) {
  const spans = [...findAll(xml, 'InvoiceLine'), ...findAll(xml, 'CreditNoteLine')];
  return spans.map((sp) => largeLine(textIn(xml, sp, ['Item', 'Name']), textIn(xml, sp, ['LineExtensionAmount']),
    textIn(xml, sp, ['Item', 'ClassifiedTaxCategory', 'Percent']))).filter(Boolean);
}

/** Document type 381 = credit note (UNTDID 1001) – a TypeCode in CII, its own root element CreditNote in UBL */
const CREDIT_NOTE_CODE = '381';
/**
 * Amount of a credit note is negative: the money flows back, it is not an expense.
 * @param {number|null} value amount according to the receipt (always given as positive)
 * @param {boolean} credit credit note?
 * @returns {number|null}
 */
const signed = (value, credit) => (value !== null && credit ? -Math.abs(value) : value);
/** Currency code (ISO 4217, three capital letters) or null. @param {string|null} code @returns {string|null} */
const currencyCode = (code) => (/^[A-Z]{3}$/.test(String(code || '').trim()) ? String(code).trim() : null);

/** CII (ZUGFeRD/Factur-X, XRechnung-CII). @param {string} xml @returns {EInvoice} */
function readCii(xml) {
  const settlement = ['ApplicableHeaderTradeSettlement', 'SpecifiedTradeSettlementHeaderMonetarySummation'];
  const credit = textAt(xml, ['ExchangedDocument', 'TypeCode']) === CREDIT_NOTE_CODE;
  return {
    format: 'CII',
    number: textAt(xml, ['ExchangedDocument', 'ID']),
    date: isoDate(textAt(xml, ['ExchangedDocument', 'IssueDateTime', 'DateTimeString'])),
    vendor: firstText(xml, [['SellerTradeParty', 'Name'], ['SellerTradeParty', 'TradingBusinessName']]),
    total: signed(amount(firstText(xml, [[...settlement, 'GrandTotalAmount'], [...settlement, 'DuePayableAmount']])), credit),
    currency: currencyCode(textAt(xml, ['ApplicableHeaderTradeSettlement', 'InvoiceCurrencyCode'])),
    credit,
    positions: linesCii(xml),
  };
}

/** UBL (XRechnung): Invoice or CreditNote. @param {string} full @returns {EInvoice} */
function readUbl(full) {
  // Extensions (ext:UBLExtensions) come before the invoice number and may contain their own IDs
  const xml = full.replace(/<([\w.-]+:)?UBLExtensions[\s>][\s\S]*?<\/([\w.-]+:)?UBLExtensions>/, '');
  const supplier = ['AccountingSupplierParty', 'Party'];
  const credit = rootName(xml) === 'CreditNote' || textAt(xml, ['InvoiceTypeCode']) === CREDIT_NOTE_CODE;
  return {
    format: 'UBL',
    number: textAt(xml, ['ID']), // first cbc:ID in the document is the invoice number (order per schema)
    date: isoDate(textAt(xml, ['IssueDate'])),
    vendor: firstText(xml, [[...supplier, 'PartyName', 'Name'], [...supplier, 'PartyLegalEntity', 'RegistrationName']]),
    total: signed(amount(firstText(xml, [['LegalMonetaryTotal', 'TaxInclusiveAmount'], ['LegalMonetaryTotal', 'PayableAmount']])), credit),
    currency: currencyCode(textAt(xml, ['DocumentCurrencyCode'])),
    credit,
    positions: linesUbl(xml),
  };
}

/** Root element (name without prefix). @param {string} xml @returns {string|null} */
function rootName(xml) {
  const m = /<(?![?!])(?:[\w.-]+:)?([\w.-]+)[\s>/]/.exec(xml);
  return m ? m[1] : null;
}

/**
 * Read an e-invoice from XML.
 * @param {string|Buffer} input
 * @returns {EInvoice|null} null = not a (known) e-invoice
 */
export function readEInvoice(input) {
  const raw = Buffer.isBuffer(input) ? input.toString('utf8') : String(input);
  if (raw.length > MAX_XML_CHARS) return null;
  const xml = stripXml(raw.replace(/^﻿/, ''));
  const root = rootName(xml);
  if (root === 'CrossIndustryInvoice') return readCii(xml);
  if ((root === 'Invoice' || root === 'CreditNote') && /urn:oasis:names:specification:ubl:schema/.test(xml)) return readUbl(xml);
  return null;
}

/** Does the content look like XML? (For uploaded .xml files and attachments in the PDF.) @param {Buffer} buf @returns {boolean} */
export const looksLikeXml = (buf) => /^\s*<(\?xml|[\w.-]+:?[\w.-]*[\s>])/.test(buf.toString('utf8', 0, XML_SNIFF_BYTES).replace(/^﻿/, ''));
