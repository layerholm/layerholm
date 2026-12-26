// Price query of shop links (money in the shopping list): Shopify, Bambu Store and schema.org pages give price, availability and shipping,
// blocked or unreadable pages give an error instead of a wrong price, and the AI only counts for a price that stands on the page.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { fetchShopPrice, fetchShipping } from '../../layerholm/lib/inventory/prices.js';

/** Pages of the invented shops: path → { status, body, headers }. */
const pages = new Map();
mock.method(dns, 'lookup', async (host) => [{ address: host.endsWith('.home.test') ? '192.168.1.5' : '93.184.216.34', family: 4 }]);
mock.method(https, 'request', (url, options, onResponse) => {
  const request = Object.assign(new EventEmitter(), {
    end: () => setImmediate(() => {
      const page = pages.get(`${url.host}${url.pathname}`) || { status: 404, body: '' };
      onResponse(Object.assign(Readable.from([Buffer.from(page.body)]), { statusCode: page.status || 200, headers: page.headers || {} }));
    }),
    /** Nothing to close in the stand-in. */
    destroy: () => {},
  });
  return request;
});
/** Page with one ld+json block. @param {object} data @param {string} [rest] */
const ld = (data, rest = '') => `<html><head><title>Titel</title></head><body><script type="application/ld+json">${JSON.stringify(data)}</script>${rest}</body></html>`;

test('Shopify: price in euros, chosen variant, availability, GTIN', async () => {
  pages.set('a.test/products/pla.js', { body: JSON.stringify({ title: 'PLA', vendor: 'V', variants: [
    { id: 1, price: 1999, compare_at_price: 2499, available: false, title: 'Rot' },
    { id: 2, price: 2150, available: true, title: 'Blau', barcode: '4006381333931' }] }) });
  const first = await fetchShopPrice('https://a.test/products/pla?variant=1');
  assert.deepEqual([first.price, first.list_price, first.available, first.title], [19.99, 24.99, 0, 'PLA (Rot)']);
  const open = await fetchShopPrice('https://a.test/products/pla');
  assert.deepEqual([open.price, open.available, open.gtin, open.vendor], [21.5, 1, '4006381333931', 'V']);
});

test('Bambu Store: variant by SKU with quantity tiers', async () => {
  const tiers = '{"gradientDiscountPrice":18,"thresholdValue":4},{"gradientDiscountPrice":16,"thresholdValue":8},{"id":"77","price":20}';
  pages.set('eu.store.bambulab.com/x', { body: ld({ '@type': 'ProductGroup', name: 'PLA', hasVariant: [
    { sku: '1', name: 'PLA Rot', offers: { price: '22.99', availability: 'https://schema.org/InStock' } },
    { sku: '2', name: 'PLA Blau', offers: { price: '19.99', availability: 'https://schema.org/OutOfStock' } }] }, `<script>${tiers}</script>`) });
  const r = await fetchShopPrice('https://eu.store.bambulab.com/x?id=2');
  assert.deepEqual([r.price, r.title, r.available, r.vendor], [19.99, 'PLA Blau', 0, 'Bambu Lab']);
  assert.deepEqual(r.tiers, [{ min: 1, price: 19.99 }, { min: 4, price: 17.99 }, { min: 8, price: 15.99 }]);
  pages.set('eu.store.bambulab.com/leer', { body: '<title>Nichts</title>' });
  assert.match((await fetchShopPrice('https://eu.store.bambulab.com/leer')).error, /Preis auf der Seite nicht gefunden/);
});

test('other shops: schema.org data, price meta tag, compressed page', async () => {
  pages.set('b.test/1', { body: ld({ '@type': 'Product', name: 'Spule', brand: { name: 'M' }, offers: [{ price: 12.5, availability: 'InStock' }] }) });
  const a = await fetchShopPrice('https://b.test/1');
  assert.deepEqual([a.price, a.title, a.available, a.vendor], [12.5, 'Spule', 1, 'M']);
  pages.set('b.test/2', { body: gzipSync('<meta property="og:title" content="Teil &amp; Co"><meta property="product:price:amount" content="1.234,50">'),
    headers: { 'content-encoding': 'gzip' } });
  const b = await fetchShopPrice('https://b.test/2');
  assert.deepEqual([b.price, b.title, b.available], [1234.5, 'Teil & Co', null]);
  pages.set('b.test/3', { body: '<title>Ohne Preis</title>' });
  const c = await fetchShopPrice('https://b.test/3');
  assert.deepEqual([c.price, c.title, c.readable], [undefined, 'Ohne Preis', true]);
});

test('no price from: blocked, missing, Amazon, home network, redirect into the home network', async () => {
  pages.set('c.test/403', { status: 403, body: '' });
  assert.match((await fetchShopPrice('https://c.test/403')).error, /blockiert/);
  assert.match((await fetchShopPrice('https://c.test/fehlt')).error, /Fehler 404/);
  assert.equal((await fetchShopPrice('https://www.amazon.de/dp/1')).unsupported, true);
  assert.equal((await fetchShopPrice('kein link')).error, 'Ungültiger Link');
  assert.match((await fetchShopPrice('https://nas.home.test/x')).error, /Heimnetz/);
  pages.set('c.test/weg', { status: 302, body: '', headers: { location: 'https://nas.home.test/x' } });
  assert.match((await fetchShopPrice('https://c.test/weg')).error, /Heimnetz/);
});

test('shipping: amount and free-from threshold, unknown when the page fails', async () => {
  pages.set('d.test/1', { body: '<p>Versandkostenfrei ab 49 €</p><p>kostenlose Lieferung ab 500 €</p><script>{"shippingRate":{"value":"4.90","currency":"EUR"}}</script>' });
  assert.deepEqual(await fetchShipping('https://d.test/1'), { cost: 4.9, free_from: 49 });
  pages.set('d.test/2', { body: '<p>Gratis Versand nach Deutschland</p>' });
  assert.deepEqual(await fetchShipping('https://d.test/2'), { cost: 0, free_from: 0 });
  assert.deepEqual(await fetchShipping('https://d.test/fehlt'), { cost: null, free_from: null });
});

test('AI fallback counts only a price that stands on the page', async () => {
  pages.set('e.test/1', { body: '<h1>Rolle Rot</h1><p>Jetzt 17,90 € inkl. MwSt.</p>' });
  const llm = { provider: 'ollama', url: 'http://127.0.0.1:9', model: 'm', key: '' };
  let answer = 17.9;
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ price: answer, available: true }) } })));
  try {
    const good = await fetchShopPrice('https://e.test/1', { llm });
    assert.deepEqual([good.price, good.via, good.available, good.title], [17.9, 'ki', 1, 'Rolle Rot']);
    answer = 9.99;
    assert.match((await fetchShopPrice('https://e.test/1', { llm })).error, /steht so nicht auf der Seite/);
  } finally { globalThis.fetch = real; }
});
