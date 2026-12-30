// Password policy and password hashes

import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordRules, passwordDefects, passwordHasSequence } from '../../layerholm/shared/password.js';
import { createAuth } from '../../layerholm/lib/auth/auth.js';
import { clientIp, isExternalIp, setTrustedProxies } from '../../layerholm/lib/auth/outside.js';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { passwordMatchesAsync } from '../../layerholm/shared/password-hash.js';
import { codeNow } from '../../layerholm/shared/totp.js';

// ---------- password policy ----------
// Strict password policy (shared/password.js, same source as in the gateway): every rule on its own; detecting "from outside" cannot be forged via a header.

const GOOD = 'Grüne-Wolke-58#Tal';

/**
 * Which rules does a password violate?
 * @param {string} pw
 * @param {string[]} [names]
 * @returns {string[]} Keys of the violated rules
 */
const violated = (pw, names = ['bert']) => passwordRules(pw, names).filter((r) => !r.ok).map((r) => r.key);

test('Policy: a good password meets everything', () => {
  assert.deepEqual(violated(GOOD), []);
  assert.equal(passwordDefects(GOOD, ['bert']).length, 0);
});

test('Policy: every rule on its own', () => {
  assert.deepEqual(violated('Grüne-Wo5#'), ['length']);
  assert.deepEqual(violated('grüne-wolke-58#tal'), ['upper']);
  assert.deepEqual(violated('GRÜNE-WOLKE-58#TAL'), ['lower']);
  assert.deepEqual(violated('Grüne-Wolke-xy#Tal'), ['digit']);
  assert.deepEqual(violated('GrüneWolke58xTal'), ['special']);
  assert.deepEqual(violated('Bert-Wolke-58#Tal'), ['name']);
  assert.deepEqual(violated('Layerholm-58#Tal', []), ['name']);
  assert.deepEqual(violated('Grüne-Wolke-1234#', []), ['sequence']);
  assert.deepEqual(violated('Grüne-Wolke-aaaa#9', []), ['sequence']);
  assert.deepEqual(violated('Grüne-Wolke-58#Passw0rt', []), ['common']);
  assert.deepEqual(violated('S0mmer-Wolke-58#Tal', []), ['common']);
  assert.ok(passwordDefects('anna-password-1', ['anna']).length > 0, 'a weak password has defects');
});

test('Policy: sequences and repetitions', () => {
  for (const pw of ['x1234y', 'abcd', '4321', 'dcba', 'qwer', 'asdf', 'zzzz']) assert.equal(passwordHasSequence(pw), true, pw);
  for (const pw of ['13579', 'aceg', 'Wolke58']) assert.equal(passwordHasSequence(pw), false, pw);
});

test('inside/outside: X-Forwarded-For only counts from the trusted proxy', () => {
  setTrustedProxies(['192.168.178.20']);
  /** Fake request. @type {(ip: string, xff?: string) => any} */
  const req = (ip, xff) => ({ socket: { remoteAddress: ip }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(isExternalIp(clientIp(req('8.8.8.8', '192.168.178.5'))), true, 'internet sender claims home network → stays outside');
  assert.equal(isExternalIp(clientIp(req('192.168.178.7', '8.8.8.8'))), false, 'home network device without proxy role: header does not count');
  assert.equal(isExternalIp(clientIp(req('192.168.178.20', '8.8.8.8'))), true, 'registered proxy reports an internet address → outside');
  assert.equal(isExternalIp(clientIp(req('127.0.0.1', '1.2.3.4, 8.8.8.8'))), true, 'proxy on the same machine: last entry counts');
  assert.equal(isExternalIp(clientIp(req('127.0.0.1', '192.168.178.5, 8.8.8.8'))), true, 'a prepended home network address does not help');
  setTrustedProxies([]);
});

// ---------- app login hash ----------
// Audit round 12 pass 2, m12d2-4 / V1: the app hashes and checks passwords via shared/password-hash.js (asynchronous, scrypt in the thread pool)
// and computes TOTP via shared/totp.js. Existing hashes (format scrypt$salt$hash) stay valid.
// Negative check: with the old synchronous version in auth.js the test "login does not compute on the event loop" is red (timer stands still).

/** Hash that the app wrote before the change (salt 00112233..., password as in PASSWORD below). */
const LEGACY_HASH = 'scrypt$00112233445566778899aabbccddeeff$7a177ec19e46607a2359e594ddef798464d67fdb5d93501ea7dc0e3a318bb762';
const PASSWORD = 'Lila-Pinguin-Tanzt-77!';
/** No response needed. @returns {void} */
function nothing() { /* empty */ }
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

/**
 * Login with stand-ins for response and request.
 * @param {DatabaseSync} db Database
 * @param {Record<string, any>} body Content of the login
 * @param {string} [address] Sender (each login its own address, otherwise the brake kicks in)
 * @returns {Promise<{ code: number, body: any, cookie: string }>}
 */
async function login(db, body, address = '127.0.0.1') {
  /** @type {{ code: number, body: any, cookie: string }} */
  const out = { code: 0, body: null, cookie: '' };
  /** Remember the cookie. @param {string} _name @param {string} value @returns {void} */
  const setHeader = (_name, value) => {
    out.cookie = String([].concat(value)[0]); // one Set-Cookie line or several
  };
  /** Remember the response. @param {any} _res @param {number} code @param {any} b @returns {void} */
  const send = (_res, code, b) => {
    out.code = code;
    out.body = b;
  };
  const res = { setHeader };
  const auth = createAuth({ db, HttpError, send, readBody: async () => body });
  const req = { method: 'POST', headers: { 'user-agent': 'test' }, socket: { remoteAddress: address } };
  try { await auth.handle(req, res, ['auth', 'login'], null); } catch (e) {
    out.code = /** @type {any} */ (e).status;
    out.body = /** @type {Error} */ (e).message;
  }
  return out;
}

/** Database with an account whose hash still comes from the old version. @param {string|null} [secret] second factor @returns {DatabaseSync} */
function dbWithLegacyUser(secret = null) {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  createAuth({ db, HttpError, send: nothing, readBody: async () => ({}) }); // creates the account tables
  db.prepare("INSERT INTO users (name, pass, role, totp_secret, created_at) VALUES ('boss', ?, 'admin', ?, '2026-12-15')").run(LEGACY_HASH, secret);
  return db;
}

test('Login: a hash written by the old version stays valid, a wrong password does not', async () => {
  const db = dbWithLegacyUser();
  assert.equal(await passwordMatchesAsync(PASSWORD, LEGACY_HASH), true);
  const ok = await login(db, { name: 'boss', password: PASSWORD }, '10.0.0.1');
  assert.equal(ok.code, 200);
  assert.match(ok.cookie, /^[a-z_]+=[a-f0-9]{64}/);
  const bad = await login(db, { name: 'boss', password: 'wrong-wrong-1' }, '10.0.0.2');
  assert.equal(bad.code, 401);
  const unknown = await login(db, { name: 'nobody', password: PASSWORD }, '10.0.0.3');
  assert.equal(unknown.code, 401);
  const noText = await login(db, { name: 'boss', password: { x: 1 } }, '10.0.0.4');
  assert.equal(noText.code, 401, 'an object as password never counts');
});

test('Login with two-factor: code from shared/totp.js, every time step only once', async () => {
  const db = dbWithLegacyUser(SECRET);
  const code = codeNow(SECRET);
  const first = await login(db, { name: 'boss', password: PASSWORD, code }, '10.0.1.1');
  assert.equal(first.code, 200);
  const again = await login(db, { name: 'boss', password: PASSWORD, code }, '10.0.1.2');
  assert.equal(again.code, 401, 'the same code does not count a second time');
  const wrong = await login(db, { name: 'boss', password: PASSWORD, code: '000000' }, '10.0.1.3');
  assert.equal(wrong.code, 401);
});

test('Login does not compute on the event loop: a timer keeps running during the scrypt computation', async () => {
  const db = dbWithLegacyUser();
  // turns of the event loop, not a 1 ms timer: on a busy machine a timer may fire only twice, the loop still turns thousands of times
  let turns = 0, running = true;
  /** One turn, then the next. */
  const turn = () => { turns += 1; if (running) setImmediate(turn); };
  setImmediate(turn);
  try {
    await Promise.all(Array.from({ length: 6 }, (_, i) => login(db, { name: 'boss', password: 'wrong-wrong-1' }, `10.0.2.${i + 1}`)));
  } finally { running = false; }
  // computed on the event loop there would be only the few turns of reading the six requests
  assert.ok(turns >= 100, `the loop turned ${turns} times during six logins`);
});
