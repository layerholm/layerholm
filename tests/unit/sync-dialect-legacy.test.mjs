// german-all: allow legacy names (protocol 9 is the German dialect of the sync wire: its paths, headers, keys, words and command names are tested with the real names)
// Sync protocol 9 at the border: signature and version check with the German header names, the translation at the gateway (mixed dialect, German command names,
// answers in German) and the fallback of the app to protocol 9 against an old gateway. Counter-checks: English headers on a German path, an English body in
// protocol 9, a German body in protocol 11.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayClient } from '../../layerholm/lib/gateway/gateway-client.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';
import { answerToDialect, bodyToInternal, protocolMismatchBody, syncRoute, urlToInternal } from '../../layerholm/gateway/lib/sync-dialect.js';
import { checkRequest, signedHeaders } from '../../layerholm/gateway/lib/signature.js';
import { KEY, NOW, context, requestOf } from './sync-dialect.helpers.mjs';

const BAD_REQUEST = 400;

test('signature: protocol 9 passes with its German header names and its German path', () => {
  const ctx = context();
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 9, path: '/sync/ereignisse?seit=0', nonce: 'aaaaaaaaaaaaaaaa' })), { ok: true });
  assert.deepEqual(Object.keys(signedHeaders(KEY, { httpMethod: 'GET', path: '/sync/ereignisse', now: NOW })), ['X-Zeit', 'X-Nonce', 'X-Signatur', 'X-Pforte-Protokoll']);
  assert.equal(signedHeaders(KEY, { httpMethod: 'GET', path: '/sync/ereignisse', now: NOW })['X-Pforte-Protokoll'], '9', 'protocol 9 is the default');
});

test('signature: German header names on an English request are refused (no mixing), English names on a German request too', () => {
  const german = signedHeaders(KEY, { httpMethod: 'GET', path: '/sync/events', payload: '', now: NOW, dialect: 9 });
  assert.deepEqual(checkRequest(context(), requestOf({ dialect: 11, path: '/sync/events', headers: german })), { ok: false, reason: 'headers' });
  const english = signedHeaders(KEY, { httpMethod: 'GET', path: '/sync/ereignisse', payload: '', now: NOW, dialect: 10 });
  assert.deepEqual(checkRequest(context(), requestOf({ dialect: 9, path: '/sync/ereignisse', headers: english })), { ok: false, reason: 'headers' });
});

test('version check: a German path with the number 10 or 11 is refused (no upgrade by header), the nonce stays free', () => {
  const ctx = context();
  for (const number of ['10', '11']) {
    const request = requestOf({ dialect: 9, path: '/sync/ereignisse', protocol: number, nonce: 'dddddddddddddddd' });
    assert.deepEqual(checkRequest(ctx, request), { ok: false, reason: 'protocol' }, number);
  }
  assert.deepEqual(checkRequest(ctx, requestOf({ dialect: 9, path: '/sync/ereignisse', nonce: 'dddddddddddddddd' })), { ok: true });
  const wrongNumber = requestOf({ dialect: 11, path: '/sync/events', protocol: '9', nonce: 'cccccccccccccccc' });
  assert.deepEqual(checkRequest(ctx, wrongNumber), { ok: false, reason: 'protocol' }, 'English path with number 9: refused with the reason');
});

test('signature: the path is signed as sent, so a request cannot change its dialect on the way (counter-check)', () => {
  const sent = requestOf({ dialect: 11, path: '/sync/events?since=0', nonce: 'ffffffffffffffff' });
  assert.deepEqual(checkRequest(context(), { ...sent, path: '/sync/ereignisse?seit=0', dialect: 9 }), { ok: false, reason: 'headers' }, 'German path with English headers');
  assert.deepEqual(checkRequest(context(), { ...sent, path: '/sync/ereignisse?seit=0' }), { ok: false, reason: 'signature' }, 'English signature does not fit the German path');
});

test('gateway border: the route follows the path, the body is English after it, a mixed body is a 400', () => {
  assert.deepEqual(syncRoute('/sync/befehl'), { dialect: 9, path: '/sync/command' });
  assert.deepEqual(syncRoute('/sync/command'), { dialect: 11, path: '/sync/command' });
  assert.deepEqual(syncRoute('/sync/befehl', '10'), { dialect: 9, path: '/sync/command' }, 'the claim cannot make a German path English');
  assert.deepEqual(bodyToInternal(9, '/sync/command', { befehl_id: 'x', art: 'konto_verlaengern', laeuft_ab_am: 3 }), { command_id: 'x', kind: 'account_extend', expires_at: 3 },
    'protocol 9 carries the German names and the German command name');
  assert.equal(bodyToInternal(9, '/sync/command', { befehl_id: 'x', art: 'account_extend' }).kind, undefined, 'Gegenprobe: an English command name in protocol 9 is no command');
  for (const dialect of /** @type {Array<10|11>} */ ([10, 11])) {
    assert.throws(() => bodyToInternal(dialect, '/sync/command', { command_id: 'x', kind: 'account_extend', laeuft_ab_am: 3 }),
      (e) => e instanceof RequestError && e.status === BAD_REQUEST, `protocol ${dialect}`);
    assert.equal(bodyToInternal(dialect, '/sync/command', { command_id: 'x', kind: 'konto_verlaengern' }).kind, undefined, 'a German command name in an English body');
  }
  assert.equal(urlToInternal(new URL('http://h/sync/ereignisse?seit=4'), '/sync/events', 9).search, '?since=4');
  assert.equal(urlToInternal(new URL('http://h/sync/events?since=4'), '/sync/events', 10).search, '?since=4');
  assert.equal(urlToInternal(new URL('http://h/sync/events?since=4'), '/sync/events').search, '?since=4', 'English is the default');
});

test('gateway border: protocol 9 carries German words and answers with German keys; the 401 body names reason and number', () => {
  assert.equal(bodyToInternal(9, '/sync/state', { wunsch: { stand: 'abholbereit' } }).wish.state, 'ready_for_pickup');
  const answer = { events: [{ seq: 1, kind: 'wish_new', wish_ref: 'r', account_id: 'k', payload: '{"ref":"r"}', generated_at: 5 }], until_seq: 1, protocol: 10 };
  assert.deepEqual(answerToDialect(9, '/sync/events', answer), { bis_seq: 1, protokoll: 10, ereignisse: [{ seq: 1, art: 'wunsch_neu', wunsch_ref: 'r', konto_id: 'k',
    nutzlast: '{"ref":"r"}', erzeugt_am: 5 }] }, 'protocol 9: the kind and the keys in German');
  assert.equal(answerToDialect(10, '/sync/state', { settings: { protection: 'two_factor' } }).settings.protection, 'zwei_faktor', 'protocol 10: the German level');
  assert.equal(answerToDialect(11, '/sync/state', { settings: { protection: 'two_factor' } }).settings.protection, 'two_factor', 'protocol 11: the English level');
});

test('gateway border: the 401 answer for a wrong number reaches protocol 9 in the German form that the older apps read (grund protokoll)', () => {
  const body = /** @type {any} */ (answerToDialect(9, '/sync/command', protocolMismatchBody(9)));
  assert.deepEqual(Object.keys(body).sort(), ['fehler', 'grund', 'pforte_protokoll']);
  assert.equal(body.pforte_protokoll, 9);
  assert.equal(body.grund, 'protokoll', 'the app of 0.9.0 compares this word; any other word is an unknown reason for it');
});

/**
 * A fake fetch that plays a gateway that knows only the German paths (protocol 9); every request is recorded.
 * @param {{ version: string }} gateway
 * @returns {{ fetchFn: typeof fetch, paths: string[] }}
 */
function oldGateway(gateway) {
  /** @type {string[]} */
  const paths = [];
  /** The answer of the old gateway: 404 for an English path, the events for the German one. */
  const fetchFn = async (/** @type {Parameters<typeof fetch>[0]} */ input) => {
    const url = new URL(String(input));
    paths.push(url.pathname + url.search);
    if (url.pathname !== '/sync/ereignisse') return new Response(JSON.stringify({ fehler: 'nicht gefunden' }), { status: 404 });
    return new Response(JSON.stringify({ ereignisse: [], bis_seq: 0, offen: 0, protokoll: 9, pforte_version: gateway.version }), { status: 200 });
  };
  return { fetchFn, paths };
}

test('app: falls back to 9 against an old gateway (one probe, no error, German path) and keeps it, until the gateway names a newer version', async () => {
  const fake = oldGateway({ version: '0.9.0' });
  const client = createGatewayClient({ address: 'http://127.0.0.1:3101', key: KEY, fetchFn: fake.fetchFn, nowSec: () => NOW });
  const first = await client.events(0);
  assert.equal(first.until_seq, 0);
  assert.equal(client.protocol(), 9);
  assert.deepEqual(fake.paths, ['/sync/events?since=0', '/sync/events?since=0', '/sync/ereignisse?seit=0'], 'English request, probe, German retry');
  fake.paths.length = 0;
  await client.events(0);
  assert.deepEqual(fake.paths, ['/sync/ereignisse?seit=0'], 'after the fallback only German requests');
  assert.notEqual(client.protocol(), 10, 'Gegenprobe: the old gateway is not taken for one that speaks 10');
});
