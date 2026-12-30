// Receipt reader: line items of a receipt (text + amount per line) – so that when assigning to a device the amount of this
// item can be taken instead of the total amount (e.g. "AMS HT" on an invoice with filament and accessories).
// From an e-invoice the items come exactly (lib/billing/receipt-reader/e-invoice.js); from the text of a PDF or from
// text recognition only as a suggestion: every line with text and an amount at the end, without total, tax and payment lines.
// Many shop invoices (e.g. Bambu Lab) put the article name and quantity/price in separate lines or table columns – in the
// text that was read, the name then stands alone and below it a line with only quantity and amounts. Such amount lines
// get the name of the last text line before them (extra lines such as SKU or colour do not count as a name).
import { amountsIn } from './rules.js';
import { cutText } from '../../../shared/cut-text.js';

/** the reader returns at most this many items */
const MAX_POSITIONS = 60;
const TEXT_MAX = 120;
const MIN_LETTERS = 3;
const CENT = 0.005;
/** Lines that are not goods: totals, tax, payment, header and footer information */
const NOT_POSITION = new RegExp(String.raw`summe|gesamt|total|zwischen|netto|brutto|mwst|\bust\b|umsatzsteuer|steuer|\bvat\b|\btax\b|zu\s*zahlen|`
  + String.raw`zahlbetrag|rechnungsbetrag|endbetrag|bezahlt|paid|zahlung|payment|paypal|kreditkarte|überweis|iban|\bbic\b|rabatt|discount|`
  + String.raw`gutschein|coupon|gegeben|rückgeld|wechselgeld|\bbar\b|amount\s*due|balance|seite\s*\d|page\s*\d`, 'i');
/** Amount including currency (removed from the text of the item) */
const AMOUNT_TEXT = /-?(?:€|eur\b)?\s*\d{1,3}(?:[.,'’   ]\d{3})*[.,](?:\d{2}|[-–])\s*(?:€|eur\b)?/gi;
/** leading item number ("1", "01.", "2)") or quantity ("1 x", "2 pcs.") */
const LEAD_RE = /^\s*(?:\d{1,3}[.)]?\s+)?(?:\d{1,3}\s*(?:x|×|stk\.?|stück|pcs)\s+)?/i;
/** Extra lines below an item name – not a name of their own */
const DETAIL_RE = /^\s*(?:sku|art(?:ikel)?[\s.-]*(?:nr|nummer)|item\s*(?:no|number|#)|ean|gtin|variante|variant|farbe|colou?r|größe|size|menge|qty|quantity)\b/i;
/** the name may stand this many lines above its amount line */
const NAME_GAP = 3;
/** the head of the item table has at least this many columns and no digit, in any language */
const HEAD_COLUMNS = 3;
/** foot of a page: "Page 1 of 2", "Seite 2", "1/2" */
const PAGE_RE = /\b(?:seite|page)\s*\d|^\s*\d{1,2}\s*(?:\/|of|von)\s*\d{1,2}\s*$/i;
/** @typedef {{ name: { text: string, gap: number }, held: string, table: boolean }} LineState */
// Limits against crafted receipts (audit run 29.11., N1): the patterns above run quadratically on very long lines or long
// runs of spaces – a 200 KB PDF otherwise froze the app for minutes. Whitespace is collapsed first,
// every line is shortened (real item lines are far shorter) and only the start of the text is read.
const LINE_MAX = 500;
const LINES_MAX = 5000;
const TEXT_TOTAL_MAX = 200_000;
/** Split text into short lines: whitespace collapsed to one space or a column gap, lines and number of lines limited. @param {unknown} text @returns {string[]} */
const linesOut = (text) => String(text || '').slice(0, TEXT_TOTAL_MAX).split(/\r?\n/, LINES_MAX)
  .map((z) => cutText(z.replace(/[^\S\n]+/g, (gap) => (gap.length > 1 ? '   ' : ' ')), LINE_MAX));

/** Text of an item line without amounts, number and quantity. @param {string} line @returns {string} */
function positionText(line) {
  const bare = line.replace(AMOUNT_TEXT, ' ').replace(LEAD_RE, '').replace(/(?<!\s)\s+(?:x|×|stk\.?|stück|\d{1,3})\s*$/i, '')
    .replace(/\s{2,}/g, ' ').replace(/^[\s:–-]+|[\s:–-]+$/g, '').trim();
  return cutText(bare, TEXT_MAX);
}

/**
 * Items from the text that was read (PDF text or text recognition). Two equal lines are two items.
 * @param {string} text lines separated by \n
 * @param {number|null} [total] recognised total amount – amounts above it (before a discount) are not an item
 * @returns {Array<{ text: string, amount: number }>}
 */
export function positionsOutText(text, total = null) {
  const out = [];
  /** @type {LineState} */
  const state = { name: { text: '', gap: 0 }, held: '', table: false };
  const lines = linesOut(text), most = (total || 0) + discountIn(lines) + CENT; // an item may cost more than what was paid after the discount
  for (const line of lines) {
    if (out.length >= MAX_POSITIONS) break;
    const position = positionOutLine(line, state);
    if (position && !(total !== null && total > 0 && position.amount > most)) out.push({ text: position.desc, amount: position.amount });
  }
  return out;
}
/** Does the text have enough letters for a name? @type {(t: string) => boolean} */
const enoughLetters = (t) => (t.match(/[A-Za-zÄÖÜäöüß]/g) || []).length >= MIN_LETTERS;
/**
 * The head of the item table, or the break to the next page. A name waiting for its amounts survives both: the repeated head brings it back.
 * @param {string} line
 * @param {LineState} state
 * @returns {boolean} true = the line was one of the two
 */
function tableBreak(line, state) {
  const head = !/\d/.test(line) && line.split(/ {3}/).length >= HEAD_COLUMNS;
  if (!head && !PAGE_RE.test(line)) return false;
  if (head) Object.assign(state, { name: { text: state.held, gap: 0 }, held: '', table: true });
  else Object.assign(state, { held: state.name.text || state.held, name: { text: '', gap: 0 } });
  return true;
}
/**
 * A line without an amount: a name, or the next line of a name that wraps inside the table.
 * @param {string} line
 * @param {string} desc
 * @param {LineState} state
 */
function keepName(line, desc, state) {
  const { text, gap } = state.name;
  if (!enoughLetters(desc) || DETAIL_RE.test(line)) { state.name = { text: gap < NAME_GAP ? text : '', gap: gap + 1 }; return; }
  state.name = { text: state.table && text && !gap ? cutText(`${text} ${desc}`, TEXT_MAX) : desc, gap: 0 };
}
/**
 * Evaluate a line: item with its own text, amount line without text (gets the name before it) or possible name.
 * @param {string} line
 * @param {LineState} state
 * @returns {{ desc: string, amount: number }|null}
 */
function positionOutLine(line, state) {
  if (tableBreak(line, state)) return null;
  if (NOT_POSITION.test(line)) { state.name = { text: '', gap: 0 }; return null; }
  const amounts = amountsIn(line), desc = positionText(line);
  if (!amounts.length) { keepName(line, desc, state); return null; }
  const waiting = state.name.gap < NAME_GAP ? state.name.text : '';
  const name = enoughLetters(desc) ? desc : waiting;
  state.name = name ? { text: '', gap: 0 } : { text: waiting, gap: state.name.gap + 1 };
  return name ? { desc: name, amount: amounts.at(-1) } : null;
}

/** Lines that lower the total or are tax on top of the items */
const DISCOUNT_RE = /rabatt|discount|gutschein|coupon/i;
const TAX_RE = /mwst|\bust\b|umsatzsteuer|steuer|\bvat\b|\btax\b/i;
/** The largest discount the receipt names, 0 without one. @param {string[]} lines @returns {number} */
const discountIn = (lines) => Math.max(0, ...lines.filter((l) => DISCOUNT_RE.test(l)).map((l) => amountsIn(l).at(-1) || 0));
/** rounding per item */
const ROUNDING = 0.02;

/**
 * How much of the total no item explains. Tax on top of net prices does not count.
 * @param {string} text
 * @param {number|null} total
 * @param {Array<{ amount: number }>} positions
 * @returns {number} 0 = nothing missing, or not to be told
 */
export function missingAmount(text, total, positions) {
  if (!total || total < 0 || !positions.length) return 0;
  const lines = linesOut(text), slack = ROUNDING * positions.length + CENT;
  const missing = total + discountIn(lines) - positions.reduce((sum, p) => sum + p.amount, 0);
  const taxes = lines.filter((l) => TAX_RE.test(l)).flatMap(amountsIn);
  const isTax = taxes.some((t) => Math.abs(t - missing) <= slack);
  return missing > slack && !isTax ? Math.round(missing * 100) / 100 : 0;
}
