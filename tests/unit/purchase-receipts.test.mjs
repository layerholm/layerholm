// Purchase receipts: reading, redacting, items and shipping

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { OLD_RECEIPT_TABLE } from '../legacy/german-data.mjs';
import { amountsIn, datesIn, readText } from '../../layerholm/lib/billing/receipt-reader/rules.js';
import { receiptRedact, aiOnHomeNetwork } from '../../layerholm/lib/billing/receipt-redaction.js';
import { shippingShares } from '../../layerholm/lib/inventory/goods-receipt.js';
import { HttpError } from './http-fakes.mjs';

// ---------- purchase receipt assignment ----------
// Unit tests: purchase receipts for several devices – items from text and e-invoice, check inputs, suggestion of the matching
// item (browser script public/purchase-receipt-devices.js in node:vm), takeover of old 1:1 receipts (in-memory database),
// ticket link of the repair (only http/https). Made-up test data only.

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
const { positionsOutText: positionsOutText } = await import('../../layerholm/lib/billing/receipt-reader/positions.js');
const { readEInvoice } = await import('../../layerholm/lib/billing/receipt-reader/e-invoice.js');
const { parseMoney, cleanDevices: cleanDevices, cleanPositions, createPurchaseReceiptData:
  createPurchaseReceiptData } = await import('../../layerholm/lib/billing/purchase-receipt-data.js');
const { setupSchema, migrate } = await import('../../layerholm/lib/db/schema.js');
const { ticketFields: ticketFields } = await import('../../layerholm/lib/core/repair.js');

test('Positionen aus dem Text einer Rechnung (ohne Summen, Steuer, Zahlung)', () => {
  const text = ['Testshop GmbH · Teststraße 1 · 12345 Teststadt', 'Rechnung Nr. RE-77', 'Pos  Artikel                     Menge   Preis',
    '1    Bambu Lab AMS HT            1 x     299,00 €', '2    PLA Basic Schwarz 1 kg      2 x      39,98 €', '3    Versand                          4,99 €',
    'Zwischensumme                              343,97 €', 'MwSt. 19 %                                  54,92 €', 'Gesamtbetrag                               343,97 €',
    'Bezahlt mit PayPal                         343,97 €'].join('\n');
  const p = positionsOutText(text, 343.97);
  assert.deepEqual(p.map((x) => x.amount), [299, 39.98, 4.99]);
  assert.match(p[0].text, /^Bambu Lab AMS HT/);
  assert.ok(!p.some((x) => /summe|mwst|gesamt|paypal/i.test(x.text)));
  assert.deepEqual(positionsOutText('Gesamt 10,00 €\nNetto 8,40 €'), []);
});

test('Shop-Rechnung mit Name und Beträgen in getrennten Zeilen (z. B. Bambu Lab): Betragszeile bekommt den Namen davor', () => {
  const table = ['Bambu Lab H2C Combo', 'SKU: H2C-EU-001', '1 × 1.799,00 € 1.799,00 €', 'AMS HT', 'Variante: Grau', '1 × 119,00 € 119,00 €',
    'Versand 0,00 €', 'Gesamtsumme 1.918,00 €'].join('\n');
  assert.deepEqual(positionsOutText(table, 1918), [{ text: 'Bambu Lab H2C Combo', amount: 1799 }, { text: 'AMS HT', amount: 119 }]);
  const columns = ['Bambu Lab AMS HT', '1', '€119.00', '€119.00', 'Total', '€119.00'].join('\n');
  assert.deepEqual(positionsOutText(columns, 119), [{ text: 'Bambu Lab AMS HT', amount: 119 }], 'Spalten untereinander, Summe ohne Namen');
  assert.deepEqual(positionsOutText('Gesamt\n1 × 50,00 €'), [], 'nach einer Summenzeile kein Name');
  assert.deepEqual(positionsOutText('AMS HT  1  €119.00  €119.00').map((x) => x.text), ['AMS HT'], 'Menge am Ende nicht im Namen');
});

test('Präparierter Beleg mit sehr langen Zeilen hält den Leser nicht auf (Prüflauf 29.11., N1)', () => {
  const evil = [' '.repeat(40000) + 'x', `AMS HT${' '.repeat(40000)}1 × 119,00 €`, '1'.repeat(40000), `${'a '.repeat(30000)}9,99 €`].join('\n').repeat(5);
  const start = Date.now();
  positionsOutText(evil, 1000);
  positionsOutText('Artikel 1,00 €\n'.repeat(20000));
  assert.ok(Date.now() - start < 1500, `zu langsam: ${Date.now() - start} ms`);
  assert.deepEqual(positionsOutText(`AMS HT${' '.repeat(5000)}119,00 €`), [{ text: 'AMS HT', amount: 119 }], 'Leerraum zusammengezogen');
});

test('Positionen aus einer CII-E-Rechnung: Name und Bruttobetrag je Zeile', () => {
  /**
   * An invoice line in CII format (19 % VAT).
   * @param {string} name designation
   * @param {string} net net amount
   * @returns {string} XML
   */
  const line = (name, net) => `<ram:IncludedSupplyChainTradeLineItem><ram:SpecifiedTradeProduct><ram:Name>${name}</ram:Name></ram:SpecifiedTradeProduct>
    <ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>19</ram:RateApplicablePercent></ram:ApplicableTradeTax>
    <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${net}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
    </ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`;
  const xml = `<?xml version="1.0"?><rsm:CrossIndustryInvoice xmlns:rsm="x" xmlns:ram="y"><rsm:ExchangedDocument><ram:ID>R-1</ram:ID>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261101</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
    <rsm:SupplyChainTradeTransaction>${line('H2C Combo', '1300.00')}${line('AMS HT', '250.00')}<ram:ApplicableHeaderTradeSettlement>
    <ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:GrandTotalAmount>1844.50</ram:GrandTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;
  const e = readEInvoice(xml);
  assert.equal(e.total, 1844.5);
  assert.deepEqual(e.positions, [{ text: 'H2C Combo', amount: 1547 }, { text: 'AMS HT', amount: 297.5 }]);
});

test('Beträge und Geräte-Zuordnung prüfen', () => {
  assert.equal(parseMoney('1.299,00 €', HttpError), 1299);
  assert.equal(parseMoney('349', HttpError), 349);
  assert.equal(parseMoney('', HttpError), null);
  assert.throws(() => parseMoney('-1', HttpError), /Zahl/);
  const g = cleanDevices([{ kind: 'printer', id: 1, amount: '1200' }, { kind: 'ams', id: '2', included: true, amount: '99' }, { kind: 'ams', id: 3, position: 1 }], 2, HttpError);
  assert.deepEqual(g.map((x) => [x.amount, x.included, x.position]), [[1200, false, null], [0, true, null], [null, false, 1]]);
  assert.throws(() => cleanDevices([], 0, HttpError), /Mindestens ein Gerät/);
  assert.throws(() => cleanDevices([{ kind: 'printer', id: 1 }, { kind: 'printer', id: 1 }], 0, HttpError), /doppelt/);
  assert.throws(() => cleanDevices([{ kind: 'spools', id: 1 }], 0, HttpError), /Unbekanntes Gerät/);
  assert.equal(cleanDevices([{ kind: 'ams', id: 1, position: 5 }], 2, HttpError)[0].position, null); // position outside the list
  assert.deepEqual(cleanPositions([{ text: ' AMS\u0000 HT ', amount: '355.81' }, { text: '', amount: 1 }, { text: 'x', amount: 'abc' }]), [{ text: 'AMS HT', amount: 355.81 }]);
});

test('Vorschlag im Browser: Position, deren Text zum Gerät passt', () => {
  const ctx = vm.createContext({ esc: String });
  vm.runInContext(fs.readFileSync(path.join(APP, 'public', 'purchase-receipt-devices.js'), 'utf8'), ctx);
  const match = ctx.receiptDeviceMatchPosition;
  const pos = [{ text: 'Bambu Lab H2C Combo', amount: 1549 }, { text: 'PLA Basic Schwarz', amount: 19.99 }, { text: 'Bambu Lab AMS HT', amount: 299 },
    { text: 'AMS 2 Pro', amount: 349 }];
  assert.equal(match({ name: 'AMS Hochtemp', type: 'AMS HT' }, pos), 2);
  assert.equal(match({ name: 'AMS links', type: 'AMS 2 Pro' }, pos), 3);
  assert.equal(match({ name: 'Werkstatt', type: 'H2C' }, pos), 0);
  assert.equal(match({ name: 'AMS links', type: 'AMS 2 Pro' }, pos, new Set([3])), 2); // already taken → next best one with "AMS"
  assert.equal(match({ name: 'Drucker 2', type: null }, pos), null);                  // only digits/filler words → no suggestion
  assert.equal(match({ name: 'X1C', type: 'X1 Carbon' }, pos), null);
});

/**
 * Database with the old 1:1 table 'kaufbelege' (two printers, one AMS with a receipt), migrated twice.
 * @returns {DatabaseSync}
 */
function oldReceiptsMigrated() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.prepare("INSERT INTO printers (id, name) VALUES (1, 'P1S')").run();
  db.exec('DROP TABLE purchase_receipt_devices; DROP TABLE purchase_receipt_docs;');
  db.exec(`CREATE TABLE ${OLD_RECEIPT_TABLE} (kind TEXT NOT NULL, ref_id INTEGER NOT NULL, shop TEXT, price REAL, purchase_date TEXT, warranty_months INTEGER,
    file TEXT, file_name TEXT, file_type TEXT, file_size INTEGER, updated_at TEXT, PRIMARY KEY (kind, ref_id))`); // old table without receipt_no
  db.prepare("UPDATE printers SET price = 999, purchase_date = '2025-01-02' WHERE id = 1").run();
  db.prepare("INSERT INTO printers (id, name, price) VALUES (2, 'Second', 0)").run();
  db.prepare("INSERT INTO ams_units (id, name, type, slots, sort, printer_id) VALUES (5, 'AMS A', 'AMS 2 Pro', 4, 1, 1), (6, 'AMS B', 'AMS HT', 1, 2, 2)").run();
  db.prepare(`INSERT INTO ${OLD_RECEIPT_TABLE} (kind, ref_id, shop, warranty_months) VALUES ('printer', 1, 'Shop', 36), ('printer', 2, 'Shop 2', NULL)`).run();
  db.prepare(`INSERT INTO ${OLD_RECEIPT_TABLE} (kind, ref_id, shop, price, purchase_date) VALUES ('ams', 5, 'Shop', 300, '2025-02-03')`).run();
  migrate(db);
  migrate(db); // twice: nothing duplicated
  return db;
}

test('Übernahme alter 1:1-Belege', () => {
  const db = oldReceiptsMigrated();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM purchase_receipt_docs').get().n, 3);
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name = '${OLD_RECEIPT_TABLE}'`).get().n, 0, 'alte Tabelle nach der Übernahme gelöscht');
  const k = createPurchaseReceiptData({ db, HttpError, today: () => '2026-11-28' });
  const p1 = k.info('printer', 1), p2 = k.info('printer', 2), a5 = k.info('ams', 5);
  assert.deepEqual([p1.price, p1.total, p1.purchase_date, p1.warranty_until, p1.shop], [999, 999, '2025-01-02', '2028-01-02', 'Shop']);
  assert.deepEqual([p2.price, p2.total], [null, null]);
  assert.deepEqual([a5.price, a5.purchase_date], [300, '2025-02-03']);
});

test('übernommene Belege: keine doppelten Kosten beim Umhängen', () => {
  const db = oldReceiptsMigrated();
  const k = createPurchaseReceiptData({ db, HttpError, today: () => '2026-11-28' });
  const p1 = k.info('printer', 1), p2 = k.info('printer', 2), a5 = k.info('ams', 5);
  // AMS onto the receipt of the printer (included in delivery), the AMS's own receipt is not left empty in the process → 409
  assert.throws(() => k.saveDoc(p1.receipt_id, { devices: [{ kind: 'printer', id: 1, amount: '999' }, { kind: 'ams', id: 5, included: true }] }), /einzige Gerät/);
  k.deleteDoc(a5.receipt_id);
  const d = k.saveDoc(p1.receipt_id, { shop: 'Shop', warranty_months: 36, devices: [{ kind: 'printer', id: 1, amount: '999' }, { kind: 'ams', id: 5, included: true }] });
  assert.equal(d.devices.length, 2);
  assert.equal(k.info('ams', 5).warranty_until, '2028-01-02');
  // reassign printer 1 to a new receipt: printers.price = new amount, not additionally
  k.saveDoc(null, { devices: [{ kind: 'printer', id: 1, amount: '700' }] });
  assert.equal(db.prepare('SELECT price FROM printers WHERE id = 1').get().price, 700);
  assert.deepEqual(k.docView(p1.receipt_id).devices.map((g) => g.kind), ['ams']);
  // detach printer from the receipt → no purchase price any more
  k.saveDoc(p2.receipt_id, { devices: [{ kind: 'printer', id: 2, amount: '450' }] });
  assert.equal(db.prepare('SELECT price FROM printers WHERE id = 2').get().price, 450);
  k.saveDoc(p2.receipt_id, { devices: [{ kind: 'ams', id: 6, amount: '10' }] });
  assert.equal(db.prepare('SELECT price FROM printers WHERE id = 2').get().price, 0);
});

test('Ticket-Link der Reparatur: nur http/https', () => {
  assert.deepEqual(ticketFields({ ticket_no: ' A-1\u0007 ', ticket_url: 'https://support.example.test/t/1' }, HttpError),
    { ticket_no: 'A-1', ticket_url: 'https://support.example.test/t/1' });
  assert.deepEqual(ticketFields({ ticket_url: '' }, HttpError), { ticket_url: null });
  assert.deepEqual(ticketFields({}, HttpError), {});
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'mailto:a@example.test', '//example.test', 'nur text']) {
    assert.throws(() => ticketFields({ ticket_url: bad }, HttpError), /http/, bad);
  }
});

// ---------- receipt reader rules ----------
// Unit tests: rules of the receipt reader (lib/billing/receipt-reader/rules.js) – amounts, total, date formats.
// Usage: node --test tests/unit/

const NOW = Date.UTC(2026, 10, 25);   // fixed "today" (25.11.2026) – dates more than 60 days after it count as implausible
const isos = (line, english = false) => datesIn(line, english, NOW).map((d) => d.iso);

test('Amounts: thousands separators', () => {
  assert.deepEqual(amountsIn('Summe 1 234,56 €'), [1234.56]);    // space
  assert.deepEqual(amountsIn('Summe 1 234,56 €'), [1234.56]); // non-breaking space
  assert.deepEqual(amountsIn('Total CHF 1’234.50'), [1234.5]);   // Swiss apostrophe
  assert.deepEqual(amountsIn("Total CHF 1'234.50"), [1234.5]);
  assert.deepEqual(amountsIn('1.234,56 EUR'), [1234.56]);
  assert.deepEqual(amountsIn('USD 1,234.56'), [1234.56]);
});

test('Amounts: "12,-" form, cents required, zero', () => {
  assert.deepEqual(amountsIn('Preis 12,- €'), [12]);             // ,- = ,00
  assert.deepEqual(amountsIn('Preis 12,– €'), [12]);             // en dash
  assert.deepEqual(amountsIn('3 x 12,50'), [12.5]);              // a quantity without decimals is not an amount
  assert.deepEqual(amountsIn('Gesamt 0,00 €'), []);              // 0 does not count
  assert.deepEqual(amountsIn('Netto 100,00 MwSt 19,00 Brutto 119,00'), [100, 19, 119]);
});

test('Total: the amount-due line before the gross sum line', () => {
  const text = ['Muster GmbH', 'Rechnung Nr. RE-2026-0042', 'Rechnungsdatum: 14.02.2026', 'Summe netto 100,00 €', 'MwSt 19 % 19,00 €',
    'Summe brutto 119,00 €', 'Gutschein 10,00 €', 'Zu zahlen 109,00 €'].join('\n');
  const r = readText(text, NOW);
  assert.equal(r.total, 109);   // the amount-due line (110 points) beats the gross sum line (100)
  assert.equal(r.confidence.total, 'high');
  assert.equal(r.date, '2026-02-14');
});

test('Total: special forms', () => {
  assert.equal(readText('Gesamtbetrag 12,- €', NOW).total, 12);
  assert.equal(readText('Rechnungsbetrag 1 234,56 €', NOW).total, 1234.56);
  assert.equal(readText('Summe brutto 1.234,56 €\nGesamt inkl. MwSt. 1.234,56 €', NOW).total, 1234.56);
  // only net and tax: no line qualifies as total
  assert.equal(readText('Summe netto 100,00 €\nMwSt 19,00 €', NOW).total, null);
});

test('Date: numeric formats', () => {
  assert.deepEqual(isos('Rechnungsdatum: 14.02.2026'), ['2026-02-14']);
  assert.deepEqual(isos('Datum 1.2.26'), ['2026-02-01']);        // two-digit year → 20xx
  assert.deepEqual(isos('2026-02-14'), ['2026-02-14']);          // ISO
  assert.deepEqual(isos('14-02-2026'), ['2026-02-14']);          // hyphen = day-month
  assert.deepEqual(isos('03/04/2026'), ['2026-04-03']);          // German receipt: day/month
  assert.deepEqual(isos('03/04/2026', true), ['2026-03-04']);    // English receipt: month/day
  assert.deepEqual(isos('02/14/2026'), ['2026-02-14']);          // 14 > 12 → clearly month/day
});

test('Date: month names', () => {
  assert.deepEqual(isos('14. Februar 2026'), ['2026-02-14']);
  assert.deepEqual(isos('3. März 2026'), ['2026-03-03']);
  assert.deepEqual(isos('5 Sept 2026'), ['2026-09-05']);         // abbreviation up to 4 letters
  assert.deepEqual(isos('March 5th, 2026', true), ['2026-03-05']);
  assert.deepEqual(isos('Marke 2026'), []);                       // a word that merely starts like a month name is not a month
});

test('Date: impossible and too distant dates', () => {
  assert.deepEqual(isos('31.02.2026'), []);                       // does not exist
  assert.deepEqual(isos('01.03.2027'), []);                       // more than 60 days after "today"
  assert.deepEqual(isos('01.01.1999'), []);                       // before 2000
});

test('Date: delivery date does not count as purchase date', () => {
  const r = readText('Lieferdatum: 20.02.2026\nRechnungsdatum: 14.02.2026\nGesamtbetrag 10,00 €', NOW);
  assert.equal(r.date, '2026-02-14');
});

test('Credit note as text (PDF/photo): amount negative and marked as credit note', () => {
  const r = readText('Filament-Shop GmbH\nGutschrift Nr. G-2026-17\nDatum: 20.11.2026\nGesamtbetrag 25,00 €', NOW);
  assert.equal(r.total, -25);
  assert.equal(r.credit, true);
  const en = readText('Example Ltd\nCredit Note\nTotal 12.50 EUR', NOW);
  assert.equal(en.credit, true);
  assert.ok(en.total === null || en.total < 0);
});

test('normal invoice with a credit note line stays an expense', () => {
  const r = readText('Rechnung 2026-5\nGutschrift aus Vorbestellung -5,00 €\nGesamtbetrag 20,00 €', NOW);
  assert.equal(r.total, 20);
  assert.equal(r.credit, undefined);
});

// ---------- receipt redact ----------
// Unit tests: redact a purchase receipt before sending it to a cloud AI (lib/billing/receipt-redaction.js, review run 8 K8-01) and detect
// whether the AI runs on the home network. Usage: node --test tests/unit/

test('personal data removed, receipt content stays', () => {
  const receipt = 'Filamentshop GmbH\nRechnungsadresse:\nKlara Belegspur\nMusterstraße 12a\n12345 Musterstadt\n\nTel. 0171 2345678\n'
    + 'E-Mail: klara.belegspur@example.org\nIBAN DE89 3704 0044 0532 0130 00\nRechnung Nr. R-2026-17 vom 01.12.2026\nPLA Basic Rot 1 kg 19,99 €\nGesamt 24,98 €\n';
  const s = receiptRedact(receipt);
  assert.ok(!/Klara|Belegspur|Musterstraße|Musterstadt|2345678|DE89/.test(s), s);
  assert.match(s, /\[E-Mail\]@example\.org/, 'shop domain stays recognizable');
  assert.match(s, /R-2026-17/); assert.match(s, /PLA Basic Rot/); assert.match(s, /24,98/);
  const t = performance.now();
  receiptRedact(`${'A-a'.repeat(30000)} str. 1\n`.repeat(20));
  assert.ok(performance.now() - t < 500, 'long lines stay fast');
});

test('AI on the home network: Ollama, LM Studio on a private address – cloud providers not', () => {
  assert.equal(aiOnHomeNetwork({ provider: 'ollama' }), true);
  assert.equal(aiOnHomeNetwork({ provider: 'openai', url: 'http://192.168.178.40:1234/v1' }), true);
  assert.equal(aiOnHomeNetwork({ provider: 'openai', url: 'http://localhost:1234/v1' }), true);
  assert.equal(aiOnHomeNetwork({ provider: 'openai', url: 'https://api.openai.com/v1' }), false);
  assert.equal(aiOnHomeNetwork({ provider: 'anthropic' }), false);
});

// ---------- shipping distribute ----------
// Unit tests: distribute shipping in goods receipt over the pieces (lib/inventory/goods-receipt.js shippingShares). Call: node --test tests/unit/
// Background: before, the last piece got the remainder – with 5 × 10.00 € and 0.03 € shipping −1 cent.

const sum = (a) => a.reduce((s, x) => s + x, 0);

test('5 × 10,00 € und 3 Cent Versand: nie negativ, Summe genau', () => {
  const s = shippingShares([1000, 1000, 1000, 1000, 1000], 3);
  assert.deepEqual(s, [1, 1, 1, 0, 0]);
  assert.equal(sum(s), 3);
});

test('mit Gratisstück am Ende: das Gratisstück bekommt nichts', () => {
  const s = shippingShares([1000, 1000, 1000, 1000, 0], 3);
  assert.equal(s[4], 0);
  assert.ok(s.every((x) => x >= 0));
  assert.equal(sum(s), 3);
});

test('nach Preis anteilig, Rest nach größtem Rest', () => {
  // 4.99 € on 20 € + 10 €: exactly 332.67 and 166.33 cents → 333 and 166
  assert.deepEqual(shippingShares([2000, 1000], 499), [333, 166]);
});

test('ohne Preise gleichmäßig', () => {
  const s = shippingShares([0, 0, 0], 100);
  assert.deepEqual(s, [34, 33, 33]);
});

// Check run 10 pass 3 (f3d3-10): the order of the cent remainders was not pinned down
test('der größte Rest gewinnt, auch wenn er hinten steht', () => {
  // 1 cent on 10 € and 20 €: 0.33 and 0.67 → the cent goes to the second piece
  assert.deepEqual(shippingShares([1000, 2000], 1), [0, 1]);
  // 2 cents on 1 : 1 : 3 (exactly 0.4 / 0.4 / 1.2): rounded down 0, 0, 1; the remaining cent goes to the first of the equal largest remainders
  assert.deepEqual(shippingShares([1000, 1000, 3000], 2), [1, 0, 1]);
});

test('gleiche Reste: die ersten Stücke bekommen den Cent, nicht die letzten', () => {
  assert.deepEqual(shippingShares([500, 500, 500, 500], 2), [1, 1, 0, 0]);
  assert.deepEqual(shippingShares([0, 0, 0, 0], 3), [1, 1, 1, 0]);
});

test('Gegenprobe: ohne Rest ändert sich nichts, Summe stimmt immer', () => {
  assert.deepEqual(shippingShares([1000, 1000], 4), [2, 2]);
  for (const [w, v] of [[[1, 2, 3, 4, 5], 17], [[7, 7, 7], 100], [[0, 5, 0], 1]]) assert.equal(sum(shippingShares(w, v)), v);
});
