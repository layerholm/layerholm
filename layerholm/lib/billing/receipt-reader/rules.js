// Rules that read purchase date, receipt number, vendor and total amount out of the text of a receipt (PDF text or text recognition)
// without AI. Each rule collects candidates with scores (label in front, position in the receipt)
// and takes the best one. Confidence "high" means that a clear label was present (e.g. the invoice date label
// or the total amount label); "medium": only inferred (e.g. largest amount with a € sign, first company line).

import { cutText } from '../../../shared/cut-text.js';
/** @typedef {'high'|'medium'} Confidence */
/** @typedef {{ value: any, score: number, order: number }} Candidate */
/**
 * @typedef {object} TextResult
 * @property {string|null} date YYYY-MM-DD
 * @property {string|null} number
 * @property {string|null} vendor
 * @property {number|null} total
 * @property {string|null} currency currency (ISO 4217, e.g. EUR, USD) or null
 * @property {{ date: Confidence|null, number: Confidence|null, vendor: Confidence|null, total: Confidence|null }} confidence
 * @property {boolean} [credit] credit note (amount negative)
 */

// Credit note as text (PDF text, photo): a heading line with the word for credit note, cancellation invoice or invoice correction
// (German or English; at most followed by a number) or a line labelled credit amount or refund amount. Only this
// strict, so that an invoice line such as a credit from a previous order (−5,00 €) does not flip the whole invoice
const CREDIT_TITLE_RE = new RegExp(String.raw`^\s*(?:(?:gutschrift|credit\s*note|stornorechnung|rechnungskorrektur)`
  + String.raw`(?:\s*(?:nr\.?|no\.?|nummer|#)?\s*[\w./-]*)?\s*$|(?:gutschriftsbetrag|erstattungsbetrag)\b)`, 'im');

const MONTHS = { jan: 1, januar: 1, january: 1, jän: 1, jänner: 1, feb: 2, februar: 2, february: 2, mär: 3, mar: 3, mrz: 3, märz: 3, maerz: 3, march: 3,
  apr: 4, april: 4, mai: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  okt: 10, oct: 10, oktober: 10, october: 10, nov: 11, november: 11, dez: 12, dec: 12, dezember: 12, december: 12 };
const D_NUM = /(?<![\d.])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?![\d])/g;
const D_ISO = /(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g;
const D_DAY_MONTH = /(?<![\d.])(\d{1,2})(?:\.|st|nd|rd|th)?[\s-]*([A-Za-zÄÖÜäöü]{3,9})\.?[\s,-]+(\d{4})(?!\d)/g;
const D_MONTH_DAY = /(?<![A-Za-zÄÖÜäöü])([A-Za-zÄÖÜäöü]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/g;
const MIN_YEAR = 2000;
const TWO_DIGIT_CENTURY = 2000;
const MONTHS_PER_YEAR = 12;
/** a receipt is not dated further in the future than this (typos, due dates) */
const MAX_FUTURE_MS = 60 * 24 * 3600 * 1000;

const SCORE_STRONG = 100;
const SCORE_ORDER = 80;
const SCORE_GENERIC = 60;
const SCORE_WEAK = 70;
const SCORE_ORDER_NUMBER = 70;
const SCORE_NONE = 20;
const PREV_LINE_PENALTY = 15;
const NEXT_LINE_PENALTY = 10;
const PAYABLE_BONUS = 10;
const HIGH_FROM = 60;
/** Order of the date candidates: first the line, then the position within the line (lines are shorter than that) */
const ORDER_PER_LINE = 1000;

// Long patterns are assembled from parts (String.raw: backslashes stay as in the regex literal).
/** Label of the invoice or receipt date */
const DATE_LABEL_INVOICE = new RegExp(String.raw`rechnungs-?\s?datum|belegdatum|invoice\s*date|date\s*of\s*(issue|invoice)|issue\s*date|`
  + String.raw`ausstellungsdatum|datum\s*der\s*rechnung|bondatum|quittungsdatum|receipt\s*date`, 'i');
/** Label of the order or purchase date */
const DATE_LABEL_ORDER = new RegExp(String.raw`bestell-?\s?datum|order\s*date|kaufdatum|date\s*of\s*purchase|purchase\s*date|auftragsdatum|`
  + String.raw`order\s*placed|bestellt\s*am|gekauft\s*am|datum\s*der\s*bestellung|bestellung\s*vom`, 'i');
const DATE_LABELS = [
  [DATE_LABEL_INVOICE, SCORE_STRONG],
  [DATE_LABEL_ORDER, SCORE_ORDER],
  [/\bdatum\b|\bdate\b|\bvom\b|\bam\b/i, SCORE_GENERIC],
];
const DATE_SKIP = new RegExp(String.raw`liefer|leistung|fällig|faellig|\bdue\b|zahlbar|zahlungsziel|valuta|gültig|gueltig|versand|ship|deliver|geburt|`
  + String.raw`bis\s*zum|bis\s*spätestens|spätestens|abbuchung|einzug|period`, 'i');

/** Label of the own invoice/receipt number – a reference to another invoice (in a credit note) is not the own number */
const NUMBER_LABEL_INVOICE = new RegExp(
  String.raw`(?:rechnungs?|invoice|beleg|quittungs?|receipt|kassenbon|bon|gutschrifts?|storno|korrektur|credit\s*note)`
  + String.raw`\s*-?\s*(?:nummer|number|nr\.?|no\.?|#|num\.?|id)`
  + String.raw`|(?:^|\s)(?<!\b(?:zu|zur|zum|to|ref\.?|bezug auf)\s)(?:rechnung|invoice|gutschrift)\s*(?=#?\s*[A-Z0-9]*\d)`, 'i');
const NUMBER_LABELS = [
  [NUMBER_LABEL_INVOICE, SCORE_STRONG],
  [/(?:bestell|bestellungs|auftrags?|order|vorgangs)\s*-?\s*(?:nummer|number|nr\.?|no\.?|#|id|num\.?)|order\s*(?=#)/i, SCORE_ORDER_NUMBER],
];
const NUMBER_TOKEN = /^[\s:.#°-]*(?:(?:nr|no|nummer|number)\.?[\s:.#-]*)?([A-Z0-9][A-Z0-9\-/._]{1,39})/i;
const MIN_NUMBER_CHARS = 3;   // shorter matches are not a receipt number

const TOTAL_STRONG = new RegExp(
  String.raw`gesamtbetrag|rechnungsbetrag|endbetrag|zahlbetrag|zahlungsbetrag|zu\s*zahlen|gesamtsumme|endsumme|rechnungssumme|bestellsumme|`
  + String.raw`bruttobetrag|summe\s*\(?brutto|gesamt\s*\(?brutto|brutto\s*gesamt|gesamtpreis|grand\s*total|total\s*amount|amount\s*due|`
  + String.raw`total\s*due|balance\s*due|invoice\s*total|order\s*total|total\s*paid|amount\s*paid|total\s*to\s*pay|bezahlter\s*betrag|`
  + String.raw`gesamt\s*inkl|total\s*incl`, 'i');
const TOTAL_WEAK = /\bgesamt\b|\btotal\b|\bsumme\b|\bbrutto\b|\bbetrag\b|\bsum\b/i;
const TOTAL_NOT = new RegExp(
  String.raw`netto|\bnet\b|zwischensumme|sub\s*-?\s*total|zzgl|exkl|excl|ohne\s*(mwst|ust)|mwst|\bust\b|umsatzsteuer|steuer|\btax\b|\bvat\b|`
  + String.raw`versand|shipping|porto|rabatt|discount|gutschein|anzahlung|einzelpreis|stückpreis|unit\s*price|ersparnis|gespart|you\s*saved`, 'i');
const INCL_TAIL = /\b(inkl|incl|including|enthält|enthalten)\b.*$/i;
/** Amount: thousands separated by . , ' ’ or a (non-breaking) space; cents as two digits or as a comma/dash form (= ,00).
 *  The lookbehind prevents a match from starting in the middle of a number (a space-grouped 1 234,56 is never read as 234,56). */
const AMOUNT_RE = /(?<![\d.,'’]|\d[ '’\u00a0\u202f])(-?)(\d{1,3}(?:[.,'’\u00a0\u202f ]\d{3})+|\d+)[.,](\d{2}|[-–])(?![.,]?\d)/g;
/** The amount to pay beats the gross sum: "amount due" comes after discount or down payment and is the amount actually paid. */
const TOTAL_PAYABLE = /zahlbetrag|zahlungsbetrag|zu\s*zahlen|amount\s*due|total\s*due|balance\s*due|total\s*paid|amount\s*paid|total\s*to\s*pay|bezahlter\s*betrag/i;
/** Cash lines of a till receipt (given, change) are never the total amount. */
const CASH_LINE = /\bbar\b|gegeben|rückgeld|rueckgeld|wechselgeld|\bchange\b|\bcash\b/i;
const CURRENCY_RE = /€|\beur\b|\$|\busd\b|\bchf\b|£|zł|kč|¥|\b(?:pln|czk|sek|nok|dkk|huf|jpy|cny)\b/i;
/** Day and month with their dots, "24.12.": behind "Fr." this is Friday's date, not an amount */
const DAY_AND_MONTH = String.raw`(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.`;
/** Detect the currency by symbol or code (ISO 4217); euro first because it appears on almost every German receipt */
/** @type {Array<[string, RegExp]>} */
const CURRENCY_MARKS = /** @type {[string, RegExp][]} */ ([['EUR', /€|\beur\b/i], ['USD', /\$|\busd\b/i], ['CHF', /\bchf\b/i], ['GBP', /£|\bgbp\b/i],
  ['PLN', /zł|\bpln\b/i], ['CZK', /kč|\bczk\b/i], ['SEK', /\bsek\b/i], ['NOK', /\bnok\b/i], ['DKK', /\bdkk\b/i], ['HUF', /\bhuf\b/i], ['JPY', /¥|\bjpy\b/i], ['CNY', /\bcny\b/i],
  // "Fr." also means Friday: in front of a number only with two decimals, and not in front of a date ("Fr. 24.12.", "Fr. 24.12.2026")
  ['CHF', new RegExp(String.raw`(?<![a-z])(?:sfr\.|fr\.(?!\s?${DAY_AND_MONTH}))\s?\d[\d'’]*[.,]\d{2}(?![.,]?\d)`
    + String.raw`|\d[.,]\d{2}\s?s?fr\.`, 'i')], ['KR', /\d\s?kr(?![a-zäöü])|(?<![a-z])kr\.?\s?\d/i],
  ...['AUD', 'CAD', 'NZD', 'RON', 'BGN', 'TRY', 'HKD', 'SGD', 'INR', 'KRW', 'BRL'].map((code) => [code, new RegExp(`\\b${code}\\s?\\d|\\d[.,]\\d{2}\\s?${code}\\b`)])]);
const MAX_AMOUNT = 1_000_000;

/** known shops and manufacturers around 3D printing: display name, pattern */
const KNOWN_VENDORS = [
  ['Bambu Lab', /bambu\s*lab|bambulab/i], ['3DJake', /3d\s*jake/i], ['Amazon', /amazon/i], ['Prusa Research', /prusa/i], ['Creality', /creality/i],
  ['Elegoo', /elegoo/i], ['Anycubic', /anycubic/i], ['Conrad', /conrad\s*electronic|conrad\.(de|at|ch|com)|\bconrad\b/i], ['Reichelt', /reichelt/i],
  ['eBay', /\bebay\b/i], ['Galaxus', /galaxus/i], ['Digitec', /digitec/i], ['Kaufland', /kaufland/i], ['MediaMarkt', /media\s*markt/i],
  ['Saturn', /\bsaturn\b/i], ['Cyberport', /cyberport/i], ['notebooksbilliger.de', /notebooksbilliger/i], ['Alternate', /\balternate\b/i],
  ['Mindfactory', /mindfactory/i], ['Voelkner', /voelkner/i], ['AliExpress', /aliexpress/i], ['Qidi Tech', /\bqidi/i], ['Flashforge', /flashforge/i],
  ['Sovol', /\bsovol\b/i], ['Snapmaker', /snapmaker/i], ['Polymaker', /polymaker/i], ['Sunlu', /\bsunlu\b/i], ['Extrudr', /extrudr/i],
  ['Formfutura', /formfutura/i], ['DasFilament', /das\s*filament|dasfilament/i], ['Filamentworld', /filamentworld/i], ['Geeetech', /geeetech/i],
  ['Ultimaker', /ultimaker/i], ['Anker', /ankermake/i], ['E3D', /\be3d\b/i], ['BIGTREETECH', /bigtreetech/i], ['Otto', /\botto\s*(gmbh|\.de)/i],
];
/** Legal form as a separate word (GmbH, AG, Ltd …) – marks a company line */
const LEGAL_RE = new RegExp(String.raw`(?:^|[\s,])(GmbH(?:\s*&\s*Co\.?\s*KG)?|AG|UG(?:\s*\(haftungsbeschränkt\))?|KG|OHG|e\.\s?K\.?|e\.\s?Kfm\.?|`
  + String.raw`GbR|SE|Ltd\.?|Limited|Inc\.?|LLC|Corp\.?|S\.?\s?à\s?r\.?\s?l\.?|SARL|B\.\s?V\.?|N\.\s?V\.?|s\.\s?r\.\s?o\.?|S\.p\.A\.|S\.r\.l\.|`
  + String.raw`Co\.,?\s?Ltd\.?)(?=$|[\s,.;)·|•])`);
/** Imprint and contact lines: often contain a legal form but are not a sender line */
const NOT_VENDOR_LINE = new RegExp(String.raw`amtsgericht|registergericht|handelsregister|\bhr[ab]\b|geschäftsführ|vorstand|sitz\s*(der|:)|`
  + String.raw`\biban\b|\bbic\b|\bbank\b|konto|steuer|ust-?id|vat\s*(id|no|reg)|telefon|e-?mail|www\.|kunden(nr|nummer)|seite\s*\d`, 'i');
const CUSTOMER_BLOCK = new RegExp(String.raw`rechnungsadresse|lieferadresse|rechnungsempfänger|empfänger|bill\s*to|ship\s*to|sold\s*to|`
  + String.raw`billing\s*address|shipping\s*address|deliver\s*to|^\s*an:?\s*$|kunde:?\s*$`, 'i');
const CUSTOMER_BLOCK_LINES = 5;
const SENDER_SEPARATORS = /\s[·•|]\s/g;
const SENDER_MIN_SEPARATORS = 2;
const ZIP_RE = /\b\d{4,5}\b/;
const VENDOR_MAX = 80;
const HEADER_LINES = 8;
const SCORE_SENDER = 80;
const SCORE_LEGAL = 70;
const SCORE_KNOWN_MENTION = 60;
const ENGLISH_HINT = /\b(invoice|order|total|date|amount|receipt|subtotal|paid|tax)\b/gi;
const GERMAN_HINT = /\b(rechnung|datum|betrag|gesamt|summe|bestellung|mwst|ust|netto|brutto)\b/gi;
/** French, Italian and British receipts write the day first, even where they share words with English ("date", "total"). */
const DAY_FIRST_HINT = /\b(facture|fattura|montant|totale|factuur|sarl|srl|tva|iva|vat|gbp)\b|£/i;

/** Column boundary in the text of the PDF reader (large gap = three spaces) or of the text recognition */
const COLUMN_RE = / {3,}|\t+/;
/**
 * Which column of the line the position is in.
 * @param {string} line
 * @param {number} pos
 * @returns {number} which column the position is in
 */
const colOf = (line, pos) => line.slice(0, pos).split(COLUMN_RE).length - 1;
/**
 * Returns the content of this column ('' = does not exist)
 * @param {string} line
 * @param {number} col
 * @returns {string} content of this column ('' = does not exist)
 */
const cellAt = (line, col) => line.split(COLUMN_RE)[col] ?? '';

/** Best candidate: most points, on a tie the earlier one. @param {Candidate[]} list @returns {Candidate|null} */
function best(list) {
  return [...list].sort((a, b) => b.score - a.score || a.order - b.order)[0] || null;
}
/** Confidence of a candidate (high, medium) or null. @param {Candidate|null} c @param {number} [high=HIGH_FROM] @returns {Confidence|null} */
const conf = (c, high = HIGH_FROM) => (c ? (c.score >= high ? 'high' : 'medium') : null);
/**
 * Is the receipt more likely English (then 01/02/2026 = 2 January)?
 * @param {string} text
 * @returns {boolean} more likely an English receipt (for 01/02/2026 = 2 January)
 */
const isEnglish = (text) => !DAY_FIRST_HINT.test(text) && (text.match(ENGLISH_HINT) || []).length > (text.match(GERMAN_HINT) || []).length;

/** Valid date? Then YYYY-MM-DD. @param {number} y @param {number} m @param {number} d @param {number} now @returns {string|null} */
function ymd(y, m, d, now) {
  const year = y < 100 ? TWO_DIGIT_CENTURY + y : y;
  if (year < MIN_YEAR || m < 1 || m > MONTHS_PER_YEAR) return null;
  const t = Date.UTC(year, m - 1, d);
  const dt = new Date(t);
  if (dt.getUTCDate() !== d || t > now + MAX_FUTURE_MS) return null;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** Month from its name (0 = none). Abbreviated only up to 4 letters (e.g. "Sept") – otherwise a brand name could turn into March. @param {string} word @returns {number} */
function monthOf(word) {
  const w = word.toLowerCase();
  return MONTHS[w] || (w.length <= 4 ? MONTHS[w.slice(0, 3)] : 0) || 0;
}

/**
 * 01.02.2026, 1/2/26, 01-02-2026: dot and hyphen are always day.month; for the slash, what fits decides
 * (day > 12), otherwise the language of the receipt.
 * @param {RegExpMatchArray} m
 * @param {boolean} english
 * @param {number} now
 * @returns {string|null}
 */
function numericDate(m, english, now) {
  const a = Number(m[1]), b = Number(m[3]), y = Number(m[4]);
  const us = m[2] === '/' && (b > MONTHS_PER_YEAR || (a <= MONTHS_PER_YEAR && english));
  return us ? ymd(y, a, b, now) : ymd(y, b, a, now);
}

/**
 * All dates of a line with their position.
 * @param {string} line
 * @param {boolean} english
 * @param {number} now
 * @returns {Array<{ iso: string, index: number, end: number }>}
 */
export function datesIn(line, english, now = Date.now()) {
  const out = [];
  const add = (m, iso) => { if (iso) out.push({ iso, index: m.index, end: m.index + m[0].length }); };
  for (const m of line.matchAll(D_ISO)) add(m, ymd(Number(m[1]), Number(m[2]), Number(m[3]), now));
  for (const m of line.matchAll(D_NUM)) add(m, numericDate(m, english, now));
  for (const m of line.matchAll(D_DAY_MONTH)) add(m, monthOf(m[2]) ? ymd(Number(m[3]), monthOf(m[2]), Number(m[1]), now) : null);
  for (const m of line.matchAll(D_MONTH_DAY)) add(m, monthOf(m[1]) ? ymd(Number(m[3]), monthOf(m[1]), Number(m[2]), now) : null);
  return out.filter((d, i) => !out.some((o, k) => k !== i && o.index <= d.index && o.end >= d.end && o.end - o.index > d.end - d.index))
    .sort((a, b) => a.index - b.index);
}

/**
 * Points for a label (date); null = the label rules the value out (delivery date, due …).
 * @param {string} label text in front of the value
 * @returns {number|null} 0 = no label
 */
function dateLabelScore(label) {
  if (DATE_SKIP.test(label)) return null;
  const hit = DATE_LABELS.find(([re]) => /** @type {RegExp} */ (re).test(label));
  return hit ? Number(hit[1]) : 0;
}

/**
 * Candidates for the date of a line; label in the text before it, otherwise in the line above (table header).
 * @param {string[]} lines
 * @param {number} i
 * @param {boolean} english
 * @param {number} now
 * @returns {Candidate[]}
 */
function dateCandidates(lines, i, english, now) {
  let prevEnd = 0;
  const out = [];
  for (const d of datesIn(lines[i], english, now)) {
    const own = dateLabelScore(lines[i].slice(prevEnd, d.index));
    const above = own === 0 && i > 0 ? (dateLabelScore(cellAt(lines[i - 1], colOf(lines[i], d.index))) || dateLabelScore(lines[i - 1])) : 0;
    const score = own === null ? null : own || (above ? above - PREV_LINE_PENALTY : SCORE_NONE);
    if (score !== null) out.push({ value: d.iso, score, order: i * ORDER_PER_LINE + d.index });
    prevEnd = d.end;
  }
  return out;
}

/**
 * Receipt number after a label (or at the start of the next line).
 * @param {string} rest text after the label
 * @returns {string|null}
 */
function numberToken(rest) {
  const m = NUMBER_TOKEN.exec(rest);
  const tok = m ? m[1].replace(/(?<![._/-])[._/-]+$/, '') : '';
  if (tok.length < MIN_NUMBER_CHARS || !/\d/.test(tok) || datesIn(tok, false).length || /^\d+[.,]\d{2}$/.test(tok)) return null;
  return tok;
}

/** Candidates for the receipt number of a line. @param {string[]} lines @param {number} i @returns {Candidate[]} */
function numberCandidates(lines, i) {
  const out = [];
  for (const [re, score] of NUMBER_LABELS) {
    const m = /** @type {RegExp} */ (re).exec(lines[i]);
    if (!m) continue;
    const rest = lines[i].slice(m.index + m[0].length);
    const own = numberToken(rest.replace(/^[\s:.#°-]+/, '').split(COLUMN_RE)[0]); // value in the same line, but not from the neighbouring column
    const below = own ? null : numberBelow(lines, i, m.index, !rest.trim());
    if (own || below) out.push({ value: own || below, score: Number(score) - (own ? 0 : NEXT_LINE_PENALTY), order: i });
  }
  return out;
}

/**
 * Value below a label (table header with the labels in one line and the values in the line below).
 * @param {string[]} lines
 * @param {number} i line of the label
 * @param {number} pos position of the label
 * @param {boolean} lineEnd label is at the end of the line (then the start of the next line counts too)
 * @returns {string|null}
 */
function numberBelow(lines, i, pos, lineEnd) {
  const next = lines[i + 1];
  if (!next) return null;
  return numberToken(cellAt(next, colOf(lines[i], pos))) || (lineEnd ? numberToken(next) : null);
}

/** Amounts of a line (German and English number format). @param {string} line @returns {number[]} */
export function amountsIn(line) {
  const out = [];
  for (const m of line.matchAll(AMOUNT_RE)) {
    const cents = /\d\d/.test(m[3]) ? m[3] : '00';
    const v = Number(`${m[2].replace(/\D/g, '')}.${cents}`);
    if (v > 0 && v < MAX_AMOUNT) out.push(v);
  }
  return out;
}

/**
 * Points for a line as total amount (0 = no matching label or excluded: net, VAT …).
 * "incl. VAT" after the word does not exclude it.
 * @param {string} line
 * @returns {number}
 */
function totalLabelScore(line) {
  const head = line.replace(INCL_TAIL, '');
  if (TOTAL_NOT.test(head) || CASH_LINE.test(head)) return 0; // cash (given, change) is never the total amount
  if (TOTAL_PAYABLE.test(line)) return SCORE_STRONG + PAYABLE_BONUS;
  if (TOTAL_STRONG.test(line)) return SCORE_STRONG;
  return TOTAL_WEAK.test(head) ? SCORE_WEAK : 0;
}

/**
 * Candidate for the total amount of a line: the last (right-most) amount, otherwise the one in the next line.
 * @param {string[]} lines
 * @param {number} i
 * @returns {Candidate[]}
 */
function totalCandidates(lines, i) {
  const score = totalLabelScore(lines[i]);
  if (!score) return [];
  const own = amountsIn(lines[i]);
  if (own.length) return [{ value: own.at(-1), score, order: i }];
  const nextLine = lines[i + 1];
  const next = nextLine && !totalLabelScore(nextLine) && !CASH_LINE.test(nextLine) ? amountsIn(nextLine) : [];
  return next.length ? [{ value: next.at(-1), score: score - NEXT_LINE_PENALTY, order: i }] : [];
}

/**
 * Total amount: best label (amount due before gross sum), taking the largest amount; without a label the largest amount with a currency.
 * @param {string[]} lines
 * @returns {{ value: number, confidence: Confidence }|null}
 */
function findTotal(lines) {
  const cands = lines.flatMap((_, i) => totalCandidates(lines, i));
  const top = Math.max(0, ...cands.map((c) => c.score));
  const pick = cands.filter((c) => c.score === top).sort((a, b) => b.value - a.value)[0];
  if (pick) return { value: pick.value, confidence: pick.score >= SCORE_STRONG ? 'high' : 'medium' };
  const loose = lines.filter((l) => CURRENCY_RE.test(l) && !TOTAL_NOT.test(l)).flatMap(amountsIn);
  return loose.length ? { value: Math.max(...loose), confidence: 'medium' } : null;
}

/**
 * Known vendor: named in a company or web line or in the header = certain; only mentioned (e.g. as the brand
 * of a line item) = weak.
 * @param {string[]} lines
 * @returns {Candidate|null}
 */
function knownVendor(lines) {
  const out = [];
  for (const [name, re] of KNOWN_VENDORS) {
    const i = lines.findIndex((l) => /** @type {RegExp} */ (re).test(l));
    if (i < 0) continue;
    const inHead = i < HEADER_LINES && !amountsIn(lines[i]).length; // a line with a price is an item: it names the brand
    const strong = inHead || LEGAL_RE.test(lines[i]) || /www\.|\.(de|com|at|ch|eu|cn)\b|@/i.test(lines[i]);
    out.push({ value: name, score: strong ? SCORE_STRONG : SCORE_KNOWN_MENTION, order: i });
  }
  return best(out);
}

/**
 * Lines in the recipient's address field (after the billing address label, "Bill to" …) – the buyer is named there, not the vendor.
 * @param {string[]} lines
 * @returns {Set<number>}
 */
function customerLines(lines) {
  const out = new Set();
  lines.forEach((l, i) => {
    if (!CUSTOMER_BLOCK.test(l)) return;
    for (let k = i; k <= i + CUSTOMER_BLOCK_LINES && k < lines.length; k++) out.add(k);
  });
  return out;
}

/**
 * Sender line above the address field (company · street · postcode city) → first part; company line (GmbH, AG, Ltd …) → company part.
 * @param {string} line
 * @returns {Candidate|null}
 */
function vendorFromLine(line) {
  if (NOT_VENDOR_LINE.test(line)) return null;
  const parts = line.split(/\s[·•|]\s|,\s/).map((p) => p.trim()).filter(Boolean);
  if ((line.match(SENDER_SEPARATORS) || []).length >= SENDER_MIN_SEPARATORS && ZIP_RE.test(line) && /[A-Za-zÄÖÜäöü]{2}/.test(parts[0])) {
    return { value: parts[0], score: SCORE_SENDER, order: 0 };
  }
  const legal = parts.find((p) => LEGAL_RE.test(p) && /[A-Za-zÄÖÜäöü]{2}/.test(p.replace(LEGAL_RE, '')));
  return legal ? { value: legal, score: SCORE_LEGAL, order: 0 } : null;
}

/** Vendor: known shop, otherwise sender line or first company line (not from the buyer's address field). @param {string[]} lines @returns {Candidate|null} */
function findVendor(lines) {
  const known = knownVendor(lines);
  if (known && known.score >= SCORE_STRONG) return known;
  const skip = customerLines(lines);
  const cands = lines.map((l, i) => (skip.has(i) ? null : vendorFromLine(l))).map((c, i) => (c ? { ...c, order: i } : null)).filter(Boolean);
  const pick = best(cands) || known;
  return pick ? { ...pick, value: cutText(String(pick.value).replace(/\s{2,}/g, ' '), VENDOR_MAX) } : null;
}

/**
 * Currency of the receipt: that of the line with the total amount, otherwise the first one found in the text; null = none recognised.
 * An amount in a foreign currency must not be silently taken over as a euro expense.
 * @param {string[]} lines
 * @param {number|null} total recognised total amount
 * @returns {string|null}
 */
function findCurrency(lines, total) {
  /** First currency whose symbol or code appears in the text. @type {(text: string) => string|null} */
  const mark = (text) => { const hit = CURRENCY_MARKS.find(([, re]) => re.test(text)); return hit ? hit[0] : null; };
  const totalLine = total === null ? null : lines.find((l) => amountsIn(l).includes(total) && mark(l));
  return totalLine ? mark(totalLine) : mark(lines.join('\n'));
}

// Limits against crafted receipts (audit run 5, A2-01): long runs of whitespace made /\s+$/ run quadratically – an
// 871-byte PDF froze the app for almost a minute. Real receipts are far shorter.
const RECEIPT_LINES_MAX = 5000;
const RECEIPT_LINE_MAX = 500;
/**
 * Receipt text, bounded: at most RECEIPT_LINES_MAX lines of RECEIPT_LINE_MAX characters each, without trailing whitespace (an overlong
 * line thus does not push out a total line behind it).
 * @param {unknown} text
 * @returns {string[]}
 */
const limitedLines = (text) => String(text || '').split(/\r?\n/, RECEIPT_LINES_MAX)
  .map((l) => cutText(l, RECEIPT_LINE_MAX).trimEnd());
/**
 * All four values from the text of a receipt.
 * @param {string} text lines separated by \n
 * @param {number} [now=Date.now()]
 * @returns {TextResult}
 */
export function readText(text, now = Date.now()) {
  const lines = limitedLines(text).filter((l) => l.trim());
  const english = isEnglish(lines.join('\n'));
  const date = best(lines.flatMap((_, i) => dateCandidates(lines, i, english, now)));
  const number = best(lines.flatMap((_, i) => numberCandidates(lines, i)));
  const vendor = findVendor(lines);
  const total = findTotal(lines);
  const currency = findCurrency(lines, total ? total.value : null);
  // Foreign currency: amount only "medium" confidence – it first has to be converted to euros
  const totalConf = total && currency && currency !== 'EUR' ? 'medium' : total ? total.confidence : null;
  // Credit note: money flows back – as a minus like for the e-invoice (type 381), not as an expense
  const credit = CREDIT_TITLE_RE.test(lines.join('\n'));
  const value = total ? (credit ? -Math.abs(total.value) : total.value) : null;
  return {
    date: date ? date.value : null, number: number ? number.value : null, vendor: vendor ? vendor.value : null, total: value, currency,
    confidence: { date: conf(date), number: conf(number, SCORE_STRONG), vendor: conf(vendor, SCORE_STRONG), total: totalConf },
    ...(credit ? { credit: true } : {}),
  };
}
