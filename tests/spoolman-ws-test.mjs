// Spoolman WebSocket (/api/v1, lib/inventory/spoolman.js) against a fresh instance: a normal client (Node WebSocket, masked)
// gets "healthy"; unmasked frames and oversized pings drop the connection (RFC 6455, audit run 7 A2-706/709);
// at most 32 simultaneous connections, then 503. Only 127.0.0.1, no real device.
import net from 'node:net';
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { wsFrame, WS_OP } from '../layerholm/lib/http/ws-frame.js';

const s = await startServer();
const port = Number(new URL(s.H).port);
const api = client(s.H);
await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
const st = (await api('GET', 'settings')).body;
await api('PUT', 'settings', { ui: { ...(st.ui || {}), features: { ...((st.ui || {}).features || {}), spoolman: true } } });
ok((await api('PUT', 'spoolmanapi', { enabled: true, allow: '' })).status === 200, 'Spoolman-Schnittstelle eingeschaltet');

/**
 * Raw WebSocket connection (handshake by hand), returns the socket after "101" or the status line.
 * @returns {Promise<{ sock: net.Socket, status: string }>}
 */
function raw() {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    let head = '';
    sock.on('error', () => {});
    sock.on('connect', () => sock.write(`GET /api/v1 HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
      + `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    /** Collect the response header until the empty line arrives. @param {Buffer} d @returns {void} */
    const first = (d) => {
      head += d.toString('latin1');
      if (head.includes('\r\n\r\n')) { sock.off('data', first); resolve({ sock, status: head.split('\r\n')[0] }); }
    };
    sock.on('data', first);
  });
}
/**
 * Is the socket closed by the server within 2 s?
 * @param {net.Socket} sock
 * @returns {Promise<boolean>}
 */
const wirdSeparate = (sock) => new Promise((resolve) => {
  const t = setTimeout(() => resolve(false), 2000); // the 2 s are what is tested
  sock.once('close', () => { clearTimeout(t); resolve(true); });
});

try {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/v1`);
  const answer = await new Promise((resolve, reject) => {
    ws.onopen = () => ws.send('hello'); ws.onmessage = (e) => resolve(String(e.data)); ws.onerror = () => reject(new Error('WebSocket-Fehler'));
  });
  ok(answer.includes('healthy'), `normaler Client: Antwort ${answer}`);
  ws.close();

  const a = await raw();
  ok(a.status.includes('101'), `Handschlag ${a.status}`);
  a.sock.write(wsFrame(WS_OP.TEXT, 'unmasked'));
  ok(await wirdSeparate(a.sock), 'unmaskierter Rahmen: getrennt');

  const b = await raw();
  b.sock.write(wsFrame(WS_OP.PING, 'p'.repeat(200), true));
  ok(await wirdSeparate(b.sock), 'Ping über 125 Byte: getrennt');

  /** @type {net.Socket[]} */
  const openItems = [];
  for (let i = 0; i < 32; i++) openItems.push((await raw()).sock);
  const tooMuch = await raw();
  ok(tooMuch.status.includes('503'), `33. Verbindung: ${tooMuch.status}`);
  for (const x of openItems) x.destroy();
  tooMuch.sock.destroy();
} finally { s.stop(); }
