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
// Limits against crafted receipts (audit run 29.11., N1): the patterns above run quadratically on very long lines or long
// runs of spaces – a 200 KB PDF otherwise froze the app for minutes. Whitespace is collapsed first,
// every line is shortened (real item lines are far shorter) and only the start of the text is read.
const LINE_MAX = 500;
const LINES_MAX = 5000;
const TEXT_TOTAL_MAX = 200_000;
/** Split text into short lines: whitespace (without line breaks) collapsed, lines and number of lines limited. @param {unknown} text @returns {string[]} */
const linesOut = (text) => String(text || '').slice(0, TEXT_TOTAL_MAX).split(/\r?\n/, LINES_MAX)
  .map((z) => cutText(z.replace(/[^\S\n]+/g, ' '), LINE_MAX));

/** Text of an item line without amounts, number and quantity. @param {string} line @returns {string} */
function positionText(line) {
  const bare = line.replace(AMOUNT_TEXT, ' ').replace(LEAD_RE, '').replace(/(?<!\s)\s+(?:x|×|stk\.?|stück|\d{1,3})\s*$/i, '')
    .replace(/\s{2,}/g, ' ').replace(/^[\s:–-]+|[\s:–-]+$/g, '').trim();
  return cutText(bare, TEXT_MAX);
}

/**
 * Items from the text that was read (PDF text or text recognition).
 * @param {string} text lines separated by \n
 * @param {number|null} [total] recognised total amount – larger amounts are not an item
 * @returns {Array<{ text: string, amount: number }>}
 */
export function positionsOutText(text, total = null) {
  const out = [], seen = new Set();
  /** last possible article name without an amount and how many lines back it is */
  let name = { text: '', gap: 0 };
  for (const line of linesOut(text)) {
    if (out.length >= MAX_POSITIONS) break;
    const outLine = positionOutLine(line, name);
    name = outLine.name;
    if (!outLine.position) continue;
    const { desc, amount } = outLine.position, key = `${desc}|${amount}`;
    if ((total !== null && total > 0 && amount > total + CENT) || seen.has(key)) continue;
    seen.add(key);
    out.push({ text: desc, amount });
  }
  return out;
}
/** Does the text have enough letters for a name? @type {(t: string) => boolean} */
const enoughLetters = (t) => (t.match(/[A-Za-zÄÖÜäöüß]/g) || []).length >= MIN_LETTERS;
/**
 * Evaluate a line: item with its own text, amount line without text (gets the name before it) or possible name.
 * @param {string} line
 * @param {{ text: string, gap: number }} name last name without an amount
 * @returns {{ position: { desc: string, amount: number }|null, name: { text: string, gap: number } }}
 */
function positionOutLine(line, name) {
  const sum = NOT_POSITION.test(line), amounts = sum ? [] : amountsIn(line);
  const on = { text: name.gap < NAME_GAP ? name.text : '', gap: name.gap + 1 };
  if (sum) return { position: null, name: { text: '', gap: 0 } };
  const desc = positionText(line);
  if (!amounts.length) {
    const newName = enoughLetters(desc) && !DETAIL_RE.test(line);
    return { position: null, name: newName ? { text: desc, gap: 0 } : on };
  }
  if (enoughLetters(desc)) return { position: { desc, amount: amounts.at(-1) }, name: { text: '', gap: 0 } };
  if (!on.text) return { position: null, name: on };
  return { position: { desc: on.text, amount: amounts.at(-1) }, name: { text: '', gap: 0 } };
}
