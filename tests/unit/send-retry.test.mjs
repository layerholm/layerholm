// Messages and webhooks that could not be sent are tried again, not twice

import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { pauseOver } from '../pause-over.mjs';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { createInterface } from '../../layerholm/lib/core/interface.js';
import { PACE_MINUTES, paceOf } from '../../layerholm/lib/mail/retry-pace.js';
import { waitUntil } from '../helpers.mjs';
import { clock, logOf, receiver, database, WEB } from '../send-harness.mjs';
import { QUEUE_MAX_DAYS, QUEUE_MAX_DAYS_URGENT, DAY_MS } from '../../layerholm/lib/mail/notify-queue.js';
import { namesInLogDelete } from '../../layerholm/lib/guests/guest-workshop.js';
import { sendToLamp } from '../../layerholm/lib/printers/status-light.js';

// ---------- notify retry ----------
// A message that cannot be sent is neither lost nor sent twice, also when it has a one-time key and also across a restart.
// Real notification module, real stock check as the producer, database on disk, local ntfy fake that can be switched off.
// Control: before, a normal message with a key released the key and was forgotten; only callers that ran again repeated it,
// so "Wieder lieferbar" or "Trocknen fertig" were lost.

/** Local ntfy fake, closed after the test: `up` decides whether it accepts; `titles` collects what arrived. */
async function ntfyFake(t) {
  const fake = { up: false, titles: /** @type {string[]} */ ([]), url: '' };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (fake.up) fake.titles.push(JSON.parse(body).title);
      res.writeHead(fake.up ? 200 : 503).end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  fake.url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  t.after(server.close.bind(server));
  return fake;
}

/** Database file with the two tables of the notifications, and a variety below its minimum stock. @returns {string} path */
function databaseNotify() {
  const file = path.join(tempDir('notify-retry-'), 'a.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT NOT NULL, type TEXT, msg TEXT NOT NULL);
    CREATE TABLE spools (id INTEGER PRIMARY KEY, status TEXT, ams_unit_id INTEGER);
    CREATE TABLE ams_units (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE sorts (manufacturer TEXT, material TEXT, color TEXT, min_stock INTEGER);
    INSERT INTO sorts VALUES ('Bambu', 'PLA', 'Rot', 2)`);
  db.close();
  return file;
}

/** A freshly started app on the database: the notification module. @param {string} file @param {string} server @param {object} [more] settings */
function start(file, server, more = {}) {
  const db = new DatabaseSync(file);
  const settings = { notify_channel: 'ntfy', ntfy_server: server, ntfy_topic: 'retry_test', ...more };
  /** The other parts of the app play no part here. */
  const nothing = () => null;
  const deps = { db, getSettings: () => settings, featOn: () => true, getInterface: nothing, eventFromNotify: nothing, listShopping: Array, effRemaining: nothing,
    spoolLabel: String, today: () => '2026-12-23' };
  const notifications = createNotifications(/** @type {any} */ (deps));
  /** Waiting messages. */
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n;
  /** End of the app process. */
  const stop = () => db.close();
  return { db, notifications, count, stop };
}

test('Dienst aus, Neustart, Dienst wieder da: die Meldung kommt genau einmal', async (t) => {
  const fake = await ntfyFake(t), file = databaseNotify();
  let app = start(file, fake.url);
  await app.notifications.stockTick(); // send fails
  await app.notifications.stockTick(); // next tick of the producer: must not add a second one
  assert.equal(await app.notifications.notify('price', 'price:b:1:2026-12-23', { title: '✅ Wieder lieferbar', text: 'PLA' }), false); // a producer that runs once
  assert.equal(app.count(), 2);
  app.stop();
  app = start(file, fake.url); // restart, service still off
  await app.notifications.flushQuiet();
  await app.notifications.stockTick();
  assert.equal(app.count(), 2);
  fake.up = true;
  pauseOver(app.db);
  await app.notifications.flushQuiet();
  await app.notifications.flushQuiet();
  await app.notifications.stockTick();
  assert.equal(await app.notifications.notify('price', 'price:b:1:2026-12-23', { title: '✅ Wieder lieferbar', text: 'PLA' }), false);
  assert.equal(app.count(), 0);
  assert.deepEqual(fake.titles.map((t) => t.replace(/^(🌙 )?\d{1,2}:\d{2} · /, '')), ['📦 Mindestbestand unterschritten', '✅ Wieder lieferbar']);
  app.stop();
});

test('gleicher Schlüssel nach Freigabe: in der Warteschlange steht nur der neue Text', async (t) => {
  const fake = await ntfyFake(t), file = databaseNotify();
  const app = start(file, fake.url);
  await app.notifications.notify('stock', 'part:1:3', { title: 'Kleinteil', text: 'noch 3' });
  app.notifications.clearNotify('part:1:3');
  await app.notifications.notify('stock', 'part:1:3', { title: 'Kleinteil', text: 'noch 3, neu' });
  const rows = app.db.prepare('SELECT msg FROM notify_queue').all().map((r) => JSON.parse(r.msg).text);
  assert.deepEqual(rows, ['noch 3, neu']);
  app.stop();
});

test('nach drei Tagen verworfen: der Schlüssel ist wieder frei, der anhaltende Zustand wird neu gemeldet', async (t) => {
  const fake = await ntfyFake(t), file = databaseNotify();
  const app = start(file, fake.url);
  await app.notifications.stockTick();
  app.db.prepare('UPDATE notify_queue SET ts = ?').run(new Date(Date.now() - 4 * 86400000).toISOString());
  await app.notifications.flushQuiet();
  assert.equal(app.count(), 0);
  fake.up = true;
  await app.notifications.stockTick();
  assert.deepEqual(fake.titles, ['📦 Mindestbestand unterschritten']);
  app.stop();
});

/** ntfy fake that keeps a request open until `answer` is called. @param {import('node:test').TestContext} t */
async function slowFake(t) {
  const arrived = Promise.withResolvers();
  let held = /** @type {import('node:http').ServerResponse|null} */ (null);
  /** Answer the request that is held. */
  const answer = () => held?.writeHead(200).end('{}');
  const fake = { titles: /** @type {string[]} */ ([]), url: '', arrived: arrived.promise, answer };
  const server = http.createServer(async (req, res) => {
    fake.titles.push(JSON.parse(Buffer.concat(await req.toArray()).toString()).title);
    held = res;
    arrived.resolve(undefined);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  fake.url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  t.after(() => { server.closeAllConnections(); server.close(); });
  return fake;
}

test('the process is killed while sending: the message with a one-time key goes out after the next start', async (t) => {
  const slow = await slowFake(t), up = await ntfyFake(t), file = databaseNotify();
  up.up = true;
  const script = `import { DatabaseSync } from 'node:sqlite';
    const { createNotifications } = await import(${JSON.stringify(new URL('../../layerholm/lib/mail/notifications.js', import.meta.url).href)});
    const n = createNotifications({ db: new DatabaseSync(${JSON.stringify(file)}), getInterface: Boolean, eventFromNotify: Boolean, featOn: () => true, today: () => '2026-12-23',
      getSettings: () => ({ notify_channel: 'ntfy', ntfy_server: ${JSON.stringify(slow.url)}, ntfy_topic: 'retry_test' }) });
    await n.notify('price', 'price:b:1:2026-12-23', { title: 'Back in stock', text: 'PLA' });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'ignore' });
  await slow.arrived;
  const gone = once(child, 'exit');
  child.kill('SIGKILL');
  await gone;
  const app = start(file, up.url);
  assert.equal(app.count(), 1, 'the message is in the queue');
  assert.equal(await app.notifications.notify('price', 'price:b:1:2026-12-23', { title: 'Back in stock', text: 'PLA' }), false, 'its key stays taken');
  await app.notifications.flushQuiet();
  await app.notifications.flushQuiet();
  assert.equal(up.titles.length, 1);
  assert.equal(app.count(), 0);
  app.stop();
});

test('a message still on its way is not sent a second time by the queue run', async (t) => {
  const fake = await slowFake(t), file = databaseNotify();
  const app = start(file, fake.url);
  const sent = app.notifications.notify('price', 'price:b:2:2026-12-23', { title: 'Back in stock', text: 'PETG' });
  await fake.arrived;
  await app.notifications.flushQuiet();
  fake.answer();
  assert.equal(await sent, true);
  assert.deepEqual(fake.titles, ['Back in stock']);
  assert.equal(app.count(), 0);
  app.stop();
});

// ---------- send pace ----------
// A receiver that keeps refusing: the pauses between the attempts grow (1, 5, 15, 60 minutes), the order is kept, the log gets one line
// for the first failure, one for another reason and one for a message given up, and after a success everything that waits goes out at once.
// Real webhook and notification modules; the receivers are local servers. The clock is moved, no test waits for minutes.

/** The webhooks on a database (a second call on the same one is a restart). @param {import('node:sqlite').DatabaseSync} db */
const hooks = (db) => createInterface(/** @type {any} */ ({ db, HttpError: Error, featOn: () => true, ...WEB }));

/** Wait until the last call of the webhook is noted and nothing is on its way. @param {{ got: string[] }} r @param {number} n */
async function arrived(r, n) {
  assert.ok(await waitUntil(() => r.got.length >= n), `${n} calls, got ${r.got.length}`);
  await new Promise((ok) => setImmediate(ok));
}

/** A webhook to the receiver with one refused message. @param {import('node:test').TestContext} t */
async function refusing(t) {
  const move = clock(t), log = logOf(t), r = await receiver(t), db = database(), it = hooks(db);
  db.prepare("INSERT INTO webhooks (name, url, secret) VALUES ('w', ?, 's')").run(r.url);
  r.mode = 500;
  it.fire('printer', null, { title: 'first', text: '' });
  await arrived(r, 1);
  assert.ok(await waitUntil(() => paceOf(db, 'hook:1')));
  return { move, log, r, db, it };
}

test('webhook: the pauses grow to an hour, and only the first failure and another reason are logged', async (t) => {
  const { move, log, r, db, it } = await refusing(t);
  let calls = 1;
  for (const minutes of [1, 5, 15, 60, 60]) {
    move(minutes - 0.2); // a little early
    await it.flush();
    assert.equal(r.got.length, calls, `no attempt before ${minutes} minutes are over`);
    move(0.2);
    await it.flush();
    assert.equal(r.got.length, ++calls, `attempt after ${minutes} minutes`);
  }
  assert.deepEqual(PACE_MINUTES, [1, 5, 15, 60]);
  assert.equal(log.length, 1, log.join('\n'));
  r.mode = 404;
  move(60);
  await it.flush();
  assert.equal(log.length, 2);
  assert.match(log[1], /404/);
  db.prepare("UPDATE alert_state SET value = json_set(value, '$.ts', ?) WHERE key GLOB 'hook:*'").run(new Date(Date.now() - 4 * 86400000).toISOString());
  await it.flush();
  assert.match(log.at(-1) ?? '', /verworfen.*first/);
  assert.equal(log.length, 3);
});

test('webhook: order is kept, a success sends the rest at once, and the pace outlasts a restart', async (t) => {
  const { move, r, db } = await refusing(t);
  const again = hooks(db); // restart
  await again.flush();
  assert.equal(r.got.length, 1, 'the restart does not reset the pause');
  const planned = paceOf(db, 'hook:1');
  again.fire('printer', null, { title: 'second', text: '' });
  await arrived(r, 2);
  await waitUntil(() => db.prepare('SELECT last_status FROM webhooks').get().last_status);
  assert.deepEqual(paceOf(db, 'hook:1'), planned, 'an attempt before its time does not lengthen the pause');
  assert.deepEqual(r.got, ['first', 'first'], 'a new message tries the oldest one, not itself');
  r.mode = 200;
  again.fire('printer', null, { title: 'third', text: '' });
  assert.ok(await waitUntil(() => r.taken.length === 3));
  assert.deepEqual(r.taken, ['first', 'second', 'third']);
  move(120);
  await again.flush();
  assert.equal(r.taken.length, 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM alert_state').get().n, 0);
});

test('webhook: an urgent message is tried although an older one is stuck', async (t) => {
  const { r, it } = await refusing(t);
  it.fire('printer', null, { title: 'alarm', text: '', urgent: true });
  await arrived(r, 3);
  assert.deepEqual(r.got, ['first', 'first', 'alarm']);
});

test('webhook: after changing or testing the webhook, what waits goes out without the pause', async (t) => {
  const { r, db, it } = await refusing(t);
  r.mode = 200;
  const answer = { status: 0, body: /** @type {any} */ (null) };
  /** Keep the answer of the route. */
  const send = (_res, status, body) => Object.assign(answer, { status, body });
  const api = createInterface(/** @type {any} */ ({ db, HttpError: Error, featOn: () => true, ...WEB, send }));
  await api.handle({ method: 'POST' }, {}, ['interface', 'hooks', '1', 'test'], { role: 'admin' });
  assert.equal(answer.body.status, 'ok 200');
  assert.ok(await waitUntil(() => r.taken.includes('first')));
  r.mode = 500;
  it.fire('printer', null, { title: 'fourth', text: '' });
  assert.ok(await waitUntil(() => paceOf(db, 'hook:1')));
  await api.handle({ method: 'PUT' }, {}, ['interface', 'hooks', '1'], { role: 'admin' });
  assert.equal(paceOf(db, 'hook:1'), null);
});

/** The phone notifications (ntfy) on a database. @param {import('node:sqlite').DatabaseSync} db @param {string} server */
const phone = (db, server) => createNotifications(/** @type {any} */ ({ db, featOn: () => true, getInterface: () => null, eventFromNotify: () => {},
  getSettings: () => ({ notify_channel: 'ntfy', ntfy_server: server, ntfy_topic: 'pace_test' }) }));

test('phone: pauses grow, one log line, and a restart keeps reason and pace', async (t) => {
  const move = clock(t), log = logOf(t), r = await receiver(t), db = database(), app = phone(db, r.base);
  r.mode = 500;
  await app.notify('print', null, { title: 'first', text: '' });
  for (const minutes of [1, 5, 15, 60]) {
    const before = r.got.length;
    move(minutes - 0.2);
    await app.flushQuiet();
    assert.equal(r.got.length, before, `no attempt before ${minutes} minutes are over`);
    move(0.2);
    await app.flushQuiet();
    assert.equal(r.got.length, before + 1);
  }
  assert.equal(log.length, 1, log.join('\n'));
  const restarted = phone(db, r.base);
  assert.match(String(restarted.lastError()), /500|ntfy/i, 'the reason is still shown after a restart');
  await restarted.flushQuiet();
  assert.equal(r.got.length, 5, 'the restart does not reset the pause');
});

test('phone: order kept, urgent goes at once, the success brings the rest', async (t) => {
  clock(t);
  logOf(t);
  const r = await receiver(t), db = database(), app = phone(db, r.base);
  r.mode = 500;
  await app.notify('print', null, { title: 'first', text: '' });
  await app.notify('print', null, { title: 'second', text: '' });
  assert.deepEqual(r.got, ['first', 'first'], 'the new message waits behind the old one, which is tried once');
  await app.notify('hms', null, { title: 'alarm', text: '', urgent: true });
  assert.deepEqual(r.got.slice(2), ['alarm'], 'urgent does not wait');
  r.mode = 200;
  await app.notify('print', null, { title: 'third', text: '' });
  assert.deepEqual(r.taken, ['first', 'second', 'alarm', 'third'], 'the order in which they came');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 0);
  assert.equal(app.lastError(), null);
});

test('phone: an urgent message that succeeds brings the waiting ones with it, a message given up is logged', async (t) => {
  clock(t);
  const log = logOf(t), r = await receiver(t), db = database(), app = phone(db, r.base);
  r.mode = 500;
  await app.notify('print', null, { title: 'first', text: '' });
  r.mode = 200;
  await app.notify('hms', null, { title: 'alarm', text: '', urgent: true });
  assert.ok(await waitUntil(() => r.taken.length === 2), r.taken.join());
  assert.deepEqual(r.taken, ['alarm', 'first']);
  r.mode = 500;
  await app.notify('print', null, { title: 'stale', text: '' });
  db.prepare('UPDATE notify_queue SET ts = ?').run(new Date(Date.now() - 4 * 86400000).toISOString());
  await app.flushQuiet();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 0);
  assert.match(log.join('\n'), /verworfen.*stale/);
});

// ---------- webhook retry ----------
// Webhooks with a key wait and are sent again until the receiver answers with success (lib/core/interface.js, webhook-queue.js),
// against a receiver that rejects, hangs, breaks off or answers. Also the time limits of webhook and status lamp.

/** Receiver with switchable behaviour: 'ok', a status number, 'silent' (never answers), 'cut' (breaks off). @param {import('node:test').TestContext} t */
async function receiverWebhook(t) {
  const r = { mode: /** @type {string|number} */ ('ok'), got: /** @type {any[]} */ ([]), url: '', host: '' };
  const srv = http.createServer((q, res) => {
    let body = '';
    q.on('data', (d) => { body += d; });
    q.on('end', () => {
      r.got.push(JSON.parse(body));
      if (r.mode === 'silent') return;
      if (r.mode === 'cut') return void q.socket.destroy();
      res.writeHead(r.mode === 'ok' ? 200 : Number(r.mode)); res.end('{"success":true}');
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  r.host = `127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (srv.address()).port}`;
  r.url = `http://${r.host}/hook`;
  return r;
}

/** The interface on a database of its own. @param {DatabaseSync} [db] */
function open(db = new DatabaseSync(':memory:')) {
  db.exec('CREATE TABLE IF NOT EXISTS alert_state (key TEXT PRIMARY KEY, value TEXT)');
  /** No web server behind it: nothing to send or to read. */
  const it = createInterface({ db: /** @type {any} */ (db), HttpError: /** @type {any} */ (Error), send: () => {}, readBody: async () => ({}), featOn: () => true,
    /** No event log; two message kinds. */
    logEvent: () => {}, notifyTypes: () => ({ printer: 'Drucker', wish: 'Wunsch' }), appUrl: () => 'http://app' });
  return { db, it };
}
/** Add a webhook. @param {DatabaseSync} db @param {string} url */
const hookAdd = (db, url) => db.prepare("INSERT INTO webhooks (name, url, secret) VALUES ('w', ?, 's')").run(url);
/** Waiting rows. @param {DatabaseSync} db */
const waiting = (db) => db.prepare("SELECT key, value FROM alert_state WHERE key GLOB 'hook:*'").all();
/** The one-time marker of a key. @param {DatabaseSync} db */
const marker = (db) => db.prepare("SELECT value FROM alert_state WHERE key = 'w:k1'").get()?.value;
const MSG = { title: 'Fertig', text: 'Der <b>Druck</b> ist fertig', hash: '#x' };

for (const mode of [500, 'cut', 401]) {
  test(`Webhook mit Schlüssel, Empfänger ${mode}: Meldung wartet, kommt später an und dann nie wieder`, async (t) => {
    const r = await receiverWebhook(t), { db, it } = open();
    hookAdd(db, r.url);
    r.mode = mode;
    it.fire('printer', 'k1', MSG);
    assert.ok(await waitUntil(() => r.got.length === 1));
    await waitUntil(() => db.prepare('SELECT last_status FROM webhooks').get().last_status);
    assert.equal(waiting(db).length, 1);
    r.mode = 'ok';
    pauseOver(db);
    await it.flush();
    assert.equal(r.got.length, 2);
    assert.deepEqual(r.got[1], r.got[0]); // same key and time: the receiver can recognise a repeat
    assert.equal(waiting(db).length, 0);
    await it.flush();
    it.fire('printer', 'k1', MSG);
    await it.flush();
    assert.equal(r.got.length, 2);
    assert.match(marker(db), /^sent:/);
  });
}

test('Webhook: nach einem Neustart wird die wartende Meldung nachgeholt, zwei Läufe zugleich senden nicht doppelt', async (t) => {
  const r = await receiverWebhook(t), first = open();
  hookAdd(first.db, r.url);
  r.mode = 503;
  first.it.fire('printer', null, MSG);
  assert.ok(await waitUntil(() => r.got.length === 1));
  await waitUntil(() => first.db.prepare('SELECT last_status FROM webhooks').get().last_status);
  r.mode = 'ok';
  const second = open(first.db);
  pauseOver(first.db);
  await Promise.all([second.it.flush(), second.it.flush()]);
  assert.equal(r.got.length, 2);
  assert.equal(waiting(first.db).length, 0);
});

/** A message that stays undelivered and is then older than its deadline. @param {import('node:test').TestContext} t @param {boolean} urgent @param {number} days */
async function aged(t, urgent, days) {
  const r = await receiverWebhook(t), { db, it } = open();
  hookAdd(db, r.url);
  r.mode = 500;
  it.fire('printer', 'k1', { ...MSG, urgent });
  await waitUntil(() => db.prepare('SELECT last_status FROM webhooks').get().last_status);
  const row = waiting(db)[0];
  db.prepare('UPDATE alert_state SET value = ? WHERE key = ?').run(JSON.stringify({ ...JSON.parse(row.value), ts: new Date(Date.now() - days * DAY_MS).toISOString() }), row.key);
  pauseOver(db);
  await it.flush();
  return { db, got: r.got };
}

test('Webhook: nach der Frist wird verworfen und der Schlüssel wieder frei, dringende warten länger', async (t) => {
  const old = await aged(t, false, QUEUE_MAX_DAYS + 1);
  assert.equal(waiting(old.db).length, 0);
  assert.equal(marker(old.db), undefined);
  assert.equal(old.got.length, 1);
  const urgent = await aged(t, true, QUEUE_MAX_DAYS + 1);
  assert.equal(waiting(urgent.db).length, 1);
  assert.equal(urgent.got.length, 2);
  const tooOld = await aged(t, true, QUEUE_MAX_DAYS_URGENT + 1);
  assert.equal(waiting(tooOld.db).length, 0);
});

test('Webhook gelöscht oder Gast gelöscht: die wartende Meldung verschwindet', async (t) => {
  const r = await receiverWebhook(t), { db, it } = open();
  hookAdd(db, r.url);
  r.mode = 500;
  it.fire('wish', 'k1', { title: 'Wunsch', text: 'Anna: ein Halter' });
  it.fire('wish', 'k2', { title: 'Wunsch', text: 'Max: ein Halter' });
  await waitUntil(() => r.got.length === 2);
  namesInLogDelete(/** @type {any} */ (db), ['Anna']);
  assert.deepEqual(waiting(db).map((x) => JSON.parse(x.value).payload.key), ['k2']);
  db.exec('DELETE FROM webhooks');
  await it.flush();
  assert.equal(waiting(db).length, 0);
});

test('Webhook ohne Antwort: nach der Zeitgrenze „antwortet nicht“ und die Meldung wartet', { timeout: 30000 }, async (t) => {
  const r = await receiverWebhook(t), { db, it } = open();
  hookAdd(db, r.url);
  r.mode = 'silent';
  const start = Date.now();
  it.fire('printer', 'k1', MSG);
  assert.ok(await waitUntil(() => db.prepare('SELECT last_status FROM webhooks').get().last_status, 20000));
  assert.equal(db.prepare('SELECT last_status FROM webhooks').get().last_status, 'antwortet nicht');
  assert.ok(Date.now() - start >= 7000, 'the limit of 8 s applied');
  assert.equal(waiting(db).length, 1);
});

test('Statuslicht ohne Antwort: Fehler mit Grund nach der Zeitgrenze', { timeout: 30000 }, async (t) => {
  const r = await receiverWebhook(t);
  r.mode = 'silent';
  const start = Date.now();
  await assert.rejects(sendToLamp(r.host, { on: true }), /^Error: Lampe: keine Antwort in der vorgegebenen Zeit\. Prüf die Adresse/);
  assert.ok(Date.now() - start >= 2500 && Date.now() - start < 10000);
});
