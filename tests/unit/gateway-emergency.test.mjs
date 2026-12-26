// Guest gateway: emergency lock after a data breach, and blocking a guest while the gateway is away

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayEmergency } from '../../layerholm/lib/gateway/gateway-emergency.js';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createFiles } from '../../layerholm/gateway/lib/files.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { setSetting } from '../../layerholm/gateway/lib/helpers.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { createSecurity } from '../../layerholm/lib/auth/security.js';
import { waitUntil } from '../helpers.mjs';
import { createGatewayLock } from '../../layerholm/lib/gateway/gateway-lock.js';

// ---------- gateway emergency app ----------
// Data breach, emergency lock in the app (lib/gateway/gateway-emergency.js): confirmation needed, wish survives the restart, command to the gateway, repeat after collecting,
// taking over a foreign lock, never open by itself, inviting locked, feature off = 404.
// Stubs instead of the gateway; rights (admin only): see tests/gateway-emergency-app-test.mjs.
// Counter-check: with the check for confirmed removed in route() -> test 1 red.
// Usage: node --test tests/unit/

/** Error class like HttpError of the core. */
class StubError extends Error {
  /** @param {number} code @param {string} text */
  constructor(code, text) { super(text); this.code = code; }
}

/** App with in-memory database and gateway stub; 'angenommen' = whether the gateway accepts commands, 'melde' = what it reports as state. */
function layout(db = new DatabaseSync(':memory:')) {
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE IF NOT EXISTS sessions (token TEXT, user_id INTEGER);
    CREATE TABLE IF NOT EXISTS gateway_guests (user_id INTEGER, status TEXT, invitation_until INTEGER);`);
  const z = { an: true, accepted: true, reportOutage: /** @type {boolean|null} */ (false), commands: /** @type {boolean[]} */ ([]), sent: 0, log: /** @type {string[]} */ ([]) };
  /** Send settings to the gateway: just count. */
  const send = async () => { z.sent += 1; };
  /** Command of the app to the stub: throws if it is not reachable, otherwise it remembers the state. @param {string} _kind @param {{ on: boolean }} f */
  const command = async (_kind, f) => {
    if (!z.accepted) throw new Error('gone');
    z.commands.push(f.on); z.reportOutage = f.on;
  };
  const n = createGatewayEmergency({ db, HttpError: /** @type {any} */ (StubError), featOn: () => z.an, settings: () => ({ dispatch: send }),
    gateway: () => ({ status: () => ({ connected: z.accepted, emergency: z.reportOutage }), connection: { client: { runCommand: command } } }), log: (m) => z.log.push(m) });
  return { db, z, n };
}
/** Read a setting from the database. @param {DatabaseSync} db @param {string} k @returns {any} */
const value = (db, k) => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k); return r ? JSON.parse(String(r.value)) : undefined; };

test('Sperren und Aufheben brauchen { locked, confirmed: true }; GET ändert nichts', async () => {
  const { n, z } = layout();
  for (const b of [null, {}, { locked: true }, { locked: true, confirmed: 'yes' }, { confirmed: true }, { locked: 'true', confirmed: true }]) {
    await assert.rejects(() => n.route('POST', b, 'chef'), (/** @type {any} */ e) => e.code === 400);
  }
  assert.equal((await n.route('GET', null, 'chef')).locked, false);
  assert.deepEqual(z.commands, []);
});

test('Sperren: Wunsch gespeichert, von außen aus, Sitzungen der Gäste weg, Einladungen abgelaufen, Befehl gesendet, Zeile im Protokoll', async () => {
  const { db, n, z } = layout();
  db.exec("INSERT INTO sessions VALUES ('t1', 5), ('t2', 9); INSERT INTO gateway_guests VALUES (5, 'active', NULL), (6, 'invited', 4102444800);");
  const s = await n.route('POST', { locked: true, confirmed: true }, 'chef');
  assert.equal(s.locked, true);
  assert.equal(s.confirmed, true);
  assert.deepEqual(z.commands, [true]);
  assert.equal(value(db, 'gateway_emergency'), 1);
  assert.equal(value(db, 'gateway_external'), 0);
  assert.equal(z.sent, 1, 'Einstellungen („von außen: aus“) gehen an die Pforte');
  assert.deepEqual(db.prepare('SELECT token FROM sessions').all().map((r) => r.token), ['t2'], 'nur die Sitzungen der Gäste enden');
  assert.ok(Number(db.prepare("SELECT invitation_until AS b FROM gateway_guests WHERE user_id = 6").get()?.b) < 4102444800, 'Einladung abgelaufen');
  assert.match(z.log[0], /Notfall-Sperre gesetzt \(durch chef\)/);
  assert.throws(() => n.assertOpen(), (/** @type {any} */ e) => e.code === 409, 'Einladen ist gesperrt');
});

test('Wunsch übersteht den Neustart der App; Pforte nicht erreichbar: später erneut senden, nie von selbst öffnen', async () => {
  const a = layout();
  a.z.accepted = false;
  const s = await a.n.route('POST', { locked: true, confirmed: true }, 'chef');
  assert.equal(s.confirmed, false);
  assert.match(s.hint, /noch nicht bestätigt/);
  const b = layout(a.db); // new app, same database
  assert.equal(b.n.state().locked, true);
  b.z.accepted = true; b.z.reportOutage = false; // gateway came up again, reports "not locked"
  await b.n.catchUp();
  assert.deepEqual(b.z.commands, [true], 'Sperre wird nachgesendet');
  await b.n.catchUp();
  assert.deepEqual(b.z.commands, [true], 'meldet die Pforte gesperrt, nichts mehr senden');
  b.z.reportOutage = null;
  await b.n.catchUp();
  assert.deepEqual(b.z.commands, [true], 'Stand unbekannt: nichts tun');
});

test('Aufheben: nur die Sperre fällt; nicht angenommen bleibt offen und wird nachgesendet', async () => {
  const { db, n, z } = layout();
  await n.route('POST', { locked: true, confirmed: true }, 'chef');
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run('1', 'gateway_external');
  z.accepted = false;
  const s = await n.route('POST', { locked: false, confirmed: true }, 'chef');
  assert.equal(s.locked, false);
  assert.equal(s.unlock_pending, true);
  assert.equal(value(db, 'gateway_external'), 1, 'Aufheben ändert „von außen“ nicht');
  z.accepted = true; z.reportOutage = true;
  await n.catchUp();
  assert.deepEqual(z.commands, [true, false]);
  assert.equal(n.state().unlock_pending, false);
  assert.equal(n.state().confirmed, true);
  n.assertOpen(); // no longer throws
});

test('Pforte meldet eine Sperre, die die App nicht kennt: App übernimmt sie, öffnet nie von selbst', async () => {
  const { db, n, z } = layout();
  z.reportOutage = true;
  await n.catchUp();
  assert.equal(value(db, 'gateway_emergency'), 1);
  assert.deepEqual(z.commands, []);
  assert.match(z.log[0], /übernimmt sie/);
  z.reportOutage = false; // gateway reports free, the app wants the lock: send again instead of opening
  await n.catchUp();
  assert.deepEqual(z.commands, [true]);
});

test('Funktion „gastpforte“ aus: 404, nichts verändert', async () => {
  const { db, n, z } = layout();
  z.an = false;
  await assert.rejects(() => n.route('POST', { locked: true, confirmed: true }, 'chef'), (/** @type {any} */ e) => e.code === 404);
  assert.equal(value(db, 'gateway_emergency'), undefined);
});

// ---------- gateway emergency upload ----------
// Emergency lock (data breach) during a running upload: the gateway no longer stores the file (503), nothing stays in the folder and no row
// in the database. Counter-check: without the lock the same upload goes through. Counter-check in the code: without the check in lib/files.js (lege) the test fails.

const T0 = 1_800_000_000;
/** Binary STL with two triangles. */
const STL = Buffer.alloc(184, 1);
STL.writeUInt32LE(2, 80);

/**
 * Gateway with files on and a mock scanner that sets the lock in the middle of the upload (after receiving, before storing).
 * @param {boolean} lock whether the scanner sets the lock
 * @returns {{ db: import('node:sqlite').DatabaseSync, data: string, files: ReturnType<typeof createFiles> }}
 */
function layoutUpload(lock) {
  const db = openDb(':memory:');
  const data = tempDir('lh-gateway-nu-');
  const config = loadConfig({ GATEWAY_DATA_DIR: data, GATEWAY_FILES: '1' });
  db.prepare('INSERT INTO heartbeat (id, app_last, key_version) VALUES (1, ?, 1)').run(T0);
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k1', 1, 'Anna', 'anna', 'x', T0);
  const scanner = {
    /** Scan reports clean; the lock is set right now. */
    async scan() {
      if (lock) setSetting(db, 'emergency_lock', '1');
      return { status: 'clean' };
    },
  };
  return { db, data, files: createFiles({ db, config, nowSec: () => T0, scanner }) };
}

/**
 * Request stub with the file as body.
 * @returns {any}
 */
function request() {
  const req = Object.assign(Readable.from([STL]), { headers: { 'content-length': String(STL.length) }, setTimeout: () => req });
  return req;
}

/**
 * All files under the gateway folder (without folders themselves).
 * @param {string} data
 * @returns {string[]}
 */
function lies(data) {
  return fs.readdirSync(path.join(data, 'files'), { recursive: true }).map(String).filter((n) => fs.statSync(path.join(data, 'files', n)).isFile());
}

test('Sperre während des Uploads: 503, nichts liegt im Ordner, keine Zeile', async () => {
  const { db, data, files } = layoutUpload(true);
  await assert.rejects(files.upload({ kid: 'k1', name: 'Anna' }, null, request(), 'x.stl'), (/** @type {any} */ e) => e.status === 503 && /geschlossen/.test(e.message));
  assert.deepEqual(lies(data), [], 'weder Datei noch Temp-Datei');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM files').get()?.n, 0, 'keine Zeile');
  fs.rmSync(data, { recursive: true, force: true });
});

test('Gegenprobe: ohne Sperre wird dieselbe Datei abgelegt', async () => {
  const { db, data, files } = layoutUpload(false);
  await files.upload({ kid: 'k1', name: 'Anna' }, null, request(), 'x.stl');
  assert.equal(lies(data).length, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM files').get()?.n, 1);
  fs.rmSync(data, { recursive: true, force: true });
});

// ---------- emergency message ----------
// The emergency stop message goes through foreign services (Telegram, ntfy, mail): it names no account. Who pressed it stays in the
// log. A smoke detector keeps its name (the workshop's own device). Control: before, the message said "Ausgelöst: App (Erna)".

/** Stands in for the parts of the server that play no part here. */
function nothing() {}
/** One outlet that belongs to the printer. */
function printerPlug() {
  return { map: { plug: 'printer' } };
}
/** The emergency stop with one printer outlet; returns the message texts. @param {string|null} name signed-in account @returns {Promise<string[]>} */
async function pressStop(name) {
  const sent = [];
  /** Collect the message. */
  const notify = (_k, _key, m) => sent.push(`${m.title} ${m.text}`);
  const noPrinters = { prepare: () => ({ all: () => [] }) };
  const security = createSecurity(/** @type {any} */ ({ db: noPrinters, getSettings: Object, notify, featOn: Boolean,
    powerConfig: printerPlug, powerSwitch: nothing,
    outlets: new Map(), send: nothing, readBody: nothing }));
  await security.handle('emergency-stop', undefined, 'POST', {}, {}, name ? { name } : null);
  return sent;
}

test('Notfall-Knopf: die Meldung nennt kein Konto', async () => {
  for (const name of ['Erna Beispiel', null]) {
    const [message] = await pressStop(name);
    assert.doesNotMatch(message, /Erna/);
    assert.match(message, /Ausgelöst: in der App\. 1 Steckdose aus\./);
  }
});

// ---------- gateway l11r lock ----------
// Audit run 11, remaining fixes (agent RL): bt11-7/D15 (blocking waits when the gateway is unreachable), k11-1/D1 (self-deletion waits above the hourly limit).

/** Feature is on (and messages do not matter). @returns {boolean} */
function an() { return true; }

/**
 * Lock queue with a controllable gateway.
 * @param {{ connected: boolean, error: string, affected: number }} z
 * @returns {any}
 */
function build(z) {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'active'); INSERT INTO gateway_guests (user_id) VALUES (5)");
  /** Lock command of the stub. @returns {Promise<any>} */
  const lock = async () => {
    if (z.error) throw new Error(z.error);
    return { result: { blocked: z.affected } };
  };
  /** State of the connection. @returns {{ connected: boolean }} */
  const status = () => ({ connected: z.connected });
  const s = createGatewayLock({ db, featOn: an, gateway: () => ({ connection: { commands: { block: lock } }, status }) });
  return { db, s, status: () => String(db.prepare('SELECT status FROM gateway_guests WHERE user_id = 5').get()?.status) };
}

test('bt11-7/D15: nicht erreichbar = sofort „gesperrt“, der Befehl wartet und geht beim Nachholen hinaus (Gegenprobe: erreichbar = nichts wartet)', async () => {
  const z = { connected: false, error: '', affected: 1 };
  const u = build(z);
  assert.deepEqual(await u.s.requestDeletion(5), { pending: true });
  assert.equal(u.status(), 'blocked');
  assert.equal(u.s.pending(5), true);
  assert.equal(await u.s.catchUp(), 0, 'weiter nicht erreichbar');
  z.connected = true;
  assert.equal(await u.s.catchUp(), 1);
  assert.equal(u.s.pending(5), false);
  const v = build({ connected: true, error: '', affected: 1 });
  assert.deepEqual(await v.s.requestDeletion(5), { pending: false });
  assert.equal(v.s.pending(5), false);
});

test('bt11-7/D15: Fehler = Sperre wartet; „Freigeben“ nimmt sie zurück; unbekanntes Konto = nichts ändert sich', async () => {
  const z = { connected: true, error: 'broken', affected: 1 };
  const u = build(z);
  assert.equal((await u.s.requestDeletion(5)).pending, true);
  assert.equal(await u.s.catchUp(), 0);
  u.s.release(5);
  assert.equal(u.s.pending(5), false);
  z.error = '';
  z.affected = 0;
  const w = build(z);
  assert.equal((await w.s.requestDeletion(5)).unknown, true);
  assert.equal(w.status(), 'active', 'unverändert');
  assert.equal(w.s.pending(5), false);
});

test('f11-x2: ein Durchgang dauert länger als der Takt: kein zweiter, danach läuft es weiter', async () => {
  const { startCycle } = await import('../../layerholm/lib/gateway/gateway-start.js');
  let callLog = 0;
  /** @type {() => void} */
  let free = () => {};
  /** A pass that only ends on signal. @returns {Promise<number>} */
  const once = () => { callLog += 1; return new Promise((ok) => { free = () => ok(0); }); };
  /** State without error. @returns {{ lastError: string }} */
  const status = () => ({ lastError: '' });
  const collector = /** @type {any} */ ({ once, status });
  const t = startCycle({ collector, featOn: an, intervalMs: 5, reportOutage: an });
  await waitUntil(() => callLog >= 1);
  await new Promise((r) => setTimeout(r, 60)); // fixed: proves that nothing more happens over several ticks
  assert.equal(callLog, 1, 'trotz vieler Takte nur ein Durchgang');
  free();
  assert.ok(await waitUntil(() => callLog >= 2), 'nach dem Ende geht es weiter');
  free();
  t.stop();
});

test('Waage: limit der Messungsliste, ganze Zahl bis 500, sonst 20', async () => {
  const { measurementsLimit } = await import('../../layerholm/lib/scale/scale-measurement.js');
  assert.equal(measurementsLimit(null), 20);
  assert.equal(measurementsLimit('abc'), 20);
  assert.equal(measurementsLimit('0'), 20);
  assert.equal(measurementsLimit('100'), 100);
  assert.equal(measurementsLimit('99999'), 500);
});

/**
 * Collector that fails the first `fail` passes and then succeeds.
 * @param {number} fail
 * @returns {{ collector: any, calls: () => number }}
 */
function flakyCollector(fail) {
  let n = 0;
  /** One pass. @returns {Promise<number>} */
  function once() {
    n += 1;
    return n <= fail ? Promise.reject(new Error('nicht erreichbar')) : Promise.resolve(0);
  }
  /** State with error text. @returns {{ lastError: string }} */
  function status() { return { lastError: 'nicht erreichbar' }; }
  return { collector: { once, status }, calls: () => n };
}
/** Do nothing. @returns {void} */
function noop() {}
/** Always on. @returns {boolean} */
function yes() { return true; }
/** Wait briefly. @param {number} ms @returns {Promise<void>} */
function wait(ms) { return new Promise((r) => { setTimeout(r, ms); }); }

test('einrichtung B: eine eben gestartete Pforte ist nach Sekunden verbunden, nicht erst nach einem ganzen Takt', async () => {
  const { startCycle } = await import('../../layerholm/lib/gateway/gateway-start.js');
  const { collector, calls } = flakyCollector(2);
  const t = startCycle({ collector, featOn: yes, intervalMs: 60000, reportOutage: noop, retryMs: 20, checkMs: 10 });
  await waitUntil(() => calls() === 3 && !t.disturbed());
  await wait(100); // fixed: no further try may follow
  t.stop();
  assert.equal(calls(), 3, 'zwei Fehlversuche, dann der gelungene, ohne den Takt von 60 s abzuwarten');
  assert.equal(t.disturbed(), false, 'zuletzt gelungen');
});

test('einrichtung B: ist die Pforte wirklich weg, bleibt es bei wenigen Wiederholversuchen (keine Dauerlast)', async () => {
  const { startCycle } = await import('../../layerholm/lib/gateway/gateway-start.js');
  const { collector, calls } = flakyCollector(1000);
  const t = startCycle({ collector, featOn: yes, intervalMs: 60000, reportOutage: noop, retryMs: 5, retryTries: 4, checkMs: 5 });
  await waitUntil(() => calls() >= 1 + 4);
  await wait(100); // fixed: more than 4 retries would show up within 20 ticks
  t.stop();
  assert.equal(calls(), 1 + 4, 'ein erster Durchgang und höchstens vier Wiederholversuche');
});

test('einrichtung B: gleich nach dem Einschalten der Funktion läuft ein Durchgang, ohne den Takt abzuwarten', async () => {
  const { startCycle } = await import('../../layerholm/lib/gateway/gateway-start.js');
  const { collector, calls } = flakyCollector(0);
  let on = false;
  /** Feature on? @returns {boolean} */
  function isOn() { return on; }
  const t = startCycle({ collector, featOn: isOn, intervalMs: 60000, reportOutage: noop, checkMs: 10 });
  await wait(60); // fixed: nothing may happen while the feature is off
  assert.equal(calls(), 0, 'aus: nichts');
  on = true;
  await waitUntil(() => calls() >= 1);
  await wait(50); // fixed: no second pass before the interval of 60 s
  t.stop();
  assert.equal(calls(), 1);
});
