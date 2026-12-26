// Guest gateway as a running service: database, write paths, service file, operation

import test from 'node:test';
import assert from 'node:assert/strict';
import { sendRequestError } from '../../layerholm/lib/http/http-answer.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inboxFolderMode } from '../../layerholm/lib/printing/queue.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { putKeyOn } from '../../layerholm/gateway/lib/keys.js';
import { startGateway } from '../../layerholm/gateway/lib/start.js';
import { originOf } from '../../layerholm/gateway/lib/guest-api.js';
import { insideChecker } from '../../layerholm/gateway/lib/inner-networks.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { isPlateFull } from '../../layerholm/gateway/lib/helpers.js';
import { wrap } from '../../layerholm/gateway/lib/handler.js';
import { createHints } from '../../layerholm/gateway/lib/hints.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { setTimezone, tagFrom, TIMEZONE_STANDARD } from '../../layerholm/gateway/lib/wish-states.js';
import { appointmentFields } from '../../layerholm/gateway/lib/wish-pickup.js';
import { hintsOut } from '../../layerholm/lib/gateway/gateway-client.js';
import { hintReporter } from '../../layerholm/lib/gateway/gateway-start.js';
import { tempDir } from '../../tools/temp-run.mjs';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createSync } from '../../layerholm/gateway/lib/sync.js';

// ---------- gateway d2 write paths ----------
// Audit run 11, round 2 (bk2-2): a folder made read-only by systemd (EROFS) gives an understandable message instead of "Interner Fehler".

/** Writes nothing (log muted). */
function mute() { /* mute */ }

/** Response stub that holds status and body. */
function stub() {
  const r = /** @type {any} */ ({
    headersSent: false,
    status: 0,
    body: '',
    /** Set a header (ignored). */
    setHeader() { /* not needed */ },
    /** Remember the status. */
    writeHead(/** @type {number} */ s) { r.status = s; r.headersSent = true; },
    /** Remember body. */
    end(/** @type {string} */ b) { r.body = String(b || ''); },
  });
  return r;
}

test('bk2-2: EROFS nennt den Grund (Dienst darf dort nicht schreiben), ohne Pfad; Gegenprobe: andere Fehler bleiben „Interner Fehler“', () => {
  const log = console.error;
  console.error = mute;
  try {
    const a = stub();
    sendRequestError(a, Object.assign(new Error("EROFS: read-only file system, open '/mnt/nas/x'"), { code: 'EROFS' }));
    assert.equal(a.status, 507);
    assert.match(JSON.parse(a.body).error, /schreibgeschützt.*ReadWritePaths/s);
    assert.doesNotMatch(a.body, /\/mnt\/nas/);
    const b = stub();
    sendRequestError(b, new Error('irgendwas'));
    assert.equal(b.status, 500);
    assert.match(JSON.parse(b.body).error, /Interner Fehler/);
  } finally { console.error = log; }
});

test('bk2-5: die Scan-Frist der Pforte liegt über dem Signatur-Nachladen von clamd (rund 40 s)', async () => {
  const { TOTAL_MS: TOTAL_MS } = await import('../../layerholm/gateway/lib/clamd.js');
  assert.ok(TOTAL_MS >= 60000, `Frist ${TOTAL_MS} ms`);
});

// ---------- gateway syscall filter ----------
// The gateway service runs with SystemCallFilter=~@privileged (layerholm-gateway.service). Calls from that group end the
// process with SIGSYS: fs.copyFileSync / fs.cpSync (libuv calls fchown) and every chown variant. On Windows and in CI there
// is no such filter, so only this source check catches it (E1b3, 16.12.2026: the gateway died in a test container during the update).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GATEWAY = path.join(ROOT, 'layerholm', 'gateway');
const FORBIDDEN = /\b(copyFileSync|copyFile|cpSync|cp|chown|chownSync|fchown|fchownSync|lchown|lchownSync)\s*\(/;

/**
 * Runtime .js/.mjs files of the gateway (without public/, which runs in the browser).
 * @param {string} dir absolute folder
 * @returns {string[]}
 */
function runtimeFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', 'public'].includes(e.name) ? [] : runtimeFiles(p);
    return /\.m?js$/.test(e.name) ? [p] : [];
  });
}

/**
 * Lines that call a filtered function (comments skipped).
 * @param {string} src file content
 * @returns {string[]}
 */
export function forbiddenCalls(src) {
  return src.split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l) && FORBIDDEN.test(l));
}

// source guard: precondition on the systemd unit: the check below is only meaningful while systemd filters @privileged, and systemd does not run here
test('the service file still filters @privileged (otherwise this test is pointless)', () => {
  const unit = fs.readFileSync(path.join(GATEWAY, 'layerholm-gateway.service'), 'utf8');
  assert.match(unit, /^SystemCallFilter=~.*@privileged/m);
});

test('gateway code calls nothing the filter forbids', () => {
  const hits = runtimeFiles(GATEWAY).flatMap((f) => forbiddenCalls(fs.readFileSync(f, 'utf8')).map((l) => `${path.relative(ROOT, f)}: ${l.trim()}`));
  assert.deepEqual(hits, []);
});

test('counter-check: the old backup line would be found', () => {
  assert.equal(forbiddenCalls("  fs.copyFileSync(file, copy);\n  // fs.copyFileSync in a comment\n").length, 1);
});

// ---------- gateway l11 print folder ----------
// Audit run 11 (a11c-3): the incoming folder of the queue stays locked with PRINTFILES_PRIVATE=1 (770), otherwise open as before (777).

test('a11c-3: PRINTFILES_PRIVATE=1 ergibt 770, Gegenprobe: ohne Schalter 777', () => {
  assert.equal(inboxFolderMode({ PRINTFILES_PRIVATE: '1' }), 0o770);
  assert.equal(inboxFolderMode({}), 0o777);
  assert.equal(inboxFolderMode({ PRINTFILES_PRIVATE: '0' }), 0o777);
});

// ---------- gateway l11r operation ----------
// Audit run 11, remaining fixes (agent RL): gateway operation. a11a-5/D4 (inside/outside), a11a-7/D3 (__Host- cookie, HSTS), bt11-2/13 (disk full = 507),
// D5/a11a-6 (clamd strict, limit), a11a-3 (hint counter), f11-x3/D8 (time zone of the app), k11-6/D9 (name after acknowledgement), l11-a15 (date in the text).

const T0 = 1_800_000_000;
/** Discard the output. */
function nothing() { /* empty */ }

/** Request stub with peer and headers. */
const request = (/** @type {string} */ adr, head = {}) => /** @type {any} */ ({ socket: { remoteAddress: adr }, headers: head });

test('a11a-5/D4: unter Docker ist das Gateway 172.x außen, ein eingetragenes Heimnetz innen; ohne Docker und ohne Netze gilt die alte Regel', () => {
  const docker = insideChecker({ docker: true, networks: [] });
  assert.equal(originOf(request('172.17.0.1'), [], docker).outside, true);
  const withNetwork = insideChecker({ docker: true, networks: ['192.168.178.0/24'] });
  assert.equal(originOf(request('192.168.178.7'), [], withNetwork).outside, false);
  assert.equal(originOf(request('172.17.0.1'), [], withNetwork).outside, true);
  assert.equal(originOf(request('10.0.0.5'), [], withNetwork).outside, true, 'private Adresse ausserhalb der Netze ist außen');
  assert.equal(originOf(request('192.168.1.5')).outside, false, 'ohne Vorgabe: private Adresse = innen');
  assert.equal(originOf(request('203.0.113.9')).outside, true);
});

test('bt11-2/13: Plattenfehler werden erkannt; umhuellen antwortet 507 auch ohne Socket, ein anderer Fehler bleibt 500', async () => {
  assert.equal(isPlateFull(Object.assign(new Error('x'), { code: 'ENOSPC' })), true);
  assert.equal(isPlateFull(new Error('other')), false);
  /** Send a request through 'umhuellen' with this error; returns the status code. @param {any} error */
  const run = async (error) => {
    /** @type {any} */
    const res = { statusCode: 0, headersSent: false, writableEnded: false, setHeader() {}, once() {}, writeHead(c) { this.statusCode = c; }, end() { this.writableEnded = true; } };
    const old = console.error;
    console.error = nothing;
    try {
      await new Promise((done) => {
        res.end = done;
        wrap(async () => { throw error; })({ method: 'POST', url: '/x', socket: null, headers: {} }, res);
      });
    } finally { console.error = old; }
    return res.statusCode;
  };
  assert.equal(await run(Object.assign(new Error('full'), { code: 'ENOSPC' })), 507);
  assert.equal(await run(new Error('broken')), 500);
});

test('D5/a11a-6: clamd eingetragen = streng ab Werk (Gegenprobe: ausgeschaltet, ohne clamd), Grenze einstellbar', () => {
  const base = { GATEWAY_KEY_FILE: 'x' };
  /** Configuration with files and the additional values. */
  const k = (/** @type {Record<string,string>} */ e) => loadConfig({ ...base, GATEWAY_FILES: '1', ...e });
  assert.equal(k({ GATEWAY_CLAMD: '/run/clamd.sock' }).clamdStrict, true);
  assert.equal(k({ GATEWAY_CLAMD: '/run/clamd.sock', GATEWAY_CLAMD_STRICT: '0' }).clamdStrict, false);
  assert.equal(k({}).clamdStrict, false);
  assert.equal(k({ GATEWAY_CLAMD: '/run/clamd.sock' }).clamdMaxBytes, 25 * 1048576);
  assert.equal(k({ GATEWAY_CLAMD: '/run/clamd.sock', GATEWAY_CLAMD_MAX_MB: '10' }).clamdMaxBytes, 10 * 1048576);
});

test('a11a-3: Hinweis-Zähler zählen je Art, zeigen heute und gestern, vorgestern nicht; unbekannte Art wird ignoriert', () => {
  const db = openDb(':memory:');
  let now = T0;
  const h = createHints({ db, nowSec: () => now });
  h.tally('throttle'); h.tally('throttle'); h.tally('scan_error'); h.tally('virus'); h.tally('heavy_fetch'); h.tally('nonsense');
  assert.deepEqual(h.current(), { throttle: 2, scan_error: 1, throttle_account: 0, virus: 1, heavy_fetch: 1 });
  now += 86400;
  h.tally('throttle');
  assert.equal(h.current().throttle, 3, 'gestern zählt mit');
  now += 2 * 86400;
  assert.deepEqual(h.current(), { throttle: 0, scan_error: 0, throttle_account: 0, virus: 0, heavy_fetch: 0 });
});

test('a11a-3: die App übernimmt nur bekannte Zähler und meldet höchstens alle 30 Minuten und nur bei Anstieg', () => {
  assert.deepEqual(hintsOut({ throttle: 3, scan_error: -1, virus: 2, x: 5 }), { throttle: 3, scan_error: 0, throttle_account: 0, virus: 2, heavy_fetch: 0 });
  assert.deepEqual(hintsOut(null), { throttle: 0, scan_error: 0, throttle_account: 0, virus: 0, heavy_fetch: 0 });
  /** @type {string[]} */
  const messages = [];
  let t = 1_000_000;
  const m = hintReporter((_s, text) => messages.push(text), () => t);
  m({ throttle: 0, scan_error: 0, throttle_account: 0 });
  assert.equal(messages.length, 0);
  m({ throttle: 2, scan_error: 0, throttle_account: 0 });
  m({ throttle: 3, scan_error: 0, throttle_account: 0 });
  assert.equal(messages.length, 1, 'binnen der Frist keine zweite Meldung');
  t += 3_700_000;
  m({ throttle: 2, scan_error: 0, throttle_account: 0 });
  assert.equal(messages.length, 1, 'kein Anstieg, keine Meldung');
  m({ throttle: 4, scan_error: 1, throttle_account: 0 });
  assert.equal(messages.length, 3);
  assert.ok(messages.every((x) => !/\d+\.\d+\.\d+\.\d+/.test(x)), 'keine Adressen im Text');
});

test('f11-x3/D8 und l11-a15: Zeitzone der App gilt für den Tag; ungültige Namen ändern nichts; der Terminfehler nennt echte Daten', () => {
  try {
    assert.equal(setTimezone('Pacific/Kiritimati'), 'Pacific/Kiritimati');
    const late = Date.UTC(2026, 5, 1, 12, 0) / 1000;
    assert.equal(tagFrom(late), '2026-06-02', 'UTC+14 ist schon am nächsten Tag');
    assert.equal(setTimezone('Gibt/EsNicht'), 'Pacific/Kiritimati');
    setTimezone(TIMEZONE_STANDARD);
    assert.equal(tagFrom(late), '2026-06-01');
    assert.throws(() => appointmentFields('2020-01-01', null, late), /Der Termin muss zwischen dem 01\.06\.2026 und dem 31\.07\.2026 liegen/);
  } finally { setTimezone(TIMEZONE_STANDARD); }
});

test('k11-6/D9: nach der Quittung fehlt der Name in der Nutzlast des Ereignisses, andere Felder bleiben (Gegenprobe: vor der Quittung steht er da)', () => {
  const db = openDb(':memory:');
  const ins = db.prepare('INSERT INTO events (kind, payload, created_at, acked) VALUES (?, ?, ?, 0)');
  ins.run('account_created', JSON.stringify({ name: 'Anna', ext_id: 5 }), T0);
  ins.run('account_created', JSON.stringify({ name: 'Bert', ext_id: 6 }), T0);
  const b = createCommands({ db, nowSec: () => T0, filesFolder: null });
  const before = JSON.parse(String(db.prepare('SELECT payload FROM events WHERE seq = 2').get().payload));
  assert.equal(before.name, 'Bert');
  b.receipt({ until_seq: 1 });
  /** Payload of the event with this number. */
  const z = (/** @type {number} */ s) => JSON.parse(String(db.prepare('SELECT payload FROM events WHERE seq = ?').get(s).payload));
  assert.equal(z(1).name, undefined);
  assert.equal(z(1).ext_id, 5);
  assert.equal(z(2).name, 'Bert', 'nicht acknowledged: unverändert');
});

/** Start the gateway in memory, fetch GET /gast, return the headers. */
async function headFromGuest(/** @type {Record<string, string>} */ env) {
  const d = tempDir('lh-gateway-l11r-');
  putKeyOn(path.join(d, 'sync-key.json'));
  const p = await startGateway(loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0', ...env }), { dbFile: ':memory:' });
  try {
    const r = await fetch(`http://127.0.0.1:${p.ports.guests}/guest`);
    await r.arrayBuffer();
    return r.headers;
  } finally { await p.stop(); }
}

test('a11a-7/D3: HSTS nur über HTTPS (Gegenprobe: ohne HTTPS-Betrieb kein Kopf)', async () => {
  assert.match(String((await headFromGuest({ GATEWAY_COOKIE_SECURE: '1' })).get('strict-transport-security')), /max-age=\d+/);
  assert.equal((await headFromGuest({})).get('strict-transport-security'), null);
});

// ---------- gateway db ----------
// Guest gateway, audit run 10 (bt10-08, bt10-10): a damaged gateway.db is set aside instead of a crash loop; newer schemas never;
// the sign of life is not written on every query.

/** Own folder per test. */
const folder = () => tempDir('lh-gateway-db-');
/** Silence console.error and record it. */
function muteDb(f) {
  const old = console.error;
  const lines = [];
  console.error = (z) => lines.push(String(z));
  try { return { result: f(), lineList: lines }; } finally { console.error = old; }
}

test('beschädigte gateway.db: beiseitegelegt (nicht gelöscht), neue leere Datenbank, Meldung im Protokoll', () => {
  const d = folder();
  const file = path.join(d, 'gateway.db');
  fs.writeFileSync(file, 'das ist keine Datenbank, nur Text '.repeat(200));
  const { result: db, lineList: lines } = muteDb(() => openDb(file, { nowMs: () => Date.UTC(2026, 11, 8, 12, 0, 0) }));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 0, 'neue Datenbank ist benutzbar');
  db.close();
  const aside = fs.readdirSync(d).filter((n) => n.startsWith('gateway.db.broken-'));
  assert.equal(aside.length, 1, 'alte Datei liegt beiseite');
  assert.match(fs.readFileSync(path.join(d, aside[0]), 'utf8'), /^das ist keine Datenbank/);
  assert.match(lines.join('\n'), /database_broken .*gateway\.db\.broken-20261208T120000Z/);
  fs.rmSync(d, { recursive: true, force: true });
});

test('Gegenprobe: mit beiseite=false bricht die Pforte bei beschädigter Datei ab und lässt sie unberührt', () => {
  const d = folder();
  const file = path.join(d, 'gateway.db');
  fs.writeFileSync(file, 'broken'.repeat(500));
  assert.throws(() => openDb(file, { aside: false }), /not a database|malformed/i);
  assert.equal(fs.readdirSync(d).length, 1);
  fs.rmSync(d, { recursive: true, force: true });
});

test('Datenbank einer neueren Pforte wird nie beiseitegelegt, sondern mit Hinweis abgelehnt', () => {
  const d = folder();
  const file = path.join(d, 'gateway.db');
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA user_version=99');
  raw.close();
  assert.throws(() => openDb(file), /Schema 99/);
  assert.deepEqual(fs.readdirSync(d), ['gateway.db']);
  fs.rmSync(d, { recursive: true, force: true });
});

test('startGateway mit beschädigter Datei: läuft nach dem Beiseitelegen und beantwortet /health', async () => {
  const d = folder();
  fs.writeFileSync(path.join(d, 'gateway.db'), 'x'.repeat(4096));
  const config = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_ENABLED: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0', GATEWAY_HOST: '127.0.0.1' });
  putKeyOn(config.keyFile);
  const orig = console.error;
  /** Do not print the message of the gateway. */
  console.error = () => { /* do not print the message of the gateway here */ };
  let p;
  try { p = await startGateway(config); } finally { console.error = orig; }
  const r = await fetch(`http://127.0.0.1:${p.ports.guests}/health`);
  assert.equal(r.status, 200);
  await p.stop();
  assert.ok(fs.readdirSync(d).some((n) => n.startsWith('gateway.db.broken-')));
  fs.rmSync(d, { recursive: true, force: true });
});

test('Konfiguration: GATEWAY_BROKEN_DB_ASIDE=0 schaltet das Beiseitelegen ab', () => {
  assert.equal(loadConfig({ GATEWAY_DATA_DIR: os.tmpdir() }).dbAside, true);
  assert.equal(loadConfig({ GATEWAY_DATA_DIR: os.tmpdir(), GATEWAY_BROKEN_DB_ASIDE: '0' }).dbAside, false);
});

test('Lebenszeichen: höchstens einmal je Minute geschrieben, nicht bei jeder Abfrage', () => {
  const db = openDb(':memory:');
  const clock = { atSec: 1_800_000_000 };
  const s = createSync({ db, config: { eventPage: 100 }, keyVersion: 1, nowSec: () => clock.atSec });
  /** Timestamp of the app's last sign of life. */
  const state = () => db.prepare('SELECT app_last FROM heartbeat WHERE id = 1').get()?.app_last;
  s.events(new URL('http://x/sync/events'));
  assert.equal(state(), 1_800_000_000);
  clock.atSec += 20;
  s.events(new URL('http://x/sync/events'));
  assert.equal(state(), 1_800_000_000, 'nach 20 s nicht neu geschrieben');
  clock.atSec += 45;
  s.events(new URL('http://x/sync/events'));
  assert.equal(state(), 1_800_000_065, 'nach über einer Minute geschrieben');
});
