// Camera port 322: why does no image arrive? (lib/camera/camera-reason.js, lib/http/tls-broker.js, lib/auth/rtsp-login.js, rtspError in lib/printers/bambu.js)
// ffmpeg reports only "Invalid data found when processing input" whenever a connection ends. The broker and the RTSP login
// know the real reason. One probe per case with a fake printer on 127.0.0.1 (a Node client talks like ffmpeg) and the counter-probe
// with the good case: no reason may be reported there. Plus server log (throttled), diagnosis flow without values and access code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { tlsBrokerStart } from '../../layerholm/lib/http/tls-broker.js';
import { rtspWithLogin } from '../../layerholm/lib/auth/rtsp-login.js';
import { newTrace, newState, reasonDetermine, flowText } from '../../layerholm/lib/camera/camera-reason.js';
import { rtspError } from '../../layerholm/lib/printers/bambu.js';
import { createCameraGate, LOG_SAME_MS, LOG_NEW_MS } from '../../layerholm/lib/camera/camera-gate.js';
import { toCheck, certificateFolderSet, CERTIFICATE_ERROR } from '../../layerholm/lib/printers/printer-certificate.js';
import { fakePrinterStart, PAIRS } from '../fake-rtsps.mjs';
import { fixedPort, tempDir, waitUntil } from '../helpers.mjs';

const CODE = '16180339';
/** What old versions showed instead of the reason (ffmpeg line) */
const FFMPEG_LINE = 'Kamera (Port 322): Invalid data found when processing input';
const IDLE_SHORT = 250;

/**
 * Learn the certificate of the fake printer (as on the first MQTT connect), in a fresh store.
 * @param {number} [port] without port: only an empty store
 * @returns {Promise<void>}
 */
async function storage(port) {
  certificateFolderSet(tempDir('camera-reason-'));
  if (!port) return;
  await new Promise((ok, no) => {
    const s = tls.connect({ host: '127.0.0.1', port, rejectUnauthorized: false });
    toCheck(s, '127.0.0.1', port, () => { s.end(); ok(undefined); }, true);
    s.on('error', no);
  });
}

/**
 * Fake printer with fixed behavior: TLS with the "real" certificate, answer(method, socket) decides per request.
 * @param {(method: string, s: import('node:tls').TLSSocket) => string|null} answer text of the response; null = send nothing
 * @returns {Promise<{ port: number, shut: () => Promise<void> }>}
 */
async function ownPrinter(answer) {
  const all = new Set();
  const srv = tls.createServer(PAIRS.real, (s) => {
    all.add(s); s.on('close', () => all.delete(s)); s.on('error', () => {});
    s.on('data', (d) => {
      const m = /^(\w+) /.exec(d.toString('latin1'));
      const cseq = /CSeq: (\d+)/.exec(d.toString('latin1'))?.[1] || '0';
      const t = answer(m ? m[1] : '?', s);
      if (t !== null) s.write(t.replace('{CSEQ}', cseq));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(undefined)));
  return ready(srv, all);
}

/**
 * Return the listening server with its connections as {port, shut}; shut() drops all connections and closes it.
 * @param {import('node:net').Server} srv
 * @param {Set<import('node:net').Socket>} all
 * @returns {{ port: number, shut: () => Promise<void> }}
 */
function ready(srv, all) {
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  /** Drop all connections, close the server. @returns {Promise<void>} */
  const shut = () => { for (const s of all) s.destroy(); return new Promise((ok) => srv.close(() => ok(undefined))); };
  return { port, shut };
}

/**
 * Simple TCP server (without TLS) on 127.0.0.1; shut() drops all connections and closes it.
 * @param {(s: import('node:net').Socket) => void} atConnection
 * @returns {Promise<{ port: number, shut: () => Promise<void> }>}
 */
async function tcpServer(atConnection) {
  const all = new Set();
  const srv = net.createServer((s) => { all.add(s); s.on('close', () => all.delete(s)); s.on('error', () => {}); atConnection(s); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(undefined)));
  return ready(srv, all);
}

/** Answer with a status line. @param {string} status e.g. "404 Not Found" @param {string} [rest] further lines including blank line and body @returns {string} */
const rtsp = (status, rest = '\r\n') => `RTSP/1.0 ${status}\r\nCSeq: {CSEQ}\r\n${rest}`;

/** Longest wait for an answer (ends at once with the answer; generous for a busy machine) */
const ANSWER_MS = 10000;
/** A connection that stays open is closed by the caller after this time */
const CLOSE_MS = 1000;

/**
 * Flow like ffmpeg: requests one after another, after each wait for an answer or the end.
 * @param {number} port broker
 * @param {string[]} methods
 * @param {(() => boolean)|null} [done] the connection is kept until this holds
 * @returns {Promise<void>}
 */
async function likeFfmpeg(port, methods, done = null) {
  const sock = net.connect({ host: '127.0.0.1', port });
  let shut = false;
  sock.on('close', () => { shut = true; }); sock.on('error', () => {});
  let n = 0;
  for (const m of methods) {
    if (shut) break;
    let data = false; sock.once('data', () => { data = true; });
    sock.write(`${m} rtsp://127.0.0.1:${port}/streaming/live/1 RTSP/1.0\r\nCSeq: ${++n}\r\nUser-Agent: Lavf61\r\n\r\n`);
    await waitUntil(() => data || shut, ANSWER_MS, 10);
  }
  await waitUntil(() => shut || !!done?.(), done ? ANSWER_MS : CLOSE_MS, 10);
  sock.destroy();
}

/**
 * Evaluate one run against a printer (host/port).
 * @param {number} printerPort
 * @param {string[]} methods what "ffmpeg" sends
 * @param {{ idleMs?: number, code?: string }} [o]
 * @returns {Promise<{ reason: import('../../layerholm/lib/camera/camera-reason.js').Reason|null, z: any, trace: any, error: Error }>}
 */
async function run(printerPort, methods, o = {}) {
  const trace = newTrace();
  const forward = rtspWithLogin({ user: 'bblp', password: o.code || CODE, target: `rtsps://127.0.0.1:${printerPort}` }, trace);
  const v = await tlsBrokerStart({ host: '127.0.0.1', port: printerPort, forward, idleMs: o.idleMs || 5000 });
  await likeFfmpeg(v.port, methods);
  await new Promise((ok) => setTimeout(ok, 50));
  const z = v.state(), reason = reasonDetermine(z, trace), error = rtspError(new Error(FFMPEG_LINE), v, trace);
  await v.close();
  return { reason: reason, z, trace, error: error };
}

const FLOW = ['OPTIONS', 'DESCRIBE', 'SETUP', 'PLAY'];

test('Gegenprobe Gutfall: voller Ablauf mit Bildrahmen, kein Grund gemeldet, ffmpeg-Zeile bleibt unverändert', async () => {
  const d = await fakePrinterStart({ pair: PAIRS.real, code: CODE });
  await storage(d.port);
  const trace = newTrace();
  const forward = rtspWithLogin({ user: 'bblp', password: CODE, target: `rtsps://127.0.0.1:${d.port}` }, trace);
  const v = await tlsBrokerStart({ host: '127.0.0.1', port: d.port, forward });
  const read = likeFfmpeg(v.port, FLOW, () => trace.frames >= 1);
  assert.ok(await waitUntil(() => trace.playOk, ANSWER_MS, 10), 'PLAY bestätigt');
  d.sendFrame(Buffer.from('BILD'));
  await read;
  assert.equal(trace.playOk, true);
  assert.ok(trace.frames >= 1, 'Rahmen gezählt');
  assert.equal(reasonDetermine(v.state(), trace), null, 'Gutfall: kein Grund');
  const e = new Error(FFMPEG_LINE);
  assert.equal(rtspError(e, v, trace), e, 'ohne erkannten Grund bleibt die Meldung von ffmpeg');
  // image data was arriving when the time limit came (real H2C, 26.12.2026): too slow, not "antwortet nicht"
  const late = Object.assign(new Error('Kamera (Port 322) antwortet nicht'), { code: 'IMAGE_TIME_UP' });
  assert.match(rtspError(late, v, trace).message, /antwortet, schickt ihr Bild aber zu langsam/);
  await v.close(); await d.shut();
});

test('Drucker lehnt ab (ECONNREFUSED): Meldung mit LAN-Liveview statt ffmpeg-Zeile', async () => {
  const port = await fixedPort(); // outside the range of outgoing connections: nobody listens, and nobody takes the port in between
  await storage();
  const r = await run(port, ['OPTIONS']);
  assert.equal(r.reason?.kind, 'refused');
  assert.equal(r.error.message, 'Drucker lehnt die Kamera-Verbindung ab (Port 322). Prüfe am Drucker, ob LAN-Liveview eingeschaltet ist.');
  assert.ok(!r.error.message.includes('Invalid data'), 'alte Fassung hätte die ffmpeg-Zeile gezeigt');
  assert.equal(/** @type {any} */ (r.error).detail, FFMPEG_LINE, 'ffmpeg-Text nur als Zusatz');
});

test('nicht erreichbar und Zeitüberschreitung: eigene Meldungen', async () => {
  const z = newState(); z.error = Object.assign(new Error('x'), { code: 'EHOSTUNREACH' });
  assert.equal(reasonDetermine(z, newTrace())?.kind, 'unreachable');
  assert.match(reasonDetermine(z, newTrace())?.text || '', /nicht erreichbar.*eingeschaltet.*selben Netz/);
  z.error = Object.assign(new Error('x'), { code: 'ETIMEDOUT' });
  assert.equal(reasonDetermine(z, newTrace())?.kind, 'timeout');
  const still = await tcpServer(() => {});
  await storage();
  const r = await run(still.port, ['OPTIONS'], { idleMs: IDLE_SHORT });
  assert.equal(r.reason?.kind, 'timeout', 'TCP steht, TLS kommt nie: Zeitüberschreitung vor dem Handshake');
  await still.shut();
});

test('TLS-Handshake scheitert (Gegenstelle spricht kein TLS)', async () => {
  const plaintext = await tcpServer((s) => { s.write('HTTP/1.1 400 Bad Request\r\n\r\n'); s.end(); });
  await storage();
  const r = await run(plaintext.port, ['OPTIONS']);
  assert.equal(r.reason?.kind, 'tls');
  assert.match(r.error.message, /gesicherte Verbindung zur Kamera \(Port 322\) kommt nicht zustande/);
  await plaintext.shut();
});

test('Drucker schließt, bevor er etwas antwortet', async () => {
  const d = await ownPrinter((_m, s) => { s.destroy(); return null; });
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS', 'DESCRIBE']);
  assert.equal(r.reason?.kind, 'hangup');
  assert.equal(r.error.message, 'Drucker beendet die Verbindung ohne Antwort. Oft schaut gerade ein anderes Programm auf die Kamera oder der Drucker braucht einen Neustart.');
  await d.shut();
});

test('Drucker nimmt die Verbindung an, schweigt aber', async () => {
  const d = await ownPrinter(() => null);
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS'], { idleMs: IDLE_SHORT });
  assert.equal(r.reason?.kind, 'silent');
  await d.shut();
});

test('Drucker beendet mitten im Ablauf (erst OPTIONS beantwortet)', async () => {
  const d = await ownPrinter((m, s) => { if (m === 'OPTIONS') return rtsp('200 OK', 'Public: OPTIONS, DESCRIBE\r\n\r\n'); s.destroy(); return null; });
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS', 'DESCRIBE']);
  assert.equal(r.reason?.kind, 'aborted');
  assert.match(r.error.message, /beendet den Kamera-Ablauf nach DESCRIBE/);
  await d.shut();
});

test('falscher Zugangscode: 401 nach erneutem Senden mit Anmeldung, Meldung ohne Code', async () => {
  const d = await fakePrinterStart({ pair: PAIRS.real, code: CODE });
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS', 'DESCRIBE'], { code: '00000000' });
  assert.equal(r.reason?.kind, 'code');
  assert.equal(r.error.message, 'Zugangscode falsch: Vergleiche den Code am Druckerdisplay.');
  assert.ok(d.requestLog.some((a) => a.auth.startsWith('Digest ')), 'es wurde wirklich erneut mit Anmeldung gesendet');
  assert.ok(!JSON.stringify([r.error.message, r.trace.lines]).includes('00000000'), 'Code steht nirgends');
  await d.shut();
});

test('Gegenprobe zum falschen Code: richtiger Code gibt keinen Anmeldefehler', async () => {
  const d = await fakePrinterStart({ pair: PAIRS.real, code: CODE });
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS', 'DESCRIBE']);
  assert.equal(r.trace.errorStatus, null);
  assert.notEqual(r.reason?.kind, 'code');
  await d.shut();
});

const STATUS_CASES = [['404 Not Found', 'no_path', /kennt den Kamera-Stream nicht \(Status 404\).*P1S nutzen Port 6000/],
  ['453 Not Enough Bandwidth', 'busy', /keine freie Kamera-Sitzung \(Status 453\)/],
  ['500 Internal Server Error', 'printer_error', /Fehler bei der Kamera \(Status 500\)/], ['503 Service Unavailable', 'busy', /\(Status 503\)/],
  ['461 Unsupported Transport', 'status', /\(Status 461 bei DESCRIBE\)/]];
for (const [status, kind, text] of STATUS_CASES) {
  test(`RTSP-Fehlerstatus ${status.slice(0, 3)}`, async () => {
    const d = await ownPrinter((m) => (m === 'OPTIONS' ? rtsp('200 OK', '\r\n') : rtsp(status)));
    await storage(d.port);
    const r = await run(d.port, ['OPTIONS', 'DESCRIBE']);
    assert.equal(r.reason?.kind, kind);
    assert.match(r.error.message, text);
    await d.shut();
  });
}

test('200, aber keine brauchbare SDP: Meldung zum Videostrom', async () => {
  const d = await fakePrinterStart({ pair: PAIRS.real, code: CODE, sdp: 'v=0\r\ns=ohne Video\r\nt=0 0\r\n' });
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS', 'DESCRIBE']);
  assert.equal(r.reason?.kind, 'no_sdp');
  assert.match(r.error.message, /beschreibt aber keinen Videostrom/);
  await d.shut();
});

test('200 bis PLAY, aber kein Videorahmen kommt', async () => {
  const d = await fakePrinterStart({ pair: PAIRS.real, code: CODE });
  await storage(d.port);
  const r = await run(d.port, FLOW);
  assert.equal(r.reason?.kind, 'no_stream');
  assert.match(r.error.message, /bestätigt den Kamerastart, sendet aber kein Bild/);
  await d.shut();
});

test('unlesbare Antwort des Druckers (keine Statuszeile, übergroßer Kopf)', async () => {
  const d = await ownPrinter(() => 'Das ist kein RTSP\r\n\r\n');
  await storage(d.port);
  assert.equal((await run(d.port, ['OPTIONS'])).reason?.kind, 'bad_data');
  await d.shut();
  const large = await ownPrinter(() => 'X'.repeat(20000));
  await storage(large.port);
  assert.equal((await run(large.port, ['OPTIONS'])).reason?.kind, 'bad_data');
  await large.shut();
});

test('Zertifikatsfehler behält seine eigene Meldung', async () => {
  const real = await fakePrinterStart({ pair: PAIRS.real, code: CODE });
  await storage(real.port); await real.shut();
  const impostor = await fakePrinterStart({ pair: PAIRS.foreignPair, code: CODE, port: real.port });
  const r = await run(impostor.port, ['OPTIONS']);
  assert.equal(r.error.message, CERTIFICATE_ERROR);
  await impostor.shut();
});

test('Diagnose-Ablauf: Methoden, Status und Namen der Kopffelder, nie Werte oder Zugangscode', async () => {
  const d = await fakePrinterStart({ pair: PAIRS.real, code: CODE });
  await storage(d.port);
  const r = await run(d.port, ['OPTIONS', 'DESCRIBE']);
  const text = flowText(r.z, r.trace);
  assert.match(text, /^RTSP-Ablauf: an Drucker: OPTIONS \(.*CSeq.*\)/);
  assert.match(text, /vom Drucker: 401 Unauthorized \(.*WWW-Authenticate.*\) beantwortet der Vermittler/);
  assert.match(text, /an Drucker: DESCRIBE \(.*Authorization.*\)/, 'Name Authorization steht drin');
  assert.match(text, /vom Drucker: 200 OK/);
  for (const secret of [CODE, 'Digest ', 'response=', 'nonce=', 'Lavf61', 'a1b2c3d4e5f6']) assert.ok(!text.includes(secret), `nicht im Ablauf: ${secret}`);
  await d.shut();
});

/**
 * Gate with a dummy as the printer and a collected server log.
 * @param {() => Promise<Buffer>} fetchImage
 * @param {string[]} log store for the log lines
 * @param {() => number} [now]
 * @returns {ReturnType<typeof createCameraGate>}
 */
function gate(fetchImage, log, now = Date.now) {
  return createCameraGate({ now, fetchImage, log: log.push.bind(log) });
}

/** Dummy whose query fails. @param {Error} error @returns {() => Promise<Buffer>} */
function fails(error) { return () => Promise.reject(error); }

test('Server-Log: ein gescheiterter Abruf einmal mit Grund, gedrosselt, ohne Code', async () => {
  let t = 1_000_000;
  /** @type {string[]} */
  const log = [];
  const error = Object.assign(new Error('Zugangscode falsch: Vergleiche den Code am Druckerdisplay.'), { detail: FFMPEG_LINE });
  const s = gate(fails(error), log, () => t);
  const cfg = { id: 1, ip: '192.0.2.10', name: 'H2C', code: CODE };
  /** A fetch that fails. @returns {Promise<unknown>} */
  const fetchOnce = () => s.image(cfg, { test: true }).then(() => null, (/** @type {Error} */ e) => e);
  for (let i = 0; i < 6; i++) { await fetchOnce(); t += 1000; }
  assert.equal(log.length, 1, 'Dauerabrufe fluten das Log nicht');
  assert.equal(log[0], `Kamera: H2C: Zugangscode falsch: Vergleiche den Code am Druckerdisplay. (ffmpeg: ${FFMPEG_LINE})`);
  assert.ok(!log[0].includes(CODE) && !log[0].includes('192.0.2.10'), 'weder Code noch Adresse');
  t += LOG_SAME_MS;
  await fetchOnce();
  assert.equal(log.length, 2, 'nach der Sperrzeit wieder');
  error.message = 'Drucker beendet die Verbindung ohne Antwort.';
  await fetchOnce();
  assert.equal(log.length, 2, 'anderer Fehler vor Ablauf der Mindestpause: noch nicht');
  t += LOG_NEW_MS;
  await fetchOnce();
  assert.equal(log.length, 3, 'anderer Fehler nach einer Minute');
});

/** Log that throws itself. @returns {void} */
function logBroken() { throw new Error('Log kaputt'); }

test('Server-Log: Gegenprobe Gutfall und ein Log, das selbst wirft, stören den Abruf nicht', async () => {
  /** @type {string[]} */
  const log = [];
  const good = gate(() => Promise.resolve(Buffer.alloc(10)), log);
  await good.image({ id: 2, ip: '192.0.2.11', name: 'A1' });
  assert.equal(log.length, 0, 'bei einem Bild nichts ins Log');
  const broken = createCameraGate({ fetchImage: fails(new Error('gone')), log: logBroken });
  await assert.rejects(broken.image({ id: 3, ip: '192.0.2.12', name: 'B' }), /^Error: gone$/);
});
