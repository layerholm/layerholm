// External access of the guest gateway (lib/gateway/gateway-access.js, route gateway/access in lib/gateway/gateway-guests.js, fields in lib/gateway/gateway-settings.js):
// fields are only sent along if the app setting is set; loosening needs confirmation, tightening does not; invalid values 400; admin only.
// Every claim has a counter-check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayGuests } from '../../layerholm/lib/gateway/gateway-guests.js';
import { createSettingsSend, payload } from '../../layerholm/lib/gateway/gateway-settings.js';
import { allowed } from '../../layerholm/lib/auth/auth.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

/** Guests are never deleted here. */
function nothingDo() { /* nothing to do */ }

/**
 * App database with users and settings.
 * @param {Record<string, any>} start settings at the beginning
 * @returns {DatabaseSync}
 */
function database(start) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, pass TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0)');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  for (const [k, v] of Object.entries(start)) db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run(k, JSON.stringify(v));
  return db;
}

/**
 * Gateway stub: accepts settings_set like the real one (without a field the value stays) and answers with both values.
 * @param {{ reachable: boolean, sentList: any[], gateway: Record<string, any> }} z State of the stub
 * @returns {{ runCommand: (kind: string, f: any) => Promise<any> }}
 */
function gatewayStub(z) {
  /**
   * One command to the gateway.
   * @param {string} kind
   * @param {any} f
   * @returns {Promise<any>}
   */
  async function command(kind, f) {
    if (!z.reachable) throw new Error('Pforte nicht erreichbar');
    z.sent.push([kind, f]);
    if (f.protection !== undefined) z.gateway.protection = f.protection;
    if (f.from_outside !== undefined) z.gateway.from_outside = f.from_outside;
    return { ok: true, repeated: false, result: { ...z.gateway } };
  }
  return { runCommand: command };
}

/**
 * Routes of pforte/zugang on a management (one for all calls, as in the server: it remembers whether the gateway was reachable on the last send).
 * @param {any} deps Settings for createGatewayGuests
 * @returns {{ callApi: (httpMethod: string, b?: any, me?: any) => Promise<any>, failure: (httpMethod: string, b?: any) => Promise<any> }}
 */
function routes(deps) {
  let answer = null, body = {};
  /**
   * Remember the answer of the route.
   * @param {any} _r
   * @param {number} status
   * @param {any} data
   */
  const send = (_r, status, data) => { answer = { status, data: data }; };
  const g = createGatewayGuests({ HttpError, featOn: () => true, guestRemove: nothingDo, gateway: () => null, readBody: async () => body, send, ...deps });
  /** Call the route; the answer is in the return value. */
  const callApi = async (/** @type {string} */ method, /** @type {any} */ b, /** @type {any} */ me = { name: 'Chef' }) => {
    body = b;
    await g.handle({ method }, {}, ['gateway', 'access'], me);
    return answer;
  };
  /** Error of a call as a return value. */
  const error = async (/** @type {string} */ method, /** @type {any} */ b) => {
    try { await callApi(method, b); return null; } catch (e) { return e; /* intended: the test checks the error */ }
  };
  return { callApi, failure: error };
}

/**
 * Environment: database with settings, gateway stub and the routes.
 * @param {{ reachable?: boolean, start?: Record<string, any> }} [opt]
 * @returns {any}
 */
function environment(opt = {}) {
  const db = database(opt.start || {});
  const z = { reachable: opt.reachable !== false, sent: /** @type {any[]} */ ([]), log: /** @type {string[]} */ ([]),
    gateway: { protection: 'two_factor', from_outside: false } };
  /** Settings as in server.js directly from the table. */
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(String(r.value))]));
  const sender = createSettingsSend({ client: () => gatewayStub(z), getSettings });
  const { callApi, failure: error } = routes({ db, log: (/** @type {string} */ m) => z.log.push(m), getSettings, settings: () => sender });
  /**
   * One setting of the app.
   * @param {string} k
   * @returns {any}
   */
  const setting = (k) => getSettings()[k];
  return { db, z, callApi, failure: error, sender, setting };
}

/**
 * The two access fields of a payload.
 * @param {Record<string, any>} f
 * @returns {Record<string, any>}
 */
const pick = (f) => ({ from_outside: f.from_outside, protection: f.protection });

test('Nutzlast: from_outside und protection nur, wenn die App-Einstellung gesetzt ist', () => {
  const empty = payload({ gateway_delete_days: 30 });
  assert.ok(!('from_outside' in empty) && !('protection' in empty), 'leer: nichts mitschicken');
  assert.ok(!('from_outside' in payload({ gateway_external: '', gateway_protection: '' })), 'leere Texte zählen nicht als Wahl');
  assert.deepEqual(pick(payload({ gateway_external: 0, gateway_protection: 'two_factor' })), { from_outside: false, protection: 'two_factor' });
  assert.deepEqual(pick(payload({ gateway_external: 1, gateway_protection: 'two_factor' })), { from_outside: true, protection: 'two_factor' });
  const strong = payload({ gateway_external: 1, gateway_protection: 'strong_password' });
  assert.deepEqual(pick(strong), { from_outside: true, protection: 'strong_password' });
  assert.equal(payload({ gateway_external: 1, gateway_protection: 'none' }).protection, 'two_factor', '„keine“ schickt die App nie');
});

test('Route: ohne Wahl schickt die App nichts; Lockern ohne Bestätigung gibt 400 und ändert nichts', async () => {
  const u = environment();
  assert.equal((await u.callApi('GET')).data.choice, null);
  await u.sender.dispatch();
  assert.ok(!('from_outside' in u.z.sent[0][1]), 'bestehende Installation: Pforte unberührt');
  const e = await u.failure('PUT', { choice: 'two_factor' });
  assert.equal(e.status, 400);
  assert.equal(u.setting('gateway_external'), undefined, 'nichts gespeichert');
  assert.equal(u.z.gateway.from_outside, false, 'Pforte unverändert');
  assert.equal((await u.failure('PUT', { choice: 'two_factor', confirmed: 'yes' })).status, 400, 'nur true zählt');
  const r = await u.callApi('PUT', { choice: 'two_factor', confirmed: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.choice, 'two_factor');
  assert.equal(r.data.gateway, 'two_factor');
  assert.equal(r.data.adopted, true);
  assert.deepEqual(pick(u.z.gateway), { from_outside: true, protection: 'two_factor' });
});

test('Route: Zwei-Faktor → sicheres Passwort braucht Bestätigung, Verschärfen nicht', async () => {
  const u = environment({ start: { gateway_external: 1, gateway_protection: 'two_factor' } });
  assert.equal((await u.failure('PUT', { choice: 'strong_password' })).status, 400);
  assert.equal(u.setting('gateway_protection'), 'two_factor');
  await u.callApi('PUT', { choice: 'strong_password', confirmed: true });
  assert.equal(u.setting('gateway_protection'), 'strong_password');
  const strict = await u.callApi('PUT', { choice: 'two_factor' });
  assert.equal(strict.status, 200, 'verschärfen ohne Bestätigung');
  assert.equal(u.setting('gateway_protection'), 'two_factor');
  const out = await u.callApi('PUT', { choice: 'off' });
  assert.equal(out.data.gateway, 'off');
  assert.equal(u.setting('gateway_external'), 0);
  assert.equal(u.z.gateway.from_outside, false);
});

test('Route: ungültige Werte geben 400 (auch „keine“), nichts wird gespeichert', async () => {
  const u = environment();
  const wrong = [{}, null, { choice: 'none', confirmed: true }, { choice: 'an', confirmed: true }, { choice: 1, confirmed: true }, { choice: ['off'] }];
  for (const body of wrong) assert.equal((await u.failure('PUT', body))?.status, 400, JSON.stringify(body));
  assert.equal(u.setting('gateway_external'), undefined);
  assert.equal(u.z.sent.length, 0);
});

test('Route: Pforte nicht erreichbar, Wahl bleibt und geht beim nächsten Senden hinaus; Protokollzeile ohne Geheimnisse', async () => {
  const u = environment({ reachable: false });
  const r = await u.callApi('PUT', { choice: 'two_factor', confirmed: true });
  assert.equal(r.data.adopted, false);
  assert.match(r.data.hint, /nicht erreichbar.*nächsten Abgleich/);
  assert.equal(u.setting('gateway_external'), 1);
  assert.match((await u.callApi('GET')).data.hint, /nicht erreichbar/);
  assert.equal(u.z.log.length, 1);
  assert.match(u.z.log[0], /nur Heimnetz.*Zwei-Faktor.*Chef/);
  u.z.reachable = true;
  assert.equal(await u.sender.dispatch(), true, 'nächster Durchgang sendet');
  assert.equal(u.z.gateway.from_outside, true);
  assert.equal((await u.callApi('GET')).data.adopted, true);
});

test('Neue Pforte (vergessen): die gewählten Felder gehen nach dem Abgleich erneut hinaus', async () => {
  const u = environment({ start: { gateway_external: 1, gateway_protection: 'two_factor' } });
  await u.sender.dispatch();
  assert.equal(await u.sender.dispatch(), false);
  u.sender.forget();
  assert.equal(await u.sender.dispatch(), true);
  assert.equal(u.z.sent.at(-1)[1].from_outside, true);
});

test('Rechte: nur Admin erreicht pforte/zugang (Gegenprobe: Admin darf)', () => {
  const path = ['gateway', 'access'];
  for (const m of ['GET', 'PUT']) {
    assert.equal(allowed({ role: 'admin', name: 'a', id: 1 }, m, path), true);
    for (const role of ['workshop', 'view', 'guest']) assert.equal(allowed({ role, name: 'x', id: 2 }, m, path), false, `${role} ${m}`);
  }
});
