// Names on the wire between app and gateway, and no secrets in the log

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMMAND_TABLE, DIALECT_ENGLISH, DIALECT_GERMAN, DIALECT_PREVIOUS, EVENT_TABLE, HEADER_TABLE, KEY_TABLE, PATH_TABLE, VALUE_FIELDS, VALUE_TABLES,
  headerNames, keyTableProblems, parseWire9, pathDialect, valuesFromWire10, valuesToWire10,
} from '../../layerholm/shared/sync-names.js';
import { unknownNames, unknownWords } from '../sync-protocol-helpers.mjs';
import crypto from 'node:crypto';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { createThrottle } from '../../layerholm/gateway/lib/throttle.js';
import { createAccounts } from '../../layerholm/gateway/lib/accounts.js';
import { createLog } from '../../layerholm/gateway/lib/log.js';
import { createSessions, tokenHash } from '../../layerholm/gateway/lib/sessions.js';

// ---------- sync names ----------
// Names on the wire between app and gateway (layerholm/shared/sync-names.js): the table is consistent, and every name that the code uses for the sync
// protocol is in the English column of the table (a new name without a table line fails here). The German side of the table is tested in
// sync-names-legacy.test.mjs. Counter-checks: a name that is missing, a table line that is broken, a dialect that is not named.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
/**
 * Source text of a file below layerholm/.
 * @param {...string} parts
 * @returns {string}
 */
const source = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
/**
 * All .js files of a folder below layerholm/ with their text.
 * @param {string} dir
 * @returns {Array<[string, string]>}
 */
const sources = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((n) => n.endsWith('.js')).map((n) => [`${dir}/${n}`, source(dir, n)]);
/** The English names of a table (the internal names, the names of protocols 10 and 11). @param {{ pairs: Array<[string, string]> }} t @returns {string[]} */
const englishOf = (t) => t.pairs.map((p) => p[1]);

test('table: no name twice on either side, in every block, and no name that would be translated twice', () => {
  for (const t of [PATH_TABLE, HEADER_TABLE, EVENT_TABLE, COMMAND_TABLE, KEY_TABLE]) {
    assert.equal(new Set(t.pairs.map((p) => p[0])).size, t.pairs.length, 'old side unique');
    assert.equal(new Set(englishOf(t)).size, t.pairs.length, 'English side unique (so every name translates back)');
    const old = new Set(t.pairs.map((p) => p[0]));
    for (const [o, e] of t.pairs) assert.ok(e === o || !old.has(e), `${e} is English for ${o} and an old name of another entry`);
  }
  assert.deepEqual(keyTableProblems(), []);
});

test('table: a broken line is refused (counter-check)', () => {
  assert.throws(() => parseWire9('key\tonly-one-name\n'), /needs block/);
  assert.equal(parseWire9('# comment\n\nkey\ta\tb\n').get('key')?.length, 1, 'comments and empty lines are skipped');
});

test('table: the old and the English paths are different strings, the signed path and the claimed number decide the dialect', () => {
  for (const [old, english] of PATH_TABLE.pairs) assert.notEqual(old, english);
  assert.deepEqual(pathDialect('/sync/events'), { dialect: DIALECT_ENGLISH, path: '/sync/events' });
  assert.deepEqual(pathDialect('/sync/events', '10'), { dialect: DIALECT_PREVIOUS, path: '/sync/events' });
  assert.deepEqual(pathDialect('/sync/events', 10), { dialect: DIALECT_PREVIOUS, path: '/sync/events' }, 'a number works as well as a text');
  assert.deepEqual(pathDialect('/sync/events', '9'), { dialect: DIALECT_ENGLISH, path: '/sync/events' }, 'the claim 9 on an English path does not make it German');
  assert.deepEqual(pathDialect('/sync/files/abc/result'), { dialect: DIALECT_ENGLISH, path: '/sync/files/abc/result' });
  assert.equal(pathDialect('/sync/unknown'), null);
  assert.equal(pathDialect('/sync/events/extra'), null);
  assert.equal(pathDialect('/sync/files/a/b/c'), null);
  for (const [old] of PATH_TABLE.pairs) assert.equal(pathDialect(old.replace(':id', 'x0'))?.dialect, DIALECT_GERMAN, old);
});

test('headers: the English names are the same in protocols 10 and 11, protocol 9 has its own', () => {
  assert.deepEqual(headerNames(DIALECT_ENGLISH), headerNames(DIALECT_PREVIOUS));
  assert.deepEqual(headerNames(DIALECT_ENGLISH), { time: 'x-time', nonce: 'x-nonce', signature: 'x-signature', protocol: 'x-gateway-protocol', fileSha: 'x-file-sha256' });
  assert.notDeepEqual(headerNames(DIALECT_GERMAN), headerNames(DIALECT_ENGLISH), 'Gegenprobe: protocol 9 does not use the English names');
});

test('code: every path /sync/... that the app or the gateway uses is an English path of the table', () => {
  const files = [...sources('lib/gateway'), ...sources('gateway/lib')];
  const used = new Set();
  for (const [, text] of files) for (const m of text.matchAll(/['`]\/sync\/([a-z-]+)/g)) used.add(`/sync/${m[1]}`);
  const known = new Set(englishOf(PATH_TABLE).map((p) => p.replace(/^(\/sync\/[a-z-]+).*$/, '$1')));
  assert.ok(used.size >= 10, `found ${used.size} paths`);
  for (const p of used) assert.ok(known.has(p), `${p} is not an English path of the table of sync-names.js`);
});

/**
 * Command names that the code uses: calls in the app (`command('x'`) and the handlers of the gateway.
 * @returns {Set<string>}
 */
function commandsInCode() {
  const found = new Set();
  for (const [, text] of sources('lib/gateway')) for (const m of text.matchAll(/command\(\s*'([a-z_]+)'/g)) found.add(m[1]);
  for (const f of ['commands.js', 'emergency.js']) {
    const text = source('gateway', 'lib', f);
    const block = text.slice(text.indexOf('const kinds = {') >= 0 ? text.indexOf('const kinds = {') : text.indexOf('return {'));
    for (const m of block.matchAll(/^ {4,6}([a-z]+_[a-z_]+)\(/gm)) found.add(m[1]);
    for (const m of block.matchAll(/^ {4}([a-z]+_[a-z_]+): /gm)) found.add(m[1]);
  }
  return found;
}

/**
 * Event kinds that the code uses: `writeEvent(db, 'x'` and `wishEvent(db, 'x'` in the gateway, the sets of kinds in the app.
 * @returns {Set<string>}
 */
function eventKindsInCode() {
  const found = new Set();
  const kindCall = /(?:writeEvent|wishEvent)\(db, '([a-z_]+)'|write\(account, ref, '([a-z_]+)'/g;
  for (const [, text] of sources('gateway/lib')) for (const m of text.matchAll(kindCall)) found.add(m[1] ?? m[2]);
  const sets = [...sources('lib/gateway').flatMap(([, text]) => [...text.matchAll(/new Set\(\[('[a-z_]+'(?:, '[a-z_]+')*)\]\)/g)])];
  for (const m of sets.filter((x) => /wish_|file_/.test(x[1]))) for (const k of m[1].match(/[a-z_]+/g) || []) found.add(k);
  return found;
}

test('code: every command name and every event kind used in the code is an English name of the table, and every table entry is used', () => {
  const commands = commandsInCode();
  assert.ok(commands.size >= 14, `found ${commands.size} commands`);
  for (const c of commands) assert.ok(COMMAND_TABLE.toGerman.has(c), `command ${c} is not an English command name of the table`);
  for (const [old, english] of COMMAND_TABLE.pairs) assert.ok(old === english || !commands.has(old), `the old command name ${old} is used in the code`);
  const events = eventKindsInCode();
  assert.ok(events.size >= 8, `found ${events.size} event kinds`);
  for (const k of events) assert.ok(EVENT_TABLE.toGerman.has(k), `event kind ${k} is not an English name of the table`);
  for (const k of englishOf(EVENT_TABLE)) assert.ok(events.has(k) || ['account_changed'].includes(k), `table entry ${k} is not used in the code (remove it)`);
});

// source guard: contract of the name table and the gateway's command map, forbidding the old method names (the commands run in protocol-kinds.test.mjs)
test('code: the gateway has a command for every English name of the table, no old name is left as a method', () => {
  const text = ['commands.js', 'emergency.js'].map((f) => source('gateway', 'lib', f)).join('\n');
  for (const [old, english] of COMMAND_TABLE.pairs) {
    if (old === english) continue; // the names that both dialects spell alike (access reset, wish for a guest) live in other files
    assert.ok(new RegExp(`^ {4,6}${english}(\\(| ?:)`, 'm').test(text), `the gateway has no command ${english}`);
    assert.ok(!new RegExp(`^ {4,6}${old}(\\(| ?:)`, 'm').test(text), `the gateway still has the old command ${old}`);
  }
});

test('code: the field lists of the strict readers (bodies the gateway checks field by field) are English names of the table', () => {
  const found = new Set();
  const files = ['rebuild.js', 'wish-sync.js', 'wish-pickup.js', 'file-sync.js'];
  for (const f of files) {
    for (const m of source('gateway', 'lib', f).matchAll(/const [A-Z_]*FIELDS\s*=\s*\[([^\]]*)\]/g)) for (const k of m[1].match(/'[a-z_0-9]+'/g) || []) found.add(k.slice(1, -1));
  }
  assert.ok(found.size >= 30, `found ${found.size} field names`);
  const english = new Set(englishOf(KEY_TABLE));
  for (const k of found) assert.ok(english.has(k), `field ${k} is not an English name of the key table (add a line to legacy/wire9.tsv)`);
});

test('checker: finds a name that is not in the table, in every dialect (counter-check)', () => {
  const english = { method: 'POST', path: '/sync/command', query: [], requestHeaders: ['x-time', 'x-gateway-protocol'], status: 200, claimed: '11',
    request: { command_id: 'a', kind: 'account_block' }, response: { blocked: 1 } };
  assert.deepEqual(unknownNames([english]), []);
  assert.deepEqual(unknownNames([{ ...english, request: { ...english.request, new_field: 1 } }]), ['POST /sync/command: new_field']);
  assert.deepEqual(unknownNames([{ ...english, requestHeaders: ['x-made-up'] }]), ['POST /sync/command: header x-made-up']);
  const lines = { ...english, response: { events: [{ payload: '{"account_id":"x","made_up":1}' }] } };
  assert.deepEqual(unknownNames([lines]), ['POST /sync/command: made_up']);
  assert.deepEqual(unknownNames([{ ...english, claimed: '10' }]), [], 'protocol 10 has the same names');
});

/**
 * Quoted words of a list or comparison in a source file of the gateway.
 * @param {string} file name below gateway/lib
 * @param {RegExp} pattern with one group that holds the text to search for words
 * @returns {string[]}
 */
function wordsIn(file, pattern) {
  const found = [];
  for (const m of source('gateway', 'lib', file).matchAll(pattern)) for (const w of m[1].match(/'[a-z_]+'/g) || []) found.push(w.slice(1, -1));
  return found;
}

// source guard: contract of words between app, gateway and the name table. The words are collected from both programs, so a new one without a table line fails
test('values: every wire value found in the source of the gateway is in the table (a new value without an entry fails here)', () => {
  /** @type {Array<[string, string[]]>} */
  const found = [
    ['wishState', wordsIn('wish-states.js', /export const STATES = \[([^\]]*)\]/g)],
    ['wishState', wordsIn('wish-pickup.js', /APPOINTMENT_STATES = \[([^\]]*)\]/g)],
    ['wishState', wordsIn('wish-sync.js', /BEFORE_READY_FOR_PICKUP = \[([^\]]*)\]/g)],
    ['sender', wordsIn('rebuild.js', /n\.sender !== ('guest') && n\.sender !== ('workshop')/g)],
    ['sender', wordsIn('wish-pickup.js', /by !== ('guest') && by !== ('workshop')/g)],
    ['appointmentState', wordsIn('wish-pickup.js', /(\['proposed', 'confirmed'\])/g)],
    ['accountStatus', wordsIn('rebuild.js', /k\.status !== ('active') && k\.status !== ('blocked')/g)],
    ['appStatus', wordsIn('file-sync.js', /const RESULTS = \[([^\]]*)\]/g)],
    ['messageKind', wordsIn('wish-sync.js', /MESSAGE_KIND_(?:CHANGE|QUESTION) = ('[a-z_]+')/g)],
  ];
  assert.ok(found.every(([, words]) => words.length > 0), 'every pattern found something');
  for (const [domain, words] of found) {
    const table = /** @type {any} */ (VALUE_TABLES)[domain];
    for (const w of words) assert.ok(table.toGerman.has(w), `value ${w} (${domain}) is not an English value of the table of sync-names.js`);
  }
  for (const w of ['clean', 'skipped', 'error']) assert.ok(source('gateway', 'lib', 'files.js').includes(`'${w}'`) && VALUE_TABLES.scanStatus.toGerman.has(w), `scan ${w}`);
  for (const k of englishOf(EVENT_TABLE)) assert.ok(VALUE_TABLES.event.toGerman.has(k));
});

test('values: the fields of the table are English keys of the key table (a renamed key breaks the value translation loudly)', () => {
  for (const k of Object.keys(VALUE_FIELDS)) assert.ok(KEY_TABLE.toGerman.has(k), `${k} is no English key of the key table`);
  assert.ok(Object.values(VALUE_FIELDS).every((t) => Object.hasOwn(VALUE_TABLES, t)));
});

test('values: protocol 11 carries English words only; protocol 10 differs in the levels of protection, nothing else', () => {
  const english = { protection: 'two_factor', wish: { state: 'ready_for_pickup', title: 'none' }, guests: [{ state: 'blocked', protection: 'none' }] };
  assert.deepEqual(valuesFromWire10(valuesToWire10(english)), english, 'there and back is exact');
  const wire10 = /** @type {any} */ (valuesToWire10(english));
  assert.notEqual(wire10.protection, english.protection, 'protocol 10 carries another word for the level');
  assert.deepEqual([wire10.wish.state, wire10.wish.title, wire10.guests[0].state], ['ready_for_pickup', 'none', 'blocked'], 'every other word and every text stays');
  const exchange = { method: 'PUT', path: '/sync/command', query: [], requestHeaders: [], status: 200, claimed: '11', response: {},
    request: { settings: { protection: 'two_factor' } } };
  assert.deepEqual(unknownWords([exchange]), []);
  assert.equal(unknownWords([{ ...exchange, request: { settings: wire10 } }]).length, 2, 'Gegenprobe: the word of protocol 10 on protocol 11 is found');
  assert.deepEqual(unknownWords([{ ...exchange, claimed: '10', request: { settings: wire10 } }]), [], 'and it is right on protocol 10');
});

// ---------- sync names secrets ----------
// The log of the gateway holds no password, secret or token, also not under a new name (the keys of the log lines are English now). Counter-test: a leaking line is found.

/**
 * A gateway in memory with a log that is collected.
 * @returns {{ accounts: any, commands: any, lines: string[], sink: Array<[string, Record<string, unknown>]> }}
 */
function layout() {
  const db = openDb(':memory:');
  /** Fixed clock. */
  const nowSec = () => 1_800_000_000;
  const lines = /** @type {string[]} */ ([]);
  const sink = /** @type {Array<[string, Record<string, unknown>]>} */ ([]);
  const log = createLog({ write: (line) => lines.push(line), sink: (kind, fields) => sink.push([kind, fields]), nowMs: () => nowSec() * 1000 });
  const accounts = createAccounts({ db, nowSec, sessions: createSessions({ db, nowSec }), throttle: createThrottle({ nowMs: () => nowSec() * 1000 }), log });
  return { accounts, commands: createCommands({ db, nowSec }), lines, sink };
}

/**
 * What of the secrets stands in the log lines, as a value or as a key.
 * @param {string[]} lines log lines
 * @param {string[]} secrets values that must not appear
 * @returns {string[]} what was found
 */
function leaks(lines, secrets) {
  const keys = /\b(?:secret|password|token|token_hash|code|totp_secret|pass_hash)=/;
  return lines.flatMap((l) => [...secrets.filter((s) => l.includes(s)), ...(keys.test(l) ? ['key'] : [])]);
}

test('log: no password, secret or token, also not under a new name (counter-test: a leaking line is found)', async () => {
  const { accounts, commands, lines, sink } = layout();
  const token = crypto.randomBytes(24).toString('base64url');
  const password = 'Sehr-lange-Passphrase-2026!x';
  commands.runCommand({ command_id: 'b1-abcdefgh', kind: 'account_create_invitation', token_hash: tokenHash(token), name: 'Anna', ext_id: 7, valid_until: 1_800_000_000 + 86400,
    account_expires_at: null, permanent: true });
  await accounts.redeemInvitation({ token, address: '203.0.113.5', outside: false, password });
  await assert.rejects(accounts.signIn({ name: 'Anna', password: 'wrong-wrong-wrong-1', address: '203.0.113.5', outside: false }));
  await accounts.signIn({ name: 'Anna', password, address: '203.0.113.5', outside: false });
  assert.ok(lines.length >= 3 && sink.length >= 3, `lines were written (${lines.length})`);
  assert.deepEqual(leaks(lines, [token, password, 'wrong-wrong']), [], 'no secret in the log');
  assert.deepEqual(leaks(sink.map(([k, f]) => `${k} ${Object.entries(f).map(([a, b]) => `${a}=${String(b)}`).join(' ')}`), [token, password]), [], 'nor in the full fields');
  assert.equal(leaks([`gateway sign_in_ok password=${password}`, 'x secret=abc', `gateway y ${token}`], [token, password]).length, 4, 'Gegenprobe: leaking lines are found');
});
