// Single cases of the notification queues, next to the random sequences (notify-sequences, webhook-sequences):
// no repeat after an outage (f13c-1), a kind that was switched off stays silent (f13c-5), a webhook message is taken and queued as one.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { settle, webhookApp } from './queue-sequences.helpers.mjs';
import { pauseOver } from '../pause-over.mjs';

const realFetch = globalThis.fetch;
/** @type {string[]} */
let got = [];
let down = false;
/** The stand-in for every receiver. @param {any} url @param {any} options */
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(String(options.body));
  if (!down) got.push(String(body.title ?? body.text ?? body.caption));
  return down ? Response.json({ ok: false, error_code: 500, description: 'down' }, { status: 500 }) : Response.json({ ok: true, result: {} });
};
test.after(() => { globalThis.fetch = realFetch; });
/** The failed sends are expected: nothing is printed. */
console.error = () => {};

/** A database with the two tables of the queues. @returns {DatabaseSync} */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  return db;
}

/** Every feature is on. @returns {boolean} */
function yes() { return true; }
/** No webhooks, no job log. @returns {null} */
function nothing() { return null; }

/** Notifications through Telegram with the given extra settings. @param {DatabaseSync} db @param {Record<string, any>} [settings] */
function notifications(db, settings = {}) {
  /** Telegram plus what the case sets. */
  const getSettings = () => ({ notify_channel: 'telegram', tg_token: '1:abc', tg_chat: '42', ...settings });
  return createNotifications(/** @type {any} */ ({ db, getSettings, featOn: yes, getInterface: nothing, eventFromNotify: nothing }));
}

test('a message that failed goes out once, together with the next one', async () => {
  got = []; down = true;
  const db = database(), app = notifications(db);
  await app.notify('print', 'first', { title: 'A', text: 'x' });
  down = false;
  pauseOver(db);
  await app.notify('print', 'second', { title: 'B', text: 'x' });
  await app.flushQuiet();
  await settle();
  assert.equal(got.length, 2, got.join(' | '));
  assert.match(got[0], /A/);
  assert.match(got[1], /B/);
});

test('a kind switched off while its message waits: nothing is sent, and it can be reported again later', async () => {
  got = []; down = true;
  const db = database(), types = {};
  const app = notifications(db, { notify_types: types });
  await app.notify('print', 'once', { title: 'A', text: 'x' });
  types.print = false;
  down = false;
  pauseOver(db);
  await app.flushQuiet();
  assert.deepEqual(got, []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notify_queue').get().n, 0);
  types.print = true;
  await app.notify('print', 'once', { title: 'A', text: 'x' });
  await settle();
  assert.equal(got.length, 1);
});

/** The webhook side with one receiver. @param {DatabaseSync} db */
function webhooks(db) {
  const app = webhookApp(db);
  db.prepare('INSERT OR REPLACE INTO webhooks (id, name, url, secret) VALUES (1, ?, ?, ?)').run('one', 'http://stand-in.invalid/x', 's');
  return app;
}

test('webhook: a kind no longer chosen is dropped instead of sent later', async () => {
  got = []; down = true;
  const db = database(), app = webhooks(db);
  app.fire('wish', 'k', { title: 'A', text: 'x' });
  await settle();
  db.prepare('UPDATE webhooks SET events = ?').run('["print"]');
  down = false;
  pauseOver(db);
  await app.flush();
  assert.deepEqual(got, []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM alert_state WHERE key GLOB 'hook:*' OR key = 'w:k'").get().n, 0);
});

test('webhook: the one-time key is only taken together with the waiting message', async () => {
  const db = database(), app = webhooks(db);
  db.exec("CREATE TRIGGER no_hook BEFORE INSERT ON alert_state WHEN NEW.key GLOB 'hook:*' BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  assert.throws(() => app.fire('wish', 'k', { title: 'A', text: 'x' }), /disk full/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM alert_state WHERE key = 'w:k'").get().n, 0);
});

test('webhook: a message that arrives while a run is ending does not wait for the next minute', async () => {
  down = false;
  for (let ticks = 0; ticks <= 40; ticks++) {
    got = [];
    const app = webhooks(database());
    app.fire('wish', null, { title: 'm1', text: 'x' });
    for (let i = 0; i < ticks; i++) await null;
    app.fire('wish', null, { title: 'm2', text: 'x' });
    await settle();
    assert.deepEqual(got, ['m1', 'm2'], `${ticks} steps after the first`);
  }
});
