// A shop that trickles its page byte by byte must not hold the price check for ever, and an offer for larger quantities is not the price.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import { fetchShopPrice } from '../../layerholm/lib/inventory/prices.js';

/** Stand-in shop on 127.0.0.1; the request of the app is redirected there, DNS answers with a public address. */
async function fakeShop(t, answer) {
  const server = http.createServer(answer);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  t.mock.method(https, 'request', (url, options, cb) => http.request({ host: '127.0.0.1', port: server.address().port, path: url.pathname,
    signal: options.signal, timeout: options.timeout, headers: options.headers }, cb));
}

/** A product page with these offers. @param {object[]} offers */
const page = (offers) => `<html><script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Filament', offers })}</script></html>`;

for (const encoding of ['', 'gzip']) {
  test(`a trickling answer ends at the deadline (${encoding || 'plain'})`, { timeout: 8000 }, async (t) => {
    const timers = [];
    await fakeShop(t, (req, res) => {
      res.writeHead(200, encoding ? { 'Content-Encoding': encoding } : {});
      if (encoding) res.write(Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]));
      timers.push(setInterval(() => res.write(encoding ? Buffer.from([0]) : ' '), 100));
    });
    t.after(() => timers.forEach(clearInterval));
    const real = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, 'timeout', () => real(1000));
    const r = await fetchShopPrice('https://shop.example/produkt');
    assert.ok(r.error, JSON.stringify(r));
  });
}

test('the price for one piece, not the quantity price listed first', async (t) => {
  await fakeShop(t, (req, res) => res.end(page([
    { '@type': 'Offer', price: '17.99', priceCurrency: 'EUR', eligibleQuantity: { '@type': 'QuantitativeValue', minValue: 5 } },
    { '@type': 'Offer', price: '19.99', priceCurrency: 'EUR' },
  ])));
  assert.equal((await fetchShopPrice('https://shop.example/produkt')).price, 19.99);
});
