// Shop orders: text a buyer typed only with the buyer tick, two shops of the same kind, a project in the trash.
import './offline.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { SHOPIFY } from './shop-orders-files.mjs';
import { fixedChoices, typedText } from '../layerholm/lib/util/shop-wishes.js';

/** An Etsy items file with three articles: a personalisation, only fixed choices, a choice nobody can tell from typed text. */
const ETSY = ['Sale Date,Item Name,Quantity,Price,Transaction ID,Listing ID,Order ID,Ship Name,Currency,Variations',
  '03/15/26,Lamp,1,20.00,1,7001,4000001,Sam Sample,EUR,"Color: Red,Personalization: Für Anna, zum Geburtstag"',
  '03/15/26,Hook,1,3.00,2,7002,4000001,Sam Sample,EUR,"Size: M,Color: Blue"',
  '03/15/26,Sign,1,5.00,3,7003,4000001,Sam Sample,EUR,"Name: Berta"', ''].join('\n');
const NOTES = SHOPIFY.replace('Refunded Amount', 'Refunded Amount,Notes').replace(',,0.00\n', ',,0.00,Bitte an Oma Erna\n');
const TYPED = /Anna|Geburtstag|Berta|Erna/;

for (const [raw, fixed, hidden] of /** @type {[string, string, boolean][]} */ ([
  ['Color: Red', 'Color: Red', false], ['[Farbe:Blau]', 'Farbe:Blau', false], ['Size: M,Color: Blue', 'Size: M, Color: Blue', false],
  ['Personalization: Anna', '', true], ['Color: Red,Personalization: x, Color: secret', 'Color: Red', true],
  ['Color: Red, please for Anna', '', true], ['Color: a very long wish of the buyer', '', true], ['Red', '', true], ['', '', false]])) {
  const got = fixedChoices(raw);
  ok(got.fixed === fixed && got.hidden === hidden, `fixed choices of "${raw}" (${JSON.stringify(got)})`);
}

for (const [raw, typed] of [['Color: Red', ''], ['Color: Red,Personalization: Für Anna, zum Geburtstag', 'Für Anna, zum Geburtstag'], ['[Name:Berta]', 'Berta'],
  ['Color: Red, please for Anna', 'Red, please for Anna'], ['Red', 'Red'], ['', '']]) {
  ok(typedText(raw) === typed, `typed text of "${raw}" (${typedText(raw)})`);
}

const S = await startServer(), api = client(S.H);
/** Rows of a query on the database of the test server. @param {string} sql @returns {any[]} */
function rows(sql) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const out = db.prepare(sql).all();
  db.close();
  return out;
}
/** Upload a file for the preview. @param {string} text */
const preview = async (text) => (await api('POST', 'shop-orders/preview?name=x.csv', Buffer.from(text), 'a', 'text/csv')).body;
/** Answer a question of the preview. @param {any} p @param {any} more */
const reread = async (p, more) => (await api('POST', 'shop-orders/reread', { token: p.token, ...more })).body;
/** Create orders of a preview. @param {any} p @param {string[]} orders @param {any} [more] */
const run = (p, orders, more = {}) => api('POST', 'shop-orders/run', { token: p.token, orders, ...more });
/** State and tick of an order. @param {any} p @param {string} no */
const stateOf = (p, no) => { const o = p.orders.find((x) => x.no === no); return `${o.state}/${o.preselect}`; };

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { shop_orders: true, projects: true, product_stock: true, customers: true });
  await api('POST', 'products', { name: 'Vase', variants: [{ name: 'Rot' }] });
  const variant = rows('SELECT id FROM product_variants')[0].id;

  // ---------- 1. typed text only with the tick ----------
  let p = await preview(ETSY);
  ok(!TYPED.test(JSON.stringify(p)), 'preview without typed text');
  ok(p.orders[0].wish && p.orders[0].items[1].variant === 'Size: M, Color: Blue', 'wish named, fixed choices stay');
  const assign = Object.fromEntries(p.orders[0].items.map((i) => [i.key, variant]));
  await run(p, ['4000001'], { assign });
  const plain = rows('SELECT notes FROM projects')[0].notes;
  ok(!TYPED.test(plain) && /Der Käufer hat einen Wunschtext angegeben, sieh im Shop nach/.test(plain) && /Color: Red/.test(plain), `note: ${plain}`);
  ok(!TYPED.test(JSON.stringify([rows('SELECT * FROM shop_item_map'), rows('SELECT * FROM shop_orders'), rows('SELECT * FROM app_log')])),
    'no typed text in the remembered articles, the orders and the log');
  await api('POST', 'shop-orders/undo', {});
  p = await preview(ETSY);
  await run(p, ['4000001'], { buyers: true });
  const full = rows('SELECT notes, customer_id FROM projects')[0];
  ok(full.customer_id && /Personalization: Für Anna, zum Geburtstag/.test(full.notes) && /Name: Berta/.test(full.notes), `with tick: ${full.notes}`);
  ok(/^Wunschtext \(Lamp\): Für Anna, zum Geburtstag$/m.test(full.notes) && /^Wunschtext \(Sign\): Berta$/m.test(full.notes) && !/Wunschtext \(Hook/.test(full.notes),
    'each typed text has a line of its own, to take over per piece');
  await api('POST', 'shop-orders/undo', {});

  p = await preview(NOTES);
  ok(!TYPED.test(JSON.stringify(p)) && p.orders[0].wish, 'message of the buyer: not in the preview, but named');
  await run(p, ['#1001']);
  ok(!TYPED.test(rows('SELECT notes FROM projects')[0].notes), 'message not in the project without the tick');
  await api('POST', 'shop-orders/undo', {});
  p = await preview(NOTES);
  await run(p, ['#1001'], { buyers: true });
  ok(/Nachricht des Käufers: Bitte an Oma Erna/.test(rows('SELECT notes FROM projects')[0].notes), 'with tick the message is in the project');
  await api('POST', 'shop-orders/undo', {});
  const bad = await preview(SHOPIFY.replace(',2,Vase,', ',für Anna,Vase,'));
  ok(!TYPED.test(JSON.stringify(bad)), 'a warning does not quote a cell');

  // ---------- 2. two shops of the same kind ----------
  const other = SHOPIFY.replace(/2026-03-05/g, '2026-04-09').replace(/29\.90/g, '31.90');
  p = await preview(SHOPIFY);
  await run(p, ['#1001']);
  p = await preview(other);
  ok(stateOf(p, '#1001') === 'other/false', `same number, other date and amount, no name: asked (${stateOf(p, '#1001')})`);
  ok(stateOf(await preview(SHOPIFY), '#1001') === 'exists/false', 'the same file without a name: known');
  p = await reread(p, { shop: 'Corner B' });
  ok(p.shop === 'Corner B' && stateOf(p, '#1001') === 'other/false',
    `read in without a name, so a named shop still asks (${stateOf(p, '#1001')})`);
  await api('POST', 'shop-orders/undo', {});
  p = await reread(await preview(SHOPIFY), { shop: 'Corner A' });
  await run(p, ['#1001']);
  ok(rows('SELECT name FROM projects').some((r) => r.name === 'Shopify (Corner A) #1001'), 'the project names the shop');
  p = await preview(SHOPIFY);
  ok(p.shop === 'Corner A' && stateOf(p, '#1001') === 'exists/false', 'the name is remembered');
  p = await reread(await preview(other), { shop: 'Corner B' });
  ok(stateOf(p, '#1001') === 'new/true', `another shop with the same number is a new order (${stateOf(p, '#1001')})`);
  ok((await run(p, ['#1001'])).status === 200 && rows("SELECT * FROM shop_orders WHERE order_no = '#1001'").length === 2, 'both are noted');
  p = await reread(await preview(other), { shop: '' });
  ok(stateOf(p, '#1001') === 'exists/false', 'without a name every shop of this kind counts');

  // ---------- 3. project in the trash ----------
  p = await reread(await preview(SHOPIFY), { shop: 'Corner A' });
  const id = rows("SELECT id FROM projects WHERE name = 'Shopify (Corner A) #1001'")[0].id;
  ok((await api('DELETE', `projects/${id}`)).status === 200, 'project deleted');
  p = await preview(SHOPIFY);
  ok(stateOf(await reread(p, { shop: 'Corner A' }), '#1001') === 'trash/false', 'in the trash: named and not ticked');
} finally {
  await S.stop();
}
