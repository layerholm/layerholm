// Shop search over the real route (POST shopping/:id/find): invented search results and shops (tests/fake-shops.mjs). Checks which
// hits show up with which price, shipping and total, what counts as "fits", and that the adopted price reaches the list.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startServer, client, ok, tempDir, TESTS } from './helpers.mjs';

const WEB = path.join(tempDir('shops-'), 'web.json');
/** One hit of the result page, through the search engine's redirect. @param {string} url @param {string} title */
const hit = (url, title) => `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(url)}&amp;rut=1">${title}</a>`;
/** Product page with schema.org data. @param {string} name @param {number|string} price @param {object} [more] */
const page = (name, price, more = {}) => ({ body: `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name,
  offers: { price, priceCurrency: 'EUR', availability: 'InStock' }, ...more })}</script>` });
const EAN = '4006381333931';
const MAKER = 'https://maker.test/products/pla-black';
const SHOPS = {
  'maker.test/products/pla-black.js': { body: JSON.stringify({ title: 'Acme PLA Schwarz', vendor: 'Acme',
    variants: [{ id: 1, price: 2200, available: true, title: 'Default Title', barcode: EAN }] }) },
  'ean.test/p': page('Spule 1,75 mm', 24.5, { gtin13: EAN }),
  'fits.test/p': page('Acme PLA Schwarz 1kg', 19.99),
  'cheap.test/p': page('Acme PLA Black 1 kg', 18),
  'pack.test/p': page('Acme PLA Schwarz 4 x 1 kg', 69.9),
  'set.test/p': page('Acme PLA Schwarz 5er-Set', 80),
  'silk.test/p': page('Acme PLA Silk Schwarz', 17),
  'otherean.test/p': page('Acme PLA Schwarz', 16, { gtin13: '4006381333948' }),
  'red.test/p': page('Acme PLA Rot', 5),
  'nobrand.test/p': page('PLA Schwarz', 5),
  'empty.test/p': { body: '' },
  'slow.test/p': { timeout: true },
  'ship.test/p': { body: `${page('Acme PLA Schwarz', 30).body}<p>Versandkostenfrei ab 50 €</p>` },
};
const HITS = [
  hit('https://known.test/p', 'Acme PLA Schwarz'), hit('https://maker.test/other', 'Acme PLA Schwarz'), hit('https://ean.test/p', 'Spule'), hit('https://fits.test/p', 'x'),
   hit('https://cheap.test/p', 'x'), hit('https://pack.test/p', 'x'),
  hit('https://set.test/p', 'x'), hit('https://silk.test/p', 'x'), hit('https://otherean.test/p', 'x'), hit('https://red.test/p', 'x'),
  hit('https://nobrand.test/p', 'x'), hit('https://empty.test/p', 'Acme PLA Schwarz leer'),
  hit('https://slow.test/p', 'Acme PLA Schwarz langsam'), hit('https://ship.test/p', 'x'),
  hit('https://www.amazon.de/dp/1', 'Acme PLA Schwarz'), hit('https://www.idealo.de/x', 'Acme PLA Schwarz'),
  hit('https://fits.test/zweite', 'x'),
  '<a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Anzeige</a>', '<a class="result__a" href="//duckduckgo.com/l/?uddg=%E0%A4%A">kaputt</a>',
].join('');
/** Publish the invented web. @param {object} search answer of the search engine */
const publish = (search) => fs.writeFileSync(WEB, JSON.stringify({ search, pages: SHOPS }));
/** Extra hit only the search for the EAN finds: no colour in the title and no EAN on the page. */
SHOPS['byean.test/p'] = page('Acme PLA 1kg', 26);
publish({ body: HITS, byQuery: { [EAN]: hit('https://byean.test/p', 'x') } });

process.env.LAYERHOLM_FAKE_SHOPS = WEB;
const s = await startServer({ args: [`--import=${pathToFileURL(path.join(TESTS, 'fake-shops.mjs')).href}`], env: { LAYERHOLM_FAKE_SHOPS: WEB } });
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
try {
  const item = (await call('POST', 'shopping', { kind: 'spool', manufacturer: 'Acme', material: 'PLA', color: 'Schwarz', qty: 2,
    url: 'https://known.test/p' })).body;
  const r = (await call('POST', `shopping/${item.id}/find`, { url: MAKER })).body;
  const by = Object.fromEntries((r.results || []).map((x) => [x.host, x]));
  ok(r.ref.gtin === EAN && r.ref.src.price === 22 && r.ref.src.host === 'maker.test', 'template from the manufacturer link: EAN and price 22');
  ok(by['ean.test']?.match === 'sure' && by['ean.test'].price === 24.5, 'same EAN: sure');
  ok(by['fits.test']?.match === 'fits' && by['fits.test'].price === 19.99 && by['fits.test'].url.endsWith('/p'), 'matching name: fits, first link of the shop');
  for (const host of ['pack.test', 'set.test']) ok(by[host]?.match === 'check' && /andere Packungsgröße/.test(by[host].note), `${host}: multi pack is to be checked`);
  ok(by['silk.test']?.match === 'check' && /silk/.test(by['silk.test'].note), 'other variant from the EAN search stays "check"');
  ok(by['otherean.test']?.match === 'check' && /andere EAN/.test(by['otherean.test'].note), 'a different EAN is never "fits"');
  ok(!by['red.test'] && !by['nobrand.test'], 'other colour or maker: left out');
  ok(!by['known.test'] && !by['maker.test'] && !by['idealo.de'], 'known shop, maker and price comparison: left out');
  ok(by['byean.test']?.match === 'fits' && /über EAN gefunden/.test(by['byean.test'].note), `the EAN is searched for too (${by['byean.test']?.note})`);
  ok(by['amazon.de']?.price === null && by['amazon.de'].unsupported, 'Amazon: link only');
  for (const [host, error] of [['empty.test', /keine automatische Preisabfrage/], ['slow.test', /Zeitüberschreitung/]]) {
    ok(by[host] && by[host].price === null && error.test(by[host].error), `${host}: no price, the reason is named (${by[host]?.error})`);
  }
  ok(by['fits.test']?.total === 44.93 && by['fits.test'].ship === 4.95 && !by['fits.test'].ship_known, '2 × 19.99 + estimated shipping 4.95 = 44.93');
  ok(by['ship.test']?.total === 60 && by['ship.test'].ship === 0 && by['ship.test'].free_from === 50, '2 × 30 is above "free from 50": total 60');
  const order = (r.results || []).map((x) => x.match);
  ok(order.join() === [...order].sort((a, b) => ['sure', 'fits', 'check'].indexOf(a) - ['sure', 'fits', 'check'].indexOf(b)).join() && order[0] === 'sure',
    `sure before fits before check (${order.join()})`);
  const fits = (r.results || []).filter((x) => x.match === 'fits' && x.total);
  ok(fits.every((x, i) => !i || fits[i - 1].total <= x.total) && fits[0].host === 'cheap.test', 'within "fits" the cheapest total first');

  await call('POST', `shopping/${item.id}/links`, { links: [by['cheap.test'], by['amazon.de']] });
  const listed = (await call('GET', 'shopping')).body.find((x) => x.id === item.id);
  const link = listed.links.find((l) => l.host === 'cheap.test');
  ok(link?.price === 18 && link.total === 40.95, 'adopted link: 18 €, total 2 × 18 + 4.95');

  // A later check that fails keeps the old price and says why
  SHOPS['cheap.test/p'] = page('Acme PLA Black 1 kg', 18, { offers: { price: 14, priceCurrency: 'CHF' } });
  publish({ body: HITS });
  const after = (await call('POST', 'shopping/check', { id: item.id })).body.find((x) => x.id === item.id);
  const stale = after.links.find((l) => l.host === 'cheap.test');
  ok(stale.price === 18 && /in CHF, nicht in Euro/.test(stale.error), `francs are not taken as euros: ${stale.price} €, ${stale.error}`);

  for (const [search, what] of [[{ fail: true }, 'unreachable'], [{ status: 202, body: '<div class="anomaly-modal">x</div>' }, 'bot check'],
    [{ status: 503 }, 'server error']]) {
    publish(search);
    const bad = await call('POST', `shopping/${item.id}/find`, {});
    ok(bad.status === 502 && /^Die Websuche ist nicht erreichbar/.test(bad.body.error), `search ${what}: 502 in German (${bad.body.error})`);
  }
  // writing of a title: "1,75" and "175", "2.85" and "285", umlauts, hyphens and brackets
  const thread = (await call('POST', 'shopping', { kind: 'spool', manufacturer: 'Acme', material: 'PLA', color: 'Grün', qty: 1 })).body;
  SHOPS['punct.test/p'] = page('Acme-PLA (Gruen) 1,75 mm', 21);
  SHOPS['thick.test/p'] = page('Acme PLA Grün 2,85 mm', 21);
  SHOPS['other-material.test/p'] = page('Acme PETG Grün', 5);
  publish({ body: [hit('https://punct.test/p', 'x'), hit('https://thick.test/p', 'x'), hit('https://other-material.test/p', 'x')].join('') });
  const green = Object.fromEntries((await call('POST', `shopping/${thread.id}/find`, {})).body.results.map((x) => [x.host, x]));
  ok(green['punct.test']?.match === 'fits', `hyphen, brackets and umlaut: fits (${green['punct.test']?.note})`);
  ok(green['thick.test']?.match === 'check' && /285/.test(green['thick.test'].note), `2.85 mm is another thread (${green['thick.test']?.note})`);
  ok(!green['other-material.test'], 'other material: left out');
  publish({ body: '<p>Keine Ergebnisse</p>' });
  const none = (await call('POST', `shopping/${item.id}/find`, {})).body;
  ok(none.results.length === 0 && none.warning === null, 'no hits: empty list without warning');
  const bare = (await call('POST', 'shopping', { kind: 'other', description: '?' })).body;
  await call('PUT', `shopping/${bare.id}`, { description: '' });
  const nameless = await call('POST', `shopping/${bare.id || 0}/find`, {});
  ok(/fehlt ein Name/.test(nameless.body.error), 'without name and link: the app asks for one');
} finally {
  await s.stop();
}
