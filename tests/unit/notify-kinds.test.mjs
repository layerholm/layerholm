// Every kind of notification: it arrives, once per one-time key, with its title and text; switched off under the notification settings it does not.
// Real notification module and sender; ntfy is a stand-in in this process. Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';

const got = [];
const realFetch = globalThis.fetch;
/** ntfy stand-in: keeps what was sent. @param {any} url @param {any} options @returns {Promise<Response>} */
globalThis.fetch = async (url, options) => {
  assert.ok(String(url).startsWith('http://127.0.0.1:9'), `no network in this test: ${url}`);
  got.push(`${String(url)} ${JSON.stringify(options.headers || {})} ${String(options.body)}`);
  return Response.json({ id: 'x' });
};
test.after(() => { globalThis.fetch = realFetch; });

/** The module over an empty database. @param {Record<string, boolean>} types switches of the kinds */
function build(types, features = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT); CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  const settings = { notify_channel: 'ntfy', ntfy_server: 'http://127.0.0.1:9', ntfy_topic: 'topic', notify_types: types, ui: { features } };
  /** No webhooks, no job events. */
  const nothing = () => null;
  return createNotifications(/** @type {any} */ ({ db, getSettings: () => settings, featOn: () => true, getInterface: nothing, eventFromNotify: nothing }));
}

const KINDS = Object.keys(build({}).NOTIFY_TYPES);

test('each kind arrives once with title and text', async () => {
  const notifications = build({});
  assert.ok(KINDS.length >= 29, `${KINDS.length} kinds`);
  for (const kind of KINDS) {
    got.length = 0;
    const msg = { title: `Titel-${kind}`, text: `Text-${kind}` };
    assert.equal(await notifications.notify(kind, `key:${kind}`, msg), true, kind);
    assert.equal(await notifications.notify(kind, `key:${kind}`, msg), false, `${kind}: the key is taken`);
    assert.equal(got.length, 1, `${kind}: sent once`);
    assert.ok(got[0].includes(`Titel-${kind}`) && got[0].includes(`Text-${kind}`), `${kind}: ${got[0]}`);
  }
});

test('a switched-off kind sends nothing, the others still do', async () => {
  for (const kind of KINDS.filter((k) => k !== 'safety')) { // safety messages cannot be switched off (safety-messages.test.mjs)
    got.length = 0;
    const notifications = build({ [kind]: false });
    assert.equal(await notifications.notify(kind, null, { title: 'T', text: 'x' }), false, kind);
    assert.equal(got.length, 0, kind);
    const other = KINDS.find((k) => k !== kind);
    assert.equal(await notifications.notify(other, null, { title: 'T', text: 'x' }), true, `${kind} off, ${other} on`);
  }
});

test('with the feature „Benachrichtigungen“ off nothing goes to ntfy or Telegram', async () => {
  got.length = 0;
  const notifications = build({}, { notify: false });
  assert.equal(await notifications.notify('print', null, { title: 'T', text: 'x' }), false);
  assert.equal(got.length, 0);
  assert.equal(notifications.notifyConfig().channel, 'off', 'so the bot does not poll either');
});
