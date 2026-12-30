// An English invoice over two pages: a wrapped name stays whole, an item cut by the page break keeps its name, and the app says what is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReceipt } from '../../layerholm/lib/billing/receipt-reader.js';
import { missingAmount, positionsOutText } from '../../layerholm/lib/billing/receipt-reader/positions.js';

/** A row of the page: text per column. @type {(y: number, ...cells: string[]) => string} */
const row = (y, ...cells) => cells.map((text, i) => `BT /F1 10 Tf 1 0 0 1 ${[50, 330, 400, 480][i]} ${y} Tm (${text}) Tj ET\n`).join('');

/** A PDF with one content stream per page. @param {string[]} pages @returns {Buffer} */
function pdf(pages) {
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  const bodies = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, font];
  pages.forEach((content, i) => bodies.push(`<< /Type /Page /Parent 2 0 R /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  return Buffer.from(`%PDF-1.7\n${bodies.map((b, i) => `${i + 1} 0 obj\n${b}\nendobj\n`).join('')}trailer\n<< /Root 1 0 R >>\n%%EOF\n`, 'latin1');
}

const HEAD = ['Description', 'Qty', 'Unit Price', 'Amount'];
const PAGE_ONE = row(800, 'Invoice') + row(780, 'Invoice No: EX-000123') + row(765, 'Invoice Date: December 3, 2026') + row(720, ...HEAD)
  + row(700, 'PLA Basic - Black', '2', 'EUR 19.99', 'EUR 39.98') + row(680, 'PLA Basic - Black', '1', '19.99', '19.99')
  + row(660, 'Example Printer H2D Combo') + row(645, 'with second AMS and laser module') + row(40, 'Page 1 of 2');
const PAGE_TWO = row(800, ...HEAD) + row(780, '', '1', '1,899.00', '1,899.00') + row(760, 'PETG HF - White', '1', 'EUR 24.99', 'EUR 24.99')
  + row(700, 'Subtotal', '', '', 'EUR 1,983.96') + row(685, 'Shipping', '', '', 'EUR 0.00') + row(670, 'Discount', '', '', '-EUR 20.00')
  + row(655, 'VAT \\(19%\\)', '', '', 'EUR 313.57') + row(640, 'Total', '', '', 'EUR 1,963.96') + row(40, 'Page 2 of 2');

test('two pages in English: every item with its whole name, the printer over 1000 included', async () => {
  const r = await readReceipt(pdf([PAGE_ONE, PAGE_TWO]), 'application/pdf');
  assert.deepEqual([r.date, r.number, r.total], ['2026-12-03', 'EX-000123', 1963.96]);
  assert.deepEqual(r.positions, [{ text: 'PLA Basic - Black', amount: 39.98 }, { text: 'PLA Basic - Black', amount: 19.99 },
    { text: 'Example Printer H2D Combo with second AMS and laser module', amount: 1899 }, { text: 'PETG HF - White', amount: 24.99 }]);
  assert.equal(r.message, null);
});

test('items that do not add up to the total: the app names the difference', async () => {
  const r = await readReceipt(pdf([PAGE_ONE, PAGE_TWO.replace(row(780, '', '1', '1,899.00', '1,899.00'), '')]), 'application/pdf');
  assert.equal(r.message, 'Es fehlen Posten über 1.899,00 €. Prüfe die Liste am Beleg.');
});

test('tax on top of net prices and a discount are no missing item', () => {
  const items = [{ amount: 100 }];
  assert.equal(missingAmount('Net 100.00\nVAT 19.00\nTotal 119.00', 119, items), 0);
  assert.equal(missingAmount('Discount -10.00\nTotal 90.00', 90, items), 0);
  assert.equal(missingAmount('Total 150.00', 150, items), 50);
});

test('an item that cost more than what was paid after the discount is still an item; without a discount it is none', () => {
  const text = 'PLA Basic 20,00 €\nRabatt -2,00 €\nZu zahlen 18,00 €';
  assert.deepEqual(positionsOutText(text, 18), [{ text: 'PLA Basic', amount: 20 }]);
  assert.equal(missingAmount(text, 18, positionsOutText(text, 18)), 0);
  assert.deepEqual(positionsOutText('PLA Basic 20,00 €\nZu zahlen 18,00 €', 18), []);
});
