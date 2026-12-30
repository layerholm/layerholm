// Labels 62 × 29 mm for label rolls: QR code on the left, color stripe, text on the right.
// Two kinds: spool label (QR on the lid or the spool) and label for the finished part (function "part_label").
import { qrMatrix } from '../util/qr.js';
import { varietyWhere } from '../inventory/varieties.js';
import { escHtml } from '../util/util.js';
import { escapeAttribute } from '../core/input-values.js';
import { qrLink } from '../util/qr-link.js';
import { fontSize, fitText } from './label-sheet.js';

// Font weights of the label lines
const BOLD = 700, REGULAR = 400;
// Quiet zone around the QR code in modules (without it some scanners cannot read the code)
const QR_QUIET_ZONE = 2;
// Edge length of the QR area on the label in mm
const QR_SIZE_MM = 27;
// Left edge of the text and the room for it in mm
const TEXT_X = 32.5;
const TEXT_WIDTH_MM = 28.5;
const DATE = /\d{2}\.\d{2}\.\d{4}/;
/** Printer sticker: font sizes and line positions in mm */
const PRINTER_STICKER = { size: { name: 5.2, model: 4.4, hint: 3.4 }, y: [7.5, 13, 20, 24.5] };

/**
  * QR code as SVG rectangles (one per dark module), with a quiet zone.
  * Capital letters: that way the address fits the more compact alphanumeric QR mode.
  * @param {string} url content
  * @returns {{ rects: string, size: number }} size = edge length in modules
 */
function qrRects(url) {
  const matrix = qrMatrix(url.toUpperCase());
  let rects = '';
  matrix.forEach((row, y) => row.forEach((dark, x) => { if (dark) rects += `<rect x="${x + QR_QUIET_ZONE}" y="${y + QR_QUIET_ZONE}" width="1" height="1"/>`; }));
  return { rects, size: matrix.length + 2 * QR_QUIET_ZONE };
}

/**
  * Text lines of the label; empty lines are dropped and the others move up (yPositions in order).
  * @param {Array<[string, number, number]>} lines [text, font size, font weight]; a text with a date is never cut
 * @param {number[]} yPositions baselines in mm
 * @returns {string} SVG; a long text gets smaller, only then it is cut
 */
function labelLines(lines, yPositions) {
  return lines.filter(([text]) => text).map(([text, wanted, weight], i) => {
    const bold = weight > 400;
    const size = fontSize(text, wanted, TEXT_WIDTH_MM, { bold, ...(DATE.test(text) ? { floor: 0 } : {}) });
    return `<text x="${TEXT_X}" y="${yPositions[i]}" font-family="Arial, sans-serif" `
      + `font-size="${Number(size.toFixed(2))}" font-weight="${weight}">${escHtml(fitText(text, size, TEXT_WIDTH_MM, bold))}</text>`;
  }).join('\n');
}

/**
  * Frame of a label: QR code, color stripe (if the color is known) and text lines.
 * @param {{ url: string, colorHex: string|null, lines: Array<[string, number, number]>, yPositions: number[] }} label
 * @returns {string} SVG
 */
function labelFrame({ url, colorHex, lines, yPositions }) {
  const qr = qrRects(url);
  const colorStripe = colorHex ? `<rect x="29.5" y="2" width="1.6" height="25" fill="${escapeAttribute(colorHex)}" stroke="#000" stroke-width="0.15"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="62mm" height="29mm" viewBox="0 0 62 29">
<rect width="62" height="29" fill="#fff"/>
<g transform="translate(1 1) scale(${QR_SIZE_MM / qr.size})" fill="#000" shape-rendering="crispEdges">${qr.rects}</g>
${colorStripe}
${labelLines(lines, yPositions)}
</svg>`;
}

/** Date "JJJJ-MM-TT" as "TT.MM.JJJJ". @param {string} isoDate @returns {string} */
const germanDate = (isoDate) => isoDate.split('-').reverse().join('.');

/**
  * Spool label (paper) with a QR code on /R/<lid> or /S/<spool>.
 * @param {Record<string, any>} spool spool
 * @param {string} base address of Layerholm
 * @returns {string} SVG
 */
export function labelSvg(spool, base) {
  const dateLine = spool.opened_at ? `offen seit ${germanDate(spool.opened_at)}` : spool.purchase_date ? `gekauft ${germanDate(spool.purchase_date)}` : '';
  const name = `${spool.manufacturer} ${spool.material}`;
  // too long for one line even when small: maker and material get a line each
  const split = fitText(name, fontSize(name, 5.2, TEXT_WIDTH_MM, { bold: true }), TEXT_WIDTH_MM, true) !== name;
  /** @type {[unknown, number, number][]} text, font size, weight */
  const head = split ? [[spool.manufacturer, 4.6, BOLD], [spool.material, 4.6, BOLD]] : [[name, 5.2, BOLD]];
  return labelFrame({
    url: spool.cap_no ? qrLink(base, 'R', spool.cap_no) : qrLink(base, 'S', spool.id),
    colorHex: spool.color_hex,
    lines: [...head, [spool.color || '', 4.4, REGULAR], [dateLine, 3.4, REGULAR],
      [spool.cap_no ? `Deckel ${spool.cap_no}` : `Rolle ${spool.id}`, 3.4, REGULAR]],
    yPositions: split ? [6, 11.5, 16.5, 21.5, 26] : [7.5, 13, 19, 24.5],
  });
}

/**
 * Sticker for a printer with a QR code on /G<number>: the address holds nothing but the number, so a new name or a restored backup
 * keeps it valid. No address or access code of the printer is in it.
 * @param {{ id: number, name: string, model?: string|null }} printer
 * @param {string} base address of Layerholm
 * @returns {string} SVG
 */
export function printerLabelSvg(printer, base) {
  const { name, model, hint } = PRINTER_STICKER.size;
  return labelFrame({
    url: qrLink(base, 'G', printer.id),
    colorHex: null,
    lines: [[printer.name, name, BOLD], [printer.model || '', model, REGULAR], ['Scannen öffnet', hint, REGULAR], ['diesen Drucker', hint, REGULAR]],
    yPositions: PRINTER_STICKER.y,
  });
}

/**
  * Labels for the finished part (need the database for material, variety and plate).
  * @param {Record<string, any>} deps dependencies from the server (see createAssist)
 * @returns {{ partLabelSvg: Function }}
 */
export function createPartLabels(deps) {
  const { db } = deps;

  /**
    * Line with date, nozzle temperature of the variety and print plate.
   * @param {Record<string, any>} print print
   * @param {Record<string, any>} main main filament (most grams)
   * @returns {string}
   */
  function detailLine(print, main) {
    const sort = main.manufacturer
      ? db.prepare(`SELECT nozzle_temp, bed_temp FROM sorts WHERE ${varietyWhere()}`).get(main.manufacturer, main.material, main.color || '')
      : null;
    const plate = print.plate_id ? (db.prepare('SELECT name FROM plates WHERE id = ?').get(print.plate_id) || {}).name : '';
    return [String(print.date || '').split('-').reverse().join('.'), sort && sort.nozzle_temp ? `Düse ${sort.nozzle_temp}` : '', plate].filter(Boolean).join(' · ');
  }

  /**
    * Label for the finished part: QR /D/<print>, name, material and color, date, print values.
   * @param {Record<string, any>} print print
   * @param {string} base address of Layerholm
   * @returns {string} SVG
   */
  function partLabelSvg(print, base) {
    const items = db.prepare(`SELECT pi.label, s.material, s.color, s.color_hex, s.manufacturer FROM print_items pi
      LEFT JOIN spools s ON s.id = pi.spool_id WHERE pi.print_id = ? ORDER BY pi.grams DESC`).all(print.id);
    const main = items[0] || {};
    return labelFrame({
      url: qrLink(base, 'D', print.id),
      colorHex: main.color_hex,
      lines: [
        [print.name, 4.6, 700],
        [main.material ? `${main.manufacturer || ''} ${main.material}`.trim() : (main.label || ''), 3.6, 400],
        [main.color || (items.length > 1 ? `${items.length} Farben` : ''), 3.6, 400],
        [detailLine(print, main), 2.9, 400],
      ],
      yPositions: [7, 13, 18.5, 24.5],
    });
  }

  return { partLabelSvg };
}
