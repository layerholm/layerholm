// Sign-in for AI assistants: what only a moved clock or a fake shows (lifetime of codes and connections, limits, address rules).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL } from '../helpers.mjs';

const { createFlows } = await import(`${APP_URL}/lib/auth/assistant-flows.js`);
const { createAssistantStore, MAX_CLIENTS } = await import(`${APP_URL}/lib/auth/assistant-store.js`);
const { createAssistantOauth } = await import(`${APP_URL}/lib/auth/assistant-oauth.js`);
const { redirectAllowed, redirectRegistered, issuerOf, passMark } = await import(`${APP_URL}/lib/auth/assistant-rules.js`);

/**
 * A clock a test can move.
 */
function clock() {
  let t = 1_000_000_000_000;
  /** Move the clock. @param {number} ms */
  const add = (ms) => { t += ms; };
  return Object.assign(() => t, { add });
}
const ONE_MINUTE_MS = 60 * 1000; // written out: the test must notice a longer lifetime
/** A database with the one account the store looks at. */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, pass TEXT, blocked_at TEXT); INSERT INTO users VALUES (1, 'a', 'admin', 'p', NULL)");
  return db;
}
const approval = { clientId: 'c', name: 'Probe', redirectHost: 'x', userId: 1, passMark: passMark('p'), scope: 'read', resource: 'https://a.example/mcp' };

test('a code is valid for one minute', () => {
  const now = clock(), flows = createFlows(now);
  const late = flows.code({}), intime = flows.code({});
  now.add(ONE_MINUTE_MS - 1);
  assert.equal(flows.take(intime).reused, false);
  now.add(1);
  assert.equal(flows.take(late), null);
});

test('a connection nobody used for 90 days ends', () => {
  const now = clock(), store = createAssistantStore(database(), now);
  const { access, refresh } = store.connections.create(approval);
  now.add(61 * 60 * 1000);
  assert.equal(store.connections.byAccess(access), null, 'access token after one hour');
  now.add(89 * 24 * 3600 * 1000);
  assert.ok(store.connections.byRefresh(refresh).grant, 'still there');
  now.add(2 * 24 * 3600 * 1000);
  assert.equal(store.connections.byRefresh(refresh).grant, null);
});

test('the list of registrations is bounded, unused ones run out', () => {
  const now = clock(), store = createAssistantStore(database(), now);
  const first = store.clients.add('first', ['https://x/cb']);
  store.connections.create({ ...approval, clientId: first });
  for (let i = 1; i < MAX_CLIENTS; i++) assert.ok(store.clients.add(`n${i}`, ['https://x/cb']));
  assert.equal(store.clients.add('one too many', ['https://x/cb']), null);
  now.add(16 * 60 * 1000);
  assert.ok(store.clients.add('room again', ['https://x/cb']), 'full list: unused entries of a quarter of an hour ago go');
  assert.ok(store.clients.get(first), 'a connected assistant stays');
});

test('a program on this computer may change its port, nothing else', () => {
  const known = ['http://localhost:4567/cb', 'http://127.0.0.1/cb', 'https://a.example/cb'];
  for (const uri of ['http://localhost:4567/cb', 'http://localhost:9/cb', 'http://localhost/cb', 'http://127.0.0.1:81/cb', 'https://a.example/cb']) {
    assert.equal(redirectRegistered(known, uri), true, uri);
  }
  for (const uri of ['https://a.example:444/cb', 'https://a.example/cb/', 'http://localhost:9/other', 'http://localhost:9/cb?x=1', 'http://[::1]:9/cb',
    'https://localhost:9/cb', 'http://a.example/cb', 'http://localhost.evil.example:9/cb', 'http://u@localhost:9/cb', null]) {
    assert.equal(redirectRegistered(known, uri), false, String(uri));
  }
});

test('redirect addresses: https or this computer only', () => {
  for (const uri of ['https://a.example/cb', 'http://localhost:1234/cb', 'http://127.0.0.1/cb', 'http://[::1]:5/cb']) assert.equal(redirectAllowed(uri), true, uri);
  for (const uri of ['http://a.example/cb', 'http://localhost.evil.example/cb', 'https://a.example/cb#f', 'https://u@a.example/', 'custom:/cb', 'data:text/html,x',
    'https://a.example/c b', '', null, `https://a.example/${'x'.repeat(400)}`]) assert.equal(redirectAllowed(uri), false, String(uri));
  assert.equal(issuerOf({ headers: { host: 'evil.example/x"' } }), '');
  assert.equal(issuerOf({ headers: { host: 'Lager.example:443' } }), 'https://lager.example');
});

test('API keys keep their way at /mcp, also those of earlier versions', async () => {
  /** Switched on, and the request came over HTTPS. */
  const yes = () => true;
  const { mcpAccess } = createAssistantOauth({ store: createAssistantStore(database()), flows: createFlows(), offered: yes, secure: yes, log: console.log });
  const { BEARER_KEY_PATTERN } = await import(`${APP_URL}/lib/util/api-key-format.js`);
  const old = (await import(`${APP_URL}/lib/util/legacy/key-prefixes.json`, { with: { type: 'json' } })).default.old;
  for (const prefix of ['lh_', ...old]) {
    const authorization = `Bearer ${prefix}${'a'.repeat(43)}`;
    assert.ok(BEARER_KEY_PATTERN.test(authorization));
    assert.equal(mcpAccess({ headers: { host: 'a.example', authorization } }), null, prefix);
  }
});
