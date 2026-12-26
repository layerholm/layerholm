// Unit test (R47): every kind of notification the code sends is a known kind (NOTIFY_TYPES), can be switched off, and reaches an active channel.
// A kind that is sent but not listed is dropped without any error (notify() treats it as switched off) - that is how a dunning reminder got lost once.
// The kinds are collected from the calls in lib/ and server.js; the channel is a stand-in ntfy server on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { walkSource } from '../../tools/source-walk.mjs';
import { createNotifications } from '../../layerholm/lib/mail/notifications.js';
import { SECURITY_KIND } from '../../layerholm/lib/gateway/gateway-security.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/** A call that sends a notification; group 1 = the kind as a word or as the name of a constant. */
const SEND = /(?<![\w.])(?:(?:core\.)?notify(?:Quietly)?\(|quietReport\((?:core\.)?notify,)\s*('[a-z_]+'|SECURITY_KIND)\s*,/g;
/** Its `notify('new', id)` tells the app about an imported wish, not the phone. */
const NOT_A_MESSAGE = /gateway-wish-import\.js$/;

/** Kinds a source text sends. @param {string} text @returns {string[]} */
const kindsIn = (text) => [...text.matchAll(SEND)].map((m) => (m[1] === 'SECURITY_KIND' ? SECURITY_KIND : m[1].slice(1, -1)));

const SENT = [...new Set([...walkSource(path.join(ROOT, 'lib')), path.join(ROOT, 'server.js')]
  .filter((f) => f.endsWith('.js') && !NOT_A_MESSAGE.test(f)).flatMap((f) => kindsIn(fs.readFileSync(f, 'utf8'))))].sort();

/** The real notification module on an empty database; the settings are a plain object the test changes. @param {Record<string, any>} settings */
function notifications(settings) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE notify_queue (id INTEGER PRIMARY KEY, ts TEXT, type TEXT, msg TEXT)');
  return createNotifications(/** @type {any} */ ({ db, HttpError: Error,
    /** The parts that are not under test say nothing. */
    getSettings: () => settings, featOn: () => true, getInterface: () => null, eventFromNotify: () => {} }));
}

/** A ntfy server that records the titles it gets. */
async function fakeNtfy() {
  const titles = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    titles.push(JSON.parse(body).title);
    res.end('{}');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(undefined)); });
  return { titles, url: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`, close: server.close.bind(server) };
}

/** Both directions as text, so the message says which list is which. @param {string[]} sent @param {string[]} listed @returns {string} */
function differences(sent, listed) {
  const unsent = listed.filter((k) => !sent.includes(k)), unlisted = sent.filter((k) => !listed.includes(k));
  return [unsent.length ? `listed in NOTIFY_TYPES, never sent: ${unsent.join(', ')}` : '',
    unlisted.length ? `sent, not listed in NOTIFY_TYPES: ${unlisted.join(', ')}` : ''].filter(Boolean).join(' · ');
}

test('notification kinds: the message names both directions', () => {
  assert.equal(differences(['a', 'b'], ['b', 'c']), 'listed in NOTIFY_TYPES, never sent: c · sent, not listed in NOTIFY_TYPES: a');
});

// source guard: every kind word sent anywhere in the server must be listed; a new call site is only visible in the source
test('notification kinds: every kind that is sent is listed, and every listed kind is sent somewhere', () => {
  const listed = Object.keys(notifications({}).NOTIFY_TYPES).sort();
  assert.ok(SENT.length >= 20, `calls found: ${SENT.join(', ')}`);
  assert.equal(differences(SENT, listed), '');
});

test('notification kinds: each one is sent to an active channel and stays silent when switched off', async () => {
  const ntfy = await fakeNtfy();
  const settings = { notify_channel: 'ntfy', ntfy_server: ntfy.url, ntfy_topic: 'test', notify_types: {} };
  const { notify, NOTIFY_TYPES } = notifications(settings);
  try {
    for (const kind of Object.keys(NOTIFY_TYPES)) {
      settings.notify_types = { [kind]: false };
      // every kind can be switched off, only the safety messages cannot
      assert.equal(await notify(kind, null, { title: `off ${kind}` }), kind === 'safety', `${kind} switched off`);
      settings.notify_types = {};
      assert.equal(await notify(kind, null, { title: `on ${kind}` }), true, `${kind} is sent`);
    }
  } finally { ntfy.close(); }
  assert.deepEqual(ntfy.titles, Object.keys(NOTIFY_TYPES).flatMap((k) => (k === 'safety' ? [`off ${k}`, `on ${k}`] : [`on ${k}`])));
});

test('notification kinds: counter-proof, a call with an unlisted kind is collected', () => {
  assert.deepEqual(kindsIn("await notify('unlisted', key, {}); quietReport(notify, 'virus', k, {}); other.notify('new', 1);"), ['unlisted', 'virus']);
});
