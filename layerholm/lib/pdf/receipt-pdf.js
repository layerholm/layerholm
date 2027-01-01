// Receipt as PDF (invoice, cancellation invoice, credit note, quote, dunning letter) – same content as the print view in the
// browser (public/invoice-print.js, invoiceReceiptHtml). Optionally with an embedded XML: then it is a ZUGFeRD/Factur-X invoice.
//
//   receiptPdf(d, { fonts, xml })   d = frozen document (invoice.js), fonts = { regular, bold } (ttf.js findFonts),
//                                 xml = CII text (invoice-cii.js) or null
// Page layout (A4, sizes in points): letterhead on the left (logo, company, address, contact), document data on the right;
// sender line + recipient; heading; items; totals; notes; footer with tax number and bank.
// If the items do not fit on one page, it continues on the next (footer on every page).
// The drawing functions share a state `ctx` (current page pg, write position y, lower limit bottom,
// sender from, recipient to).
import { createPdf, A4 } from './pdf.js';
import { decodeLogo } from './images.js';
import { formatEuro } from '../util/util.js';
import { TEST_MARK } from '../billing/test-data.js';
import { SAMPLE_MARK } from '../db/sample-marks.js';

// points per millimeter (1 inch = 72 pt = 25.4 mm)
const MM = 72 / 25.4;
const L = 18 * MM, R = A4.w - 18 * MM, TOP = A4.h - 18 * MM, BOTTOM = 26 * MM;
const GREY = [0.33, 0.33, 0.33], LINE = [0.8, 0.8, 0.8], BLACK = [0, 0, 0];
// Logo at most 200 × 60 px (at 96 dpi → × 0.75 in points)
const LOGO_MAX_W = 200 * 0.75, LOGO_MAX_H = 60 * 0.75;
// Recipient block ends here at the latest (window envelope), then the heading
const ADDRESS_BLOCK_END = TOP - 230;
const META_MIN_WIDTH = 150;
// document data: gap between label and value; sender line: distance of its rows
const META_GAP = 10, SENDER_ROW_HEIGHT = 10;
// the document data block takes at most half of the text width, the letterhead keeps this gap to it
const META_MAX_WIDTH = (R - L) / 2, HEAD_GAP = 12;
// address field of the window envelope (DIN 5008): 85 mm wide
const ADDRESS_WIDTH = 85 * MM;
// heading: distance between the rows of a long title, then to what follows
const TITLE_ROW_HEIGHT = 19, TITLE_GAP = 15;
const META_SIZE = 9;
// Line spacing in the letterhead (left) and in the document data block (right)
const HEAD_LINE_HEIGHT = 12;
const FOOTER_SIZE = 7.5, FOOTER_LINE_HEIGHT = 9;
// Distance of the lowest footer line from the bottom edge of the sheet
const FOOTER_BASELINE = 14 * MM;
const BODY_SIZE = 9.5, BODY_LINE_HEIGHT = 12.5;
// Item table: line spacing of the item text, size and spacing of the gray sub line
const POSITION_LINE_HEIGHT = 12, SUB_SIZE = 8, SUB_LINE_HEIGHT = 10;
// Columns of the item table
const COLS = { pos: L, text: L + 28, qty: R - 175, piece: R - 85, sum: R };
const TEXT_COL_WIDTH = COLS.qty - COLS.text - 60;
const TOTALS_X = R - 230;
// Product photos in the quote: largest area per photo (mm), gap below the photo in points
const PHOTO_MAX_W = 60 * MM, PHOTO_MAX_H = 45 * MM, PHOTO_GAP = 6;
const SMALL_BUSINESS_HINT = 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmer).';
// test documents (test mode for selling): light red, from bottom left to top right
const TEST_MARK_SIZE = 34;
const TEST_MARK_ANGLE = 52;
const PREVIEW_BELOW = 120; // points below the middle when the test mark is there already
const TEST_MARK_COLOR = /** @type {[number, number, number]} */ ([0.96, 0.66, 0.66]);
const EU_SUPPLY_HINT = 'Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1b i. V. m. § 6a UStG). '
  + 'Intra-Community supply – VAT exempt.';
const EXPORT_HINT = 'Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1a i. V. m. § 6 UStG). Export delivery – VAT exempt.';
// ZUGFeRD: profile and details of the embedded invoice XML (the file name is fixed by the standard)
const ZUGFERD_PROFILE = 'EN 16931';
const ZUGFERD_ATTACHMENT = {
  name: 'factur-x.xml',
  description: 'Rechnungsdaten (ZUGFeRD/Factur-X, EN 16931)',
  mime: 'text/xml',
  relationship: 'Alternative',
};
const ZUGFERD_HINT ='Diese Rechnung enthält die Rechnungsdaten zusätzlich maschinenlesbar (ZUGFeRD / Factur-X, Profil EN 16931).';

/**
 * Shared state of the drawing functions.
 * @typedef {object} ReceiptContext
 * @property {any} doc PDF document (createPdf)
 * @property {any} d frozen document
 * @property {Record<string, any>} from sender (d.from)
 * @property {Record<string, any>} to recipient (d.to)
 * @property {any} pg current page
 * @property {number} y write position
  * @property {number} bottom lower limit of the content (above the footer)
  * @property {boolean} credit correction (cancellation/credit note, amounts negative)
 * @property {boolean} dunning dunning letter
 * @property {boolean} free tax-free supply (EU/export)
  * @property {string} title heading
  * @property {(value: number) => string} sign amount with the sign of the document type
 */

/** Date YYYY-MM-DD → DD.MM.YYYY (anything else stays as it is). @param {string|null|undefined} ymd @returns {string} */
const dateDe = (ymd) => (/^\d{4}-\d{2}-\d{2}/.test(String(ymd || '')) ? `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}` : String(ymd || ''));

/**
  * Kind of document: correction (negative), dunning letter, tax free; heading.
  * @param {Record<string, any>} d document
 * @returns {{ credit: boolean, dunning: boolean, free: boolean, title: string, sign: (value: number) => string }}
 */
function documentKind(d) {
  const credit = d.type === 'cancellation' || d.type === 'credit_note';
  // Dunning letter (lib/billing/dunning.js): letter about an invoice – without tax lines, amounts as on the invoice (gross)
  const dunning = d.type === 'dunning';
  const free = d.tax_mode === 'K' || d.tax_mode === 'G';
  const title = dunning ? d.title : d.type === 'quote' ? 'Angebot' : d.type === 'credit_note' ? `Gutschrift (Rechnungskorrektur) ${d.no}` : `${d.title} ${d.no}`;
  return { credit, dunning, free, title, sign: (value) => (credit ? `−${formatEuro(value)}` : formatEuro(value)) };
}

/**
  * Bank line with IBAN in groups of four (display only).
 * @param {Record<string, any>} from sender
 * @returns {string}
 */
function bankLine(from) {
  const iban = String(from.iban).replace(/\s+/g, '').replace(/(.{4})/g, '$1 ').trim();
  return `Kontoinhaber: ${from.holder || from.name} · IBAN ${iban}${from.bic ? ` · BIC ${from.bic}` : ''}${from.bank ? ` · ${from.bank}` : ''}`;
}
/**
 * Rows of a text in the given width. A text that fits stays exactly as it is, a longer one is wrapped (a single long word is split).
 * @param {any} pg page
 * @param {unknown} text
 * @param {number} width
 * @param {object} opt text options
 * @returns {string[]}
 */
const fit = (pg, text, width, opt) => (pg.width(String(text), opt) <= width ? [String(text)] : pg.wrap(text, width, opt));
/** Space the wrapping does not break at. */
const HARD_SPACE = '\u00a0';

/** Footer: company, address, tax number, bank (on every page); sets the lower limit for the content. @param {ReceiptContext} ctx @returns {void} */
function drawFooter(ctx) {
  const { pg, from } = ctx;
  // hard spaces inside the IBAN: a line break in the number would be read as its end
  const bank = from.iban ? bankLine(from).replace(/IBAN [^·]*[^· ]/, (iban) => iban.replaceAll(' ', HARD_SPACE)) : '';
  const taxIds = [from.taxno ? `Steuernummer ${from.taxno}` : '', from.vatid ? `USt-IdNr. ${from.vatid}` : ''].filter(Boolean).join(' · ');
  const text = [from.name, from.street ? `${from.street}, ${from.zip} ${from.city}` : '', taxIds, bank, from.register].filter(Boolean).join(' · ');
  const rows = [...pg.wrap(text, R - L, { size: FOOTER_SIZE }), ...(from.footer ? pg.wrap(from.footer, R - L, { size: FOOTER_SIZE }) : [])];
  let rowY = FOOTER_BASELINE + rows.length * FOOTER_LINE_HEIGHT;
  pg.line(L, rowY + 6, R, rowY + 6, { color: LINE });
  // depending on the details (bank, register, own text) the footer has several lines: keep the separator line + 8 pt spacing free
  ctx.bottom = Math.max(BOTTOM, rowY + 6 + 8);
  for (const row of rows) { pg.text(L, rowY - 2, row.replaceAll(HARD_SPACE, ' '), { size: FOOTER_SIZE, color: GREY }); rowY -= FOOTER_LINE_HEIGHT; }
}
/** Start a new page with a footer; write position at the top. @param {ReceiptContext} ctx @returns {void} */
function newPage(ctx) {
  ctx.pg = ctx.doc.page();
  // first on every page, so the content lies above it and stays readable
  const own = ctx.d.test ? TEST_MARK : ctx.d.sample ? SAMPLE_MARK : '';
  if (own) drawMark(ctx.pg, own);
  if (ctx.d.preview) drawMark(ctx.pg, previewMark(ctx.d), own ? PREVIEW_BELOW : 0); // a test preview carries both
  drawFooter(ctx);
  ctx.y = TOP;
}
/** Mark of a preview, after what the document would be (as invoiceMarkHtml in public/invoice-print.js). @param {any} d @returns {string} */
const previewMark = (d) => `VORSCHAU, keine gültige ${{ credit_note: 'Gutschrift', dunning: 'Mahnung' }[d.type] || 'Rechnung'}`;
/**
 * Large slanted mark across the page of a preview, test or sample document.
 * @param {any} pg page
 * @param {string} mark
 * @param {number} [below] points below the middle
 * @returns {void}
 */
function drawMark(pg, mark, below = 0) {
  const opt = { size: TEST_MARK_SIZE, bold: true, color: TEST_MARK_COLOR, angle: TEST_MARK_ANGLE };
  pg.text(pg.w / 2, pg.h / 2 - below, mark, opt);
}

/** If a block of height h no longer fits on the page → new page (with some spacing at the top). @param {ReceiptContext} ctx @param {number} h @returns {void} */
function need(ctx, h) { if (ctx.y - h < ctx.bottom) { newPage(ctx); ctx.y -= 10; } }

/**
  * Paragraph across the full width, continuing on the next page if needed.
 * @param {ReceiptContext} ctx
 * @param {string} text
 * @param {object} [opt] text options (bold, size, color)
 * @returns {void}
 */
function paragraph(ctx, text, opt = {}) {
  for (const row of ctx.pg.wrap(text, R - L, { size: BODY_SIZE, ...opt })) {
    need(ctx, 13);
    ctx.pg.text(L, ctx.y, row, { size: BODY_SIZE, ...opt });
    ctx.y -= BODY_LINE_HEIGHT;
  }
  ctx.y -= 4;
}

/**
 * Letterhead on the left: logo, company, address, contact.
 * @param {ReceiptContext} ctx
 * @param {object|null} logoImg image from addImage
 * @param {number} width space left of the document data block
  * @returns {number} height up to which the letterhead reaches
 */
function drawLetterhead(ctx, logoImg, width) {
  const { pg, from } = ctx;
  let headY = TOP;
  if (logoImg) {
    const scale = Math.min(LOGO_MAX_W / logoImg.w, LOGO_MAX_H / logoImg.h);
    const w = logoImg.w * scale, h = logoImg.h * scale;
    pg.image(logoImg, L, headY - h, w, h);
    headY -= h + 8;
  }
  // [text, bold?] – empty entries are dropped
  const rows = [
    [from.name, true], [from.owner], [from.street], [[from.zip, from.city].filter(Boolean).join(' ')],
    [from.country && from.country !== 'DE' ? from.country : ''], [from.phone ? `Tel. ${from.phone}` : ''], [from.email], [from.web],
  ].filter(([s]) => s);
  for (const [text, bold] of rows) {
    const opt = { size: BODY_SIZE, bold: !!bold };
    for (const row of fit(pg, text, width, opt)) { headY -= HEAD_LINE_HEIGHT; pg.text(L, headY, row, opt); }
  }
  return headY;
}
/**
  * Document data on the right.
  * @param {Record<string, any>} d document
  * @param {Record<string, any>} to recipient
 * @param {boolean} dunning dunning letter
 * @returns {Array<[string, string, boolean?]>} [label, value, bold?]
 */
function metaRows(d, to, dunning) {
  const offer = d.type === 'quote';
  return /** @type {Array<[string, string, boolean?]>} */ ([
    offer || dunning ? ['Datum', dateDe(d.date)] : [`${d.title} Nr.`, d.no, true],
    !offer && !dunning ? ['Datum', dateDe(d.date)] : dunning ? ['Zahlbar bis', dateDe(d.due_date), true] : ['gültig bis', dateDe(d.valid_until)],
    d.service_date && !offer && !dunning ? ['Leistungsdatum', dateDe(d.service_date)] : null,
    to.customer_no ? ['Kundennr.', to.customer_no] : null,
    to.buyer_ref && to.buyer_ref !== to.customer_no ? ['Ihr Zeichen', to.buyer_ref] : null,
    d.ref ? ['zu Rechnung', `${d.ref.no} vom ${dateDe(d.ref.date)}`] : null,
  ].filter(Boolean));
}
/**
 * Document data with the width of the block: as wide as the longest label + longest value (at least 150 pt) – otherwise a long value
 * ("2026-001 vom 24.11.2026") would run into the label. At most half of the sheet; a longer value is wrapped.
 * @param {ReceiptContext} ctx
 * @returns {{ rows: ReturnType<typeof metaRows>, width: number }}
 */
function metaBlock(ctx) {
  const { pg } = ctx;
  const rows = metaRows(ctx.d, ctx.to, ctx.dunning);
  const widths = rows.map(([label, value, bold]) => pg.width(label, { size: META_SIZE }) + META_GAP + pg.width(String(value), { size: META_SIZE, bold: !!bold }));
  return { rows, width: Math.min(META_MAX_WIDTH, Math.max(META_MIN_WIDTH, ...widths)) };
}
/**
  * Draw the document data at the top right. Labels left-aligned, values right-aligned.
 * @param {ReceiptContext} ctx
 * @param {ReturnType<typeof metaBlock>} block
  * @returns {number} height up to which the block reaches
 */
function drawMeta(ctx, { rows, width }) {
  const { pg } = ctx;
  let metaY = TOP - 2;
  for (const [label, value, bold] of rows) {
    const opt = { size: META_SIZE, bold: !!bold };
    const parts = fit(pg, value, width - META_GAP - pg.width(label, { size: META_SIZE }), opt);
    pg.text(R - width, metaY - HEAD_LINE_HEIGHT, label, { size: META_SIZE, color: GREY });
    for (const part of parts) { metaY -= HEAD_LINE_HEIGHT; pg.text(R, metaY, part, { ...opt, align: 'right' }); }
  }
  return metaY;
}
/** Sender line above the address field, underlined; a long one takes several rows. @param {ReceiptContext} ctx @param {string} sender @returns {void} */
function drawSender(ctx, sender) {
  const { pg } = ctx, opt = { size: 7, color: GREY };
  fit(pg, sender, ADDRESS_WIDTH, opt).forEach((row, i) => {
    if (i) ctx.y -= SENDER_ROW_HEIGHT;
    const w = pg.text(L, ctx.y, row, opt);
    pg.line(L, ctx.y - 2, L + w, ctx.y - 2, { color: GREY, width: 0.4 });
  });
}
/** Sender line (underlined) and recipient. @param {ReceiptContext} ctx @returns {void} */
function drawRecipient(ctx) {
  const { pg, from, to } = ctx;
  const sender = [from.name, from.street ? `${from.street} · ${from.zip} ${from.city}` : ''].filter(Boolean).join(' · ');
  if (sender) drawSender(ctx, sender);
  ctx.y -= 14;
  // [text, bold?] – empty entries are dropped
  const rows = [
    [to.name, true], [to.contact_person], [to.street], [[to.zip, to.city].filter(Boolean).join(' ')],
    [to.country && to.country !== 'DE' ? to.country : ''],
  ].filter(([s]) => s);
  for (const [text, bold] of rows) {
    const opt = { size: 10, bold: !!bold };
    for (const row of fit(pg, text, ADDRESS_WIDTH, opt)) { pg.text(L, ctx.y, row, opt); ctx.y -= 12.5; }
  }
  ctx.y = Math.min(ctx.y, ADDRESS_BLOCK_END) - 6;
}
/** Heading, project, letter text (dunning), reason (cancellation/credit note), VAT ID for tax-free deliveries. @param {ReceiptContext} ctx @returns {void} */
function drawHeading(ctx) {
  const { pg, d, from, to } = ctx;
  const big = { size: 16, bold: true };
  fit(pg, ctx.title, R - L, big).forEach((row, i) => { if (i) ctx.y -= TITLE_ROW_HEIGHT; pg.text(L, ctx.y, row, big); });
  ctx.y -= TITLE_GAP;
  if (d.project) for (const row of fit(pg, d.project, R - L, { size: 10 })) { pg.text(L, ctx.y, row, { size: 10 }); ctx.y -= 14; }
  if (ctx.dunning && d.letter) for (const block of String(d.letter).split(/\n\n+/)) paragraph(ctx, block);
  const intro = d.type === 'cancellation' ? `Hiermit stornieren wir die Rechnung ${d.ref ? d.ref.no : ''}.` : 'Wir schreiben Ihnen den folgenden Betrag gut.';
  if (d.reason) paragraph(ctx, `${intro} Grund: ${d.reason}`);
  if (ctx.free && to.vat_id) paragraph(ctx, `USt-IdNr. des Kunden: ${to.vat_id}${from.vatid ? ` · unsere USt-IdNr.: ${from.vatid}` : ''}`);
}

/** Head of the item table (also after every page break). @param {ReceiptContext} ctx @returns {void} */
function drawTableHead(ctx) {
  const { d } = ctx;
  need(ctx, 30);
  ctx.y -= 6;
  const pg = ctx.pg, y = ctx.y, bold = { size: 8.5, bold: true };
  pg.text(COLS.pos, y, 'Pos.', bold); pg.text(COLS.text, y, 'Beschreibung', bold);
  pg.text(COLS.qty, y, 'Menge', { ...bold, align: 'right' });
  const netWord = d.small || ctx.dunning ? '' : ' netto';
  pg.text(COLS.piece, y, `${ctx.dunning ? 'Betrag' : 'Einzelpreis'}${netWord}`, { ...bold, align: 'right' });
  pg.text(COLS.sum, y, `Gesamt${netWord}`, { ...bold, align: 'right' });
  ctx.y -= 5; pg.line(L, ctx.y, R, ctx.y, { color: LINE }); ctx.y -= 12;
}
/**
  * One item; if it no longer fits, new page with table head.
 * @param {ReceiptContext} ctx
 * @param {{ pos: number, text: string, sub?: string, qty: number, piece: number, net: number }} line
 * @returns {void}
 */
function drawPosition(ctx, line) {
  const textRows = ctx.pg.wrap(line.text, TEXT_COL_WIDTH, { size: BODY_SIZE });
  const subRows = line.sub ? ctx.pg.wrap(line.sub, TEXT_COL_WIDTH, { size: SUB_SIZE }) : [];
  const height = textRows.length * POSITION_LINE_HEIGHT + subRows.length * SUB_LINE_HEIGHT + 8;
  if (ctx.y - height < ctx.bottom) { newPage(ctx); drawTableHead(ctx); }
  const pg = ctx.pg;
  pg.text(COLS.pos, ctx.y, String(line.pos), { size: BODY_SIZE });
  pg.text(COLS.qty, ctx.y, `${line.qty} Stk.`, { size: BODY_SIZE, align: 'right' });
  pg.text(COLS.piece, ctx.y, ctx.sign(line.piece), { size: BODY_SIZE, align: 'right' });
  pg.text(COLS.sum, ctx.y, ctx.sign(line.net), { size: BODY_SIZE, align: 'right' });
  for (const row of textRows) { pg.text(COLS.text, ctx.y, row, { size: BODY_SIZE }); ctx.y -= POSITION_LINE_HEIGHT; }
  for (const row of subRows) { pg.text(COLS.text, ctx.y + 1, row, { size: SUB_SIZE, color: GREY }); ctx.y -= SUB_LINE_HEIGHT; }
  ctx.y -= 4; pg.line(L, ctx.y + 10, R, ctx.y + 10, { color: LINE }); // above the capitals of the next row, below the descenders of this one
}
/**
 * Photo item of a quote: number and caption, the photo below, without a price.
 * @param {ReceiptContext} ctx
 * @param {{ image: string, caption?: string }} photo photo as data: URL with caption
 * @param {number} pos item number
 * @returns {void}
 */
function drawPhotoPosition(ctx, photo, pos) {
  const img = decodeLogo(photo.image);
  if (!img) return; // broken photo: the item is dropped, the quote stays valid
  const scale = Math.min(PHOTO_MAX_W / img.w, PHOTO_MAX_H / img.h), w = img.w * scale, h = img.h * scale;
  const rows = photo.caption ? ctx.pg.wrap(photo.caption, TEXT_COL_WIDTH, { size: BODY_SIZE }) : [];
  if (ctx.y - (rows.length * POSITION_LINE_HEIGHT + h + PHOTO_GAP * 2) < ctx.bottom) { newPage(ctx); drawTableHead(ctx); }
  const pg = ctx.pg;
  pg.text(COLS.pos, ctx.y, String(pos), { size: BODY_SIZE });
  for (const row of rows) { pg.text(COLS.text, ctx.y, row, { size: BODY_SIZE }); ctx.y -= POSITION_LINE_HEIGHT; }
  pg.image(ctx.doc.addImage(img), COLS.text, ctx.y - h, w, h);
  ctx.y -= h + PHOTO_GAP; pg.line(L, ctx.y + 2, R, ctx.y + 2, { color: LINE }); ctx.y -= PHOTO_GAP;
}
/** Totals block (net/tax/gross or open amount). @param {ReceiptContext} ctx @returns {void} */
function drawTotals(ctx) {
  const { d, sign } = ctx;
  const rows = [];
  if (!d.small && !ctx.free && !ctx.dunning) rows.push(['Summe netto', sign(d.net)], [`zzgl. ${String(d.vat).replace('.', ',')} % Umsatzsteuer`, sign(d.tax)]);
  if (ctx.free) rows.push(['Umsatzsteuer', formatEuro(0)]);
  const kindWord = d.type === 'invoice' ? 'Rechnungsbetrag' : d.type === 'quote' ? 'Gesamt' : 'Betrag';
  const totalLabel = ctx.dunning ? 'Offener Betrag' : `${kindWord}${d.small ? '' : ctx.free ? ' netto' : ' brutto'}`;
  need(ctx, rows.length * 13 + 30);
  ctx.y -= 6;
  const pg = ctx.pg;
  for (const [label, value] of rows) { pg.text(TOTALS_X, ctx.y, label, { size: BODY_SIZE }); pg.text(R, ctx.y, value, { size: BODY_SIZE, align: 'right' }); ctx.y -= 13; }
  pg.line(TOTALS_X, ctx.y + 9, R, ctx.y + 9, { width: 1.2, color: BLACK });
  pg.text(TOTALS_X, ctx.y - 2, totalLabel, { size: 10.5, bold: true }); pg.text(R, ctx.y - 2, sign(d.total), { size: 10.5, bold: true, align: 'right' });
  ctx.y -= 24;
}
/** What an invoice says about the money: received already, or how and until when to pay. @param {any} d @param {any} from @returns {string} */
function paymentRequest(d, from) {
  if (d.paid_on) return `Betrag erhalten am ${dateDe(d.paid_on)}. Bitte nicht mehr überweisen.`;
  const got = d.prepaid ? `Davon haben wir ${formatEuro(d.prepaid)} schon erhalten. ` : '', rest = d.prepaid ? `noch ${formatEuro(d.total - d.prepaid)}` : 'den Betrag';
  if (!from.iban) return `${got}${d.prepaid ? `Zahlbar sind ${rest}` : 'Zahlbar'} bis zum ${dateDe(d.due_date)} ohne Abzug.`;
  return `${got}Bitte überweisen Sie ${rest} bis zum ${dateDe(d.due_date)} unter Angabe der Rechnungsnummer${d.preview ? '' : ` ${d.no}`}.`;
}
/**
 * Notes below the totals (payment, tax exemption, note, ZUGFeRD).
 * @param {ReceiptContext} ctx
 * @param {string|null} xml embedded invoice XML
 * @returns {void}
 */
function drawNotes(ctx, xml) {
  const { d, from, dunning } = ctx;
  if (dunning) paragraph(ctx, `Bitte überweisen Sie den offenen Betrag bis zum ${dateDe(d.due_date)} unter Angabe der Rechnungsnummer ${d.ref ? d.ref.no : ''}.`);
  if (d.small && !dunning) paragraph(ctx, SMALL_BUSINESS_HINT);
  if (d.tax_mode === 'K' && !dunning) paragraph(ctx, EU_SUPPLY_HINT, { bold: true });
  if (d.tax_mode === 'G' && !dunning) paragraph(ctx, EXPORT_HINT, { bold: true });
  if (d.type === 'invoice') paragraph(ctx, paymentRequest(d, from));
  if (d.type === 'quote') paragraph(ctx, 'Wir freuen uns auf Ihren Auftrag.');
  if (ctx.credit) paragraph(ctx, 'Der Betrag wird mit offenen Beträgen verrechnet bzw. erstattet.');
  if (d.note) paragraph(ctx, d.note);
  if (xml) paragraph(ctx, ZUGFERD_HINT, { size: FOOTER_SIZE, color: GREY });
}

/**
  * Receipt as a PDF/A-3 file.
  * @param {object} d  frozen document (invoice.js) or dunning letter (reminder.js)
  * @param {{ fonts: { regular: string, bold: string }, xml?: string|null }} options  xml = CII for ZUGFeRD
 * @returns {Buffer}
 */
export function receiptPdf(d, { fonts, xml = null }) {
  const from = d.from || {}, to = d.to || {};
  const kind = documentKind(d);
  const doc = createPdf({ fonts, title: `${kind.title}${d.project ? `: ${d.project}` : ''}`, author: from.name || '' });
  const logo = decodeLogo(from.logo);
  const logoImg = logo ? doc.addImage(logo) : null;
  const ctx = { doc, d, from, to, ...kind, pg: null, y: 0, bottom: BOTTOM };
  newPage(ctx);
  const block = metaBlock(ctx);
  const letterheadY = drawLetterhead(ctx, logoImg, R - L - block.width - HEAD_GAP);
  const metaY = drawMeta(ctx, block);
  ctx.y = Math.min(letterheadY, metaY) - 26;
  drawRecipient(ctx);
  drawHeading(ctx);
  drawTableHead(ctx);
  for (const line of d.lines || []) drawPosition(ctx, line);
  (d.photos || []).forEach((photo, i) => drawPhotoPosition(ctx, photo, (d.lines || []).length + i + 1));
  drawTotals(ctx);
  drawNotes(ctx, xml);
  if (!xml) return doc.finish({});
  const attachment = { ...ZUGFERD_ATTACHMENT, data: Buffer.from(xml, 'utf8') };
  return doc.finish({ attachment, facturx: { level: ZUGFERD_PROFILE } });
}
