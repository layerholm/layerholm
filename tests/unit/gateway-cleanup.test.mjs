// Guest gateway, round 2 of audit run 10: cleanup of expired accounts and invitations (c2d2-02), log with address and its retention
// (c2d2-03), secret form on redeeming (f2d2-1), database ID (bt2d2-04) and the gaps of the mutation probe (account deadline, strong-password flag,
// self-deletion with invitation, seen commands). Every claim has a counter-check in the same test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { DELETE_DAYS_STANDARD, rooms } from '../../layerholm/gateway/lib/cleanup.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { createIpLog, IP_DAYS_STANDARD, shortenAddress } from '../../layerholm/gateway/lib/ip-log.js';
import { createAccounts } from '../../layerholm/gateway/lib/accounts.js';
import { createLog } from '../../layerholm/gateway/lib/log.js';
import { createSessions, accountUsable, tokenHash } from '../../layerholm/gateway/lib/sessions.js';
import { createSync } from '../../layerholm/gateway/lib/sync.js';
import { codeNow, newSecret } from '../../layerholm/gateway/lib/totp.js';

const T0 = 1_800_000_000;
const TAG = 86400;
const STRONG = 'Sehr-lange-Passphrase-2026!x';

/** Gateway with in-memory database, controllable clock and the account functions. */
function layout() {
  const db = openDb(':memory:');
  const clock = { atSec: T0 };
  /** Clock of the check. */
  const nowSec = () => clock.atSec;
  const sessions = createSessions({ db, nowSec });
  const throttle = createThrottle({ nowMs: () => clock.atSec * 1000 });
  /** Discard the log line. */
  const empty = () => {};
  const accounts = createAccounts({ db, nowSec, sessions, throttle, log: createLog({ write: empty }) });
  return { db, clockFn: clock, sessions, accounts, nowSec };
}

/** Create an invitation; returns the token. */
function invite(db, { name = 'Anna', extId = 7, validUntil = T0 + TAG, accountUntil = null, permanent = 0 } = {}) {
  const token = crypto.randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO invitations (token_hash, name, ext_id, valid_until, account_expires_at, permanent) VALUES (?, ?, ?, ?, ?, ?)')
    .run(tokenHash(token), name, extId, validUntil, accountUntil, permanent);
  return token;
}

/** Number of rows in a table. */
const lines = (db, table) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);

test('Einlösen (f2d2-1): ein Geheimnis in falscher Form wird mit 400 abgewiesen, ein echtes angenommen', async () => {
  const { db, accounts } = layout();
  const bad = ['ab', 'a'.repeat(32), 'ABCDEFGH!!!!ABCD', 'A'.repeat(100), '1'.repeat(32), 'ABCD EFGH IJKL MNOP'];
  for (const g of bad) {
    const token = invite(db, { name: `G${g.length}${g.charCodeAt(0)}`, extId: 100 + g.length });
    await assert.rejects(async () => accounts.redeemInvitation({ token, address: '10.0.0.1', outside: false, password: STRONG, secret: g, code: '123456' }),
      (e) => e.status === 400, `Geheimnis ${JSON.stringify(g)}`);
  }
  assert.equal(lines(db, 'accounts'), 0, 'kein Konto angelegt');
  const gut = newSecret();
  const token = invite(db, { name: 'Gut', extId: 9 });
  const r = await accounts.redeemInvitation({ token, address: '10.0.0.1', outside: false, password: STRONG, secret: gut, code: codeNow(gut) });
  assert.ok(r.token);
  assert.equal(db.prepare('SELECT totp_secret FROM accounts').get().totp_secret, gut);
});

test('Einlösen: kennwort_stark ist 1 bei starkem und 0 bei schwachem Passwort (Mutante: umgedreht)', async () => {
  const { db, accounts } = layout();
  await accounts.redeemInvitation({ token: invite(db, { name: 'Strong', extId: 1 }), address: 'a', outside: false, password: STRONG });
  await accounts.redeemInvitation({ token: invite(db, { name: 'Weak', extId: 2 }), address: 'a', outside: false, password: 'aaaaaaaaaaaa' });
  assert.equal(db.prepare("SELECT strong_password AS s FROM accounts WHERE name = 'Strong'").get().s, 1);
  assert.equal(db.prepare("SELECT strong_password AS s FROM accounts WHERE name = 'Weak'").get().s, 0);
});

test('Einladung: gilt bis eine Sekunde vor dem Ablauf; genau auf der Sekunde nicht mehr (Mutante M01)', () => {
  const { db, clockFn: clock, accounts } = layout();
  const token = invite(db, { validUntil: T0 + 100 });
  clock.atSec = T0 + 99;
  assert.equal(accounts.checkInvitation(token, 'a').name, 'Anna');
  clock.atSec = T0 + 100;
  assert.throws(() => accounts.checkInvitation(token, 'b'), (e) => e.status === 404);
});

test('Konto: benutzbar bis eine Sekunde vor dem Ablauf, ab der Ablaufsekunde nicht mehr (Mutante M03)', () => {
  assert.equal(accountUsable({ status: 'active', expires_at: T0 + 1, permanent: 0 }, T0), true);
  assert.equal(accountUsable({ status: 'active', expires_at: T0, permanent: 0 }, T0), false);
});

test('Selbstlöschung: Konto, seine Einladung und die Sitzungen sind weg, das Ereignis steht in der Warteschlange (Mutante M15)', async () => {
  const { db, accounts, sessions } = layout();
  const r = await accounts.redeemInvitation({ token: invite(db, { extId: 5 }), address: 'a', outside: false, password: STRONG });
  const one = invite(db, { name: 'Zweite', extId: 5 }); // another, still open invitation for the same number
  assert.equal(lines(db, 'invitations'), 2);
  const account = sessions.verify(r.token, false);
  await accounts.deleteSelf(account, STRONG);
  assert.equal(lines(db, 'accounts'), 0);
  assert.equal(lines(db, 'invitations'), 0, 'auch die offene Einladung (Klarname) ist weg');
  assert.equal(lines(db, 'sessions'), 0);
  assert.ok(one);
  const e = db.prepare("SELECT payload FROM events WHERE kind = 'account_deleted'").get();
  const n = JSON.parse(e.payload);
  assert.deepEqual({ ext_id: n.ext_id, self: n.self, name: n.name }, { ext_id: 5, self: true, name: 'Anna' },
    'mit Namen: die App kennt ihn auch, wenn sie das Konto nie gesehen hat (f3d3-04)');
  assert.equal(n.counters.accounts, 1, 'und mit Zählern für das Löschprotokoll der App (l11)');
});

test('Befehle: eine gesehene befehl_id wirkt innerhalb von 60 Tagen nicht noch einmal, danach wird der Merkeintrag gelöscht (Mutante M11)', () => {
  const db = openDb(':memory:');
  const clock = { atSec: T0 };
  const b = createCommands({ db, nowSec: () => clock.atSec });
  const command = { command_id: 'id-one-12345', kind: 'sessions_end', ext_id: 1 };
  assert.equal(b.runCommand(command).repeated, false);
  clock.atSec = T0 + 59 * TAG;
  assert.equal(b.runCommand(command).repeated, true);
  assert.equal(b.runCommand({ ...command, command_id: 'id-two-12345' }).repeated, false, 'neue ID löscht nur ältere Einträge');
  assert.equal(lines(db, 'seen_commands'), 2, 'nach 59 Tagen ist noch nichts gelöscht');
  clock.atSec = T0 + 61 * TAG;
  b.runCommand({ ...command, command_id: 'id-three-12345' });
  assert.equal(lines(db, 'seen_commands'), 2, 'nach 61 Tagen ist nur die erste (älter als 60 Tage) weg');
});

test('Befehle: Einstellungen ip_days und app_delete werden geprüft und gespeichert', () => {
  const db = openDb(':memory:');
  const b = createCommands({ db, nowSec: () => T0 });
  const base = { command_id: 'setting-0000001', kind: 'settings_set', protection: 'two_factor', from_outside: false };
  let n = 0;
  /** Send a settings command with a running number. */
  const send = (extra) => b.runCommand({ ...base, command_id: `setting-${String(++n).padStart(8, '0')}`, ...extra });
  send({ ip_days: 3, app_delete: false, delete_days: 45 });
  /** Read the value of a gateway setting. */
  const value = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value;
  assert.equal(value('ip_days'), '3');
  assert.equal(value('app_delete'), '0');
  assert.equal(value('delete_days'), '45');
  for (const bad of [{ ip_days: 0 }, { ip_days: 'x' }, { ip_days: 99999 }, { app_delete: 'yes' }]) {
    assert.throws(() => send(bad), (e) => e.status === 400, JSON.stringify(bad));
  }
  assert.equal(value('ip_days'), '3', 'ungültige Werte ändern nichts');
});

test('Aufräumen: abgelaufenes Konto erst nach der Frist (Standard 30 Tage, auf die Sekunde), dauerhafte und fristlose Konten nie', () => {
  const { db, clockFn: clock } = layout();
  /** Create an account with an expiry. */
  const account = (id, ext, flow, permanent = 0) => db.prepare(
    'INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at, expires_at, permanent) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
    .run(id, ext, id, id, 'x', flow, permanent);
  account('old', 1, T0 - 40 * TAG);
  account('under', 2, T0 - DELETE_DAYS_STANDARD * TAG - 1);
  account('limit', 6, T0 - DELETE_DAYS_STANDARD * TAG);
  account('barely', 3, T0 - DELETE_DAYS_STANDARD * TAG + 1);
  account('permanent', 4, T0 - 400 * TAG, 1);
  account('no_expiry', 5, null);
  assert.equal(DELETE_DAYS_STANDARD, 30);
  const e = rooms(db, clock.atSec);
  assert.equal(e.accounts, 2, 'alt und eine Sekunde über der Frist; genau auf der Frist bleibt noch');
  const names = db.prepare('SELECT id FROM accounts ORDER BY id').all().map((r) => r.id);
  assert.deepEqual(names, ['barely', 'limit', 'no_expiry', 'permanent']);
  const ev = db.prepare("SELECT payload FROM events WHERE kind = 'account_deleted' ORDER BY seq").all()
    .map((r) => { const { counters: counter, ...rest } = JSON.parse(r.payload); assert.ok(counter, 'Zähler für die App'); return rest; });
  assert.deepEqual(ev, [{ ext_id: 1, self: false, expired: true }, { ext_id: 2, self: false, expired: true }]);
});

test('Aufräumen: die Frist ist einstellbar (delete_days)', () => {
  const { db } = layout();
  db.prepare("INSERT INTO settings (key, value) VALUES ('delete_days', '10')").run();
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at, expires_at) VALUES ('a', 1, 'a', 'a', 'x', 1, ?)").run(T0 - 11 * TAG);
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at, expires_at) VALUES ('b', 2, 'b', 'b', 'x', 1, ?)").run(T0 - 9 * TAG);
  assert.equal(rooms(db, T0).accounts, 1);
  assert.equal(db.prepare('SELECT id FROM accounts').get().id, 'b');
});

test('Aufräumen: Einladungen – unbenutzte erst nach der Frist, gesperrte zählen nach ihrem Ablauf, benutzte nach der Nutzung; Sitzungen sofort nach Ablauf', () => {
  const { db, sessions } = layout();
  const limit = T0 - 30 * TAG;
  invite(db, { name: 'Lange her', extId: 1, validUntil: limit - 1 });
  invite(db, { name: 'Gerade eben abgelaufen', extId: 2, validUntil: T0 - 1 });
  invite(db, { name: 'Noch offen', extId: 3, validUntil: T0 + TAG });
  const locked = invite(db, { name: 'Gesperrt und gültig', extId: 4, validUntil: T0 + TAG });
  db.prepare('UPDATE invitations SET active = 0 WHERE token_hash = ?').run(tokenHash(locked));
  const used = invite(db, { name: 'Benutzt alt', extId: 5, validUntil: T0 + TAG });
  db.prepare('UPDATE invitations SET used_at = ? WHERE token_hash = ?').run(limit - 1, tokenHash(used));
  const usedNew = invite(db, { name: 'Benutzt neu', extId: 6, validUntil: T0 + TAG });
  db.prepare('UPDATE invitations SET used_at = ? WHERE token_hash = ?').run(T0 - 5 * TAG, tokenHash(usedNew));
  db.prepare("INSERT INTO accounts (id, name, name_lower, pass_hash, created_at) VALUES ('k', 'k', 'k', 'x', 1)").run();
  const expired = sessions.create('k', false, false);
  db.prepare('UPDATE sessions SET valid_until = ?').run(T0 - 1);
  const e = rooms(db, T0);
  assert.equal(e.invitations, 2);
  assert.equal(e.sessions, 1);
  assert.ok(expired);
  assert.deepEqual(db.prepare('SELECT name FROM invitations ORDER BY ext_id').all().map((r) => r.name),
    ['Gerade eben abgelaufen', 'Noch offen', 'Gesperrt und gültig', 'Benutzt neu']);
});

test('Protokoll mit Adresse: Anmeldeereignisse landen mit voller Adresse in der Tabelle, im Dienstprotokoll nur gekürzt; Aufbewahrung 7 Tage, einstellbar', () => {
  const db = openDb(':memory:');
  const clock = { atSec: T0 };
  const linesLog = [];
  const log = createLog({ write: (z) => linesLog.push(z), nowMs: () => clock.atSec * 1000, sink: createIpLog({ db, nowSec: () => clock.atSec }) });
  log('login_ok', { address: '203.0.113.77', ext_id: 3 });
  log('unencrypted_rejected', { address: '203.0.113.78', path: '/x' });
  assert.equal(lines(db, 'ip_log'), 1, 'abgelehnte Rohanfragen nur im Dienstprotokoll');
  assert.equal(db.prepare('SELECT address FROM ip_log').get().address, '203.0.113.77');
  assert.ok(linesLog.every((z) => !z.includes('203.0.113.77') && !z.includes('203.0.113.78')), 'keine volle Adresse im Dienstprotokoll');
  assert.ok(linesLog[0].includes('address=203.0.113.0'));
  assert.equal(IP_DAYS_STANDARD, 7);
  assert.equal(rooms(db, T0 + 7 * TAG - 1).protocol, 0, 'nach knapp 7 Tagen noch da');
  assert.equal(rooms(db, T0 + 7 * TAG + 1).protocol, 1, 'danach gelöscht');
  log('login_ok', { address: '203.0.113.80' });
  db.prepare("INSERT INTO settings (key, value) VALUES ('ip_days', '2')").run();
  assert.equal(rooms(db, clock.atSec + 2 * TAG + 1).protocol, 1, 'mit ip_tage=2 früher');
});

test('Protokoll mit Adresse: höchstens 60 Einträge je Minute (eine Flut füllt die Datenbank nicht)', () => {
  const db = openDb(':memory:');
  const storage = createIpLog({ db, nowSec: () => T0 });
  for (let i = 0; i < 200; i++) storage('login_failed', { address: `203.0.113.${i % 250}` });
  assert.equal(lines(db, 'ip_log'), 60);
});

test('s12d3-5: eine Flut von Fehlversuchen verdrängt erfolgreiche Anmeldungen nicht aus dem Protokoll (Gegenprobe: gemeinsame Plätze verlören sie)', () => {
  const db = openDb(':memory:');
  const storage = createIpLog({ db, nowSec: () => T0 });
  for (let i = 0; i < 200; i++) storage('login_failed', { address: `203.0.113.${i % 250}` });
  storage('login_ok', { address: '198.51.100.7' });
  storage('account_created', { address: '198.51.100.8' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ip_log WHERE kind IN ('login_ok', 'account_created')").get().n, 2);
  assert.equal(lines(db, 'ip_log'), 62, 'Fehlversuche bleiben bei 60 je Minute, dazu die beiden erfolgreichen');
  for (let i = 0; i < 100; i++) storage('login_ok', { address: `198.51.100.${i}` });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ip_log WHERE kind IN ('login_ok', 'account_created')").get().n, 60, 'auch die erfolgreichen haben eine Grenze');
});

test('Adresse kürzen: IPv4 ohne letztes Byte, IPv6 auf drei Gruppen, abgebildete IPv4 wie IPv4', () => {
  assert.equal(shortenAddress('203.0.113.9'), '203.0.113.0');
  assert.equal(shortenAddress('::ffff:203.0.113.9'), '203.0.113.0');
  assert.equal(shortenAddress('2001:db8:abcd:12:1:2:3:4'), '2001:db8:abcd::');
  assert.equal(shortenAddress(undefined), '');
  assert.equal(shortenAddress('some-host'), 'unknown');
});

test('Datenbank-Kennung (bt2d2-04): jede neue Datenbank hat eine eigene, dieselbe bleibt über das Neuöffnen gleich', () => {
  /** ID from the answer of the gateway. */
  const id = (db) => createSync({ db, config: { eventPage: 10 }, keyVersion: 1, nowSec: () => T0 }).events(new URL('http://x/sync/events')).db_id;
  const a = openDb(':memory:');
  const b = openDb(':memory:');
  assert.match(id(a), /^[0-9a-f]{24}$/);
  assert.equal(id(a), id(a));
  assert.notEqual(id(a), id(b));
});
