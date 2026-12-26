// Price check (lib/inventory/prices.js): home-network block also when connecting (DNS rebinding), public pages still readable
// (incl. gzip/br). Entirely without internet: names are resolved by a dummy DNS of its own, "public" shops are a local
// server – the connection to the invented public IP is redirected to it after the check.
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import dnsP from 'node:dns/promises';
import dnsCb from 'node:dns';
import { fetchShopPrice } from '../layerholm/lib/inventory/prices.js';
import { ok } from './helpers.mjs';

const PUBLIC = '93.184.215.14';   // invented public address (never actually contacted)

// ---------- Fake shop on 127.0.0.1 ----------
const product = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: 'PLA Rot 1 kg',
  offers: { '@type': 'Offer', price: '24.99', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' } });
const pageWithPrice = `<html><head><title>PLA Rot</title><script type="application/ld+json">${product}</script></head><body>PLA</body></html>`;
const pageWithoutPrice = '<html><head><title>Startseite</title></head><body>Willkommen</body></html>';
const shop = http.createServer((req, res) => {
  const html = req.url.startsWith('/without') ? pageWithoutPrice : pageWithPrice;
  if (req.url.startsWith('/br')) { res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'br' }); res.end(zlib.brotliCompressSync(html)); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' });
  res.end(zlib.gzipSync(html));
});
await new Promise((r) => shop.listen(0, '127.0.0.1', r));
const shopPort = /** @type {net.AddressInfo} */ (shop.address()).port;

// ---------- DNS dummy: pre-check (dns/promises) and connecting (dns.lookup) separately controllable ----------
// per name: [answer for the pre-check, answer when connecting]
const ZONE = {
  'shop-in-lan.test': ['127.0.0.1', '127.0.0.1'],
  'switcher.test': [PUBLIC, '127.0.0.1'],                 // DNS rebinding: first public, then home network
  'public-shop.test': [PUBLIC, PUBLIC],
};
const answer = (ip, all) => (all ? [{ address: ip, family: 4 }] : { address: ip, family: 4 });
/**
 * Name resolution (promise form) for the pre-check from ZONE.
 * @param {string} name host name
 * @param {any} [opts] options (all)
 * @returns {Promise<any>} address(es)
 */
dnsP.lookup = async (name, opts = {}) => {
  if (!ZONE[name]) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' });
  return answer(ZONE[name][0], opts.all);
};
/**
 * Name resolution (callback form) when connecting from ZONE.
 * @param {string} name host name
 * @param {any} opts options or callback
 * @param {Function} [cb] callback
 * @returns {void}
 */
dnsCb.lookup = (name, opts, cb) => {
  const done = typeof opts === 'function' ? opts : cb;
  const all = typeof opts === 'object' && opts.all;
  if (!ZONE[name]) return process.nextTick(() => done(Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' })));
  const ip = ZONE[name][1];
  process.nextTick(() => (all ? done(null, [{ address: ip, family: 4 }]) : done(null, ip, 4)));
};

// ---------- Redirect: connection to the invented public IP ends up at the dummy shop ----------
const origConnect = net.Socket.prototype.connect;
/**
 * Redirect the connection to the invented public IP to the dummy shop.
 * @param {...any} args like net.Socket#connect
 * @returns {net.Socket} Socket
 */
net.Socket.prototype.connect = function connect(...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (o && typeof o === 'object' && o.host === 'public-shop.test' && o.lookup) {
    const checking = o.lookup;   // safeLookup from prices.js: checks the address as in operation
    o.port = shopPort;
    o.lookup = (name, lo, cb) => checking(name, lo, (err, addr, family) => {
      if (err) return cb(err);
      const list = Array.isArray(addr) ? addr : [{ address: addr, family }];
      if (list.some((x) => x.address !== PUBLIC)) return cb(new Error('unerwartete Adresse'));
      return Array.isArray(addr) ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4);
    });
  }
  return origConnect.apply(this, args);
};

try {
  const a = await fetchShopPrice('http://127.0.0.1:3197/');
  ok(/Heimnetz/.test(a.error || ''), `IP 127.0.0.1 gesperrt: ${a.error}`);
  const b = await fetchShopPrice('http://shop-in-lan.test/');
  ok(/Heimnetz/.test(b.error || ''), `Name → 127.0.0.1 gesperrt (DNS-Attrappe): ${b.error}`);
  const c = await fetchShopPrice('http://[::ffff:c0a8:b21e]/');
  ok(/Heimnetz/.test(c.error || ''), `IPv4 in IPv6 gesperrt: ${c.error}`);
  const f = await fetchShopPrice('http://switcher.test:3197/');
  ok(/Heimnetz/.test(f.error || ''), `DNS-Rebinding abgefangen (Prüfung öffentlich, Verbinden 127.0.0.1): ${f.error}`);
  const d = await fetchShopPrice('http://public-shop.test/without-price');
  ok(d.error && d.readable === true && !/Heimnetz|Zeitüber|ENOTFOUND|Fehler \d/.test(d.error), `öffentliche Seite gelesen (kein Preis erwartet): ${d.error}`);
  const e = await fetchShopPrice('http://public-shop.test/produkt');
  ok(e.price === 24.99 && e.title === 'PLA Rot 1 kg', `gzip-Seite gelesen: ${e.error || `Preis ${e.price}`}`);
  const g = await fetchShopPrice('http://public-shop.test/br/produkt');
  ok(g.price === 24.99, `br-Seite gelesen: ${g.error || `Preis ${g.price}`}`);
} catch (err) {
  ok(false, `Abbruch: ${err.message}`);
} finally {
  net.Socket.prototype.connect = origConnect;
  shop.close();
}
