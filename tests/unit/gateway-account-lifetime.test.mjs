// Guest gateway: expiry, deadlines, blocking and sessions from outside

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { rooms } from '../../layerholm/gateway/lib/cleanup.js';
import { createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { createAccounts } from '../../layerholm/gateway/lib/accounts.js';
import { createLog } from '../../layerholm/gateway/lib/log.js';
import { createSessions, tokenHash } from '../../layerholm/gateway/lib/sessions.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { createGatewayGuests, accountMessage } from '../../layerholm/lib/gateway/gateway-guests.js';
import { nameKeyRegister } from '../../layerholm/lib/util/name-key.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';

// ---------- gateway l11 account ----------
// Audit run 11, fix: self-deletion and expiry of an account clear everything in the gateway immediately (a11a-4): bytes of the files, rows in the login log,
// wishes; the counters go to the app in the event. Every claim has a counter-check (another account stays untouched).

const T0 = 1_800_000_000;
/** Discard the log line. */
const nothing = () => {};
const TAG = 86400;
const STRONG = 'Sehr-lange-Passphrase-2026!x';

/** Gateway with in-memory database, file folder and two accounts, each with file, wish and log line. */
function layout() {
  const db = openDb(':memory:');
  const folder = tempDir('gateway-l11-');
  const sessions = createSessions({ db, nowSec: () => T0 });
  const throttle = createThrottle({ nowMs: () => T0 * 1000 });
  const accounts = createAccounts({ db, nowSec: () => T0, sessions, throttle, log: createLog({ write: nothing }), filesFolder: folder });
  /** Create an account via an invitation; returns session and account ID. */
  const create = async (/** @type {string} */ name, /** @type {number} */ ext, /** @type {number|null} */ until = null, /** @type {number} */ fileTime = T0) => {
    const token = crypto.randomBytes(24).toString('base64url');
    db.prepare('INSERT INTO invitations (token_hash, name, ext_id, valid_until, account_expires_at, permanent) VALUES (?, ?, ?, ?, ?, 0)')
      .run(tokenHash(token), name, ext, T0 + TAG, until);
    const r = await accounts.redeemInvitation({ token, address: 'a', outside: false, password: STRONG });
    const kid = String(db.prepare('SELECT id FROM accounts WHERE ext_id = ?').get(ext).id);
    const ref = `${name.toLowerCase()}aaaaaaaaaa`.slice(0, 12).replace(/[^a-z2-7]/g, 'a');
    db.prepare("INSERT INTO wishes (ref, account_id, title, state, created_at, updated_at) VALUES (?, ?, 'T', 'received', ?, ?)").run(ref, kid, T0, T0);
    const fileId = crypto.randomBytes(8).toString('hex');
    db.prepare(`INSERT INTO files (id, account_id, wish_ref, original_name, size, sha256, scan_status, path, created_at)
      VALUES (?, ?, ?, 'a.stl', 3, 'x', 'clean', 'p', ?)`).run(fileId, kid, ref, fileTime);
    fs.writeFileSync(path.join(folder, `${fileId}.bin`), 'abc');
    db.prepare("INSERT INTO ip_log (time, kind, address, ext_id) VALUES (?, 'login_ok', '203.0.113.7', ?)").run(T0, ext);
    return { token: r.token, kid, fileRef: fileId };
  };
  return { db, folder, sessions, accounts, createWish: create };
}

/** Number of rows. @param {any} db @param {string} t @returns {number} */
const lines = (db, t) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);

test('a11a-4: Selbstlöschung entfernt Dateien samt Bytes, Wünsche und Adressen sofort; das andere Konto bleibt ganz', async () => {
  const { db, folder, sessions, accounts, createWish: create } = layout();
  const anna = await create('Anna', 5);
  const bert = await create('Bert', 6);
  await accounts.deleteSelf(sessions.verify(anna.token, false), STRONG);
  assert.equal(fs.existsSync(path.join(folder, `${anna.fileRef}.bin`)), false, 'die Datei der Gastin liegt nicht mehr auf der Platte');
  assert.equal(lines(db, 'files'), 1);
  assert.equal(lines(db, 'wishes'), 1);
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM ip_log WHERE ext_id = 5').get().n), 0, 'ihre Adresse steht nicht mehr im Protokoll');
  assert.equal(fs.existsSync(path.join(folder, `${bert.fileRef}.bin`)), true, 'Gegenprobe: Berts Datei bleibt');
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM ip_log WHERE ext_id = 6').get().n), 1, 'Gegenprobe: Berts Zeile bleibt');
  const z = JSON.parse(db.prepare("SELECT payload FROM events WHERE kind = 'account_deleted'").get().payload).counters;
  assert.deepEqual({ accounts: z.accounts, files: z.files, wishes: z.wishes, login_log: z.login_log },
    { accounts: 1, files: 1, wishes: 1, login_log: 1 });
});

test('a11a-4: ein abgelaufenes Konto wird mit Dateien, Bytes und Adressen gelöscht, das Ereignis trägt Zähler (Gegenprobe: unbefristetes Konto bleibt)', async () => {
  const { db, folder, createWish: create } = layout();
  const old = await create('Alt', 7, T0 + 10);
  const fresh = await create('Frisch', 8, null, T0 + 31 * TAG);
  rooms(db, T0 + 10 + 31 * TAG, folder);
  assert.equal(fs.existsSync(path.join(folder, `${old.fileRef}.bin`)), false, 'Bytes des abgelaufenen Kontos sind weg');
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM ip_log WHERE ext_id = 7').get().n), 0);
  assert.equal(fs.existsSync(path.join(folder, `${fresh.fileRef}.bin`)), true, 'Gegenprobe: das unbefristete Konto behält seine Datei');
  const n = JSON.parse(db.prepare("SELECT payload FROM events WHERE kind = 'account_deleted'").get().payload);
  assert.equal(n.expired, true);
  assert.equal(n.counters.files, 1);
});

test('a11a-1/a11a-2: Passwortprüfungen angemeldeter Konten werden gebremst, Namen zählen normalisiert, Sitzungen je Konto sind begrenzt', async () => {
  const u = layout();
  const a = await u.createWish('Jürgen', 11);
  const account = { kid: a.kid, token_hash: 'x' };
  for (let i = 0; i < 5; i++) await assert.rejects(async () => u.accounts.changePassword(account, 'wrong', STRONG), /bisherige Passwort/);
  await assert.rejects(async () => u.accounts.changePassword(account, STRONG, 'Noch-eine-lange-Passphrase-77!'), /Zu viele Versuche/,
    'auch das richtige Passwort wird jetzt gebremst');
  await assert.rejects(async () => u.accounts.deleteSelf(account, STRONG), /Zu viele Versuche/);
  assert.equal(lines(u.db, 'accounts'), 1, 'Gegenprobe: das Konto steht noch');
  const b = createThrottle({ nowMs: () => T0 * 1000 });
  for (let i = 0; i < 5; i++) b.failure('Jürgen ', 'a');
  assert.equal(b.isBlocked('Jürgen', 'a'), true, 'NFD mit Leerzeichen zählt wie NFC');
  assert.equal(b.isBlocked('Anna', 'a'), false);
  for (let i = 0; i < 14; i++) u.sessions.create(a.kid, false, false);
  assert.equal(lines(u.db, 'sessions'), 10);
});

// ---------- gateway l11r deadline ----------
// Audit run 11, remaining fixes (agent RL): f11-1 / D13: the account duration counts from redeeming the invitation, not from the day of the invitation.
// Gateway (command, redeeming, event) and app (invitation sends the duration, message of the gateway sets the real expiry). With a counter-check without duration.

/** Gateway with a controllable clock. */
function layoutL11rDeadline() {
  const db = openDb(':memory:');
  const clock = { atSec: T0 };
  /** Clock of the check. */
  const nowSec = () => clock.atSec;
  const sessions = createSessions({ db, nowSec });
  const throttle = createThrottle({ nowMs: () => clock.atSec * 1000 });
  const accounts = createAccounts({ db, nowSec, sessions, throttle, log: createLog({ write: nothing }) });
  const commands = createCommands({ db, nowSec });
  /** Create an invitation via the app's command; returns the token. */
  const invite = (/** @type {any} */ extra) => {
    const token = crypto.randomBytes(24).toString('base64url');
    commands.runCommand({ command_id: crypto.randomBytes(8).toString('hex'), kind: 'account_create_invitation', token_hash: tokenHash(token), name: 'Anna', ext_id: 7,
      valid_until: T0 + 30 * TAG, account_expires_at: T0 + 10 * TAG, permanent: false, ...extra });
    return token;
  };
  return { db, clockFn: clock, accounts, inviteFn: invite };
}

test('f11-1: wer den Link am letzten Tag einlöst, hat sein Konto die volle Dauer (Gegenprobe: ohne Dauer gilt die feste Frist)', async () => {
  const u = layoutL11rDeadline();
  const withValue = u.inviteFn({ account_days: 10 });
  u.clockFn.atSec = T0 + 20 * TAG;
  await u.accounts.redeemInvitation({ token: withValue, address: 'a', outside: false, password: STRONG });
  assert.equal(Number(u.db.prepare('SELECT expires_at AS l FROM accounts').get().l), T0 + 30 * TAG, 'zehn Tage ab dem Einlösen');
  const event = JSON.parse(String(u.db.prepare("SELECT payload FROM events WHERE kind = 'account_created'").get().payload));
  assert.equal(event.expires_at, T0 + 30 * TAG, 'die App erfährt den echten Ablauf');
});

test('f11-1: ohne account_days (ältere App) bleibt die feste Frist; dauerhaft bleibt ohne Ablauf', async () => {
  const u = layoutL11rDeadline();
  const old = u.inviteFn({});
  u.clockFn.atSec = T0 + 5 * TAG;
  await u.accounts.redeemInvitation({ token: old, address: 'a', outside: false, password: STRONG });
  assert.equal(Number(u.db.prepare('SELECT expires_at AS l FROM accounts').get().l), T0 + 10 * TAG);
  const u2 = layoutL11rDeadline();
  const duration = u2.inviteFn({ account_days: 10, permanent: true, account_expires_at: null });
  u2.clockFn.atSec = T0 + 5 * TAG;
  await u2.accounts.redeemInvitation({ token: duration, address: 'a', outside: false, password: STRONG });
  assert.equal(u2.db.prepare('SELECT expires_at AS l, permanent AS d FROM accounts').get().l, null);
});

test('f11-1: ungültige account_days werden abgewiesen', () => {
  const u = layoutL11rDeadline();
  for (const t of [0, -1, 1.5, 'x', 100000]) assert.throws(() => u.inviteFn({ account_days: t }), (e) => /** @type {any} */ (e).status === 400, String(t));
});

test('f11-1 App: accountMessage übernimmt den echten Ablauf der Pforte; ohne Angabe oder mit Unsinn bleibt der alte', () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec(`CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', invitation_until INTEGER NOT NULL,
    expires_at INTEGER, permanent INTEGER NOT NULL DEFAULT 0, account_id TEXT, account_created_at TEXT NOT NULL)`);
  for (const id of [1, 2, 3]) db.prepare('INSERT INTO gateway_guests (user_id, invitation_until, expires_at, account_created_at) VALUES (?, 1, 100, ?)').run(id, 'x');
  accountMessage(db, { kind: 'account_created', extId: 1, accountId: 'k1', expiresAt: 5000 });
  accountMessage(db, { kind: 'account_created', extId: 2, accountId: 'k2' });
  accountMessage(db, { kind: 'account_created', extId: 3, accountId: 'k3', expiresAt: 9e15 });
  /** Expiry of the guest in the app. */
  const l = (/** @type {number} */ id) => Number(db.prepare('SELECT expires_at AS l FROM gateway_guests WHERE user_id = ?').get(id).l);
  assert.deepEqual([l(1), l(2), l(3)], [5000, 100, 100]);
});

test('f11-1 App: die Einladung schickt die Kontodauer in Tagen an die Pforte (Gegenprobe: dauerhaft schickt keine)', async () => {
  const db = new DatabaseSync(':memory:');
  nameKeyRegister(db);
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, pass TEXT, role TEXT, created_at TEXT, permanent INTEGER DEFAULT 0)');
  /** @type {any[]} */ const sent = [];
  /** Commands of the stub: remembers every invitation. */
  const commands = { invitation: async (/** @type {any} */ o) => { sent.push(o); return { token: 'tok' + sent.length }; } };
  /** Gateway stub: only the commands and the status that the management needs. */
  const gateway = () => ({ status: () => ({ connected: true, address: '', lastSync: null, lastError: '' }), connection: { commands } });
  /** Invitation via the route. */
  const invite = async (/** @type {any} */ body) => {
    const g = createGatewayGuests({ db, HttpError, send: nothing, readBody: async () => body, featOn: () => true, guestRemove: nothing, log: nothing,
      getSettings: () => ({}), gateway: /** @type {any} */ (gateway) });
    await g.handle({ method: 'POST' }, {}, ['gateway', 'guests']);
  };
  await invite({ name: 'Anna', account_days: 14 });
  await invite({ name: 'Bert', permanent: true });
  assert.equal(sent[0].accountDays, 14);
  assert.equal(sent[1].accountDays, null);
  assert.equal(Number(db.prepare("SELECT g.account_days AS t FROM gateway_guests g JOIN users u ON u.id = g.user_id WHERE u.name = 'Anna'").get().t), 14);
});

// ---------- gateway outside sessions ----------
// Tightening affects running sessions: whoever was logged in from outside is kicked out when "from outside" is switched off or the protection gets stricter and the session
// does not meet the new rule. Sessions in the home network always stay. Counter-check: without outsideSessionsCheck (lib/commands.js) all sessions stay.

/** New command ID. @returns {string} */
const id = () => crypto.randomBytes(8).toString('hex');

/**
 * Gateway with two accounts (A: strong password, B: weak) and one home-network session each, one outside session with and one without a second factor.
 * @returns {{ db: import('node:sqlite').DatabaseSync, b: ReturnType<typeof createCommands>, rest: () => string[] }}
 */
function layoutOutsideSessions() {
  const db = openDb(':memory:');
  const account = db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, strong_password, created_at) VALUES (?, ?, ?, ?, ?, ?, 1)');
  account.run('ka', 1, 'Anna', 'anna', 'x', 1);
  account.run('kb', 2, 'Bernd', 'bernd', 'x', 0);
  const seat = db.prepare('INSERT INTO sessions (token_hash, account_id, created_at, last_seen, valid_until, outside, mfa) VALUES (?, ?, 1, 1, 9999999999, ?, ?)');
  for (const k of ['a', 'b']) {
    seat.run(`${k}-inside`, `k${k}`, 0, 0);
    seat.run(`${k}-outside`, `k${k}`, 1, 0);
    seat.run(`${k}-outside-mfa`, `k${k}`, 1, 1);
  }
  const b = createCommands({ db, nowSec: () => 1_800_000_000 });
  /** Remaining sessions (hashes). @returns {string[]} */
  const rest = () => db.prepare('SELECT token_hash FROM sessions ORDER BY token_hash').all().map((z) => String(z.token_hash));
  return { db, b, rest };
}

const ALL = ['a-inside', 'a-outside', 'a-outside-mfa', 'b-inside', 'b-outside', 'b-outside-mfa'];

test('from_outside off: alle Außen-Sitzungen weg, Heimnetz bleibt', () => {
  const { b, rest } = layoutOutsideSessions();
  b.runCommand({ command_id: id(), kind: 'settings_set', from_outside: true, protection: 'none' });
  assert.deepEqual(rest(), ALL, 'unter „none“ bleibt alles');
  b.runCommand({ command_id: id(), kind: 'settings_set', from_outside: false });
  assert.deepEqual(rest(), ['a-inside', 'b-inside']);
});

test('two_factor: Außen-Sitzungen ohne zweiten Faktor weg', () => {
  const { b, rest } = layoutOutsideSessions();
  b.runCommand({ command_id: id(), kind: 'settings_set', from_outside: true, protection: 'none' });
  b.runCommand({ command_id: id(), kind: 'settings_set', protection: 'two_factor' });
  assert.deepEqual(rest(), ['a-inside', 'a-outside-mfa', 'b-inside', 'b-outside-mfa']);
});

test('strong_password: nur Außen-Sitzungen ohne zweiten Faktor von Konten mit schwachem Kennwort weg', () => {
  const { b, rest } = layoutOutsideSessions();
  b.runCommand({ command_id: id(), kind: 'settings_set', from_outside: true, protection: 'none' });
  b.runCommand({ command_id: id(), kind: 'settings_set', protection: 'strong_password' });
  assert.deepEqual(rest(), ['a-inside', 'a-outside', 'a-outside-mfa', 'b-inside', 'b-outside-mfa']);
});

test('Löschfristen allein ändern keine Sitzung, und Lockern beendet nichts', () => {
  const { b, rest } = layoutOutsideSessions();
  b.runCommand({ command_id: id(), kind: 'settings_set', from_outside: true, protection: 'none' });
  b.runCommand({ command_id: id(), kind: 'settings_set', delete_days: 30 });
  assert.deepEqual(rest(), ALL);
});

// ---------- gateway block queue ----------
// Queued block of a gateway guest (lib/gateway/gateway-lock.js, gateway-guests.js) with a stand-in connection: what a failed release or delete keeps, when a
// queued block can be taken back without the gateway.

/** App tables the routes read, with one guest account (id 1). */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, blocked_at TEXT, permanent INTEGER, extended_at TEXT);
    CREATE TABLE sessions (user_id INTEGER); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    INSERT INTO users (id, name, role) VALUES (1, 'Anna', 'guest');`);
  return db;
}

/** App database with one active guest (id 1) and a connection that can be switched off or made to fail. */
function setup() {
  const db = database();
  /** Switches of the stand-in connection. */
  const link = { connected: true, fail: false };
  /** A command of the gateway: it fails when told to. */
  const command = (result) => async () => { if (link.fail) throw new Error('down'); return { result }; };
  /** Stand-in for the running connection. */
  const gateway = { status: () => ({ connected: link.connected, lastError: '' }), connection: { commands: { block: command({ blocked: 1 }),
    release: command({ released: 1 }), purge: command({}) } } };
  let answer = null;
  const guests = createGatewayGuests({ db, HttpError,
    /** Keeps the answer of the route. */
    send: (_res, _code, body) => { answer = body; }, readBody: async (req) => req.body,
    /** Functions that are on. */
    featOn: (k) => k === 'guest_gateway' || k === 'guest_gateway_reset', getSettings: () => ({}), gateway: () => gateway, guestRemove: () => {} });
  db.exec("INSERT INTO gateway_guests (user_id, status, invitation_until, account_created_at) VALUES (1, 'active', 0, '')");
  /** One request of the admin. */
  const request = async (method, body) => { await guests.handle({ method, body }, {}, ['gateway', 'guests', '1']); return answer; };
  /** The queued block of the guest. */
  const queued = () => db.prepare('SELECT attempts FROM gateway_block_pending WHERE user_id = 1').get();
  /** Status of the guest in the app. */
  const status = () => db.prepare('SELECT status FROM gateway_guests WHERE user_id = 1').get()?.status;
  return { db, link, request, queued, status };
}

test('a block that was never sent can be taken back without the gateway', async () => {
  const s = setup();
  s.link.connected = false;
  assert.equal((await s.request('PUT', { action: 'block' })).block_pending, true);
  assert.equal(s.queued().attempts, 0);
  assert.equal((await s.request('PUT', { action: 'release' })).state, 'active');
  assert.equal(s.queued(), undefined);
});

test('taking back an unsent block shows the reset link again, which the gateway still holds', async () => {
  const s = setup();
  s.db.exec("INSERT INTO gateway_reset_links (user_id, token_hash, created_at, valid_until, state) VALUES (1, 'x', 0, 9999999999, 'open')");
  /** State of the reset link. */
  const link = () => s.db.prepare('SELECT state FROM gateway_reset_links WHERE user_id = 1').get().state;
  s.link.connected = false;
  await s.request('PUT', { action: 'block' });
  assert.equal(link(), 'withdrawn');
  await s.request('PUT', { action: 'release' });
  assert.equal(link(), 'open');
});

test('a block that may have reached the gateway stays until the gateway answers', async () => {
  const s = setup();
  s.link.fail = true; // the connection counts as up, the command gets no reply
  await s.request('PUT', { action: 'block' });
  assert.equal(s.queued().attempts, 1);
  s.link.connected = false;
  await assert.rejects(s.request('PUT', { action: 'release' }), { status: 409 });
  assert.equal(s.status(), 'blocked');
  assert.ok(s.queued());
});

test('a release the gateway refuses, and a delete it does not take, keep the queued block', async () => {
  const s = setup();
  s.link.connected = false;
  await s.request('PUT', { action: 'block' });
  s.link.connected = true;
  s.link.fail = true;
  await assert.rejects(s.request('PUT', { action: 'release' }), { status: 502 });
  assert.ok(s.queued(), 'release failed');
  await assert.rejects(s.request('DELETE'), { status: 502 });
  assert.ok(s.queued(), 'delete failed');
});

test('blocking a guest again while the gateway is away does not make the block look withdrawable', async () => {
  const s = setup();
  await s.request('PUT', { action: 'block' });
  s.link.connected = false;
  assert.equal((await s.request('PUT', { action: 'block' })).block_pending, false);
  assert.equal(s.queued(), undefined);
  await assert.rejects(s.request('PUT', { action: 'release' }), { status: 409 });
});
