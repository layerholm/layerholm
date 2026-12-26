// Requests between app and gateway: signature, update window, restored address

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGatewayCollector, createGatewayClient, selfTestOut, VERSIONS_TEXT } from '../../layerholm/lib/gateway/gateway-client.js';
import { ConfigError, loadConfig } from '../../layerholm/gateway/lib/config.js';
import { putKeyOn, loadKey } from '../../layerholm/gateway/lib/keys.js';
import { createNonceStorage, checkRequest, signedHeaders } from '../../layerholm/gateway/lib/signature.js';
import { readSelfTest, checkSeparation, writeSeparation } from '../../layerholm/gateway/lib/self-test.js';
import { startGateway } from '../../layerholm/gateway/lib/start.js';
import { PROTOCOL_LATEST, PROTOCOL_OLDEST } from '../../layerholm/gateway/lib/protocol.js';
import { tempDir } from '../../tools/temp-run.mjs';
import crypto from 'node:crypto';
import { headerNames } from '../../layerholm/gateway/lib/sync-names.js';
import { DatabaseSync } from 'node:sqlite';
import { accessKey } from '../../layerholm/lib/db/trash.js';
import { OLD_GATEWAY_MOVE_SETTINGS } from '../legacy/german-data.mjs';

// ---------- gateway m5 ----------
// M5: update window (protocol version after the signature, 401 "protokoll" does not count as an error in the app) and self-test of the separation.
// Counter-checks: signature.js old state (protocol before the signature) -> test 1 red; collector without "version window" -> test 3 red;
// checkSeparation without the database probe -> test 5 red.

const KEY = Buffer.alloc(32, 7);
const NOW = 1_800_000_000;
/** Empty data folder. @returns {string} */
const folder = () => tempDir('lh-gateway-m5-');

/** Request with another protocol version in the header (signature valid or not). */
function requestWith(log, key = KEY) {
  const head = Object.fromEntries(Object.entries(signedHeaders(key, { httpMethod: 'GET', path: '/sync/events', payload: Buffer.alloc(0), now: NOW, dialect: PROTOCOL_LATEST }))
    .map(([k, v]) => [k.toLowerCase(), v]));
  head['x-gateway-protocol'] = log;
  return { httpMethod: 'GET', path: '/sync/events', payload: Buffer.alloc(0), headers: head, dialect: PROTOCOL_LATEST };
}

test('Protokollversion: erst die Signatur, dann der Grund „protokoll“ (ohne gültige Signatur erfährt niemand etwas); die Nonce bleibt frei', () => {
  const ctx = { key: KEY, nonces: createNonceStorage(120, NOW - 1000), windowSec: 120, nowSec: NOW };
  assert.deepEqual(checkRequest(ctx, requestWith(String(PROTOCOL_OLDEST - 1))), { ok: false, reason: 'protocol' });
  assert.deepEqual(checkRequest(ctx, requestWith(String(PROTOCOL_OLDEST - 1), Buffer.alloc(32, 9))), { ok: false, reason: 'signature' },
    'fremder Schlüssel: kein Hinweis auf die Version');
  assert.equal(ctx.nonces.count(), 0, 'abgelehnt ohne Nonce zu verbrauchen');
  assert.deepEqual(checkRequest(ctx, requestWith(String(PROTOCOL_LATEST))), { ok: true });
});

/** Start the gateway in memory and send a signed request with the given protocol version. */
async function sendToGateway(log, requestKey) {
  const d = folder();
  putKeyOn(path.join(d, 'sync-key.json'));
  const config = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0' });
  const p = await startGateway(config, { dbFile: ':memory:' });
  try {
    const key = requestKey || loadKey(config.keyFile).key;
    const head = { ...signedHeaders(key, { httpMethod: 'GET', path: '/sync/events?since=0', payload: Buffer.alloc(0), dialect: PROTOCOL_LATEST }), 'X-Gateway-Protocol': log };
    const r = await fetch(`http://127.0.0.1:${p.ports.internal}/sync/events?since=0`, { headers: head });
    return { status: r.status, body: await r.json() };
  } finally { await p.stop(); }
}

test('Pforte: 401 mit Grund „protokoll“ nur bei gültiger Signatur, sonst die gleiche nüchterne Antwort; Selbsttest steht in der Antwort', async () => {
  const wrongVersion = await sendToGateway(String(PROTOCOL_OLDEST - 1));
  assert.equal(wrongVersion.status, 401);
  assert.deepEqual(wrongVersion.body, { error: 'nicht erlaubt', reason: 'protocol', gateway_protocol: PROTOCOL_LATEST });
  const foreign = await sendToGateway(String(PROTOCOL_OLDEST - 1), Buffer.alloc(32, 5));
  assert.deepEqual(foreign.body, { error: 'nicht erlaubt' }, 'Fremde erfahren die Version nicht');
  const good = await sendToGateway(String(PROTOCOL_LATEST));
  assert.equal(good.status, 200);
  assert.deepEqual(Object.keys(good.body.self_test).sort(), ['checked_at', 'clamd', 'permission_system', 'separation']);
  assert.equal(good.body.self_test.separation, 'unknown', 'noch nie geprüft');
});

/** Events are not processed in these tests. @returns {Promise<void>} */
async function processNothing() { /* empty */ }

/** Client and collector against an answer function. */
function collectorWith(answer) {
  const client = createGatewayClient({ address: 'http://127.0.0.1:3101', key: KEY,
    fetchFn: async () => new Response(JSON.stringify(answer.body), { status: answer.status }) });
  return createGatewayCollector({ client, handleEvent: processNothing });
}

test('App: Fenster mit anderer Protokollversion (401 „protokoll“ und Antwort mit anderer Version) zählt keinen Fehler, andere 401 schon', async () => {
  for (const answer of [{ status: 401, body: { error: 'nicht erlaubt', reason: 'protocol', gateway_protocol: PROTOCOL_LATEST + 1 } },
    { status: 200, body: { protocol: PROTOCOL_LATEST + 1, events: [], until_seq: 0, open: 0 } }]) {
    const a = collectorWith(answer);
    await assert.rejects(a.once(), (e) => e.message === VERSIONS_TEXT && e.versionWindow === true);
    assert.equal(a.status().errors, 0, JSON.stringify(answer));
    assert.equal(a.status().lastError, VERSIONS_TEXT);
  }
  const wrongKey = collectorWith({ status: 401, body: { error: 'nicht erlaubt' } });
  await assert.rejects(wrongKey.once());
  assert.equal(wrongKey.status().errors, 1, 'Gegenprobe: ein anderes 401 ist ein echter Fehler');
});

test('App: Selbsttest aus der Antwort nur mit bekannten Werten; ältere Pforte ohne Feld = unbekannt', async () => {
  assert.deepEqual(selfTestOut(null), { permission_system: null, separation: 'unknown', checked_at: null, clamd: 'unknown' });
  assert.deepEqual(selfTestOut({ permission_system: true, separation: 'readable', checked_at: 5, x: 1 }),
    { permission_system: true, separation: 'readable', checked_at: 5, clamd: 'unknown' });
  assert.equal(selfTestOut({ separation: '<b>ok</b>' }).separation, 'unknown');
  const a = collectorWith({ status: 200, body: { protocol: PROTOCOL_LATEST, events: [], until_seq: 0, open: 0,
    self_test: { permission_system: true, separation: 'ok', checked_at: 9 } } });
  await a.once();
  assert.equal(a.status().selfTest.separation, 'ok');
});

/**
 * fs stub: dictionary path -> error code (or 'ok'); unknown paths: ENOENT.
 * @param {Record<string, string>} table
 * @returns {{ readdirSync: Function, openSync: Function, closeSync: Function }}
 */
function fsStub(table) {
  /** Throws the error of the path if it is not 'ok'. @param {string} p */
  function throwIt(p) {
    const c = table[p] ?? 'ENOENT';
    if (c !== 'ok') throw Object.assign(new Error(c), { code: c });
  }
  /** Open = check, then return an ID. @param {string} p @returns {number} */
  function openIt(p) {
    throwIt(p);
    return 1;
  }
  /** Nothing is open that would have to be closed. */
  function closeIt() { /* nothing open */ }
  return { readdirSync: throwIt, openSync: openIt, closeSync: closeIt };
}

test('Trennung: gesperrt = ok, lesbarer Ordner oder lesbare Datenbank = lesbar, fehlt/root/nichts angegeben = unbekannt', () => {
  const dir = path.join(path.sep, 'var', 'lib', 'layerholm');
  const db = path.join(dir, 'layerholm.db');
  assert.equal(checkSeparation([dir], { fs: fsStub({ [dir]: 'EACCES' }), isRoot: false }).result, 'ok');
  assert.equal(checkSeparation([dir], { fs: fsStub({ [dir]: 'ok' }), isRoot: false }).result, 'readable');
  assert.equal(checkSeparation([dir], { fs: fsStub({ [dir]: 'EACCES', [db]: 'ok' }), isRoot: false }).result, 'readable', 'Ordner gesperrt, Datei lesbar (Docker 751)');
  assert.equal(checkSeparation([dir], { fs: fsStub({}), isRoot: false }).result, 'unknown', 'Ordner nicht da');
  assert.equal(checkSeparation([dir], { fs: fsStub({ [dir]: 'ERR_ACCESS_DENIED' }), isRoot: false }).result, 'unknown', 'nur das Rechtesystem greift');
  assert.equal(checkSeparation([dir], { fs: fsStub({ [dir]: 'EACCES' }), isRoot: true }).result, 'unknown', 'als root sagt der Test nichts');
  assert.equal(checkSeparation([], { isRoot: false }).result, 'unknown');
});

test('Selbsttest: Ergebnis wird abgelegt und gelesen, Rechtesystem aus process.permission, kaputte Datei = unbekannt', () => {
  const d = folder();
  const config = { dataFolder: d, appDataDirs: [path.join(d, 'app')] };
  assert.deepEqual(readSelfTest(config, { permission: undefined }), { permission_system: false, separation: 'unknown', checked_at: null, clamd: 'off' });
  writeSeparation(config, { result: 'ok', checked: 1, reason: '' }, NOW * 1000);
  const withRights = { has: () => false };
  assert.deepEqual(readSelfTest(config, { permission: withRights }), { permission_system: true, separation: 'ok', checked_at: NOW, clamd: 'off' });
  assert.equal(readSelfTest(config, { permission: { has: () => true } }).permission_system, false, 'App-Ordner lesbar → Rechtesystem greift nicht');
  fs.writeFileSync(path.join(d, 'separation.json'), '{broken');
  assert.equal(readSelfTest(config, { permission: withRights }).separation, 'unknown');
  fs.writeFileSync(path.join(d, 'separation.json'), JSON.stringify({ result: 'super' }));
  assert.equal(readSelfTest(config, { permission: withRights }).separation, 'unknown', 'unbekannte Werte werden nicht übernommen');
});

// a11c-6: The self-test names the state of the instant scan (off, on, strict), never the socket. Counter-check: clamdState in self-test.js fixed to 'off' -> test red.
test('Selbsttest: Stand des Sofortscans aus, an, streng – ohne Pfad oder Adresse', () => {
  const d = folder();
  const base = { dataFolder: d, appDataDirs: [] };
  assert.equal(readSelfTest(base, { permission: undefined }).clamd, 'off');
  assert.equal(readSelfTest({ ...base, clamd: null, clamdStrict: true }, { permission: undefined }).clamd, 'off', 'ohne clamd gibt es nichts, was streng sein könnte');
  assert.equal(readSelfTest({ ...base, clamd: { path: '/run/clamav/clamd.ctl' }, clamdStrict: false }, { permission: undefined }).clamd, 'on');
  const strict = readSelfTest({ ...base, clamd: { host: '10.0.0.5', port: 3310 }, clamdStrict: true }, { permission: undefined });
  assert.equal(strict.clamd, 'strict');
  assert.doesNotMatch(JSON.stringify(strict), /10[.]0[.]0[.]5|clamd[.]ctl/, 'keine Adresse in der Antwort');
});

test('Konfiguration: GATEWAY_APP_DATA als Liste absoluter Pfade, sonst Fehler', () => {
  const d = folder();
  assert.deepEqual(loadConfig({ GATEWAY_DATA_DIR: d }).appDataDirs, []);
  assert.deepEqual(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_APP_DATA: '/var/lib/layerholm; /data' }).appDataDirs, ['/var/lib/layerholm', '/data']);
  assert.deepEqual(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_APP_DATA: 'C:\\ProgramData\\Layerholm' }).appDataDirs, ['C:\\ProgramData\\Layerholm']);
  for (const w of ['relative/path', '/ok;broken']) assert.throws(() => loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_APP_DATA: w }), ConfigError, w);
});

test('bt11-1: die Kopien der App-Datenbank für die HA-Sicherung zählen beim Selbsttest mit (lesbar = Trennung gebrochen)', () => {
  const dir = path.join(path.sep, 'data');
  for (const name of ['ha-backup.db', 'ha-backup.db.tmp.enc', 'ha-backup-restore.db']) {
    const r = checkSeparation([dir], { fs: fsStub({ [dir]: 'EACCES', [path.join(dir, name)]: 'ok' }), isRoot: false });
    assert.equal(r.result, 'readable', name);
    assert.match(r.reason, /lesbar/);
  }
});

// ---------- gateway signature ----------
// Signature of the requests app -> gateway: valid, wrong, expired, from the future, repeated, manipulated, without headers.

const KEY_SIGNATURE = Buffer.alloc(32, 7);
const WINDOW = 120;
const PATH = '/sync/events?since=0';
const HEADERS = headerNames(PROTOCOL_LATEST);

/** Test environment with a fresh nonce store (start of the gateway: second `startSec`). */
function environment(nowSec = NOW, key = KEY_SIGNATURE, startSec = NOW - 1000) {
  return { ctx: { key, nonces: createNonceStorage(WINDOW, startSec), windowSec: WINDOW, nowSec } };
}

/** Request as the app sends it; `override` replaces parts after signing. */
function request(opt = {}) {
  const method = opt.httpMethod || 'GET';
  const path = opt.path || PATH;
  const body = opt.payload || Buffer.alloc(0);
  const signed = signedHeaders(opt.key || KEY_SIGNATURE, { httpMethod: method, path, payload: body, now: opt.now ?? NOW, nonce: opt.nonce, dialect: PROTOCOL_LATEST });
  const head = Object.fromEntries(Object.entries(signed).map(([k, v]) => [k.toLowerCase(), v]));
  return { httpMethod: opt.override?.httpMethod || method, path: opt.override?.path || path, payload: opt.override?.payload || body, headers: { ...head, ...(opt.headers || {}) },
    dialect: PROTOCOL_LATEST };
}

test('a valid request is accepted', () => {
  assert.deepEqual(checkRequest(environment().ctx, request()), { ok: true });
});

test('wrong signature: another key', () => {
  const r = checkRequest(environment().ctx, request({ key: Buffer.alloc(32, 9) }));
  assert.deepEqual(r, { ok: false, reason: 'signature' });
});

test('wrong signature: path, method or body changed after signing', () => {
  for (const send of [{ path: '/sync/events?since=5' }, { httpMethod: 'POST' }, { payload: Buffer.from('x') }]) {
    assert.equal(checkRequest(environment().ctx, request({ override: send })).ok, false, JSON.stringify(send));
  }
  assert.equal(checkRequest(environment().ctx, request()).ok, true, 'Gegenprobe: the unchanged request passes');
});

test('wrong signature: broken form (short, upper case, no hex) is refused without throwing', () => {
  for (const signature of ['abc', 'A'.repeat(64), 'z'.repeat(64), '']) {
    assert.equal(checkRequest(environment().ctx, request({ headers: { [HEADERS.signature]: signature } })).ok, false, signature);
  }
});

test('expired: time older than the window', () => {
  const r = checkRequest(environment().ctx, request({ now: NOW - WINDOW - 1 }));
  assert.deepEqual(r, { ok: false, reason: 'time' });
});

test('from the future: time further ahead than the window', () => {
  assert.equal(checkRequest(environment().ctx, request({ now: NOW + WINDOW + 1 })).reason, 'time');
});

test('the edge of the window still counts', () => {
  assert.equal(checkRequest(environment().ctx, request({ now: NOW - WINDOW })).ok, true);
  assert.equal(checkRequest(environment().ctx, request({ now: NOW + WINDOW })).ok, true);
});

test('repeated: the same request a second time is refused', () => {
  const env = environment();
  const a = request();
  assert.equal(checkRequest(env.ctx, a).ok, true);
  assert.deepEqual(checkRequest(env.ctx, a), { ok: false, reason: 'replayed' });
});

test('restart (bt2d2-06): a request made before the start counts as a repeat, even if the store is empty', () => {
  const a = request();
  const before = environment(NOW, KEY_SIGNATURE, NOW - 1000);
  assert.equal(checkRequest(before.ctx, a).ok, true);
  // new process: empty store, start after the timestamp of the request
  const fresh = environment(NOW + 5, KEY_SIGNATURE, NOW + 1);
  assert.deepEqual(checkRequest(fresh.ctx, a), { ok: false, reason: 'replayed' });
  // a fresh request after the start goes through (a timestamp exactly at the start still counts)
  assert.equal(checkRequest(fresh.ctx, request({ now: NOW + 1 })).ok, true);
  assert.equal(checkRequest(fresh.ctx, request({ now: NOW })).ok, false);
});

test('a wrongly signed request does not use up the nonce', () => {
  const env = environment();
  const nonce = crypto.randomBytes(16).toString('hex');
  assert.equal(checkRequest(env.ctx, request({ nonce, key: Buffer.alloc(32, 1) })).ok, false);
  assert.equal(env.ctx.nonces.count(), 0);
  assert.equal(checkRequest(env.ctx, request({ nonce })).ok, true);
  assert.equal(env.ctx.nonces.count(), 1);
});

test('nonce store: a nonce counts for twice the window (not only once), then it is free and the store cleans up', () => {
  const s = createNonceStorage(WINDOW, 0);
  assert.equal(s.consume('n'.repeat(20), NOW), true);
  assert.equal(s.consume('n'.repeat(20), NOW + WINDOW + 1), false, 'still remembered after the single window (the timestamp can be valid until then)');
  assert.equal(s.consume('n'.repeat(20), NOW + 2 * WINDOW), false, 'still remembered exactly at the end');
  assert.equal(s.consume('m'.repeat(20), NOW + 2 * WINDOW + 1), true);
  assert.equal(s.count(), 1, 'the old one is gone');
  assert.equal(s.consume('n'.repeat(20), NOW + 2 * WINDOW + 2), true, 'free again afterwards');
});

test('missing or invalid headers and a wrong protocol number', () => {
  const cases = [[HEADERS.time, undefined, 'headers'], [HEADERS.nonce, undefined, 'headers'], [HEADERS.signature, undefined, 'headers'],
    [HEADERS.nonce, 'short', 'headers'], [HEADERS.nonce, 'a b'.repeat(8), 'headers'], [HEADERS.time, 'yesterday', 'headers'],
    [HEADERS.protocol, '1', 'protocol'], [HEADERS.protocol, undefined, 'protocol']];
  for (const [name, value, reason] of cases) {
    const a = request();
    a.headers[name] = value;
    assert.equal(checkRequest(environment().ctx, a).reason, reason, `${name}=${value}`);
  }
});

test('a request without any signature header is refused', () => {
  const r = checkRequest(environment().ctx, { httpMethod: 'GET', path: PATH, payload: Buffer.alloc(0), headers: {}, dialect: PROTOCOL_LATEST });
  assert.equal(r.ok, false);
});

// ---------- gateway l11 restore ----------
// Audit run 11 (a11c-1), without a move since M9: on restore the address of the guest gate stays at the current state; control check: ordinary settings do not;
// the settings of the former move (gast_ort, pforte_umzug_zustand) no longer exist and do not count as access settings.

test('a11c-1: die Gast-Adresse zählt zu den Zugängen, die das Zurückspielen nicht überschreibt', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)");
  for (const k of [OLD_GATEWAY_MOVE_SETTINGS[0], 'gateway_guest_address', OLD_GATEWAY_MOVE_SETTINGS[1], 'biz_name']) db.prepare('INSERT INTO settings VALUES (?, ?)').run(k, '"x"');
  const current = accessKey(db);
  assert.ok(current.includes('gateway_guest_address'));
  assert.ok(!OLD_GATEWAY_MOVE_SETTINGS.some((n) => current.includes(n)), 'Umzug-Einstellungen gibt es nicht mehr');
  assert.ok(!current.includes('biz_name'), 'Gegenprobe: gewöhnliche Einstellungen kommen aus der Sicherung');
});
