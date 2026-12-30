// Receipt reader (lib/billing/receipt-reader.js): e-invoice, PDF text, text recognition (Tesseract stub), AI (stub),
// broken/encrypted/oversized PDFs, plus end-to-end via the server (upload → suggestion, switch, receipt number).
// All sample files are generated here (lib/pdf, lib/billing/invoice.js via the server, hand-written PDFs).
// Run: node tests/receipt-reader-test.mjs [folder with ZUGFeRD samples]  (without argument: tests/data/zf)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { APP, DATA, startServer, client, fontsMissing, tempDir } from './helpers.mjs';

const U = (p) => pathToFileURL(path.join(APP, p)).href;
const { readReceipt, ocrStatus, MESSAGES } = await import(U('lib/billing/receipt-reader.js'));
const { readText } = await import(U('lib/billing/receipt-reader/rules.js'));
const { openPdf } = await import(U('lib/billing/receipt-reader/pdf-file.js'));
const { extractText } = await import(U('lib/billing/receipt-reader/pdf-text.js'));
const { createPdf } = await import(U('lib/pdf/pdf.js'));
const { findFonts } = await import(U('lib/pdf/ttf.js'));

let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'OK ' : 'FEHLER'}  ${m}`); if (!c) { fails++; process.exitCode = 1; } };
const tmp = tempDir('lh-receipt-');
const NOW = Date.UTC(2026, 10, 25); // "today" for the plausibility of the dates

// ---------- Tesseract stub ----------
const FAKE = path.join(tmp, 'fake-tesseract.mjs');
const OCR_TEXT = path.join(tmp, 'ocr-text.txt');
const OCR_LOG = path.join(tmp, 'ocr-log.txt');
fs.writeFileSync(FAKE, `import fs from 'node:fs';
const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('tesseract 5.3.0\\n leptonica-1.82.0'); process.exit(0); }
if (a[0] === '--list-langs') { console.log('List of available languages in "/usr/share/tessdata/" (3):\\ndeu\\neng\\nosd'); process.exit(0); }
const img = fs.readFileSync(a[0]);
fs.appendFileSync(process.env.FAKE_OCR_LOG, JSON.stringify({ args: a.slice(1), ext: a[0].split('.').pop(), head: img.subarray(0, 2).toString('latin1') }) + '\\n');
process.stdout.write(fs.readFileSync(process.env.FAKE_OCR_TEXT, 'utf8'));
`);
fs.writeFileSync(OCR_LOG, '');
process.env.FAKE_OCR_LOG = OCR_LOG;
process.env.FAKE_OCR_TEXT = OCR_TEXT;
const ocrCalls = () => fs.readFileSync(OCR_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

// ---------- AI stub (OpenAI-compatible) ----------
let aiHits = 0, aiAnswer = '{}', aiLastBody = null;
const aiSrv = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; });
  req.on('end', () => { aiHits++; aiLastBody = JSON.parse(body); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message:
    { content: aiAnswer } }] })); });
});
await new Promise((r) => aiSrv.listen(0, '127.0.0.1', r));
const AI = { provider: 'openai', url: `http://127.0.0.1:${aiSrv.address().port}`, model: 'dummy', key: 'x', threads: 0 };

// ---------- Helpers: hand-written PDFs ----------
/**
 * Assemble a PDF from objects (number = index + 1). opts.noXref: without cross-reference table (broken, must still work).
 * @param {Array<string|Buffer>} objs
 * @param {{ trailer?: string, noXref?: boolean }} [opts]
 */
function mkPdf(objs, opts = {}) {
  const parts = [Buffer.from('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  let pos = parts[0].length; const offs = [];
  objs.forEach((o, i) => { const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o, 'latin1'), Buffer.from('\nendobj\n')]); offs.push(pos); pos += b.length; parts.push(b); });
  const xref = opts.noXref ? '' : `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R${opts.trailer || ''} >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}
const stream = (dict, data, flate = true) => { const d = flate ? zlib.deflateSync(Buffer.from(data, 'latin1')) : Buffer.from(data, 'latin1'); return Buffer.concat([Buffer.from(`<< ${dict}${flate ? ' /Filter /FlateDecode' : ''} /Length ${d.length} >>\nstream\n`, 'latin1'), d, Buffer.from('\nendstream', 'latin1')]); };
const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
const HELV_DIFF = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [1 /adieresis /udieresis] >> >>';
const simplePage = (content, extra = []) => mkPdf(['<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>', // resources inherited
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>', stream('', content), HELV, HELV_DIFF, ...extra]);

// Simple fonts: WinAnsi (\200 = €, \267 = ·), Differences (\001 = a-umlaut), hex string, TJ with gaps, ' and T*, Tm, escapes
const H1_CONTENT = `BT /F2 16 Tf 50 800 Td (Elegoo Inc.) Tj ET
BT /F1 8 Tf 50 785 Td (Elegoo Inc. \\267 Example Road 1 \\267 518000 Shenzhen) Tj ET
BT /F1 10 Tf 1 0 0 1 350 760 Tm (Rechnungsnummer:) Tj 1 0 0 1 470 760 Tm <45474f2d3939313132> Tj ET
BT /F1 10 Tf 350 745 Td (Lieferdatum:) Tj 120 0 Td (05.03.2026) Tj ET
BT /F1 10 Tf 350 730 Td (Rechnungsdatum:) Tj 120 0 Td (07.03.2026) Tj ET
BT /F2 10 Tf 50 700 Td (Rechnungsempf\\001nger) Tj ET
BT /F1 10 Tf 14 TL 50 686 Td (Muster Druck GmbH) Tj (Gartenweg 2) ' T* (12345 Musterstadt \\(Germany\\)) Tj ET
BT /F1 10 Tf 50 600 Td [(Saturn 4 Ultra Resin) -2600 (1) -3000 (1.037,45 \\200)] TJ ET
BT /F1 10 Tf 50 580 Td [(Zw) 30 (ischensumme)] TJ 400 0 Td (1.037,45 \\200) Tj ET
BT /F1 10 Tf 50 566 Td (MwSt. 19 %) Tj 400 0 Td (197,11 \\200) Tj ET
BT /F2 11 Tf 50 550 Td [(Gesamt) -300 (inkl.) -300 (MwSt.)] TJ ET BT /F2 11 Tf 450 550 Td (1.234,56 \\200) Tj ET`;

// Object stream (font and page compressed), without cross-reference table
/**
 * PDF with object stream (font and page compressed), without cross-reference table.
 * @returns {Buffer} PDF
 */
function objStmPdf() {
  const content = 'BT /F1 12 Tf 50 800 Td (Anycubic Technology Co., Limited) Tj ET\nBT /F1 10 Tf 50 760 Td (Invoice No.: AC-55501) Tj ET\nBT /F1 10 Tf 50 745 Td (Invoice Date: 2026-04-09) Tj ET\nBT /F1 10 Tf 50 700 Td (Total \\(EUR\\)) Tj 300 0 Td (329.00) Tj ET';
  const inner = ['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', HELV];
  let off = 0; const head = []; const bodies = [];
  inner.forEach((o, k) => { head.push(`${[3, 5][k]} ${off}`); bodies.push(o); off += o.length + 1; });
  const hdr = `${head.join(' ')} `;
  const stm = stream(`/Type /ObjStm /N 2 /First ${hdr.length}`, hdr + bodies.join('\n'));
  return mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Null >>', stream('', content), '<< /Type /Null >>', stm], { noXref: true });
}

// ---------- Helpers: text PDFs with lib/pdf (TrueType, Identity-H, ToUnicode) ----------
const fonts = findFonts(tmp);
// Without a system font (Linux without fonts-dejavu-core) there is no text PDF from lib/pdf: the parts with ttfPdf() are skipped
const WITH_FONT = !(await fontsMissing('Text PDFs from lib/pdf (layouts, truncated PDF, AI cross-check, upload)'));
/**
  * Build a text PDF with lib/pdf (TrueType, Identity-H, ToUnicode).
  * @param {Array<Array<[number, number, string, object?]>>} pages per page: [x, y, text, options]
  * @returns {Buffer} PDF
 */
function ttfPdf(pages) {
  const doc = createPdf({ fonts, title: 'Beleg' });
  for (const items of pages) { const pg = doc.page(); for (const [x, y, t, o] of items) pg.text(x, y, t, o || {}); }
  return doc.finish();
}
const R = { align: 'right' };
const B = { bold: true, size: 15 };
const LAYOUTS = [
  { name: 'DE 3DJake (columns, delivery date before)', want: { vendor: '3DJake', number: 'RE-2026-04711', date: '2026-02-03', total: 1234.56 }, pages: [[
    [50, 800, '3DJake GmbH', B], [50, 785, '3DJake GmbH · Wiener Straße 3 · 8020 Graz', { size: 7 }],
    [350, 760, 'Lieferdatum:'], [470, 760, '05.02.2026'], [350, 745, 'Rechnungsnummer:'], [470, 745, 'RE-2026-04711'], [350, 730, 'Rechnungsdatum:'], [470, 730, '03.02.2026'],
    [50, 700, 'Rechnungsadresse'], [50, 688, 'Muster Druck GmbH'], [50, 676, 'Gartenweg 2'], [50, 664, '12345 Musterstadt'],
    [50, 600, 'Bambu Lab PLA Basic 1 kg'], [400, 600, '2'], [545, 600, '39,98 €', R], [50, 585, 'Prusa Druckplatte'], [545, 585, '997,47 €', R],
    [50, 550, 'Zwischensumme'], [545, 550, '1.037,45 €', R], [50, 536, 'MwSt. 19 %'], [545, 536, '197,11 €', R], [50, 520, 'Gesamtbetrag', { bold: true }], [545, 520, '1.234,56 €', { bold: true, align: 'right' }],
  ]] },
  { name: 'DE Amazon (month name, order and invoice number)', want: { vendor: 'Amazon', number: 'DE6ABC12345I', date: '2026-02-02', total: 49.99 }, pages: [[
    [50, 800, 'amazon.de', B], [50, 770, 'Rechnung'], [350, 770, 'Rechnungsdatum 2. Februar 2026'], [350, 755, 'Bestellnummer 302-1234567-7654321'], [350, 740, 'Rechnungsnummer DE6ABC12345I'],
    [350, 725, 'Bestelldatum 1. Februar 2026'], [50, 650, 'Creality K1C Düsenset'], [545, 650, '42,01 €', R], [50, 620, 'USt. 19 %'], [545, 620, '7,98 €', R],
    [50, 600, 'Zahlbetrag', { bold: true }], [545, 600, '49,99 €', R], [50, 100, 'Amazon EU S.à r.l., 38 avenue John F. Kennedy, L-1855 Luxemburg', { size: 7 }],
  ]] },
  { name: 'EN Creality (Feb 1, 2026, $1,190.00)', want: { vendor: 'Creality', number: 'INV-88231', date: '2026-02-01', total: 1190 }, pages: [[
    [50, 800, 'Shenzhen Creality 3D Technology Co., Ltd.', B], [50, 770, 'INVOICE', B], [350, 750, 'Invoice No.: INV-88231'], [350, 735, 'Invoice Date: Feb 1, 2026'], [350, 720, 'Due Date: Mar 3, 2026'],
    [50, 700, 'Bill To:'], [50, 688, 'John Doe'], [50, 600, 'K2 Plus Combo'], [545, 600, '$1,000.00', R], [50, 560, 'Subtotal'], [545, 560, '$1,000.00', R], [50, 545, 'Tax (19%)'], [545, 545, '$190.00', R],
    [50, 530, 'Total', { bold: true }], [545, 530, '$1,190.00', R],
  ]] },
  { name: 'EN Bambu Lab (Order #, ISO date, Grand Total €1,299.00)', want: { vendor: 'Bambu Lab', number: 'BL20260155', date: '2026-01-15', total: 1299 }, pages: [[
    [50, 800, 'Bambu Lab', B], [50, 785, 'store.bambulab.com', { size: 8 }], [50, 750, 'Order #BL20260155'], [50, 735, 'Order date: 2026-01-15'],
    [50, 650, 'X1 Carbon Combo'], [545, 650, '€1,299.00', R], [50, 620, 'Shipping'], [545, 620, '€0.00', R], [50, 600, 'Grand Total:', { bold: true }], [545, 600, '€1,299.00', R],
  ]] },
  { name: 'DE unknown vendor (sender line, table header, total incl. VAT)', want: { vendor: 'Filamentprofi Müller e.K.', number: '2026/0815', date: '2026-03-15', total: 100 }, pages: [[
    [50, 790, 'Filamentprofi Müller e.K. · Hauptstr. 5 · 12345 Berlin', { size: 7 }], [50, 770, 'Druckerei Kunde GmbH'], [50, 758, 'Am Markt 1'], [50, 746, '54321 Köln'],
    [50, 700, 'Beleg-Nr.'], [200, 700, 'Datum'], [350, 700, 'Kunden-Nr.'], [50, 686, '2026/0815'], [200, 686, '15.03.2026'], [350, 686, 'K-77'],
    [50, 600, 'PETG Schwarz 1 kg'], [545, 600, '84,03 €', R], [50, 580, 'Summe netto'], [545, 580, '84,03 €', R], [50, 566, 'zzgl. MwSt. 19 %'], [545, 566, '15,97 €', R],
    [50, 550, 'Gesamt (inkl. MwSt.)', { bold: true }], [545, 550, '100,00 €', R], [50, 80, 'Bankverbindung: Sparkasse · IBAN DE12 3456 · Amtsgericht Berlin HRA 1234', { size: 6 }],
  ]] },
  { name: 'DE short head: the brand stands in an item line', want: { vendor: 'Musterdruck Handel GmbH', number: 'MH-2026-17', date: '2026-03-02', total: 1899 }, pages: [[
    [50, 800, 'Musterdruck Handel GmbH', B], [50, 780, 'Rechnung Nr. MH-2026-17'], [50, 765, 'Rechnungsdatum: 02.03.2026'],
    [50, 740, 'Bambu Lab H2D'], [545, 740, '1.899,00 €', R], [50, 700, 'Gesamtbetrag'], [545, 700, '1.899,00 €', R],
  ]] },
  { name: 'EN short head: the brand stands in an item line', want: { vendor: 'Example Filament Supplies Ltd', number: 'EX-2201', date: '2026-03-02', total: 799 }, pages: [[
    [50, 800, 'Example Filament Supplies Ltd', B], [50, 780, 'Invoice No. EX-2201'], [50, 765, 'Invoice date: 2026-03-02'],
    [50, 740, 'Prusa MK4'], [545, 740, '€799.00', R], [50, 700, 'Total'], [545, 700, '€799.00', R],
  ]] },
  { name: 'DE Conrad cash receipt (total, change)', want: { vendor: 'Conrad', number: '4711-0815', date: '2025-12-24', total: 29.9 }, pages: [[
    [200, 800, 'Conrad Electronic SE', B], [200, 785, 'Filiale Musterstadt'], [50, 760, 'Kassenbon-Nr. 4711-0815'], [50, 745, 'Datum: 24.12.2025 14:33'],
    [50, 700, 'Schrittmotor NEMA17'], [300, 700, '19,90'], [50, 686, 'Thermistor 100k'], [300, 686, '10,00'], [50, 660, 'SUMME EUR'], [300, 660, '29,90'], [50, 640, 'Gegeben Bar'], [300, 640, '50,00'], [50, 626, 'Rückgeld'], [300, 626, '20,10'],
  ]] },
  { name: 'EN Prusa (US date 02/03/2026, Receipt #, Amount paid)', want: { vendor: 'Prusa Research', number: 'R-1002', date: '2026-02-03', total: 89.99 }, pages: [[
    [50, 800, 'Prusa Research a.s.', B], [50, 770, 'Receipt #R-1002'], [50, 755, 'Date paid 02/03/2026'], [50, 700, 'Prusament PETG'], [545, 700, '89.99 USD', R],
    [50, 660, 'Amount paid', { bold: true }], [545, 660, '89.99 USD', R],
  ]] },
  { name: 'DE two pages (total on page 2, ISO date)', want: { vendor: 'Anycubic', number: 'AC-2026-77', date: '2026-05-04', total: 2499 }, pages: [[
    [50, 800, 'Anycubic GmbH', B], [350, 760, 'Rechnung Nr. AC-2026-77'], [350, 745, 'Datum 2026-05-04'], [50, 600, 'Photon Mono M7 Max'], [545, 600, '2.100,00 €', R],
  ], [
    [50, 800, 'Seite 2'], [50, 700, 'Nettobetrag'], [545, 700, '2.100,00 €', R], [50, 685, 'Umsatzsteuer 19 %'], [545, 685, '399,00 €', R], [50, 660, 'Rechnungsbetrag'], [545, 660, '2.499,00 €', R],
  ]] },
];

// ---------- Server ----------
// Server starts up while the parts before it run
// startServer chooses the port (ready only with its own start line); the address is only known after the start
const serverStart = startServer({ data: path.join(tmp, 'data-dir'), env: { LAYERHOLM_TESSERACT: FAKE } });
/** @type {ReturnType<typeof client>} */
let call;
const same = (r, w) => ['date', 'number', 'vendor', 'total'].every((k) => r[k] === w[k]);
const show = (r) => JSON.stringify({ date: r.date, number: r.number, vendor: r.vendor, total: r.total, source: r.source, c: r.confidence, m: r.message });

try {
  // ===== Stage 2: text PDFs =====
  console.log('--- Text PDFs (lib/pdf, TrueType with ToUnicode) ---');
  let right = 0, all = 0;
  for (const L of WITH_FONT ? LAYOUTS : []) {
    const r = await readReceipt(ttfPdf(L.pages), 'application/pdf', { now: NOW });
    const hits = ['date', 'number', 'vendor', 'total'].filter((k) => r[k] === L.want[k]);
    right += hits.length; all += 4;
    ok(hits.length === 4 && r.source === 'pdf-text', `${L.name}: ${hits.length}/4 ${hits.length < 4 ? show(r) : ''}`);
  }
  console.log('--- hand-written PDFs (simple fonts, object stream, without cross-references) ---');
  const h1 = simplePage(H1_CONTENT);
  const t1 = extractText(openPdf(h1));
  ok(/Rechnungsempfänger/.test(t1) && /12345 Musterstadt \(Germany\)/.test(t1) && /Elegoo Inc\. · Example/.test(t1) && /1\.234,56 €/.test(t1), 'simple font: WinAnsi, Differences, escapes, € and · correct');
  ok(/Gesamt inkl\. MwSt\./.test(t1) && /Zwischensumme/.test(t1), 'TJ: large gaps = spaces, small ones not');
  ok(/Muster Druck GmbH\nGartenweg 2\n12345/.test(t1), "Line breaks with ' and T*");
  const r1 = await readReceipt(h1, 'application/pdf', { now: NOW });
  const w1 = { vendor: 'Elegoo', number: 'EGO-99112', date: '2026-03-07', total: 1234.56 };
  const hits1 = ['date', 'number', 'vendor', 'total'].filter((k) => r1[k] === w1[k]).length; right += hits1; all += 4;
  ok(hits1 === 4, `simple fonts: ${hits1}/4 ${show(r1)}`);
  const r2 = await readReceipt(objStmPdf(), 'application/pdf', { now: NOW });
  const w2 = { vendor: 'Anycubic', number: 'AC-55501', date: '2026-04-09', total: 329 };
  const hits2 = ['date', 'number', 'vendor', 'total'].filter((k) => r2[k] === w2[k]).length; right += hits2; all += 4;
  ok(hits2 === 4, `Object stream without cross-reference table: ${hits2}/4 ${show(r2)}`);
  // Type0 font with ToUnicode as bfrange (range and array form), 2 bytes per character, widths from /W
  const hx = (t) => '<' + [...t].map((ch) => (ch === 'Ä' ? 0x80 : ch === '€' ? 0x81 : ch.charCodeAt(0)).toString(16).padStart(4, '0')).join('') + '>';
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfrange <0020> <007E> <0020> <0080> <0081> [<00C4> <20AC>] endbfrange endcmap end end';
  const t0r = mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream('', `BT /F1 12 Tf 50 800 Td ${hx('Extrudr GmbH')} Tj ET BT /F1 10 Tf 50 760 Td ${hx('Rechnung Nr. X-17')} Tj ET BT /F1 10 Tf 50 745 Td ${hx('Datum: 3.4.2026')} Tj ET BT /F1 10 Tf 50 700 Td ${hx('Endbetrag (inkl. MwSt.) 12,30 €')} Tj ET BT /F1 10 Tf 50 680 Td ${hx('ÄNDERUNG')} Tj ET`),
    '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>', '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /DW 500 /W [32 [278] 48 57 556] >>', stream('', cmap)]);
  const r3 = await readReceipt(t0r, 'application/pdf', { now: NOW });
  const w3 = { vendor: 'Extrudr', number: 'X-17', date: '2026-04-03', total: 12.3 };
  const hits3 = ['date', 'number', 'vendor', 'total'].filter((k) => r3[k] === w3[k]).length; right += hits3; all += 4;
  ok(hits3 === 4 && /ÄNDERUNG/.test(extractText(openPdf(t0r))), `Type0 with bfrange (range and array): ${hits3}/4 ${show(r3)}`);
  console.log(`Recognition rate text PDFs: ${right}/${all} fields (${Math.round((right / all) * 100)} %)`);

  // ===== Rules directly =====
  console.log('--- Rules ---');
  const rx = readText('Muster GmbH · Weg 1 · 12345 Ort\nRechnung Nr. 123/45\nFällig am 30.12.2026\nDatum 01.12.2026\nGesamtbetrag netto 100,00 €\nGesamtbetrag brutto 119,00 €', NOW);
  ok(rx.date === '2026-12-01' && rx.total === 119 && rx.number === '123/45' && rx.vendor === 'Muster GmbH', `due/net amounts are skipped (${JSON.stringify(rx)})`);
  const ry = readText('ACME Ltd\nInvoice # 99-AB\nDate: 15 March 2026\nSub-total 10.00\nVAT 2.00\nTOTAL DUE £12.00', NOW);
  ok(ry.date === '2026-03-15' && ry.total === 12 && ry.number === '99-AB' && ry.vendor === 'ACME Ltd', `English, 15 March 2026, £ (${JSON.stringify(ry)})`);
  const rz = readText('Gutschrift Nr. GS-7\nzu Rechnung 2026-001 vom 25.11.2026', NOW);
  ok(rz.number === 'GS-7', `Reference to another invoice is not the own number (${rz.number})`);
  ok(readText('Datum 01.01.2031', NOW).date === null, 'Date far in the future is not taken');

  // ===== broken, encrypted, oversized =====
  console.log('--- broken / protected / oversized PDFs ---');
  const enc = mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [] /Count 0 >>', '<< /Filter /Standard /V 2 /R 3 /O <00> /U <00> /P -4 >>'], { trailer: ' /Encrypt 3 0 R /ID [<01> <01>]' });
  const re = await readReceipt(enc, 'application/pdf', { ki: AI });
  ok(re.message === MESSAGES.encrypted && re.date === null && aiHits === 0, `encrypted → "${re.message}", AI not asked`);
  if (WITH_FONT) {
    const cut = await readReceipt(ttfPdf(LAYOUTS[0].pages).subarray(0, 3000), 'application/pdf', { now: NOW });
    ok(cut.message && cut.date === null, `truncated PDF → notice without crash ("${cut.message}")`);
  }
  const junk = Buffer.concat([Buffer.from('%PDF-1.4\n'), crypto.randomBytes(200000), Buffer.from('\n1 0 obj << /Type /Catalog /Pages 9 0 R >> endobj 2 0 obj (((( endobj 3 0 obj << /Length 99999999 >> stream\nxx')]);
  const rj = await readReceipt(junk, 'application/pdf', { now: NOW });
  ok(rj.message && rj.total === null, `garbage data → notice ("${rj.message}")`);
  const deep = mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [3 0 R] /Count 1 /X ${'['.repeat(5000)}${']'.repeat(5000)} >>`, `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`, stream('', 'BT /F1 10 Tf 50 700 Td (Rechnungsbetrag 10,00 EUR) Tj ET'), HELV]);
  const rd = await readReceipt(deep, 'application/pdf', { now: NOW });
  ok(!rd.message || rd.message === MESSAGES.broken || rd.message === MESSAGES.nothing, `deeply nested → no crash (${show(rd)})`);
  const bombData = zlib.deflateSync(Buffer.alloc(64 * 1024 * 1024, 0x20));
  const bomb = mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
    Buffer.concat([Buffer.from(`<< /Filter /FlateDecode /Length ${bombData.length} >>\nstream\n`), bombData, Buffer.from('\nendstream')])]);
  let t0 = Date.now();
  const rb = await readReceipt(bomb, 'application/pdf', { now: NOW });
  ok(rb.message === MESSAGES.tooBig && Date.now() - t0 < 5000, `Decompression bomb (${bomb.length} bytes → 64 MB) → "${rb.message}" in ${Date.now() - t0} ms`);
  const many = mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream('', `${'q 1 0 0 1 0 0 cm Q '.repeat(400000)}BT /F1 10 Tf 50 700 Td (Rechnungsbetrag 10,00 EUR) Tj ET`), HELV]);
  t0 = Date.now();
  const rm = await readReceipt(many, 'application/pdf', { now: NOW, pdfTimeMs: 1500 });
  ok(Date.now() - t0 < 6000, `very many operators → time limit applies (${Date.now() - t0} ms, ${rm.message || rm.total})`);
  const t0font = mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream('', 'BT /F1 10 Tf 50 700 Td <0012003400560078> Tj ET'), '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts [6 0 R] >>', '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /W [] >>']);
  const rt = await readReceipt(t0font, 'application/pdf', { now: NOW });
  ok(rt.message === MESSAGES.nothing, `Type0 font without ToUnicode → "${rt.message}"`);

  // ===== Stage 3: text recognition (stub) =====
  console.log('--- Text recognition ---');
  process.env.LAYERHOLM_TESSERACT = path.join(tmp, 'does-not-exist.exe');
  ok(!(await ocrStatus(true)).available, 'without Tesseract: "not available"');
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF\0'), crypto.randomBytes(3000), Buffer.from([0xff, 0xd9])]);
  const noOcr = await readReceipt(jpeg, 'image/jpeg', { now: NOW });
  ok(noOcr.message === MESSAGES.noOcr, `Photo without Tesseract → "${noOcr.message}"`);
  process.env.LAYERHOLM_TESSERACT = FAKE;
  const st = await ocrStatus(true);
  ok(st.available && st.version === '5.3.0' && st.langs.includes('deu'), `Stub found: version ${st.version}, languages ${st.langs.join(',')}`);
  fs.writeFileSync(OCR_TEXT, 'Reichelt Elektronik GmbH & Co. KG\nElektronikring 1 26452 Sande\nRechnungs-Nr.: 7712345\nRechnungsdatum: 12.01.2026\nNettobetrag 42,00\nRechnungsbetrag: 49,98 EUR\n');
  const ro = await readReceipt(jpeg, 'image/jpeg', { now: NOW });
  const calls = ocrCalls();
  ok(ro.source === 'ocr' && same(ro, { vendor: 'Reichelt', number: '7712345', date: '2026-01-12', total: 49.98 }), `Photo → text recognition → rules ${show(ro)}`);
  ok(calls.at(-1) && calls.at(-1).ext === 'jpg' && calls.at(-1).args.join(' ') === '- -l deu+eng', `Call: tesseract <image>.jpg ${calls.at(-1) && calls.at(-1).args.join(' ')}`);
  const offR = await readReceipt(jpeg, 'image/jpeg', { now: NOW, ocr: false });
  ok(offR.message === MESSAGES.ocrOff && offR.date === null, 'Text recognition switched off → notice');
  // Scan PDF: JPEG image (DCTDecode) or grayscale (Flate) and black and white (1 bit) as the only page content
  const scanPdf = (imgDict, imgData) => mkPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>', stream('', 'q 595 0 0 842 0 0 cm /Im1 Do Q'),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image ${imgDict} /Length ${imgData.length} >>\nstream\n`), imgData, Buffer.from('\nendstream')])]);
  const sj = await readReceipt(scanPdf('/Width 600 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpeg), 'application/pdf', { now: NOW });
  ok(sj.source === 'ocr' && sj.total === 49.98 && ocrCalls().at(-1).ext === 'jpg', `Scan PDF (JPEG) → text recognition ${show(sj)}`);
  const gray = zlib.deflateSync(Buffer.alloc(300 * 300, 200));
  const sg = await readReceipt(scanPdf('/Width 300 /Height 300 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', gray), 'application/pdf', { now: NOW });
  ok(sg.source === 'ocr' && ocrCalls().at(-1).ext === 'pnm' && ocrCalls().at(-1).head === 'P5', `Scan PDF (grayscale, Flate) → PGM to Tesseract (${ocrCalls().at(-1).head})`);
  const bw = zlib.deflateSync(Buffer.alloc(Math.ceil(400 / 8) * 400, 0xff));
  const sb = await readReceipt(scanPdf('/Width 400 /Height 400 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode', bw), 'application/pdf', { now: NOW });
  ok(sb.source === 'ocr' && ocrCalls().at(-1).head === 'P4', `Scan PDF (black and white) → PBM to Tesseract (${ocrCalls().at(-1).head})`);
  const nCalls = ocrCalls().length;
  if (WITH_FONT) {
    await readReceipt(ttfPdf(LAYOUTS[0].pages), 'application/pdf', { now: NOW });
    ok(ocrCalls().length === nCalls, 'PDF with text → no text recognition');
  }

  // ===== Stage 4: AI (stub) =====
  console.log('--- AI ---');
  aiHits = 0; aiAnswer = JSON.stringify({ date: '2026-02-14', number: 'KI-1', vendor: 'Sovol', total: 199.5 });
  const rk = await readReceipt(jpeg, 'image/jpeg', { now: NOW, ocr: false, ki: AI });
  ok(aiHits === 1 && rk.source === 'ai' && same(rk, { date: '2026-02-14', number: 'KI-1', vendor: 'Sovol', total: 199.5 }) && rk.confidence.total === 'medium',
    `Foto ohne Texterkennung → KI mit Bild ${show(rk)}`);
  ok(JSON.stringify(aiLastBody).includes('data:image/jpeg;base64,'), 'AI received the image');
  aiHits = 0;
  if (WITH_FONT) {
    await readReceipt(ttfPdf(LAYOUTS[0].pages), 'application/pdf', { now: NOW, ki: AI });
    ok(aiHits === 0, 'Rules found something → AI not asked');
  }
  aiAnswer = JSON.stringify({ date: '14.02.2026', total: -5, vendor: '' });
  const rk2 = await readReceipt(jpeg, 'image/jpeg', { now: NOW, ocr: false, ki: AI });
  ok(rk2.date === null && rk2.total === null && rk2.message === MESSAGES.ocrOff, `implausible AI answer is discarded (${show(rk2)})`);

  // ===== Existing samples (ZUGFeRD files created by the user) =====
  const ZF = process.argv[2] || path.join(DATA, 'zf');
  if (ZF && fs.existsSync(ZF)) {
    console.log(`--- existing samples in ${ZF} ---`);
    for (const f of fs.readdirSync(ZF).filter((x) => /\.xml$/.test(x))) {
      const pdfF = path.join(ZF, f.replace(/\.xml$/, '.pdf'));
      const fromXml = await readReceipt(fs.readFileSync(path.join(ZF, f)), 'application/xml');
      const ublF = path.join(ZF, 'ubl', f);
      const fromUbl = fs.existsSync(ublF) ? await readReceipt(fs.readFileSync(ublF), 'application/xml') : fromXml;
      const fromPdf = fs.existsSync(pdfF) ? await readReceipt(fs.readFileSync(pdfF), 'application/pdf') : fromXml;
      ok(fromXml.source === 'xrechnung' && same(fromXml, fromUbl) && same(fromXml, fromPdf) && fromPdf.source === 'zugferd', `${f}: CII = UBL = ZUGFeRD-PDF ${show(fromPdf)}`);
    }
    const plain = path.join(ZF, 'A-without-xml.pdf');
    if (fs.existsSync(plain)) {
      const a = await readReceipt(fs.readFileSync(plain), 'application/pdf', { now: NOW });
      const ax = await readReceipt(fs.readFileSync(path.join(ZF, 'A-invoice-19.xml')), 'application/xml');
      ok(a.source === 'pdf-text' && same(a, ax), `A-without-xml.pdf (text only) = values of the e-invoice ${show(a)}`);
    }
  }

  // ===== End-to-end via the server =====
  console.log('--- Server ---');
  const S = await serverStart;
  call = client(S.H, { whoFirst: true, short: true });
  await call('admin', 'POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const pwW = crypto.randomBytes(9).toString('hex'), pwV = crypto.randomBytes(9).toString('hex');
  await call('admin', 'POST', 'users', { name: 'worker', password: pwW, role: 'workshop' });
  await call('admin', 'POST', 'users', { name: 'viewer', password: pwV, role: 'view' });
  await call('workshop', 'POST', 'auth/login', { name: 'worker', password: pwW });
  await call('view', 'POST', 'auth/login', { name: 'viewer', password: pwV });
  const s0 = await call('admin', 'GET', 'purchase-receipts/parse');
  ok(s0.s === 200 && s0.j.auto === true && s0.j.ocr === true && s0.j.ocr_available === true && s0.j.ki === false, `Switch: on, Tesseract stub found, no AI (${JSON.stringify(s0.j)})`);
  ok((await call('workshop', 'GET', 'purchase-receipts/parse')).s === 403 && (await call('workshop', 'POST', 'purchase-receipts/parse', jpeg, 'image/jpeg')).s === 403, 'Workshop: no reading (403)');
  if (WITH_FONT) {
    const e1 = await call('admin', 'POST', 'purchase-receipts/parse', ttfPdf(LAYOUTS[1].pages), 'application/pdf');
    ok(e1.s === 200 && e1.j.source === 'pdf-text' && e1.j.number === 'DE6ABC12345I' && e1.j.total === 49.99, `Upload text PDF → suggestion ${show(e1.j)}`);
  }
  const e2 = await call('admin', 'POST', 'purchase-receipts/parse', jpeg, 'image/jpeg');
  ok(e2.s === 200 && e2.j.source === 'ocr' && e2.j.vendor === 'Reichelt', `Upload photo → text recognition (stub in the server) ${show(e2.j)}`);
  // create own e-invoices via lib/billing/invoice.js and read them back
  const png1 = `data:image/png;base64,${fs.readFileSync(path.join(APP, 'public/icon-192.png')).toString('base64')}`;
  const s1 = await call('admin', 'GET', 'settings');
  await call('admin', 'PUT', 'settings', { ui: { ...(s1.j.ui || {}), features: { ...((s1.j.ui || {}).features || {}), invoicing: true, customers: true, board: true } }, quote_vat_pct: 19 });
  await call('admin', 'PUT', 'settings', { biz_name: 'Werkstatt Süd & Co.', biz_owner: 'Max Müller', biz_street: 'Werkstattweg 1', biz_zip: '12345', biz_city: 'Musterstadt', biz_taxno: '12/345/67890', biz_vatid: 'DE123456789',
    biz_email: 'rechnung@example.org', biz_phone: '01234 5678', biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14, biz_logo: png1 });
  const cust = (await call('admin', 'POST', 'customers', { name: 'Kunde GmbH', street: 'Industriestraße 10', zip: '54321', city: 'Köln', email: 'einkauf@example.com' })).j;
  const proj = async (name, price, qty) => { const p = (await call('admin', 'POST', 'projects', { name })).j; await call('admin', 'PUT', `projects/${p.id}`, { name, customer_id: cust.id, price_agreed: price, quote_qty: qty }); return p; };
  const docs = [];
  const inv1r = await call('admin', 'POST', `invoices/project/${(await proj('Halter', 1234.56, 3)).id}`, { service_date: '2026-11-20' }); const inv1 = inv1r.j;
  docs.push(inv1, (await call('admin', 'POST', `invoices/${inv1.id}/credit-note`, { amount: 95.2, reason: 'Nachlass' })).j);
  docs.push((await call('admin', 'POST', `invoices/project/${(await proj('Teile', 0.99, 1)).id}`, { service_date: '2026-11-21' })).j);
  let exact = 0, total = 0;
  for (const d of docs) {
    const full = (await call('admin', 'GET', `invoices/${d.id}`)).j;
    const want = { number: full.no, date: full.date, vendor: 'Werkstatt Süd & Co.', total: full.type === 'credit_note' ? -Math.abs(Number(full.total)) : Number(full.total) }; // the receipt reader reads a credit note (381/CreditNote) as negative - it is a refund, not an expense
    for (const [label, p, mime, src] of [...(WITH_FONT ? [['ZUGFeRD-PDF', `invoices/${d.id}/pdf?zugferd=1`, 'application/pdf', 'zugferd']] : []), ['XRechnung UBL',
      `invoices/${d.id}/xml`, 'application/xml', 'xrechnung'], ['CII-XML', `invoices/${d.id}/cii`, 'application/xml', 'xrechnung']]) {
      const file = await call('admin', 'GET', p);
      const rr = await call('admin', 'POST', 'purchase-receipts/parse', file.buf, mime);
      const good = rr.j.source === src && same(rr.j, want) && Object.values(rr.j.confidence).every((c) => c === 'high');
      exact += good ? 1 : 0; total++;
      ok(good, `${full.no} ${label} → exact ${good ? '' : `${show(rr.j)} expected ${JSON.stringify(want)}`}`);
    }
  }
  console.log(`E-invoice exact: ${exact}/${total} (${Math.round((exact / total) * 100)} %)`);
  // Switch
  await call('admin', 'PUT', 'purchase-receipts/parse', { ocr: false });
  const e3 = await call('admin', 'POST', 'purchase-receipts/parse', jpeg, 'image/jpeg');
  ok(e3.j.message === MESSAGES.ocrOff, `OCR off → "${e3.j.message}"`);
  const s2 = await call('admin', 'PUT', 'purchase-receipts/parse', { auto: false, ocr: true });
  ok(s2.j.auto === false && s2.j.ocr === true, 'Switch saved');
  const e4 = await call('admin', 'POST', 'purchase-receipts/parse', WITH_FONT ? ttfPdf(LAYOUTS[1].pages) : jpeg, WITH_FONT ? 'application/pdf' : 'image/jpeg');
  ok(e4.s === 200 && e4.j.off === true && !e4.j.date, 'automatic reading off → no suggestion');
  await call('admin', 'PUT', 'purchase-receipts/parse', { auto: true });
  // Save receipt number; "view only" does not see it
  const pr = (await call('admin', 'POST', 'printers', { name: 'Testdrucker', price: 0 })).j;
  const sv = await call('admin', 'PUT', `purchase-receipts/printer/${pr.id}`, { purchase_date: '2026-02-02', receipt_no: '  DE6ABC12345I\u0007 ', shop: 'Amazon', price: '49,99' });
  ok(sv.s === 200 && sv.j.receipt_no === 'DE6ABC12345I' && sv.j.price === 49.99, `Receipt number saved (${sv.j.receipt_no})`);
  const vw = await call('view', 'GET', `purchase-receipts/printer/${pr.id}`);
  ok(vw.s === 200 && !('receipt_no' in vw.j) && !('shop' in vw.j), '"View only" sees no receipt number');
  // Store an e-invoice (XML) as receipt and download it
  const xml = (await call('admin', 'GET', `invoices/${inv1.id}/xml`)).buf;
  const upx = await call('admin', 'PUT', `purchase-receipts/printer/${pr.id}/file?name=invoice.xml`, xml, 'application/xml');
  ok(upx.s === 200 && upx.j.file.type === 'application/xml', `XRechnung stored as receipt (${upx.s})`);
  const dlx = await call('admin', 'GET', `purchase-receipts/printer/${pr.id}/file`);
  ok(dlx.s === 200 && /application\/xml/.test(dlx.ct) && /attachment/.test(dlx.cd) && dlx.buf.equals(xml), 'Download XRechnung: as attachment, unchanged');
  const noXml = await call('admin', 'PUT', `purchase-receipts/printer/${pr.id}/file?name=x.xml`, Buffer.from('<?xml version="1.0"?><html><script>alert(1)</script></html>'), 'application/xml');
  ok(noXml.s === 415, 'other XML is not accepted as a receipt');
  const big = await call('admin', 'POST', 'purchase-receipts/parse', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(15 * 1024 * 1024 + 10)]), 'application/pdf');
  ok(big.s === 413, `file too large → 413 (${big.s})`);
  ok(!/TypeError|ReferenceError|SyntaxError/.test(S.log()), 'no program errors in the server log');
} catch (e) { ok(false, e.stack); }
finally {
  const S = await serverStart;
  await S.stop(); aiSrv.close();
  if (fails) console.log(S.log().slice(-1500));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* does not matter */ }
  console.log(fails ? `${fails} FEHLER` : 'alles OK');
  process.exit(fails ? 1 : 0);
}
