// The "spool almost empty" message: at the limit (not only below), once until the spool is clearly full again, and it counts
// only stored spools as spare.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';

/** Local ntfy fake that collects the texts, closed after the test. @param {import('node:test').TestContext} t */
async function ntfyFake(t) {
  const fake = { texts: /** @type {string[]} */ ([]), url: '' };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => { fake.texts.push(JSON.parse(body).message); res.end('{}'); });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  fake.url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  t.after(server.close.bind(server));
  return fake;
}
/** Database with one spool in the AMS, a twin in another slot and a twin in storage. @returns {DatabaseSync} */
function stock() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT NOT NULL, type TEXT, msg TEXT NOT NULL);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, status TEXT, ams_unit_id INTEGER, ams_slot INTEGER, is_sample INTEGER, weight_g INTEGER,
      remaining_g REAL, manufacturer TEXT, material TEXT, color TEXT);
    CREATE TABLE ams_units (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE sorts (manufacturer TEXT, material TEXT, color TEXT, min_stock INTEGER);
    INSERT INTO ams_units VALUES (1, 'AMS');
    INSERT INTO spools VALUES (1, 'opened', 1, 1, 0, 1000, 100, 'Sunlu', 'PLA', 'Rot'), (2, 'opened', 1, 2, 0, 1000, 900, 'Sunlu', 'PLA', 'Rot'),
      (3, 'new', NULL, NULL, 0, 1000, 1000, 'Sunlu', 'PLA', 'Rot')`);
  return db;
}

test('low spool: reported at the limit, once, with the stored spare spools', async (t) => {
  const fake = await ntfyFake(t), db = stock();
  /** The other parts of the app play no part here. */
  const nothing = () => null;
  const settings = { notify_channel: 'ntfy', ntfy_server: fake.url, ntfy_topic: 'low_test', notify_low_g: 100 };
  const app = createNotifications(/** @type {any} */ ({ db, getSettings: () => settings, featOn: () => true, getInterface: nothing, eventFromNotify: nothing,
    listShopping: Array, effRemaining: (spool) => spool.remaining_g, spoolLabel: () => 'Rot', today: () => '2026-12-24' }));
  /** The spool in the first slot holds this much, then the app looks. @param {number} grams */
  const look = async (grams) => {
    db.prepare('UPDATE spools SET remaining_g = ? WHERE id = 1').run(grams);
    await app.stockTick();
  };
  await look(100);
  assert.equal(fake.texts.length, 1, 'exactly at the limit it is low');
  assert.match(fake.texts[0], /nur noch 100 g\. Im Lager: 1 Rolle\./, 'the spool in the other slot is no spare');
  await look(120);
  await look(90);
  assert.equal(fake.texts.length, 1, 'a little above the limit does not arm the message again');
  await look(400);
  await look(90);
  assert.equal(fake.texts.length, 2, 'clearly full again, then low: a new message');
  db.close();
});
