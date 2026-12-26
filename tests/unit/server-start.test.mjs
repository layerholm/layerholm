// Server start and listen address

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeRes, fakeReq, chainDeps, FakeBodyReq } from './http-fakes.mjs';
import { STRICT } from '../../tools/type-check.mjs';
import { createApiChain } from '../../layerholm/lib/http/request-chain.js';
import { createRequestSecurity, setSecurityHeaders, normalizePath, apiParts } from '../../layerholm/lib/http/request-security.js';
import { bodyIdle } from '../../layerholm/lib/http/body-limits.js';
import { bindPlan } from '../../layerholm/lib/http/listen-scope.js';
import { tempDir } from '../../tools/temp-run.mjs';

// ---------- server split ----------
// R24: server.js is now only the call; startup, security at the entrance and request chain live in lib/http/.
// Checked: split (source text), strict type list, behavior of the parts with stubs (order of the chain, path, header lines, host name).

/**
 * Source text of a file of the app.
 * @param {string} p path under layerholm/
 * @returns {string}
 */
function read(p) {
  return fs.readFileSync(new URL(`../../layerholm/${p}`, import.meta.url), 'utf8');
}

// source guard: architecture rule (R24). server.js only wires the modules; the behaviour of the modules is run in the tests below
test('R24: server.js ruft die Teile auf und enthält die Prüfungen nicht mehr selbst', () => {
  const s = read('server.js');
  for (const call of ['createRequestSecurity(', 'createApiChain(', 'createRequestHandler(', 'createHttpServer(', 'openPort(', 'startHttps(']) assert.ok(s.includes(call), call);
  for (const gone of ['function setSecurityHeaders', 'function handleRequest', 'function handleApiRequest', 'function rejectRebinding', 'function bodyIdle', 'http.createServer']) {
    assert.ok(!s.includes(gone), `${gone} gehört nicht mehr in server.js`);
  }
  assert.ok(s.split('\n').length < 600, 'server.js bleibt der Aufruf');
  assert.ok(read('lib/http/request-security.js').includes("'Content-Security-Policy'"), 'Gegenprobe: die Richtlinie steht in der neuen Datei');
});

test('R24: die neuen Dateien stehen in der strengen Typliste, ein fremder Pfad nicht', () => {
  /**
   * Is the file in the strict type list?
   * @param {string} f path from the repository
   * @returns {boolean}
   */
  function inList(f) {
    return STRICT.some((re) => re.test(f));
  }
  for (const n of ['server-start', 'request-security', 'request-chain', 'body-limits']) assert.ok(inList(`layerholm/lib/http/${n}.js`), n);
  assert.ok(!inList('layerholm/lib/http/static.js'), 'Gegenprobe: nicht jede Datei in lib/http/ ist streng');
  assert.ok(inList('layerholm/lib/core/core.js') && inList('layerholm/lib/gateway/gateway-wishes.js'), 'die Liste passt zur englischen Ordnerstruktur');
});

test('R24: Pfad vereinheitlichen und in Teile zerlegen', () => {
  assert.equal(normalizePath('//api//auth/%73etup/'), '/api/auth/setup');
  assert.equal(normalizePath('/a%2Fb'), '/a%2Fb', '%2F bleibt kodiert');
  assert.deepEqual(apiParts('/api/spools/12'), ['spools', '12']);
  assert.notEqual(normalizePath('/api/x/'), '/api/x/', 'Gegenprobe: das Zeichen am Ende fällt weg');
});

test('R24: Kopfzeilen: Richtlinie für alles, ohne Skripte für SVG und statische Seiten', () => {
  const res = fakeRes();
  setSecurityHeaders(res);
  assert.match(res.headers['content-security-policy'], /script-src 'self'/);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
  assert.match(res.headers['content-security-policy'], /^default-src 'none'/, 'SVG: strenge Richtlinie');
  const plain = fakeRes();
  setSecurityHeaders(plain);
  plain.writeHead(200, { 'Content-Type': 'text/html' });
  assert.match(plain.headers['content-security-policy'], /script-src 'self'/, 'Gegenprobe: HTML behält die normale Richtlinie');
});

test('R24: Host-Prüfung gegen DNS-Rebinding und Zugriff von außen', () => {
  const db = { prepare: () => ({ get: () => ({ value: '"https://home.example.org"' }) }) };
  const auth = { userCount: () => 1, secure: () => false, external: () => ({ enabled: false }) };
  const sec = createRequestSecurity({ auth: /** @type {any} */ (auth), db: /** @type {any} */ (db), password: '' });
  assert.equal(sec.hostAllowed(fakeReq({ host: 'layerholm.local:3000' })), true);
  assert.equal(sec.hostAllowed(fakeReq({ host: 'home.example.org' })), true, 'eingetragene Adresse für QR-Codes');
  assert.equal(sec.hostAllowed(fakeReq({ host: 'evil.example.com' })), false, 'fremder öffentlicher Name');
  const res = fakeRes();
  assert.equal(sec.rejectRebinding(fakeReq({ host: 'evil.example.com' }), res, new URL('http://x/api/auth/setup')), true);
  assert.equal(res.code, 421);
  assert.equal(sec.rejectRebinding(fakeReq({ host: 'evil.example.com' }), fakeRes(), new URL('http://x/api/spools')), false, 'Gegenprobe: normale Wege prüft die Anmeldung');
  const out = fakeRes();
  assert.equal(sec.rejectExternal(fakeReq({}, '8.8.8.8'), out), true);
  assert.equal(out.code, 403);
});

test('R24: Gesamtpasswort: ohne Angabe 401, mit richtigem Passwort durch, ohne Passwort offen', () => {
  const auth = { userCount: () => 1, secure: () => false, external: () => ({ enabled: true }) };
  /**
   * Create a check with a password.
   * @param {string} password
   * @returns {(req: any, res: any) => boolean}
   */
  function make(password) {
    return createRequestSecurity({ auth: /** @type {any} */ (auth), db: /** @type {any} */ ({}), password }).checkAuth;
  }
  const good = `Basic ${Buffer.from('x:secret').toString('base64')}`;
  assert.equal(make('secret')(fakeReq({ authorization: good }), fakeRes()), true);
  const denied = fakeRes();
  assert.equal(make('secret')(fakeReq({}), denied), false);
  assert.equal(denied.code, 401);
  assert.equal(make('')(fakeReq({}), fakeRes()), true, 'Gegenprobe: ohne APP_PASSWORD ist alles offen');
});

/**
 * Send an API request through the chain.
 * @param {any} options fakes (me, allowed)
 * @param {{ method?: string, headers?: Record<string, string>, device?: boolean }} request
 * @returns {Promise<{ code: number, calls: string[] }>}
 */
async function runChain(options, { method = 'POST', headers = {}, device = false }) {
  const { calls, deps } = chainDeps(options);
  const res = fakeRes();
  await createApiChain(deps).handleApiRequest(/** @type {any} */ ({ method, headers }), res, new URL('http://x/api/spools'), device);
  return { code: res.code, calls };
}

test('R24: Anfragekette: Reihenfolge CSRF → Anmeldung → Rechte → Funktionssperre → Werkbank → Kern', async () => {
  const r = await runChain({ me: { name: 'a', role: 'admin' } }, { method: 'GET' });
  assert.deepEqual(r.calls, ['auth.userOf', 'allowed', 'feature-lock', 'stock-workshop', 'ai', 'core', 'table']);
});

test('R24: Anfragekette: fremde Seite 403, ohne Anmeldung 401, ohne Recht 403 – jeweils ohne weiter zu gehen', async () => {
  assert.deepEqual(await runChain({}, { headers: { 'sec-fetch-site': 'cross-site' } }), { code: 403, calls: [] });
  assert.deepEqual(await runChain({}, {}), { code: 401, calls: ['auth.userOf'] });
  const denied = await runChain({ me: { name: 'a', role: 'view' }, allowed: false }, {});
  assert.equal(denied.code, 403);
  assert.ok(!denied.calls.includes('feature-lock') && !denied.calls.includes('stock-workshop'), 'nach der Abweisung kommt nichts mehr');
  const ok = await runChain({ me: { name: 'a', role: 'admin' } }, {});
  assert.equal(ok.code === 401 || ok.code === 403, false, 'Gegenprobe: mit Anmeldung und Recht geht es durch');
});

test('R24: Gerät mit Schlüssel meldet sich nicht an: nur Funktionssperre und Kern, keine Werkbank', async () => {
  const r = await runChain({}, { device: true });
  assert.deepEqual(r.calls, ['feature-lock', 'ai', 'core', 'table']);
});

test('R24: interner Aufruf: Rechte des Aufrufers, /api/demo nie', () => {
  const { deps } = chainDeps();
  const { internalReject } = createApiChain(deps);
  assert.deepEqual(internalReject(null, 'GET', ['spools']), { status: 403, body: { error: 'Nicht erlaubt' } });
  assert.deepEqual(internalReject({ name: 'k', role: 'admin' }, 'POST', ['demo']), { status: 404, body: { error: 'Unbekannte Anfrage' } });
  assert.equal(internalReject({ name: 'k', role: 'admin' }, 'GET', ['spools']), null, 'Gegenprobe: erlaubter Weg');
});

test('R24: Körper-Grenzen: ohne Körper keine Grenze, mit Körper Leerlauf und Mindestrate', () => {
  const none = new FakeBodyReq({});
  bodyIdle(/** @type {any} */ (none));
  assert.deepEqual(none.timeouts, [], 'GET ohne Körper: keine Grenze');
  const withBody = new FakeBodyReq({ 'content-length': '10' });
  bodyIdle(/** @type {any} */ (withBody));
  assert.equal(withBody.timeouts.length, 1, 'mit Körper: Leerlauf gesetzt');
  withBody.emit('end');
  assert.equal(withBody.timeouts.length, 2, 'nach „end“ fällt die Grenze weg');
});

// ---------- bind plan ----------
// Unit tests: bindPlan (lib/http/listen-scope.js) – who decides which addresses the app binds to.

test('ohne Angaben: Heimnetz (0.0.0.0), änderbar', () => {
  const p = bindPlan({ env: {}, stored: undefined, container: false });
  assert.deepEqual([p.scope, p.hosts, p.locked, p.source], ['network', ['0.0.0.0'], false, 'default']);
});

test('Setup-Vorgabe LAYERHOLM_BIND_DEFAULT=local: nur 127.0.0.1 und ::1', () => {
  const p = bindPlan({ env: { LAYERHOLM_BIND_DEFAULT: 'local' }, stored: undefined, container: false });
  assert.deepEqual([p.scope, p.hosts, p.source], ['local', ['127.0.0.1', '::1'], 'setup']);
});

test('gespeicherte Einstellung schlägt die Setup-Vorgabe, in beide Richtungen', () => {
  assert.equal(bindPlan({ env: { LAYERHOLM_BIND_DEFAULT: 'local' }, stored: 'network', container: false }).scope, 'network');
  assert.equal(bindPlan({ env: {}, stored: 'local', container: false }).scope, 'local');
  assert.equal(bindPlan({ env: {}, stored: 'nonsense', container: false }).scope, 'network');
});

test('HOST schlägt alles und ist gesperrt', () => {
  const p = bindPlan({ env: { HOST: '127.0.0.1', LAYERHOLM_BIND_DEFAULT: '' }, stored: 'network', container: false });
  assert.deepEqual([p.scope, p.hosts, p.locked, p.source], ['local', ['127.0.0.1'], true, 'env']);
  assert.equal(bindPlan({ env: { HOST: '192.168.1.5' }, container: false }).scope, 'network');
});

test('Docker und Home Assistant bleiben im Heimnetz-Modus, auch bei local', () => {
  const p = bindPlan({ env: { LAYERHOLM_BIND_DEFAULT: 'local' }, stored: 'local', container: true });
  assert.deepEqual([p.scope, p.hosts, p.locked], ['network', ['0.0.0.0'], true]);
});

test('bindResetApply: flag file drops the stored scope once and is removed; without flag nothing happens', async () => {
  const { bindResetApply, BIND_RESET_FLAG } = await import('../../layerholm/lib/http/listen-scope.js');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = tempDir('bind-reset-');
  /** @type {string[][]} */
  const calls = [];
  const db = /** @type {any} */ ({ prepare: (/** @type {string} */ sql) => ({ run: (/** @type {string} */ ...a) => calls.push([sql, ...a]) }) });
  assert.equal(bindResetApply(db, dir), false);
  assert.equal(calls.length, 0, 'no flag: the stored choice stays');
  fs.writeFileSync(path.join(dir, BIND_RESET_FLAG), 'x');
  assert.equal(bindResetApply(db, dir), true);
  assert.deepEqual(calls, [['DELETE FROM settings WHERE key = ?', 'listen_scope']]);
  assert.equal(fs.existsSync(path.join(dir, BIND_RESET_FLAG)), false, 'flag removed');
  assert.equal(bindResetApply(db, dir), false, 'second start: nothing left to do');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('isContainer: LAYERHOLM_CONTAINER decides first, the add-on token counts, a plain host without markers is no container', async () => {
  const { isContainer } = await import('../../layerholm/lib/http/listen-scope.js');
  assert.equal(isContainer({ LAYERHOLM_CONTAINER: '1' }), true);
  assert.equal(isContainer({ LAYERHOLM_CONTAINER: '0', SUPERVISOR_TOKEN: 'x' }), false, '0 beats the token and the marker files');
  assert.equal(isContainer({ SUPERVISOR_TOKEN: 'x' }), true);
});
