// Audit run 12 round 2, agent server2: s12d2-1 (empty connections), s12d2-2 (stream large files), s12d2-3 (gateway: path "//"),
// ad12d2-6 (gateway: friendly 404 page for browsers).
// Counter-checks (old state): idle socket stays open, 20 connections pull ~480 MB of buffer, "//" gives 500, browser gets JSON.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { createHttpServer } from '../../layerholm/lib/http/server-start.js';
import { createStatic } from '../../layerholm/lib/http/static.js';
import { putKeyOn } from '../../layerholm/gateway/lib/keys.js';
import { startGateway } from '../../layerholm/gateway/lib/start.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { tempDir } from '../../tools/temp-run.mjs';

const IDLE_MS = 250;

/**
 * Waits until the peer has closed the connection.
 * @param {net.Socket} socket connection
 * @param {number} maxMs longest wait
 * @returns {Promise<boolean>} true = closed
 */
function closedWithin(socket, maxMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), maxMs);
    socket.once('close', () => { clearTimeout(timer); resolve(true); });
    socket.on('error', () => {});
  });
}

/**
 * Connect raw (send no byte).
 * @param {number} port Port
 * @returns {Promise<net.Socket>}
 */
function connectEmpty(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => resolve(socket));
    socket.once('error', reject);
  });
}

/**
 * Request with a freely chosen path and headers.
 * @param {number} port Port
 * @param {string} urlPath Path exactly as it is sent
 * @param {Record<string, string>} [headers] headers
 * @param {string} [method] method
 * @returns {Promise<{ status: number, type: string, text: string }>}
 */
function rawRequest(port, urlPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode || 0, type: String(res.headers['content-type'] || ''), text }));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * GET /health on a connection of its own. A machine that stalls for longer than the idle time between connecting and sending leaves an empty
 * connection, which the server rightly closes; only such a connection (new, closed before any answer) is opened again.
 * @param {number} port Port
 * @param {number} holdMs the first connection stays empty this long (0 = not at all)
 * @param {number} [tries] attempts left
 * @returns {Promise<number>} status of the answer
 */
function healthStatus(port, holdMs, tries = 5) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/health', agent: false }, (res) => { res.resume(); resolve(res.statusCode || 0); });
    req.on('error', (/** @type {NodeJS.ErrnoException} */ e) => (e.code === 'ECONNRESET' && !req.res && tries > 1 ? resolve(healthStatus(port, 0, tries - 1)) : reject(e)));
    setTimeout(() => req.end(), holdMs);
  });
}

test('App: eine Verbindung ohne ein Byte wird geschlossen, eine laufende lange Antwort nicht', async () => {
  const server = createHttpServer(/** @type {any} */ (async (/** @type {any} */ req, /** @type {any} */ res) => {
    // Answer comes only after more than the idle timeout (backup, evaluation) and then writes on again later
    await new Promise((r) => setTimeout(r, IDLE_MS * 3));
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.write('a');
    await new Promise((r) => setTimeout(r, IDLE_MS * 2));
    res.end('b');
  }), { idleMs: IDLE_MS });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  try {
    const empty = await connectEmpty(port);
    const slow = rawRequest(port, '/');
    assert.equal(await closedWithin(empty, IDLE_MS * 8), true, 'leere Verbindung geschlossen');
    const answer = await slow;
    assert.equal(answer.status, 200);
    assert.equal(answer.text, 'ab', 'die lange Antwort wurde nicht abgebrochen');
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});

/**
 * Upload in four parts, each part after more than the idle timeout.
 * @param {number} port Port
 * @returns {Promise<string>} Answer
 */
function uploadSlowly(port) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', headers: { 'Content-Length': 4000 } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve(text));
    });
    req.on('error', (e) => { clearInterval(timer); reject(e); });
    req.flushHeaders(); // the request starts immediately; the parts of the body come slowly
    let sent = 0;
    const timer = setInterval(() => {
      req.write(Buffer.alloc(1000));
      if (++sent === 4) { clearInterval(timer); req.end(); }
    }, IDLE_MS * 1.5);
  });
}

/**
 * The slow upload, opened again while the server never got the request.
 * @param {number} port Port
 * @param {() => boolean} read has a request arrived at the server?
 * @param {number} [tries] attempts left
 * @returns {Promise<string>} answer
 */
async function uploadUntilRead(port, read, tries = 5) {
  try { return await uploadSlowly(port); } catch (e) {
    if (read() || tries <= 1) throw e;
    return uploadUntilRead(port, read, tries - 1);
  }
}

/**
 * Slow upload against a fresh app server. The idle time also runs before the first request: when the machine stalls for longer than it between
 * accepting the connection and reading the headers, the server rightly closes an empty connection. That says nothing about uploads, so only a
 * connection whose request never arrived is opened again.
 * @param {number} stallMs stall forced after the first connection (0 = none)
 * @returns {Promise<string>} answer of the server
 */
async function slowUploadAnswer(stallMs) {
  const server = createHttpServer(/** @type {any} */ (async (/** @type {any} */ req, /** @type {any} */ res) => {
    let got = 0;
    for await (const chunk of req) got += chunk.length;
    res.writeHead(200);
    res.end(String(got));
  }), { idleMs: IDLE_MS });
  let requests = 0;
  server.on('request', () => { requests++; });
  server.once('connection', () => { const end = Date.now() + stallMs; while (Date.now() < end); });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  try {
    return await uploadUntilRead(port, () => requests > 0);
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
}

test('App: ein Upload, der länger dauert als die Leerlauf-Frist, kommt vollständig an', async () => {
  assert.equal(await slowUploadAnswer(0), '4000');
});

test('App: stockt der Rechner vor der ersten Anfrage, gilt das nicht als abgebrochener Upload', async () => {
  assert.equal(await slowUploadAnswer(IDLE_MS * 2), '4000');
});

test('App: Obergrenze für gleichzeitige Verbindungen ist gesetzt', () => {
  const server = createHttpServer(/** @type {any} */ (() => {}));
  assert.ok(server.maxConnections >= 100 && server.maxConnections <= 100000, String(server.maxConnections));
});

test('Pforte: leere Verbindungen werden auf beiden Ports geschlossen, Obergrenzen sind gesetzt', async () => {
  const gateway = await gatewayStart({ idleMs: IDLE_MS });
  try {
    for (const port of [gateway.p.ports['guests'], gateway.p.ports.internal]) {
      const empty = await connectEmpty(port);
      assert.equal(await closedWithin(empty, IDLE_MS * 8), true, `Port ${port}`);
    }
    assert.equal(await healthStatus(gateway.p.ports['guests'], 0), 200, 'eine echte Anfrage geht weiter');
    assert.equal(await healthStatus(gateway.p.ports['guests'], IDLE_MS * 2), 200, 'auch wenn die erste Verbindung leer geschlossen wurde');
  } finally { await gateway.p.stop(); }
});

/**
 * Start the gateway in memory.
 * @param {{ idleMs?: number, bodyDeadlineMs?: number, docker?: '0'|'1' }} [opt] Idle timeout, deadline for the body (set in the configuration), Docker detection
 *   (default '0': without it "inside/outside" would depend on whether the test runs in a container, because /.dockerenv also makes 127.0.0.1 "outside" there)
 * @returns {Promise<{ p: Awaited<ReturnType<typeof startGateway>> }>}
 */
async function gatewayStart(opt = {}) {
  const dir = tempDir('lh-gateway-limits-');
  putKeyOn(path.join(dir, 'sync-key.json'));
  const { bodyDeadlineMs, docker = '0', ...rest } = opt;
  const env = { GATEWAY_DATA_DIR: dir, GATEWAY_ENABLED: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0', GATEWAY_DOCKER: docker };
  const config = { ...loadConfig(env), ...(bodyDeadlineMs ? { bodyDeadlineMs } : {}) };
  const p = await startGateway(config, { dbFile: ':memory:', ...rest });
  return { p };
}

test('Pforte: Pfade mit „//“ geben 404 statt 500 (beide Ports); Gegenprobe: vorher 500', async () => {
  const gateway = await gatewayStart();
  try {
    const ports = [gateway.p.ports['guests'], gateway.p.ports.internal];
    const paths = ['//', '///', '//:', '//?x', '//@', '//%zz', '//health', '/\\evil'];
    const answers = await Promise.all(ports.flatMap((port) => paths.map(async (p) => ({ p, port, status: (await rawRequest(port, p)).status }))));
    for (const a of answers) assert.equal(a.status, 404, `${a.p} auf Port ${a.port}: ${a.status}`);
  } finally { await gateway.p.stop(); }
});

test('Pforte: unbekannte Adresse zeigt dem Browser die freundliche Seite, API-Aufrufe und andere Clients bekommen JSON', async () => {
  const gateway = await gatewayStart();
  const port = gateway.p.ports['guests'];
  const browser = { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
  try {
    for (const p of ['/index.html', '/favicon.ico', '/something', '//']) {
      const r = await rawRequest(port, p, browser);
      assert.equal(r.status, 404, p);
      assert.match(r.type, /^text\/html/, p);
      assert.match(r.text, /Diese Seite gibt es nicht/, p);
      assert.match(r.text, /href="\/guest"/, p);
    }
    const head = await rawRequest(port, '/index.html', browser, 'HEAD');
    assert.equal(head.status, 404);
    assert.equal(head.text, '', 'HEAD ohne Inhalt');
    const json = await rawRequest(port, '/index.html', { Accept: 'application/json', 'X-Guest-Dialect': 'en2' });
    assert.equal(json.status, 404);
    assert.match(json.type, /json/);
    assert.deepEqual(JSON.parse(json.text), { error: 'nicht gefunden' });
    const api = await rawRequest(port, '/api/does-not-exist', browser);
    assert.match(api.type, /json/, 'API-Pfade bleiben JSON, auch bei Accept: text/html');
    const noAccept = await rawRequest(port, '/index.html');
    assert.match(noAccept.type, /json/, 'ohne Accept: JSON');
  } finally { await gateway.p.stop(); }
});

/**
 * Twenty connections request the file and read nothing; how much buffer does the server hold?
 * @param {number} port Port
 * @returns {Promise<number>} Growth of the buffers in bytes
 */
async function bufferWithSlowReaders(port) {
  /** @type {net.Socket[]} */
  const sockets = [];
  const before = process.memoryUsage().arrayBuffers;
  try {
    for (let i = 0; i < 20; i++) {
      const s = await connectEmpty(port);
      s.pause();
      s.write('GET /gross.pdf HTTP/1.1\r\nHost: x\r\n\r\n');
      sockets.push(s);
    }
    await new Promise((r) => setTimeout(r, 800)); // time to buffer whatever the server would buffer; a slower machine only makes the check milder
    return process.memoryUsage().arrayBuffers - before;
  } finally { for (const s of sockets) s.destroy(); }
}

/**
 * Deliver a file like the app and return the address.
 * @param {string} dir Folder public/
 * @returns {Promise<import('node:http').Server>}
 */
async function staticServer(dir) {
  const { serveStatic } = createStatic({ PUBLIC_DIR: dir });
  const server = http.createServer((req, res) => serveStatic(/** @type {any} */ (req), /** @type {any} */ (res), new URL(req.url || '/', 'http://x').pathname));
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  return server;
}

test('Statische Dateien: große Dateien werden gestreamt (Speicher je langsamer Verbindung klein), Inhalt und ETag stimmen', async () => {
  const dir = tempDir('lh-static-');
  const big = Buffer.alloc(24 * 1024 * 1024);
  for (let i = 0; i < big.length; i += 4096) big.writeUInt32LE(i / 4096, i);
  fs.writeFileSync(path.join(dir, 'gross.pdf'), big);
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>x</title>');
  const server = await staticServer(dir);
  const base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  try {
    const grown = await bufferWithSlowReaders(/** @type {import('node:net').AddressInfo} */ (server.address()).port);
    assert.ok(grown < 100 * 1024 * 1024, `20 langsame Verbindungen halten ${(grown / 1048576).toFixed(0)} MB Puffer (Grenze 100 MB)`);
    const answer = await fetch(`${base}/gross.pdf`);
    const body = Buffer.from(await answer.arrayBuffer());
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('content-type'), 'application/pdf');
    assert.equal(answer.headers.get('content-length'), String(big.length));
    assert.equal(crypto.createHash('sha256').update(body).digest('hex'), crypto.createHash('sha256').update(big).digest('hex'), 'Inhalt unverändert');
    const etag = String(answer.headers.get('etag'));
    assert.match(etag, /^"[0-9a-z-]+"$/);
    assert.equal((await fetch(`${base}/gross.pdf`, { headers: { 'If-None-Match': etag } })).status, 304);
    assert.equal(await (await fetch(`${base}/index.html`)).text(), '<!doctype html><title>x</title>', 'kleine Dateien wie bisher');
    assert.equal((await fetch(`${base}/missing.pdf`)).status, 404);
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); }
});

/**
 * Send 20 half requests (header with Content-Length 200, only 8 bytes of body); the answer, if one comes, is read.
 * @param {number} port Port
 * @returns {{ sockets: net.Socket[], answered: () => number }} Connections and number of connections that got an answer
 */
function halfRequests(port) {
  let answered = 0;
  const sockets = [];
  for (let i = 0; i < 20; i++) {
    const socket = net.connect(port, '127.0.0.1');
    let got = false;
    // without a reader an answer would stay unread in the buffer and Linux would not report the end of the connection (on Windows a reset arrives)
    socket.on('data', () => { if (!got) { got = true; answered++; } });
    socket.write('POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 200\r\n\r\n{"name":');
    sockets.push(socket);
  }
  return { sockets, answered: () => answered };
}

test('sicher2-F5: halbe Anfragen, die auf den Körper warten, werden nach der Frist getrennt (ohne Antwort), /health bleibt erreichbar; Frist höchstens 10 s', async () => {
  const { BODY_DEADLINE_MS } = await import('../../layerholm/gateway/lib/handler.js');
  assert.ok(BODY_DEADLINE_MS <= 10000, `Frist ${BODY_DEADLINE_MS}`);
  const gateway = await gatewayStart({ bodyDeadlineMs: 300, docker: '0' }); // not Docker: 127.0.0.1 is inside, the request is accepted and waits for the body
  try {
    const half = halfRequests(gateway.p.ports['guests']);
    assert.equal((await rawRequest(gateway.p.ports['guests'], '/health')).status, 200, '/health trotz halber Anfragen');
    const closed = await Promise.all(half.sockets.map((s) => closedWithin(s, 3000)));
    assert.ok(closed.every(Boolean), 'alle halben Anfragen getrennt');
    assert.equal(half.answered(), 0, 'sie warteten wirklich auf den Körper: keine Antwort kam');
    assert.equal((await rawRequest(gateway.p.ports['guests'], '/health')).status, 200, '/health danach');
  } finally { await gateway.p.stop(); }
});

test('sicher2-F5: eine halbe Anfrage, die die Pforte sofort ablehnt (Docker, kein HTTPS), bekommt die Antwort und verliert die Verbindung nach der Schonfrist', async () => {
  const { BODY_GRACE_MS } = await import('../../layerholm/gateway/lib/socket-guard.js');
  const gateway = await gatewayStart({ bodyDeadlineMs: 300, docker: '1' });
  try {
    const half = halfRequests(gateway.p.ports['guests']);
    const closed = await Promise.all(half.sockets.map((s) => closedWithin(s, BODY_GRACE_MS + 2000)));
    assert.ok(closed.every(Boolean), 'alle abgelehnten halben Anfragen getrennt, auch ohne Körper');
    assert.equal(half.answered(), 20, 'jede bekam die Ablehnung');
  } finally { await gateway.p.stop(); }
});
