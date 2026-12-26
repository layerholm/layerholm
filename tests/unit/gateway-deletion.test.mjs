// Guest gateway: deleting guest data for good

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createGatewayGuestDeleter, guestNamesRemove, DELETIONS_PER_HOUR, gatewayCounter } from '../../layerholm/lib/gateway/gateway-guest-delete.js';
import { APP_TABLES, separateStub } from './gateway-stubs.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { databaseSet } from '../../layerholm/lib/db/database-start.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { createWalEmpty, walClear } from '../../layerholm/lib/db/wal-clear.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { guestsSync } from '../../layerholm/lib/gateway/gateway-rebuild-steps.js';

// ---------- gateway d3 delete ----------
// Audit run 11, round 3: self-deletion from the gateway (f3d3-6: limit per hour survives a restart, f3d3-7: the admin sees pending deletions).

const NOW_MS = 1_800_000_000_000;

/** App database with five guests. @returns {DatabaseSync} */
function build() {
  const db = new DatabaseSync(':memory:');
  db.exec(`${APP_TABLES} INSERT INTO users VALUES (1, 'Admin', 'admin'), (11, 'A', 'guest'), (12, 'B', 'guest'), (13, 'C', 'guest'), (14, 'D', 'guest'), (15, 'E', 'guest');`);
  return db;
}

/**
 * Deleter on the database ("process") with a fixed clock.
 * @param {DatabaseSync} db
 * @param {{ atSec: number }} clock
 * @returns {ReturnType<typeof createGatewayGuestDeleter>}
 */
function deleter(db, clock) {
  const separate = separateStub(db, guestNamesRemove);
  /** Dependencies with a fixed clock: empty settings, transaction runs immediately. */
  return createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction: (fn) => fn(), nowMs: () => clock.atSec, guestRemove: separate });
}

test('f3d3-6: die Grenze von 3 Selbstlöschungen je Stunde gilt auch nach einem Neustart der App (Gegenprobe: nach einer Stunde geht es wieder)', () => {
  const db = build();
  const clock = { atSec: NOW_MS };
  const before = deleter(db, clock);
  for (let i = 0; i < DELETIONS_PER_HOUR; i += 1) assert.equal(before({ extId: 11 + i, name: 'ABC'[i] }), 'deleted');
  const toRestart = deleter(db, clock); // new process, same database
  assert.equal(toRestart({ extId: 14, name: 'D' }), 'waiting', 'die vierte Löschung in der Stunde wartet, auch nach dem Neustart');
  clock.atSec += 3_600_001;
  assert.equal(deleter(db, clock)({ extId: 15, name: 'E' }), 'deleted', 'eine Stunde später ist wieder Platz');
});

test('f3d3-7: wartende Selbstlöschungen stehen in der Liste der offenen Löschungen (art self_waiting); Gegenprobe: nach dem Nachholen ist die Liste leer', async () => {
  const { createGatewayDeletionFlow } = await import('../../layerholm/lib/gateway/gateway-deletion-flow.js');
  const db = build();
  const clock = { atSec: NOW_MS };
  const f = deleter(db, clock);
  for (let i = 0; i < DELETIONS_PER_HOUR; i += 1) f({ extId: 11 + i, name: 'ABC'[i] });
  /** Deletion flow with a fixed clock without a gateway. */
  const flow = createGatewayDeletionFlow({ db, gateway: () => null, featOn: () => true, getSettings: () => ({}), guestRemove: () => {}, nowMs: () => clock.atSec });
  assert.deepEqual(flow.list(), [], 'noch nichts wartet');
  assert.equal(f({ extId: 14, name: 'D' }), 'waiting');
  const list = flow.list();
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].user_id, list[0].kind, list[0].name, list[0].app_part], [14, 'self_waiting', 'D', true]);
  assert.match(String(list[0].since), /^\d{4}-\d\d-\d\dT/, 'Zeit als ISO-Text wie bei den anderen Einträgen');
  clock.atSec += 3_600_001;
  f.catchUp();
  assert.deepEqual(flow.list(), []);
});

// ---------- gateway l11 delete ----------
// Audit run 11, fix E1/E4: app deleter for self-deletion and expiry - really deletes (deletion list via guestRemove, log with counters),
// an expired account only if it has expired according to the app's data, self-deletion at most 3 per hour. Every claim has a counter-check.

/** App database with three guests, two of them in the gateway guest table (one expired, one not yet). */
function buildL11Delete() {
  const db = new DatabaseSync(':memory:');
  db.exec(`${APP_TABLES}
    CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, expires_at INTEGER, permanent INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users VALUES (3, 'Mia', 'guest'), (4, 'Ben', 'guest'), (5, 'Cleo', 'guest'), (1, 'Admin', 'admin');
    INSERT INTO gateway_guests VALUES (3, ${NOW_MS / 1000 - 10}, 0), (4, ${NOW_MS / 1000 + 3600}, 0), (5, ${NOW_MS / 1000 - 10}, 1);
    INSERT INTO wishes VALUES (1, 3, 'Mia', 'x', NULL, NULL), (2, 4, 'Ben', 'y', NULL, NULL);`);
  /** @type {string[]} */
  const log = [];
  /** @type {any[]} */
  const logLines = [];
  /** @type {number[]} */
  const removed = [];
  const separate = separateStub(db, guestNamesRemove);
  /** Remember and run the deletion. @param {number} id @param {string} name @returns {void} */
  const guestRemove = (id, name) => { removed.push(id); separate(id, name); };
  /** Remember the log line. @param {any} e @returns {void} */
  const logPush = (e) => { logLines.push(e); };
  const f = createGatewayGuestDeleter({ db, getSettings: () => ({}), transaction: (fn) => fn(), log: (m) => log.push(m), nowMs: () => NOW_MS,
    guestRemove, protocol: logPush });
  return { db, f, log, protocol: logLines, removedItems: removed };
}

test('E4: ein abgelaufenes Konto, das die Pforte gelöscht hat, wird in der App wie bei der Admin-Löschung entfernt, mit Protokollzeile und Zählern', () => {
  const { f, protocol: protocol, removedItems: removed, log } = buildL11Delete();
  assert.equal(f({ extId: 3, name: 'Mia', kind: 'expired', counters: { wishes: 1, files: 2, evilInput: 'x' } }), 'deleted');
  assert.deepEqual(removed, [3]);
  assert.equal(protocol.length, 1);
  assert.equal(protocol[0].kind, 'expired');
  assert.equal(protocol[0].listed, true);
  assert.deepEqual(protocol[0].gateway, { wishes: 1, files: 2 }, 'nur ganze Zahlen aus der Meldung der Pforte');
  assert.equal(protocol[0].app.account, 1);
  assert.ok(log.some((m) => /abgelaufen/.test(m)) && !JSON.stringify(protocol).includes('Mia'), 'Ereignisprotokoll ja, Name nirgends');
});

test('E4 Gegenprobe: meldet die Pforte „abgelaufen“, die App sieht aber noch Zeit (oder „dauerhaft“), bleibt alles stehen', () => {
  const { f, protocol: protocol, removedItems: removed, log, db } = buildL11Delete();
  assert.equal(f({ extId: 4, name: 'Ben', kind: 'expired' }), 'skipped', 'Ablauf liegt für die App in der Zukunft');
  assert.equal(f({ extId: 5, name: 'Cleo', kind: 'expired' }), 'skipped', 'dauerhafte Konten laufen nie ab');
  assert.equal(f({ extId: 1, name: 'Admin', kind: 'expired' }), 'skipped', 'kein Gast');
  assert.deepEqual(removed, []);
  assert.deepEqual(protocol, []);
  assert.equal(log.length, 3, 'jede Ablehnung steht im Ereignisprotokoll');
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS n FROM users').get().n), 4);
});

test('E1: Selbstlöschung geht über guestRemove (Löschliste) und steht im Löschprotokoll; höchstens 3 je Stunde, Ablauf zählt nicht dagegen', () => {
  const { f, protocol: log, removedItems: removed, db } = buildL11Delete();
  db.exec("INSERT INTO users VALUES (6, 'D', 'guest'), (7, 'E', 'guest'), (8, 'F', 'guest'), (9, 'G', 'guest')");
  assert.deepEqual([4, 6, 7, 8, 9].map((id) => f({ extId: id, name: db.prepare('SELECT name FROM users WHERE id = ?').get(id).name })),
    ['deleted', 'deleted', 'deleted', 'waiting', 'waiting']);
  assert.deepEqual(removed, [4, 6, 7]);
  assert.equal(log[0].kind, 'self');
  assert.equal(f({ extId: 3, name: 'Mia', kind: 'expired' }), 'deleted', 'ein abgelaufenes Konto wird auch nach drei Selbstlöschungen geräumt');
});

test('Zähler aus der Pforte: nur ganze Zahlen mit einfachen Namen, höchstens zehn, sonst null', () => {
  assert.equal(gatewayCounter('x'), null);
  assert.equal(gatewayCounter({ a: 'b' }), null);
  assert.deepEqual(gatewayCounter({ accounts: 1, 'böse name': 2, minus: -1, fraction: 1.5 }), { accounts: 1 });
});

/**
 * Gateway stub for the rebuild: returns the accounts of the capsule, remembers queue entries and log lines.
 * @param {number} count Number of accounts in the gateway that the app does not know
 * @returns {{ c: any, p: any, queued: number[], protocol: any[], b: any }}
 */
function rebuildWith(count) {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT); INSERT INTO users VALUES (1, 'Anna', 'guest')");
  const reserved = /** @type {number[]} */ ([]), log = /** @type {any[]} */ ([]);
  /** Queue (stub). @param {number} id @returns {void} */
  const reserve = (id) => { reserved.push(id); };
  /** Catch up (stub). @returns {Promise<number>} */
  const catchUp = async () => 0;
  /** Remember the log line. @param {any} e @returns {void} */
  const logEntry = (e) => { log.push(e); };
  /** No account in the app. @returns {boolean} */
  const appAccount = () => false;
  /** Capsule of the gateway (stub). @returns {Promise<any[]>} */
  const capsule = async () => Array.from({ length: count }, (_, i) => ({ ext_id: 900000 + i }));
  const p = { connection: { client: { capsule: capsule } } };
  return { c: { db, remove: { reserve, catchUp, logEntry }, appAccount }, p, queued: reserved, protocol: log, b: { accounts:
    {}, deviations: [] } };
}

test('a11b-3: wenige verwaiste Konten ergeben eine Sammelzeile im Protokoll, viele werden ohne Rückfrage nicht gelöscht', async () => {
  const { orphanedDelete } = await import('../../layerholm/lib/gateway/gateway-rebuild-steps.js');
  const few = rebuildWith(5);
  await orphanedDelete(few.c, few.p, new Set(), few.b);
  assert.equal(few.queued.length, 5);
  assert.deepEqual(few.protocol.map((e) => e.kind), ['orphaned'], 'eine Sammelzeile statt fünf');
  const many = rebuildWith(600);
  await orphanedDelete(many.c, many.p, new Set(), many.b);
  assert.equal(many.queued.length, 0);
  assert.equal(many.protocol.length, 0);
  assert.match(many.b.deviations.join(' '), /600 Konten/);
});

test('a11b-3: im Löschablauf schreibt ein verwaistes Konto ohne App-Teil keine Einzelzeile, ein Admin-Konto schon', async () => {
  const { createGatewayDeletionFlow } = await import('../../layerholm/lib/gateway/gateway-deletion-flow.js');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE gateway_guests (user_id INTEGER); CREATE TABLE sessions (user_id INTEGER); CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT)');
  /** Command "delete account" of the gateway (stub). @returns {Promise<{ result: object }>} */
  const remove = async () => ({ result: { accounts: 1 } });
  /** Gateway (stub). @returns {any} */
  const gateway = () => ({ connection: { commands: { purge: remove } } });
  /** Delete nothing. @returns {void} */
  const guestRemove = () => {};
  const a = createGatewayDeletionFlow({ db, gateway: gateway, featOn: () => true, getSettings: () => ({}), guestRemove });
  a.reserve(900001, { kind: 'orphaned', appPart: false });
  a.reserve(900002, { kind: 'admin_account', appPart: false });
  await a.catchUp();
  assert.deepEqual(a.protocol().map((z) => z.kind), ['admin_account']);
});

test('a11b-3: viele Zeilen der Art „verwaist“ verdrängen keine echten Nachweise aus dem Löschprotokoll', async () => {
  const { createGatewayDeletionFlow } = await import('../../layerholm/lib/gateway/gateway-deletion-flow.js');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE gateway_guests (user_id INTEGER); CREATE TABLE sessions (user_id INTEGER); CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT)');
  /** Delete nothing. @returns {void} */
  const guestRemove = () => {};
  const a = createGatewayDeletionFlow({ db, gateway: () => null, featOn: () => true, getSettings: () => ({}), guestRemove });
  a.logEntry({ kind: 'self', accountNo: 7 });
  a.logEntry({ kind: 'admin', accountNo: 8 });
  for (let i = 0; i < 700; i++) a.logEntry({ kind: 'orphaned', accountNo: 900000 + i });
  const lines = a.protocol(500);
  assert.equal(lines.filter((z) => z.kind === 'self' || z.kind === 'admin').length, 2, 'echte Nachweise bleiben');
  assert.ok(lines.filter((z) => z.kind === 'orphaned').length <= 50, 'verwaiste Zeilen sind begrenzt');
  for (let i = 0; i < 600; i++) a.logEntry({ kind: 'admin', accountNo: 1000 + i });
  assert.equal(a.protocol(500).filter((z) => z.kind === 'admin').length, 500, 'Gegenprobe: für echte Zeilen gilt weiter die Grenze von 500');
});

// ---------- gateway d2 securedelete ----------
// Audit run 11, pass 2 (bk2-c2): deleted guest data does not stay readable in free pages of the app database (secure_delete as in the gate).

/** Create a file, insert text, delete, write a checkpoint; returns whether the text is still in the file. */
function restInFile(/** @type {boolean} */ set) {
  const folder = tempDir('lh-sd-');
  const file = path.join(folder, 'x.db');
  const db = new DatabaseSync(file);
  if (set) databaseSet(db); else db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, s TEXT)');
  db.prepare('INSERT INTO t (s) VALUES (?)').run('GEHEIMER-GASTNAME-ZEBRA');
  db.exec('DELETE FROM t; PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
  const da = fs.readFileSync(file).includes('GEHEIMER-GASTNAME-ZEBRA');
  fs.rmSync(folder, { recursive: true, force: true });
  return da;
}

test('bk2-c2: nach dem Löschen steht der Text nicht mehr in der Datei (Gegenprobe: ohne die Einstellung bleibt er lesbar)', () => {
  assert.equal(restInFile(false), true, 'Gegenprobe: ohne secure_delete bleibt der Rest');
  assert.equal(restInFile(true), false);
});

// ---------- gateway d3 wal ----------
// Audit run 11, round 3, bk3-B: After a guest deletion the journal (WAL) is emptied; otherwise name and texts would still be in it.

const SECRET = 'Geheimname-Zq7-Rest';

/** Does the text occur anywhere in the file? @param {string} file @returns {boolean} */
const contains = (file) => fs.existsSync(file) && fs.readFileSync(file).includes(Buffer.from(SECRET, 'utf8'));

test('bk3-B App: nach der Löschung und kurzer Wartezeit ist das Journal leer (Gegenprobe: ohne Leeren steht der Text noch darin)', async () => {
  const d = tempDir('lh-wal-');
  const file = path.join(d, 'app.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON; CREATE TABLE wishes (id INTEGER PRIMARY KEY, name TEXT)');
  db.prepare('INSERT INTO wishes (name) VALUES (?)').run(SECRET);
  db.exec('DELETE FROM wishes');
  assert.equal(contains(`${file}-wal`), true, 'ohne Leeren steht der Text im Journal');
  const empty = createWalEmpty({ db, delayMs: 5, periodic: false });
  empty.later(); empty.later();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(contains(`${file}-wal`), false, 'nach dem Leeren nicht mehr');
  assert.equal(fs.statSync(`${file}-wal`).size, 0);
  empty.stop();
  assert.equal(walClear(db), true);
  db.close();
});

test('bk3-B Pforte: account_delete leert das Journal der Pforte', () => {
  const d = tempDir('lh-wal-');
  const file = path.join(d, 'gateway.db');
  const db = openDb(file, {});
  const now = Math.floor(Date.now() / 1000);
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', 5, ?, 'zz', 'x', 'active', ?)").run(SECRET, now);
  assert.equal(contains(`${file}-wal`), true, 'der Text steht im Journal');
  const b = createCommands({ db, nowSec: () => now, filesFolder: null });
  b.runCommand({ command_id: 'a'.repeat(32), kind: 'account_delete', ext_id: 5 });
  assert.equal(contains(`${file}-wal`), false, 'nach dem Löschen nicht mehr');
  db.close();
});

// ---------- gateway d3 rebuild ----------
// Audit run 11, round 3, f3d3-3 (second part): The rebuild reconciles the list of gateway guests (gateway_guests) with the capsules, adds missing rows
// and reports deviations instead of leaving them silent.

/**
 * Database and context: guests 1 to 3 in the app; row in gateway_guests only for guest 2 (state: blocked).
 * @returns {{ c: any, p: any, b: any, db: DatabaseSync }}
 */
function buildD3Rebuild() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT); CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT NOT NULL DEFAULT 'invited', invitation_until INTEGER NOT NULL, expires_at INTEGER,
      permanent INTEGER NOT NULL DEFAULT 0, account_id TEXT, account_created_at TEXT NOT NULL);
    INSERT INTO users VALUES (1, 'A', 'guest'), (2, 'B', 'guest'), (3, 'C', 'guest');
    INSERT INTO gateway_guests (user_id, status, invitation_until, expires_at, account_created_at) VALUES (2, 'blocked', 0, 1900000000, '2026-12-01');`);
  const capsules = { k1: { status: 'active', expires_at: 1900000000, permanent: 0 }, k2: { status: 'active', expires_at: 1900000000, permanent: 0 },
    k3: { status: 'active', expires_at: null, permanent: 1 } };
  const p = { connection: { accounts: () => [{ account_id: 'k1', ext_id: 1, name: 'A' }, { account_id: 'k2', ext_id: 2, name: 'B' }, { account_id: 'k3', ext_id: 3, name: 'C' }],
    capsuleFor: (/** @type {string} */ id) => /** @type {any} */ (capsules)[id] } };
  const c = { db, nowMs: () => 1_800_000_000_000, appAccount: (/** @type {number} */ id) => !!db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'guest'").get(id) };
  return { c, p, b: { accounts: { entries_added: 0 }, deviations: [] }, db };
}

// Deviations of the gateway are compared and set from its live state: tests/unit/gateway-state-check.test.mjs.
test('f3d3-3: fehlende Zeilen werden aus der Kapsel nachgetragen', () => {
  const { c, p, b, db } = buildD3Rebuild();
  guestsSync(c, p, new Set(), b);
  assert.equal(b.accounts.entries_added, 2, 'Gast 1 und 3 bekamen eine Zeile');
  const z = db.prepare('SELECT user_id, status, permanent FROM gateway_guests ORDER BY user_id').all().map((r) => [r.user_id, r.status, r.permanent]);
  assert.deepEqual(z, [[1, 'active', 0], [2, 'blocked', 0], [3, 'active', 1]]);
  assert.equal(b.deviations.length, 0, 'die Kapsel wird nicht mehr verglichen (sie ist alt)');
});

test('f3d3-3 Gegenprobe: gelöschte Gäste werden übersprungen', () => {
  const fresh = buildD3Rebuild();
  guestsSync(fresh.c, fresh.p, new Set([1]), fresh.b);
  assert.equal(fresh.b.accounts.entries_added, 1, 'Gast 1 steht auf der Löschliste: keine neue Zeile');
});
