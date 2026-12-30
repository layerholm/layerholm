// The comparison of the gateway with the list of the app (lib/gateway/gateway-state-check.js, gateway-state-compare.js, gateway/lib/state-view.js).
// The whole way with real app and real gateway: tests/gateway-state-check-test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { checkEvery, createStateCheck, createTurns, CHECK_EVERY_MS } from '../../layerholm/lib/gateway/gateway-state-check.js';
import { accountDiff, looserAccess, staleInvitation, stateOut } from '../../layerholm/lib/gateway/gateway-state-compare.js';
import { createGatewayRebuild } from '../../layerholm/lib/gateway/gateway-rebuild.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { tempDir } from '../../tools/temp-run.mjs';
import path from 'node:path';

const HASH = 'a'.repeat(64), OTHER = 'b'.repeat(64);
/** A guest row of the app. */
const row = (fields) => ({ user_id: 1, status: 'active', expires_at: 2_000_000_000, permanent: 0, token_hash: HASH, invitation_until: 2_000_000_000, ...fields });
/** An account line of the gateway. */
const account = (fields) => ({ ext_id: 1, status: 'active', expires_at: 2_000_000_000, permanent: 0, ...fields });

test('Abgleich: nur Lockereres wird ein Befehl, Strengeres wird nur genannt', () => {
  assert.deepEqual(accountDiff(row({}), account({})), { looser: [], stricter: [] });
  assert.deepEqual(accountDiff(row({ status: 'blocked' }), account({})).looser, [{ kind: 'block' }]);
  assert.deepEqual(accountDiff(row({}), account({ permanent: 1, expires_at: null })).looser, [{ kind: 'limit' }, { kind: 'term', until: 2_000_000_000 }]);
  assert.deepEqual(accountDiff(row({}), account({ expires_at: 2_100_000_000 })).looser, [{ kind: 'term', until: 2_000_000_000 }]);
  assert.deepEqual(accountDiff(row({}), account({ status: 'blocked' })), { looser: [], stricter: ['dort gesperrt'] });
  assert.deepEqual(accountDiff(row({}), account({ expires_at: 1_900_000_000 })), { looser: [], stricter: ['mit kürzerer Frist'] });
  assert.deepEqual(accountDiff(row({ permanent: 1, expires_at: null }), account({})), { looser: [], stricter: ['dort befristet'] });
});

test('Abgleich: alte Einladungen und ein lockerer Zugang von außen', () => {
  assert.equal(staleInvitation(row({ status: 'invited' }), { token_hash: HASH }, 1000), false);
  assert.equal(staleInvitation(row({ status: 'invited' }), { token_hash: OTHER }, 1000), true);
  assert.equal(staleInvitation(row({ status: 'invited', invitation_until: 10 }), { token_hash: HASH }, 1000), true);
  assert.equal(staleInvitation(row({ status: 'blocked' }), { token_hash: HASH }, 1000), true);
  assert.equal(staleInvitation(row({ status: 'deleting' }), { token_hash: OTHER }, 1000), false, 'die Löschung läuft ihren eigenen Weg');
  assert.equal(looserAccess('off', { from_outside: true, protection: 'two_factor' }), true);
  assert.equal(looserAccess('two_factor', { from_outside: false, protection: 'two_factor' }), false, 'strenger bleibt');
  assert.equal(looserAccess(null, { from_outside: true, protection: 'none' }), false, 'nie gewählt: die Pforte behält ihre Einstellung');
});

test('Abgleich: die Antwort der Pforte wird geprüft; eine ältere Pforte liefert nur die Konten', () => {
  const state = stateOut({ accounts: [account({ pass_hash: 'x' }), account({ ext_id: 'x' }), account({ status: 'gone' })], reset_links: [{ ext_id: 1, token_hash: 'short' }] });
  assert.equal(state.accounts.length, 1);
  assert.deepEqual([state.invitations, state.resetLinks, state.access], [[], [], null]);
  assert.equal(stateOut(null).accounts.length, 0);
});

/** App database with the guests of the list. @param {Array<Record<string, any>>} guests */
function appDb(guests) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE gateway_guests (user_id INTEGER PRIMARY KEY, status TEXT, invitation_until INTEGER, expires_at INTEGER, permanent INTEGER, token_hash TEXT);
    CREATE TABLE gateway_block_pending (user_id INTEGER); CREATE TABLE gateway_deletion (ext_id INTEGER); CREATE TABLE gateway_delete_pending (user_id INTEGER)`);
  const add = db.prepare('INSERT INTO gateway_guests VALUES (?, ?, ?, ?, ?, ?)');
  for (const g of guests) add.run(g.user_id, g.status, g.invitation_until, g.expires_at, g.permanent, g.token_hash);
  return db;
}

/** A comparison over a made-up gateway. answer: what the gateway says; calls collects every command. */
function setup(guests, answer, { deleted = [], on = true } = {}) {
  const calls = [], log = [];
  /** A command of the made-up gateway that notes its call. */
  const command = (name) => async (...args) => { calls.push([name, ...args]); return { result: {} }; };
  const gateway = { errors: 0, state: answer };
  /** The state query of the made-up gateway. */
  const accountState = async () => { calls.push(['read']); return gateway.state; };
  const connection = { client: { accountState, runCommand: command('run') },
    commands: { block: command('block'), permanent: command('permanent'), extend: command('extend'), blockInvitation: command('invitation'),
      accessResetRevoke: command('reset'), sessionsEnd: command('sessions') } };
  const db = appDb(guests);
  const check = createStateCheck({ db, gateway: () => ({ connection, status: () => ({ errors: gateway.errors }) }), featOn: () => on, getSettings: () => ({}),
    deleteList: { guestIds: () => deleted }, remove: { reserve: (id) => calls.push(['reserve', id]), catchUp: async () => 0 }, turn: createTurns(),
    log: (m) => log.push(m), everyMs: 3_600_000 });
  /** Every command the gateway got. */
  const commands = () => calls.filter((c) => c[0] !== 'read');
  /** How often the state was read. */
  const reads = () => calls.filter((c) => c[0] === 'read').length;
  return { db, check, gateway, log, commands, reads };
}

test('Abgleich: ohne Abweichung geht kein Befehl hinaus, unbekannte Konten bleiben', async () => {
  const s = setup([row({})], { accounts: [account({}), account({ ext_id: 7 }), account({ ext_id: 8, status: 'blocked' })], invitations: [{ ext_id: 7, token_hash: OTHER }],
    reset_links: [{ ext_id: 7, token_hash: OTHER }] });
  await s.check.tick();
  assert.deepEqual(s.commands(), []);
  assert.deepEqual(s.log, []);
});

test('Abgleich: eine Abweichung wird gesperrt, der Bericht und das Protokoll nennen die Nummer', async () => {
  const s = setup([row({ status: 'blocked' })], { accounts: [account({})] });
  const report = { deviations: [] };
  await s.check.run(report);
  assert.deepEqual(s.commands(), [['block', 1], ['sessions', 1]]); // a lifted block means the gateway was put back: signed out there
  assert.match(report.deviations[0], /^Konto Nr\. 1: Im Gast-Zugang war es noch freigegeben/);
  assert.match(s.log[0], /^Gast-Zugang: Konto 1: /);
});

test('Abgleich: wartende Sperren und Löschungen bleiben unberührt, Gelöschtes geht in die Löschliste', async () => {
  const s = setup([row({ status: 'blocked' }), row({ user_id: 2, status: 'blocked' })], { accounts: [account({}), account({ ext_id: 2 }), account({ ext_id: 3 })] },
    { deleted: [3] });
  s.db.prepare('INSERT INTO gateway_block_pending VALUES (1)').run();
  s.db.prepare('INSERT INTO gateway_deletion VALUES (2)').run();
  await s.check.tick();
  assert.deepEqual(s.commands(), [['reserve', 3]]);
});

test('Abgleich: läuft nach dem Start, auf Verlangen und nach einem Ausfall, sonst erst zum Takt; ausgeschaltet gar nicht', async () => {
  const s = setup([row({})], { accounts: [] });
  await s.check.tick();
  await s.check.tick();
  assert.equal(s.reads(), 1);
  s.check.due();
  await s.check.tick();
  s.gateway.errors = 1;
  await s.check.tick();
  await s.check.tick();
  assert.equal(s.reads(), 3);
  const off = setup([row({ status: 'blocked' })], { accounts: [account({})] }, { on: false });
  await off.check.tick();
  assert.equal(off.reads(), 0);
});

test('Abgleich: scheitert er, steht es einmal im Protokoll und der nächste Takt versucht es wieder', async () => {
  const s = setup([row({})], null);
  /** An answer that fails when it is read. */
  const broken = () => { throw new Error('no answer'); };
  s.gateway.state = Object.defineProperty({}, 'accounts', { get: broken });
  await s.check.tick();
  await s.check.tick();
  assert.equal(s.reads(), 2);
  assert.equal(s.log.length, 1);
  assert.match(s.log[0], /ging nicht durch \(no answer\)/);
});

test('Abgleich und Änderungen an Gästen laufen nacheinander', async () => {
  const turn = createTurns(), order = [];
  /** A change that takes a while. */
  const slow = turn(async () => { await new Promise((r) => setTimeout(r, 20)); order.push('slow one'); });
  /** A change that fails. */
  const failing = turn(() => { throw new Error('x'); });
  /** The change asked for last. */
  const last = turn(() => { order.push('last one'); });
  await assert.rejects(failing);
  await Promise.all([slow, last]);
  assert.deepEqual(order, ['slow one', 'last one']);
  assert.equal(checkEvery({}), CHECK_EVERY_MS);
  assert.equal(checkEvery({ GATEWAY_CHECK_MS: '500' }), 500);
  assert.equal(checkEvery({ GATEWAY_CHECK_MS: '5' }), CHECK_EVERY_MS);
});

/** An app database with the tables a rebuild without any guest reads. */
function rebuildDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT);
    CREATE TABLE gateway_guests (user_id INTEGER, status TEXT, invitation_until INTEGER, expires_at INTEGER, permanent INTEGER, account_days INTEGER, token_hash TEXT);
    CREATE TABLE wishes (id INTEGER, user_id INTEGER, gateway_ref TEXT, entered_by_workshop INTEGER);
    CREATE TABLE gateway_wish_ref (wish_id INTEGER);`);
  return db;
}

test('Neuaufbau: der Vergleich läuft am Ende mit dem Bericht, in der Reihe der Änderungen', async () => {
  let compared = 0;
  /** Nothing to do. */
  const nothing = async () => {};
  /** An empty list. */
  const none = () => [];
  /** The comparison writes into the report of the rebuild. @param {{ deviations: string[] }} report */
  const run = async (report) => {
    compared += 1;
    report.deviations.push('Konto Nr. 1: verglichen');
  };
  const gateway = { connection: { client: { events: nothing, capsule: nothing }, commands: {}, accounts: none }, status: none, collector: { once: nothing } };
  /** The running gateway. */
  const running = () => gateway;
  /** Feature on. */
  const on = () => true;
  const rebuild = createGatewayRebuild({ db: rebuildDb(), dataDir: tempDir('lh-state-rebuild-'), featOn: on, getSettings: none, gateway: running,
    wishes: { reconcile: nothing, afterPass: nothing }, deleteList: { guestIds: none }, turn: createTurns(), check: { run } });
  const report = await rebuild.run();
  assert.equal(compared, 1);
  assert.deepEqual(report.deviations, ['Konto Nr. 1: verglichen']);
});

test('Pforte: die Abfrage des Stands enthält keine Geheimnisse und keine Namen', () => {
  const db = openDb(path.join(tempDir('lh-state-view-'), 'gateway.db'), {});
  const now = Math.floor(Date.now() / 1000);
  db.prepare("INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, status, created_at) VALUES ('k1', 5, 'Geheimname', 'gn', 'hash', 'active', ?)").run(now);
  const commands = createCommands({ db, nowSec: () => now, filesFolder: null });
  const answer = commands.capsule(new URL('http://x/sync/accounts-capsule?view=state'));
  assert.deepEqual(Object.keys(answer.accounts[0]), ['account_id', 'ext_id', 'status', 'expires_at', 'permanent']);
  assert.doesNotMatch(JSON.stringify(answer), /Geheimname|hash/);
  assert.equal(stateOut(answer).accounts.length, 1);
  assert.ok(commands.capsule(new URL('http://x/sync/accounts-capsule')).accounts[0].pass_hash, 'ohne die Abfrage wie bisher die Kapseln');
  db.close();
});

test('Put-back gateway: numbers that went down sign all guests out once, and the log asks to reset the access', async () => {
  const s = setup([row({}), row({ user_id: 2 })], { accounts: [account({}), account({ ext_id: 2 }), account({ ext_id: 9 })] });
  s.check.due({ rolledBack: true });
  await s.check.tick();
  assert.deepEqual(s.commands(), [['sessions', 1], ['sessions', 2]], 'an account the app does not know stays alone');
  assert.match(s.log.at(-1), /älteren Stand.*Zugang zurücksetzen/);
  await s.check.run();
  assert.equal(s.commands().length, 2, 'once');
});

test('Gateway stricter than the app: the log says so once, the report every time', async () => {
  const s = setup([row({})], { accounts: [account({ status: 'blocked' })] });
  const report = { deviations: [] };
  await s.check.run(report);
  await s.check.run(report);
  assert.equal(s.log.length, 1);
  assert.match(s.log[0], /^Gast-Zugang: Konto Nr\. 1: Im Gast-Zugang ist es strenger.*sperren und wieder freigeben/);
  assert.equal(report.deviations.length, 2);
  assert.deepEqual(s.commands(), []);
});
