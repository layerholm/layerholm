// Probe of the live page (port 8000) on Creality K2: start page plus embedded scripts, redirect only on the same host and port,
// K2 family with 200 is enough, limits for size, count and time. fetch is a dummy (never a real network), printers in the test network 192.0.2.x.
// Counter-check: without script reading, without origin check, with 6 scripts or without the model rule one test each turns red (see report k2live).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { probeNow, liveOnlyOr, liveVideoUrl, isK2Family, recordLiveProbe, resetLiveCache, LiveOnlyError, LIVE_MARKS } from '../../layerholm/lib/printers/adapters/camera-live.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';
import { subscribe, keyPrinter } from '../../layerholm/lib/printers/printer-listener.js';
import { createCameraGate } from '../../layerholm/lib/camera/camera-gate.js';

const HOST = '192.0.2.20', BASE = `http://${HOST}:7125`, PAGE = `http://${HOST}:8000/`;
const realFetch = globalThis.fetch;
/** @type {string[]} */ let calls = [];
/** @type {Record<string, () => Response|Promise<Response>>} */ let routes = {};
/** Response as HTML. @param {string} body @param {number} [status] @returns {Response} */
const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
/** Redirect. @param {string} to @param {number} [status] @returns {Response} */
const moved = (to, status = 302) => new Response(null, { status, headers: { location: to } });
/** Script with this text. @param {string} body @returns {Response} */
const js = (body) => new Response(body, { status: 200, headers: { 'content-type': 'text/javascript' } });
/** Source text of a page with script references. @param {...string} srcs @returns {string} */
const withScripts = (...srcs) => `<html><body>Video${srcs.map((x) => `<script src="${x}"></script>`).join('')}</body></html>`;

/** Log of the dummy: nothing. @returns {void} */
function quiet() { /* no log in the test */ }
/** Define the response for an address. @param {string} url @param {() => Response|Promise<Response>} make @returns {void} */
function serve(url, make) { routes[url] = make; }

beforeEach(() => {
  calls = []; routes = {}; resetLiveCache();
  globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ init) => {
    const u = String(typeof input === 'string' ? input : input.url);
    calls.push(u);
    const f = routes[u];
    if (!f) return new Response('nicht da', { status: 404 });
    return init && init.signal ? Promise.race([f(), new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('Frist'))))]) : f();
  });
});
afterEach(() => { globalThis.fetch = realFetch; });

test('Kennzeichen nur im Skript: Startseite ohne Kennzeichen, Skript hat es', async () => {
  serve(PAGE, () => html(withScripts('/js/app.js')));
  serve(`http://${HOST}:8000/js/app.js`, () => js('const pc = new RTCPeerConnection();'));
  const p = await probeNow(BASE);
  assert.deepEqual(p?.marks, ['rtcpeerconnection']);
  assert.deepEqual(p?.scripts, ['/js/app.js']);
  assert.equal(await liveVideoUrl(BASE), PAGE);
});
test('Gegenprobe: dieselbe Seite ohne Kennzeichen im Skript ist keine Live-Seite', async () => {
  serve(PAGE, () => html(withScripts('/js/app.js')));
  serve(`http://${HOST}:8000/js/app.js`, () => js('console.log(1)'));
  assert.equal(await liveVideoUrl(BASE), null);
  assert.deepEqual((await probeNow(BASE))?.marks, []);
});
test('jedes Kennzeichen zählt, Groß und Klein egal', async () => {
  for (const mark of LIVE_MARKS) {
    serve(PAGE, () => html(`<p>${mark.toUpperCase()}</p>`));
    assert.ok((await probeNow(BASE))?.marks.length, `Kennzeichen ${mark}`);
  }
  serve(PAGE, () => html('<p>Kamera</p>'));
  assert.deepEqual((await probeNow(BASE))?.marks, []);
});
test('Weiterleitung am selben Rechner und Port: bis 2 gefolgt, die dritte nicht', async () => {
  serve(PAGE, () => moved('/a'));
  serve(`http://${HOST}:8000/a`, () => moved('/b'));
  serve(`http://${HOST}:8000/b`, () => html('go2rtc'));
  const p = await probeNow(BASE);
  assert.equal(p?.status, 200); assert.equal(p?.redirects, 2); assert.deepEqual(p?.marks, ['go2rtc']);
  serve(`http://${HOST}:8000/b`, () => moved('/c'));
  serve(`http://${HOST}:8000/c`, () => html('go2rtc'));
  const q = await probeNow(BASE);
  assert.equal(q?.status, 302); assert.deepEqual(q?.marks, []); assert.ok(!calls.includes(`http://${HOST}:8000/c`), 'dritte Weiterleitung nicht gefolgt');
});
test('Weiterleitung auf anderen Rechner oder anderen Port wird nicht gefolgt', async () => {
  for (const to of ['http://203.0.113.9:8000/', `http://${HOST}:9000/`, `http://${HOST}/`, 'http://localhost:8000/', 'https://' + HOST + ':8000/']) {
    calls = [];
    serve(PAGE, () => moved(to));
    serve(to, () => html('webrtc_local'));
    const p = await probeNow(BASE);
    assert.deepEqual(p?.marks, [], to);
    assert.ok(!calls.includes(to), `nicht abgerufen: ${to}`);
  }
});
test('K2-Familie: Standbild ohne Bild und Seite antwortet 200 gilt als Live-Seite, ohne Kennzeichen', async () => {
  serve(PAGE, () => html('<html>Nichts Besonderes</html>'));
  for (const h of ['K2', 'K2PLUS', 'K2PRO', 'K2 Plus', 'Creality K2 Pro', 'K2-Fiete']) assert.equal(await liveVideoUrl(BASE, [h]), PAGE, h);
  const e = await liveOnlyOr(new Error('Kamera: HTTP 404'), BASE, ['K2PLUS']);
  assert.ok(e instanceof LiveOnlyError && e.liveUrl === PAGE);
});
test('Gegenprobe: andere Modelle bleiben ohne Kennzeichen ein Fehler', async () => {
  serve(PAGE, () => html('<html>Nichts Besonderes</html>'));
  for (const h of ['COREXY', 'K1', 'K25', 'Hi', '', undefined]) {
    assert.equal(isK2Family([h]), false, String(h));
    const err = new Error('Kamera: HTTP 404');
    assert.equal(await liveOnlyOr(err, BASE, [h]), err);
    assert.equal(/** @type {any} */ (err).liveTip, undefined);
  }
});
test('K2-Familie, aber Port 8000 antwortet nicht mit 200: Fehler, mit Tipp', async () => {
  serve(PAGE, () => html('gone', 404));
  const err = new Error('Kamera: HTTP 404');
  assert.equal(await liveOnlyOr(err, BASE, ['K2']), err);
  assert.equal(/** @type {any} */ (err).liveTip, PAGE); // only the error carries the address, the status shows a template
});
test('Fehler ohne Bild-Bezug (Drucker aus) bleibt unverändert und fragt Port 8000 nicht', async () => {
  const err = new Error('Kamera: Drucker nicht erreichbar');
  assert.equal(await liveOnlyOr(err, BASE, ['K2']), err);
  assert.equal(calls.length, 0);
});
test('Skripte anderer Ursprünge werden nicht geladen', async () => {
  const foreign = ['http://203.0.113.9/x.js', '//evil.example/x.js', `http://${HOST}:9000/y.js`, `http://${HOST}/z.js`, `https://${HOST}:8000/s.js`,
    'javascript:alert(1)', 'data:text/javascript,x'];
  serve(PAGE, () => html(withScripts(...foreign, '/own.js')));
  for (const f of foreign) serve(f, () => js('webrtc_local'));
  serve(`http://${HOST}:8000/own.js`, () => js('nothing'));
  const p = await probeNow(BASE);
  assert.deepEqual(p?.marks, []); assert.deepEqual(p?.scripts, ['/own.js']);
  assert.deepEqual(calls.filter((c) => c !== PAGE && !c.endsWith('/own.js')), [], 'nur Seite und eigenes Skript abgerufen');
});
test('Skript ohne Weiterleitung: eine Weiterleitung des Skripts wird nicht gefolgt', async () => {
  serve(PAGE, () => html(withScripts('/a.js')));
  serve(`http://${HOST}:8000/a.js`, () => moved('/b.js'));
  serve(`http://${HOST}:8000/b.js`, () => js('webrtc_local'));
  assert.deepEqual((await probeNow(BASE))?.marks, []);
  assert.ok(!calls.includes(`http://${HOST}:8000/b.js`));
});
test('Grenze: höchstens 5 Skripte', async () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => `/${n}.js`);
  serve(PAGE, () => html(withScripts(...names, '/a.js')));
  for (const n of names) serve(`http://${HOST}:8000${n}`, () => js(n === '/f.js' ? 'webrtc_local' : 'x'));
  const p = await probeNow(BASE);
  assert.equal(p?.scripts.length, 5); assert.deepEqual(p?.marks, []);
  assert.ok(!calls.includes(`http://${HOST}:8000/f.js`));
});
test('Grenze: Skript und Startseite werden nur bis 256 KB gelesen', async () => {
  const KB = 1024, filler = 'x'.repeat(256 * KB);
  serve(PAGE, () => html(`${withScripts('/gross.js', '/small.js')}`));
  serve(`http://${HOST}:8000/gross.js`, () => js(`${filler}webrtc_local`));
  serve(`http://${HOST}:8000/small.js`, () => js(`${'x'.repeat(250 * KB)}webrtc_local`));
  assert.ok((await probeNow(BASE))?.marks.includes('webrtc_local'), 'Kennzeichen innerhalb der Grenze (klein.js) gefunden');
  serve(`http://${HOST}:8000/small.js`, () => js('x'));
  assert.deepEqual((await probeNow(BASE))?.marks, [], 'Kennzeichen hinter 256 KB (gross.js) nicht gelesen');
  serve(PAGE, () => html(`${filler}webrtc_local`));
  const p = await probeNow(BASE);
  assert.deepEqual(p?.marks, []); assert.equal(p?.length, 256 * KB);
});
test('Grenze: ein endloser Strom wird nach der Grenze abgebrochen', async () => {
  let pulled = 0;
  /** Next chunk of the endless stream. @param {ReadableStreamDefaultController} c @returns {void} */
  function pull(c) { pulled += 65536; c.enqueue(new Uint8Array(65536)); }
  serve(PAGE, () => new Response(new ReadableStream({ pull }), { status: 200 }));
  const p = await probeNow(BASE);
  assert.equal(p?.length, 256 * 1024); assert.ok(pulled <= 256 * 1024 + 4 * 65536, `gezogen ${pulled}`);
});
test('Grenze: Gesamtfrist, auch wenn die Seite nie antwortet', async () => {
  serve(PAGE, () => new Promise(() => {}));
  const t = Date.now(), p = await probeNow(BASE, { totalMs: 300 });
  assert.ok(Date.now() - t < 2000, 'nach der Frist zurück'); assert.equal(p?.status, null); assert.deepEqual(p?.marks, []);
});
test('Grenze: hängt nur ein Skript, zählt der Fund der Startseite', async () => {
  serve(PAGE, () => html(`${withScripts('/h.js')}go2rtc`));
  serve(`http://${HOST}:8000/h.js`, () => new Promise(() => {}));
  const t = Date.now(), p = await probeNow(BASE, { totalMs: 300 });
  assert.ok(Date.now() - t < 2000); assert.deepEqual(p?.marks, ['go2rtc']);
});
test('Drucker auf diesem Rechner (Loopback): keine Probe, kein Zugriff', async () => {
  assert.equal(await probeNow('http://127.0.0.1:7125'), null); assert.equal(await probeNow('kein url'), null);
  assert.equal(calls.length, 0);
});
test('Diagnose: Status, Länge, Kennzeichen, Skript-Pfade; kein Seiteninhalt, keine Adresse', async () => {
  serve(PAGE, () => html(`${withScripts('/js/app.js?token=secret')}Secret page text`));
  serve(`http://${HOST}:8000/js/app.js`, () => js('go2rtc'));
  /** @type {any[]} */ const got = [];
  await recordLiveProbe(BASE, (b, path, answer) => got.push({ b, path, answer }));
  assert.equal(got.length, 1); assert.equal(got[0].path, 'camera/live-probe');
  assert.deepEqual(Object.keys(got[0].answer).sort(), ['length', 'marks', 'redirects', 'scripts', 'status']);
  const text = JSON.stringify(got[0].answer);
  assert.ok(!text.includes(HOST) && !text.includes('Secret') && !text.includes('secret'), text);
  assert.deepEqual(got[0].answer.scripts, ['/js/app.js']); assert.equal(got[0].answer.status, 200);
});
test('Zwischenspeicher: ein Fund gilt, der zweite Aufruf fragt nicht noch einmal', async () => {
  serve(PAGE, () => html('webrtc'));
  await liveVideoUrl(BASE); const n = calls.length; await liveVideoUrl(BASE);
  assert.equal(n, calls.length);
});

test('Status: Tipp bei K2 mit Fehler, ohne Adresse; nach Erkennung sofort weg und Zähler zurück', async () => {
  let mode = 'error';
  /** Camera fetch of the dummy: first error with tip, then live hint. @returns {Promise<Buffer>} */
  async function fetchImage() {
    if (mode === 'error') throw Object.assign(new Error('Kamera: HTTP 404'), { liveTip: PAGE });
    throw new LiveOnlyError(PAGE);
  }
  const gate = createCameraGate({ now: Date.now, log: quiet, fetchImage });
  const cfg = { id: 7, name: 'K2-Fiete', ip: HOST, iface: 'moonraker' };
  await assert.rejects(gate.image(cfg), /HTTP 404/);
  const lines = gate.statusLines();
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /Live-Bild am Drucker: http:\/\/<Drucker>:8000\/ im Browser öffnen/);
  assert.ok(!lines[0].text.includes(HOST));
  mode = 'live';
  await assert.rejects(gate.image(cfg, { test: true }), (e) => /** @type {any} */ (e).kind === 'live_only');
  assert.deepEqual(gate.statusLines(), []); assert.equal(gate.status()[0].consecutive_errors, 0); assert.equal(gate.status()[0].pause_s, 0);
});
test('Status: ohne Tipp bleibt der Hinweis wie bisher', async () => {
  /** Camera fetch of the dummy: always HTTP 404. @returns {Promise<Buffer>} */
  async function fetchImage() { throw new Error('Kamera: HTTP 404'); }
  const gate = createCameraGate({ now: Date.now, log: quiet, fetchImage });
  await assert.rejects(gate.image({ id: 8, name: 'Voron', ip: HOST, iface: 'moonraker' }), /HTTP 404/);
  assert.match(gate.statusLines()[0].text, /Adresse und Anbindung der Kamera prüfen/);
  assert.ok(!/Live-Bild/.test(gate.statusLines()[0].text));
});
test('Diagnose Creality: rediscover hält Kameraprüfung und Probe von Port 8000 fest (nur Pfade, keine Adresse)', async () => {
  serve(PAGE, () => html(withScripts('/live.js')));
  serve(`http://${HOST}:8000/live.js`, () => js('video-rtc'));
  /** @type {{ source: string, data: any }[]} */ const got = [];
  const off = subscribe(keyPrinter(5), (source, data) => got.push({ source, data }));
  /** Printer settings. @returns {Record<string, any>} */
  function getConfig() { return { id: 5, ip: HOST, name: 'K2-Fiete', model: 'COREXY' }; }
  const conn = /** @type {any} */ (createCreality({ getConfig, log: /** @type {any} */ ({}) }));
  conn.rediscover();
  for (let i = 0; i < 6000 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  off();
  const check = got.find((g) => g.source === 'camera/check'), live = got.find((g) => g.source === 'camera/live-probe');
  assert.equal(check?.data.kind, 'webrtc'); assert.equal(check?.data.k2_family, true);
  assert.deepEqual(live?.data.marks, ['video-rtc']); assert.deepEqual(live?.data.scripts, ['/live.js']); assert.equal(live?.data.status, 200);
  assert.ok(!JSON.stringify(got).includes(HOST));
});
test('Diagnose: Drucker auf diesem Rechner wird als nicht geprüft vermerkt', async () => {
  /** @type {any[]} */ const got = [];
  await recordLiveProbe('http://127.0.0.1:7125', (b, path, answer) => got.push({ path, answer }));
  assert.equal(got[0].path, 'camera/live-probe'); assert.equal(got[0].answer.not_checked, true); assert.equal(calls.length, 0);
});
