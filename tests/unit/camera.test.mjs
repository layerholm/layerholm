// Cameras: one request at a time, faults, extra camera and time-lapse dropout

import test from 'node:test';
import assert from 'node:assert/strict';
import { createCameraGate, ERROR_AGE_MS } from '../../layerholm/lib/camera/camera-gate.js';
import childProcess from 'node:child_process';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { EventEmitter } from 'node:events';
import { ffmpegSingleFrame, snapshot } from '../../layerholm/lib/printers/bambu.js';
import { FFMPEG_MISSING } from '../../layerholm/lib/core/programs.js';
import { extraCameraImage, cameraUrlCheck } from '../../layerholm/lib/camera/extra-camera.js';
import vm from 'node:vm';
import { source, cut, pluralSource } from './browser-source.mjs';

// ---------- camera gate ----------
// Unit tests: camera gate (lib/camera/camera-gate.js): one request at a time, minimum gap, backoff, counters, off switch.
// Dummy instead of printer; the clock is advanced by hand.

const CFG = { id: 1, ip: '192.0.2.10', name: 'H2C' };
const IMAGE = Buffer.alloc(2000, 7);
/** Gate with a dummy; polls = number of real requests @returns {any} */
function build(setting = {}, behavior = async () => IMAGE) {
  let t = 1_000_000;
  const s = { polls: 0, clockFn: on, settingsFn: setting };
  /** Advance the clock. @param {number} [ms] @returns {number} */
  function on(ms = 0) { t += ms; return t; }
  /** Settings. @returns {Record<string, any>} */
  function settings() { return s.settingsFn; }
  /** Dummy of the printer. @param {Record<string, any>} c @returns {Promise<Buffer>} */
  async function printer(c) { s.polls++; return behavior(c, s.polls); }
  s.gate = createCameraGate({ getSettings: settings, now: on, fetchImage: printer });
  return s;
}

test('gleichzeitige Aufrufe teilen eine einzige Abfrage', async () => {
  let free; const wait = new Promise((r) => { free = r; });
  const s = build({}, async () => { await wait; return IMAGE; });
  const all = [s.gate.image(CFG), s.gate.image(CFG), s.gate.image(CFG)];
  free();
  const r = await Promise.all(all);
  assert.equal(s.polls, 1);
  assert.ok(r.every((b) => b === IMAGE));
});

test('Mindestabstand: innerhalb von 10 s dasselbe Bild, danach neu', async () => {
  const s = build();
  await s.gate.image(CFG); s.clockFn(9000); await s.gate.image(CFG);
  assert.equal(s.polls, 1);
  s.clockFn(2000); await s.gate.image(CFG);
  assert.equal(s.polls, 2);
});

test('Abstand ist einstellbar (camera_gap_s)', async () => {
  const s = build({ camera_gap_s: 60 });
  await s.gate.image(CFG); s.clockFn(30000); await s.gate.image(CFG);
  assert.equal(s.polls, 1);
});

test('Fehler: Pause mit wachsendem Abstand, Aufrufe in der Pause erreichen den Drucker nicht', async () => {
  const s = build({}, async () => { throw new Error('Kamera: timeout'); });
  await assert.rejects(s.gate.image(CFG), /timeout/);
  assert.equal(s.polls, 1);
  s.clockFn(5000);
  await assert.rejects(s.gate.image(CFG), /pausiert/); // 15 s pause, only 5 s passed
  assert.equal(s.polls, 1);
  s.clockFn(11000); // 16 s
  await assert.rejects(s.gate.image(CFG), /timeout/);
  assert.equal(s.polls, 2);
  s.clockFn(20000); // 2nd pause = 30 s, only 20 s passed
  await assert.rejects(s.gate.image(CFG), /pausiert/);
  assert.equal(s.polls, 2);
  const st = s.gate.status()[0];
  assert.equal(st.consecutive_errors, 2);
  assert.ok(st.pause_s > 0 && st.pause_s <= 30);
  assert.equal(st.rejected, 2);
  assert.match(st.last_error, /timeout/);
});

test('Erfolg nach Fehlern beendet die Pause und setzt den Zähler zurück', async () => {
  const s = build({}, async (c, n) => { if (n === 1) throw new Error('gone'); return IMAGE; });
  await assert.rejects(s.gate.image(CFG));
  s.clockFn(16000); await s.gate.image(CFG);
  assert.equal(s.gate.status()[0].consecutive_errors, 0);
  assert.equal(s.gate.status()[0].pause_s, 0);
});

test('Kamera testen (test: true) hebt die Pause auf und holt frisch', async () => {
  const s = build({}, async (c, n) => { if (n === 1) throw new Error('gone'); return IMAGE; });
  await assert.rejects(s.gate.image(CFG));
  await s.gate.image(CFG, { test: true });
  assert.equal(s.polls, 2);
});

test('abgeschaltet (camera_gate = 0): jeder Aufruf geht direkt zum Drucker', async () => {
  const s = build({ camera_gate: 0 });
  await s.gate.image(CFG); await s.gate.image(CFG);
  assert.equal(s.polls, 2);
});

test('zwei Drucker beeinflussen sich nicht', async () => {
  const s = build({}, async (c) => { if (c.ip === '192.0.2.11') throw new Error('off'); return IMAGE; });
  await assert.rejects(s.gate.image({ id: 2, ip: '192.0.2.11', name: 'B' }));
  await s.gate.image(CFG);
  assert.equal(s.polls, 2);
});

test('Backoff steigt höchstens auf 5 Minuten (Lauf 10, Mutant M5)', async () => {
  const s = build({}, async () => { throw new Error('timeout'); });
  for (let i = 0; i < 12; i++) { // 15 s, 30 s, ... - from the 6th error there would be more than 5 minutes of pause without a limit
    await assert.rejects(s.gate.image(CFG), /timeout|pausiert/);
    s.clockFn(24 * 3600 * 1000); // each time well after every pause has ended
  }
  const before = s.polls;
  await assert.rejects(s.gate.image(CFG), /timeout/); // pause over, real request, error again
  assert.equal(s.polls, before + 1);
  const st = s.gate.status()[0];
  assert.ok(st.consecutive_errors >= 12);
  assert.ok(st.pause_s <= 300 && st.pause_s > 290, `Pause höchstens 5 Minuten (${st.pause_s} s)`);
  s.clockFn(301 * 1000);
  await assert.rejects(s.gate.image(CFG), /timeout/);
  assert.equal(s.polls, before + 2, 'nach 5 Minuten wird wieder abgefragt');
});

test('Kamerafehler verschwinden aus der Statusliste, wenn der letzte Fehler 15 Minuten alt ist', async () => {
  const s = build({}, async () => { throw new Error('Kamera (Port 322) antwortet nicht'); });
  await assert.rejects(s.gate.image(CFG), /322/);
  assert.equal(s.gate.statusLines().length, 1);
  s.clockFn(ERROR_AGE_MS - 1000);
  assert.equal(s.gate.statusLines().length, 1, 'kurz vor Ablauf noch da');
  s.clockFn(2000);
  assert.equal(s.gate.statusLines().length, 0, 'nach 15 Minuten weg');
  assert.equal(s.gate.status()[0].consecutive_errors, 1, 'der Zähler selbst bleibt für die Diagnose');
});

test('ein neuer Fehler holt die Zeile zurück', async () => {
  const s = build({}, async () => { throw new Error('broken'); });
  await assert.rejects(s.gate.image(CFG), /broken/);
  s.clockFn(ERROR_AGE_MS + 1000);
  assert.equal(s.gate.statusLines().length, 0);
  await assert.rejects(s.gate.image(CFG), /broken/);
  assert.equal(s.gate.statusLines().length, 1);
});

test('Zurücksetzen gilt nur für den einen Drucker und hebt die Pause auf', async () => {
  const s = build({}, async () => { throw new Error('broken'); });
  const OTHER = { id: 2, ip: '192.0.2.11', name: 'Zweiter' };
  await assert.rejects(s.gate.image(CFG), /broken/);
  await assert.rejects(s.gate.image(OTHER), /broken/);
  assert.equal(s.gate.statusLines().length, 2);
  assert.equal(s.gate.reset(1), 1);
  const lines = s.gate.statusLines();
  assert.deepEqual(lines.map((z) => z.id), [2]);
  const one = s.gate.status().find((k) => k.id === 1);
  assert.equal(one.consecutive_errors, 0);
  assert.equal(one.pause_s, 0);
  assert.equal(s.gate.reset(99), 0, 'unbekannte ID ändert nichts');
});

test('Statuszeile: Bambu bekommt den Hinweis auf LAN-Liveview, der Sprung führt zur Druckerkarte', async () => {
  const s = build({}, async () => { throw new Error('Kamera (Port 322) antwortet nicht'); });
  await assert.rejects(s.gate.image({ ...CFG, iface: 'bambu' }), /322/);
  const [z] = s.gate.statusLines();
  assert.match(z.text, /LAN-Liveview/);
  assert.match(z.text, /Zurücksetzen/);
  assert.equal(z.hash, '#settings?g=printer&printer=1');
  const t = build({}, async () => { throw new Error('HTTP 500'); });
  await assert.rejects(t.gate.image({ id: 3, name: 'Zusatz', camera_url: 'http://192.0.2.50/snap' }), /500/);
  assert.doesNotMatch(t.gate.statusLines()[0].text, /LAN-Liveview/);
});

// ---------- camera faults ----------
// Cameras that fail: ffmpeg delivers nothing, half an image or does not start; the extra camera asks for a login or breaks off.
// The reason is named in German and no half image is taken. ffmpeg is a stand-in in place of child_process.spawn.

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7), Buffer.from([0xff, 0xd9])]);

/** Run the single image fetch against a stand-in that writes out/err and ends with code, or fails to start with errorCode. */
async function frame({ out = null, err = '', code = 0, errorCode = '', hangs = false }) {
  const realSpawn = childProcess.spawn, before = process.env.LAYERHOLM_FFMPEG;
  process.env.LAYERHOLM_FFMPEG = process.execPath; // an existing full path, so the program counts as present on every system
  childProcess.spawn = /** @type {any} */ (() => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true });
    if (!hangs) setImmediate(() => {
      if (errorCode) return child.emit('error', Object.assign(new Error(`spawn ${errorCode}`), { code: errorCode }));
      if (out) child.stdout.emit('data', out);
      if (err) child.stderr.emit('data', Buffer.from(err));
      return child.emit('close', code);
    });
    return child;
  });
  syncBuiltinESMExports();
  try { return await ffmpegSingleFrame('rtsp://127.0.0.1:1/x', hangs ? 30 : 60000); } finally {
    childProcess.spawn = realSpawn;
    syncBuiltinESMExports();
    if (before === undefined) delete process.env.LAYERHOLM_FFMPEG; else process.env.LAYERHOLM_FFMPEG = before;
  }
}

test('ffmpeg: a finished image passes, half an image and no image are named', async () => {
  assert.equal((await frame({ out: JPEG })).length, JPEG.length);
  await assert.rejects(frame({ out: JPEG.subarray(0, 2000), err: 'x\nConnection reset', code: 1 }),
    { message: 'Kamera (Port 322): ffmpeg hat ein unvollständiges Bild geliefert (Connection reset)' });
  await assert.rejects(frame({ err: 'Invalid data found', code: 1 }), { message: 'Kamera (Port 322): ffmpeg hat kein Bild geliefert (Invalid data found)' });
  await assert.rejects(frame({ code: 1 }), { message: 'Kamera (Port 322): ffmpeg hat kein Bild geliefert (Ende 1)' });
});

test('ffmpeg: the time limit is marked, so that the message can name a slow camera', async () => {
  await assert.rejects(frame({ hangs: true }), { message: 'Kamera (Port 322) antwortet nicht', code: 'IMAGE_TIME_UP' });
});

test('ffmpeg: missing or not startable', async () => {
  await assert.rejects(frame({ errorCode: 'ENOENT' }), { message: FFMPEG_MISSING });
  await assert.rejects(frame({ errorCode: 'EACCES' }), { message: 'ffmpeg lässt sich nicht starten (EACCES)' });
});

test('extra camera: wrong login and a transfer that breaks off', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/locked') return res.writeHead(401).end();
    res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': '50000' });
    return res.write(JPEG, () => res.destroy());
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // the advice has to be something the address check accepts: never "name:passwort@", but parameters
    await assert.rejects(extraCameraImage(`${base}/locked`), { message: /verlangt eine Anmeldung \(HTTP 401\)\. name:passwort@ .* geht nicht\..*\?user=…&password=…/ });
    assert.throws(() => cameraUrlCheck('http://name:secret@192.168.1.50/x'), /ohne name:passwort@/);
    assert.equal(cameraUrlCheck('http://192.168.1.50/x?user=a&password=b'), 'http://192.168.1.50/x?user=a&password=b');
    await assert.rejects(extraCameraImage(`${base}/half`), { message: 'Zusatzkamera: Bild kam nicht vollständig an (Übertragung abgebrochen)' });
  } finally { server.closeAllConnections(); server.close(); }
});

// ---------- extra camera ----------
// Unit test: extra camera per printer (lib/camera/extra-camera.js, feature "extra_camera"): check the address, fetch a single image,
// no redirect, only real images (snapshot() in lib/printers/bambu.js). Only a local test server (127.0.0.1), never real cameras.

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000, 7)]);

test('Adresse: gültige Kamera-Adressen, ungültige abgelehnt', () => {
  assert.equal(cameraUrlCheck(''), '');
  assert.equal(cameraUrlCheck('  http://192.168.1.50/?action=snapshot '), 'http://192.168.1.50/?action=snapshot');
  assert.equal(cameraUrlCheck('https://kamera.local:8443/snap.jpg'), 'https://kamera.local:8443/snap.jpg');
  for (const wrong of ['ftp://192.168.1.50/x', 'http://nutzer:geheim@192.168.1.50/x', 'javascript:alert(1)', '192.168.1.50/snap',
    'http://192.168.1.50/x#y', 'http://192.168.1.50:99999/x', `http://a.local/${'x'.repeat(400)}`]) {
    assert.throws(() => cameraUrlCheck(wrong), /Zusatzkamera/, wrong);
  }
});

test('Einzelbild holen: Bild ja, Weiterleitung und kein Bild nein', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/redirect') { res.writeHead(302, { location: 'http://localhost:9/secret' }); return res.end(); }
    if (req.url === '/page') { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end('<html>internal page</html>'.padEnd(800, ' ')); }
    if (req.url === '/missing') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/png' });
    res.end(PNG);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await extraCameraImage(`${base}/image`)).length, PNG.length);
    await assert.rejects(extraCameraImage(`${base}/redirect`), /nicht erreichbar/);
    await assert.rejects(extraCameraImage(`${base}/missing`), /HTTP 404/);
    // via snapshot(): replaces the printer's camera (also without a printer IP), checks the image signature
    assert.equal((await snapshot({ iface: 'bambu', ip: '', code: '', camera_url: `${base}/image` })).length, PNG.length);
    await assert.rejects(snapshot({ iface: 'moonraker', ip: '127.0.0.1:9', camera_url: `${base}/page` }), /kein gültiges Bild/);
  } finally {
    server.close();
  }
});

// ---------- timelapse dropout ----------
// The settings show the last camera dropout of the time-lapse when there was one. Control: before, the status had the value
// (lib/camera/timelapse.js) and no page showed it.

const ctx = vm.createContext({ esc: (v) => String(v).replace('<', '&lt;'), fmtDateTime: String });
vm.runInContext(pluralSource(), ctx);
vm.runInContext(cut(source('settings-events.js'), 'function settingsEvTimelapseStateHtml'), ctx);
const BASE = { ffmpeg: true, recording: [], mb: 12 };

test('dropout shown with numbers and reason, nothing without one', () => {
  assert.equal(ctx.settingsEvTimelapseStateHtml({ ...BASE, last_dropout: null }), '12 MB belegt');
  const text = ctx.settingsEvTimelapseStateHtml({ ...BASE, last_dropout: { time: '23.12.2026 10:00', failed: 3, attempts: 40, text: 'Zeit <abgelaufen>' } });
  assert.match(text, /Letzter Aussetzer: 23\.12\.2026 10:00, 3 von 40 Bildern fehlten \(Zeit &lt;abgelaufen>\)/);
});

test('a video that was not made names the reason and where the images are', () => {
  vm.runInContext(cut(source('settings-events.js'), 'function settingsEvTimelapseFailureHtml'), ctx);
  const text = ctx.settingsEvTimelapseStateHtml({ ...BASE, last_failure: { time: '23.12.2026 10:00', name: 'Vase <1>', text: 'ffmpeg ist abgebrochen (x)', frames: 30,
    folder: 'kept-5-1' } });
  assert.match(text, /Kein Video für Vase &lt;1> \(23\.12\.2026 10:00\): ffmpeg ist abgebrochen \(x\)\./);
  assert.match(text, /30 Bilder liegen noch im Datenordner unter timelapse\/kept-5-1\./);
});
