// Messages and background work of switched-off features: price alerts and price visits (shopping), stock hints, queue messages, the expenses line
// of the monthly report and the data the AI gets. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { createPriceCheck } from '../../layerholm/lib/inventory/purchasing.js';
import { createOrderSync } from '../../layerholm/lib/printing/queue.js';
import { createMonthlyReport } from '../../layerholm/lib/billing/monthly-report.js';
import { createBotAi } from '../../layerholm/lib/bot/bot-ai.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';

/** Empty database with the tables of the app. */
function realTables() {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  return db;
}

/**
 * The notifications over a database with one empty AMS spool and one variety below its minimum stock; nothing leaves the program.
 * @param {string[]} off switched-off features
 */
function notificationsWithout(off) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE ams_units (id INTEGER PRIMARY KEY, name TEXT, printer_id INTEGER);
    CREATE TABLE printers (id INTEGER PRIMARY KEY, name TEXT, ip TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, manufacturer TEXT, material TEXT, color TEXT, status TEXT, ams_unit_id INTEGER, ams_slot INTEGER, weight_g REAL);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE sorts (manufacturer TEXT, material TEXT, color TEXT, min_stock INTEGER);
    INSERT INTO spools VALUES (1, 'Acme', 'PLA', 'Rot', 'open', 1, 1, 1000); INSERT INTO sorts VALUES ('Acme', 'PETG', 'Blau', 2)`);
  const fired = [], listed = [];
  const notifications = createNotifications(/** @type {any} */ ({ db, today: () => '2026-12-25', effRemaining: () => 5, spoolLabel: () => 'Acme PLA Rot',
    getSettings: () => ({ notify_channel: 'ntfy', notify_types: { low: false, stock: false, price: false } }),
    /** Records that the list was read. */
    listShopping: () => { listed.push(1); return []; }, featOn: (key) => !off.includes(key),
    /** Records the message. */
    getInterface: () => ({ fire: (type, key, msg) => fired.push(msg) }), eventFromNotify: () => {} }));
  return { notifications, fired, listed };
}

test('price alerts: the shopping list is not even read while shopping is off', async () => {
  const on = notificationsWithout([]), off = notificationsWithout(['shopping']);
  await on.notifications.checkPriceAlerts();
  await off.notifications.checkPriceAlerts();
  assert.equal(on.listed.length, 1);
  assert.equal(off.listed.length, 0);
});

test('stock hints name and link no switched-off page', async () => {
  const on = notificationsWithout([]), off = notificationsWithout(['shopping', 'ams']);
  await on.notifications.stockTick();
  await off.notifications.stockTick();
  assert.deepEqual(on.fired.map((m) => m.hash), ['#ams', '#purchase']);
  assert.match(on.fired[0].text, /Einkaufszettel/);
  assert.deepEqual(off.fired.map((m) => m.hash), ['#stock', '#stock']);
  assert.doesNotMatch(off.fired[0].text, /Einkaufszettel/);
});

test('price check in the background: no query at all while shopping is off', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  /** How often the shopping list is queried. @param {boolean} shopping feature on @returns {number} queries after the first tick */
  const queries = (shopping) => {
    let count = 0;
    /** Counts the queries. */
    const db = { prepare: () => { count++; return { all: () => [] }; } };
    /** Never reached: nothing is checked. */
    createPriceCheck(/** @type {any} */ ({ db, getSettings: () => ({ ui: { features: { shopping } } }), late: { checkPriceAlerts: async () => {} } }));
    t.mock.timers.tick(2 * 60 * 1000);
    return count;
  };
  assert.ok(queries(true) > 0);
  assert.equal(queries(false), 0);
});

test('a finished print reports nothing about a switched-off queue', () => {
  const db = realTables();
  /** @returns {string[]} titles of the messages */
  const messages = (queue) => {
    const sent = [], core = /** @type {any} */ ({ db, getRow: () => ({ state: 'RUNNING', printer_id: 1 }),
      queueFit: () => [{ name: 'Teil', qty: 1, printers: [{ id: 1, fits: true }] }],
      late: { prTag: () => '', featOn: (key) => key !== 'queue' || queue, notify: (type, key, msg) => sent.push(msg.title), nextPrintAfter: () => false } });
    createOrderSync(core);
    core.queueHintAfter(1);
    return sent;
  };
  assert.equal(messages(true).length, 1);
  assert.deepEqual(messages(false), []);
});

test('monthly report: the other expenses only with the costs feature', async () => {
  const db = realTables();
  // made by lib/core/maintenance.js when the app starts
  db.exec('CREATE TABLE maint_log (id INTEGER PRIMARY KEY, title TEXT, done_at TEXT, cost REAL)');
  db.exec("INSERT INTO expenses (date, category, description, price) VALUES ('2026-12-01', 'x', 'Lack', 12.5)");
  /** @returns {Promise<string>} report text */
  const report = async (costs) => {
    let body;
    /** Keeps the answer. */
    const monthly = createMonthlyReport(/** @type {any} */ ({ db, send: (res, code, data) => { body = data; },
      featOn: (key) => (key === 'costs' ? costs : !['invoicing', 'board'].includes(key)) }));
    await monthly.handleReport({}, {}, 'GET', new URL('http://x/api/comfort/report?month=2026-12'));
    return body.text;
  };
  assert.match(await report(true), /Sonstige Ausgaben/);
  assert.doesNotMatch(await report(false), /Sonstige Ausgaben/);
});

test('the AI gets no data of switched-off features', () => {
  const data = { ams: () => [{ name: 'AMS A', slot_list: [] }], costs: () => ({ total: 3 }),
    shopping: () => [{ description: 'Düse', wish: 0 }, { description: 'Traum', wish: 1 }] };
  /** @returns {string} context without the given features */
  const context = (off) => createBotAi(/** @type {any} */ ({ data, sorts: () => [], cmdPrinter: () => 'Drucker: bereit',
    featureOn: (key) => !off.includes(key) })).context();
  const all = context([]);
  for (const part of ['MEHRFARB-EINHEITEN', 'DRUCKER:', 'EINKAUF', 'Traum', 'AUSGABEN']) assert.ok(all.includes(part), part);
  const none = context(['ams', 'printing', 'shopping', 'costs']);
  for (const part of ['MEHRFARB-EINHEITEN', 'DRUCKER:', 'EINKAUF', 'AUSGABEN']) assert.ok(!none.includes(part), part);
  assert.ok(!context(['wishlist']).includes('Traum'));
});
