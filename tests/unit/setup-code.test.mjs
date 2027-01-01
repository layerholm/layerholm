// Set-up code on server and in the browser

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { announceAfterReset, createSetupCode, giveToFolderOwner, newSetupCode, normalizeSetupCode, setupCodeEnabled, SETUP_CODE_FILE } from
  '../../layerholm/lib/auth/setup-code.js';
import { HttpError } from '../../layerholm/lib/http/http-error.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { spawnSync } from 'node:child_process';
import { APP, startServer } from '../helpers.mjs';
import vm from 'node:vm';
import { cut, loadScripts, source } from './browser-source.mjs';

// ---------- setup code ----------
// Set-up code (s12d3-3): format, input forms, rights, lifecycle and the limit of wrong tries, without a server.
// Counter-test: without the duty in migration.js / auth.js (see tests/setup-code-test.mjs) every route answers without a code; in this file the
// limit test fails when the window or the count is removed from lib/auth/setup-code.js.

/** Empty data folder. @returns {string} */
function dir() { return tempDir('lh-setupcode-'); }
/** Request that carries the code. @param {string} code @returns {any} */
function request(code, address = '192.168.1.10') { return { headers: code ? { 'x-setup-code': code } : {}, socket: { remoteAddress: address } }; }

test('the code has three groups of four without look-alikes and is not repeated', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const code = newSetupCode();
    assert.match(code, /^[2-9A-HJKMN-Z]{4}-[2-9A-HJKMN-Z]{4}-[2-9A-HJKMN-Z]{4}$/);
    assert.doesNotMatch(code, /[01OIL]/);
    seen.add(code);
  }
  assert.equal(seen.size, 500);
});

test('input is normalised: lower case, spaces and missing dashes are fine, anything else is empty', () => {
  assert.equal(normalizeSetupCode('abcd efgh jkmn'), 'ABCD-EFGH-JKMN');
  assert.equal(normalizeSetupCode(' ABCDEFGHJKMN '), 'ABCD-EFGH-JKMN');
  assert.equal(normalizeSetupCode('ABCD-EFGH'), '');
  assert.equal(normalizeSetupCode(undefined), '');
});

test('the switch: on by default, off with 0 / false / off / no', () => {
  assert.equal(setupCodeEnabled({}), true);
  assert.equal(setupCodeEnabled({ LAYERHOLM_SETUP_CODE: '1' }), true);
  for (const v of ['0', 'false', 'OFF', 'no']) assert.equal(setupCodeEnabled({ LAYERHOLM_SETUP_CODE: v }), false);
});

test('lifecycle: created while there is no account, reused, removed with the first account, new after the accounts are gone', () => {
  const data = dir();
  let accounts = 0;
  const sc = createSetupCode({ dataDir: data, userCount: () => accounts, HttpError, env: {} });
  const first = sc.sync();
  assert.ok(first && fs.existsSync(path.join(data, SETUP_CODE_FILE)));
  assert.equal(createSetupCode({ dataDir: data, userCount: () => 0, HttpError, env: {} }).sync(), first, 'a restart reuses the code');
  accounts = 1;
  assert.equal(sc.sync(), null);
  assert.equal(fs.existsSync(path.join(data, SETUP_CODE_FILE)), false);
  assert.doesNotThrow(() => sc.require(request('')), 'with an account nothing is required here');
  accounts = 0;
  const next = sc.sync();
  assert.ok(next && next !== first);
});

test('a damaged file is replaced, the switch removes a stale file', () => {
  const data = dir();
  fs.writeFileSync(path.join(data, SETUP_CODE_FILE), 'broken');
  /** No account yet. @returns {number} */
  const userCount = () => 0;
  const sc = createSetupCode({ dataDir: data, userCount, HttpError, env: {} });
  assert.match(String(sc.sync()), /^[2-9A-Z-]{14}$/);
  const off = createSetupCode({ dataDir: data, userCount: () => 0, HttpError, env: { LAYERHOLM_SETUP_CODE: '0' } });
  assert.equal(off.required(), false);
  assert.equal(fs.existsSync(path.join(data, SETUP_CODE_FILE)), false);
  assert.doesNotThrow(() => off.require(request('')));
});

test('0600 on POSIX', { skip: process.platform === 'win32' }, () => {
  const data = dir();
  createSetupCode({ dataDir: data, userCount: () => 0, HttpError, env: {} }).sync();
  assert.equal(fs.statSync(path.join(data, SETUP_CODE_FILE)).mode & 0o777, 0o600);
});

test('limit: missing code is 403 and not counted, 8 wrong codes lock that address for 10 minutes, the lock ends', () => {
  const data = dir();
  let at = 1000000;
  const sc = createSetupCode({ dataDir: data, userCount: () => 0, HttpError, env: {}, now: () => at });
  const code = String(sc.sync());
  /** Status the check gives for a typed code. @param {string} given @returns {number} */
  function status(given) {
    try { sc.require(request(given)); } catch (e) { return /** @type {any} */ (e).status; }
    return 200;
  }
  for (let i = 0; i < 20; i++) assert.equal(status(''), 403);
  for (let i = 0; i < 8; i++) assert.equal(status('ZZZZ-ZZZZ-ZZZZ'), 403);
  assert.equal(status('ZZZZ-ZZZZ-ZZZZ'), 429);
  assert.equal(status(code), 429, 'the right code waits too while its address is locked');
  at += 10 * 60 * 1000 + 1;
  assert.equal(status(code), 200, 'after the window the right code works');
});

test('right code in any typed form passes', () => {
  const data = dir();
  /** No account yet. @returns {number} */
  const userCount = () => 0;
  const sc = createSetupCode({ dataDir: data, userCount, HttpError, env: {} });
  const code = String(sc.sync());
  for (const given of [code, code.toLowerCase(), code.replace(/-/g, ' ')]) assert.doesNotThrow(() => sc.require(request(given)));
});

/** Status of a check. @param {any} sc @param {string} given @param {string} address @returns {number} */
function statusOf(sc, given, address) { try { sc.require(request(given, address)); } catch (e) { return /** @type {any} */ (e).status; } return 200; }
/** Address of a test request. @param {any} r @returns {string} */
function byAddress(r) { return r.socket.remoteAddress; }

test('one device cannot lock the owner out: device A locks itself, device B with the right code gets in', () => {
  const sc = createSetupCode({ dataDir: dir(), userCount: () => 0, HttpError, env: {}, now: () => 1000000, addressOf: byAddress });
  const code = String(sc.sync());
  for (let i = 0; i < 8; i++) assert.equal(statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', '192.168.1.66'), 403);
  assert.equal(statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', '192.168.1.66'), 429);
  assert.equal(statusOf(sc, code, '192.168.1.66'), 429, 'device A stays locked, even with the right code');
  assert.equal(statusOf(sc, code, '192.168.1.20'), 200, 'device B is not affected');
});

test('guessing from many addresses: the global limit locks everybody for a while and then ends by itself', () => {
  let at = 1000000;
  const sc = createSetupCode({ dataDir: dir(), userCount: () => 0, HttpError, env: {}, now: () => at, addressOf: byAddress });
  const code = String(sc.sync());
  for (let i = 0; i < 200; i++) assert.equal(statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', `10.0.${i >> 8}.${i % 256}`), 403, 'one wrong try per address');
  assert.equal(statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', '192.168.1.20'), 429, 'the limit holds for the wrong codes of everybody');
  assert.equal(statusOf(sc, code, '192.168.1.20'), 200, 'the right code passes during the global lock');
  at += 9 * 60 * 1000; // hammering while locked is not counted and does not extend the lock
  for (let i = 0; i < 100; i++) assert.equal(statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', '10.9.9.9'), 429);
  at = 1000000 + 10 * 60 * 1000 + 1;
  assert.equal(statusOf(sc, code, '192.168.1.20'), 200, 'the right code is not blocked for good');
});

test('N1: 300 wrong codes from many addresses, then the right code from a new address works', () => {
  const sc = createSetupCode({ dataDir: dir(), userCount: () => 0, HttpError, env: {}, now: () => 1000000, addressOf: byAddress });
  const code = String(sc.sync());
  for (let i = 0; i < 300; i++) statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', `10.1.${i >> 8}.${i % 256}`);
  assert.equal(statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', '10.2.0.1'), 429, 'the global lock is active for wrong codes');
  assert.equal(statusOf(sc, code, '192.168.7.7'), 200, 'the owner gets in from a new address');
  assert.equal(statusOf(sc, code.toLowerCase(), '10.1.0.5'), 200, 'and from an address with one wrong try that the global lock caught');
});

test('the memory of addresses is capped and a forgotten address does not break the check', () => {
  const sc = createSetupCode({ dataDir: dir(), userCount: () => 0, HttpError, env: {}, now: () => 1000000, addressOf: byAddress });
  const code = String(sc.sync());
  for (let i = 0; i < 199; i++) statusOf(sc, 'ZZZZ-ZZZZ-ZZZZ', `a${i}`);
  assert.equal(statusOf(sc, code, 'b'), 200);
});

test('the app counts wrong codes per caller behind a proxy, like the login brake (IPv6 as /64)', async () => {
  const { brakeAddressOf } = await import('../../layerholm/lib/auth/auth.js');
  /** Key of an IPv6 caller. @param {string} remoteAddress @returns {string} */
  const key = (remoteAddress) => brakeAddressOf({ socket: { remoteAddress }, headers: {} });
  assert.equal(key('2001:db8:1:2::1'), key('2001:db8:1:2::99'));
  const s = await startServer({ env: { LAYERHOLM_SETUP_CODE: '1' } });
  try {
    const code = fs.readFileSync(path.join(s.data, SETUP_CODE_FILE), 'utf8').trim();
    /** First account with this code, sent through the proxy for this caller. @param {string} from @param {string} sent @returns {Promise<number>} */
    const attempt = async (from, sent) => (await fetch(`${s.B}auth/setup`, {
      method: 'POST', body: JSON.stringify({ name: '', password: 'x' }),
      headers: { origin: s.H, 'content-type': 'application/json', 'x-forwarded-for': from, 'x-setup-code': sent },
    })).status;
    for (let i = 0; i < 8; i++) await attempt('192.168.1.20', 'ZZZZ-ZZZZ-ZZZZ');
    assert.equal(await attempt('192.168.1.20', code), 429, 'the guessing device is locked');
    assert.equal(await attempt('192.168.1.21', code), 400, 'another device passes the code check (and fails on the empty name)');
  } finally { await s.stop(); }
});

// winsetup2 (18.12.2026): "an update shows a set-up code although accounts exist" was no app fault (the test VM had no account at all). This
// pins the other half: start of an installation WITH an account (an update) creates no code and removes a stale file; the state says so.
// Counter-test: if sync() wrote a code regardless of userCount, both asserts fail.
test('update with an account: the start creates no code and removes a stale file', () => {
  const data = dir();
  fs.writeFileSync(path.join(data, SETUP_CODE_FILE), 'ABCD-EFGH-JKMN\n');
  const sc = createSetupCode({ dataDir: data, userCount: () => 1, HttpError, env: {} });
  sc.announce();
  assert.equal(fs.existsSync(path.join(data, SETUP_CODE_FILE)), false, 'stale file removed at start');
  assert.equal(sc.required(), false, 'the state shows no code (auth/state: setup=false, no setup_code)');
  assert.equal(fs.existsSync(path.join(data, SETUP_CODE_FILE)), false, 'and none is created later');
});

// ---------- setup code ui ----------
// Set-up code (s12d3-3), browser side: the wizard asks for the code first, says where to find it per platform, and every set-up call carries it.
// Counter-test: without authSetupHeaders() at a call site, or without the first step, these tests are red.

const CODE = 'ABCD-EFGH-JKMN';
/** Stand-in element that remembers its listeners. @param {Record<string, any>} [more] @returns {any} */
function element(more = {}) {
  const el = /** @type {any} */ ({ innerHTML: '', textContent: '', hidden: true, value: '', listeners: {}, ...more,
    /** Stand-in of the page: addEventListener. */
    addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { el.listeners[type] = fn; },
    /** Stand-in of the page: remove. */
    remove: () => {}, focus: () => {}, querySelector: () => ({ insertAdjacentHTML: () => {} }) });
  return el;
}
/**
 * Sign-in page scripts with recorded requests; `elements` holds the elements the page finds.
 * @returns {{ page: any, requests: any[], elements: Record<string, any>, screens: any[] }}
 */
function setupPage() {
  const requests = /** @type {any[]} */ ([]), elements = /** @type {Record<string, any>} */ ({}), screens = /** @type {any[]} */ ([]);
  const page = loadScripts(['auth-link.js', 'auth-ui.js'], {
    /** Stand-in of the page: reload. */
    location: { protocol: 'https:', hostname: 'layerholm', hash: '', reload: () => {} },
    /** Stand-in of the page: no waiting. */
    setTimeout: () => 0, esc: String, sourceFootHtml: () => '', sessionStorage: { setItem: () => {} },
    /** Stand-in of the page: window (auth-link.js listens for a change of the address). */
    window: { addEventListener: () => {} },
    /** Stand-in of the page: set. */
    store: { set: () => {} }, inputValue: () => CODE, inputEl: () => null, backupPasswordQuestion: async () => 'pw',
    lockedClick: (/** @type {Function} */ action) => action, lockedSubmit: (/** @type {Function} */ action) => action,
    /** Stand-in of the page: entries. */
    FormData: class { entries() { return Object.entries({ name: 'chef', password: 'x'.repeat(9), password2: 'x'.repeat(9) }); } },
    $: (/** @type {string} */ sel) => (sel === '#auth-screen' ? null : (elements[sel] ||= element())),
    document: { createElement: () => element(), body: { appendChild: (/** @type {any} */ e) => screens.push(e) } },
    /** Stand-in of the page: fetch. */
    fetch: async (/** @type {string} */ url, /** @type {any} */ opts = {}) => {
      requests.push({ url, method: opts.method || 'GET', headers: opts.headers || {} });
      return { ok: true, status: 200, json: async () => ({ present: true, encrypted: false }) };
    },
  });
  return { page, requests, elements, screens };
}

test('the first step asks for the code and names the place for each platform', () => {
  const { page, screens, elements } = setupPage();
  page.authShowLogin(true, '', '', true);
  const html = screens[0].innerHTML;
  assert.match(html, /id="auth-code-step"/);
  assert.doesNotMatch(html, /id="auth-form"/, 'no account form before the code');
  for (const place of ['Windows', 'Linux und Proxmox', 'Docker', 'Home Assistant']) assert.match(html, new RegExp(`<b>${place}`));
  assert.match(html, /setup-code\.txt/);
  assert.match(html, /start-windows\.cmd[\s\S]*%LOCALAPPDATA%\\Layerholm/, 'the start without the setup is named too');
  assert.match(html, /autocapitalize="characters"/);
  assert.ok(elements['#auth-code-step'].listeners.submit, 'the step is wired');
});

test('every set-up call carries the code header', async () => {
  const { page, requests, elements, screens } = setupPage();
  page.authShowLogin(true, '', '', true);
  /** Stand-in of the page: preventDefault. */
  await elements['#auth-code-step'].listeners.submit({ preventDefault: () => {} });
  assert.match(screens.at(-1).innerHTML, /id="auth-form"/, 'after the right code the account form follows');
  await new Promise((r) => setImmediate(r)); // the offer for the Home Assistant copy is read in the background
  await elements['#auth-ha-copy'].listeners.click();
  /** Stand-in of the page: preventDefault. */
  await elements['#auth-form'].listeners.submit({ preventDefault: () => {}, target: {} });
  assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), ['POST /api/auth/setup-code', 'GET /api/migration/ha-copy', 'POST /api/migration/ha-copy',
    'POST /api/auth/setup']);
  assert.deepEqual(requests.map((r) => r.headers['X-Setup-Code']), [CODE, CODE, CODE, CODE]);
});

test('the migration upload carries the code header', async () => {
  const { page, elements } = setupPage();
  page.authShowLogin(true, '', '', true);
  await elements['#auth-code-step'].listeners.submit({
    /** Stand-in of the event: preventDefault. */
    preventDefault: () => {} });
  const sent = /** @type {Record<string, string>} */ ({});
  page.XMLHttpRequest = class {
    /** Stand-in of the page: constructor. */
    constructor() { this.upload = {}; }
    /** Stand-in of the page: open. */
    open() {}
    /** Stand-in of the page: setRequestHeader. */
    setRequestHeader(/** @type {string} */ name, /** @type {string} */ value) { sent[name] = value; }
    /** Stand-in of the page: send. */
    send() {}
  };
  page.authMigrationUpload({}, () => {});
  assert.equal(sent['X-Setup-Code'], CODE, 'migration upload');
});

test('restoring a backup before the first account carries the code header', async () => {
  const { page, requests, elements } = setupPage();
  page.authShowLogin(true, '', '', true);
  /** Stand-in of the page: preventDefault. */
  await elements['#auth-code-step'].listeners.submit({ preventDefault: () => {} });
  vm.runInContext(cut(source('backup.js'), 'async function backupFetch'), page);
  await page.backupFetch('POST', 'migration/restore', { a: 1 });
  assert.equal(requests.at(-1).url, '/api/migration/restore');
  assert.equal(requests.at(-1).headers['X-Setup-Code'], CODE);
});

test('the wizard keeps the code in memory only', () => {
  // source guard: forbidden pattern, the code must never be written to browser storage anywhere in the script
  assert.doesNotMatch(source('auth-ui.js'), /(local|session)Storage\.setItem\([^)]*[sS]etupCode/);
});

// ---------- after --reset-password ----------
// Run 19 (N1): the running app asks for a new code at once, but the command did not show it (docker logs only knew the code of the first start).
// Counter-test: without announceAfterReset() in server.js the first test finds no code in the output.

/** `node server.js --reset-password` next to the running app, with its data folder. @param {string} data @returns {string} output */
function resetPassword(data) {
  const env = { ...process.env, DATA_DIR: data, LAYERHOLM_SETUP_CODE: '1' };
  const run = spawnSync(process.execPath, ['server.js', '--reset-password'], { cwd: APP, env, encoding: 'utf8', timeout: 120000 });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test('--reset-password names the new code, and the running app accepts it', async () => {
  const s = await startServer({ env: { LAYERHOLM_SETUP_CODE: '1' } });
  try {
    /** First account with this code. @param {string} code @returns {Promise<number>} */
    const create = async (code) => (await fetch(`${s.B}auth/setup`, { method: 'POST', body: JSON.stringify({ name: 'chef', password: 'x'.repeat(9) }),
      headers: { origin: s.H, 'content-type': 'application/json', 'x-setup-code': code } })).status;
    assert.equal(await create(fs.readFileSync(path.join(s.data, SETUP_CODE_FILE), 'utf8').trim()), 200);
    const out = resetPassword(s.data);
    if (process.platform === 'win32') {
      assert.match(out, /beim nächsten Start an\. Er steht dann in der Datei .*setup-code\.txt/);
      assert.equal(fs.existsSync(path.join(s.data, SETUP_CODE_FILE)), false, 'no file the service could not read');
      return;
    }
    const code = /Einrichtungscode für das erste Konto: (\S+)/.exec(out)?.[1] ?? '';
    assert.ok(code, out);
    assert.equal(await create(code), 200, 'the printed code is the one the app asks for');
  } finally { await s.stop(); }
});

test('after a reset: Linux and Docker print the code, Windows leaves the file to the service', () => {
  const data = dir(), lines = /** @type {string[]} */ ([]), log = console.log;
  /** No account yet. @returns {number} */
  const userCount = () => 0;
  const sc = createSetupCode({ dataDir: data, userCount, HttpError, env: {} });
  /** Collects the output. @param {string} m */
  console.log = (m) => { lines.push(m); };
  try {
    announceAfterReset(sc, 'win32', {});
    assert.equal(fs.existsSync(sc.file), false);
    announceAfterReset(sc, 'win32', { LAYERHOLM_SETUP_CODE: '0' });
    announceAfterReset(sc, 'linux', {});
  } finally { console.log = log; }
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Er steht dann in der Datei/);
  assert.match(lines[1], new RegExp(fs.readFileSync(sc.file, 'utf8').trim()));
});

test('as root the code file goes to the owner of the data folder, otherwise it stays', () => {
  const data = dir(), calls = /** @type {number[][]} */ ([]);
  /** Stand-in of fchown. @param {number[]} a */
  const chown = (...a) => { calls.push(a); };
  giveToFolderOwner(7, data, { getuid: () => 1000 }, chown);
  giveToFolderOwner(7, data, {}, chown);
  assert.equal(calls.length, 0);
  giveToFolderOwner(7, data, { getuid: () => 0 }, chown);
  const owner = fs.statSync(data);
  assert.deepEqual(calls, [[7, owner.uid, owner.gid]]);
});
