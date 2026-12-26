// Reading and writing money amounts and numbers

import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readAmount, readNumber } from '../../layerholm/lib/core/input-values.js';
import { parseAmount, germanDecimal, formatEuro, formatEuroThousands } from '../../layerholm/lib/util/util.js';
import vm from 'node:vm';
import { moneyRulesScript } from '../../layerholm/lib/billing/money-rules.js';
import { source, cut } from './browser-source.mjs';
import { parseMoney } from '../../layerholm/lib/billing/purchase-receipt-data.js';
import { toSpools } from '../../layerholm/lib/util/importer.js';
import zlib from 'node:zlib';
import { openPdf, getObject, streamData } from '../../layerholm/lib/billing/receipt-reader/pdf-file.js';
import { extractText } from '../../layerholm/lib/billing/receipt-reader/pdf-text.js';
import { readReceipt } from '../../layerholm/lib/billing/receipt-reader.js';
import { predict } from './png-predict.mjs';
import { euroText } from '../../layerholm/lib/billing/invoice-basics.js';
import { xmlAmount } from '../../layerholm/lib/billing/invoice-cii.js';
import { HttpError } from './http-fakes.mjs';

// ---------- amount read ----------
// Every input reads money amounts the same way (audit run 9, J9-04): readAmount (workshop modules, e.g. small-part price) gives
// the same as parseAmount (cost items, invoices). Control check: readNumber - so far used for the small-part price - does not read
// "1.234,56" at all and reads "1.234" as 1.234.

const CASES = ['1.234,56', '1234,56', '1,234.56', '12.50', '12', '1.234', '0,98', ' 7,5 € ', 3.25];

test('readAmount = parseAmount für typische Eingaben', () => {
  for (const f of CASES) assert.equal(readAmount(f), parseAmount(f), `Eingabe ${JSON.stringify(f)}`);
});

test('readAmount: leer → null, Unsinn → null, Grenzen greifen', () => {
  assert.equal(readAmount(''), null);
  assert.equal(readAmount(null), null);
  assert.equal(readAmount('abc'), null);
  assert.equal(readAmount('-5', 0), 0);
  assert.equal(readAmount('1.000.000', 0, 1000), 1000);
});

test('Gegenprobe: readNumber liest Beträge mit Tausenderpunkt falsch', () => {
  assert.equal(readNumber('1.234,56'), null);
  assert.equal(readNumber('1.234'), 1.234);
  assert.notEqual(readNumber('1.234'), parseAmount('1.234'));
});

// ---------- amounts browser ----------
// Money amounts in the browser (review run 9, F9b-03): partial delivery in the inflow and the sum in goods receipt read 1.234 as 1234 € –
// like the server, which books the same input. Before, inflowSplit split 1.234 € into 0,62 € + 0,61 € (parseNum).
// The functions are loaded from the source text of the pages (public/*.js are not modules).

const g = source('basics.js'), z = source('inflow.js'), w = source('goods-receipt.js');
const context = {};
const limit = g.match(/^const MAX_AMOUNT_INPUT = .*;$/m)?.[0] ?? '';
vm.runInNewContext([cut(g, 'const parseNum ='), cut(g, 'const parseMoney ='), limit, cut(g, 'function readNumberText'),
  moneyRulesScript(), 'const goodsReceiptLineQty = (it) => Math.max(1, Math.round(parseNum(it.qty) || 1));',
  cut(w, 'function goodsReceiptLineTotal'), 'const inflowQty = (it) => goodsReceiptLineQty(it);', cut(z, 'function inflowSplit'),
  'this.f = { inflowSplit, goodsReceiptLineTotal, parseMoney };'].join('\n'), context);
const { inflowSplit: inflowSplit, goodsReceiptLineTotal: inboxLineTotal, parseMoney: parseMoneyBrowser } = /** @type {any} */ (context).f;

test('parseMoney: keine Exponentschreibweise, höchstens eine Milliarde (F9c-02)', () => {
  for (const v of ['1e308', '1E3', 'Infinity', '2.000.000.000']) assert.equal(parseMoneyBrowser(v), 0, v);
  assert.equal(parseMoneyBrowser('999.999.999,99'), 999999999.99);
});

test('Teillieferung: Gesamtpreis „1.234“ wird auf 617 € + 617 € aufgeteilt', () => {
  const [a, b] = inflowSplit({ price: '1.234', price_mode: 'total', qty: 2 }, 1);
  assert.equal(a.price, '617');
  assert.equal(b.price, '617');
  assert.equal(inflowSplit({ price: '1.234,50', price_mode: 'total', qty: 2 }, 1)[0].price, '617,25');
});

test('Wareneingang: Zeilensumme „1.234“ = 1234 €, Stückpreis mal Menge', () => {
  assert.equal(inboxLineTotal({ price: '1.234', price_mode: 'total', qty: 3 }), 1234);
  assert.equal(inboxLineTotal({ price: '12,50', qty: 2 }), 25);
});

// ---------- amounts read ----------
// Read amounts and numbers by one rule (concept 01.12., F3): purchase receipt and import use lib/util/util.js parseAmount like the
// forms. Before, the purchase receipt read "1.234" as €1.23 and the import read "0.400" as 400.

test('Kaufbeleg liest Beträge wie die Formulare (parseAmount)', () => {
  for (const [inside, out] of [['1.234', 1234], ['1.234,50', 1234.5], ['1,234.50', 1234.5], ['12,5', 12.5], ['12.50', 12.5], ['0.400', 0.4],
    ['349 €', 349], [0, 0], [12.345, 12.35]]) {
    assert.equal(parseMoney(inside, HttpError), out, `Kaufbeleg ${JSON.stringify(inside)}`);
    if (typeof inside === 'string') assert.equal(Math.round(parseAmount(inside) * 100) / 100, out, `Formular ${inside}`);
  }
  assert.equal(parseMoney('', HttpError), null);
  assert.equal(parseMoney('  ', HttpError), null);
  for (const wrong of ['abc', '-3', '1e99']) assert.throws(() => parseMoney(wrong, HttpError), /als Zahl, z. B./, wrong);
});

test('Import: „0.400 kg“ Rest ist 400 g (vorher 400 kg, auf die volle Rolle gekappt), „1.000“ bleibt tausend', () => {
  const head = { manufacturer: 0, material: 1, weight_g: 2, remaining_g: 3, price: 4 };
  const { spools } = toSpools([['Bambu', 'PLA', '1 kg', '0.400 kg', '1.000'], ['Bambu', 'PLA', '1 kg', '0,4 kg', '19,99']], head,
    { today: () => '2026-12-01' });
  assert.equal(spools[0].remaining_g, 400);
  assert.equal(spools[0].status, 'opened');
  assert.equal(spools[0].price, 1000);
  assert.equal(spools[1].remaining_g, 400);
  assert.equal(spools[1].price, 19.99);
});

test('germanDecimal: eine Fassung für Profile und Zulauf', () => {
  assert.equal(germanDecimal(12.5), '12,5');
  assert.equal(germanDecimal('0.98'), '0,98');
  assert.equal(germanDecimal(''), '');
  assert.equal(germanDecimal(null), '');
  assert.equal(germanDecimal('12,5'), '12,5');
  assert.equal(germanDecimal(7), '7');
});

// ---------- pdf text amounts ----------
// Text and amounts from a PDF: a file built byte by byte goes in, lines and money come out. Covers the stream filters, object streams,
// the text operators and the inline image that the reader must step over. Amounts are calculated by hand.

/** A stream object body. @param {string} dict entries besides Length @param {Buffer} data @returns {Buffer} */
const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]);
/** PDF with one page whose content is object 4; `more` are further objects from 6 on. @param {Buffer} content @param {Buffer[]} [more] @param {string} [res] */
function pdf(content, more = [], res = '') {
  const bodies = [Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'), Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> ${res} >> >>`),
    content, Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'), ...more];
  return Buffer.concat([Buffer.from('%PDF-1.7\n'), ...bodies.flatMap((b, i) => [Buffer.from(`${i + 1} 0 obj\n`), b, Buffer.from('\nendobj\n')]),
    Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n')]);
}
/** Text at a position. @type {(x: number, y: number, text: string) => string} */
const show = (x, y, text) => `BT /F1 10 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET\n`;
/** Extracted text of a page with this content object. @type {(content: Buffer, more?: Buffer[], res?: string) => string} */
const text = (content, ...rest) => extractText(openPdf(pdf(content, ...rest)));

const ROWS = show(50, 700, 'PLA Basic Schwarz') + show(400, 700, '39,98 EUR') + show(50, 680, 'Versand') + show(400, 680, '4,90 EUR');
const WANT = 'PLA Basic Schwarz   39,98 EUR\nVersand   4,90 EUR';

/** ASCII85 of a buffer. @param {Buffer} data @returns {Buffer} */
function a85(data) {
  let out = '';
  for (let i = 0; i < data.length; i += 4) {
    const part = data.subarray(i, i + 4), block = Buffer.alloc(4);
    part.copy(block);
    let v = block.readUInt32BE(0);
    if (v === 0 && part.length === 4) { out += 'z'; continue; }
    const chars = [];
    for (let k = 0; k < 5; k++) { chars.unshift(String.fromCharCode(33 + (v % 85))); v = Math.floor(v / 85); }
    out += chars.slice(0, part.length + 1).join('');
  }
  return Buffer.from(`<~${out}~>`);
}

test('plain, Flate, ASCIIHex, ASCII85 and two filters in a row give the same columns', () => {
  const raw = Buffer.from(ROWS);
  const zipped = zlib.deflateSync(raw);
  assert.equal(text(stream('', raw)), WANT);
  assert.equal(text(stream('/Filter /FlateDecode', zipped)), WANT);
  assert.equal(text(stream('/Filter /ASCIIHexDecode', Buffer.from(`${raw.toString('hex')}>`))), WANT);
  assert.equal(text(stream('/Filter /ASCII85Decode', a85(raw))), WANT);
  assert.equal(text(stream('/Filter [/ASCII85Decode /FlateDecode]', a85(zipped))), WANT);
  assert.equal(text(stream('/Filter /LZWDecode', raw)), '', 'an unknown filter gives no text instead of garbage');
});

test('PNG prediction with all five row filters is reversed', () => {
  const width = 16;
  const raw = Buffer.from(ROWS.padEnd(Math.ceil(ROWS.length / width) * width, ' '));
  assert.equal(text(stream(`/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns ${width} >>`, zlib.deflateSync(predict(raw, width, 1)))), WANT);
});

test('a cut-off Flate stream still gives the text before the cut', () => {
  const long = Buffer.from(ROWS + Array.from({ length: 200 }, (_, i) => show(50, 660 - i, `Zeile ${i} ${i * 7919}`)).join(''));
  const zipped = zlib.deflateSync(long);
  assert.ok(text(stream('/Filter /FlateDecode', zipped.subarray(0, zipped.length - 40))).startsWith(WANT));
});

test('the font can live in an object stream', () => {
  const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  const head = '9 0 ';
  const packed = stream(`/Type /ObjStm /N 1 /First ${head.length} /Filter /FlateDecode`, zlib.deflateSync(Buffer.from(head + font)));
  const buf = pdf(stream('', Buffer.from(ROWS)), [packed]);
  const moved = Buffer.from(buf.toString('latin1').replace('/F1 5 0 R', '/F1 9 0 R'), 'latin1');
  assert.equal(extractText(openPdf(moved)), WANT);
});

test('text operators: line moves, spacing, arrays, quotes, forms; an inline image is stepped over', () => {
  const ops = 'q 1 0 0 1 0 0 cm BT /F1 10 Tf 14 TL 50 700 Td (Eins) Tj T* (Zwei) Tj 0 -14 TD (Drei) Tj (Vier) \' 0 0 (Fuenf) " ET Q\n'
    + 'BI /W 2 /H 2 /CS /G /BPC 8 ID \x01) Tj ( EI\n'
    + 'BT /F1 10 Tf 100 Tz 0 Ts 0 Tc 0 Tw 50 600 Td [(Sum) -20 (me) -3000 (7,17)] TJ ET\n/Fm1 Do\n';
  const form = stream('/Type /XObject /Subtype /Form /Resources << /Font << /F1 5 0 R >> >>', Buffer.from(show(50, 500, 'Aus dem Formular')));
  assert.equal(text(stream('', Buffer.from(ops, 'latin1')), [form], '/XObject << /Fm1 6 0 R >>'),
    'Eins\nZwei\nDrei\nVier\nFuenf\nSumme   7,17\nAus dem Formular');
});

test('text drawn twice for bold appears once', () => {
  assert.equal(text(stream('', Buffer.from(show(50, 700, 'Gesamt') + show(50.4, 700, 'Gesamt')))), 'Gesamt');
});

test('amounts of an invoice come out as calculated', async () => {
  // 2 x 19.99 = 39.98, plus 4.90 shipping = 44.88; 19 % included tax of that is 7.17
  const lines = ['Muster Filament GmbH', 'Rechnungsnummer: RE-2026-0815', 'Rechnungsdatum: 03.12.2026', 'PLA Basic Schwarz   39,98 EUR', 'Versand   4,90 EUR',
    'Gesamtbetrag   44,88 EUR', 'enthaltene MwSt. 19 %   7,17 EUR'];
  const content = lines.map((l, i) => l.split('   ').map((part, k) => show(50 + k * 350, 700 - i * 20, part)).join('')).join('');
  const file = pdf(stream('/Filter /FlateDecode', zlib.deflateSync(Buffer.from(content, 'latin1'))));
  const out = await readReceipt(file, 'application/pdf', { now: new Date('2026-12-20T12:00:00Z') });
  assert.equal(out.total, 44.88, JSON.stringify(out));
  assert.equal(out.date, '2026-12-03');
  assert.equal(out.number, 'RE-2026-0815');
  assert.deepEqual(out.positions.map((p) => [p.text, p.amount]), [['PLA Basic Schwarz', 39.98], ['Versand', 4.9]]);
});

test('not a PDF is refused', () => {
  assert.throws(() => openPdf(Buffer.from('hello')), /Keine PDF-Datei/);
});

test('escapes, octal codes, hex strings, comments and name escapes', () => {
  const ops = '% a comment line\nBT /F1 10 Tf 50 700 Td (Gr\\374n \\(2\\) a\\\\b\\\nc) Tj 0 -20 Td <4F6C 6C61> Tj ET\n';
  assert.equal(text(stream('', Buffer.from(ops, 'latin1'))), 'Grün (2) a\\bc\nOlla');
});

test('ASCII85 and ASCIIHex give exactly the original bytes, also with a short last group and zero groups', () => {
  /** Unpacked bytes of object 4. @param {string} filter @param {Buffer} data @returns {Buffer} */
  const unpacked = (filter, data) => { const doc = openPdf(pdf(stream(`/Filter /${filter}`, data))); return streamData(doc, getObject(doc, 4)).data; };
  for (const length of [1, 2, 3, 4, 5, 11]) {
    const bytes = Buffer.concat([Buffer.alloc(4), Buffer.from(Array.from({ length }, (_, i) => 200 + i))]);
    assert.deepEqual(unpacked('ASCII85Decode', a85(bytes)), bytes, `ASCII85 ${length}`);
    assert.deepEqual(unpacked('ASCIIHexDecode', Buffer.from(`${bytes.toString('hex')}>`)), bytes, `hex ${length}`);
  }
});

// ---------- minus sign ----------
// Negative amounts read the same everywhere people see them: the minus sign (U+2212), in the interface and in the texts of the server (PDF,
// mail, messages). Machine formats (CSV, XML) keep the plain hyphen.

test('interface: fmtEur writes a negative amount with the minus sign', () => {
  const lines = source('basics.js').split(/\r?\n/).filter((l) => /^const (eur|fmtEur) /.test(l));
  const fmtEur = vm.runInNewContext(`${lines.join('\n')}\nfmtEur`, { Intl });
  assert.equal(fmtEur(-50).replace(/\u00a0/g, ' '), '−50,00 €');
  assert.equal(fmtEur(-1234.5).replace(/\u00a0/g, ' '), '−1.234,50 €');
  assert.equal(fmtEur(50).replace(/\u00a0/g, ' '), '50,00 €');
});

test('server texts (mail, PDF): the same sign', () => {
  assert.equal(formatEuro(-50), '−50,00 €');
  assert.equal(formatEuroThousands(-1234.5), '−1.234,50 €');
  assert.equal(formatEuro(0), '0,00 €');
});

test('CSV and XML keep the hyphen', () => {
  assert.equal(euroText(-50), '-50,00');
  assert.equal(xmlAmount(-50), '-50.00');
});

/** Read a photo with a stand-in AI that gives this answer; text recognition is off. @param {string} answer */
async function readWithAi(answer) {
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => res.end(JSON.stringify({ message: { content: answer } })));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(undefined)));
  try {
    const ki = { provider: 'ollama', url: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`, model: 'test-model', key: '' };
    return await readReceipt(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0]), 'image/jpeg', { ki, ocr: false });
  } finally { server.close(); }
}

test('receipt photo, the AI answer is unreadable: the message says the AI was asked', async () => {
  for (const answer of ['not json', '', 'null']) {
    const r = await readWithAi(answer);
    assert.match(r.message ?? '', /ausgeschaltet\. .*Die KI hat keine brauchbare Antwort geliefert\./, answer);
  }
  for (const answer of ['{"total": 5}', '{}']) assert.doesNotMatch((await readWithAi(answer)).message ?? '', /Die KI/, answer);
});

test('receipt photo, the AI gives the amount as text: German thousands dots are kept', async () => {
  const totals = [];
  for (const total of ['1.234,50', '1.234', '49,99', '49.99', 1234.5, '1,234.50', 'lots']) totals.push((await readWithAi(JSON.stringify({ total }))).total);
  assert.deepEqual(totals, [1234.5, 1234, 49.99, 49.99, 1234.5, 1234.5, null]);
});
