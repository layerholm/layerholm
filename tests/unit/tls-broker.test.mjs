// Camera port 322 through the local TLS broker (audit run 7, A2-705; lib/http/tls-broker.js, lib/auth/rtsp-login.js): ffmpeg
// only connects to 127.0.0.1, the broker checks the printer certificate on the SAME connection that is then used for
// the login, and logs in by itself - the access code never goes to ffmpeg. Instead of ffmpeg a small Node client that talks like
// ffmpeg (OPTIONS, DESCRIBE, SETUP, PLAY without login); instead of a printer tests/fake-rtsps.mjs. Only 127.0.0.1.
// Plus ffmpeg on Windows (A2-710): fixed paths only, never the working folder (lib/core/programs.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { tlsBrokerStart } from '../../layerholm/lib/http/tls-broker.js';
import { rtspWithLogin, nextMessage, loginValue, requestRead } from '../../layerholm/lib/auth/rtsp-login.js';
import { ffmpegProgram, FFMPEG_VARIABLE } from '../../layerholm/lib/core/programs.js';
import { toCheck, certificateFolderSet, CERTIFICATE_ERROR, CERTIFICATE_UNKNOWN } from '../../layerholm/lib/printers/printer-certificate.js';
import { fakePrinterStart, loginValid, PAIRS } from '../fake-rtsps.mjs';
import { tempDir } from '../../tools/temp-run.mjs';
import { waitUntil } from '../helpers.mjs';

const { real: REAL_PAIR, foreignPair: WRONG } = PAIRS;
const CODE = '31415926';
const IMAGE = Buffer.from('JPEG-DATEN-DES-SCHEIN-DRUCKERS');

/**
 * Does the received data contain an RTSP response "401"? Only the status line counts: the random port appears in the addresses
 * (e.g. rtsp://127.0.0.1:51401/...), a bare "401" in the text made the check fail for no reason about every 150th run.
 * @param {Buffer} received
 * @returns {boolean}
 */
const hatStatus401 = (received) => /^RTSP\/1\.0 401\b/m.test(received.toString('latin1'));

test('Prüfhilfe: 401 nur als Statuszeile, nicht als Teil eines Ports', () => {
  assert.equal(hatStatus401(Buffer.from('RTSP/1.0 200 OK\r\nContent-Base: rtsp://127.0.0.1:51401/streaming/live/1\r\n\r\n')), false);
  assert.equal(hatStatus401(Buffer.from('RTSP/1.0 200 OK\r\n\r\nRTSP/1.0 401 Unauthorized\r\n\r\n')), true);
});

/**
 * Fresh certificate store; with learnPort the certificate is learned there (as when connecting over MQTT).
 * @param {number} [learnPort]
 * @returns {Promise<void>}
 */
async function certificateStorage(learnPort) {
  certificateFolderSet(tempDir('broker-'));
  if (!learnPort) return;
  await new Promise((ok, no) => {
    const s = tls.connect({ host: '127.0.0.1', port: learnPort, rejectUnauthorized: false });
    toCheck(s, '127.0.0.1', learnPort, () => { s.end(); ok(undefined); }, true);
    s.on('error', no);
  });
}

/**
 * Wait up to 10 s until the condition returns something for the data received so far.
 * @param {() => Buffer} all
 * @param {(b: Buffer) => any} condition
 * @returns {Promise<any>} result of the condition or null
 */
async function waitOn(all, condition) {
  for (let i = 0; i < 1000; i++) { const r = condition(all()); if (r) return r; await new Promise((ok) => setTimeout(ok, 10)); }
  return null;
}

/**
 * Client like ffmpeg: send requests one after another, collect responses and data frames.
 * @param {number} port broker
 * @returns {{ sock: import('node:net').Socket, all: () => Buffer, requestFn: (httpMethod: string, uri: string) => Promise<string>,
 *   sendFrame: () => Promise<Buffer>, shut: Promise<void> }}
 */
function wieFfmpeg(port) {
  const sock = net.connect({ host: '127.0.0.1', port });
  /** @type {Buffer[]} */
  const parts = [];
  let cseq = 0;
  const shut = new Promise((ok) => { sock.on('close', () => ok(undefined)); sock.on('error', () => ok(undefined)); });
  sock.on('data', (d) => parts.push(d));
  /** Everything received so far. @returns {Buffer} */
  const all = () => Buffer.concat(parts);
  /** Wait until something specific appears in the received data. @type {(condition: (b: Buffer) => any) => Promise<any>} */
  const wait = (condition) => waitOn(all, condition);
  /** Send a request, status line of the response. @type {(httpMethod: string, uri: string) => Promise<string>} */
  const request = async (method, uri) => {
    const n = ++cseq; sock.write(`${method} ${uri} RTSP/1.0\r\nCSeq: ${n}\r\nUser-Agent: Lavf61\r\n\r\n`);
    const text = await wait((b) => b.toString('latin1').includes(`CSeq: ${n}\r\n`) && b.toString('latin1'));
    return text ? text.split('\r\n').filter((z) => z.startsWith('RTSP/1.0')).pop() : 'keine Antwort';
  };
  /** Wait for the first “$” frame. @returns {Promise<Buffer>} */
  const frame = () => wait((b) => {
    const i = b.indexOf(0x24), end = i + 4 + (i >= 0 && b.length >= i + 4 ? b.readUInt16BE(i + 2) : 0);
    return i >= 0 && b.length >= end && b.subarray(i + 4, end);
  });
  return { sock, all, requestFn: request, sendFrame: frame, shut };
}

/**
 * Sequence like ffmpeg against the broker: OPTIONS, DESCRIBE, SETUP, PLAY, then a data frame.
 * @param {{ scheme?: string, qop?: boolean }} options login method of the fake printer
 * @returns {Promise<{ status: string[], sendFrame: Buffer, client: Buffer, printerFake: Awaited<ReturnType<typeof fakePrinterStart>> }>}
 */
async function flow(options) {
  const printer = await fakePrinterStart({ pair: REAL_PAIR, code: CODE, ...options });
  await certificateStorage(printer.port);
  const forward = rtspWithLogin({ user: 'bblp', password: CODE, target: `rtsps://127.0.0.1:${printer.port}` });
  const v = await tlsBrokerStart({ host: '127.0.0.1', port: printer.port, forward });
  const c = wieFfmpeg(v.port), url = `rtsp://127.0.0.1:${v.port}/streaming/live/1`;
  const status = [await c.requestFn('OPTIONS', url), await c.requestFn('DESCRIBE', url),
    await c.requestFn('SETUP', `rtsps://127.0.0.1:${printer.port}/streaming/live/1/trackID=0`), await c.requestFn('PLAY', url)];
  printer.sendFrame(IMAGE);
  const frame = await c.sendFrame();
  await v.close(); await c.shut; await printer.shut();
  return { status, sendFrame: frame, client: c.all(), printerFake: printer };
}

for (const kind of [{ scheme: 'digest' }, { scheme: 'digest', qop: true }, { scheme: 'basic' }]) {
  test(`gelerntes Zertifikat: Vermittler meldet sich selbst an (${JSON.stringify(kind)}), Daten gehen durch, ffmpeg sieht keinen Code`, async () => {
    const r = await flow(kind);
    assert.deepEqual(r.status, Array(4).fill('RTSP/1.0 200 OK'), 'alle Anfragen beantwortet, keine 401 bei ffmpeg');
    assert.deepEqual(r.sendFrame, IMAGE, 'Datenrahmen unverändert durchgereicht');
    assert.ok(!hatStatus401(r.client) && !r.client.includes(CODE), 'Client sieht weder 401 noch Code');
    const loggedIn = r.printerFake.requestLog.filter((a) => a.auth);
    assert.ok(loggedIn.length >= 4 && loggedIn.every((a) => loginValid(a.auth, a.httpMethod, a.uri, { code: CODE, scheme: kind.scheme })), 'Anmeldung richtig');
    assert.ok(r.printerFake.requestLog.every((a) => a.uri.startsWith(`rtsps://127.0.0.1:${r.printerFake.port}/streaming/live/1`)), 'Adresse des Druckers statt der lokalen');
  });
}

/**
 * Counterpart with a wrong or not yet learned certificate: ffmpeg sends immediately, the broker must not forward anything.
 * @param {boolean} learned learn the REAL certificate beforehand (otherwise: none remembered yet)
 * @returns {Promise<{ error: Error|null, receivedBuffers: number, client: Buffer }>}
 */
async function foreignOpposite(learned) {
  const real = await fakePrinterStart({ pair: REAL_PAIR, code: CODE });
  await certificateStorage(learned ? real.port : undefined);
  await real.shut();
  const impostor = await fakePrinterStart({ pair: WRONG, code: CODE, port: real.port, scheme: 'basic' });
  const v = await tlsBrokerStart({ host: '127.0.0.1', port: impostor.port,
    forward: rtspWithLogin({ user: 'bblp', password: CODE, target: `rtsps://127.0.0.1:${impostor.port}` }) });
  const c = wieFfmpeg(v.port);
  c.sock.write(`OPTIONS rtsp://127.0.0.1:${v.port}/streaming/live/1 RTSP/1.0\r\nCSeq: 1\r\nAuthorization: Basic eA==\r\n\r\n`);
  await c.shut; await waitUntil(() => v.error());
  const error = v.error();
  await v.close(); await impostor.shut();
  return { error, receivedBuffers: Buffer.concat(impostor.receivedBuffers).length, client: c.all() };
}

test('fremdes Zertifikat: getrennt, kein Byte (und kein Code) erreicht das Gegenüber', async () => {
  const r = await foreignOpposite(true);
  assert.equal(r.error?.message, CERTIFICATE_ERROR);
  assert.equal(r.receivedBuffers, 0, 'Täuscher hat nach dem TLS-Aufbau nichts bekommen');
  assert.equal(r.client.length, 0, 'ffmpeg bekommt nichts vom Täuscher');
});

test('noch kein Zertifikat gelernt: Vermittler lernt nicht selbst, sendet nichts', async () => {
  const r = await foreignOpposite(false);
  assert.equal(r.error?.message, CERTIFICATE_UNKNOWN);
  assert.equal(r.receivedBuffers, 0);
});

test('Vermittler lauscht nur auf 127.0.0.1, nimmt nur eine Verbindung an und schließt danach ganz', async () => {
  const printer = await fakePrinterStart({ pair: REAL_PAIR, code: CODE });
  await certificateStorage(printer.port);
  const v = await tlsBrokerStart({ host: '127.0.0.1', port: printer.port });
  const outside = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
  if (outside) assert.equal(await connectable(outside.address, v.port), false, `nicht über ${outside.address} erreichbar`);
  const first = wieFfmpeg(v.port);
  assert.equal(await connectable('127.0.0.1', v.port), false, 'zweite Verbindung abgewiesen');
  await v.close(); await first.shut;
  assert.equal(await connectable('127.0.0.1', v.port), false, 'nach dem Schließen nicht mehr erreichbar');
  await printer.shut();
});

/**
 * Does the address accept a connection and keep it open?
 * @param {string} host
 * @param {number} port
 * @returns {Promise<boolean>}
 */
function connectable(host, port) {
  return new Promise((ok) => {
    const s = net.connect({ host, port });
    /** Report the result and close the connection. @type {(v: boolean) => void} */
    const end = (v) => { s.destroy(); ok(v); };
    s.on('error', () => end(false)); s.on('close', () => end(false));
    s.on('connect', () => setTimeout(() => end(!s.destroyed), 100)); // the broker closes a refused connection right after accepting it
  });
}

test('Zeitgrenze: ohne Schließen ist der Vermittler nach der Höchstdauer zu', async () => {
  const v = await tlsBrokerStart({ host: '127.0.0.1', port: 9, lifetimeMs: 50 });
  // three times the lifetime, not a check in a loop: a connection would use up the only one the broker accepts
  await new Promise((ok) => setTimeout(ok, 150)); // longer than lifetimeMs, whose timer was set first
  assert.equal(await connectable('127.0.0.1', v.port), false);
});

test('RTSP-Zerlegung: Datenrahmen, Kopf mit Inhalt, Übergröße', () => {
  assert.deepEqual(nextMessage(Buffer.from([0x24, 0, 0, 2, 1, 2, 3])), { head: null, length: 6 });
  assert.equal(nextMessage(Buffer.from([0x24, 0, 0, 9, 1])), null, 'unvollständiger Rahmen');
  const m = nextMessage(Buffer.from('RTSP/1.0 200 OK\r\nContent-Length: 3\r\n\r\nabcRTSP'));
  assert.equal(m?.length, 41);
  assert.throws(() => nextMessage(Buffer.alloc(20000, 0x41)), /zu lang/);
  assert.throws(() => nextMessage(Buffer.from('X\r\nContent-Length: 99999999\r\n\r\n')), /Inhaltslänge/);
  assert.equal(loginValue(requestRead('Bearer realm="x"'), { user: 'b', password: 'k' }, 'OPTIONS', 'rtsp://x', 1), null);
});

test('ffmpeg (gemeinsame Regel in lib/core/programs.js): eigener vollständiger Pfad, feste Orte, absoluter PATH – nie Arbeitsordner', () => {
  const env = { ProgramFiles: 'C:\\Program Files', ProgramData: 'C:\\ProgramData', Path: '.;C:\\Werkzeuge', [FFMPEG_VARIABLE]: 'D:\\eigen\\ffmpeg.exe' };
  /** File check for which only the given paths exist. @type {(present: string[]) => (p: string) => boolean} */
  const da = (present) => (p) => present.includes(p);
  assert.equal(ffmpegProgram({ platformName: 'linux', env: {} }), 'ffmpeg');
  assert.equal(ffmpegProgram({ platformName: 'linux', env: { [FFMPEG_VARIABLE]: '/opt/ff/ffmpeg' } }), '/opt/ff/ffmpeg');
  assert.equal(ffmpegProgram({ platformName: 'win32', env, exists: da(['C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe', 'D:\\eigen\\ffmpeg.exe']) }),
    'D:\\eigen\\ffmpeg.exe', 'eigener vollständiger Pfad zuerst');
  assert.equal(ffmpegProgram({ platformName: 'win32', env, exists: da(['C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe']) }), 'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe');
  assert.equal(ffmpegProgram({ platformName: 'win32', env, exists: da(['C:\\Werkzeuge\\ffmpeg.exe']) }), 'C:\\Werkzeuge\\ffmpeg.exe', 'absoluter PATH-Ordner');
  assert.equal(ffmpegProgram({ platformName: 'win32', env, exists: da(['ffmpeg.exe', '.\\ffmpeg.exe']) }), null, 'nie der Arbeitsordner');
  assert.equal(ffmpegProgram({ platformName: 'win32', env: { [FFMPEG_VARIABLE]: 'ffmpeg.exe' }, exists: (p) => !p.includes('\\') }), null, 'relativer eigener Pfad zählt nicht');
});

test('Antworten des Druckers: dessen Adresse (Content-Base, SDP) wird für ffmpeg auf den Vermittler zurückgeschrieben, Länge passt', async () => {
  const { EventEmitter } = await import('node:events');
  /**
   * Socket fake: remembers what was written, delivers data through emit('data').
   * @returns {EventEmitter & { writtenChunks: Buffer[], write: (b: Buffer) => boolean, destroy: () => void }}
   */
  const stub = () => Object.assign(new EventEmitter(), { writtenChunks: [], write(b) { this.writtenChunks.push(Buffer.from(b)); return true; }, destroy() {} });
  const ffmpeg = stub(), printer = stub();
  rtspWithLogin({ user: 'bblp', password: CODE, target: 'rtsps://192.168.1.5:322' })(ffmpeg, printer);
  ffmpeg.emit('data', Buffer.from('DESCRIBE rtsp://127.0.0.1:41000/streaming/live/1 RTSP/1.0\r\nCSeq: 2\r\n\r\n'));
  assert.match(printer.writtenChunks[0].toString(), /^DESCRIBE rtsps:\/\/192\.168\.1\.5:322\/streaming\/live\/1 /);
  const sdp = 'v=0\r\na=control:rtsps://192.168.1.5:322/streaming/live/1/trackID=0\r\n';
  printer.emit('data', Buffer.from(`RTSP/1.0 200 OK\r\nCSeq: 2\r\nContent-Base: rtsps://192.168.1.5:322/streaming/live/1/\r\nContent-Length: ${sdp.length}\r\n\r\n${sdp}`));
  const answer = ffmpeg.writtenChunks[0].toString('latin1');
  assert.ok(!answer.includes('192.168.1.5'), 'ffmpeg sieht die Druckeradresse nicht');
  assert.match(answer, /Content-Base: rtsp:\/\/127\.0\.0\.1:41000\/streaming\/live\/1\//);
  const [head, body] = answer.split('\r\n\r\n');
  assert.equal(Number(/Content-Length: (\d+)/.exec(head)[1]), Buffer.byteLength(body, 'latin1'));
});
