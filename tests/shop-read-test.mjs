// Reading shop export files (lib/util/shop-values.js, shop-read.js) with invented files: amounts, days, states, broken and hostile files.
import './offline.mjs';
import { ok, APP_URL } from './helpers.mjs';
import { SHOPIFY, EBAY_DE, ETSY_ITEMS, ETSY_ORDERS, OTHER } from './shop-orders-files.mjs';

const { readAmount, readDay, currenciesOf } = await import(`${APP_URL}/lib/util/shop-values.js`);
const { shopTable, readOrders, mergeEtsy } = await import(`${APP_URL}/lib/util/shop-read.js`);
/** Orders of a file text. */
const read = (/** @type {string|Buffer} */ text, opts) => readOrders(shopTable(Buffer.from(text), 'x.csv'), opts);
/** The order with this number. */
const by = (/** @type {any} */ r, /** @type {string} */ no) => r.orders.find((o) => o.no === no);

for (const [text, want] of [['12.50', 12.5], ['12,50', 12.5], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['€ 3', 3], ['EUR 7,50', 7.5],
  ['1.234.567', 1234567], ['0,125', 0.13], ['', null], ['-2,00', -2]]) ok(readAmount(text, '') === want, `amount "${text}" → ${want}`);
ok(readAmount('1.234', '') === undefined && readAmount('1,234', '') === undefined, '"1.234" alone is unclear');
ok(readAmount('1.234', ',') === 1234 && readAmount('1.234', '.') === 1.23, 'with a known separator it is read');
for (const bad of ['abc', '12abc', '1,2,3.4,5', '=1+1', '9999999999']) ok(Number.isNaN(readAmount(bad, ',')), `amount "${bad}" is refused`);
for (const [text, want] of [['2026-03-05 23:30:00 +0000', '2026-03-06'], ['05-Mär-26', '2026-03-05'], ['07-Okt-26', '2026-10-07'],
  ['Mar-05-26', '2026-03-05'], ['03/15/26', '2026-03-15'], ['5.3.2026', '2026-03-05'], ['31.02.2026', ''], ['soon', '']]) {
  ok(readDay(text, 'mdy') === want, `day "${text}" → "${want}" (got "${readDay(text, 'mdy')}")`);
}
ok(currenciesOf([], ['EUR 4,00', '€2']).join() === 'EUR' && currenciesOf(['USD', 'USD'], []).join() === 'USD', 'currency from column or sign');

const shop = read(SHOPIFY), one = by(shop, '#1001');
ok(shop.format === 'shopify' && shop.orders.length === 3, 'Shopify: three orders from four lines');
ok(one.items.length === 2 && one.count === 3 && one.total === 29.9 && one.revenue === 29.9 && one.shipping === 4.9, 'order with two lines: one order');
ok(one.date === '2026-03-06' && one.paid && !one.flags.length && one.country === 'DE', 'day in the app time zone, paid');
ok(by(shop, '#1002').flags.join() === 'unpaid' && by(shop, '#1002').total === 1234.5 && by(shop, '#1002').items[0].title === 'Figur, groß', 'pending = unpaid');
ok(['cancelled', 'refunded'].every((f) => by(shop, '#1003').flags.includes(f)) && !by(shop, '#1003').paid, 'cancelled and refunded are marked');

const ebay = read(EBAY_DE), a = by(ebay, '11-11111-11111'), b = by(ebay, '12-22222-22222');
ok(ebay.format === 'ebay-de' && ebay.orders.length === 2, `eBay: blank first line and trailing summary do no harm (${ebay.orders.length})`);
ok(a.total === 9.5 && a.revenue === 9.5 && a.shipping === 2 && a.items[0].variant === 'Farbe:Blau' && a.shipped && a.paid, 'eBay: amounts and state');
ok(b.flags.join() === 'unpaid' && b.tax === 2.5 && b.revenue === 15 && b.date === '2026-10-07', 'eBay: kept tax is not revenue, no payment day = unpaid');
ok(ebay.currencies.join() === 'EUR', 'eBay: currency from the amounts');

const items = read(ETSY_ITEMS), orders = read(ETSY_ORDERS), s = items.orders[0];
ok(s.items.length === 2 && s.total === 31 && s.shipping === 5 && s.revenue === 31 && s.date === '2026-03-15', 'Etsy items: shipping once, without sales tax');
ok(orders.orders[0].total === 35 && orders.orders[0].revenue === 31 && orders.orders[0].count === 3 && !orders.orders[0].flags.length, 'Etsy orders file');
const [both] = mergeEtsy(items.orders, orders.orders);
ok(both.items.length === 2 && both.total === 35 && both.revenue === 31 && both.items[1].key === 'HOOK', 'both Etsy files: articles and money together');

ok(read(OTHER) === null, 'unknown file: asks for the columns');
const mapping = { no: 0, date: 1, item: 2, qty: 3, unit: 4, total: 5, name: 6 };
ok(read(OTHER, { mapping }).unclear, 'other file: "1.234" is asked, not guessed');
const own = read(OTHER, { mapping, decimal: ',' }).orders[0];
ok(!own.paid, 'other file without status: not taken as paid');
ok(own.total === 1234 && own.date === '2026-03-02' && own.buyer.name === 'Toni Test', 'other file with answers');
ok(read(Buffer.from(OTHER.replace('Ring', 'Öse'), 'latin1'), { mapping, decimal: ',' }).orders[0].items[0].title === 'Öse', 'Windows-1252 is read');

/** The message of a refused file. */
const refused = (/** @type {string|Buffer} */ text) => { try { read(text); return ''; } catch (e) { return e.message; } };
ok(/abgeschnitten/.test(refused(SHOPIFY.slice(0, SHOPIFY.indexOf('groß') + 2))), 'cut inside quotation marks is refused');
const cut = read(SHOPIFY.slice(0, SHOPIFY.indexOf('#1003') + 30));
ok(by(cut, '#1003').flags.includes('broken'), 'a cut last line is marked');
for (const [bad, what] of [['', 'empty'], ['%PDF-1.4 x', 'PDF'], ['<!DOCTYPE html>', 'web page'], ['Name,Lineitem name,Lineitem quantity\n', 'header only'],
  [Buffer.from([0x50, 0x4b, 3, 4, 0, 0]), 'broken zip'], [`Name,Lineitem name,Lineitem quantity\n${'#1,a,1\n'.repeat(5001)}`, 'too many lines'],
  ['Name,Lineitem name,Lineitem quantity\n,a,1\n', 'no order number']]) ok(refused(bad) !== '', `${what} is refused`);
const huge = read(`Name,Lineitem name,Lineitem quantity,Total\n#1,${'x'.repeat(100000)},999999999,1\n`).orders[0];
ok(huge.items[0].title.length === 500 && huge.items[0].qty === 1 && /Menge/.test(huge.warnings.join()), 'huge field is cut, absurd quantity is not taken');
