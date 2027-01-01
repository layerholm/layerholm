// Guest gateway: accounts, sessions, sign-in and password rules

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { addressKey, createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { originOf, isPrivate } from '../../layerholm/gateway/lib/guest-api.js';
import { passwordDefects as gatewayDefects } from '../../layerholm/gateway/lib/password.js';
import { createSessions, accountUsable, tokenHash } from '../../layerholm/gateway/lib/sessions.js';
import { codeNow, backupCodeRedeem, newBackupCodes, checkTotp } from '../../layerholm/gateway/lib/totp.js';
import crypto from 'node:crypto';
import { hashPassword, passwordMatches } from '../../layerholm/gateway/lib/password-hash.js';
import { deviations, SHARED_FILES, sourceOf } from '../../layerholm/shared/sync-check.mjs';
import { passwordDefects as appDefects } from '../../layerholm/shared/password.js';
import { createAccounts } from '../../layerholm/gateway/lib/accounts.js';
import { createLog } from '../../layerholm/gateway/lib/log.js';
import { RequestError } from '../../layerholm/gateway/lib/sync.js';

// ---------- gateway accounts ----------
// Guest gateway M2, building blocks with a fixed "now": session expiry (hard and idle), throttle, access type, same copies in app and gateway,
// same behavior of password rules and TOTP as in the app.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const T0 = 1_800_000_000;
const HOUR = 3600;

/** Database with an account and a session management with a controllable clock. */
function layout() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO accounts (id, name, name_lower, pass_hash, created_at) VALUES ('k1', 'Anna', 'anna', 'x', 1)").run();
  const clock = { atSec: T0 };
  return { db, clockFn: clock, sessions: createSessions({ db, nowSec: () => clock.atSec }) };
}

test('Sitzung innen: gilt bis zum harten Ende nach 7 Tagen, nicht länger', () => {
  const { clockFn: clock, sessions } = layout();
  const t = sessions.create('k1', false, false);
  clock.atSec = T0 + 6 * 24 * HOUR;
  assert.ok(sessions.verify(t, false));
  clock.atSec = T0 + 7 * 24 * HOUR + 1;
  assert.equal(sessions.verify(t, false), null);
});

test('Sitzung außen: hartes Ende nach genau 12 Stunden, auch bei ständiger Nutzung (Mutante: 1000 Tage)', () => {
  const { clockFn: clock, sessions } = layout();
  const t = sessions.create('k1', true, true);
  // used every 90 minutes: the idle timeout (2 hours) never applies, only the hard end
  for (let i = 1; i <= 7; i++) {
    clock.atSec = T0 + i * 1.5 * HOUR;
    assert.ok(sessions.verify(t, true), `nach ${i * 1.5} Stunden`);
  }
  clock.atSec = T0 + 12 * HOUR;
  assert.ok(sessions.verify(t, true), 'genau 12 Stunden: noch gültig');
  clock.atSec = T0 + 12 * HOUR + 1;
  assert.equal(sessions.verify(t, true), null, 'eine Sekunde danach: beendet');
});

test('Sitzung außen: Leerlauf nach 2 Stunden ohne Nutzung', () => {
  const { clockFn: clock, sessions } = layout();
  const t = sessions.create('k1', true, true);
  clock.atSec = T0 + 2 * HOUR;
  assert.ok(sessions.verify(t, true), 'genau 2 Stunden: noch gültig');
  const t2 = sessions.create('k1', true, true);
  clock.atSec = T0 + 4 * HOUR + 1;
  assert.equal(sessions.verify(t2, true), null, 'über zwei Stunden ohne Nutzung');
});

test('Sitzung: Konto gesperrt, abgelaufen oder gelöscht beendet sie sofort; innen erzeugte Sitzung gilt von außen nicht', () => {
  const { db, sessions } = layout();
  const t = sessions.create('k1', false, false);
  assert.equal(sessions.verify(t, true), null, 'Heimnetz-Sitzung von außen');
  const t2 = sessions.create('k1', false, false);
  db.prepare("UPDATE accounts SET status = 'blocked'").run();
  assert.equal(sessions.verify(t2, false), null);
  db.prepare("UPDATE accounts SET status = 'active', expires_at = ?").run(T0 - 1);
  assert.equal(sessions.verify(sessions.create('k1', false, false), false), null);
  assert.equal(accountUsable({ status: 'active', expires_at: T0 - 1, permanent: 1 }, T0), true);
  assert.equal(accountUsable({ status: 'active', expires_at: null, permanent: 0 }, T0), true);
  assert.equal(accountUsable({ status: 'blocked', expires_at: null, permanent: 0 }, T0), false);
});

test('Sitzung: Token steht nur als Hash in der Datenbank, fremdes Token gilt nicht', () => {
  const { db, sessions } = layout();
  const t = sessions.create('k1', false, false);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions WHERE token_hash = ?').get(t).n, 0);
  assert.equal(sessions.verify('0'.repeat(64), false), null);
  assert.equal(sessions.endAll('k1'), 1);
});

test('Bremse: 5 Fehlversuche je Name sperren 15 Minuten, danach frei; Erfolg setzt den Namen zurück', () => {
  const clock = { ms: 0 };
  const b = createThrottle({ nowMs: () => clock.ms });
  for (let i = 0; i < 4; i++) b.failure('Anna', '10.0.0.1');
  assert.equal(b.isBlocked('anna', '10.0.0.1'), false);
  b.failure('Anna', '10.0.0.1');
  assert.equal(b.isBlocked('ANNA', '10.0.0.1'), true, 'Groß-/Kleinschreibung zählt nicht');
  assert.equal(b.isBlocked('Anna', '10.0.9.9'), false, 'von einer anderen Adresse ist der Name frei (a3cd3-01)');
  clock.ms = 15 * 60000 + 1;
  assert.equal(b.isBlocked('Anna', '10.0.0.1'), false);
  b.failure('Anna', 'x');
  b.success('Anna', 'x');
  assert.equal(b.isBlocked('Anna', 'x'), false);
});

test('Bremse: 20 Fehlversuche von einer Adresse sperren die Adresse für alle Namen', () => {
  const b = createThrottle({ nowMs: () => 0 });
  for (let i = 0; i < 20; i++) b.failure(`Name${i}`, '1.2.3.4');
  assert.equal(b.isBlocked('NeuerName', '1.2.3.4'), true);
  assert.equal(b.isBlocked('NeuerName', '1.2.3.5'), false);
});

test('Herkunft: privat/lokal = innen; Proxy-Kopf nur von eingetragenen Proxys, sonst außen', () => {
  /** Request stub with address and optional proxy headers. */
  const req = (address, xff, proto) => {
    const headers = {};
    if (xff) headers['x-forwarded-for'] = xff;
    if (proto) headers['x-forwarded-proto'] = proto;
    return { socket: { remoteAddress: address }, headers };
  };
  const PROXY = ['127.0.0.1', '::1'];
  assert.equal(originOf(req('192.168.1.5'), []).outside, false);
  assert.equal(originOf(req('::ffff:127.0.0.1'), []).outside, false);
  assert.equal(originOf(req('8.8.8.8'), []).outside, true);
  assert.equal(originOf(req('127.0.0.1', '192.168.1.5'), []).outside, true, 'Proxy-Kopf ohne eingetragenen Proxy: außen');
  assert.equal(originOf(req('127.0.0.1', '192.168.1.5'), PROXY).outside, false);
  assert.equal(originOf(req('127.0.0.1', '1.1.1.1, 192.168.1.5'), PROXY).outside, false, 'letzte Angabe des vertrauten Proxys zählt');
  assert.equal(originOf(req('127.0.0.1', '192.168.1.5, 1.1.1.1'), PROXY).outside, true);
  assert.equal(originOf(req('127.0.0.1', 'no-ip'), PROXY).outside, true);
  assert.equal(isPrivate('172.16.0.1') && !isPrivate('172.32.0.1') && isPrivate('fd00::1') && !isPrivate('2001:db8::1'), true);
});

test('Herkunft (a1a-2): X-Forwarded-For von einer Adresse, die kein eingetragener Proxy ist, macht niemanden zum Heimnetz-Gast', () => {
  /** Request stub with address and optional proxy headers. */
  const req = (address, xff, proto) => {
    const headers = {};
    if (xff) headers['x-forwarded-for'] = xff;
    if (proto) headers['x-forwarded-proto'] = proto;
    return { socket: { remoteAddress: address }, headers };
  };
  const h = originOf(req('8.8.8.8', '192.168.1.5', 'https'), ['127.0.0.1']);
  assert.deepEqual([h.outside, h.address, h.https], [true, '8.8.8.8', false], 'fremde Adresse: Kopf wird ignoriert, auch das „https“');
  const h2 = originOf(req('10.0.0.9', '192.168.1.5'), ['127.0.0.1']);
  assert.equal(h2.outside, true, 'auch eine private Adresse, die kein Proxy ist, kann den Kopf nicht benutzen');
  const h3 = originOf(req('10.0.0.9', '192.168.1.5'), ['10.0.0.9']);
  assert.equal(h3.outside, false, 'eingetragener Proxy im Heimnetz: Kette gilt');
});

test('Herkunft: HTTPS nur, wenn der eingetragene Proxy es meldet; Proxy ohne X-Forwarded-For zählt als außen', () => {
  /** Request stub with address and optional proxy headers. */
  const req = (address, xff, proto) => {
    const headers = {};
    if (xff) headers['x-forwarded-for'] = xff;
    if (proto) headers['x-forwarded-proto'] = proto;
    return { socket: { remoteAddress: address }, headers };
  };
  assert.equal(originOf(req('127.0.0.1', '8.8.8.8', 'https'), ['127.0.0.1']).https, true);
  assert.equal(originOf(req('127.0.0.1', '8.8.8.8', 'http'), ['127.0.0.1']).https, false);
  assert.equal(originOf(req('127.0.0.1', '8.8.8.8'), ['127.0.0.1']).https, false);
  assert.equal(originOf(req('127.0.0.1'), ['127.0.0.1']).outside, true, 'ein Proxy muss die Herkunft melden');
  assert.equal(originOf(req('::ffff:127.0.0.1', '8.8.8.8, 127.0.0.1', 'https'), ['127.0.0.1']).address, '8.8.8.8', 'eingetragene Proxys in der Kette werden übersprungen');
});

test('Ersatzcodes: Hash statt Klartext, jeder Code einmal', () => {
  const { plaintext, hashes } = newBackupCodes();
  assert.equal(plaintext.length, 8);
  assert.ok(hashes.every((h) => /^[0-9a-f]{64}$/.test(h)));
  const rest = backupCodeRedeem(hashes, plaintext[3]);
  assert.equal(rest?.length, 7);
  assert.equal(backupCodeRedeem(rest, plaintext[3]), null);
  assert.equal(backupCodeRedeem(hashes, 'xxxxx-xxxxx'), null);
});

test('TOTP: gleiche Codes wie die App (RFC-Beispielgeheimnis), ±1 Schritt, jeder Schritt nur einmal', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const ms = 59_000;
  assert.equal(codeNow(secret, ms), '287082');
  assert.equal(checkTotp(secret, '287082', 0, ms), 1);
  assert.equal(checkTotp(secret, '287082', 1, ms), null, 'derselbe Schritt zählt nicht noch einmal');
  assert.equal(checkTotp(secret, '287082', 0, ms + 30_000), 1, 'ein Schritt Abweichung ist erlaubt');
  assert.equal(checkTotp(secret, '287082', 0, ms + 90_000), null);
  assert.equal(checkTotp(secret, '12345', 0, ms), null);
  assert.equal(checkTotp(null, '287082', 0, ms), null);
});

test('Passwort-Regeln der Pforte entsprechen denen der App', () => {
  const cases = ['', 'short', 'Passwort123!', 'Lila-Pinguin-Tanzt-77!', 'abcdABCD1234!!', 'Sommer2026!Sommer', 'Zxcvbnm!9999Hh', 'Äpfel-Birnen-Kirschen-4#'];
  for (const f of cases) assert.deepEqual(gatewayDefects(f, ['Anna']), appDefects(f, ['Anna']), f);
});

// source guard: contract: app and gateway ship their own copies of the shared files, which must be byte-equal
test('gemeinsame Quellen: alle Dateien aus shared/ sind in App (shared/) und Pforte (lib/) bytegleich', () => {
  assert.deepEqual(SHARED_FILES, ['signature.js', 'protocol.js', 'password.js', 'totp.js', 'password-hash.js', 'material-choice.js', 'legacy/json-keys.js', 'ip-shorten.js',
    'legacy-env.js', 'legacy-env.tsv', 'legacy-files.js', 'socket-guard.js', 'data-guard.js', 'port-open.js', 'sync-names.js', 'legacy/wire9.tsv',
    'cut-text.js', 'qr.js']);
  for (const n of SHARED_FILES) {
    const a = fs.readFileSync(sourceOf(n));
    const p = fs.readFileSync(path.join(ROOT, 'layerholm', 'gateway', 'lib', n));
    assert.equal(a.equals(p), true, n);
  }
  assert.deepEqual(deviations(), []);
});

test('Abgleich erkennt eine abweichende Kopie (Gegenprobe)', () => {
  const copy = path.join(ROOT, 'layerholm', 'gateway', 'lib', 'password.js');
  const original = fs.readFileSync(copy);
  try {
    fs.writeFileSync(copy, Buffer.concat([original, Buffer.from('// Abweichung\n')]));
    assert.deepEqual(deviations(), ['password.js']);
  } finally {
    fs.writeFileSync(copy, original);
  }
  assert.deepEqual(deviations(), []);
});

// Hash that the app wrote before the switch to shared/password-hash.js (fixed values, no more source text comparison)
const LEGACY_HASH = 'scrypt$00112233445566778899aabbccddeeff$7a177ec19e46607a2359e594ddef798464d67fdb5d93501ea7dc0e3a318bb762';

test('Passwort-Hash der Pforte hat das Format der App (scrypt$salz$hash, 16 Byte Salz, 32 Byte Schlüssel) und liest bestehende Hashes', () => {
  const h = hashPassword('Lila-Pinguin-Tanzt-77!');
  const [head, salt, hash] = h.split('$');
  assert.equal(head, 'scrypt');
  assert.equal(salt.length, 32);
  assert.equal(hash.length, 64);
  assert.equal(crypto.scryptSync('Lila-Pinguin-Tanzt-77!', salt, 32).toString('hex'), hash);
  assert.equal(passwordMatches('Lila-Pinguin-Tanzt-77!', h), true);
  assert.equal(passwordMatches('wrong', h), false);
  assert.equal(passwordMatches('x', 'broken'), false);
  assert.equal(passwordMatches('Lila-Pinguin-Tanzt-77!', LEGACY_HASH), true, 'alter Hash der App gilt weiter');
});

// ---------- gateway d2 login ----------
// Audit run 11, round 2 (UI): login of a blocked or expired guest gets its own error code, but only after the right password
// (s2-2: the throttle counts before the password check) and the guest data export of the gateway.

const PW = 'Lila-Pinguin-Tanzt-77!';

/** Gateway building blocks with an active, a blocked and an expired account. */
function layoutD2Login() {
  const db = openDb(':memory:');
  const hash = hashPassword(PW);
  const fresh = db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
  fresh.run('k1', 1, 'Anna', 'anna', hash, 'active', null);
  fresh.run('k2', 2, 'Bob', 'bob', hash, 'blocked', null);
  fresh.run('k3', 3, 'Cara', 'cara', hash, 'active', T0 - 10);
  const sessions = createSessions({ db, nowSec: () => T0 });
  const throttle = createThrottle({ nowMs: () => T0 * 1000 });
  const accounts = createAccounts({ db, nowSec: () => T0, sessions, throttle, log: createLog({ write: nothingWrite }) });
  return { accounts };
}
/** Try a login; returns the error or null. */
/** Writes nothing (log muted). */
function nothingWrite() { /* silent */ }

/** Login attempt with name and password; returns the thrown error or null. */
const attempt = async (/** @type {ReturnType<typeof layout>} */ u, /** @type {string} */ name, /** @type {string} */ password) => {
  try { await u.accounts.signIn({ name, password, outside: false, address: '10.0.0.5' }); return null; } catch (e) { return /** @type {RequestError} */ (e); }
};

test('Anmeldung: gesperrt und abgelaufen bekommen einen eigenen Code, aber nur mit richtigem Passwort', async () => {
  const u = layoutD2Login();
  const bob = await attempt(u, 'Bob', PW);
  assert.equal(bob?.status, 401);
  assert.equal(bob?.extra.error_code, 'locked');
  const cara = await attempt(u, 'Cara', PW);
  assert.equal(cara?.extra.error_code, 'expired');
  // counter-check: wrong password and unknown name look the same and carry no code
  for (const [name, pw] of [['Bob', 'wrong-wrong-1234'], ['Cara', 'wrong-wrong-1234'], ['Nobody', PW], ['Anna', 'wrong-wrong-1234']]) {
    const e = await attempt(u, name, pw);
    assert.equal(e?.status, 401);
    assert.equal(e?.message, 'Name oder Passwort stimmt nicht.');
    assert.deepEqual(e?.extra, {}, `${name}: kein Hinweis`);
  }
  assert.equal(await attempt(u, 'Anna', PW), null, 'Gegenprobe: das aktive Konto kommt herein');
});

test('s2-2: die Reihe vor den Passwortprüfungen ist begrenzt, darüber gibt es sofort 429 (Gegenprobe: danach laufen die Wartenden durch)', async () => {
  const { createPasswordGate } = await import('../../layerholm/gateway/lib/password-gate.js');
  const gate = createPasswordGate({ places: 1, perKey: 2, maxWait: 2 });
  /** @type {Array<() => void>} */
  const free = [];
  /** Work that is only finished once the test releases it. */
  const work = () => new Promise((r) => { free.push(() => r('done')); });
  const run = ['a', 'b', 'c'].map((n) => gate(n, work)); // 1 runs, 2 wait
  await new Promise((r) => { setImmediate(r); });
  await assert.rejects(gate('d', work), (e) => e instanceof RequestError && e.status === 429, 'die vierte Anfrage wird sofort abgewiesen');
  for (let i = 0; i < 3; i += 1) { await new Promise((r) => { setImmediate(r); }); free.shift()?.(); }
  assert.deepEqual(await Promise.all(run), ['done', 'done', 'done']);
  const e = gate('e', async () => 'ok');
  assert.equal(await e, 'ok', 'Gegenprobe: nach dem Abbau geht es wieder');
});

test('bk2-c5: der Klarname in einem nicht quittierten Ereignis fällt nach 7 Tagen weg (Gegenprobe: ein junges behält ihn, die übrigen Felder bleiben)', async () => {
  const { rooms } = await import('../../layerholm/gateway/lib/cleanup.js');
  const db = openDb(':memory:');
  const fresh = db.prepare("INSERT INTO events (kind, payload, created_at, acked) VALUES ('account_deleted', ?, ?, 0)");
  fresh.run(JSON.stringify({ ext_id: 5, self: true, name: 'Gundula' }), T0 - 8 * 86400);
  fresh.run(JSON.stringify({ ext_id: 6, self: true, name: 'Hans' }), T0 - 6 * 86400);
  rooms(db, T0);
  const z = db.prepare('SELECT payload FROM events ORDER BY seq').all().map((r) => JSON.parse(String(r.payload)));
  assert.deepEqual(z[0], { ext_id: 5, self: true });
  assert.deepEqual(z[1], { ext_id: 6, self: true, name: 'Hans' });
});

// ---------- gateway l11 password ----------
// Audit run 11 (layperson test l11): the password rule "must not contain the name" also applies to first and last name, the same in the shared source and in the gateway.

const NAME_TEXT = 'nicht den Namen oder „layerholm“ enthalten';

for (const [scope, check] of [['shared', appDefects], ['gateway', gatewayDefects]]) {
  test(`Kennwort (${scope}): Vorname und Nachname im Passwort fallen auf, Gegenprobe: fremdes Passwort und kurzer Namensteil`, () => {
    assert.ok(check('Erika123-Sonne-Tomate!', ['Erika Muster']).includes(NAME_TEXT));
    assert.ok(check('Blau-Muster-77-Lampe!', ['Erika Muster']).includes(NAME_TEXT));
    assert.ok(!check('Blau-Zebra-77-Lampe!', ['Erika Muster']).includes(NAME_TEXT));
    assert.ok(!check('Blau-Zebra-77-Lampe!', ['Jo Li']).includes(NAME_TEXT), 'Namensteile unter drei Zeichen zählen nicht');
  });
}

// ---------- gateway l11r account ----------
// Audit run 11, remaining fixes (agent RL): password checks of the gateway. d1-n1 (no shared counter across all accounts), a11a-1/D14 (scrypt asynchronous,
// few checks per account at the same time), a11a-x1 (throttle evicts blocked keys last). Every claim with a counter-check.

const TAG = 86400;
const STRONG = 'Sehr-lange-Passphrase-2026!x';
/** Discard the log line. */
const nothing = () => {};

/** Gateway with in-memory database; 'anlegen()' creates an account via an invitation. */
function layoutL11rAccount() {
  const db = openDb(':memory:');
  const sessions = createSessions({ db, nowSec: () => T0 });
  const throttle = createThrottle({ nowMs: () => T0 * 1000 });
  const accounts = createAccounts({ db, nowSec: () => T0, sessions, throttle, log: createLog({ write: nothing }) });
  /** Create an account via an invitation; returns the account ID and a session remnant for the calls. */
  const create = async (/** @type {string} */ name, /** @type {number} */ ext) => {
    const token = crypto.randomBytes(24).toString('base64url');
    db.prepare('INSERT INTO invitations (token_hash, name, ext_id, valid_until, account_expires_at, permanent) VALUES (?, ?, ?, ?, NULL, 0)')
      .run(tokenHash(token), name, ext, T0 + TAG);
    await accounts.redeemInvitation({ token, address: 'a', outside: false, password: STRONG });
    return { kid: String(db.prepare('SELECT id FROM accounts WHERE ext_id = ?').get(ext).id), token_hash: 'x' };
  };
  return { db, sessions, throttle, accounts, createWish: create };
}

test('d1-n1: 20 falsche Passwörter verteilt auf vier Gäste sperren den fünften nicht (Gegenprobe: ein Gast sperrt sich selbst nach fünf)', async () => {
  const u = layoutL11rAccount();
  const guests = [];
  for (let i = 0; i < 6; i++) guests.push(await u.createWish(`Gast${i}`, 100 + i));
  for (const g of guests.slice(0, 4)) {
    for (let i = 0; i < 5; i++) await assert.rejects(async () => u.accounts.changePassword(g, 'wrong', STRONG), /bisherige Passwort/);
    await assert.rejects(async () => u.accounts.changePassword(g, STRONG, 'Noch-eine-lange-Passphrase-77!'), /Zu viele Versuche/, 'der Gast selbst ist gesperrt');
  }
  const five = guests[4];
  assert.equal(typeof (await u.accounts.changePassword(five, STRONG, 'Noch-eine-lange-Passphrase-77!')).others, 'number', 'der fünfte Gast kann sein Passwort ändern');
  await u.accounts.deleteSelf(guests[5], STRONG);
  assert.equal(Number(u.db.prepare('SELECT COUNT(*) AS n FROM accounts').get().n), 5, 'der sechste konnte sein Konto löschen');
});

test('Passwort von unterwegs ändern: ohne Zwei-Faktor muss es stark bleiben, sonst sperrt der Gast sich aus; im Heimnetz darf er', async () => {
  const u = layoutL11rAccount(), guest = await u.createWish('Unterwegs', 200);
  for (const [key, value] of [['from_outside', '1'], ['protection', 'strong_password']]) {
    u.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }
  await assert.rejects(async () => u.accounts.changePassword(guest, STRONG, 'nur kleine woerter', true), /von außen zu schwach/);
  await u.accounts.changePassword(guest, STRONG, 'Noch-eine-lange-Passphrase-77!', true);
  await u.accounts.changePassword(guest, 'Noch-eine-lange-Passphrase-77!', 'nur kleine woerter');
});

test('d1-n1: der Zähler der angemeldeten Konten sperrt auch die Anmeldung dieses Namens und Adresse nicht', async () => {
  const u = layoutL11rAccount();
  const g = await u.createWish('Anna', 1);
  for (let i = 0; i < 5; i++) await assert.rejects(async () => u.accounts.changePassword(g, 'wrong', STRONG));
  assert.equal(u.throttle.isBlocked('Anna', '203.0.113.5'), false);
  const r = await u.accounts.signIn({ name: 'Anna', password: STRONG, outside: false, address: '203.0.113.5' });
  assert.ok(r.token);
});

test('a11a-1/D14: anmelden ist asynchron; mehr als zwei Prüfungen je Konto zugleich bekommen 429, danach geht es wieder', async () => {
  const u = layoutL11rAccount();
  await u.createWish('Berta', 2);
  /** Login of this name. */
  const signInCall = () => u.accounts.signIn({ name: 'Berta', password: STRONG, outside: false, address: 'b' });
  const first = signInCall();
  assert.ok(first instanceof Promise, 'anmelden liefert ein Versprechen');
  const all = await Promise.allSettled([first, signInCall(), signInCall()]);
  assert.deepEqual(all.map((a) => a.status), ['fulfilled', 'fulfilled', 'rejected']);
  assert.equal(/** @type {any} */ (all[2]).reason.status, 429);
  assert.ok((await signInCall()).token, 'Gegenprobe: nacheinander geht es');
});

test('a11a-1/D14: während des Anmeldens läuft der Takt des Prozesses weiter (Gegenprobe: synchrones scrypt hätte ihn angehalten)', async () => {
  const u = layoutL11rAccount();
  await u.createWish('Carla', 3);
  // turns of the event loop, not a 1 ms timer: on a busy machine a timer may fire only once, a turn of the loop is always possible
  let clocks = 0, running = true;
  /** One turn, then the next. */
  const turn = () => { clocks += 1; if (running) setImmediate(turn); };
  setImmediate(turn);
  await Promise.all([1, 2].map(() => u.accounts.signIn({ name: 'Carla', password: STRONG, outside: false, address: 'c' })));
  running = false;
  assert.ok(clocks >= 100, `Takt lief ${clocks} mal`); // computed on the event loop: only the turns of the awaits
});

test('a11a-x1: eine Flut wechselnder Schlüssel verdrängt bestehende Sperren nicht', () => {
  const b = createThrottle({ nowMs: () => T0 * 1000 });
  for (let i = 0; i < 5; i++) b.failure('Opfer', '198.51.100.1');
  assert.equal(b.isBlocked('Opfer', '198.51.100.1'), true);
  for (let i = 0; i < 12000; i++) b.failure(`fremd${i}`, `10.${i % 250}.${Math.floor(i / 250) % 250}.1`);
  assert.equal(b.isBlocked('Opfer', '198.51.100.1'), true, 'die Sperre hält');
  assert.equal(b.isBlocked('Unbeteiligt', '198.51.100.9'), false);
});
