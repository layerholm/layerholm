// Rebuild and migration of the gateway database

import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createRebuild } from '../../layerholm/gateway/lib/rebuild.js';
import { createSessions } from '../../layerholm/gateway/lib/sessions.js';
import { hashPassword } from '../../layerholm/gateway/lib/password-hash.js';
import { shortenBytes, pieces, wishPayloadsFor } from '../../layerholm/lib/gateway/gateway-rebuild-data.js';
import { createGatewayCollector } from '../../layerholm/lib/gateway/gateway-client.js';
import { DatabaseSync } from 'node:sqlite';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { accountMessage } from '../../layerholm/lib/gateway/gateway-guests.js';
import { createGatewayDeletionFlow } from '../../layerholm/lib/gateway/gateway-deletion-flow.js';
import { invitationsNewCreate, orphanedDelete, deletedDelete } from '../../layerholm/lib/gateway/gateway-rebuild-steps.js';
import { toPassFrom } from '../../layerholm/lib/gateway/gateway-start.js';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { countBytes } from '../../layerholm/gateway/lib/files-quota.js';
import { tempDir } from '../../tools/temp-run.mjs';

// ---------- gateway m6 migration ----------
// Guest gateway M6, gateway side of the migration (gateway/lib/rebuild.js): strict check of the accounts and wishes taken over, double call without effect,
// name collision, end of the sessions on a changed password, guest operation off (command operation_set). With counter-checks.

const T0 = 1_800_000_000;
const REF = 'abcdefghijkl';
const HASH = hashPassword('Lila-Pinguin-Tanzt-77!');
const HASH_NEW = hashPassword('Ganz-Neues-Kennwort-5#');

/** Database, migration with a fixed "now" and session management. */
function layout() {
  const db = openDb(':memory:');
  return { db, rebuild: createRebuild({ db, nowSec: () => T0 }), sessions: createSessions({ db, nowSec: () => T0 }) };
}
/** A valid account of the app; fields can be overridden. @param {Record<string, any>} [more] */
const account = (more = {}) => ({ ext_id: 7, name: 'Anna', pass_hash: HASH, password_strong: 1, totp_secret: null, totp_last: null,
  recovery_hashes: [], status: 'active', expires_at: null, permanent: 1, ...more });
/** A valid wish of the app. @param {Record<string, any>} [more] */
const wish = (more = {}) => ({ app_id: 3, ref: REF, ext_id: 7, title: 'Vogelhaus', link: null, colors: [], material: 'PLA', quantity: 2, note: 'für Oma', purpose: null,
  wanted_by: null, state: 'received', parts_done: 0, parts_total: 0, created_at: T0 - 100,
  messages: [{ sender: 'workshop', text: 'Welche Höhe?', created_at: T0 - 50, app_msg_id: 11 },
    { sender: 'guest', text: 'Zwölf', created_at: T0 - 40, app_msg_id: null }], ...more });

test('Konto: wird angelegt, der zweite Aufruf ändert nichts (vorhanden), nichts doppelt', () => {
  const { db, rebuild: migration } = layout();
  assert.deepEqual(migration.rebuildAccounts({ accounts: [account()] }), { created: 1, present: 0, rejected: [] });
  assert.deepEqual(migration.rebuildAccounts({ accounts: [account()] }), { created: 0, present: 1, rejected: [] });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()?.n, 1);
  assert.equal(db.prepare("SELECT permanent AS d FROM accounts WHERE ext_id = 7").get()?.d, 1);
});

test('Konto: Gegenprobe – ungültige Felder werden einzeln abgelehnt, die übrigen laufen durch', () => {
  const { db, rebuild: migration } = layout();
  const r = migration.rebuildAccounts({ accounts: [account({ pass_hash: 'plaintext' }), account({ ext_id: 8, name: 'Bob' }), account({ ext_id: 9, name: 'Cä\u0000ra' }),
    account({ ext_id: 10, name: 'Dora', status: 'gone' }), account({ ext_id: 11, name: 'Eva', totp_secret: 'kein base32!' }), account({ ext_id: 12, name: 'Fritz', extra: 1 })] });
  assert.equal(r.created, 1);
  assert.equal(r.rejected.length, 5);
  assert.deepEqual(db.prepare('SELECT name FROM accounts').all().map((z) => z.name), ['Bob']);
});

test('Konto: gleicher Name in anderem Konto wird abgelehnt (auch in anderer Schreibweise), das erste bleibt', () => {
  const { db, rebuild: migration } = layout();
  migration.rebuildAccounts({ accounts: [account()] });
  const r = migration.rebuildAccounts({ accounts: [account({ ext_id: 8, name: 'ANNA' })] });
  assert.equal(r.created, 0);
  assert.equal(r.rejected.length, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()?.n, 1);
});

test('Körper: Gegenprobe – falsche Form, leere oder zu lange Liste: Fehler 400', () => {
  const { rebuild: migration } = layout();
  for (const body of [null, [], {}, { accounts: [] }, { accounts: 'x' }, { accounts: [account()], more: 1 }, { accounts: Array.from({ length: 101 }, (_, i) => account({ ext_id: i +
    1 })) }]) {
    assert.throws(() => migration.rebuildAccounts(body), (e) => e.status === 400);
  }
  assert.throws(() => migration.wishes({ wishes: Array.from({ length: 21 }, () => wish()) }), (e) => e.status === 400);
});

test('Wunsch: wird mit Verlauf angelegt, zweiter Aufruf ändert nichts, Nachrichten stehen einmal da', () => {
  const { db, rebuild: migration } = layout();
  migration.rebuildAccounts({ accounts: [account()] });
  const r = migration.wishes({ wishes: [wish()] });
  assert.equal(r.created, 1);
  assert.equal(r.result[0].ref, REF);
  const z = migration.wishes({ wishes: [wish()] });
  assert.equal(z.created, 0);
  assert.equal(z.present, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get()?.n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get()?.n, 2);
  assert.equal(db.prepare("SELECT app_msg_id AS a FROM messages WHERE sender = 'workshop'").get()?.a, 11);
});

test('Wunsch: Gegenprobe – ohne Konto, mit fremder Nummer oder ungültigen Feldern abgelehnt', () => {
  const { db, rebuild: migration } = layout();
  assert.equal(migration.wishes({ wishes: [wish()] }).rejected.length, 1, 'ohne Konto');
  migration.rebuildAccounts({ accounts: [account(), account({ ext_id: 8, name: 'Bob' })] });
  migration.wishes({ wishes: [wish()] });
  assert.equal(migration.wishes({ wishes: [wish({ ext_id: 8 })] }).rejected.length, 1, 'Nummer gehört einem anderen Konto');
  const bad = migration.wishes({ wishes: [wish({ ref: 'zu kurz' }), wish({ app_id: 4, ref: 'bcdefghijklm', state: 'wild' }),
    wish({ app_id: 5, ref: 'cdefghijklmn', title: '' }),
    wish({ app_id: 6, ref: 'defghijklmno', quantity: 9999 })] });
  assert.equal(bad.rejected.length, 4);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wishes').get()?.n, 1);
});

// ---------- gateway m6 rework ----------
// Guest gateway M6, fixes: batch splitting by count and bytes, truncating by bytes, waiting for the running collection pass.

test('Pakete: höchstens so viele Einträge wie die Pforte annimmt, auch wenn jeder klein ist', () => {
  const list = Array.from({ length: 150 }, (_, i) => ({ i }));
  const packages = pieces(list, 20);
  assert.equal(packages.length, 8);
  assert.ok(packages.every((p) => p.length <= 20));
  assert.equal(packages.flat().length, 150);
});

test('Pakete: weiter auch nach Bytes geteilt, ein einzelner großer Eintrag bekommt ein eigenes Paket', () => {
  const large = { text: 'x'.repeat(500) };
  const packages = pieces([large, large, large, large], 100, 1100);
  assert.deepEqual(packages.map((p) => p.length), [2, 2]);
  assert.deepEqual(pieces([large], 100, 10).map((p) => p.length), [1]);
});

test('Kürzen nach Bytes: nie mehr Bytes als erlaubt, kein zerrissenes Zeichen, Anführungszeichen zählen wie im JSON', () => {
  const k = shortenBytes('äöü😀'.repeat(400), 1000);
  assert.ok(Buffer.byteLength(JSON.stringify(k)) - 2 <= 1000);
  assert.ok(!k.includes('\uFFFD'));
  const q = shortenBytes('"'.repeat(800), 1000);
  assert.ok(Buffer.byteLength(JSON.stringify(q)) - 2 <= 1000, 'Anführungszeichen werden im JSON zu zwei Bytes');
  assert.equal(shortenBytes('short', 1000), 'short');
});

/**
 * Gateway mock client: the first fetch hangs until 'frei()' releases it.
 * @returns {{ client: any, handleEvent: () => Promise<void>, callLog: () => number, release: () => void }}
 */
function fake() {
  let n = 0;
  /** @type {() => void} */
  let solve = () => undefined;
  const client = {
    /** Event page of the gateway (empty). */
    async events() {
      n += 1;
      if (n === 1) await new Promise((r) => { solve = /** @type {() => void} */ (r); });
      return { events: [], until_seq: 0, open: 0 };
    },
    /** Acknowledgement. */
    async receipt() { return undefined; },
  };
  /** Processing of the events (does nothing). @returns {Promise<void>} */
  const handleEvent = async () => undefined;
  /** Number of fetches so far. @returns {number} */
  const callLog = () => n;
  /** Releases the hanging first fetch. @returns {void} */
  const free = () => solve();
  return { client, handleEvent, callLog, release: free };
}

test('Abholer: der Takt kehrt sofort zurück, der Neuaufbau wartet den laufenden Durchgang ab und holt dann selbst', async () => {
  const s = fake();
  const collector = createGatewayCollector({ client: s.client, handleEvent: /** @type {any} */ (s.handleEvent) });
  const tick = collector.once();
  assert.equal(await collector.once(), 0, 'läuft schon einer: sofort 0');
  const way = collector.once({ wait: true });
  assert.equal(s.callLog(), 1, 'noch wird gewartet');
  s.release();
  await tick;
  await way;
  assert.equal(s.callLog(), 2, 'danach holt der Rückweg selbst noch einmal');
});

// ---------- gateway m7 review ----------
// Guest gateway M7, fixes from the review: deletion list when queuing, rebuild (orphaned accounts, deadline, invitation key),
// follow-up processing after collecting, data export without foreign addresses and with an open invitation, message "account deleted in the gateway".
// Every claim has a counter-check in the same test.

const DAY_MS = 86_400_000;
const HASH_M7_REVIEW = `scrypt$${'a'.repeat(32)}$${'b'.repeat(64)}`;

test('Auskunft: Fehlversuche nur als Zahl, ohne fremde Adressen (Gegenprobe: eigene Anmeldung bleibt mit Adresse)', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES ('0123456789abcdef', 7, 'Anna', 'anna', ?, ?)").run(HASH_M7_REVIEW, T0);
  const ins = db.prepare('INSERT INTO ip_log (time, kind, address, ext_id) VALUES (?, ?, ?, 7)');
  ins.run(T0, 'login_ok', '203.0.113.1');
  ins.run(T0, 'login_failed', '198.51.100.9');
  ins.run(T0, 'throttle_hit', '198.51.100.9');
  const a = createInfo({ db }).forAccount('ext-7');
  const text = JSON.stringify(a);
  assert.ok(!text.includes('198.51.100.9'), 'Adresse eines Dritten steht nicht in der Auskunft');
  assert.equal(a.failed_attempts_counted, 2);
  assert.ok(text.includes('203.0.113.1'), 'die eigene Anmeldung bleibt mit Adresse');
});

test('Auskunft: eingeladen, aber noch kein Konto → die Einladung wird genannt, ohne Schlüssel (Gegenprobe: ohne Einladung 404)', () => {
  const db = openDb(':memory:');
  const info = createInfo({ db });
  assert.throws(() => info.forAccount('ext-9'), { status: 404 });
  db.prepare('INSERT INTO invitations (token_hash, name, ext_id, valid_until, active, permanent) VALUES (?, ?, 9, ?, 1, 0)').run('f'.repeat(64), 'Berta', T0 + 100);
  const a = info.forAccount('ext-9');
  assert.equal(a.account, null);
  assert.equal(a.invitations[0].name, 'Berta');
  assert.ok(!JSON.stringify(a).includes('f'.repeat(64)), 'der Einladungs-Schlüssel steht nicht drin');
});

test('Löschablauf: mit App-Teil steht der Gast sofort auf der Löschliste, einmal (Gegenprobe: ohne App-Teil nicht)', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT DEFAULT 'active'); CREATE TABLE sessions (user_id INTEGER)");
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, blocked_at TEXT)');
  db.prepare("INSERT INTO users (id, name, role) VALUES (3, 'Carl', 'guest')").run();
  const noted = [];
  /** The app data stay out of it. */
  const guestRemove = () => {};
  /** Remembers the calls of the deletion list. @param {number} id @param {string} name @returns {void} */
  const listRemember = (id, name) => { noted.push([id, name]); };
  const flow = createGatewayDeletionFlow({ db, gateway: () => null, featOn: () => true, getSettings: () => ({}), guestRemove, rememberList: listRemember });
  flow.reserve(4, { kind: 'admin_account', appPart: false });
  assert.deepEqual(noted, [], 'ohne App-Teil schreibt der Ablauf nichts');
  flow.reserve(3);
  flow.reserve(3);
  assert.deepEqual(noted, [[3, 'Carl']], 'mit App-Teil genau einmal');
});

test('Nach dem Abholen läuft jeder Schritt, auch wenn ein Wunsch scheitert; der Fehler kommt danach (Gegenprobe: Reihenfolge der Schritte)', async () => {
  const run = [];
  /** Wish that fails. @returns {Promise<void>} */
  const wishFails = async () => { run.push('wishes'); throw new Error('Wunsch geht nicht'); };
  /** Files without finding. @returns {Promise<number>} */
  const filesDone = async () => { run.push('files'); return 0; };
  /** Deletion queue. @returns {Promise<void>} */
  const remove = async () => { run.push('delete'); };
  const toPass = toPassFrom({ afterPass: wishFails }, { afterPass: filesDone }, remove);
  await assert.rejects(() => /** @type {() => Promise<void>} */ (toPass)(), /Wunsch geht nicht/);
  assert.deepEqual(run, ['wishes', 'files', 'delete']);
});

test('Neuaufbau: Wünsche, die die Pforte nach ihrer Löschfrist entfernt hätte, kommen nicht zurück (Gegenprobe: 30 Tage Vorgabe nimmt sie mit)', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE wishes (id INTEGER PRIMARY KEY, status TEXT, updated_at TEXT)');
  db.prepare("INSERT INTO wishes (id, status, updated_at) VALUES (1, 'collected', ?)").run(new Date(T0 * 1000 - 20 * DAY_MS).toISOString());
  const short = wishPayloadsFor(db, [1], T0 * 1000, 10);
  assert.equal(short.skipped, 1);
  assert.equal(short.list.length, 0);
  assert.throws(() => wishPayloadsFor(db, [1], T0 * 1000), 'mit 30 Tagen wird der Wunsch gebaut (hier scheitert der Bau an der Attrappe)');
});

test('Neuaufbau: Einladung nur mit gemerktem Schlüssel (Gegenprobe: ohne Schlüssel kein Link)', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)');
  db.exec('CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT, invitation_until INTEGER, expires_at INTEGER, permanent INTEGER,'
    + ' token_hash TEXT, account_days INTEGER)');
  for (const [id, name] of [[1, 'Mit'], [2, 'Ohne']]) db.prepare('INSERT INTO users VALUES (?, ?)').run(id, name);
  db.prepare("INSERT INTO gateway_guests VALUES (1, 'invited', ?, NULL, 0, 'hash-one', NULL)").run(T0 + 1000);
  db.prepare("INSERT INTO gateway_guests VALUES (2, 'invited', ?, NULL, 0, NULL, NULL)").run(T0 + 1000);
  const sent = [];
  /** Remembers the key of the returned invitation. @param {any} x @returns {Promise<void>} */
  const invitationWithHash = async (x) => { sent.push(x.tokenHash); };
  const p = { connection: { commands: { invitationWithHash } } };
  const b = { invitations: { restored: 0, without_link: 0 }, deviations: [] };
  await invitationsNewCreate(/** @type {any} */ ({ db, nowMs: () => T0 * 1000 }), p, b);
  assert.deepEqual(sent, ['hash-one']);
  assert.equal(b.invitations.without_link, 1);
});

/**
 * Context and gateway for orphanedDelete.
 * @param {number[]} appGuests Numbers of the guests in the app
 * @param {number[]} inGateway Numbers of the accounts in the gateway
 * @returns {{ c: any, p: any, b: any, deleted: number[] }}
 */
function orphanedLayout(appGuests, inGateway) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT)');
  for (const id of appGuests) db.prepare("INSERT INTO users VALUES (?, 'guest')").run(id);
  const deleted = [];
  /** Remembers the number. @param {number} id @returns {void} */
  const reserve = (id) => { deleted.push(id); };
  /** Log of the stub, accepts nothing. @returns {void} */
  const logEntry = () => {};
  /** Reports how many are queued. @returns {Promise<number>} */
  const catchUp = async () => deleted.length;
  /** Does the app have a guest with this number? @param {number} id @returns {boolean} */
  const appAccount = (id) => appGuests.includes(id);
  /** Capsules of the gateway. @returns {Promise<Array<{ ext_id: number }>>} */
  const capsule = async () => inGateway.map((ext_id) => ({ ext_id }));
  const c = { db, remove: { reserve, catchUp, logEntry }, appAccount };
  const p = { connection: { client: { capsule } } };
  return { c, p, b: { accounts: {}, deviations: [] }, deleted };
}

test('Neuaufbau: Konten der Pforte ohne Gast in der App werden gelöscht (Gegenprobe: Gäste mit App-Konto bleiben)', async () => {
  const { c, p, b, deleted } = orphanedLayout([5], [5, 6, 7]);
  await orphanedDelete(c, p, new Set([7]), b);
  assert.deepEqual(deleted, [6], 'nur 6: 5 hat ein App-Konto, 7 wird schon behandelt');
  assert.equal(b.accounts.orphans_deleted, 1);
});

test('Neuaufbau: eine App ganz ohne Gast (frisch installiert) löscht nichts, sie meldet nur (Gegenprobe: mit einem Gast wird gelöscht)', async () => {
  const empty = orphanedLayout([], [6, 7]);
  await orphanedDelete(empty.c, empty.p, new Set(), empty.b);
  assert.deepEqual(empty.deleted, []);
  assert.equal(empty.b.deviations.length, 1);
  const full = orphanedLayout([1], [6, 7]);
  await orphanedDelete(full.c, full.p, new Set(), full.b);
  assert.deepEqual(full.deleted, [6, 7]);
});

// ---------- gateway l11r gaps ----------
// Run 11, gaps in test coverage: m11-x1 (config switch), m11-x4 (deletedDelete), m11-x6 (countBytes in a race).

/**
 * Counted bytes of an account (sum of the rows).
 * @param {any} db
 * @param {string} account
 * @returns {number}
 */
function bytesToday(db, account) {
  return Number(db.prepare("SELECT COALESCE(SUM(value), 0) AS n FROM quota WHERE key = ?").get(account).n);
}

/** New empty folder. @returns {string} */
function folder() { return tempDir('l11r-gap-'); }

test('m11-x1: GATEWAY_EVENT_PAGE und GATEWAY_FILE_APP_SILENT_HOURS wirken, mit Grenzen', () => {
  const d = folder();
  const k = loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_EVENT_PAGE: '25', GATEWAY_FILE_APP_SILENT_HOURS: '3' });
  assert.equal(k.eventPage, 25);
  assert.equal(k.appSilentSec, 3 * 3600);
  assert.throws(() => loadConfig({ GATEWAY_DATA_DIR: d, GATEWAY_EVENT_PAGE: '0' }), 'Gegenprobe: 0 liegt unter der Grenze');
  assert.ok(loadConfig({ GATEWAY_DATA_DIR: d }).eventPage > 0, 'ohne Angabe gilt die Vorgabe');
});

test('m11-x6: zwei Verbindungen zählen Bytes im Wechsel auf dieselbe Zeile, nichts geht verloren', () => {
  const file = path.join(folder(), 'k.db');
  const a = new DatabaseSync(file), b = new DatabaseSync(file);
  a.exec('PRAGMA journal_mode=WAL; CREATE TABLE quota (kind TEXT, key TEXT, day TEXT, value INTEGER, PRIMARY KEY (kind, key, day))');
  b.exec('PRAGMA busy_timeout=2000');
  const now = 1_800_000_000;
  for (let i = 0; i < 50; i += 1) { countBytes(a, 'k1', 100, now); countBytes(b, 'k1', 7, now); }
  assert.equal(bytesToday(a, 'k1'), 50 * 107);
  assert.equal(bytesToday(b, 'k1'), 50 * 107, 'beide Verbindungen sehen dieselbe Summe');
  assert.equal(bytesToday(a, 'k2'), 0, 'Gegenprobe: ein anderes Konto zählt für sich');
  a.close(); b.close();
});

test('m11-x4: deletedDelete löscht nur gelöschte Gäste, die die Pforte noch kennt, und berichtet die Zahl', async () => {
  const reserved = /** @type {number[]} */ ([]);
  /** Reserve a deletion. @param {number} id @returns {void} */
  function reserve(id) { reserved.push(id); }
  /** Run what was queued. @returns {Promise<number>} */
  async function catchUp() { return reserved.length; }
  /** Accounts of the gateway (stub). @returns {Promise<{ ext_id: number }[]>} */
  async function capsule() { return [{ ext_id: 3 }, { ext_id: 4 }, { ext_id: 5 }]; }
  const remove = { reserve, catchUp };
  const p = /** @type {any} */ ({ connection: { client: { capsule } } });
  const b = /** @type {any} */ ({ accounts: {} });
  await deletedDelete(/** @type {any} */ ({ remove }), p, new Set([4, 5, 6]), b);
  assert.deepEqual(reserved, [4, 5], 'nur 4 und 5: 6 kennt die Pforte nicht, 3 ist nicht gelöscht');
  assert.equal(b.accounts.deleted_in_gateway, 2);
  assert.equal(b.accounts.deletions_caught_up, 2);
  const empty = /** @type {any} */ ({ accounts: {} });
  await deletedDelete(/** @type {any} */ ({ remove }), p, new Set(), empty);
  assert.deepEqual(empty.accounts, {}, 'Gegenprobe: nichts gelöscht, nichts gemeldet');
});
