// Long names, addresses and project lines on a receipt are wrapped: nothing runs off the sheet, past the address field of the window
// envelope or into the document data. Reads the text runs out of the PDF (position, size, glyphs) without an external program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { receiptPdf } from '../../layerholm/lib/pdf/receipt-pdf.js';
import { createPdf, A4 } from '../../layerholm/lib/pdf/pdf.js';
import { findFonts } from '../../layerholm/lib/pdf/ttf.js';

const MM = 72 / 25.4;
const LEFT = 18 * MM, RIGHT = A4.w - 18 * MM, ADDRESS_WIDTH = 85 * MM, ROUNDING = 0.6;
const fonts = findFonts();
const LONG = 'Gesellschaft zur Förderung der Jugendfeuerwehr Musterstadt-Oberdorf und Umgebung gemeinnützige GmbH & Co. KG';
const WORD = 'Donaudampfschifffahrtsgesellschaftskapitänswitwenunterstützungsvereinsgeschäftsstellenleitungsbüroangestellter';

/** Text runs of a PDF. @param {Buffer} pdf @returns {{ x: number, y: number, size: number, bold: boolean, text: string }[]} */
function runs(pdf) {
  const raw = pdf.toString('latin1');
  const streams = [...raw.matchAll(/\/FlateDecode \/Length (\d+) >>\nstream\n/g)].map((m) => {
    try { return zlib.inflateSync(pdf.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString('latin1'); } catch { return ''; /* fonts and images */ }
  });
  const maps = streams.filter((s) => s.includes('beginbfchar')).map((s) => new Map([...s.matchAll(/<([0-9a-f]{4})> <([0-9a-fA-F]+)>/g)]
    .map((m) => [m[1], String.fromCharCode(...m[2].match(/.{4}/g).map((h) => parseInt(h, 16)))])));
  return streams.flatMap((s) => [...s.matchAll(/BT \/F([12]) ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td <([0-9a-f]*)> Tj ET/g)]).map((m) => ({
    bold: m[1] === '2', size: Number(m[2]), x: Number(m[3]), y: Number(m[4]), text: (m[5].match(/.{4}/g) ?? []).map((g) => maps[Number(m[1]) - 1].get(g)).join(''),
  }));
}

const measure = fonts ? createPdf({ fonts }).page() : null;
/** Right end of a run. @param {ReturnType<typeof runs>[number]} run */
const end = (run) => run.x + measure.width(run.text, { size: run.size, bold: run.bold });

/** A frozen invoice. @param {{ name: string, street: string, project: string, ref: string, seller: string }} v */
const invoice = (v) => ({ type: 'invoice', title: 'Rechnung', no: '2026-001', date: '2026-12-25', due_date: '2027-01-08', small: true, project: v.project,
  from: { name: v.seller, street: 'Weg 1', zip: '12345', city: 'Ort' }, to: { name: v.name, street: v.street, zip: '54321', city: 'Stadt', buyer_ref: v.ref },
  lines: [{ pos: 1, text: 'Druckteil', qty: 1, piece: 10, net: 10 }], net: 10, tax: 0, total: 10 });
const NORMAL = { name: 'Max  Mustermann', street: 'Gasse 2', project: 'Halterung', ref: 'K-1', seller: 'Muster Druck' };
const LONG_ALL = { name: LONG, street: `Straße ${WORD} 12`, project: `${LONG}: ${WORD}`, ref: WORD, seller: `${LONG} ${WORD}` };

test('long texts stay on the sheet, in the address field and left of the document data', { skip: !fonts }, () => {
  const all = runs(receiptPdf(invoice(LONG_ALL), { fonts }));
  for (const run of all) assert.ok(run.x >= LEFT - ROUNDING && end(run) <= RIGHT + ROUNDING, `off the sheet: ${run.text}`);
  // the address field: sender line (7 pt) and everything of 10 pt between it and the heading
  const top = Math.max(...all.filter((r) => r.size === 7).map((r) => r.y)), heading = all.find((r) => r.size === 16).y;
  const field = all.filter((r) => (r.size === 7 || r.size === 10) && r.y <= top && r.y > heading);
  assert.ok(field.filter((r) => r.bold).length >= 3, 'the recipient name takes several rows');
  for (const run of field) assert.ok(end(run) <= LEFT + ADDRESS_WIDTH + ROUNDING, `past the address field: ${run.text}`);
  const labels = all.filter((r) => r.size === 9 && r.x > LEFT + ROUNDING).map((r) => r.x);
  const head = all.filter((r) => r.size === 9.5 && r.x <= LEFT + ROUNDING && r.y > A4.h - 200);
  for (const run of head) assert.ok(end(run) < Math.min(...labels), `into the document data: ${run.text}`);
  const joined = all.map((r) => r.text).join('').replace(/ /g, '');
  for (const value of Object.values(LONG_ALL)) assert.ok(joined.includes(value.replace(/ /g, '').slice(-20)), `complete: ${value.slice(0, 30)}`);
});

test('normal texts stay as they are, one row each', { skip: !fonts }, () => {
  const all = runs(receiptPdf(invoice(NORMAL), { fonts }));
  for (const value of Object.values(NORMAL)) assert.ok(all.some((r) => r.text.includes(value)), `one row: ${value}`);
});

test('the IBAN of the footer is never split over two rows', { skip: !fonts }, () => {
  for (let extra = 0; extra < 40; extra += 1) {
    const doc = invoice(NORMAL);
    Object.assign(doc.from, { taxno: '12/345/67890', vatid: 'DE123456789', holder: `Erika Muster${'x'.repeat(extra)}`, iban: 'DE89370400440532013000' });
    assert.ok(runs(receiptPdf(doc, { fonts })).some((r) => r.text.includes('DE89 3704 0044 0532 0130 00')), `split with ${extra} more letters`);
  }
});
