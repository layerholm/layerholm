// Shop orders from a file on the server (feature shop_orders): off by default, preview without buyer data, projects only on request,
// never twice, finished parts remembered, customers only with the tick, access request and deletion, undo, roles.
import './offline.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { SHOPIFY, ETSY_ITEMS, ETSY_ORDERS, OTHER } from './shop-orders-files.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Rows of a query on the database of the test server. @param {string} sql @returns {any[]} */
function rows(sql) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const out = db.prepare(sql).all();
  db.close();
  return out;
}
/** Upload a file for the preview. @param {string} text @param {string} [query] @param {string} [who] */
const preview = (text, query = '', who = 'a') => api('POST', `shop-orders/preview?name=x.csv${query}`, Buffer.from(text), who, 'text/csv');
/** Create orders of a preview. @param {any} p @param {string[]} orders @param {any} [more] */
const run = (p, orders, more = {}) => api('POST', 'shop-orders/run', { token: p.token, orders, ...more });
/** Rows of a table. */
const count = (/** @type {string} */ table) => rows(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  ok((await preview(SHOPIFY)).status === 404 && (await api('POST', 'shop-orders/last', {})).status === 404, 'off by default: 404');
  await setFeatures(api, { shop_orders: true, projects: true, product_stock: true });
  const product = await api('POST', 'products', { name: 'Vase', variants: [{ name: 'Rot' }] });
  ok(product.status === 201, `product for the assignment (${product.status})`);
  const variant = rows('SELECT id FROM product_variants')[0].id;

  let p = (await preview(SHOPIFY)).body;
  ok(p.orders.length === 3 && p.currency === 'EUR' && !p.needCurrency && p.channel === 'Shopify', 'preview of three orders');
  ok(!/Erika|erika@|Testweg|12345|\+49/.test(JSON.stringify(p)), 'the preview carries no buyer data');
  ok(p.orders.filter((o) => o.preselect).map((o) => o.no).join() === '#1001', 'unpaid and cancelled are not preselected');
  ok(count('projects') === 0 && count('customers') === 0, 'a preview creates nothing');

  const key = p.orders[0].items[0].key;
  let r = await run(p, ['#1001'], { assign: { [key]: variant }, buyers: true });
  ok(r.status === 200 && r.body.count === 1 && r.body.customers === 0, `customers off: the tick does nothing (${r.status} ${JSON.stringify(r.body)})`);
  const project = rows('SELECT * FROM projects')[0];
  ok(project.name === 'Shopify #1001' && project.price_agreed === 29.9 && project.paid === 1 && project.paid_at === '2026-03-06', 'price, paid and pay day');
  ok(project.quote_channel === 'Shopify' && project.quote_qty === 3 && !project.customer_id, 'channel and quantity');
  ok(/2 × Vase \[Fertige Teile: Vase, Rot\]/.test(project.notes) && !/Erika|Testweg|@/.test(project.notes), `note without buyer: ${project.notes}`);
  ok(!/\d,\d{2}|EUR/.test(project.notes), `no amount in the note, accounts without prices and the job slip show it: ${project.notes}`);
  ok(count('prints') === 0 && count('invoices') === 0 && count('product_moves') === 0, 'no print, no invoice, no booking');
  ok((await run(p, ['#1001'])).status === 400, 'the preview is used up');

  p = (await preview(SHOPIFY)).body;
  ok(p.orders[0].state === 'exists' && !p.orders[0].preselect && p.orders[0].items[0].variant_id === variant, 'same file again: known, part remembered');
  ok((await run(p, ['#1001'])).status === 400 && count('projects') === 1, 'never twice');
  const later = SHOPIFY.replace(/#1002/g, '#1004');
  p = (await preview(later)).body;
  r = await run(p, ['#1001', '#1004']);
  ok(r.body.count === 1 && count('projects') === 2, 'overlapping file: only the new order');

  r = await api('POST', 'shop-orders/undo', {});
  ok(r.body.removed === 1 && r.body.kept === 0 && count('projects') === 1, 'undo takes the newest import back');
  rows(`UPDATE projects SET notes = 'by hand' RETURNING id`);
  r = await api('POST', 'shop-orders/undo', {});
  ok(r.body.removed === 0 && r.body.kept === 1 && count('projects') === 1, 'a changed project stays');

  // ---------- buyers only with the tick ----------
  await setFeatures(api, { customers: true });
  p = (await preview(later)).body;
  r = await run(p, ['#1004']);
  ok(count('customers') === 0, 'without the tick no customer');
  await api('POST', 'shop-orders/undo', {});
  p = (await preview(later)).body;
  r = await run(p, ['#1004'], { buyers: true });
  const customer = rows('SELECT * FROM customers')[0];
  ok(r.body.customers === 1 && customer.name === 'Max Beispiel' && customer.city === 'Testhausen' && customer.email === 'max@example.invalid', 'customer with the tick');
  const report = await api('GET', `sales/gdpr/${customer.id}`);
  ok(report.status === 200 && /Shopify #1004/.test(report.text) && /Testhausen/.test(report.text), `access request names the order (${report.status})`);
  r = await api('POST', 'shop-orders/undo', {});
  ok(r.body.removed === 1 && count('customers') === 0, 'undo removes the customer it created');

  // ---------- currency, two Etsy files, own columns ----------
  p = (await preview(ETSY_ITEMS)).body;
  p = (await preview(ETSY_ORDERS, `&with=${p.token}`)).body;
  ok(p.orders.length === 1 && p.orders[0].items.length === 2 && p.orders[0].total === 35 && p.currency === 'USD', 'two Etsy files make one order');
  await run(p, ['3000001']);
  let etsy = rows("SELECT * FROM projects WHERE name = 'Etsy 3000001'")[0];
  ok(etsy && !etsy.price_agreed && !etsy.paid, 'foreign currency without a euro amount: no price, not paid');
  await api('POST', 'shop-orders/undo', {});
  p = (await preview(ETSY_ITEMS)).body;
  await run(p, ['3000001'], { eur: { 3000001: '28,50' } });
  etsy = rows("SELECT * FROM projects WHERE name = 'Etsy 3000001'")[0];
  ok(etsy.price_agreed === 28.5, 'the typed euro amount is taken');

  p = (await preview(OTHER)).body;
  ok(p.needColumns && p.header.includes('Ware'), 'unknown file asks for columns');
  ok((await api('POST', 'shop-orders/reread', { token: p.token, mapping: { no: 0 } })).status === 400, 'order number and article are required');
  p = (await api('POST', 'shop-orders/reread', { token: p.token, mapping: { no: 0, date: 1, item: 2, total: 5 }, channel: 'Basar' })).body;
  ok(p.needDecimal && p.needCurrency && p.channel === 'Basar', 'asks for decimal separator and currency');
  ok((await run(p, ['A-1'])).status === 400, 'no import before the answers');
  p = (await api('POST', 'shop-orders/reread', { token: p.token, decimal: ',', currency: 'EUR' })).body;
  ok(p.orders[0].total === 1234, 'read with the answers');
  p = (await preview(OTHER)).body;
  ok(p.needColumns && p.mapping.total === 5 && p.channel === 'Basar', 'the app remembers the columns');

  ok((await preview('nonsense')).status === 400 && (await preview('')).status === 400, 'no table: 400');
  ok((await api('POST', 'shop-orders/preview?name=x.csv', Buffer.alloc(21 * 1024 * 1024, 'a'), 'a', 'text/csv')).status === 413, 'over 20 MB: 413');

  // ---------- a deleted project, and a sales channel written differently ----------
  await setFeatures(api, { quotation: true, sales_channels: true });
  ok((await api('PUT', 'settings', { sales_channels: [{ name: 'SHOPIFY', pct: 5, fixed: 0 }] })).status === 200, 'sales channel of the person');
  // the project of #1001 from above was changed by hand and is still there: delete it first
  ok((await api('DELETE', `projects/${rows("SELECT id FROM projects WHERE name LIKE '%#1001'")[0].id}`)).status === 200, 'earlier project deleted');
  p = (await preview(SHOPIFY)).body;
  await run(p, ['#1001']);
  const made = rows("SELECT id, quote_channel FROM projects WHERE name LIKE '%#1001'")[0];
  ok(made?.quote_channel === 'SHOPIFY', 'the project carries the name of the sales channel');
  ok((await api('DELETE', `projects/${made.id}`)).status === 200, 'project deleted');
  p = (await preview(SHOPIFY)).body;
  ok(p.orders[0].state === 'trash' && !p.orders[0].preselect, `project in the trash: named, not preselected (${p.orders[0].state})`);
  ok((await api('DELETE', 'trash/all')).status === 200, 'trash emptied');
  p = (await preview(SHOPIFY)).body;
  ok(p.orders[0].state === 'deleted' && !p.orders[0].preselect, `deleted for good: named, not preselected (${p.orders[0].state})`);
  const again = await run(p, ['#1001']);
  ok(again.status === 200 && again.body.count === 1 && rows('SELECT * FROM shop_orders').filter((o) => o.order_no === '#1001').length === 1,
    `can be read in again, noted once (${again.status})`);

  // ---------- the quote names the articles, not the part in the own stock ----------
  await setFeatures(api, { invoicing: true });
  await api('PUT', 'settings', { quote_vat_pct: 19 });
  const quoted = await api('POST', `invoices/quote/${rows("SELECT id FROM projects WHERE name LIKE '%#1001'")[0].id}`, {});
  ok(quoted.status === 200 && /^3D-Druck: 2 × Vase(, |$)/.test(quoted.body.lines[0].sub) && !/Fertige Teile|Bestellt am/.test(quoted.body.lines[0].sub),
    `quote line: ${quoted.status} ${quoted.body.error} ${quoted.body.lines?.[0].sub}`);

  // ---------- roles ----------
  for (const userRole of ['workshop', 'view']) {
    const made = await api('POST', 'users', { name: `${userRole}-user`, password: PW, role: userRole });
    ok(made.status === 201, `account ${userRole} (${made.status})`);
    await api('POST', 'auth/login', { name: `${userRole}-user`, password: PW }, userRole);
  }
  ok((await preview(SHOPIFY, '', 'workshop')).status === 200, 'workshop may import');
  ok((await preview(SHOPIFY, '', 'view')).status === 403 && (await api('POST', 'shop-orders/undo', {}, 'view')).status === 403, 'view only may not');
} finally {
  await S.stop();
}
