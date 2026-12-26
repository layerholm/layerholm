// Run 13 (f13b-4, same kind of fault): a CSV cell that is no number skips the line with a reason instead of becoming 0 or 1000 g.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTable, toRecords, toSpools } from '../../layerholm/lib/util/importer.js';

/** Short helper or stand-in for the test. */
const today = () => '2026-12-23';

test('spools: unreadable or negative numbers skip the line, empty and "-" stay empty', () => {
  const map = { manufacturer: 0, material: 1, weight_g: 2, remaining_g: 3, price: 4 };
  const { spools, skipped } = toSpools([
    ['X', 'PLA', 'full', '', ''], ['X', 'PLA', '1000', 'half', ''], ['X', 'PLA', '1000', '', '-5'], ['X', 'PLA', '-', '', ''], ['X', 'PLA', '1 kg', '250g', '12,50 EUR'],
  ], map, { today });
  assert.deepEqual(skipped.map((x) => x.line), [2, 3, 4]);
  assert.match(skipped[0].why, /Rollengewicht.*„full“ ist keine Zahl/);
  assert.match(skipped[2].why, /Preis.*nicht negativ/);
  assert.deepEqual(spools.map((x) => [x.weight_g, x.remaining_g, x.price]), [[1000, null, 0], [1000, 250, 12.5]]);
});

test('costs, printers and prints follow the same rule', () => {
  const cost = toRecords('costs', [['Düse', 'much']], { description: 0, price: 1 }, { today });
  const printer = toRecords('printers', [['P1', '5000 h', '150 W'], ['P2', 'long', '']], { name: 0, lifetime_hours: 1, power_w: 2 }, { today });
  const print = toRecords('prints', [['Halter', '12 Gramm']], { name: 0, grams: 1 }, { today });
  assert.match(cost.skipped[0].why, /Betrag.*keine Zahl/);
  assert.deepEqual(printer.items.map((x) => [x.lifetime_hours, x.power_w]), [[5000, 150]]);
  assert.match(printer.skipped[0].why, /Lebensdauer/);
  assert.equal(print.skipped.length, 1);
});

test('an unreadable date stays empty and is named with line and value, an empty one is still today (all kinds)', () => {
  const spools = toSpools([['X', 'PLA', '31.02.2026'], ['X', 'PLA', 'gestern Abend'], ['X', 'PLA', '01.01.2099'], ['X', 'PLA', ''], ['X', 'PLA', '-'], ['X', 'PLA', '3.1.2026']],
    { manufacturer: 0, material: 1, purchase_date: 2 }, { today });
  assert.deepEqual(spools.spools.map((x) => x.purchase_date), [null, null, null, today(), today(), '2026-01-03']);
  assert.deepEqual(spools.bad_dates.map((x) => [x.line, x.value]), [[2, '31.02.2026'], [3, 'gestern Abend'], [4, '01.01.2099']]);
  const costs = toRecords('costs', [['Düse', '01.02.2026', '30.13.2027'], ['Öl', 'morgen früh', ''], ['Band', '', '']], { description: 0, date: 1, warranty_until: 2 },
    { today });
  assert.deepEqual([costs.items.map((x) => x.date), costs.items[0].warranty_until, costs.bad_dates.map((x) => x.label)],
    [['2026-02-01', today()], null, ['Garantie bis']]);
  assert.deepEqual(costs.skipped.map((x) => [x.line, x.why.split('.')[0]]), [[3, '„morgen früh“ ist kein Datum']]);
  const printers = toRecords('printers', [['P1', 'vor kurzem']], { name: 0, purchase_date: 1 }, { today });
  const prints = toRecords('prints', [['Halter', '99.99.2026']], { name: 0, date: 1 }, { today });
  assert.deepEqual([printers.items[0].purchase_date, printers.bad_dates[0].label], [null, 'Kaufdatum']);
  assert.deepEqual([prints.items.length, prints.skipped[0].line], [0, 2]);
});

test('a file is read as UTF-8, else Windows-1252, with a mark also as UTF-16: umlauts and the euro sign survive', () => {
  const text = 'Hersteller;Material;Lagerort;Preis\r\nMüller;Weiß;Kiste Ä;20 €\r\n';
  const ansi = Buffer.from([...text].map((c) => (c === '€' ? 0x80 : c.charCodeAt(0))));
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text.replaceAll(';', '\t'), 'utf16le')]);
  const bigEndian = Buffer.from(utf16).swap16();
  for (const [name, buf] of Object.entries({ utf8: Buffer.from(text), bom: Buffer.from(`﻿${text}`), ansi, utf16, bigEndian })) {
    assert.deepEqual(readTable(buf, 'a.csv'), [['Hersteller', 'Material', 'Lagerort', 'Preis'], ['Müller', 'Weiß', 'Kiste Ä', '20 €']], name);
  }
});

test('a day still to come counts like an unreadable date: costs and prints skip the row, the other fields stay empty; a warranty may run on', () => {
  /** A fixed today, as the app's time zone would give it. */
  const now = () => '2026-12-25';
  const spools = toSpools([['X', 'PLA', '26.12.2026', '2027-01-01'], ['X', 'PLA', '25.12.2026', '']], { manufacturer: 0, material: 1, purchase_date: 2, opened_at: 3 },
    { today: now });
  assert.deepEqual(spools.spools.map((x) => [x.purchase_date, x.opened_at]), [[null, null], ['2026-12-25', null]]);
  assert.deepEqual(spools.bad_dates.map((x) => [x.line, x.value, x.ahead]), [[2, '26.12.2026', true], [2, '2027-01-01', true]]);
  const costs = toRecords('costs', [['Düse', '26.12.2026', ''], ['Öl', '01.12.2026', '01.12.2028']], { description: 0, date: 1, warranty_until: 2 }, { today: now });
  assert.deepEqual(costs.items.map((x) => x.warranty_until), ['2028-12-01']);
  assert.deepEqual(costs.skipped.map((x) => [x.line, x.why.split('. ')[0]]), [[2, 'Datum 26.12.2026 liegt in der Zukunft']]);
  const prints = toRecords('prints', [['Halter', '2027-03-01']], { name: 0, date: 1 }, { today: now });
  assert.deepEqual([prints.items.length, prints.skipped.length], [0, 1]);
  const printers = toRecords('printers', [['P1', '26.12.2026']], { name: 0, purchase_date: 1 }, { today: now });
  assert.deepEqual([printers.items[0].purchase_date, printers.bad_dates[0].ahead], [null, true]);
});

test('an Excel date with a time of day stays that day, so today in the afternoon is not in the future', () => {
  const r = toSpools([['X', 'PLA', '46381.75']], { manufacturer: 0, material: 1, purchase_date: 2 }, { today: () => '2026-12-25' });
  assert.deepEqual([r.spools[0].purchase_date, r.bad_dates.length], ['2026-12-25', 0]);
});
