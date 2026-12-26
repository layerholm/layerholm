// Limited WebSocket client (lib/http/ws-frame.js) for the Creality integration, audit run 6 A2-21: fragmented messages and ping
// work, an oversized message is rejected already at the frame header (no buffering of 120 MB), the Creality integration
// accepts only a limited number of fields of limited size. Fake printer: HTTP upgrade on 127.0.0.1.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { limitedWebSocket, wsFrame, parseWsFrame, WS_GUID, WS_OP, WS_PARTS_MAX } from '../../layerholm/lib/http/ws-frame.js';
import { createCreality } from '../../layerholm/lib/printers/adapters/creality.js';
import { waitUntil } from '../helpers.mjs';
/** Each case at most this long: whoever does not disconnect on a rule violation would otherwise hang forever (control check, audit run 7, J7-2) */
const WAIT_MAX_MS = 20000;

/**
 * Fake peer: accepts the upgrade and calls atConnection(socket, receivedBuffers).
 * @param {(sock: import('node:net').Socket, receivedBuffers: Buffer[]) => void} atConnection
 * @returns {Promise<{ port: number, receivedBuffers: Buffer[], shut: () => void }>}
 */
async function fakeServer(atConnection) {
  /** @type {Buffer[]} */
  const received = [];
  const srv = http.createServer();
  srv.on('upgrade', (req, sock) => {
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + WS_GUID).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (let r = parseWsFrame(buf, 1e6); buf.length >= 2 && 'consumed' in r; r = buf.length >= 2 ? parseWsFrame(buf, 1e6) : r) {
        received.push(Buffer.from([r.op]), r.data); buf = buf.subarray(r.consumed);
      }
    });
    sock.on('error', () => {});
    atConnection(sock, received);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  return { port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port, receivedBuffers: received, shut: () => { srv.closeAllConnections(); srv.close(); } };
}

/**
 * Frame without fin bit (first part of a fragmented message).
 * @param {number} op Opcode
 * @param {string} text content
 * @returns {Buffer}
 */
const part = (op, text) => { const f = wsFrame(op, text); f[0] &= 0x7f; return f; };

test('zerlegte Meldung, Ping/Pong und maskiertes Senden', { timeout: WAIT_MAX_MS }, async () => {
  const s = await fakeServer((sock) => {
    sock.write(Buffer.concat([wsFrame(WS_OP.PING, 'hi'), part(WS_OP.TEXT, '{"a":'), wsFrame(WS_OP.CONTINUE, '1}')]));
  });
  const WS = limitedWebSocket(1024 * 1024);
  const ws = new WS(`ws://127.0.0.1:${s.port}`);
  const message = await new Promise((resolve) => { ws.onopen = () => ws.send('hello'); ws.onmessage = (ev) => resolve(ev.data); });
  assert.equal(message, '{"a":1}');
  const got = s.receivedBuffers;
  await waitUntil(() => got.some((b) => b.toString() === 'hello') && got.some((b, i) => b.length === 1 && b[0] === WS_OP.PONG && !!got[i + 1]));
  const texts = s.receivedBuffers.map((b) => b.toString());
  assert.ok(texts.includes('hello'), 'Server hat den (maskierten) Text entmaskiert gelesen');
  assert.ok(s.receivedBuffers.some((b, i) => b.length === 1 && b[0] === WS_OP.PONG && s.receivedBuffers[i + 1].toString() === 'hi'), 'Pong mit Ping-Inhalt');
  ws.close(); s.shut();
});

test('zu große Meldung: schon am Kopf abgelehnt, nichts gepuffert', { timeout: WAIT_MAX_MS }, async () => {
  const s = await fakeServer((sock) => {
    const head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(120 * 1048576), 2);
    sock.write(head); sock.write(Buffer.alloc(1048576, 'a')); // announces 120 MB
  });
  const WS = limitedWebSocket(1024 * 1024);
  const ws = new WS(`ws://127.0.0.1:${s.port}`);
  const error = await new Promise((resolve) => { ws.onerror = (e) => resolve(e.message); ws.onmessage = () => resolve('accepted'); });
  assert.equal(error, 'Meldung zu groß');
  await new Promise((resolve) => { if (ws.readyState === 3) resolve(undefined); else ws.onclose = () => resolve(undefined); });
  s.shut();
});

test('Creality übernimmt Felder, aber keine Riesenwerte und höchstens 300 verschiedene', { timeout: WAIT_MAX_MS }, async () => {
  const many = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`k${i}`, i]));
  const s = await fakeServer((sock) => {
    sock.write(wsFrame(WS_OP.TEXT, JSON.stringify({ state: 1, nozzleTemp: 210, huge: 'x'.repeat(200 * 1024) })));
    sock.write(wsFrame(WS_OP.TEXT, JSON.stringify(many)));
  });
  class Redirected extends limitedWebSocket(1024 * 1024) { constructor(/** @type {string} */ url) { super(url.replace(':9999', `:${s.port}`)); } }
  const cr = createCreality({ getConfig: () => ({ ip: '127.0.0.1', enabled: true, iface: 'creality' }), onReport: () => {}, feat: () => true,
    WebSocketImpl: Redirected, log: /** @type {any} */ ({ error() {}, log() {}, warn() {} }) });
  cr.start();
  for (let i = 0; i < 1200 && !('k5' in cr._state()); i++) await new Promise((r) => setTimeout(r, 50));
  const raw = cr._state();
  assert.equal(raw.nozzleTemp, 210);
  assert.ok(!('huge' in raw), 'Wert über 128 KB nicht übernommen');
  assert.ok(Object.keys(raw).length <= 300, `höchstens 300 Felder (${Object.keys(raw).length})`);
  cr.stop(); s.shut();
});

/**
 * Connect a client and wait until it closes with an error (or a message arrives).
 * @param {number} port
 * @returns {Promise<string>} error text or "accepted"
 */
async function abortReason(port) {
  const WS = limitedWebSocket(1024 * 1024);
  const ws = new WS(`ws://127.0.0.1:${port}`);
  const reason = await new Promise((resolve) => { ws.onerror = (e) => resolve(e.message); ws.onmessage = () => resolve('accepted'); });
  await new Promise((resolve) => { if (ws.readyState === 3) resolve(undefined); else ws.onclose = () => resolve(undefined); });
  return String(reason);
}

test('viele leere Fortsetzungen: nach höchstens WS_PARTS_MAX Teilen getrennt statt Millionen gesammelt', { timeout: WAIT_MAX_MS }, async () => {
  const empty = wsFrame(WS_OP.CONTINUE, ''); empty[0] &= 0x7f;
  const s = await fakeServer((sock) => { sock.write(Buffer.concat([part(WS_OP.TEXT, '{'), Buffer.concat(Array(200000).fill(empty))])); });
  assert.equal(await abortReason(s.port), 'Meldung zu groß');
  assert.ok(WS_PARTS_MAX <= 1000);
  s.shut();
});

test('Fortsetzung ohne Anfang und zu großer Ping werden abgelehnt', { timeout: WAIT_MAX_MS }, async () => {
  const s1 = await fakeServer((sock) => { sock.write(wsFrame(WS_OP.CONTINUE, 'x')); });
  assert.equal(await abortReason(s1.port), 'Rahmenfolge ungültig');
  s1.shut();
  const s2 = await fakeServer((sock) => { sock.write(wsFrame(WS_OP.PING, 'p'.repeat(126))); });
  assert.equal(await abortReason(s2.port), 'Steuerrahmen ungültig');
  s2.shut();
});

test('Ping-Flut einer Gegenstelle, die keine Pongs liest: Client trennt statt zu puffern', { timeout: WAIT_MAX_MS }, async () => {
  const ping = wsFrame(WS_OP.PING, 'p'.repeat(125));
  const s = await fakeServer((sock) => { sock.pause(); for (let i = 0; i < 400; i++) sock.write(Buffer.concat(Array(1000).fill(ping))); });
  assert.equal(await abortReason(s.port), 'Gegenstelle liest nicht');
  s.shut();
});

test('maskierter Rahmen vom Server wird abgelehnt', { timeout: WAIT_MAX_MS }, async () => {
  const s = await fakeServer((sock) => { sock.write(wsFrame(WS_OP.TEXT, '{"nozzleTemp":"999"}', true)); });
  assert.equal(await abortReason(s.port), 'Server-Rahmen maskiert');
  s.shut();
});

test('Creality: tief verschachteltes JSON (100 000 Ebenen) beendet den Server nicht, Felder daneben kommen an', { timeout: WAIT_MAX_MS }, async () => {
  const nested = `{"a":${'['.repeat(100000)}${']'.repeat(100000)},"nozzleTemp":205}`;
  const s = await fakeServer((sock) => { sock.write(wsFrame(WS_OP.TEXT, nested)); sock.write(wsFrame(WS_OP.TEXT, JSON.stringify({ bedTemp0: 60 }))); });
  class Redirected extends limitedWebSocket(1024 * 1024) { constructor(/** @type {string} */ url) { super(url.replace(':9999', `:${s.port}`)); } }
  const cr = createCreality({ getConfig: () => ({ ip: '127.0.0.1', enabled: true, iface: 'creality' }), onReport: () => {}, feat: () => true,
    WebSocketImpl: Redirected, log: /** @type {any} */ ({ error() {}, log() {}, warn() {} }) });
  cr.start();
  for (let i = 0; i < 1200 && !('bedTemp0' in cr._state()); i++) await new Promise((r) => setTimeout(r, 50));
  const raw = cr._state();
  assert.equal(raw.nozzleTemp, 205);
  assert.equal(raw.bedTemp0, 60, 'nächste Meldung kommt an – kein Absturz');
  assert.ok(JSON.stringify(raw.a ?? null).length < 100, 'Verschachtelung gekappt');
  cr.stop(); s.shut();
});
