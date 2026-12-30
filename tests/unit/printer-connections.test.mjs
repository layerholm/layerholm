// Printers over HTTP: limits, faults and switching

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isOnPrinter, isLoopback, readWithLimit, httpClient, MAX_SLOTS } from '../../layerholm/lib/printers/adapters/common.js';
import { createMoonraker } from '../../layerholm/lib/printers/adapters/moonraker.js';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { waitUntil } from '../helpers.mjs';
import { createRaise3D } from '../../layerholm/lib/printers/adapters/raise3d.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import { printerControl, printerControlLogged } from '../../layerholm/lib/printers/print-control.js';
import { send, sendToPrinter } from '../../layerholm/lib/printers/print-send.js';

// ---------- printer limits ----------
// Unit test: limits of the printer connections (lib/printers/adapters/common.js) from test run 4 –
// camera image is read only up to 10 MB, addresses only at the printer itself, no redirect to another machine.
// Only local test servers (127.0.0.1), never real printers.

test('isOnPrinter: gleicher Rechner zählt, Port egal, fremder Rechner nicht', () => {
  assert.equal(isOnPrinter('http://192.168.1.20/webcam/?action=snapshot', 'http://192.168.1.20:7125'), true);
  assert.equal(isOnPrinter('https://Drucker.local/x', 'http://drucker.local'), true);
  assert.equal(isOnPrinter('http://169.254.169.254/latest/meta-data', 'http://192.168.1.20:7125'), false);
  assert.equal(isOnPrinter('http://192.168.1.21/snap', 'http://192.168.1.20'), false);
  assert.equal(isOnPrinter('kein url', 'http://192.168.1.20'), false);
  // N-A: only http(s)
  assert.equal(isOnPrinter('ftp://192.168.1.20/x', 'http://192.168.1.20'), false);
  assert.equal(isOnPrinter('file:///etc/passwd', 'http://192.168.1.20'), false);
  // N-B: printer on this machine itself – only exactly this address including port, no other services of the server
  assert.equal(isOnPrinter('http://127.0.0.1:7125/webcam', 'http://127.0.0.1:7125'), true);
  assert.equal(isOnPrinter('http://127.0.0.1:3000/api/settings', 'http://127.0.0.1:7125'), false);
  assert.equal(isOnPrinter('http://localhost/', 'http://localhost:7125'), false);
  assert.equal(isOnPrinter('http://[::1]:22/', 'http://[::1]:7125'), false);
});

test('readWithLimit: kleines Bild ganz, zu großes abgebrochen', async () => {
  const small = await readWithLimit(new Response(Buffer.alloc(2000, 1)), 5000);
  assert.equal(small.length, 2000);
  await assert.rejects(readWithLimit(new Response(Buffer.alloc(6000, 1)), 5000), /zu groß/);
  const announced = new Response(Buffer.alloc(10), { headers: { 'content-length': '999999999' } });
  await assert.rejects(readWithLimit(announced, 5000), /zu groß/);
  assert.equal((await readWithLimit(new Response(null), 5000)).length, 0);
});

test('Weiterleitung auf einen anderen Rechner wird abgelehnt, am Drucker selbst nicht', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/foreign') { res.writeHead(302, { location: 'http://localhost:9/secret' }); return res.end(); }
    if (req.url === '/own') { res.writeHead(302, { location: '/target' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = httpClient(() => base, () => ({ apiKey: 'test' }));
  try {
    await assert.rejects(client.request('/foreign'), /anderen Rechner/);
    assert.deepEqual(await client.request('/own'), { ok: true });
  } finally {
    server.close();
  }
});

test('isLoopback: auch andere Schreibweisen für diesen Rechner', () => {
  for (const h of ['localhost', 'localhost.', 'LOCALHOST', 'printer.localhost', '127.0.0.1', '127.1.2.3', '0.0.0.0', '[::1]', '[::]',
    new URL('http://[::ffff:127.0.0.1]/').hostname, new URL('http://[::ffff:0.0.0.0]/').hostname]) assert.equal(isLoopback(h), true, h);
  for (const h of ['192.168.1.20', 'printer.local', 'localhost.example.com', new URL('http://[::ffff:192.168.1.20]/').hostname, '[fe80::1]'])
    assert.equal(isLoopback(h), false, h);
});

test('isOnPrinter: Umwege über andere Namen für diesen Rechner zählen nicht (B2)', () => {
  assert.equal(isOnPrinter('http://localhost.:8080/', 'http://localhost.:7125'), false, 'anderer Port am Server selbst');
  assert.equal(isOnPrinter('http://[::ffff:127.0.0.1]:8080/', 'http://[::ffff:127.0.0.1]:7125'), false);
  assert.equal(isOnPrinter('http://localhost.:7125/webcam', 'http://localhost.:7125'), true, 'genau der Drucker am Server');
  assert.equal(isOnPrinter('http://drucker.localhost/x', 'http://192.168.1.20'), false);
  assert.equal(isOnPrinter('http://[::ffff:7f00:1]/x', 'http://192.168.1.20'), false);
});

// ---------- http printer limits ----------
// Faked Klipper/OctoPrint/PrusaLink printers (01.12., like A8c-01/A2-21 for Creality): messages go through the same
// limits as for Bambu and Creality (texts 16 KB, lists 256, whole 1 MB), the MMU gate count from the printer is limited.
// Call: node --test tests/unit/

/** Swallow the log (the connection would otherwise report every discarded value) */
const nothing = () => {};
const STILL = { error: nothing, log: nothing };
const LONG = JSON.stringify('A'.repeat(4 * 1024 * 1024));
const MANY = JSON.stringify(Array.from({ length: 200000 }, (_, i) => `x${i}`));

/**
 * Dependencies of the connection for a fake printer on 127.0.0.1 (all features on, log silent).
 * @param {number} port
 * @param {(r: any) => void} remember receives every message
 * @returns {object}
 */
function fakeDeps(port, remember) {
  const cfg = { ip: `127.0.0.1:${port}`, enabled: true, code: 'k' };
  return { getConfig: () => cfg, onReport: remember, feat: () => true, log: STILL };
}

/**
 * Start a fake printer, let the connection run until the first message.
 * @param {(cfg: object) => { start: () => void, stop: () => void }} build Connection with deps
 * @param {(url: string) => string} answer JSON text per path
 * @returns {Promise<Record<string, any>|null>} first message
 */
async function firstMessage(build, answer) {
  const srv = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(answer(String(req.url))); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(null)));
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  /** @type {Record<string, any>|null} */ let rep = null;
  const a = build(fakeDeps(port, (r) => { rep = r; }));
  a.start();
  await waitUntil(() => rep, 60000, 100);
  a.stop(); srv.close(); srv.closeAllConnections?.();
  return rep;
}

test('Klipper: 10 Mio. MMU-Tore und riesige Listen → begrenzte Fächer, Meldung klein', async () => {
  const rep = await firstMessage((d) => createMoonraker(/** @type {any} */ (d)), (u) => {
    if (u.startsWith('/printer/objects/list')) return '{"result":{"objects":["print_stats","virtual_sdcard","extruder","heater_bed","mmu"]}}';
    if (u.startsWith('/printer/objects/query')) return `{"result":{"status":{"print_stats":{"state":"printing","filename":"teil.gcode","print_duration":1},`
      + `"virtual_sdcard":{"progress":0.5},"extruder":{"temperature":215,"target":220},"heater_bed":{"temperature":60,"target":60},`
      + `"mmu":{"gate":2,"num_gates":10000000,"gate_material":${MANY},"gate_color":${MANY},"gate_status":[1,1]}}}}`;
    return '{"result":{}}';
  });
  assert.ok(rep, 'Meldung kommt an');
  const compartments = rep.print.ams.ams.flatMap((/** @type {any} */ u) => u.tray);
  assert.ok(compartments.length <= MAX_SLOTS, `höchstens ${MAX_SLOTS} Fächer (${compartments.length})`);
  assert.ok(JSON.stringify(rep).length < 1024 * 1024, 'Meldung unter 1 MB');
});

test('PrusaLink: 4-MB-Dateiname wird auf 16 KB gekürzt', async () => {
  const rep = await firstMessage((d) => createPrusaLink(/** @type {any} */ (d)), (u) => {
    if (u.startsWith('/api/v1/status')) return '{"printer":{"state":"PRINTING","temp_nozzle":215,"target_nozzle":215,"temp_bed":60,"target_bed":60},'
      + '"job":{"id":1,"progress":50,"time_remaining":60,"time_printing":10}}';
    if (u.startsWith('/api/v1/job')) return `{"id":1,"file":{"name":${LONG},"display_name":${LONG},"path":"/usb"},"progress":50}`;
    return '{}';
  });
  assert.ok(rep, 'Meldung kommt an');
  const longest = Math.max(...Object.values(rep.print).filter((v) => typeof v === 'string').map((v) => v.length));
  assert.ok(longest <= 16 * 1024, `längster Text ${longest} Zeichen`);
});

test('OctoPrint: Liste mit 200 000 Einträgen im Dateinamen → Meldung klein', async () => {
  const rep = await firstMessage((d) => createOctoPrint(/** @type {any} */ (d)), (u) => {
    if (u.startsWith('/api/job')) {
      return `{"job":{"file":{"name":${MANY},"path":"a","origin":"local"}},"progress":{"completion":50,"printTime":1,"printTimeLeft":60},`
        + '"state":"Printing"}';
    }
    if (u.startsWith('/api/printer')) {
      return '{"state":{"text":"Printing","flags":{"printing":true}},"temperature":{"tool0":{"actual":210,"target":215},'
        + '"bed":{"actual":60,"target":60}}}';
    }
    return '{}';
  });
  assert.ok(rep, 'Meldung kommt an');
  assert.ok(JSON.stringify(rep).length < 100 * 1024, `Meldung ${JSON.stringify(rep).length} Zeichen`);
});

// ---------- raise3d faults ----------
// Raise3D that fails: an error status and an answer that breaks off are named as such, not as "wrong interface". Stand-in on 127.0.0.1.

/** Connect to a printer that answers every request with respond(); returns the error the app shows. */
async function errorOf(respond) {
  const server = http.createServer((req, res) => respond(res));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  /** Silent log. */
  const r3 = createRaise3D({ getConfig: () => ({ ip: `127.0.0.1:${server.address().port}`, code: 'x', enabled: true }), onReport: () => {}, log: { error() {}, log() {} } });
  r3.start();
  try {
    await waitUntil(() => !!r3.live().error, 20000);
    return r3.live().error;
  } finally { r3.stop(); server.closeAllConnections(); server.close(); }
}

test('HTTP error of the printer', async () => {
  assert.match(await errorOf((res) => res.writeHead(500).end()), /Der Drucker meldet einen Fehler \(HTTP 500\)/);
});

test('answer that breaks off', async () => {
  const text = await errorOf((res) => { res.writeHead(200, { 'content-type': 'application/json', 'content-length': '500' }); res.write('{"status":1,', () => res.destroy()); });
  assert.match(text, /Antwort des Druckers kam nicht vollständig an/);
});

// ---------- printer switching http ----------
// Printers that are controlled and fed over HTTP, against a stand-in on this machine: what reaches the printer when somebody presses
// pause, resume, stop or sends a file, that the API key stays on that address, and that wrong input reaches the printer not at all.

/** Stand-in printer: records requests; `answer` may change the reply. */
async function printer(answer = () => null) {
  const p = { seen: [] };
  p.server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const entry = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('latin1') };
      p.seen.push(entry);
      const a = answer(entry) || { status: 200, body: '{"id":7}' };
      res.writeHead(a.status, a.headers || {});
      res.end(a.body || '');
    });
  });
  await new Promise((r) => p.server.listen(0, '127.0.0.1', () => r(undefined)));
  p.ip = `127.0.0.1:${/** @type {any} */ (p.server.address()).port}`;
  p.lines = () => p.seen.map((e) => `${e.method} ${e.url}${e.body.startsWith('{') ? ` ${e.body}` : ''}`);
  return p;
}

test('OctoPrint: pause, resume, stop and heating reach the printer with the key', async () => {
  const p = await printer();
  const cfg = { iface: 'octoprint', ip: p.ip, code: 'key-1' };
  try {
    for (const action of ['pause', 'resume', 'stop']) await printerControl(cfg, null, action);
    await printerControl(cfg, null, 'nozzle', '210,4');
    await printerControl(cfg, null, 'bed', 60);
    assert.deepEqual(p.lines(), ['POST /api/job {"command":"pause","action":"pause"}', 'POST /api/job {"command":"pause","action":"resume"}',
      'POST /api/job {"command":"cancel"}', 'POST /api/printer/tool {"command":"target","targets":{"tool0":210}}',
      'POST /api/printer/bed {"command":"target","target":60}']);
    assert.ok(p.seen.every((e) => e.headers['x-api-key'] === 'key-1'));
  } finally { p.server.close(); }
});

test('PrusaLink: the running job is asked first; without one nothing is changed', async () => {
  let job = '{"id":42}';
  const p = await printer((e) => (e.method === 'GET' ? { status: 200, body: job } : { status: 204 }));
  const cfg = { iface: 'prusalink', ip: p.ip, code: 'key-2' };
  try {
    await printerControl(cfg, null, 'pause');
    await printerControl(cfg, null, 'stop');
    assert.deepEqual(p.lines(), ['GET /api/v1/job', 'PUT /api/v1/job/42/pause', 'GET /api/v1/job', 'DELETE /api/v1/job/42']);
    p.seen.length = 0;
    job = '{}';
    await assert.rejects(printerControl(cfg, null, 'stop'), /Kein laufender Druck/);
    assert.deepEqual(p.lines(), ['GET /api/v1/job']);
  } finally { p.server.close(); }
});

test('a wrong command, temperature or printer type reaches nothing and is written to the log', async () => {
  const p = await printer();
  const log = [];
  const cfg = { name: 'Drucker A', iface: 'octoprint', ip: p.ip, code: 'key-1' };
  try {
    for (const body of [{ action: 'format' }, { action: 'nozzle', value: 900 }, { action: 'nozzle', value: 'heiss' }, { action: 'bed', value: -1 }]) {
      await assert.rejects(printerControlLogged(cfg, null, body, 'anna', (...a) => log.push(a)), JSON.stringify(body));
    }
    await assert.rejects(printerControl({ iface: 'nothing', ip: p.ip }, null, 'stop'), /geht bei dieser Anbindung nicht/);
    assert.equal(p.seen.length, 0);
    assert.equal(log.length, 4);
    assert.ok(log.every((l) => l[2].includes('NICHT gesendet') && l[2].includes('(anna)')));
  } finally { p.server.close(); }
});

test('sending a file: OctoPrint and PrusaLink get it under its name; a redirect does not carry the key along', async () => {
  const dir = tempDir('send-');
  const file = path.join(dir, 'cube.gcode');
  fs.writeFileSync(file, 'G1 X1\n');
  const other = await printer();
  const moved = await printer(() => ({ status: 302, headers: { location: `http://${other.ip}/api/files/local` } }));
  const p = await printer((e) => (e.url.startsWith('/api/v1/files/usb/') ? { status: 404 } : { status: 201 }));
  try {
    await sendToPrinter({ iface: 'octoprint', ip: p.ip, code: 'key-1', name: 'A' }, file, 'cube.gcode');
    assert.ok(p.seen[0].url === '/api/files/local' && p.seen[0].body.includes('cube.gcode') && p.seen[0].body.includes('G1 X1'));
    assert.ok(p.seen[0].body.includes('name="print"'), 'start was asked for');
    p.seen.length = 0;
    await sendToPrinter({ iface: 'prusalink', ip: p.ip, code: 'key-2', name: 'B' }, file, 'cube.gcode', { start: false });
    assert.ok(p.seen.every((e) => e.method === 'PUT' && e.headers['print-after-upload'] === '?0' && e.body === 'G1 X1\n'));
    assert.deepEqual(p.seen.map((e) => e.url.split('/')[4]), ['usb', 'local'], 'the second storage after "not there"');
    await assert.rejects(sendToPrinter({ iface: 'octoprint', ip: moved.ip, code: 'key-1' }, file, 'cube.gcode'));
    assert.equal(other.seen.length, 0);
  } finally { p.server.close(); moved.server.close(); other.server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('PrusaLink with a user name answers the printer challenge and never sends the password', async () => {
  const dir = tempDir('send-');
  const file = path.join(dir, 'a.gcode');
  fs.writeFileSync(file, 'G1\n');
  const challenge = 'Digest realm="Printer API", nonce="abc", qop="auth"';
  const p = await printer((e) => (e.headers.authorization ? { status: 201 } : { status: 401, headers: { 'www-authenticate': challenge } }));
  try {
    await sendToPrinter({ iface: 'prusalink', ip: p.ip, login: 'maker', code: 's3cret' }, file, 'a.gcode');
    const sent = p.seen.find((e) => e.method === 'PUT' && e.headers.authorization);
    /** One field of the Authorization header. */
    const field = (name) => new RegExp(`${name}="?([^",]+)`).exec(sent.headers.authorization)[1];
    /** MD5 as the Digest login uses it. */
    const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
    const ha1 = md5('maker:Printer API:s3cret'), ha2 = md5(`PUT:${sent.url}`);
    assert.equal(field('response'), md5(`${ha1}:abc:${field('nc')}:${field('cnonce')}:auth:${ha2}`));
    assert.ok(!JSON.stringify(p.seen).includes('s3cret'));
  } finally { p.server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('sending: a printer that hangs up is named in German, as in the settings', async (t) => {
  const server = http.createServer((req) => req.socket.destroy());
  await new Promise((up) => { server.listen(0, '127.0.0.1', () => up(null)); });
  t.after(() => server.close());
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  await assert.rejects(send(`http://127.0.0.1:${port}/upload`, { method: 'POST', body: 'x' }), /hat die Verbindung beendet/);
});
