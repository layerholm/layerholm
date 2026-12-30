// The Bambu connection against a stand-in that behaves like the printer (tests/fake-bambu.mjs): MQTT, FTPS, camera of port 6000,
// with TLS and the real app modules. Every fault case must give a German reason and leave nothing broken behind.
// Run: node --test tests/unit/
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { fakeBambu, redirectPorts } from '../fake-bambu.mjs';
import { REAL, WRONG } from './tls-pairs.mjs';
import { tempDir, waitUntil } from '../helpers.mjs';
import { jpeg } from '../jpeg-fixture.mjs';
import { ftpsSession } from '../../layerholm/lib/printers/ftps.js';
import { createBambuAdapter } from '../../layerholm/lib/printers/adapters/bambu.js';
import { bambuSend } from '../../layerholm/lib/printers/bambu-send.js';
import { printerControl } from '../../layerholm/lib/printers/print-control.js';
import { snapshot } from '../../layerholm/lib/printers/bambu.js';
import { httpClient } from '../../layerholm/lib/printers/adapters/common.js';
import { certificateCheck } from '../../layerholm/lib/printers/printer-certificate.js';

const HOST = '127.0.0.1';
/** A log that says nothing. */
const QUIET = { log() {}, warn() {}, error() {} };
/** the stand-in the app's fixed ports lead to */
let current = null;
redirectPorts(mock, () => current?.ports || {});

/** Stand-in for one test; its certificate is learned like on the first MQTT connect. @param {import('node:test').TestContext} t @param {object} [o] */
async function printer(t, o) {
  const p = await fakeBambu(o);
  current = p;
  t.after(() => p.stop());
  if (!o?.pair) await new Promise((ok) => { const s = tls.connect({ host: HOST, port: p.ports[8883], rejectUnauthorized: false }, () => {
    certificateCheck(s, HOST, 8883, true); s.destroy(); ok(null); }); });
  return p;
}
/** File entry of a folder. @param {string} name @param {string} [text] @param {object} [more] */
const file = (name, text = `content of ${name}`, more = {}) => ({ name, data: Buffer.from(text), ...more });
/** Adapter with the settings of the stand-in. @param {Record<string, any>} p @param {object} [cfg] */
function adapter(p, cfg = {}) {
  const config = { id: 1, enabled: true, ip: HOST, serial: p.serial, code: p.code, ...cfg };
  const a = createBambuAdapter({ getConfig: () => config, log: QUIET });
  return a;
}
/** Error message of a promise that must fail. @param {Promise<unknown>} promise */
const why = (promise) => promise.then(() => assert.fail('should have failed'), (e) => e.message);
/** Temporary folder with nothing left in it after a failed download. @param {string} dir */
const empty = (dir) => assert.deepEqual(fs.readdirSync(dir), []);

// ---------- Print file from the SD card ----------
test('Druckdatei holen: neueste passende Datei aus /cache, / und /model, Byte für Byte, ohne eine vorhandene zu überschreiben', async (t) => {
  const p = await printer(t, { folders: { '/cache': [file('Halter.gcode.3mf', 'old', { when: 'Jan 02 2023' })], '/': [file('Halter.3mf', 'newer version', { when: 'Feb 03 2024' })],
    '/model': [file('other.3mf')] } });
  const dir = tempDir('bambu-');
  const a = adapter(p);
  const first = await a.fetchFile({ name: 'Halter' }, dir);
  assert.equal(first, 'Halter.3mf');
  assert.equal(fs.readFileSync(path.join(dir, first), 'utf8'), 'newer version');
  assert.equal(await a.fetchFile({ name: 'Halter' }, dir), 'Halter (1).3mf');
  assert.equal(p.ftp.indexOf('PASS') > p.ftp.indexOf('USER bblp'), true);
  assert.deepEqual(p.ftp.filter((c) => c.startsWith('LIST')).slice(0, 3), ['LIST /cache', 'LIST /', 'LIST /model']);
});

test('Druckdatei holen: Dateiname nur aus Sonderzeichen oder fremder Schrift passt nicht zu jedem Auftrag', async (t) => {
  const p = await printer(t, { folders: { '/': [file('_.3mf'), file('零件.gcode.3mf', 'chinese')] } });
  assert.match(await why(adapter(p).fetchFile({ name: 'Halter' }, tempDir('bambu-'))), /nicht den internen Speicher.*unter 2 \.3mf-Dateien.*Gesucht: „Halter“/);
  const dir = tempDir('bambu-');
  assert.equal(await adapter(p).fetchFile({ name: '零件' }, dir), '零件.gcode.3mf');
  assert.match(await why(adapter(p).fetchFile({ name: '' }, dir)), /Keine passende Datei/);
});

test('Druckdatei holen: nichts auf der Karte, die Meldung sagt, was zu tun ist; die Diagnose kennt Ordner und Zahlen, keine Dateinamen', async (t) => {
  /** A folder in the listing. @param {string} name */
  const dirEntry = (name) => ({ name, dir: true, data: Buffer.alloc(0) });
  const p = await printer(t, { folders: { '/': [dirEntry('timelapse'), dirEntry('Meine Sachen'), file('secret-part.gcode')] } });
  const a = adapter(p);
  const message = await why(a.fetchFile({ name: 'Halter' }, tempDir('bambu-')));
  assert.match(message, /nicht den internen Speicher\. Dort liegt keine \.3mf-Datei\. Stecke eine Karte oder einen Stick ein/);
  assert.ok(message.length <= 300, 'fits into the column');
  const search = a.fileSearch();
  assert.deepEqual(search.folders.map((f) => [f.folder, f.files, f.threemf]), [['/cache', 0, 0], ['/', 1, 0], ['/model', 0, 0]]);
  assert.deepEqual([search.folders[1].subfolders, search.folders[1].other_subfolders], [['timelapse'], 1]);
  assert.ok(!JSON.stringify(search).includes('secret') && !JSON.stringify(search).includes('Sachen'));
});

test('Liste: Datum ohne Jahr in der Zukunft gilt als Vorjahr, mit Jahr wie angegeben, unlesbare Zeilen fallen weg', async (t) => {
  const soon = new Date(Date.now() + 10 * 86400000);
  const when = `${soon.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${soon.getUTCDate()} 03:04`;
  const p = await printer(t, { folders: { '/': [file('a.3mf', 'x', { when }), file('b.3mf', 'x', { when: 'Mar 04 2021' }), file('c d.3mf', 'xyz', { when: 'Xyz 04 2021' })] } });
  const session = await ftpsSession({ host: HOST, pass: p.code, port: p.ports[990] });
  const list = await session.list('/');
  await session.close();
  assert.deepEqual(list.map((e) => e.name), ['a.3mf', 'b.3mf', 'c d.3mf']);
  assert.equal(list[0].date.getUTCFullYear(), soon.getUTCFullYear() - 1);
  assert.equal(list[1].date.getUTCFullYear(), 2021);
  assert.deepEqual([list[2].date, list[2].size], [null, 3]);
  assert.equal(p.ftp.at(-1), 'QUIT');
});

/** Download of /model.3mf with a fault; the message and an empty target folder. @param {import('node:test').TestContext} t @param {object} fault */
async function brokenDownload(t, fault) {
  const p = await printer(t, { folders: { '/': [file('model.3mf', 'z'.repeat(5000))] } });
  Object.assign(p.fault, fault);
  const dir = tempDir('bambu-');
  const message = await why(adapter(p).fetchFile({ name: 'model' }, dir));
  empty(dir);
  return message;
}

test('Abbruch beim Holen mit 426: deutscher Grund, keine halbe Datei', async (t) => {
  assert.match(await brokenDownload(t, { cutRetr: { reply: '426 Connection closed; transfer aborted.' } }), /^Drucker-FTP: Die Übertragung wurde abgebrochen \(426 /);
});

test('Drucker meldet „fertig“, obwohl nur die Hälfte ankam: die Datei wird verworfen', async (t) => {
  assert.match(await brokenDownload(t, { cutRetr: { reply: '226 Transfer complete.' } }), /nur zum Teil an \(2500 von 5000 Byte\)/);
});

test('Datenverbindung reißt hart ab: deutscher Grund', async (t) => {
  assert.match(await brokenDownload(t, { cutRetr: { hard: true, reply: '426 Failure writing network stream.' } }), /^Drucker-FTP: Die Übertragung wurde abgebrochen/);
});

test('Anmeldung abgelehnt, Ordner leer, Antwort unlesbar: deutsche Gründe', async (t) => {
  assert.equal(await brokenDownload(t, { refuse: {}, pasv: '227 Entering Passive Mode.' }), 'Drucker-FTP: unlesbare Antwort auf PASV (227 Entering Passive Mode.)');
  assert.match(await brokenDownload(t, { refuse: { RETR: '550 Failed to open file.' } }), /^Drucker-FTP: Datei oder SD-Karte nicht verfügbar \(550 /);
  assert.match(await brokenDownload(t, { greeting: '500 nope' }), /unerwartete Begrüßung\. Ist das der Drucker\?/);
  const p = await printer(t);
  assert.equal(await why(adapter(p, { code: 'wrong' }).fetchFile({ name: 'model' }, tempDir('bambu-'))), 'Drucker-FTP: Zugangscode falsch');
  assert.equal(await why(ftpsSession({ host: HOST, pass: 'wrong', port: p.ports[990] })), 'Drucker-FTP: Zugangscode falsch');
});

test('Stumm, abgelehnt, kein TLS: deutsche Gründe', async (t) => {
  const p = await printer(t);
  p.fault.silent = 'PASS';
  assert.match(await why(ftpsSession({ host: HOST, pass: p.code, port: p.ports[990], timeoutMs: 300 })),
    /^Drucker-FTP antwortet nicht \(127\.0\.0\.1:\d+\)|^Drucker-FTP: Verbindung geschlossen/);
  const other = net.createServer((s) => { s.on('error', () => {}); s.resume(); s.end('HTTP/1.1 400 Bad Request\r\n\r\n'); });
  await new Promise((ok) => other.listen(0, HOST, () => ok(null)));
  const port = /** @type {net.AddressInfo} */ (other.address()).port;
  assert.match(await why(ftpsSession({ host: HOST, pass: p.code, port })), /^Drucker-FTP: .*(Ist das der Drucker\?|Verbindung beendet)/);
  await new Promise((ok) => other.close(ok));
  assert.match(await why(ftpsSession({ host: HOST, pass: p.code, port })), /lehnt die Verbindung ab \(Drucker aus oder LAN-Zugriff aus\?\)$/);
});

test('Falsches Gerät (anderes Zertifikat): der Zugangscode geht nicht raus', async (t) => {
  await printer(t); // learns REAL
  const stranger = await printer(t, { pair: WRONG });
  assert.match(await why(ftpsSession({ host: HOST, pass: stranger.code, port: stranger.ports[990] })), /Zertifikat des Druckers stimmt nicht/);
  assert.deepEqual(stranger.ftp, []);
  assert.equal(REAL.cert.equals(WRONG.cert), false);
});

test('Zielordner fehlt oder Datei zu groß: Fehler statt Absturz', async (t) => {
  const p = await printer(t, { folders: { '/': [file('model.3mf', 'z'.repeat(5000))] } });
  const session = await ftpsSession({ host: HOST, pass: p.code, port: p.ports[990] });
  assert.match(await why(session.download('/model.3mf', path.join(tempDir('bambu-'), 'gone', 'model.3mf'))), /Druckdatei lässt sich nicht speichern|Übertragung/);
  await session.close();
  const again = await ftpsSession({ host: HOST, pass: p.code, port: p.ports[990] });
  const dir = tempDir('bambu-');
  assert.equal(await why(again.download('/model.3mf', path.join(dir, 'model.3mf'), 100)), 'Datei zu groß');
  empty(dir);
  await again.close();
});

test('Abbruch, bevor die Zieldatei angelegt ist (volle Platte, langsame Platte): keine halbe Datei bleibt liegen', async (t) => {
  const p = await printer(t, { folders: { '/': [file('model.3mf', 'z'.repeat(5000))] } });
  const session = await ftpsSession({ host: HOST, pass: p.code, port: p.ports[990] });
  const dir = tempDir('bambu-');
  const open = fs.open;
  /** Resolves when the delayed open of the partial file has run. */
  let opened = Promise.resolve();
  mock.method(fs, 'open', (/** @type {any[]} */ ...args) => {
    if (!String(args[0]).endsWith('.part')) return open(...args);
    /** @param {(() => void)} done */
    const late = (done) => () => open(...args.slice(0, -1), (/** @type {any[]} */ ...result) => { args.at(-1)(...result); done(); });
    opened = new Promise((done) => setTimeout(late(done), 500)); // the late open is the fault under test
    return undefined;
  });
  t.after(() => /** @type {any} */ (fs.open).mock.restore());
  assert.equal(await why(session.download('/model.3mf', path.join(dir, 'model.3mf'), 100)), 'Datei zu groß');
  await opened;
  empty(dir);
  await session.close();
});

// ---------- Send a file and start it ----------
/** File to send plus a connected adapter. @param {import('node:test').TestContext} t @param {object} [cfg] */
async function sender(t, cfg = {}) {
  const p = await printer(t);
  const full = path.join(tempDir('bambu-'), 'x.gcode.3mf');
  fs.writeFileSync(full, crypto.randomBytes(200000));
  const conn = adapter(p, cfg);
  conn.start();
  t.after(() => conn.stop());
  assert.ok(await waitUntil(() => conn.live().status === 'connected'), conn.live().error);
  const live = { status: 'connected', ams: [{ id: 0, ht: false, name: 'AMS 1', trays: [{ slot: 2, empty: false, type: 'PLA', color: '#ff0000' }] }] };
  const request = { cfg: { name: 'H', ip: HOST, code: p.code, model: cfg.model || 'X1C' }, conn, live, full, name: 'Mein Teil (ä)#.gcode.3mf', plate: 2,
    filaments: [{ id: 1, type: 'PLA', color: '#ff0000' }], recheck: () => ({ status: 'connected' }), log: QUIET };
  return { p, full, request, conn };
}

test('Senden: Datei liegt Byte für Byte auf der SD-Karte, project_file mit Pfad, MD5 und Fach', async (t) => {
  const { p, full, request } = await sender(t);
  const r = await bambuSend(request);
  assert.deepEqual([r.file, r.started], ['Mein_Teil_(_)_.gcode.3mf', true]);
  assert.ok(p.stored['/Mein_Teil_(_)_.gcode.3mf'].equals(fs.readFileSync(full)));
  assert.ok(await waitUntil(() => p.requests.some((q) => q.print)));
  const { print } = p.requests.find((q) => q.print);
  assert.equal(print.command, 'project_file');
  assert.equal(print.url, 'file:///sdcard/Mein_Teil_(_)_.gcode.3mf');
  assert.equal(print.param, 'Metadata/plate_2.gcode');
  assert.equal(print.subtask_name, 'Mein_Teil_(_)_');
  assert.equal(print.md5, crypto.createHash('md5').update(fs.readFileSync(full)).digest('hex'));
  assert.deepEqual(print.ams_mapping, [1]);
  assert.equal(typeof print.sequence_id, 'string');
});

test('Senden an P1S: Pfad unter /mnt/sdcard', async (t) => {
  const { p, request } = await sender(t, { model: 'P1S' });
  await bambuSend(request);
  assert.ok(await waitUntil(() => p.requests.some((q) => q.print)));
  assert.match(p.requests.find((q) => q.print).print.url, /^file:\/\/\/mnt\/sdcard\//);
});

test('Drucker lehnt den Start ab (Entwicklermodus aus): Fehler mit Grund statt „gestartet“', async (t) => {
  const { p, request } = await sender(t);
  p.answer = (q) => q.print && { print: { command: q.print.command, sequence_id: q.print.sequence_id, result: 'failed', reason: 'mqtt message verify failed' } };
  assert.equal(await why(bambuSend(request)),
    'Datei liegt auf H, aber nicht gestartet: Der Drucker hat den Befehl abgelehnt. Schalte am Drucker LAN-Modus und Entwicklermodus ein');
  p.answer = (q) => q.print && { print: { command: q.print.command, sequence_id: q.print.sequence_id, result: 'SUCCESS' } };
  assert.equal((await bambuSend(request)).started, true);
});

test('Steuerung: Ablehnung des Druckers kommt beim Nutzer an', async (t) => {
  const { p, conn } = await sender(t);
  p.answer = (q) => q.print && { print: { command: q.print.command, sequence_id: q.print.sequence_id, result: 'fail', reason: 'busy' } };
  assert.equal(await why(printerControl({ iface: 'bambu' }, conn, 'pause')), 'Der Drucker hat den Befehl abgelehnt (busy)');
  p.answer = () => null;
  assert.equal((await printerControl({ iface: 'bambu' }, conn, 'resume')).ok, true);
});

test('Senden scheitert: volle SD-Karte, abgelehnter Name, Drucker inzwischen belegt. Es wird nie gestartet', async (t) => {
  const { p, request } = await sender(t);
  p.fault.storFull = true;
  assert.match(await why(bambuSend(request)), /^Drucker-FTP: Die SD-Karte im Drucker ist voll \(552 /);
  p.fault.storFull = false;
  p.fault.refuse = { STOR: '553 Could not create file.' };
  assert.match(await why(bambuSend(request)), /lehnt Dateiname oder Speicherort ab \(SD-Karte eingesteckt\?\) \(553 /);
  p.fault.refuse = {};
  assert.match(await why(bambuSend({ ...request, recheck: () => ({ status: 'connected', print: { state: 'RUNNING' } }) })), /druckt inzwischen\. Nicht gestartet/);
  assert.match(await why(bambuSend({ ...request, recheck: () => ({ status: 'error' }) })), /nicht mehr verbunden\. Nicht gestartet/);
  assert.equal(p.requests.filter((q) => q.print).length, 0);
});

// ---------- MQTT ----------
/**
 * Start a connection against the stand-in with a fault; live state once it left "connecting".
 * @param {import('node:test').TestContext} t
 * @param {object} fault
 * @param {object} [cfg]
 */
async function connectWith(t, fault, cfg) {
  const p = await printer(t);
  Object.assign(p.fault, fault);
  const a = adapter(p, cfg);
  a.start();
  t.after(() => a.stop());
  await waitUntil(() => a.live().status !== 'connecting' || a.live().error, 25000);
  return { p, a, live: a.live() };
}

test('MQTT: falscher Zugangscode gilt als abgelehnt, „gerade nicht bereit“ wird bald erneut versucht', async (t) => {
  const wrong = await connectWith(t, {}, { code: 'nope1234' });
  assert.equal(wrong.live.status, 'rejected');
  assert.match(wrong.live.error, /Zugangscode falsch/);
  const busy = await connectWith(t, { connack: 3 });
  assert.deepEqual([busy.live.status, busy.live.error], ['error', 'Der Drucker ist gerade nicht bereit für eine Verbindung']);
});

test('MQTT: Abbruch vor der Anmeldung und abgelehntes Abonnement nennen den Grund', async (t) => {
  const closed = await connectWith(t, { closeOnConnect: true });
  assert.equal(closed.live.status, 'error');
  assert.match(closed.live.error, /Drucker hat die Verbindung/);
  const refused = await connectWith(t, { refuseSubscribe: true });
  assert.ok(await waitUntil(() => refused.a.live().status === 'error'));
  assert.equal(refused.a.live().error, 'Der Drucker gibt seine Meldungen nicht frei. Prüfe die Seriennummer');
});

test('MQTT: stummer Drucker', { timeout: 40000 }, async (t) => {
  const { live } = await connectWith(t, { mqttSilent: true });
  assert.deepEqual([live.status, live.error], ['error', 'Drucker unter 127.0.0.1 antwortet nicht']);
});

// ---------- Camera port 6000 ----------
const JPEG = jpeg({ pad: 3000 });

test('Kamera 6000: Anmeldepaket wie beschrieben, erstes Bild, Fehler auf Deutsch', async (t) => {
  const p = await printer(t, { image: JPEG });
  const cfg = { iface: 'bambu', ip: HOST, code: p.code };
  assert.ok((await snapshot(cfg)).equals(JPEG));
  assert.deepEqual([p.cameraAuth.readUInt32LE(0), p.cameraAuth.readUInt32LE(4), p.cameraAuth.subarray(16, 20).toString()], [0x40, 0x3000, 'bblp']);
  assert.match(await why(snapshot({ ...cfg, code: 'wrong' })), /Kamera hat die Verbindung beendet \(Zugangscode\?/);
  p.fault.cameraLength = 64 * 1024 * 1024;
  assert.match(await why(snapshot(cfg)), /^Kamera: unerwartete Daten/);
  p.fault = { cameraSilent: true };
  assert.match(await why(snapshot(cfg, 300)), /^Kamera antwortet nicht \(Port 6000\)/);
});

// ---------- HTTP digest (PrusaLink) ----------
/** MD5 hex. @param {string} s */
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

test('PrusaLink-Anmeldung (Digest nach RFC 7616): richtige Antwort wird angenommen, falsches Passwort nicht', async (t) => {
  const srv = http.createServer((q, r) => {
    const a = Object.fromEntries([...String(q.headers.authorization || '').matchAll(/(\w+)="?([^",]+)"?/g)].map((m) => [m[1], m[2]]));
    const ha1 = md5(`maker:Printer API:secret`), ha2 = md5(`${q.method}:${q.url}`);
    const good = a.response === md5(`${ha1}:n0nce:${a.nc}:${a.cnonce}:auth:${ha2}`) && a.uri === q.url && a.opaque === 'op';
    if (!good) { r.writeHead(401, { 'www-authenticate': 'Digest realm="Printer API", nonce="n0nce", qop="auth,auth-int", opaque="op", algorithm=MD5' }); return r.end(); }
    r.end('{"ok":true}');
  });
  await new Promise((ok) => srv.listen(0, HOST, () => ok(null)));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const base = `http://${HOST}:${/** @type {net.AddressInfo} */ (srv.address()).port}`;
  assert.deepEqual(await httpClient(() => base, () => ({ user: 'maker', pass: 'secret' })).request('/api/v1/status?x=1'), { ok: true });
  assert.match(await why(httpClient(() => base, () => ({ user: 'maker', pass: 'bad' })).request('/api/v1/status')), /Anmeldung abgelehnt/);
});
