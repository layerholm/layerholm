// "Nur ansehen" (account and API read key) gets no purchase prices and expenses; admin and workshop keep them. Run: node --test tests/unit/
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { replacerFor } from '../../layerholm/lib/core/view-visibility.js';

const PW = 'Test-pass-4711x';
let server, call, readKey;

/** Purchases, expenses and an incoming order with amounts that are easy to find again. */
function seed() {
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db.exec(`INSERT INTO purchases (id, date, shop, shipping) VALUES (901, '2026-12-01', 'Shop', 77.77);
INSERT INTO printers (name, price, purchase_date) VALUES ('Second', 4444.44, '2026-12-01');
INSERT INTO expenses (id, date, category, description, price, purchase_id, printer_id)
  SELECT 701, '2026-12-01', 'Zubehör', 'Glue stick', 4711.11, 901, MAX(id) FROM printers;
INSERT INTO expenses (id, date, category, description, price) VALUES (702, '2026-12-01', 'Sonstiges', 'Loose', 555.33);
INSERT INTO spools (manufacturer, material, color, weight_g, price, list_price, purchase_id, purchase_date, status)
  VALUES ('A', 'PLA', 'Red', 1000, 1234.56, 1300.13, 901, '2026-12-01', 'new');
INSERT INTO hotends (manufacturer, name, price, purchase_id, purchase_date, status) VALUES ('H', 'Hot', 2345.67, 901, '2026-12-01', 'stock');
INSERT INTO incoming (date, shop, total, draft) VALUES ('2026-12-03', 'Order', 888.22, '{"items":[{"kind":"spool","price":888.22}],"shipping":33.33}');`);
  db.exec(`INSERT INTO parts (id, name, stock, price, created_at, updated_at) VALUES (31, 'Magnet', 5, 0.17, '2026-12-01', '2026-12-01');
INSERT INTO expenses (date, category, description, price) VALUES ('2026-12-01', 'Kleinteile', 'Magnets 50', 666.44);
INSERT INTO maint_log (printer_id, title, done_at, cost) SELECT MIN(id), 'Belt', '2026-12-01', 321.99 FROM printers;`);
  db.close();
}
/** A repair with a part and costs, booked by the admin. */
async function repair() {
  const made = (await call('POST', 'repairs', { device_kind: 'other', other_name: 'Dryer', title: 'Fan', warranty: 'no' })).body;
  const part = await call('POST', `repairs/${made.id}/part`, { description: 'Fan 40', qty: 1, price: '432,10' });
  assert.equal(part.status, 201, JSON.stringify(part.body));
  const now = part.body, saved = await call('PUT', `repairs/${made.id}`, { status: now.status, title: now.title, warranty: 'no', cost: '246,80' });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
}

before(async () => {
  server = await startServer();
  call = client(server.H);
  await call('POST', 'auth/setup', { name: 'boss', password: PW });
  await setFeatures(call, { accessories: true, api_keys: true, repairs: true, parts: true, maintenance: true, tg_group: true });
  for (const [name, role] of [['reader', 'view'], ['worker', 'workshop']]) {
    await call('POST', 'users', { name, password: PW, role });
    await call('POST', 'auth/login', { name, password: PW }, name);
  }
  readKey = (await call('POST', 'interface/keys', { name: 'reading', rights: 'read' })).body.key;
  seed();
  await repair();
  await call('DELETE', 'expenses/702');
});
after(() => server.srv.kill());

/** Answer text of a GET for one caller. @param {string} route @param {string} who 'reader', 'worker', 'key' or '' (admin) @returns {Promise<string>} */
async function answer(route, who) {
  if (who === 'key') {
    const r = await fetch(`${server.H}/api/${route}`, { headers: { Authorization: `Bearer ${readKey}` } });
    assert.equal(r.status, 200, `${route} with the key`);
    return r.text();
  }
  const a = await call('GET', route, undefined, who || undefined);
  assert.equal(a.status, 200, `${route} for ${who || 'admin'}`);
  return JSON.stringify(a.body);
}

/** route → amounts that admin and workshop see and "Nur ansehen" must not */
const ROUTES = {
  purchases: ['77.77'],
  'purchases/901/items': ['77.77', '4711.11', '1234.56', '1300.13', '2345.67'],
  trash: ['555,33'],
  expenses: ['4711.11'],
  'expenses/701': ['4711.11'],
  costs: ['77.77', '4711.11', '1234.56', '2345.67'],
  'costs?period=all': ['4711.11'],
  incoming: ['888.22', '33.33'],
  accessories: ['4711.11'],
  stats: ['4711.11'],
  insights: ['4711.11'],
  'review?year=2026': ['"eur":1234.56', '321.99'],
  parts: ['666.44'],
  repairs: ['432.1', '432,10', '246.8'],
  maintenance: ['321.99'],
  printers: ['4444.44'],
};

for (const [route, amounts] of Object.entries(ROUTES)) {
  test(`${route}: admin and workshop see the amounts, "Nur ansehen" and a read key do not`, async () => {
    for (const who of ['', 'worker']) {
      const text = await answer(route, who);
      for (const amount of amounts) assert.ok(text.includes(amount), `${who || 'admin'} sees ${amount}`);
    }
    for (const who of ['reader', 'key']) {
      const text = await answer(route, who);
      for (const amount of amounts) assert.ok(!text.includes(amount), `${who} does not see ${amount}`);
    }
  });
}

test('"Nur ansehen" keeps the entries themselves and the price stored at a spool', async () => {
  assert.match(await answer('expenses', 'reader'), /Glue stick/);
  assert.match(await answer('trash', 'reader'), /"label":"Loose"/);
  assert.match(await answer('spools', 'reader'), /1234\.56/);
  assert.match(await answer('parts', 'reader'), /Magnets 50/);
  assert.match(await answer('parts', 'reader'), /0\.17/);
  assert.match(await answer('repairs', 'reader'), /Ersatzteil: Fan 40, unterwegs/);
});

test('a note written before the inbound list was renamed loses its price as well', () => {
  const note = 'Ersatzteil: Fan 40 (12,00 €), im Zulauf';
  assert.equal(JSON.stringify({ note }, replacerFor({ role: 'view' }, '/api/repairs')), JSON.stringify({ note: 'Ersatzteil: Fan 40, im Zulauf' }));
});

for (const route of ['/purchases', '%70urchases', '/%65xpenses', 'costs/']) {
  test(`another spelling of the path is no way around it: ${route}`, async () => {
    for (const text of [await answer(route, 'reader'), await answer(route, 'key')]) assert.doesNotMatch(text, /77\.77|4711\.11/);
  });
}

// sec21a: the group route answered with everything the settings know, whoever asked
test('the Telegram group route tells only the admin the topic, the chats and the mail address', async () => {
  assert.equal((await call('PUT', 'notify/config', { ntfy_topic: 'topic-4711', email_to: 'boss@example.com' })).status, 200);
  const secret = /topic-4711|boss@example\.com/;
  assert.match(await answer('notify/tg-group', ''), secret);
  for (const who of ['worker', 'reader', 'key']) assert.doesNotMatch(await answer('notify/tg-group', who), secret, who);
});

test('"Nur ansehen" and a read key see note slip, lock and repairs without the name of the account', async () => {
  const id = (await call('POST', 'printers', { name: 'Third' })).body.id;
  await setFeatures(call, { printer_memo: true, printer_lock: true });
  assert.equal((await call('POST', 'printer/note', { id, text: 'Change nozzle' })).status, 200);
  assert.equal((await call('POST', 'printer/lock', { id, reason: 'Loud fan' })).status, 200);
  for (const route of ['printer/list', 'printers', 'repairs']) assert.match(await answer(route, ''), /"boss"/, `${route}: the admin sees who it was`);
  for (const who of ['reader', 'key']) {
    for (const route of ['printer/list', 'printers', 'repairs', 'glance', `printers/${id}`]) assert.doesNotMatch(await answer(route, who), /"boss"/, `${route} for ${who}`);
    assert.match(await answer('printer/list', who), /Change nozzle.*Loud fan|Loud fan.*Change nozzle/, 'the texts themselves stay');
  }
});
