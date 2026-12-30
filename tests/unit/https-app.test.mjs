// Own HTTPS chosen on the settings page (Windows): the checks before anything is saved, what counts over what (app, setup, flag), switching while
// the app runs, the rights. LAYERHOLM_WINDOWS=1 and LAYERHOLM_CONTAINER=0 make every system the Windows case. All certificates are made here and
// live in the temporary folder only.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { client, fixedPort, startServer, waitUntil } from '../helpers.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { makePair } from '../self-signed.mjs';
import { fakeRes } from './http-fakes.mjs';
import { checkChoice, HttpsRefused, httpsPortProblem, isWindowsApp, localPathCheck, PAIR_TEXT, PORT_RANGE_TEXT, PORT_TAKEN_BY_APP_TEXT, portBusyText,
  readChoice } from '../../layerholm/lib/http/https-choice.js';
import { createHttpsRoute, firewallCommand } from '../../layerholm/lib/http/https-route.js';

const ROOT = tempDir('lh-https-app-');
const good = makePair(path.join(ROOT, 'tls'), 'good'), other = makePair(path.join(ROOT, 'tls'), 'other', { host: 'other.home.arpa' });
const old = makePair(path.join(ROOT, 'tls'), 'old', { fromDays: -40, toDays: -1 }), early = makePair(path.join(ROOT, 'tls'), 'early', { fromDays: 2 });
const locked = path.join(ROOT, 'tls', 'locked-key.pem');
fs.writeFileSync(locked, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem',
  cipher: 'aes-256-cbc', passphrase: 'x' }));
const PASSWORD = crypto.randomBytes(9).toString('hex');
const AS_WINDOWS = { LAYERHOLM_WINDOWS: '1', LAYERHOLM_CONTAINER: '0' };

/** The message of the refusal, '' when the choice is fine. @param {object} choice @param {number} [httpPort] */
function refused(choice, httpPort = 3000) {
  let said = '';
  assert.doesNotThrow(() => {
    try { checkChoice(readChoice({ on: true, ...choice }), httpPort); } catch (e) {
      if (!(e instanceof HttpsRefused)) throw e;
      said = e.message;
    }
  });
  return said;
}

/** Status of GET /health over https, 0 = no answer. @param {number} port @returns {Promise<{ status: number, name: string }>} */
const secure = (port) => new Promise((resolve) => {
  const req = https.get({ host: '127.0.0.1', port, path: '/health', rejectUnauthorized: false, agent: false }, (res) => {
    const name = String(/** @type {import('node:tls').TLSSocket} */ (res.socket).getPeerCertificate().subject?.CN);
    res.resume();
    res.on('end', () => resolve({ status: res.statusCode || 0, name }));
  });
  req.on('error', () => resolve({ status: 0, name: '' }));
});

/** An app with an admin account. @param {Record<string, string>} [env] @param {string} [data] */
async function app(env = {}, data = undefined) {
  const s = await startServer({ env: { ...AS_WINDOWS, ...env }, ...(data ? { data } : {}) });
  const call = client(s.H);
  await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
  return { s, call };
}

/** Save the choice of the page. @param {Function} call @param {object} choice */
const put = (call, choice) => call('PUT', 'auth/https', { on: true, ...choice });
/** Sign in again after a restart. @param {{ H: string }} s */
async function again(s) {
  const call = client(s.H);
  await call('POST', 'auth/login', { name: 'chef', password: PASSWORD });
  return call;
}
/** Line of the status page. @param {Function} call */
const statusLine = async (call) => (await call('GET', 'status')).body.items.find((/** @type {any} */ i) => i.name === 'HTTPS (eigenes Zertifikat)');

test('before anything is saved: port, files, PEM, fitting, not run out, no password', () => {
  const port = 8443, both = { port, ...good };
  assert.equal(refused(both), '');
  assert.equal(refused({ ...both, port: 443 }), '');
  for (const bad of [80, 1023, 65536, 'abc', 8443.5]) assert.equal(refused({ ...both, port: bad }), PORT_RANGE_TEXT, String(bad));
  for (const taken of [3000, 3100, 3101]) assert.equal(refused({ ...both, port: taken }), PORT_TAKEN_BY_APP_TEXT, String(taken));
  assert.match(refused({ port, cert: good.cert, key: '' }), /Trag den Pfad/);
  assert.match(refused({ ...both, cert: path.join(ROOT, 'tls', 'gone.pem') }), /^Diese Datei gibt es nicht: .*gone\.pem$/);
  assert.match(refused({ ...both, key: ROOT }), /keine Zertifikats- oder Schlüsseldatei/);
  assert.equal(refused({ ...both, cert: good.key }), PAIR_TEXT[4]);
  assert.equal(refused({ ...both, key: good.cert }), PAIR_TEXT[5]);
  assert.equal(refused({ ...both, key: locked }), PAIR_TEXT[6]);
  assert.equal(refused({ ...both, key: other.key }), PAIR_TEXT[7]);
  assert.equal(refused({ port, ...old }), PAIR_TEXT[8]);
  assert.equal(refused({ port, ...early }), PAIR_TEXT[9]);
  assert.equal(refused({ port, cert: `"${good.cert}"`, key: ` "${good.key}" ` }), '', 'pasted with quotes');
});

test('no network paths: UNC, //server, \\\\?\\, streams and relative paths are refused before anything is opened', () => {
  const paths = ['\\\\server\\share\\c.pem', '//server/share/c.pem', '\\\\?\\C:\\c.pem', '\\\\?\\UNC\\server\\share\\c.pem', '\\\\.\\C:\\c.pem', 'c.pem',
    '.\\c.pem', ...(process.platform === 'win32' ? ['C:c.pem', 'C:\\c.pem:stream'] : [])];
  for (const file of paths) {
    assert.throws(() => localPathCheck(file), /nur Dateien auf diesem PC/, file);
    assert.match(refused({ port: 8443, cert: file, key: good.key }), /nur Dateien auf diesem PC/, file);
    assert.match(refused({ port: 8443, cert: good.cert, key: file }), /nur Dateien auf diesem PC/, file);
  }
  assert.doesNotThrow(() => localPathCheck(good.cert));
});

test('a file on a mapped network drive is refused: its real path is a share', () => {
  assert.throws(() => localPathCheck(good.cert, () => '\\\\server\\share\\good.pem'), /nur Dateien auf diesem PC/);
  assert.doesNotThrow(() => localPathCheck(good.cert, () => { throw new Error('ENOENT'); }), 'a missing file is named by the caller');
});

test('a folder link on this computer is followed', () => {
  const folder = path.join(ROOT, 'joined'); // a junction on Windows needs no special right
  fs.symlinkSync(path.join(ROOT, 'tls'), folder, 'junction');
  assert.doesNotThrow(() => localPathCheck(path.join(folder, 'good.pem')));
  assert.equal(refused({ port: 8443, cert: path.join(folder, 'good.pem'), key: path.join(folder, 'good-key.pem') }), '');
});

test('a link that leads to a share is refused', (t) => {
  const link = path.join(ROOT, 'link.pem'), share = process.platform === 'win32' ? '\\\\server\\share\\c.pem' : '//server/share/c.pem';
  try { fs.symlinkSync(share, link, 'file'); } catch {
    t.skip('this account may not create file links');
    return;
  }
  assert.throws(() => localPathCheck(link), /nur Dateien auf diesem PC/);
});

// source guard: the Inno part cannot run here; both sides show the same sentences
test('the setup says the same sentences as the app', () => {
  const iss = fs.readFileSync(new URL('../../tools/windows/https.iss', import.meta.url), 'utf8');
  for (const [code, text] of Object.entries(PAIR_TEXT)) {
    if (code === '2' || code === '3') continue; // the app says which file instead
    assert.ok(iss.includes(`${code}: Result := '${text}';`), `${code}: ${text}`);
  }
  for (const text of [PORT_RANGE_TEXT, PORT_TAKEN_BY_APP_TEXT]) assert.ok(iss.includes(`'${text}'`), text);
  assert.ok(iss.includes(`'Den Port ' + GetHttpsPort('') + '${portBusyText(0).split('0')[1]}'`), 'port of another program');
  assert.equal(httpsPortProblem(8443, 3000), '');
});

test('only Windows without a container has the section; elsewhere nothing is stored', async () => {
  assert.equal(isWindowsApp({ LAYERHOLM_WINDOWS: '1', LAYERHOLM_CONTAINER: '0' }), true);
  assert.equal(isWindowsApp({ LAYERHOLM_WINDOWS: '1', LAYERHOLM_CONTAINER: '1' }), false);
  assert.equal(isWindowsApp({ LAYERHOLM_WINDOWS: '0', LAYERHOLM_CONTAINER: '0' }), false);
  const { s, call } = await app({ LAYERHOLM_WINDOWS: '0' });
  try {
    assert.deepEqual((await call('GET', 'auth/https')).body, { available: false });
    assert.equal((await put(call, { port: await fixedPort(), ...good })).status, 409);
  } finally { await s.stop(); }
});

test('on and another port count without a restart', async () => {
  const { s, call } = await app();
  try {
    const first = await fixedPort(), second = await fixedPort();
    const before = (await call('GET', 'auth/https')).body;
    assert.deepEqual([before.available, before.on, before.port, before.source, before.address, before.status], [true, false, 8443, 'none', '', null], 'off as shipped');

    const on = await put(call, { port: first, ...good });
    assert.equal(on.status, 200, on.text);
    assert.deepEqual([on.body.source, on.body.running_port, on.body.address, on.body.http_port], ['app', first, `https://localhost:${first}`, s.port]);
    assert.match(on.body.status[1], new RegExp(`^Port ${first}, Zertifikat gültig bis`));
    assert.deepEqual(await secure(first), { status: 200, name: 'localhost' });
    assert.equal(on.body.command, '', 'only this PC (the test server binds to 127.0.0.1): no firewall command');

    const moved = await put(call, { port: second, ...good });
    assert.equal(moved.status, 200, moved.text);
    assert.deepEqual([(await secure(first)).status, (await secure(second)).status], [0, 200], 'the old port is closed');

  } finally { await s.stop(); }
});

test('a new certificate on the same port counts at once; off closes the port and open connections', async () => {
  const { s, call } = await app();
  try {
    const second = await fixedPort();
    assert.equal((await put(call, { port: second, ...good })).status, 200);
    assert.equal((await put(call, { port: second, ...other })).status, 200);
    assert.equal((await secure(second)).name, 'other.home.arpa', 'same port, the new certificate counts at once');

    const idle = tls.connect({ host: '127.0.0.1', port: second, rejectUnauthorized: false });
    idle.on('error', () => {});
    await new Promise((done) => idle.once('secureConnect', done));
    const off = await call('PUT', 'auth/https', { on: false, port: second, ...other });
    assert.equal(off.status, 200, off.text);
    assert.deepEqual([off.body.on, off.body.running_port, off.body.status, off.body.address], [false, null, null, '']);
    assert.equal((await secure(second)).status, 0, 'the port is closed');
    assert.ok(await waitUntil(() => idle.destroyed || idle.readableEnded), 'open connections end too');
    assert.equal(await statusLine(call), undefined);
  } finally { await s.stop(); }
});

test('the log says on and off with the port, without paths or content', async () => {
  const { s, call } = await app();
  try {
    const port = await fixedPort();
    await put(call, { port, ...good });
    await call('PUT', 'auth/https', { on: false, port, ...good });
    const all = (await call('GET', 'log?limit=200')).body;
    const log = all.items.filter((/** @type {any} */ i) => i.area === 'HTTPS').map((/** @type {any} */ i) => i.text);
    assert.ok(log.includes(`HTTPS in den Einstellungen eingeschaltet (Port ${port})`) && log.includes('HTTPS in den Einstellungen ausgeschaltet'), log.join('|'));
    assert.ok(!JSON.stringify(all).includes('PRIVATE KEY') && !JSON.stringify(all).includes(path.basename(ROOT)), 'no content and no path in the log');
  } finally { await s.stop(); }
});

test('a refused choice keeps the old one running and stored', async () => {
  const { s, call } = await app();
  const blocker = net.createServer();
  try {
    const port = await fixedPort(), busy = await fixedPort();
    assert.equal((await put(call, { port, ...good })).status, 200);
    await new Promise((done) => blocker.listen(busy, '127.0.0.1', () => done(undefined)));
    for (const [choice, said] of [[{ port: busy, ...good }, portBusyText(busy)], [{ port, cert: good.cert, key: other.key }, PAIR_TEXT[7]],
      [{ port: s.port, ...good }, PORT_TAKEN_BY_APP_TEXT], [{ port, cert: '\\\\server\\share\\c.pem', key: good.key }, 'nur Dateien auf diesem PC']]) {
      const res = await put(call, /** @type {object} */ (choice));
      assert.equal(res.status, 400, res.text);
      assert.ok(res.body.error.includes(said), res.text);
      assert.ok(!res.text.includes('PRIVATE KEY'));
    }
    assert.deepEqual(await secure(port), { status: 200, name: 'localhost' });
    const kept = (await call('GET', 'auth/https')).body;
    assert.deepEqual([kept.port, kept.cert, kept.key, kept.running_port], [port, good.cert, good.key, port]);
  } finally { blocker.close(); await s.stop(); }
});

test('the app counts over the setup, also when it says off', async () => {
  const fromSetup = await fixedPort(), fromApp = await fixedPort();
  const env = { HTTPS_PORT: String(fromSetup), TLS_CERT: other.cert, TLS_KEY: other.key };
  let { s, call } = await app(env);
  try {
    assert.ok(await waitUntil(async () => (await secure(fromSetup)).status === 200));
    const shown = (await call('GET', 'auth/https')).body;
    assert.deepEqual([shown.on, shown.port, shown.cert, shown.source], [true, fromSetup, other.cert, 'setup']);

    assert.equal((await put(call, { port: fromApp, ...good })).status, 200);
    s = await s.restartServer();
    assert.ok(await waitUntil(async () => (await secure(fromApp)).status === 200), 'the choice of the app after a restart');
    assert.equal((await secure(fromSetup)).status, 0);

    call = await again(s);
    assert.equal((await call('PUT', 'auth/https', { on: false, port: fromApp, ...good })).status, 200);
    s = await s.restartServer();
    assert.equal((await secure(fromSetup)).status + (await secure(fromApp)).status, 0, 'switched off in the app beats the setup');
  } finally { await s.stop(); }
});

test('a new choice in the setup (flag) counts again; outside Windows the stored choice counts nowhere', async () => {
  const fromSetup = await fixedPort(), fromApp = await fixedPort();
  let { s, call } = await app({ HTTPS_PORT: String(fromSetup), TLS_CERT: other.cert, TLS_KEY: other.key });
  try {
    assert.equal((await call('PUT', 'auth/https', { on: false, port: fromApp, ...good })).status, 200);
    fs.writeFileSync(path.join(s.data, 'https-reset.flag'), 'x');
    s = await s.restartServer();
    assert.ok(await waitUntil(async () => (await secure(fromSetup)).status === 200), 'the setup counts again');
    assert.ok(!fs.existsSync(path.join(s.data, 'https-reset.flag')));
    call = await again(s);
    assert.equal((await call('GET', 'auth/https')).body.source, 'setup');

    // outside Windows the stored choice does not count at all
    assert.equal((await put(call, { port: fromApp, ...good })).status, 200);
    s = await s.restartServer({ LAYERHOLM_WINDOWS: '0' });
    assert.ok(await waitUntil(async () => (await secure(fromSetup)).status === 200));
    assert.equal((await secure(fromApp)).status, 0);
  } finally { await s.stop(); }
});

test('a backup restored on another PC: the files are missing, the app runs over http and the status page says it', async () => {
  const port = await fixedPort(), gone = makePair(path.join(ROOT, 'gone'), 'gone');
  let { s, call } = await app();
  try {
    assert.equal((await put(call, { port, ...gone })).status, 200);
    fs.rmSync(path.join(ROOT, 'gone'), { recursive: true });
    s = await s.restartServer();
    assert.equal((await fetch(`${s.H}/health`)).status, 200);
    assert.equal((await secure(port)).status, 0);
    call = await again(s);
    assert.ok(await waitUntil(async () => (await statusLine(call))?.state === 'error'));
    assert.match((await statusLine(call)).text, /nicht gestartet, die App läuft über http weiter\. Datei fehlt: .*gone\.pem$/);
    await call('POST', 'users', { name: 'viewer', password: PASSWORD, role: 'view' });
    await call('POST', 'auth/login', { name: 'viewer', password: PASSWORD }, 'viewer');
    const seen = (await call('GET', 'status', undefined, 'viewer')).body.items.find((/** @type {any} */ i) => i.name === 'HTTPS (eigenes Zertifikat)');
    assert.match(seen.text, /Datei fehlt$/, 'everyone but admins sees the reason without the path');
  } finally { await s.stop(); }
});

test('admin only; the paths reach no other route', async () => {
  const { s, call } = await app();
  try {
    const port = await fixedPort();
    assert.equal((await put(call, { port, ...good })).status, 200);
    for (const [name, role] of [['staff', 'workshop'], ['viewer', 'view']]) {
      await call('POST', 'users', { name, password: PASSWORD, role });
      await call('POST', 'auth/login', { name, password: PASSWORD }, name);
      assert.equal((await call('GET', 'auth/https', undefined, name)).status, 403, name);
      assert.equal((await call('PUT', 'auth/https', { on: false }, name)).status, 403, name);
    }
    const seen = ['a', 'staff', 'viewer'].flatMap((who) => ['settings', 'insights', 'report?kind=bug', 'status'].map((route) => [who, route]));
    for (const [who, route] of seen) assert.ok(!(await call('GET', route, undefined, who)).text.includes(path.basename(ROOT)), `${who} ${route}`);
    assert.equal((await secure(port)).status, 200, 'nothing was switched off');
  } finally { await s.stop(); }
});

test('never from outside', async () => {
  class HttpError extends Error {
    /** An error with the status of the answer. @param {number} status @param {string} message */
    constructor(status, message) { super(message); this.status = status; }
  }
  /** Neither route answers: both are refused before. */
  const handle = createHttpsRoute({ db: /** @type {any} */ (null), HttpError: /** @type {any} */ (HttpError), send: () => {}, readBody: async () => ({}),
    env: AS_WINDOWS });
  for (const method of ['GET', 'PUT']) {
    await assert.rejects(handle({ method, isExternal: true }, fakeRes(), { role: 'admin' }), (/** @type {any} */ e) => e.status === 403 && /Heimnetz/.test(e.message));
  }
});

test('firewall command: as narrow as the rule of the setup, same name, quotes of a path cannot break out', () => {
  const command = firewallCommand(9443, "C:\\Program Files\\it's\\node.exe");
  assert.match(command, /^Remove-NetFirewallRule -DisplayName 'Layerholm \(HTTPS Heimnetz\)' -ErrorAction SilentlyContinue; New-NetFirewallRule /);
  for (const part of ['-Direction Inbound', '-Action Allow', '-Protocol TCP', '-LocalPort 9443', '-Profile Private', '-RemoteAddress LocalSubnet',
    "-Program 'C:\\Program Files\\it''s\\node.exe'"]) assert.ok(command.includes(part), part);
});

test('in the home network the page gets the command for the firewall', async () => {
  const { s, call } = await app({ HOST: '', LAYERHOLM_BIND_DEFAULT: '' });
  try {
    const res = await put(call, { port: await fixedPort(), ...good });
    assert.equal(res.body.local_only, false, res.text);
    assert.equal(res.body.command, firewallCommand(res.body.running_port));
  } finally { await s.stop(); }
});
