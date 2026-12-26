// Audit run 12 round 3, agent server: s12d3-1 (answer without a read body, slow read, connections per address), a12bd3-2 (file handle on an
// aborted download), s12d3-4 (HEAD on gateway pages). Counter-checks (old state): socket stays open, handles stay open, HEAD returns 404.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { createHttpServer } from '../../layerholm/lib/http/server-start.js';
import { sendFileStream } from '../../layerholm/lib/http/routes-helper.js';
import { limitPerAddress as appLimit, guardStalledSockets as appStall } from '../../layerholm/shared/socket-guard.js';
import { limitPerAddress as gwLimit, guardStalledSockets as gwStall } from '../../layerholm/gateway/lib/socket-guard.js';
import { putKeyOn } from '../../layerholm/gateway/lib/keys.js';
import { startGateway } from '../../layerholm/gateway/lib/start.js';
import { loadConfig } from '../../layerholm/gateway/lib/config.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { waitUntil } from '../helpers.mjs';

/** Wait briefly. @param {number} ms milliseconds @returns {Promise<void>} */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Waits until the peer has closed the connection.
 * @param {net.Socket} socket connection
 * @param {number} maxMs longest wait
 * @returns {Promise<boolean>} true = closed
 */
function closedWithin(socket, maxMs) {
  return new Promise((resolve) => {
    if (socket.destroyed) return resolve(true);
    const timer = setTimeout(() => resolve(false), maxMs);
    socket.once('close', () => { clearTimeout(timer); resolve(true); });
    socket.on('error', () => {});
  });
}

/**
 * POST with a huge Content-Length, then the body trickles in (like the attacker in s12d3-1).
 * @param {number} port Port
 * @param {string} urlPath path
 * @returns {Promise<{ socket: net.Socket, timer: NodeJS.Timeout, first: Promise<string> }>}
 */
function dribble(port, urlPath) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.write(`POST ${urlPath} HTTP/1.1\r\nHost: x\r\nOrigin: http://evil.example\r\nContent-Type: application/json\r\nContent-Length: 100000000\r\n\r\n`);
      const timer = setInterval(() => { if (!socket.destroyed) socket.write('x'.repeat(64)); }, 50);
      const first = new Promise((r) => socket.once('data', (d) => r(String(d).split('\r\n')[0])));
      socket.on('error', () => {});
      socket.on('close', () => clearInterval(timer));
      resolve({ socket, timer, first });
    });
    socket.once('error', reject);
  });
}

/**
 * Make the servers listen.
 * @param {import('node:http').Server} server Server
 * @returns {Promise<number>} Port
 */
async function startListening(server) {
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  return /** @type {import('node:net').AddressInfo} */ (server.address()).port;
}

test('App: Antwort ohne gelesenen Körper schließt die Verbindung, auch wenn der Client weiter tröpfelt (s12d3-1)', async () => {
  const server = createHttpServer(/** @type {any} */ ((/** @type {any} */ _req, /** @type {any} */ res) => { res.writeHead(403); res.end('nein'); }));
  const port = await startListening(server);
  try {
    const d = await dribble(port, '/api/spools');
    assert.match(await d.first, /403/);
    assert.equal(await closedWithin(d.socket, 4000), true, 'Verbindung nach der frühen Antwort geschlossen');
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});

test('App: ein Client, der die Antwort nicht abholt, wird nach der Schreib-Frist getrennt; langsame Verarbeitung ohne Ausgabe nicht (s12d3-1)', async () => {
  const chunk = Buffer.alloc(64 * 1024);
  const server = createHttpServer(/** @type {any} */ (async (/** @type {any} */ req, /** @type {any} */ res) => {
    if (req.url === '/slow') { await sleep(900); res.writeHead(200); res.end('done'); return; } // slower than the write limit under test
    // endless answer that respects back pressure: the kernel buffers fill up and then the client does not take a byte
    res.writeHead(200);
    /** Keep writing as long as the buffer has room. @returns {void} */
    const more = () => { while (!res.destroyed && res.write(chunk)); if (!res.destroyed) res.once('drain', more); };
    more();
  }), { stallMs: 300 });
  const port = await startListening(server);
  /** @type {Promise<boolean>[]} */
  const serverSide = [];
  server.on('connection', (socket) => { serverSide.push(closedWithin(socket, 4000)); }); // the paused client never sees the close
  try {
    const reader = net.connect(port, '127.0.0.1');
    reader.on('error', () => {});
    await new Promise((r) => reader.once('connect', r));
    reader.pause();
    reader.write('GET /gross HTTP/1.1\r\nHost: x\r\n\r\n');
    const slow = await fetch(`http://127.0.0.1:${port}/slow`).then((r) => r.text());
    assert.equal(slow, 'done', 'Verarbeitung ohne Ausgabe länger als die Frist läuft weiter');
    assert.equal(await serverSide[0], true, 'nicht lesender Client getrennt');
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});

/**
 * Request to the gateway, answer with headers and body.
 * @param {number} port Port
 * @param {string} method method
 * @param {string} p path
 * @returns {Promise<{ status: number, length: string|undefined, type: string|undefined, text: string }>}
 */
function ask(port, method, p) {
  return new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, method, path: p }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode || 0, length: res.headers['content-length'], type: res.headers['content-type'], text }));
    }).on('error', reject).end();
  });
}

/**
 * Check against the gateway: HEAD returns the same head as GET, but no body.
 * @param {number} port Port
 * @returns {Promise<void>}
 */
async function checkHead(port) {
  for (const p of ['/guest', '/e/abcdef123', '/gateway.css']) {
    const get = await ask(port, 'GET', p);
    const head = await ask(port, 'HEAD', p);
    assert.equal(get.status, 200, p);
    assert.equal(head.status, 200, `HEAD ${p}`);
    assert.equal(head.length, get.length, `HEAD ${p}: gleiche Länge`);
    assert.equal(head.type, get.type, `HEAD ${p}: gleicher Typ`);
    assert.equal(head.text, '', `HEAD ${p}: ohne Körper`);
  }
}

test('Pforte: Antwort ohne gelesenen Körper schließt die Verbindung (beide Ports); HEAD auf Seiten wie GET ohne Körper (s12d3-1, s12d3-4)', async () => {
  const dir = tempDir('lh-gateway-d3-');
  putKeyOn(path.join(dir, 'sync-key.json'));
  const gateway = await startGateway(loadConfig({ GATEWAY_DATA_DIR: dir, GATEWAY_ENABLED: '1', GATEWAY_PORT: '0', GATEWAY_SYNC_PORT: '0' }), { dbFile: ':memory:' });
  try {
    for (const port of [gateway.ports.guests, gateway.ports.internal]) {
      const d = await dribble(port, '/api/does-not-exist');
      assert.match(await d.first, /40\d/, `Port ${port} antwortet früh`);
      assert.equal(await closedWithin(d.socket, 4000), true, `Port ${port}: Verbindung geschlossen`);
    }
    await checkHead(gateway.ports.guests);
  } finally { await gateway.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

/**
 * Six connections from one address against an upper limit of three.
 * @param {typeof appLimit} limit limitPerAddress
 * @param {boolean} exempt true = the address is exempt
 * @returns {Promise<void>}
 */
async function checkCap(limit, exempt) {
  const server = http.createServer((_req, res) => res.end('ok'));
  limit(server, { max: 3, exempt: () => exempt });
  /** Connections as the server got them; the limit has decided about each before this listener. @type {net.Socket[]} */
  const seen = [];
  server.on('connection', (s) => seen.push(s));
  /** Connections the server keeps open. @returns {number} */
  const kept = () => seen.filter((s) => !s.destroyed).length;
  const port = await startListening(server);
  const sockets = /** @type {net.Socket[]} */ ([]);
  /** Open a connection and remember it. @returns {net.Socket} */
  const open = () => { const s = net.connect(port, '127.0.0.1'); s.on('error', () => {}); sockets.push(s); return s; };
  try {
    for (let i = 0; i < 6; i++) open();
    /** Connections the client still has. @returns {number} */
    const open3 = () => sockets.filter((s) => !s.destroyed).length;
    await waitUntil(() => seen.length === 6 && (exempt || open3() === 3));
    for (const n of [kept(), open3()]) assert.equal(n, exempt ? 6 : 3, exempt ? 'ausgenommen: alle offen' : 'nur drei offen');
    if (exempt) return;
    sockets[0].destroy(); await waitUntil(() => kept() === 2);
    const again = open(); await waitUntil(() => seen.length === 7);
    for (const s of [seen[6], again]) assert.equal(s.destroyed, false, 'nach dem Schließen wird wieder ein Platz frei');
  } finally { for (const s of sockets) s.destroy(); server.closeAllConnections(); await new Promise((r) => server.close(r)); }
}

for (const [name, limit, stall] of [['App', appLimit, appStall], ['Pforte', gwLimit, gwStall]]) {
  test(`${name}: höchstens N Verbindungen je Adresse, ausgenommene Adressen ohne Grenze (s12d3-1)`, async () => {
    await checkCap(limit, false);
    await checkCap(limit, true);
  });
  test(`${name}: guardStalledSockets schließt Verbindung mit ungelesenem Körper nach früher Antwort`, async () => {
    const server = http.createServer((_req, res) => { res.writeHead(401); res.end(); });
    stall(server, 5000);
    const port = await startListening(server);
    try {
      const d = await dribble(port, '/x');
      assert.equal(await closedWithin(d.socket, 1500), true);
    } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
  });
}

/**
 * Open file handles of this process (readable only on Linux).
 * @returns {number|null} Number or null if not measurable
 */
function openHandles() {
  try { return fs.readdirSync('/proc/self/fd').length; } catch { return null; /* no /proc (Windows, macOS): not measurable */ }
}

/**
 * Start a download and abort after the first data block.
 * @param {number} port Port
 * @returns {Promise<void>}
 */
async function abortDownload(port) {
  const s = net.connect(port, '127.0.0.1');
  s.on('error', () => {});
  await new Promise((r) => s.once('connect', r));
  s.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n');
  await new Promise((r) => s.once('data', r));
  s.destroy();
}

test('sendFileStream: ein abgebrochener Abruf gibt den Lesestrom frei (a12bd3-2)', async () => {
  const dir = tempDir('lh-stream-');
  const file = path.join(dir, 'gross.bin');
  fs.writeFileSync(file, Buffer.alloc(64 * 1024 * 1024));
  /** @type {import('node:fs').ReadStream[]} */
  const streams = [];
  const origCreate = fs.createReadStream;
  /** Remember the read stream to check its end. @param {any[]} args @returns {any} */
  const remember = (...args) => { const s = /** @type {any} */ (origCreate)(...args); streams.push(s); return s; };
  /** @type {any} */ (fs).createReadStream = remember;
  const server = http.createServer((_req, res) => { sendFileStream(res, { 'Content-Length': 64 * 1024 * 1024 }, file); });
  const port = await startListening(server);
  try {
    const before = openHandles();
    for (let i = 0; i < 5; i++) await abortDownload(port);
    await waitUntil(() => streams.length === 5 && streams.every((s) => s.destroyed));
    assert.equal(streams.length, 5);
    assert.ok(streams.every((s) => s.destroyed), `alle Lesestrome geschlossen (${streams.filter((s) => s.destroyed).length} von 5)`);
    const after = openHandles();
    if (before !== null && after !== null) assert.ok(after - before <= 1, `Dateihandles ${before} -> ${after}`);
  } finally {
    /** @type {any} */ (fs).createReadStream = origCreate;
    server.closeAllConnections(); await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Dateiauslieferung: kein Weg der App nutzt noch createReadStream().pipe(res) (a12bd3-2)', () => {
  const root = path.resolve(import.meta.dirname, '..', '..', 'layerholm');
  /** @type {string[]} */
  const found = [];
  /** Search folder. @param {string} d Folder */
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'public') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js') && /createReadStream\([^)]*\)\.pipe\(res\)|\bstream\.pipe\(res\)/.test(fs.readFileSync(p, 'utf8'))) found.push(path.relative(root, p));
    }
  };
  walk(root);
  assert.deepEqual(found, []);
});
