// Sync protocol 10 and 11 at the border: signature and version check per dialect, the translation at the gateway (mixed dialect, levels of protection, answers) and
// the negotiation of the app: it starts with 11, goes down to 10 and 9 against an older gateway and up again after its update. The German dialect 9 is in
// sync-dialect-legacy.test.mjs. Counter-checks: a request that claims another number than its path allows, a German name in an English body, a pinned app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayClient } from '../../layerholm/lib/gateway/gateway-client.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { answerToDialect, bodyToInternal, protocolMismatchBody, syncRoute, urlToInternal } from '../../layerholm/gateway/lib/sync-dialect.js';
import { COMMAND_TABLE, KEY_TABLE, headerNames, keysToWire9, valuesToWire10 } from '../../layerholm/shared/sync-names.js';
import { checkRequest, createNonceStorage, signedHeaders } from '../../layerholm/gateway/lib/signature.js';
import { KEY, NOW, WINDOW, context, requestOf } from './sync-dialect.helpers.mjs';

const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const UNAUTHORIZED = 401;

test('signature: protocols 10 and 11 pass with the English header names and the number of their own', () => {
  const ctx = context();
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 10, path: '/sync/events?since=0', nonce: 'aaaaaaaaaaaaaaaa' })), { ok: true });
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 11, path: '/sync/events?since=0', nonce: 'bbbbbbbbbbbbbbbb' })), { ok: true });
  const sent = signedHeaders(KEY, { httpMethod: 'GET', path: '/sync/events', now: NOW, dialect: 11 });
  assert.deepEqual(Object.keys(sent), ['X-Time', 'X-Nonce', 'X-Signature', 'X-Gateway-Protocol']);
  assert.equal(sent['X-Gateway-Protocol'], '11');
  assert.equal(signedHeaders(KEY, { httpMethod: 'GET', path: '/sync/events', now: NOW, dialect: 10 })['X-Gateway-Protocol'], '10');
});

test('version check: the number must fit the dialect; only after a valid signature the reason is named; the nonce stays free', () => {
  const ctx = context();
  const wrongNumber = requestOf({ dialect: 11, path: '/sync/events', protocol: '10', nonce: 'cccccccccccccccc' });
  assert.deepEqual(checkRequest(ctx, wrongNumber), { ok: false, reason: 'protocol' }, 'dialect 11 with number 10: refused with the reason');
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 11, path: '/sync/events', nonce: 'cccccccccccccccc' })), { ok: true }, 'the nonce was not used up');
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 10, path: '/sync/events', protocol: '11', nonce: 'dddddddddddddddd' })), { ok: false, reason: 'protocol' },
    'dialect 10 with number 11: refused (the number cannot lift the dialect)');
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 11, path: '/sync/events', protocol: '8', nonce: 'eeeeeeeeeeeeeeee', key: Buffer.alloc(32, 6) })),
    { ok: false, reason: 'signature' }, 'a stranger without the key learns nothing about versions');
});

test('signature: the path is signed as sent, so a request cannot change its path on the way (counter-check)', () => {
  const sent = requestOf({ dialect: 11, path: '/sync/events?since=0', nonce: 'ffffffffffffffff' });
  assert.deepEqual(checkRequest(context(), { ...sent, path: '/sync/events?since=5' }), { ok: false, reason: 'signature' });
  assert.deepEqual(checkRequest(context(), { ...sent, httpMethod: 'POST' }), { ok: false, reason: 'signature' });
  assert.deepEqual(checkRequest(context(), sent), { ok: true }, 'Gegenprobe: the unchanged request passes');
});

test('gateway border: the route follows the path and the claimed number; protocol 11 passes the body as it is', () => {
  assert.deepEqual(syncRoute('/sync/command'), { dialect: 11, path: '/sync/command' });
  assert.deepEqual(syncRoute('/sync/command', '10'), { dialect: 10, path: '/sync/command' });
  assert.equal(syncRoute('/sync/nope'), null);
  const body = { command_id: 'x', kind: 'account_extend', ext_id: 4, expires_at: 3 };
  assert.deepEqual(bodyToInternal(11, '/sync/command', body), body);
  assert.deepEqual(bodyToInternal(10, '/sync/command', body), body, 'protocol 10 carries the same names');
  assert.equal(urlToInternal(new URL('http://h/sync/events?since=4'), '/sync/events').search, '?since=4');
  assert.equal(urlToInternal(new URL('http://h/sync/events?since=4'), '/sync/events', 10).search, '?since=4');
});

test('gateway border: a German name in an English body is a 400, a German command name is no command (mixed dialect, counter-check)', () => {
  const old = { key: KEY_TABLE.toGerman.get('expires_at'), command: COMMAND_TABLE.toGerman.get('account_extend') };
  const mixed = { command_id: 'x', kind: 'account_extend', [String(old.key)]: 3 };
  for (const dialect of /** @type {Array<10|11>} */ ([10, 11])) {
    assert.throws(() => bodyToInternal(dialect, '/sync/command', mixed), (e) => e instanceof RequestError && e.status === BAD_REQUEST, `protocol ${dialect}`);
    assert.equal(bodyToInternal(dialect, '/sync/command', { command_id: 'x', kind: old.command }).kind, undefined, `protocol ${dialect}: a German command name`);
  }
});

test('gateway border: protocol 10 carries the German levels of protection, protocol 11 the English ones', () => {
  const settings = { command_id: 'x', kind: 'settings_set', settings: { protection: 'two_factor' } };
  const wire10 = /** @type {any} */ (valuesToWire10(settings));
  assert.notEqual(wire10.settings.protection, 'two_factor', 'protocol 10 carries another word');
  assert.deepEqual(bodyToInternal(10, '/sync/command', wire10), settings, 'protocol 10: the word of the wire becomes the English one inside');
  assert.deepEqual(bodyToInternal(11, '/sync/command', settings), settings);
  assert.equal(bodyToInternal(11, '/sync/command', wire10).settings.protection, wire10.settings.protection, 'Gegenprobe: protocol 11 does not translate the word of protocol 10');
  const answer = { settings: { protection: 'strong_password' }, protocol: 11 };
  assert.deepEqual(answerToDialect(11, '/sync/state', answer), answer);
  assert.equal(answerToDialect(10, '/sync/state', answer).settings.protection, /** @type {any} */ (valuesToWire10(answer)).settings.protection);
  assert.notEqual(answerToDialect(10, '/sync/state', answer).settings.protection, 'strong_password');
});

test('gateway border: the answer comes in the dialect of the request; the 401 body names reason and number', () => {
  const answer = { events: [{ seq: 1, kind: 'wish_new', wish_ref: 'r', account_id: 'k', payload: '{"ref":"r"}', generated_at: 5 }], until_seq: 1, protocol: 11 };
  assert.deepEqual(answerToDialect(11, '/sync/events', answer), answer);
  assert.deepEqual(answerToDialect(10, '/sync/events', answer), answer, 'the names of protocol 10 are the English ones');
  assert.deepEqual(protocolMismatchBody(11), { error: 'nicht erlaubt', reason: 'protocol', gateway_protocol: 11 });
  assert.deepEqual(answerToDialect(10, '/sync/command', protocolMismatchBody(10)), { error: 'nicht erlaubt', reason: 'protocol', gateway_protocol: 10 });
});

/**
 * The answer of the fake gateway after the route is known: the real signature check decides (401 for a wrong protocol number, with the names of the dialect), else the events.
 * @param {ReturnType<typeof createNonceStorage>} nonces
 * @param {URL} url
 * @param {Record<string, string>} headers lower-case header names
 * @param {9|10|11} dialect
 * @param {string} version gateway version in the answer
 * @returns {Response}
 */
function answerTo(nonces, url, headers, dialect, version) {
  const check = checkRequest({ key: KEY, nonces, windowSec: WINDOW, nowSec: NOW },
    { httpMethod: 'GET', path: url.pathname + url.search, payload: Buffer.alloc(0), headers, dialect });
  if (!check.ok && check.reason === 'protocol') {
    return new Response(JSON.stringify(answerToDialect(dialect, '/sync/events', protocolMismatchBody(dialect))), { status: UNAUTHORIZED });
  }
  if (!check.ok) return new Response('{}', { status: UNAUTHORIZED });
  const body = answerToDialect(dialect, '/sync/events', { events: [], until_seq: 0, open: 0, protocol: dialect, gateway_version: version });
  return new Response(JSON.stringify(body), { status: 200 });
}

/**
 * A fake fetch that plays a gateway: `speaks` is the newest protocol it knows (9, 10 or 11); it checks the signature with the real check, answers in the dialect of the
 * request and names its protocol in the 401 answer for a number it does not know. Every request is recorded.
 * @param {{ speaks: 9|10|11, version: string }} gateway
 * @returns {{ fetchFn: typeof fetch, paths: string[], claims: string[] }}
 */
function fakeGateway(gateway) {
  /** @type {string[]} */
  const paths = [];
  /** @type {string[]} */
  const claims = [];
  const nonces = createNonceStorage(WINDOW, 0);
  /** The answer of the fake gateway to one request (404 for an English path that it does not know, 401 for a wrong number, else the events). */
  const fetchFn = async (/** @type {Parameters<typeof fetch>[0]} */ input, /** @type {RequestInit} */ init = {}) => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(Object.entries(/** @type {Record<string, string>} */ (init.headers)).map(([k, v]) => [k.toLowerCase(), v]));
    paths.push(url.pathname + url.search);
    claims.push(String(headers['x-gateway-protocol'] ?? headers[headerNames(9).protocol]));
    const german = url.pathname !== '/sync/events';
    if (!german && gateway.speaks === 9) return new Response(JSON.stringify(keysToWire9({ error: 'nicht gefunden' })), { status: NOT_FOUND });
    const route = german ? { dialect: 9, path: '/sync/events' } : { dialect: gateway.speaks === 10 ? 10 : syncRoute(url.pathname, headers['x-gateway-protocol'])?.dialect ?? 11 };
    const dialect = /** @type {9|10|11} */ (route.dialect);
    return answerTo(nonces, url, headers, dialect, gateway.version);
  };
  return { fetchFn, paths, claims };
}

/**
 * An app client against a fake gateway, with a list of its protocol reports.
 * @param {ReturnType<typeof fakeGateway>} fake
 * @param {number} [protocol] protocol the client starts with (default: the newest)
 * @returns {{ client: ReturnType<typeof createGatewayClient>, reports: string[] }}
 */
function clientOf(fake, protocol) {
  /** @type {string[]} */
  const reports = [];
  /** Collect the reports. */
  const onProtocol = (/** @type {number} */ p, /** @type {string} */ why) => reports.push(`${p}: ${why}`);
  const client = createGatewayClient({ address: 'http://127.0.0.1:3101', key: KEY, fetchFn: fake.fetchFn, nowSec: () => NOW, onProtocol, ...(protocol ? { protocol } : {}) });
  return { client, reports };
}

test('app: begins with 11, goes to 10 against a gateway that names 10 (one refused request, no error), and back to 11 after its update', async () => {
  const gateway = { speaks: /** @type {9|10|11} */ (10), version: '0.10.0' };
  const fake = fakeGateway(gateway);
  const { client, reports } = clientOf(fake);
  assert.equal(client.protocol(), 11);
  const first = await client.events(0);
  assert.equal(first.until_seq, 0);
  assert.equal(client.protocol(), 10);
  assert.deepEqual(fake.paths, ['/sync/events?since=0', '/sync/events?since=0'], 'the English path twice: the first claim 11 is refused, the second claim 10 is taken');
  assert.deepEqual(fake.claims, ['11', '10']);
  assert.equal(reports.length, 1);
  fake.claims.length = 0;
  await client.events(0);
  assert.deepEqual(fake.claims, ['10'], 'after the fallback only claim 10 (no probe every time)');
  Object.assign(gateway, { speaks: 11, version: '0.11.0' });
  await client.events(0);
  assert.equal(client.protocol(), 11, 'the gateway reports 0.11.0: back to 11');
  fake.claims.length = 0;
  await client.events(0);
  assert.deepEqual(fake.claims, ['11']);
  assert.equal(reports.length, 2);
});

test('app: begins with 11, goes to 10 and on to 9 against an old gateway that knows only the German paths, and up again after its update', async () => {
  const gateway = { speaks: /** @type {9|10|11} */ (9), version: '0.9.0' };
  const fake = fakeGateway(gateway);
  const { client, reports } = clientOf(fake);
  const first = await client.events(0);
  assert.equal(first.until_seq, 0);
  assert.equal(client.protocol(), 9);
  assert.equal(fake.paths.length, 3, 'English request, probe, German retry');
  assert.deepEqual(fake.paths.slice(0, 2), ['/sync/events?since=0', '/sync/events?since=0']);
  assert.equal(reports.length, 1);
  fake.paths.length = 0;
  await client.events(0);
  assert.equal(fake.paths.length, 1, 'after the fallback only German requests (no probe every time)');
  assert.notEqual(fake.paths[0], '/sync/events?since=0');
  Object.assign(gateway, { speaks: 10, version: '0.10.0' });
  await client.events(0);
  assert.equal(client.protocol(), 10, 'the gateway reports 0.10.0: up to 10, not to 11');
  Object.assign(gateway, { speaks: 11, version: '0.11.0' });
  await client.events(0);
  assert.equal(client.protocol(), 11, 'and to 11 after the next update');
  assert.equal(reports.length, 3);
});

test('app: a rollback of the gateway to an older version and the update again work (the version that refused is not remembered wrongly)', async () => {
  const gateway = { speaks: /** @type {9|10|11} */ (11), version: '0.11.0' };
  const fake = fakeGateway(gateway);
  const { client } = clientOf(fake);
  await client.events(0);
  assert.equal(client.protocol(), 11);
  Object.assign(gateway, { speaks: 10, version: '0.10.0' });
  await client.events(0);
  assert.equal(client.protocol(), 10);
  Object.assign(gateway, { speaks: 9, version: '0.9.0' });
  await client.events(0);
  assert.equal(client.protocol(), 9);
  Object.assign(gateway, { speaks: 11, version: '0.11.0' });
  await client.events(0);
  assert.equal(client.protocol(), 11, 'Counter-check: with the version of the first answer remembered as refused, the app stayed on 9');
});

test('app: a client told to start with 10 or 9 stays there (pinned setup and old behaviour for tests)', async () => {
  const fake = fakeGateway({ speaks: 11, version: '0.11.0' });
  const ten = clientOf(fake, 10).client;
  await ten.events(0);
  await ten.events(0);
  assert.equal(ten.protocol(), 10);
  assert.ok(fake.claims.every((c) => c === '10'));
  const nine = clientOf(fake, 9).client;
  fake.paths.length = 0;
  await nine.events(0);
  assert.equal(nine.protocol(), 9);
  assert.ok(fake.paths.every((p) => !p.startsWith('/sync/events')), 'only the German path');
});
