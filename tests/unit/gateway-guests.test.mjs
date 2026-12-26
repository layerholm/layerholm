// Guest accounts of the gateway in the app (lib/gateway/gateway-guests.js, part A): inviting with rollback on gateway errors, states, switch off / not set up / not
// reachable, actions only after the gateway agrees, link via ext_id (accountEvent), cleanup when deleting the app guest. Every error case has a counter-check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayGuests, guestAddress, guestState } from '../../layerholm/lib/gateway/gateway-guests.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';

const TAG = 86400;
/** @returns {number} now in seconds */
const now = () => Math.round(Date.now() / 1000);

/**
 * Error of a call as a return value (instead of throwing), so the test can check it.
 * @param {Promise<any>} promise
 * @returns {Promise<any>}
 */
async function errorFrom(promise) {
  try { return await promise; } catch (e) { return e; /* intended: the test checks the error */ }
}

/**
 * Gateway stub: remembers every command, rejects it if an error is set, otherwise reports the number of affected accounts.
 * @param {any} z Switches and notepad of the test
 * @returns {() => any} returns the gateway or null (not set up)
 */
function stub(z) {
  /** One command of the stub. */
  const command = (/** @type {string} */ kind) => async (/** @type {any[]} */ ...a) => {
    z.commands.push([kind, ...a]);
    if (z.error) throw new Error(z.error);
    const n = z.affected;
    return { token: 'tok-' + z.commands.length, result: { blocked: n, released: n, changed: n, extended: n } };
  };
  const commands = Object.fromEntries(['invitation', 'block', 'release', 'extend', 'permanent', 'purge'].map((a) => [a, command(a)]));
  /** State of the connection. */
  const status = () => ({ connected: z.connected, address: 'http://pforte.test', lastSync: null, lastError: '' });
  return () => (z.configured ? { connection: { commands }, status } : null);
}

/**
 * Environment with database, gateway stub and switches that the test flips.
 * @param {{ an?: boolean, connected?: boolean, configured?: boolean, error?: string, affected?: number }} [start]
 * @returns {any}
 */
function environment(start = {}) {
  const db = new DatabaseSync(':memory:'); nameKeyRegister(db);
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, pass TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0)');
  const z = { an: true, connected: true, configured: true, error: '', affected: 1, commands: /** @type {any[]} */ ([]), removedItems: /** @type {any[]} */ ([]),
    log: /** @type {string[]} */ ([]), ...start };
  /** The deleter of the guest data: remember and remove the user. */
  const guestRemove = (/** @type {number} */ id, /** @type {string} */ name) => {
    z.removedItems.push([id, name]);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  };
  /** New guest management; `extra` overrides settings. */
  const build = (/** @type {any} */ extra) => createGatewayGuests({ db, HttpError, send: () => {}, readBody: async () => ({}), featOn: () => z.an, guestRemove,
    log: (m) => z.log.push(m), getSettings: () => ({ gateway_guest_address: 'https://g.test' }), gateway: /** @type {any} */ (stub(z)), ...extra });
  /** Request via the routes: answer and whether the route handled it. */
  const callApi = async (/** @type {string} */ method, /** @type {string[]} */ parts, /** @type {any} */ body) => {
    let answer = null;
    /** Remember the answer of the route. */
    const send = (/** @type {any} */ _r, /** @type {number} */ status, /** @type {any} */ data) => { answer = { status, data: data }; };
    const g = build({ send, readBody: async () => body });
    return { handled: await g.handle({ method }, {}, parts), answer: answer };
  };
  /** Rows of a table. */
  const count = (/** @type {string} */ table) => /** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n;
  return { db, z, guests: build({}), callApi, countRows: count };
}

/**
 * Invite a guest via the routes (the answer is in the return value).
 * @param {any} u
 * @param {any} body
 * @returns {Promise<any>}
 */
async function load(u, body) {
  const r = await u.callApi('POST', ['gateway', 'guests'], body);
  assert.equal(r.answer.status, 201);
  return r.answer.data;
}

test('guestState: eingeladen, gesperrt, abgelaufen und aktiv; dauerhaft läuft nie ab', () => {
  const j = 1000;
  assert.equal(guestState({ status: 'invited', expires_at: null, permanent: 0 }, j), 'invited');
  assert.equal(guestState({ status: 'blocked', expires_at: j + 5, permanent: 0 }, j), 'blocked');
  assert.equal(guestState({ status: 'active', expires_at: j - 1, permanent: 0 }, j), 'expired');
  assert.equal(guestState({ status: 'active', expires_at: j + 1, permanent: 0 }, j), 'active');
  assert.equal(guestState({ status: 'active', expires_at: j - 1, permanent: 1 }, j), 'active', 'Gegenprobe: dauerhaft ist nie abgelaufen');
  assert.equal(guestState({ status: 'active', expires_at: null, permanent: 0 }, j), 'active');
});

test('guestAddress: nur Protokoll und Rechner (mit Port), Schrägstrich am Ende fällt weg, leer bleibt leer', () => {
  assert.equal(guestAddress('https://pforte.example.de/', HttpError), 'https://pforte.example.de');
  assert.equal(guestAddress(' http://192.168.1.5:3100 ', HttpError), 'http://192.168.1.5:3100');
  assert.equal(guestAddress('', HttpError), '');
  assert.equal(guestAddress(undefined, HttpError), '');
  for (const bad of ['ftp://x.de', 'https://x.de/pfad', 'x.de', 'https://x.de?q=1', 'https://a b.de']) {
    assert.throws(() => guestAddress(bad, HttpError), (e) => e instanceof HttpError && e.status === 400, bad);
  }
});

test('Einladen: Benutzer, Zeile und Befehl an die Pforte; ext_id ist die Benutzer-ID, die App-Frist entfällt', async () => {
  const u = environment();
  const t0 = now();
  const e = await load(u, { name: 'Anna', link_days: 3, account_days: 10 });
  const user = /** @type {any} */ (u.db.prepare("SELECT * FROM users WHERE name = 'Anna'").get());
  assert.equal(user.role, 'guest');
  assert.equal(user.permanent, 1);
  assert.notEqual(user.pass, '', 'Passwort ist gesetzt, aber unbekannt');
  const [kind, o] = u.z.commands[0];
  assert.equal(kind, 'invitation');
  assert.equal(o.extId, user.id);
  assert.ok(Math.abs(o.validUntil - (t0 + 3 * TAG)) <= 5);
  assert.ok(Math.abs(o.accountExpiresAt - (t0 + 10 * TAG)) <= 5);
  assert.equal(e.url, `https://g.test/e/${e.token}`);
  assert.equal(e.guest.state, 'invited');
});

test('Einladen: dauerhaft hat kein Ablaufdatum, und dauerhaft schlägt account_days', async () => {
  const u = environment();
  await load(u, { name: 'Chris', permanent: true, account_days: 5 });
  assert.equal(u.z.commands[0][1].accountExpiresAt, null);
  assert.equal(u.z.commands[0][1].permanent, true);
  await load(u, { name: 'Dana' });
  assert.ok(u.z.commands[1][1].accountExpiresAt > now(), 'Gegenprobe: ohne „dauerhaft“ gibt es eine Vorgabe-Frist');
  assert.equal(u.z.commands[1][1].permanent, false);
});

test('Einladen: schlechte Eingaben (400/409) hinterlassen nichts und erreichen die Pforte nicht', async () => {
  const u = environment();
  const bad = [[{ name: 'x' }, 400], [{ name: 'Bob', link_days: 0 }, 400], [{ name: 'Bob', link_days: 31 }, 400], [{ name: 'Bob', account_days: 'abc' }, 400],
    [{ name: 'Bob', account_days: 1.5 }, 400], [{ name: 'a/b' }, 400]];
  for (const [body, status] of bad) {
    const v = environment();
    const r = await errorFrom(v.callApi('POST', ['gateway', 'guests'], body));
    assert.ok(r instanceof HttpError && r.status === status, JSON.stringify(body));
    assert.equal(v.countRows('users'), 0, 'kein Benutzer');
    assert.equal(v.countRows('gateway_guests'), 0, 'keine Zeile');
    assert.equal(v.z.commands.length, 0, 'nichts an die Pforte');
  }
  await load(u, { name: 'Anna' });
  const duplicate = await errorFrom(u.callApi('POST', ['gateway', 'guests'], { name: 'Anna' }));
  assert.ok(duplicate instanceof HttpError && duplicate.status === 409, 'Name doppelt: 409');
  assert.equal(u.countRows('users'), 1, 'Gegenprobe: ein gültiger Gast bleibt');
});

test('Einladen: lehnt die Pforte ab, wird Benutzer und Zeile zurückgenommen (502); danach geht dasselbe wieder', async () => {
  const u = environment({ error: 'Name vergeben' });
  const r = await errorFrom(u.callApi('POST', ['gateway', 'guests'], { name: 'Erna' }));
  assert.ok(r instanceof HttpError && r.status === 502 && /Name vergeben/.test(r.message));
  assert.equal(u.countRows('users'), 0);
  assert.equal(u.countRows('gateway_guests'), 0);
  u.z.error = '';
  await load(u, { name: 'Erna' });
  assert.equal(u.countRows('users'), 1, 'Gegenprobe: ohne Fehler wird der Gast angelegt');
});

test('Schalter aus: 404; nicht eingerichtet und nicht verbunden: 409; keine Spur in der App', async () => {
  const cases = [[{ an: false }, 404], [{ configured: false }, 409], [{ connected: false }, 409]];
  for (const [start, status] of cases) {
    const u = environment(start);
    const list = await errorFrom(u.callApi('GET', ['gateway', 'guests']));
    if (status === 404) assert.equal(/** @type {any} */ (list).answer?.status, 200,
      'gespeicherte Gäste bleiben auch bei ausgeschalteter Funktion sichtbar (DSGVO)');
    const r = await errorFrom(u.callApi('POST', ['gateway', 'guests'], { name: 'Anna' }));
    assert.ok(r instanceof HttpError && r.status === status, JSON.stringify(start));
    assert.equal(u.countRows('users'), 0);
    assert.equal(u.z.commands.length, 0);
  }
  const ok = environment();
  assert.equal((await ok.callApi('GET', ['gateway', 'guests'])).answer.status, 200, 'Gegenprobe: eingeschaltet und verbunden geht es');
});

test('Status: gibt es auch bei ausgeschalteter Funktion (nur Schalterstand), ohne Schlüssel', async () => {
  const out = environment({ an: false, configured: false });
  const s = (await out.callApi('GET', ['gateway', 'status'])).answer.data;
  assert.equal(s.enabled, false);
  assert.equal(s.connected, false);
  assert.deepEqual(Object.keys(s).sort(),
    ['address', 'configured', 'connected', 'delete_queued', 'deletions_open', 'enabled', 'gateway_files', 'guest_address', 'guest_page',
      'home_network_unknown', 'last_error', 'last_sync', 'protocol', 'self_test', 'state_rejected', 'version_mismatch']);
  assert.equal(s.home_network_unknown, null, 'no gateway answer yet: unknown');
  const an = environment();
  assert.equal((await an.callApi('GET', ['gateway', 'status'])).answer.data.connected, true);
});

/** Create a guest and report the invitation as redeemed. @param {any} u @param {string} name @param {any} [body] @returns {Promise<number>} users.id */
async function activeGuest(u, name, body = {}) {
  await load(u, { name, ...body });
  const id = /** @type {any} */ (u.db.prepare('SELECT id FROM users WHERE name = ?').get(name)).id;
  u.guests.accountEvent({ kind: 'account_created', extId: id, accountId: 'k' + id });
  return id;
}

test('kontoEreignis: konto_angelegt macht den Gast aktiv; fremde oder fehlende ext_id ändert nichts; konto_geloescht entfernt die Zeile, nicht den Benutzer', async () => {
  const u = environment();
  await load(u, { name: 'Anna' });
  const id = /** @type {any} */ (u.db.prepare('SELECT id FROM users').get()).id;
  u.guests.accountEvent({ kind: 'account_created', extId: null, accountId: 'x' });
  u.guests.accountEvent({ kind: 'account_created', extId: 999, accountId: 'x' });
  assert.equal(/** @type {any} */ (u.db.prepare('SELECT status FROM gateway_guests').get()).status, 'invited', 'Gegenprobe: ohne passende ext_id bleibt es eingeladen');
  u.guests.accountEvent({ kind: 'account_created', extId: id, accountId: 'k1' });
  const z = /** @type {any} */ (u.db.prepare('SELECT * FROM gateway_guests').get());
  assert.equal(z.status, 'active');
  assert.equal(z.account_id, 'k1');
  u.guests.accountEvent({ kind: 'account_created', extId: id, accountId: 'k2' });
  assert.equal(/** @type {any} */ (u.db.prepare('SELECT account_id FROM gateway_guests').get()).account_id, 'k1', 'ein zweites Ereignis überschreibt die Verknüpfung nicht');
  u.guests.accountEvent({ kind: 'account_deleted', extId: id, accountId: 'k1' });
  assert.equal(u.countRows('gateway_guests'), 1, 'ohne Grund „selbst“ oder „abgelaufen“ ändert eine Löschmeldung nichts (a11b-6)');
  u.guests.accountEvent({ kind: 'account_deleted', extId: id, accountId: 'k1', fromGateway: true });
  assert.equal(u.countRows('gateway_guests'), 0);
  assert.equal(u.countRows('users'), 1, 'der Benutzer bleibt (das Aufräumen macht der Löscher der Gast-Daten)');
});

test('Aktionen: erst die Pforte, dann die App; sperrt die Pforte nichts (0 Konten), bleibt alles unverändert (409)', async () => {
  const u = environment();
  const id = await activeGuest(u, 'Anna', { account_days: 10 });
  /** Action on the guest, error as return value. */
  const lock = (/** @type {string} */ a) => errorFrom(u.callApi('PUT', ['gateway', 'guests', String(id)], { action: a }));
  u.z.affected = 0;
  const r = await lock('block');
  assert.ok(r instanceof HttpError && r.status === 409);
  assert.equal(/** @type {any} */ (u.db.prepare('SELECT status FROM gateway_guests').get()).status, 'active', 'App unverändert');
  u.z.affected = 1;
  assert.equal((await lock('block')).answer.data.state, 'blocked', 'Gegenprobe: mit Zustimmung der Pforte sperrt die App auch');
  assert.equal((await lock('release')).answer.data.state, 'active');
  u.z.error = 'broken';
  const f = await lock('extend');
  assert.ok(f instanceof HttpError && f.status === 502);
  assert.equal(/** @type {any} */ (u.db.prepare('SELECT status FROM gateway_guests').get()).status, 'active',
    'Pforte-Fehler: App unverändert (außer beim Sperren: das wartet, D15)');
});

test('Verlängern zählt ab dem späteren von jetzt und Ablauf; dauerhaft und befristen wechseln hin und her', async () => {
  const u = environment();
  const id = await activeGuest(u, 'Anna', { account_days: 10 });
  /** PUT on the guest, only the response data. */
  const put = async (/** @type {any} */ body) => (await u.callApi('PUT', ['gateway', 'guests', String(id)], body)).answer.data;
  const before = /** @type {any} */ (u.db.prepare('SELECT expires_at FROM gateway_guests').get()).expires_at;
  assert.equal((await put({ action: 'extend', days: 5 })).expires_at, before + 5 * TAG);
  u.db.prepare('UPDATE gateway_guests SET expires_at = ?').run(now() - 100 * TAG);
  const late = (await put({ action: 'extend', days: 5 })).expires_at;
  assert.ok(Math.abs(late - (now() + 5 * TAG)) <= 5, 'Abgelaufenes Konto: ab jetzt, nicht ab dem alten Datum');
  assert.equal((await put({ action: 'permanent' })).permanent, true);
  const deadline = await put({ action: 'limit', days: 20 });
  assert.equal(deadline.permanent, false);
  assert.ok(Math.abs(deadline.expires_at - (now() + 20 * TAG)) <= 5);
  assert.deepEqual(u.z.commands.filter((b) => b[0] === 'permanent').map((b) => b[2]), [true, false], 'Befristen nimmt „dauerhaft“ in der Pforte zurück');
  const bad = await errorFrom(u.callApi('PUT', ['gateway', 'guests', String(id)], { action: 'extend', days: 0 }));
  assert.ok(bad instanceof HttpError && bad.status === 400);
});

test('Ein noch nicht eingelöster Gast lässt sich nur löschen (409 bei Aktionen), unbekannte Aktion und fremde ID sind Fehler', async () => {
  const u = environment();
  await load(u, { name: 'Anna' });
  const id = String(/** @type {any} */ (u.db.prepare('SELECT id FROM users').get()).id);
  /** PUT with error as return value. */
  const attempt = (/** @type {string} */ i, /** @type {any} */ b) => errorFrom(u.callApi('PUT', ['gateway', 'guests', i], b));
  assert.equal((await attempt(id, { action: 'block' })).status, 409);
  assert.equal((await attempt(id, { action: 'no-such' })).status, 400);
  assert.equal((await attempt('999', { action: 'block' })).status, 404);
  assert.equal(u.z.commands.length, 1, 'nur die Einladung ging an die Pforte');
  const r = await u.callApi('DELETE', ['gateway', 'guests', id]);
  assert.equal(r.answer.status, 200, 'Gegenprobe: Löschen geht');
});

test('Löschen: erst die Pforte, dann die App; weist die Pforte ab, bleibt alles da', async () => {
  const u = environment();
  const id = await activeGuest(u, 'Anna');
  u.z.error = 'nein';
  const r = await errorFrom(u.callApi('DELETE', ['gateway', 'guests', String(id)]));
  assert.ok(r instanceof HttpError && r.status === 502);
  assert.equal(u.countRows('users'), 1);
  assert.equal(u.z.removedItems.length, 0, 'Daten des Gasts nicht angerührt');
  u.z.error = '';
  assert.equal((await u.callApi('DELETE', ['gateway', 'guests', String(id)])).answer.status, 200);
  assert.deepEqual(u.z.removedItems, [[id, 'Anna']]);
  assert.equal(u.countRows('gateway_guests'), 0);
  const again = await errorFrom(u.callApi('DELETE', ['gateway', 'guests', String(id)]));
  assert.ok(again instanceof HttpError && again.status === 404);
});

test('Routen: fremde Pfade bleiben unbehandelt', async () => {
  const u = environment();
  assert.equal((await u.callApi('GET', ['gateway', 'whatever'])).handled, false);
  assert.equal((await u.callApi('PATCH', ['gateway', 'guests', '1'])).handled, false);
  assert.equal((await u.callApi('PUT', ['gateway', 'guests', 'abc'], {})).handled, false);
});
