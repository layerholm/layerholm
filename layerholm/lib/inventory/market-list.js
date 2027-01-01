// Packing list of a market as a page to print (lib/inventory/market.js). Its only script is the app's print-page.js.
import { escapeAttribute } from '../core/input-values.js';
import { germanDay } from '../util/util.js';

const CSS = 'body{font:14px Arial,sans-serif;color:#000;background:#fff;margin:14mm}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;'
  + 'margin-top:12px}th,td{border-bottom:1px solid #999;padding:6px 4px;text-align:left}td.n,th.n{text-align:right;white-space:nowrap}'
  + '.box{width:18mm;border:1px solid #999}.bar{display:flex;gap:10px;margin-bottom:12px}.bar>*{font:16px sans-serif;min-height:44px;display:flex;'
  + 'align-items:center;padding:0 18px;border:1px solid #555;border-radius:8px;background:#fff;color:#000;text-decoration:none}@media print{.bar{display:none}}'
  + '@media screen and (max-width:600px){body{margin:10px;font-size:12px}th,td{padding:6px 2px}}';

/** A price as people write it. @param {unknown} value @returns {string} */
const euro = (value) => `${Number(value).toFixed(2).replace('.', ',')} €`;

/**
 * The page: what is packed, with an empty column each for the count after the market.
 * @param {Record<string, any>} market
 * @param {Record<string, any>[]} items
 * @param {boolean} prices whether the reader may see prices
 * @returns {string}
 */
export function packingListHtml(market, items, prices) {
  const title = escapeAttribute(String(market.name));
  const rows = items.map((i) => `<tr><td>${escapeAttribute(String(i.name))}</td><td class="n">${i.qty}</td>`
    + `${prices ? `<td class="n">${euro(i.price)}</td>` : ''}<td class="box"></td><td class="box"></td><td class="box"></td></tr>`).join('');
  const total = items.reduce((sum, i) => sum + Number(i.qty), 0);
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Packliste ${title}</title><style>${CSS}</style></head><body>
<div class="bar"><a href="../../../../#products" data-back>← Zurück</a><button type="button" data-print>Drucken</button></div>
<h1>Packliste: ${title}</h1><div>${germanDay(market.date)} · ${total} Stück</div>
<table><tr><th>Teil</th><th class="n">Dabei</th>${prices ? '<th class="n">Preis</th>' : ''}<th>Rest</th><th>Verschenkt</th><th>Kaputt</th></tr>${rows}</table>
<script src="../../../../print-page.js"></script></body></html>`;
}
