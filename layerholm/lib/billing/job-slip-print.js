// Printed job slips (A4): one table per order whose head repeats on every page, boxes to tick by hand and a QR code that opens the slip in the app.
// The code holds only the address with the project number. No prices, no scripts except the print buttons (public/print-page.js).
import { qrMatrix } from '../util/qr.js';
import { escHtml, counted } from '../util/util.js';

const QR_QUIET_ZONE = 2;
/** Length of the day in an ISO time stamp */
const ISO_DAY = 10;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

/** German date of an ISO day or time stamp. @param {unknown} iso @returns {string} */
const day = (iso) => String(iso || '').slice(0, ISO_DAY).split('-').reverse().join('.');

/** The QR code as SVG, 24 mm wide. @param {string} url @returns {string} */
function qrSvg(url) {
  const matrix = qrMatrix(url), size = matrix.length + 2 * QR_QUIET_ZONE;
  let path = '';
  matrix.forEach((row, y) => row.forEach((dark, x) => { if (dark) path += `M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="24mm" height="24mm" shape-rendering="crispEdges"><path fill="#000" d="${path}"/></svg>`;
}

/** Head of one order, repeated on each of its pages. @param {Record<string, any>} v @param {string} url @returns {string} */
function headHtml(v, url) {
  const facts = [`Projekt Nr. ${v.project.id}`, v.customer ? `Kunde: ${v.customer}` : '', v.project.due_date ? `Termin: ${day(v.project.due_date)}` : ''];
  return `<thead><tr><th colspan="2"><div class="head"><div><h1>${escHtml(v.project.name)}</h1>
    <p>${facts.filter(Boolean).map(escHtml).join(' · ')}</p></div>${qrSvg(url)}</div></th></tr></thead>`;
}

/** A box to tick, with a mark when the step is already done. @param {boolean} done @returns {string} */
const box = (done) => `<span class="box">${done ? '✓' : ''}</span>`;

/** One part. @param {Record<string, any>} part @returns {string} */
function partRow(part) {
  /** Colour square. @param {string} hex */
  const square = (hex) => (COLOR_RE.test(hex) ? `<i style="background:${hex}"></i>` : '');
  const colors = part.filaments.map((/** @type {{ text: string, hex: string }} */ f) => `${square(f.hex)}${escHtml(f.text)}`).join(', ');
  const count = part.ready === null ? `${part.total} Stück` : `${part.ready} von ${part.total} gedruckt`;
  const pieces = (part.piece_texts || []).map((/** @type {{ t: string }} */ p) => `<div class="sub">${box(false)} ${escHtml(p.t)}</div>`).join('');
  return `<tr><td>${box(false)}</td><td><b>${escHtml(part.name)}</b><span class="right">${count}</span><div class="sub">${colors}</div>${pieces}</td></tr>`;
}

/** Pieces from the stock. @param {Record<string, any>} row @returns {string} */
const stockRow = (row) => `<tr><td>${box(false)}</td><td><b>${escHtml([row.product, row.variant].filter(Boolean).join(' · '))}</b>
  <span class="right">${row.qty} Stück aus dem Bestand</span></td></tr>`;

/** One step with its date and who ticked it, if it is done. @param {Record<string, any>} step @returns {string} */
function stepRow(step) {
  const who = step.auto ? 'automatisch abgehakt' : step.done_by || '';
  const note = step.done ? [day(step.done_at), who].filter(Boolean).join(', ') : '';
  return `<tr><td>${box(step.done)}</td><td>${escHtml(step.name)}<span class="right">${escHtml(note)}</span></td></tr>`;
}

/** Shipping: what is filled in, else empty lines to write on. @param {Record<string, any>} v @returns {string} */
function shippingRows(v) {
  const lines = [['carrier', 'Versanddienst', v.shipping.carrier], ['tracking_no', 'Sendungsnummer', v.shipping.tracking_no],
    ['shipped_on', 'Datum', day(v.shipping.shipped_on)]];
  return lines.filter(([key]) => key in v.shipping)
    .map(([, label, value]) => `<tr><td></td><td>${label}: ${value ? escHtml(value) : '<span class="line"></span>'}</td></tr>`).join('');
}

/** A heading inside the table. @param {string} text @returns {string} */
const heading = (text) => `<tr class="group"><td colspan="2">${text}</td></tr>`;

/** The whole slip of one order. @param {Record<string, any>} v @param {string} url @returns {string} */
function orderHtml(v, url) {
  const parts = v.parts.map(partRow).join('') + v.stock.map(stockRow).join('');
  return `<table>${headHtml(v, url)}<tbody>${parts ? heading('Teile') + parts : ''}
    ${v.note ? heading('Notiz') + `<tr><td></td><td class="note">${escHtml(v.note)}</td></tr>` : ''}
    ${heading('Schritte')}${v.steps.map(stepRow).join('')}${heading('Versand')}${shippingRows(v)}</tbody></table>`;
}

const CSS = `@page{size:A4;margin:12mm}body{font:11pt/1.35 Arial,Helvetica,sans-serif;color:#000;background:#fff;margin:0}
table{width:100%;border-collapse:collapse;page-break-after:always}table:last-of-type{page-break-after:auto}thead{display:table-header-group}
tr{page-break-inside:avoid;break-inside:avoid}th{text-align:left;border-bottom:2px solid #000;padding:0 0 2mm}
.head{display:flex;justify-content:space-between;gap:4mm;align-items:flex-start}h1{margin:0;font-size:17pt;overflow-wrap:anywhere}p{margin:1mm 0 0;font-weight:400}
td{border-bottom:1px solid #bbb;padding:2mm 0;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:9mm}
.group td{font-weight:700;padding-top:5mm;border-bottom:1px solid #000}
.box{display:inline-block;width:4.5mm;height:4.5mm;border:1px solid #000;text-align:center;line-height:4.5mm}.right{float:right;margin-left:4mm}
.sub{font-size:9.5pt}.sub i{display:inline-block;width:3mm;height:3mm;border:1px solid #555;margin-right:1mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.note{white-space:pre-wrap}.line{display:inline-block;width:80mm;border-bottom:1px solid #000}svg{flex:none}
@media screen{body{max-width:210mm;margin:0 auto;padding:12px;box-sizing:border-box}table{margin-bottom:12mm}
.bar{display:flex;gap:10px;margin:0 0 12px;flex-wrap:wrap}.bar>*{font:16px sans-serif;min-height:44px;box-sizing:border-box;display:flex;align-items:center;
padding:0 18px;border:1px solid #555;border-radius:8px;background:#fff;color:#000;text-decoration:none;cursor:pointer}}@media print{.bar{display:none}}`;

/**
 * The print page for these slips.
 * @param {Record<string, any>[]} views from slipView
 * @param {string} base address of the app without a trailing slash
 * @returns {string}
 */
export function slipPrintHtml(views, base) {
  const back = views.length === 1 ? `../../#slip?id=${views[0].project.id}` : '../../#projects';
  const title = counted(views.length, 'Auftragszettel', 'Auftragszettel');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>${CSS}</style></head><body><div class="bar"><a href="${back}" data-back>← Zurück</a><button type="button" data-print>Drucken</button></div>
${views.map((v) => orderHtml(v, `${base}/#slip?id=${v.project.id}`)).join('')}<script src="../../print-page.js"></script></body></html>`;
}
