// A wrong price is never taken over silently: other variants, other currencies, price ranges, related products, redirects and
// ambiguous number writing give an error instead of an amount. Invented shops only (dns and https are stand-ins).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import https from 'node:https';
import { requestStub } from '../shop-stub.mjs';
import { fetchShopPrice } from '../../layerholm/lib/inventory/prices.js';

/** Pages of the invented shops: host + path → { status, body, headers, timeout }. */
const pages = new Map();
mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
mock.method(https, 'request', requestStub((url) => pages.get(`${url.host}${url.pathname}`)));
/** Page with one ld+json block. @param {object} data @param {string} [rest] */
const ld = (data, rest = '') => ({ body: `<html><head><title>T</title></head><body><script type="application/ld+json">${JSON.stringify(data)}</script>${rest}</body></html>` });
/** Product with offers. @param {object|object[]} offers @param {object} [more] */
const product = (offers, more = {}) => ({ '@type': 'Product', name: 'Acme PLA', offers, ...more });
/** Query a page of the invented shops. @param {string} address host and path */
const ask = (address) => fetchShopPrice(`https://${address}`);
/** Assert: no price, the error matches. @param {string} address @param {RegExp} error */
const noPrice = async (address, error) => {
  const r = await ask(address);
  assert.equal(r.price, undefined, address);
  assert.match(r.error, error, address);
};

test('Shopify: a variant that is gone gives no price of another one', async () => {
  pages.set('v.test/products/pla.js', { body: JSON.stringify({ title: 'PLA', variants: [{ id: 1, price: 1500, available: true, title: '250 g' }] }) });
  assert.equal((await ask('v.test/products/pla?variant=1')).price, 15);
  await noPrice('v.test/products/pla?variant=2', /Variante gibt es im Shop nicht mehr/);
});

test('Shopify: the currency of the shop must be euro', async () => {
  const product1 = { body: JSON.stringify({ title: 'PLA', variants: [{ id: 1, price: 2500, available: true, title: 'Default Title' }] }) };
  for (const [host, path, cart] of [['usd.test', '/products/pla', '/cart.js'], ['chf.test', '/en-ch/products/pla', '/en-ch/cart.js']]) {
    pages.set(`${host}${path}.js`, product1);
    pages.set(`${host}${cart}`, { body: JSON.stringify({ currency: host === 'usd.test' ? 'USD' : 'CHF' }) });
    await noPrice(`${host}${path}`, host === 'usd.test' ? /in USD, nicht in Euro/ : /in CHF, nicht in Euro/);
  }
  pages.set('eur.test/products/pla.js', product1);
  pages.set('eur.test/cart.js', { body: '{"currency":"EUR"}' });
  assert.equal((await ask('eur.test/products/pla')).price, 25);
});

test('page data and meta data in another currency give no price', async () => {
  pages.set('c.test/ld', ld(product({ price: 20, priceCurrency: 'GBP' })));
  pages.set('c.test/spec', ld(product({ price: 20, priceSpecification: { priceCurrency: 'USD' } })));
  pages.set('c.test/meta', { body: '<meta property="og:price:currency" content="CHF"><meta property="og:price:amount" content="20.00">' });
  pages.set('eu.store.bambulab.com/usd', ld(product({ price: 20, priceCurrency: 'USD' })));
  await noPrice('c.test/ld', /in GBP/);
  await noPrice('c.test/spec', /in USD/);
  await noPrice('c.test/meta', /in CHF/);
  await noPrice('eu.store.bambulab.com/usd', /in USD/);
  pages.set('c.test/both', ld(product([{ price: 22, priceCurrency: 'USD' }, { price: 20, priceCurrency: 'EUR' }])));
  assert.equal((await ask('c.test/both')).price, 20);
});

test('number writing: German and English thousands are read, an ambiguous one is not', async () => {
  const cases = [['1,234.50', 1234.5], ['1.234,50', 1234.5], ['19,9', 19.9], ['19.990000', 19.99], ['1.234.567,80', 1234567.8], ['1.234', null],
    ['1,234', null], ['1.23.4', null], ['12,50,00', null]];
  for (const [i, [text, price]] of cases.entries()) {
    pages.set(`n.test/m${i}`, { body: `<meta property="product:price:amount" content="${text}">` });
    pages.set(`n.test/l${i}`, ld(product({ price: text })));
    for (const kind of ['m', 'l']) assert.equal((await ask(`n.test/${kind}${i}`)).price ?? null, price, `${kind} ${text}`);
  }
});

test('a price range is no price; equal ends are', async () => {
  pages.set('r.test/range', ld(product({ '@type': 'AggregateOffer', lowPrice: 6.9, highPrice: 89 })));
  pages.set('r.test/one', ld(product({ '@type': 'AggregateOffer', lowPrice: '12,50', highPrice: '12,50' })));
  await noPrice('r.test/range', /keine automatische Preisabfrage/);
  assert.equal((await ask('r.test/one')).price, 12.5);
});

test('related products and listings never supply the price of the page', async () => {
  const other = { '@type': 'Product', name: 'Düse', offers: { price: 4 } };
  pages.set('s.test/related', ld({ '@type': 'Product', name: 'Acme PLA', isRelatedTo: [other] }));
  pages.set('s.test/next', ld([{ '@type': 'Product', name: 'Acme PLA' }, other]));
  pages.set('s.test/list', ld({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', item: other }] }));
  for (const path of ['related', 'next', 'list']) await noPrice(`s.test/${path}`, /keine automatische Preisabfrage/);
  pages.set('s.test/twice', ld([{ '@type': 'Product', name: 'Acme PLA' }, product({ price: 21 })]));
  assert.equal((await ask('s.test/twice')).price, 21);
});

test('the linked variant of a page counts, not the first one', async () => {
  const offers = [{ price: 10, url: 'https://o.test/p?variant=1' }, { price: 30, url: 'https://o.test/p?variant=12' }];
  pages.set('o.test/p', ld(product(offers)));
  pages.set('o.test/g', ld({ '@type': 'ProductGroup', name: 'PLA', hasVariant: [product(offers[0], { sku: '7' }), product({ price: 30 }, { sku: '8' })] }));
  assert.equal((await ask('o.test/p?variant=12')).price, 30);
  assert.equal((await ask('o.test/p')).price, 10);
  assert.equal((await ask('o.test/g?variant=8')).price, 30);
  await noPrice('o.test/p?variant=2', /Variante gibt es im Shop nicht mehr/);
  await noPrice('o.test/g?variant=99', /Variante gibt es im Shop nicht mehr/);
  pages.set('eu.store.bambulab.com/b', ld({ '@type': 'ProductGroup', hasVariant: [{ sku: '1', offers: { price: 19 } }] }));
  await noPrice('eu.store.bambulab.com/b?id=5', /Preis auf der Seite nicht gefunden/);
});

test('redirect to the start, login or listing page gives no price of that page', async () => {
  const shelf = { body: '<meta property="product:price:amount" content="3.00">' };
  for (const [name, target] of [['home', '/'], ['login', '/account/login'], ['list', '/collections/all'], ['lang', '/de/']]) {
    pages.set(`w.test/products-${name}`, { status: 301, headers: { location: target } });
    pages.set(`w.test${target}`, shelf);
    await noPrice(`w.test/products-${name}`, /führt nicht mehr zum Produkt/);
  }
  pages.set('w.test/from', { status: 301, headers: { location: '/moved' } });
  pages.set('w.test/moved', shelf);
  assert.equal((await ask('w.test/from')).price, 3);
});

test('login page, empty page, broken page data and a silent shop give an error', async () => {
  pages.set('x.test/login', { body: '<title>Anmelden</title><form><input type="password"></form>' });
  pages.set('x.test/empty', { body: '' });
  pages.set('x.test/broken', { body: '<script type="application/ld+json">{"@type":"Product","offers":{"price":9</script><meta content="5"' });
  pages.set('x.test/slow', { timeout: true });
  await noPrice('x.test/login', /keine automatische Preisabfrage/);
  await noPrice('x.test/empty', /keine automatische Preisabfrage/);
  await noPrice('x.test/broken', /keine automatische Preisabfrage/);
  await noPrice('x.test/slow', /Zeitüberschreitung/);
});

test('AI fallback reads a price with thousands as a whole', async () => {
  pages.set('k.test/1', { body: '<h1>Drucker</h1><p>Jetzt 1.234,50 € statt € 1.499,00</p>' });
  const llm = { provider: 'ollama', url: 'http://127.0.0.1:9', model: 'm', key: '' };
  let answer = 0;
  const real = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async () => new Response(JSON.stringify({ message: { content: JSON.stringify({ price: answer, available: null }) } })));
  try {
    for (const [price, taken] of [[234.5, false], [1.49, false], [1234.5, true], [1499, true]]) {
      answer = price;
      assert.equal((await fetchShopPrice('https://k.test/1', { llm })).price === price, taken, String(price));
    }
  } finally { globalThis.fetch = real; }
});
