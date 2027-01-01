// Purchase prices with and without VAT: the one calculation, worked out by hand, on the server and in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { atUsedPrice, detectVat, grossOf, netOf, priceParts, usedPrice } from '../../layerholm/lib/inventory/vat-price.js';
import { addShippingNet, asTyped, joinShipping, paidAndNet, shippingColumns } from '../../layerholm/lib/inventory/receipt-vat.js';
import { pieceCents, shippingShares } from '../../layerholm/lib/inventory/goods-receipt.js';

const config = { on: true, pct: 19 };

test('19 %, 7 %, 0 % and one cent', () => {
  assert.equal(grossOf(10, 19), 11.9);
  assert.equal(netOf(11.9, 19), 10);
  assert.equal(netOf(19.99, 19), 16.8); // 19.99 / 1.19 = 16.798…
  assert.equal(grossOf(16.8, 19), 19.99); // 19.992
  assert.equal(netOf(10.7, 7), 10);
  assert.equal(grossOf(9.35, 7), 10); // 10.0045
  assert.equal(grossOf(5, 0), 5);
  assert.equal(netOf(0.01, 19), 0.01); // 0.0084 rounds up
  assert.equal(grossOf(0.01, 19), 0.01); // 0.0119
  assert.equal(grossOf(1.5, 7), 1.61); // 1.605: half a cent goes up, not down by float
  assert.equal(netOf(-11.9, 19), -10); // a credit
  assert.equal(grossOf(0.01234, 19, 5), 0.01468); // unit prices of small parts keep fractions of a cent
});

test('what a typed amount means', () => {
  assert.deepEqual(priceParts(10, 'net', 19), { price: 11.9, price_net: 10, vat_mode: 'net', vat_pct: 19 });
  assert.deepEqual(priceParts(11.9, 'gross', 19), { price: 11.9, price_net: 10, vat_mode: 'gross', vat_pct: 19 });
  assert.deepEqual(priceParts(11.9, null, 19), { price: 11.9, price_net: null, vat_mode: null, vat_pct: null });
  assert.equal(priceParts(null, 'net', 19).vat_mode, null); // no price, nothing to say
});

test('the calculation takes the chosen amount, an entry that says nothing stays', () => {
  const row = { price: 23.8, price_net: 20, vat_mode: 'gross', vat_pct: 19 };
  assert.equal(usedPrice(row, false), 23.8);
  assert.equal(usedPrice(row, true), 20);
  assert.equal(usedPrice({ price: 23.8, vat_mode: null }, true), 23.8);
  assert.equal(usedPrice({ price: 23.8, vat_mode: 'gross', vat_pct: 19, price_net: null }, true), 20);
  assert.equal(atUsedPrice(row, true).price, 20);
});

test('three rolls typed without VAT add up to the line', () => {
  // 3 × 10.00 net = 30.00 net, 35.70 paid
  const { total, net } = paidAndNet(30, { mode: 'net', pct: 19 });
  assert.deepEqual([total, net], [35.7, 30]);
  assert.deepEqual(pieceCents('spool', 3, 3570), [1190, 1190, 1190]);
  // a line of 3 for 10.00 net: 11.90 paid, both split to the cent with the rest on the last ones
  assert.deepEqual(pieceCents('spool', 3, 1000), [333, 333, 334]);
  assert.deepEqual(pieceCents('spool', 3, 1190), [396, 397, 397]);
});

test('a discount line and its share of the shipping', () => {
  // two rolls 16.00 net after discount, 8.00 net; shipping 4.90 net = 5.83 paid
  const ship = shippingColumns(4.9, { mode: 'net', pct: 19 });
  assert.deepEqual([ship.shipping, ship.shipping_net], [5.83, 4.9]);
  const units = [{ rec: { price: 19.04, price_net: 16, vat_mode: 'net', vat_pct: 19 } }, { rec: { price: 9.52, price_net: 8, vat_mode: 'net', vat_pct: 19 } }];
  const shares = shippingShares([1904, 952], 583);
  const netShares = shippingShares([1904, 952], 490);
  assert.deepEqual(shares, [389, 194]);
  assert.deepEqual(netShares, [327, 163]);
  addShippingNet(units, shares, netShares);
  assert.deepEqual(units.map((u) => u.rec.price_net), [19.27, 9.63]);
});

test('an amount goes back without VAT only when that gives the paid cent again', () => {
  assert.deepEqual(asTyped(config, 11.9, { mode: 'net', pct: 19, net: 10 }), { typed: 10, mode: 'net', pct: 19 });
  assert.deepEqual(asTyped(config, 18.11, { mode: 'net', pct: 19, net: 15.23 }), { typed: 18.11, mode: 'gross', pct: 19 }); // 15.23 gives 18.12
  assert.deepEqual(asTyped({ on: false }, 11.9, { mode: 'net', pct: 19, net: 10 }), { typed: 11.9, mode: null, pct: null });
});

test('shipping typed two ways adds up as paid', () => {
  assert.deepEqual(joinShipping(config, { amount: 2, mode: 'net', pct: 19 }, { amount: 3, mode: 'net', pct: 19 }), { amount: 5, mode: 'net', pct: 19 });
  assert.deepEqual(joinShipping(config, { amount: 2, mode: 'net', pct: 19 }, { amount: 3, mode: 'gross', pct: 19 }), { amount: 5.38, mode: 'gross', pct: 19 });
});

test('the browser calculates like the server', () => {
  const state = { settings: {} };
  const ctx = vm.createContext({ state, document: { addEventListener: Function.prototype }, feat: () => true });
  vm.runInContext(fs.readFileSync(new URL('../../layerholm/public/vat.js', import.meta.url), 'utf8') + '\n;globalThis.out = { vatGrossOf, vatNetOf };', ctx);
  for (const pct of [19, 7, 0, 16.5]) {
    for (let cents = -500; cents <= 3000; cents += 7) {
      const x = cents / 100;
      assert.equal(ctx.out.vatGrossOf(x, pct), grossOf(x, pct), `${x} + ${pct}`);
      assert.equal(ctx.out.vatNetOf(x, pct), netOf(x, pct), `${x} - ${pct}`);
    }
  }
});

test('what a receipt says about its prices', () => {
  assert.deepEqual(detectVat('Summe 10,00 € zzgl. 19 % MwSt.'), { mode: 'net', pct: 19 });
  assert.deepEqual(detectVat('Gesamt 11,90 € inkl. MwSt. (19 %)'), { mode: 'gross', pct: 19 });
  assert.deepEqual(detectVat('Preise inkl. 7 % MwSt.'), { mode: 'gross', pct: 7 });
  assert.equal(detectVat('Gesamt 11,90 €'), null, 'says nothing');
  assert.equal(detectVat('Netto-Betrag 10,00 €, Preis inkl. MwSt. 11,90 €'), null, 'says both');
});
