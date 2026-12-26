// Shopping list: a changed or removed shop link starts without the figures of the old shop, a set counts per spool, link 2 keeps its title.
// Invented test data only, own server with an empty temp data folder on 127.0.0.1, no shop is asked outside this computer.
import { ok } from './helpers.mjs';
import { serverWithData, TODAY } from './period-data.mjs';

const OLD = 'http://127.0.0.1:9/a', SECOND = 'http://127.0.0.1:9/b';

const { S, get, send } = await serverWithData('lh-shop-link-', (db) => {
  db.exec('CREATE TABLE price_history (shopping_id INTEGER NOT NULL, link INTEGER NOT NULL DEFAULT 1, date TEXT NOT NULL, price REAL NOT NULL, available INTEGER,'
    + ' PRIMARY KEY (shopping_id, link, date))');
  db.prepare(`INSERT INTO shopping (id, kind, manufacturer, material, color, qty, url, url2, pack_qty2, shop_price, shop_title, shop_available, shop2_price,
    shop2_title, shop2_available, shop_checked_at) VALUES (1, 'spool', 'Testmarke', 'PLA', 'Rot', 3, ?, ?, 4, 22, 'PLA 1kg', 1, 80, 'PLA 4er 1kg', 1, ?)`)
    .run(OLD, SECOND, new Date().toISOString());
  const history = db.prepare('INSERT INTO price_history (shopping_id, link, date, price) VALUES (1, ?, ?, ?)');
  history.run(1, TODAY, 22);
  history.run(2, TODAY, 80);
  db.prepare("INSERT INTO spools (manufacturer, material, color, price, weight_g, purchase_date) VALUES ('Testmarke', 'PLA', 'Lime', 14, 1000, '2026-11-01')").run();
  db.prepare(`INSERT INTO shopping (id, kind, manufacturer, material, color, qty, url, pack_qty, shop_price, shop_checked_at)
    VALUES (2, 'spool', 'Testmarke', 'PLA', 'Lime', 1, ?, 3, 40, ?)`).run(OLD, new Date().toISOString());
});

/** The one shopping entry. */
const entry = async (id = 1) => (await get('shopping')).j.find((x) => x.id === id);

try {
  const green = await entry(2);
  ok(green.signal === 'green' && green.buy_qty === 3, `set of 3 for 40 €, last spool 14 €: green (${green.signal}, ${green.buy_qty})`);
  let it = await entry();
  ok(it.links[1].title === 'PLA 4er 1kg', `link 2 has its title: ${it.links[1].title}`);
  ok(it.hist_low === 20 && it.hist_high === 22, `history per spool, the set of 4 counts 20: ${it.hist_low} to ${it.hist_high}`);
  const rows = (await get('shopping/1/history')).j;
  ok(rows.find((r) => r.link === 2).price === 20, 'price history of the set per spool');
  const { checked } = (await get(`stockplus/prices?key=${encodeURIComponent('Testmarke|PLA|Rot')}`)).j;
  ok(checked.length === 1 && checked[0].per_kg === 20, `price page of the variety: the set of 4 counts per spool (${JSON.stringify(checked)})`);
  await send('PUT', 'shopping/1', { url: 'http://127.0.0.1:9/new' });
  it = await entry();
  ok(it.links[0].price === null && !it.links[0].title, `new link 1 without the old price and title: ${it.links[0].price} ${it.links[0].title}`);
  ok(it.links[1].price === 80, 'link 2 untouched');
  ok(!(await get('shopping/1/history')).j.some((r) => r.link === 1), 'old history of link 1 gone');
  await send('PUT', 'shopping/1', { url: '', url2: '' });
  it = await entry();
  ok(it.hist_days === 0 && !it.best_host && it.effective_price === null, `both links removed: no price, no history button (${it.hist_days})`);
  await send('POST', 'shopping/1/links', { links: [{ url: 'http://127.0.0.1:9/set', price: 69.9, title: 'PLA 4 x 1 kg', pack_qty: 4 }] });
  it = await entry();
  const set = it.links.find((l) => l.url.endsWith('/set'));
  ok(set.pack_qty === 4 && set.packs === 1, `found set taken over with 4 per pack, one pack for 3 spools (${set.pack_qty}, ${set.packs})`);
  await newLinkPacks();
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await S.stop();
}

/** The pack size stands for the offer behind the link: a new link without one counts as a single spool. */
async function newLinkPacks() {
  /** The two pack sizes of entry 1. */
  const packs = async () => { const e = await entry(); return `${e.pack_qty},${e.pack_qty2}`; };
  await send('PUT', 'shopping/1', { url: OLD, pack_qty: 4, url2: SECOND, pack_qty2: 4 });
  ok(await packs() === '4,4', `sent with the new link: it counts (${await packs()})`);
  await send('PUT', 'shopping/1', { url: OLD, notes: 'x' });
  ok(await packs() === '4,4', `same link again: the set stays (${await packs()})`);
  await send('PUT', 'shopping/1', { url: 'http://127.0.0.1:9/single' });
  ok(await packs() === '1,4', `new link 1 without a size: one spool, link 2 untouched (${await packs()})`);
  await send('PUT', 'shopping/1', { url2: 'http://127.0.0.1:9/set4', pack_qty2: 4 });
  ok(await packs() === '1,4', `new link 2 with the size the old one had (${await packs()})`);
  await send('PUT', 'shopping/1', { url2: 'http://127.0.0.1:9/single2' });
  ok(await packs() === '1,1', `new link 2 without a size (${await packs()})`);
  await send('PUT', 'shopping/1', { pack_qty: 4 });
  await send('POST', 'shopping', { kind: 'spool', manufacturer: 'Testmarke', material: 'PLA', color: 'Rot', qty: 1, pack_qty: 1, pack_qty2: 1 });
  ok(await packs() === '4,1', `added again without a link: the set stays (${await packs()})`);
  const merged = await send('POST', 'shopping', { kind: 'spool', manufacturer: 'Testmarke', material: 'PLA', color: 'Rot', qty: 1, url: 'http://127.0.0.1:9/other' });
  ok(merged.j.merged && await packs() === '1,1', `added again with a new link: one spool (${merged.j.merged}, ${await packs()})`);
}
