// Receipt reader: reads purchase date, receipt number, vendor, total amount and line items from a purchase receipt (PDF, photo, XML)
// as a SUGGESTION only; nothing is saved here. Reusable (purchase receipts, later goods receipt). Works without AI, in stages:
//   1. E-invoice: XRechnung XML (UBL/CII) or ZUGFeRD/Factur-X (XML embedded in the PDF) → exact values
//   2. PDF with text: own PDF text reader (lib/billing/receipt-reader/pdf-*.js) + rules (lib/billing/receipt-reader/rules.js)
//   3. Photo or scanned PDF: text recognition with Tesseract if installed (lib/billing/receipt-reader/ocr.js) + the same rules
//   4. AI (only if set up and the earlier stages found nothing usable)
// Every value gets a confidence level: high (e-invoice or clearly labelled) or medium.
import { openPdf, isEncrypted } from './receipt-reader/pdf-file.js';
import { PdfLimitError } from './receipt-reader/pdf-syntax.js';
import { extractText } from './receipt-reader/pdf-text.js';
import { embeddedFiles, scanImages } from './receipt-reader/pdf-attachment.js';
import { readEInvoice, looksLikeXml } from './receipt-reader/e-invoice.js';
import { readText } from './receipt-reader/rules.js';
import { positionsOutText, missingAmount } from './receipt-reader/positions.js';
import { ocrStatus, recognize } from './receipt-reader/ocr.js';
import { llmChat, llmVision, llmOn } from '../ai/llm.js';
import { round2, parseAmount, currencyCode, currencyName, isPlausibleDate, latestDocumentDate, groupThousands } from '../util/util.js';
import { receiptRedact, aiOnHomeNetwork } from './receipt-redaction.js';
import { cutText } from '../../shared/cut-text.js';

export { ocrStatus };

/** @typedef {'high'|'medium'} Confidence */
/** @typedef {'xrechnung'|'zugferd'|'pdf-text'|'ocr'|'ai'} ReceiptSource */
/**
 * @typedef {object} ReceiptResult
 * @property {string|null} date purchase date YYYY-MM-DD
 * @property {string|null} number receipt number
 * @property {string|null} vendor vendor
 * @property {number|null} total total amount, gross
 * @property {ReceiptSource|null} source where the values come from
 * @property {{ date: Confidence|null, number: Confidence|null, vendor: Confidence|null, total: Confidence|null }} confidence
 * @property {string|null} [currency] currency as stated on the receipt (ISO 4217), null = not recognised
 * @property {boolean} [credit] credit note (amount negative)
 * @property {Array<{ text: string, amount: number }>} [positions] line items (exact for e-invoices, otherwise a suggestion from the text)
 * @property {string|null} message note for the user (protected, nothing found, text recognition missing …)
 */
/**
 * @typedef {object} ReadOptions
 * @property {boolean} [ocr=true] allow text recognition for photos and scans
 * @property {import('../ai/llm.js').LlmConfig|null} [ki] configured AI (null = none)
 * @property {boolean} [aiRedact=true] send only redacted text, no image, to an AI outside the home network (lib/billing/receipt-redaction.js)
 * @property {number} [pdfTimeMs] time limit for reading the PDF
 * @property {number} [now] point in time to use as today (for tests)
 */

const FIELDS = /** @type {const} */ (['date', 'number', 'vendor', 'total']);
/** number of characters (without whitespace) a PDF needs to count as a "PDF with text" */
const MIN_TEXT_CHARS = 20;
const AI_TEXT_CHARS = 8000;
const AI_TIMEOUT_LOCAL_MS = 180000;
const AI_TIMEOUT_API_MS = 60000;
const AI_MAX_TOKENS = 300;
const MAX_TOTAL = 1_000_000;
const NUMBER_MAX = 40;
const VENDOR_MAX = 80;
const AI_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const AI_SCHEMA = { type: 'object', properties: { date: { type: 'string' }, number: { type: 'string' }, vendor: { type: 'string' }, total: { type: 'number' },
  currency: { type: 'string' } } };
const AI_PROMPT = 'Lies aus diesem Kaufbeleg: Rechnungs- bzw. Kaufdatum (JJJJ-MM-TT), Rechnungs- bzw. Belegnummer, '
  + 'Händler (Firma, die verkauft hat), Gesamtbetrag brutto als Zahl und die Währung dieses Betrags (ISO-Code wie EUR, USD, CHF). '
  + 'Antworte nur mit dem JSON-Objekt {date, number, vendor, total, currency}. Was nicht im Beleg steht, weglassen – nichts raten.';
const AI_SYSTEM = 'Du liest Kaufbelege und Rechnungen. Antworte nur mit dem JSON-Objekt.';
const MIN_FILE_BYTES = 8;          // no recognisable file type can be shorter
const PDF_HEADER_SCAN_BYTES = 1024; // "%PDF-" may appear slightly after the start of the file
const MIN_RECEIPT_YEAR = 2000;     // older dates from the AI answer count as implausible
export const MESSAGES = {
  encrypted: 'Das PDF ist geschützt (verschlüsselt). Trage die Angaben von Hand ein.',
  tooBig: 'Das PDF ist zu groß oder zu aufwendig zum Auslesen. Trage die Angaben von Hand ein.',
  broken: 'Das PDF ließ sich nicht lesen. Trage die Angaben von Hand ein.',
  noOcr: 'Für Fotos: Texterkennung nicht installiert. Trage die Angaben von Hand ein.',
  ocrOff: 'Texterkennung für Fotos ist ausgeschaltet. Trage die Angaben von Hand ein.',
  ocrFailed: 'Die Texterkennung hat nicht geklappt. Trage die Angaben von Hand ein.',
  nothing: 'Im Beleg nichts Passendes erkannt. Trage die Angaben von Hand ein.',
  aiUnusable: 'Die KI hat keine brauchbare Antwort geliefert.',
  unknown: 'Unbekannte Dateiart. Erlaubt sind PDF, Foto (JPEG, PNG, WebP) oder E-Rechnung (XML).',
};

/**
 * Returns an empty result.
 * @returns {ReceiptResult} empty result
 */
const empty = () => ({ date: null, number: null, vendor: null, total: null, source: null, confidence: { date: null, number: null, vendor: null, total: null }, message: null });
/**
 * Is the result usable (at least date or amount recognised)?
 * @param {ReceiptResult|null} r
 * @returns {boolean} usable = at least date or amount
 */
const useful = (r) => !!(r && (r.date || r.total !== null));

/** A date no receipt can carry (year 3024, next month) is a misreading, whatever stage read it. @param {unknown} v @returns {string|null} */
const documentDay = (v) => (isPlausibleDate(v) && String(v) <= latestDocumentDate() ? String(v) : null);

/**
 * Wrap values with source and confidence (missing values get no confidence).
 * @param {{ date?: string|null, number?: string|null, vendor?: string|null, total?: number|null, currency?: string|null, credit?: boolean,
 *   positions?: Array<{ text: string, amount: number }> }} v
 * @param {ReceiptSource} source
 * @param {Partial<ReceiptResult['confidence']>|Confidence} confidence per field or for all
 * @returns {ReceiptResult}
 */
function result(v, source, confidence) {
  /** @type {Record<string, any>} fields are set one after the other */
  const r = { ...empty(), source };
  for (const f of FIELDS) {
    r[f] = (f === 'date' ? documentDay(v[f]) : v[f]) ?? null;
    r.confidence[f] = r[f] === null ? null : (typeof confidence === 'string' ? confidence : confidence[f]) || 'medium';
  }
  // Foreign currency: do not report the amount as "certain" – it first has to be converted to euros
  r.currency = v.currency ?? null;
  if (r.currency && r.currency !== 'EUR' && r.total !== null) r.confidence.total = 'medium';
  if (v.credit) r.credit = true;
  if (v.positions && v.positions.length) r.positions = v.positions;
  return /** @type {ReceiptResult} */ (r);
}
/** Note on currency and credit note – neither may be silently taken over as a euro expense. @param {ReceiptResult} r @returns {string|null} */
function amountNote(r) {
  const notes = [r.credit ? 'Gutschrift: Der Betrag ist eine Erstattung (als Minus übernommen).' : ''];
  if (r.currency && r.currency !== 'EUR' && (r.total !== null || (r.positions || []).length)) {
    const total = r.total === null ? '' : `: ${groupThousands(r.total.toFixed(2).replace('.', ','))}`;
    notes.push(`Betrag laut Beleg in ${currencyName(r.currency)}${total}. Rechne ihn in Euro um und trag ihn selbst ein.`);
  }
  return notes.filter(Boolean).join(' ') || null;
}

/** The app says when the items read from a text do not add up to the total. @param {ReceiptResult} r @param {string} text @returns {string} */
function missingNote(r, text) {
  const missing = r.source === 'pdf-text' || r.source === 'ocr' ? missingAmount(text, r.total, r.positions || []) : 0;
  if (!missing || (r.currency && r.currency !== 'EUR')) return '';
  return `Es fehlen Posten über ${groupThousands(missing.toFixed(2).replace('.', ','))} €. Prüfe die Liste am Beleg.`;
}

/**
 * The result of a later stage supplements an earlier one: only empty fields are filled.
 * @param {ReceiptResult|null} a earlier
 * @param {ReceiptResult} b later
 * @returns {ReceiptResult}
 */
function merge(a, b) {
  if (!a || !FIELDS.some((f) => a[f] !== null)) return b;
  /** @type {Record<string, any>} */
  const r = { ...a, confidence: { ...a.confidence } };
  for (const f of FIELDS) {
    if (r[f] === null && b[f] !== null) { r[f] = b[f]; r.confidence[f] = b.confidence[f]; }
  }
  // Currency and credit mark belong to the amount: they come from the stage that supplied it
  if (a.total === null && b.total !== null) Object.assign(r, { currency: b.currency ?? a.currency ?? null, credit: b.credit || a.credit });
  return /** @type {ReceiptResult} */ (r);
}

/**
 * Detect the file type from the content (the browser's value only counts as a hint).
 * @param {Buffer} buf
 * @param {string} [mime]
 * @returns {'pdf'|'xml'|'jpg'|'png'|'webp'|null}
 */
export function kindOf(buf, mime = '') {
  if (buf.length < MIN_FILE_BYTES) return null;
  if (buf.toString('latin1', 0, PDF_HEADER_SCAN_BYTES).includes('%PDF-')) return 'pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return looksLikeXml(buf) || /xml/.test(mime) ? 'xml' : null;
}

/** Stage 1 in the PDF: embedded e-invoice (ZUGFeRD/Factur-X). @param {import('./receipt-reader/pdf-file.js').PdfDoc} doc @returns {ReceiptResult|null} */
function embeddedInvoice(doc) {
  for (const data of embeddedFiles(doc)) {
    const e = looksLikeXml(data) ? readEInvoice(data) : null;
    if (e && (e.date || e.total !== null)) return result(e, 'zugferd', 'high');
  }
  return null;
}

/**
 * Read the PDF: e-invoice in the attachment, otherwise text + rules; keep images for text recognition.
 * @param {Buffer} buf
 * @param {ReadOptions} opts
 * @returns {{ result: ReceiptResult|null, text: string, images: import('./receipt-reader/pdf-attachment.js').PdfImage[], message: string|null }}
 */
function readPdf(buf, opts) {
  try {
    const doc = openPdf(buf, opts.pdfTimeMs ? { timeMs: opts.pdfTimeMs } : {});
    if (isEncrypted(doc)) return { result: null, text: '', images: [], message: MESSAGES.encrypted };
    const invoice = embeddedInvoice(doc);
    if (invoice) return { result: invoice, text: '', images: [], message: null };
    const text = extractText(doc);
    const hasText = text.replace(/\s/g, '').length >= MIN_TEXT_CHARS;
    const fromRules = hasText ? readText(text, opts.now) : null;
    const r = fromRules ? result(fromRules, 'pdf-text', fromRules.confidence) : null;
    return { result: r, text: hasText ? text : '', images: useful(r) ? [] : scanImages(doc), message: null };
  } catch (e) {
    return { result: null, text: '', images: [], message: e instanceof PdfLimitError ? MESSAGES.tooBig : MESSAGES.broken };
  }
}

/**
 * Stage 3: text recognition on images (photo or pages of a scan), then the text goes through the rules.
 * @param {Array<{ data: Buffer, ext: string }>} images
 * @param {ReadOptions} opts
 * @returns {Promise<{ result: ReceiptResult|null, text: string, message: string|null }>}
 */
async function readImages(images, opts) {
  if (!images.length) return { result: null, text: '', message: null };
  if (opts.ocr === false) return { result: null, text: '', message: MESSAGES.ocrOff };
  if (!(await ocrStatus()).available) return { result: null, text: '', message: MESSAGES.noOcr };
  let text = '';
  try {
    for (const im of images) text += `${await recognize(im.data, im.ext)}\n`;
  } catch { return { result: null, text, message: MESSAGES.ocrFailed }; }
  const fromRules = readText(text, opts.now);
  return { result: result(fromRules, 'ocr', fromRules.confidence), text, message: null };
}

/** Check the date from the AI answer. @param {unknown} v @returns {string|null} */
function aiDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCDate() === Number(m[3]) && Number(m[1]) >= MIN_RECEIPT_YEAR ? m[0] : null;
}

/** Convert the AI answer into values – plausible ones only. @param {string} answer @returns {ReceiptResult|null} */
function cleanAiAnswer(answer) {
  let a = {};
  try { a = JSON.parse(String(answer).replace(/^```(?:json)?\s*|(?<!\s)\s*```$/g, '')); } catch { return null; }
  const total = parseAmount(a.total ?? '');
  const text = (v, max) => (typeof v === 'string' && v.trim() ? cutText(v.trim(), max) : null);
  return result({ date: aiDate(a.date), number: text(a.number, NUMBER_MAX), vendor: text(a.vendor, VENDOR_MAX),
    total: total > 0 && total < MAX_TOTAL ? round2(total) : null, currency: currencyCode(a.currency) }, 'ai', 'medium');
}

/**
 * Stage 4: ask the AI – with the text that was read, otherwise with the image.
 * @param {import('../ai/llm.js').LlmConfig} cfg
 * @param {string} text
 * @param {{ data: Buffer, mime: string }|null} image
 * @param {boolean} [redact] AI outside the home network: text without personal data, no image (default, K8-01)
 * @returns {Promise<ReceiptResult|null|undefined>} null = asked, but nothing usable came back; undefined = not asked
 */
async function askAi(cfg, text, image, redact = true) {
  const outside = redact && !aiOnHomeNetwork(cfg);
  if (outside) { text = receiptRedact(text); image = null; } // a photo cannot be redacted – so it has to be entered by hand
  const timeoutMs = cfg.provider === 'ollama' ? AI_TIMEOUT_LOCAL_MS : AI_TIMEOUT_API_MS;
  const common = { json: true, schema: AI_SCHEMA, maxTokens: AI_MAX_TOKENS, timeoutMs, system: AI_SYSTEM };
  try {
    if (text.trim()) {
      const content = `${AI_PROMPT}\n\n${text.slice(0, AI_TEXT_CHARS)}`;
      return cleanAiAnswer(await llmChat(cfg, { ...common, messages: [{ role: 'user', content }] }));
    }
    if (image && AI_IMAGE_MIME.has(image.mime)) {
      const images = [{ mime: image.mime, b64: image.data.toString('base64') }];
      return cleanAiAnswer(await llmVision(cfg, { ...common, prompt: AI_PROMPT, images }));
    }
  } catch { return null; /* AI unreachable or answer unusable – so it has to be entered by hand */ }
  return undefined;
}

/**
 * Stages 1–3 per file type.
 * @param {Buffer} buf
 * @param {'pdf'|'xml'|'jpg'|'png'|'webp'} kind
 * @param {ReadOptions} opts
 * @returns {Promise<{ result: ReceiptResult|null, text: string, image: { data: Buffer, mime: string }|null, message: string|null }>}
 */
async function readStages(buf, kind, opts) {
  if (kind === 'xml') {
    const e = readEInvoice(buf);
    return { result: e ? result(e, 'xrechnung', 'high') : null, text: '', image: null, message: e ? null : MESSAGES.unknown };
  }
  const photo = kind !== 'pdf' ? { data: buf, ext: kind, mime: `image/${kind === 'jpg' ? 'jpeg' : kind}` } : null;
  const pdf = photo ? { result: null, text: '', images: [photo], message: null } : readPdf(buf, opts);
  if (useful(pdf.result) || pdf.message) return { result: pdf.result, text: pdf.text, image: null, message: pdf.message };
  const ocr = await readImages(pdf.images, opts);
  const jpeg = pdf.images.find((i) => i.ext === 'jpg' || i.ext === 'png' || i.ext === 'webp');
  const image = jpeg ? { data: jpeg.data, mime: jpeg.mime } : null;
  return { result: ocr.result ? merge(pdf.result, ocr.result) : pdf.result, text: ocr.text || pdf.text, image, message: ocr.message };
}

/**
 * Read a receipt.
 * @param {Buffer} buf file content
 * @param {string} [mime] the browser's value (hint only)
 * @param {ReadOptions} [opts]
 * @returns {Promise<ReceiptResult>}
 */
export async function readReceipt(buf, mime = '', opts = {}) {
  const kind = kindOf(buf, mime);
  if (!kind) return { ...empty(), message: MESSAGES.unknown };
  const stages = await readStages(buf, kind, opts);
  let r = stages.result || empty();
  const aiAllowed = opts.ki && llmOn(opts.ki) && stages.message !== MESSAGES.encrypted;
  let aiFailed = false;
  if (!useful(r) && aiAllowed) {
    const ai = await askAi(opts.ki, stages.text, stages.image, opts.aiRedact !== false);
    // The text of the earlier stage names the currency even where it found no amount; an AI that says nothing must not turn dollars into euros
    aiFailed = ai === null;
    if (ai && FIELDS.some((f) => ai[f] !== null)) r = merge(stages.result, { ...ai, currency: ai.currency ?? stages.result?.currency ?? null });
  }
  const found = FIELDS.some((f) => r[f] !== null);
  const positions = r.positions && r.positions.length ? r.positions : positionsOutText(stages.text, r.total);
  const note = [amountNote({ ...r, positions }), missingNote({ ...r, positions }, stages.text)].filter(Boolean).join(' ') || null;
  const problem = [stages.message, aiFailed ? MESSAGES.aiUnusable : null].filter(Boolean).join(' ');
  return { ...r, positions, message: useful(r) || note ? note : problem || (found ? null : MESSAGES.nothing) };
}
