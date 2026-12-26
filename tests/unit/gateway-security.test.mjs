// Guest gateway: security messages, throttles and cookie rules

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { alertStorage, createSecurityReporter, SECURITY_KIND } from '../../layerholm/lib/gateway/gateway-security.js';
import { createMuchFetch, MUCH_FETCH_THRESHOLD } from '../../layerholm/gateway/lib/heavy-fetch.js';
import { createIntegrity, programHash } from '../../layerholm/gateway/lib/integrity.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { putKeyOn } from '../../layerholm/gateway/lib/keys.js';
import { startGateway } from '../../layerholm/gateway/lib/start.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { createSessions } from '../../layerholm/gateway/lib/sessions.js';
import { addressKey, createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { createLog, logValue } from '../../layerholm/gateway/lib/log.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { inTransaction, writeEvent } from '../../layerholm/gateway/lib/helpers.js';
import { shortenAddress } from '../../layerholm/gateway/lib/ip-log.js';
import { smallName } from '../../layerholm/gateway/lib/accounts.js';
import { createNonceStorage } from '../../layerholm/gateway/lib/signature.js';
import { RequestError, createSync } from '../../layerholm/gateway/lib/sync.js';

// ---------- gateway security ----------
// Data breach: security messages of the app (lib/gateway/gateway-security.js), heavy-fetch counter and integrity value of the gateway (gateway/lib/heavy-fetch.js, integrity.js).
// Counter-checks: hourly lock in 'melde()' removed -> test 1 red; baseline on the first collection removed -> test 2 red; threshold +1 -> test 5 red.
// Usage: node --test tests/unit/

const HOUR = 3600000;
const NULL = { throttle: 0, throttle_account: 0, scan_error: 0, virus: 0, heavy_fetch: 0 };

/** Reporter with stubs: reported messages, log lines, clock and storage in memory. */
function layout() {
  /** @type {Array<[string, string|null, Record<string, any>]>} */ const reported = [];
  /** @type {string[]} */ const log = [];
  const t = { ms: 5_000_000 };
  let card = {};
  /** Read integrity values. */
  const read = () => ({ ...card });
  /** Store integrity values. @param {any} k */
  const write = (k) => { card = { ...k }; };
  /** Record message. @param {string} a @param {string|null} id @param {Record<string, any>} n */
  const notify = (a, id, n) => { reported.push([a, id, n]); return true; };
  /** Record a log line. @param {string} s @param {string} x */
  const onEvent = (s, x) => { log.push(`${s}:${x}`); };
  const reporter = createSecurityReporter({ notify, event: onEvent, storage: { read, write }, now: () => t.ms });
  return { reportedList: reported, protocol: log, t, alarm: reporter };
}

test('Zähler springt: genau eine Meldung je Art und Stunde, danach wieder möglich', () => {
  const { reportedList: reported, t, alarm: reporter } = layout();
  reporter({ hints: NULL });
  reporter({ hints: { ...NULL, throttle: 3 } });
  reporter({ hints: { ...NULL, throttle: 9 } });
  assert.equal(reported.length, 1, 'zweiter Sprung binnen der Stunde: keine zweite Meldung');
  assert.equal(reported[0][0], SECURITY_KIND);
  assert.equal(reported[0][2].urgent, true);
  assert.ok(reported[0][2].priority >= 4);
  t.ms += HOUR + 1;
  reporter({ hints: { ...NULL, throttle: 12 } });
  assert.equal(reported.length, 2, 'nach der Stunde meldet die Art wieder');
  reporter({ hints: { ...NULL, throttle: 12, throttle_account: 1 } });
  assert.equal(reported.length, 3, 'andere Art ist unabhängig');
});

test('erstes Abholen nach dem Neustart ist nur der Ausgangswert; fallender Wert setzt neu', () => {
  const { reportedList: reported, alarm: reporter } = layout();
  reporter({ hints: { ...NULL, throttle: 40, virus: 2 } });
  assert.equal(reported.length, 0);
  reporter({ hints: { ...NULL, throttle: 5 } }); // day change: value drops
  assert.equal(reported.length, 0);
  reporter({ hints: { ...NULL, throttle: 6 } });
  assert.equal(reported.length, 1, 'Anstieg nach dem neuen Ausgangswert zählt');
});

test('Texte und Protokoll enthalten weder Namen noch Adressen noch Inhalte', () => {
  const { reportedList: reported, protocol: log, alarm: reporter } = layout();
  reporter({ hints: NULL, self_test: { separation: 'ok' }, gateway_version: '0.9.0', integrity: 'a'.repeat(64) });
  const all = { throttle: 1, throttle_account: 1, scan_error: 1, virus: 1, heavy_fetch: 1 };
  reporter({ hints: all, self_test: { separation: 'readable' }, gateway_version: '0.9.0', integrity: 'b'.repeat(64) });
  assert.ok(reported.length >= 6, `alle Arten melden (${reported.length})`);
  for (const text of [...reported.map((g) => `${g[2].title} ${g[2].text}`), ...log]) {
    assert.doesNotMatch(text, /\d+\.\d+\.\d+\.\d+|[0-9a-f]{32}|@/, 'keine Adresse, kein Prüfwert, keine Mail');
  }
});

test('Selbsttest „lesbar“: einmal je Übergang, auch beim ersten Sehen; wieder „getrennt“ und erneut lesbar meldet nach der Stunde wieder', () => {
  const { reportedList: reported, t, alarm: reporter } = layout();
  reporter({ hints: NULL, self_test: { separation: 'readable' } });
  reporter({ hints: NULL, self_test: { separation: 'readable' } });
  assert.equal(reported.length, 1);
  t.ms += HOUR + 1;
  reporter({ hints: NULL, self_test: { separation: 'ok' } });
  reporter({ hints: NULL, self_test: { separation: 'readable' } });
  assert.equal(reported.length, 2);
});

test('Prüfwert: gleicher Wert still, anderer Wert bei gleicher Version meldet, neue Version setzt den Ausgangswert neu', () => {
  const { reportedList: reported, t, alarm: reporter } = layout();
  /** Answer with version and integrity value. @param {string} v @param {string|null} h */
  const a = (v, h) => reporter({ hints: NULL, gateway_version: v, integrity: h });
  a('0.9.0', 'aa'); a('0.9.0', 'aa');
  assert.equal(reported.length, 0);
  a('0.9.0', 'bb');
  assert.equal(reported.length, 1, 'anderer Wert, gleiche Version');
  a('0.9.0', 'bb');
  assert.equal(reported.length, 1, 'neuer Wert ist gemerkt, keine Wiederholung');
  t.ms += HOUR + 1;
  a('0.10.0', 'cc');
  a('0.10.0', 'cc');
  assert.equal(reported.length, 1, 'neue Version: nur Ausgangswert');
  a('0.10.0', 'dd');
  assert.equal(reported.length, 2);
  a('0.9.0', 'bb');
  assert.equal(reported.length, 2, 'alte Version mit dem gemerkten Wert: still');
  a('0.10.0', null);
  assert.equal(reported.length, 2, 'ohne Wert keine Meldung');
});

test('Prüfwert-Speicher in alert_state überlebt einen Neustart der App', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT)');
  /** @type {string[]} */ const m = [];
  /** Reporter over the same storage. */
  /** Record message. @param {string} _a @param {string|null} _i @param {{ text: string }} n */
  const notify = (_a, _i, n) => { m.push(n.text); return true; };
  /** Fresh reporter over the same storage. */
  const fresh = () => createSecurityReporter({ notify, storage: alertStorage(db), now: () => 1 });
  fresh()({ gateway_version: '0.9.0', integrity: 'aa' });
  fresh()({ gateway_version: '0.9.0', integrity: 'aa' });
  assert.equal(m.length, 0);
  fresh()({ gateway_version: '0.9.0', integrity: 'zz' });
  assert.equal(m.length, 1, 'Änderung zwischen zwei App-Läufen fällt auf');
});

test('Viel-Abruf: Meldung genau einmal je Konto und Fenster, bei Schwelle+1; neues Fenster zählt neu; Konten getrennt', () => {
  let t = 1000, n = 0;
  /** Count messages. */
  const report = () => { n += 1; };
  const v = createMuchFetch({ nowSec: () => t, report });
  assert.equal(MUCH_FETCH_THRESHOLD, 600);
  for (let i = 0; i < MUCH_FETCH_THRESHOLD; i++) v.tally('a');
  assert.equal(n, 0, 'genau an der Schwelle noch nicht');
  v.tally('a'); v.tally('a');
  assert.equal(n, 1);
  for (let i = 0; i < 100; i++) v.tally('b');
  assert.equal(n, 1, 'anderes Konto bleibt darunter');
  t += 3600;
  for (let i = 0; i < MUCH_FETCH_THRESHOLD + 1; i++) v.tally('a');
  assert.equal(n, 2, 'neues Fenster');
});

test('Prüfwert der Programmdateien: stabil, ändert sich mit Inhalt, Neuberechnung höchstens stündlich', () => {
  const d = tempDir('lh-integ-');
  fs.mkdirSync(path.join(d, 'lib')); fs.mkdirSync(path.join(d, 'public'));
  fs.writeFileSync(path.join(d, 'server.js'), 'a'); fs.writeFileSync(path.join(d, 'lib', 'x.js'), 'b'); fs.writeFileSync(path.join(d, 'public', 'y.html'), 'c');
  const h1 = programHash(d);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(programHash(d), h1);
  let t = 0;
  const i = createIntegrity({ folder: d, nowSec: () => t });
  assert.equal(i.value(), h1);
  fs.writeFileSync(path.join(d, 'lib', 'x.js'), 'b2');
  assert.equal(i.value(), h1, 'binnen der Stunde der Wert vom Start');
  t = 3600;
  assert.notEqual(i.value(), h1, 'nach der Stunde der neue Wert');
  fs.writeFileSync(path.join(d, 'public', 'new.js'), 'n');
  assert.notEqual(programHash(d), h1, 'neue Datei zählt');
  assert.equal(createIntegrity({ folder: path.join(d, 'no-such'), nowSec: () => 0 }).value(), null, 'unlesbar: null');
});

// ---------- gateway d3 security ----------
// Audit run 11, round 3, gateway security: s3-2 (under HTTPS only the __Host- cookie applies).

/**
 * Start the gateway with the account "Anna"; the database stays open so that the test can read it.
 * @param {Record<string, string>} env additional settings (GATEWAY_DOCKER is preset to 0: otherwise /.dockerenv counts, and in the container
 *   127.0.0.1 would also be "outside" and would need HTTPS - that is how these tests failed on Linux in the Docker container)
 * @param {number} extId Account number in the app
 * @returns {Promise<{ p: Awaited<ReturnType<typeof startGateway>>, db: import('node:sqlite').DatabaseSync, atSec: number }>}
 */
async function gatewayWithAnna(env, extId) {
  const d = tempDir('lh-gateway-d3s-');
  putKeyOn(path.join(d, 'sync-key.json'));
  const file = path.join(d, 'gateway.db');
  const now = Math.floor(Date.now() / 1000);
  const db = openDb(file, {});
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', ?, 'Anna', 'anna', 'x', 'active', ?)").run(extId, now);
  const config = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0', GATEWAY_DOCKER: '0', ...env });
  return { p: await startGateway(config, { dbFile: file }), db, atSec: now };
}

/**
 * Start the gateway with an account and a session; queries the login state with the given cookie name.
 * @param {Record<string, string>} env
 * @param {string} cookieName
 * @returns {Promise<boolean>} logged in
 */
async function loggedInWith(env, cookieName) {
  const { p, db, atSec: now } = await gatewayWithAnna(env, 1);
  /** Fixed clock for the session. */
  const token = createSessions({ db, nowSec: () => now }).create('k1', false, false);
  db.close();
  try {
    const r = await fetch(`http://127.0.0.1:${p.ports.guests}/api/auth/state`, { headers: { cookie: `${cookieName}=${token}`, 'x-guest-dialect': 'en2' } });
    return (await r.json()).signed_in === true;
  } finally { await p.stop(); }
}

test('s3-2: unter HTTPS gilt nur das __Host--Cookie; das einfache Cookie wird nicht angenommen (Gegenproben ohne HTTPS und mit richtigem Namen)', async () => {
  assert.equal(await loggedInWith({ GATEWAY_COOKIE_SECURE: '1' }, '__Host-gateway_session'), true, 'richtiger Name unter HTTPS');
  assert.equal(await loggedInWith({ GATEWAY_COOKIE_SECURE: '1' }, 'gateway_session'), false, 'einfacher Name unter HTTPS: abgelehnt');
  assert.equal(await loggedInWith({}, 'gateway_session'), true, 'ohne HTTPS: einfacher Name gilt');
});

test('s3-3: sperren Fehlversuche einen Kontonamen, steht die Kontonummer im Protokoll, der Zähler „throttle_account“ steigt (Gegenprobe: erfundener Name)', async () => {
  const { p, db } = await gatewayWithAnna({}, 77);
  try {
    /** Login with a wrong password. @param {string} name @returns {Promise<void>} */
    const wrong = async (name) => {
      const r = await fetch(`http://127.0.0.1:${p.ports.guests}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-guest-dialect': 'en2' },
        body: JSON.stringify({ name, password: 'wrong-wrong-1' }) });
      await r.arrayBuffer();
    };
    for (let i = 0; i < 5; i += 1) await wrong('Anna');
    const lines = db.prepare("SELECT kind, ext_id FROM ip_log WHERE kind = 'throttle_hit'").all();
    assert.deepEqual(lines.map((z) => z.ext_id), [77], 'eine Zeile mit der Kontonummer');
    /** Sum of a hint counter. @param {string} kind @returns {number} */
    const counter = (kind) => Number(db.prepare("SELECT COALESCE(SUM(value), 0) AS n FROM quota WHERE kind = 'hint' AND key = ?").get(kind)?.n);
    assert.equal(counter('throttle_account'), 1);
    assert.equal(counter('throttle'), 1);
    for (let i = 0; i < 5; i += 1) await wrong('Nobody');
    assert.deepEqual(db.prepare("SELECT ext_id FROM ip_log WHERE kind = 'throttle_hit' ORDER BY id").all().map((z) => z.ext_id), [77, null], 'erfundener Name: keine Nummer');
  } finally { await p.stop(); db.close(); }
});

test('Docker (GATEWAY_DOCKER=1 oder /.dockerenv): Verbindung von 127.0.0.1 gilt als außen und braucht HTTPS; mit GATEWAY_INNER_NETWORKS nicht (Absicht, a11a-5)', async () => {
  /** Login with a wrong password over plain-text HTTP from 127.0.0.1. @param {Record<string, string>} env @returns {Promise<number>} Status */
  const status = async (env) => {
    const { p, db } = await gatewayWithAnna(env, 5);
    try {
      const r = await fetch(`http://127.0.0.1:${p.ports.guests}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-guest-dialect': 'en2' },
        body: JSON.stringify({ name: 'Anna', password: 'wrong-wrong-1' }) });
      await r.arrayBuffer();
      return r.status;
    } finally { await p.stop(); db.close(); }
  };
  assert.equal(await status({ GATEWAY_DOCKER: '1' }), 403, 'Docker, keine Innennetze: außen, Klartext abgelehnt');
  assert.notEqual(await status({ GATEWAY_DOCKER: '1', GATEWAY_INNER_NETWORKS: '127.0.0.0/8' }), 403, 'Docker mit eingetragenem Innennetz: innen');
  assert.notEqual(await status({ GATEWAY_DOCKER: '0' }), 403, 'ohne Docker: Loopback ist innen');
});

// ---------- gateway throttle ----------
// Guest gateway, audit run 10 (a1a-1, a1a-3, j10-3): invitation throttle per invitation and sender, IPv6 as a /64 network, message to the log,
// log lines without secrets. Every claim has a counter-check (this is what the old state looked like: one shared counter for all).

const MIN = 60000;

test('Einladung: Fehlversuche von einem Absender sperren weder andere Einladungen noch andere Absender (a1a-1)', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 5; i++) b.invitationFailure('wrong1', '203.0.113.9');
  assert.equal(b.invitationBlocked('wrong1', '203.0.113.9'), true, 'derselbe Absender, dieselbe Einladung: gesperrt');
  assert.equal(b.invitationBlocked('valid', '203.0.113.9'), false, 'andere Einladung desselben Absenders bleibt frei');
  assert.equal(b.invitationBlocked('wrong1', '198.51.100.7'), false, 'andere Adresse: frei');
  assert.equal(b.isBlocked('invitation', '198.51.100.7'), false, 'ein Gast mit dem Namen „invitation“ teilt keinen Zähler mit den Einladungen');
});

test('Einladung: wer viele verschiedene falsche Links probiert, wird als Adresse gesperrt, die Anmeldung anderer nicht', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 20; i++) b.invitationFailure(`raten${i}`, '203.0.113.9');
  assert.equal(b.invitationBlocked('stillNew', '203.0.113.9'), true);
  assert.equal(b.invitationBlocked('stillNew', '203.0.113.10'), false);
  assert.equal(b.isBlocked('Anna', '203.0.113.9'), false, 'falsche Einladungen sperren nicht die Anmeldung dieser Adresse');
});

test('Einladung: Sperre endet nach 15 Minuten', () => {
  const clock = { ms: 0 };
  const b = createThrottle({ nowMs: () => clock.ms });
  for (let i = 0; i < 5; i++) b.invitationFailure('x', '1.2.3.4');
  clock.ms = 15 * MIN - 1;
  assert.equal(b.invitationBlocked('x', '1.2.3.4'), true);
  clock.ms = 15 * MIN + 1;
  assert.equal(b.invitationBlocked('x', '1.2.3.4'), false);
});

test('IPv6: ein /64-Netz zählt als eine Adresse, IPv4-in-IPv6 wie IPv4 (a1a-3)', () => {
  assert.equal(addressKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), addressKey('2001:db8:1:2::1'));
  assert.notEqual(addressKey('2001:db8:1:2::1'), addressKey('2001:db8:1:3::1'));
  assert.equal(addressKey('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(addressKey('2001:DB8::1'), addressKey('2001:db8:0:0:0:0:0:2'));
  assert.equal(addressKey('203.0.113.9'), '203.0.113.9');
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 20; i++) b.failure(`Name${i}`, `2001:db8:1:2:${i}::1`);
  assert.equal(b.isBlocked('New', '2001:db8:1:2:ffff::9'), true, 'Rotation innerhalb des /64 umgeht die Bremse nicht');
  assert.equal(b.isBlocked('New', '2001:db8:1:3::9'), false, 'ein anderes Netz ist nicht betroffen');
});

test('Bremse: Speicher bleibt auch bei einer Flut frischer Schlüssel begrenzt', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 25000; i++) b.invitationFailure(`flut${i}`, '203.0.113.9');
  assert.equal(b.invitationBlocked('flut24999', '203.0.113.9'), true, 'neueste Einträge bleiben erhalten');
});

test('Bremse meldet das Erreichen der Grenze genau einmal (für das Protokoll)', () => {
  const messages = [];
  const b = createThrottle({ nowMs: () => 0, report: (kind, address) => messages.push([kind, address]) });
  for (let i = 0; i < 8; i++) b.invitationFailure('x', '1.2.3.4');
  assert.deepEqual(messages, [['invitation', '1.2.3.4']]);
  for (let i = 0; i < 5; i++) b.failure('Anna', '5.6.7.8');
  assert.deepEqual(messages.at(-1), ['account', '5.6.7.8']);
});

test('Protokoll: Zeit und Adresse stehen drin, Zeilenumbrüche und Steuerzeichen aus fremden Werten nicht', () => {
  const lines = [];
  const log = createLog({ write: (z) => lines.push(z), nowMs: () => Date.UTC(2026, 11, 8, 12, 0, 0) });
  log('login_failed', { address: '203.0.113.9', account: 'x\nFAKE gateway login_ok' });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^2026-12-08T12:00:00\.000Z gateway login_failed address=203\.0\.113.0 account=x_FAKE_gateway_login_ok$/);
  assert.equal(logValue('a=b c'), 'a_b_c');
  assert.equal(logValue('x'.repeat(500)).length, 80);
});

// ---------- gateway d3 ----------
// Guest gateway, round 3 of audit run 10, gateway side: login throttle per name and address (a3cd3-01), names with Unicode normalization (f3d3-07),
// shorten address (f3d3-08), clock set back (f3d3-09/a3bd3-7), highest number for restored databases (f3d3-03), full disk (bt3d3-05),
// limit set-aside databases (bt3d3-09), loesch_tage 0 (bt3d3-10). Every claim has a counter-check.

const T0 = 1_800_000_000;

test('a3cd3-01: fünf falsche Anmeldungen von einer Adresse sperren den Gast nur dort, nicht von anderen Adressen', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 5; i++) b.failure('Gast Alpha', '198.51.100.7');
  assert.equal(b.isBlocked('Gast Alpha', '198.51.100.7'), true, 'der Angreifer selbst ist gesperrt');
  assert.equal(b.isBlocked('Gast Alpha', '192.0.2.99'), false, 'der Gast von seiner Adresse nicht (vorher: 15 Minuten gesperrt)');
  assert.equal(b.isBlocked('Gast Alpha', '127.0.0.1'), false);
});

test('a3cd3-01: verteilte Versuche auf einen Namen sperren ihn trotzdem – aber erst bei 50, und eine Adresse sperrt sich bei 20 selbst', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 49; i++) b.failure('Anna', `203.0.113.${i + 1}`);
  assert.equal(b.isBlocked('Anna', '192.0.2.99'), false, '49 Fehlversuche von 49 Adressen: noch frei');
  b.failure('Anna', '203.0.113.200');
  assert.equal(b.isBlocked('Anna', '192.0.2.99'), true, '50: der Name ist für alle gesperrt');
  const c = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 20; i++) c.failure(`Name${i}`, '1.2.3.4');
  assert.equal(c.isBlocked('Neu', '1.2.3.4'), true, 'Grenze je Adresse gilt weiter');
});

test('a3cd3-01: ein Erfolg setzt nur Name und Adresse zurück, nicht die Versuche anderer Adressen', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 4; i++) { b.failure('Anna', '10.0.0.1'); b.failure('Anna', '10.0.0.2'); }
  b.success('Anna', '10.0.0.1');
  b.failure('Anna', '10.0.0.1');
  assert.equal(b.isBlocked('Anna', '10.0.0.1'), false, 'nach dem Erfolg beginnt diese Adresse bei 1');
  b.failure('Anna', '10.0.0.2');
  assert.equal(b.isBlocked('Anna', '10.0.0.2'), true, 'die andere Adresse hatte 4 und bleibt gezählt');
});

test('f3d3-07: Namen werden Unicode-normalisiert verglichen (é als ein Zeichen = e plus Akzent), Schreibweise in GROSS gleich', () => {
  assert.equal(smallName('René'), smallName('René'));
  assert.equal(smallName('RENÉ'), smallName('René'));
  assert.notEqual(smallName('René'), smallName('Rene'), 'Gegenprobe: ohne Akzent ist es ein anderer Name');
});

test('f3d3-08: IPv6 mit „::“ wird nach Gruppen gekürzt, nicht am Text', () => {
  assert.equal(shortenAddress('2001:db8::aaaa:bbbb:cccc:dddd'), '2001:db8:0::');
  assert.equal(shortenAddress('::1'), '0:0:0::');
  assert.equal(shortenAddress('2003:e5:1f0a:3b00:1:2:3:4'), '2003:e5:1f0a::', 'volle Adresse wie bisher');
  assert.equal(shortenAddress('::ffff:203.0.113.9'), '203.0.113.0', 'abgebildete IPv4 wie bisher');
  assert.equal(shortenAddress('fe80::1'), 'fe80:0:0::');
});

test('f3d3-09: springt die Uhr nach dem Start zurück, nimmt die Pforte die Anfragen der App wieder an', () => {
  const n = createNonceStorage(120, T0 + 3600);
  assert.equal(n.consume('a', T0, T0), true, 'Start lag eine Stunde in der Zukunft, die Uhr ist zurück: angenommen');
  assert.equal(n.consume('b', T0 + 10, T0 - 5), false, 'eine Anfrage von vor dem (korrigierten) Start gilt weiter als Wiederholung');
  assert.equal(n.consume('a', T0 + 20, T0 + 20), false, 'dieselbe Nonce zweimal: abgelehnt');
});

test('f3d3-03: die Antwort trägt die höchste je vergebene Nummer; sie bleibt, wenn Ereignisse quittiert und gelöscht sind', () => {
  const db = openDb(':memory:');
  const sync = createSync({ db, config: { eventPage: 100 }, keyVersion: 1, nowSec: () => T0 });
  assert.equal(sync.events(new URL('http://x/sync/events')).max_seq, 0);
  for (let i = 0; i < 3; i++) writeEvent(db, 'account_created', { account_id: `k${i}` }, T0);
  db.prepare('DELETE FROM events WHERE seq = 3').run();
  assert.equal(sync.events(new URL('http://x/sync/events')).max_seq, 3);
});

/** Database stub whose COMMIT fails on the full disk and which has no transaction afterwards. */
function platesDb() {
  return {
    /** Behaves like a full disk: COMMIT fails, ROLLBACK finds no transaction any more. */
    exec(sql) {
    if (sql === 'COMMIT') throw Object.assign(new Error('database or disk is full'), { errcode: 13 });
    if (sql === 'ROLLBACK') throw new Error('cannot rollback - no transaction is active');
    } };
}

test('bt3d3-05: volle Platte beim COMMIT: der Fehler sagt „kann nicht speichern“ (503), nicht „cannot rollback“', () => {
  const old = console.error;
  const lines = [];
  console.error = (z) => lines.push(String(z));
  try {
    assert.throws(() => inTransaction(platesDb(), () => 1), (e) => e instanceof RequestError && e.status === 503);
  } finally { console.error = old; }
  assert.ok(lines.some((z) => z.includes('disk_full')), 'steht im Dienstprotokoll');
  /** Like a full disk: COMMIT fails, ROLLBACK finds no transaction. */
  assert.throws(() => inTransaction({ exec() {} }, () => { throw new Error('anderer Fehler'); }), /anderer Fehler/, 'Gegenprobe: sonstige Fehler bleiben, wie sie sind');
});

test('bt3d3-05: kann das Lebenszeichen nicht geschrieben werden (Platte voll), kommen die Ereignisse trotzdem an', () => {
  const real = openDb(':memory:');
  const db = { prepare: (sql) => (/INSERT INTO lebenszeichen/.test(sql)
    /** Send settings command. */
    ? { run() { throw Object.assign(new Error('database or disk is full'), { errcode: 13 }); } } : real.prepare(sql)) };
  const old = console.error;
  /** Record the messages of the service log. */
  console.error = () => {};
  try {
    const sync = createSync({ db, config: { eventPage: 100 }, keyVersion: 1, nowSec: () => T0 });
    assert.deepEqual(sync.events(new URL('http://x/sync/events')).events, []);
  } finally { console.error = old; }
});

test('bt3d3-09: von den beiseitegelegten Datenbanken bleiben nur die drei neuesten (samt -wal/-shm)', () => {
  const d = tempDir('lh-gateway-d3-');
  const file = path.join(d, 'gateway.db');
  for (const stamp of ['20260101T000000Z', '20260102T000000Z', '20260103T000000Z', '20260104T000000Z']) {
    fs.writeFileSync(`${file}.broken-${stamp}`, 'alt');
    fs.writeFileSync(`${file}.broken-${stamp}-wal`, 'alt');
  }
  fs.writeFileSync(file, 'das ist keine Datenbank '.repeat(200));
  const old = console.error;
  /** Discard the messages of the service log. */
  console.error = () => {};
  try { openDb(file, { nowMs: () => Date.UTC(2026, 11, 8, 12, 0, 0) }).close(); } finally { console.error = old; }
  const rest = fs.readdirSync(d).filter((n) => n.includes('.broken-')).sort();
  assert.deepEqual(rest.filter((n) => !n.endsWith('-wal')).map((n) => n.slice(-16)), ['20260103T000000Z', '20260104T000000Z', '20261208T120000Z']);
  assert.ok(!rest.some((n) => n.includes('20260101') || n.includes('20260102')), 'die ältesten sind samt -wal weg');
  assert.ok(fs.existsSync(`${file}.broken-20261208T120000Z`), 'die gerade beiseitegelegte bleibt natürlich');
});

test('bt3d3-10: loesch_tage=0 wird abgelehnt (1 bis 3650), statt still zu 30 zu werden', () => {
  const db = openDb(':memory:');
  const b = createCommands({ db, nowSec: () => T0 });
  let n = 0;
  /** Send settings command. */
  const send = (extra) => b.runCommand({ command_id: `einst-${String(++n).padStart(8, '0')}`, kind: 'settings_set', protection: 'two_factor', from_outside: false, ...extra });
  assert.throws(() => send({ delete_days: 0 }), (e) => e.status === 400);
  assert.equal(send({ delete_days: 1 }).ok, true, 'Gegenprobe: 1 Tag geht');
  assert.equal(send({ delete_days: 3650 }).ok, true);
  assert.throws(() => send({ delete_days: 3651 }), (e) => e.status === 400);
});
