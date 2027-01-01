// What a foreign file or device may make the app hold: preview images of a 3MF (size in the header of the entry) and the two probes of the
// printer search (only against stand-ins on 127.0.0.1, the search itself is never started). Run: node --test tests/unit/foreign-size-limits.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';
import { plateThumb, MAX_PREVIEW_BYTES } from '../../layerholm/lib/util/zip3mf.js';
import { httpGet, crealityProbe } from '../../layerholm/lib/printers/discover.js';
import { subscribeSocket, subscribe, keyPrinter } from '../../layerholm/lib/printers/printer-listener.js';
import { wsFrame } from '../../layerholm/lib/http/ws-frame.js';

/** ZIP with one deflated entry whose directory claims `usize` bytes. @param {string} name @param {Buffer} data @param {number} usize */
function zipWith(name, data, usize) {
  const packed = zlib.deflateRawSync(data);
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(usize, 22);
  local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(usize, 24);
  central.writeUInt16LE(name.length, 28);
  const start = local.length + name.length + packed.length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([local, Buffer.from(name), packed, central, Buffer.from(name), end]);
}

test('plate preview: an entry above the limit gives no image, a normal one does', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), crypto.randomBytes(12000)]);
  assert.deepEqual(plateThumb(zipWith('Metadata/plate_2.png', png, png.length), 2), png);
  assert.deepEqual(plateThumb(zipWith('Metadata/plate_1.png', png, png.length), 3), png, 'falls back to plate 1');
  assert.deepEqual(plateThumb(zipWith('Metadata/plate_4.png', png, png.length), 1), png, 'or to the only picture there is');
  assert.equal(plateThumb(zipWith('Metadata/plate_4.png', png, MAX_PREVIEW_BYTES + 1), 1), null, 'also within the limit');
  assert.equal(plateThumb(zipWith('Metadata/plate_1.png', png, MAX_PREVIEW_BYTES + 1), 1), null);
});

/** @param {http.Server} server @returns {Promise<number>} its port on 127.0.0.1 */
const portOf = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(/** @type {any} */ (server.address()).port)));

test('printer search: a web page that trickles for ever ends after the total limit', { timeout: 10000 }, async (t) => {
  const timers = [];
  const server = http.createServer((_req, res) => { res.writeHead(200); timers.push(setInterval(() => res.write('x'), 50)); });
  t.after(() => { timers.forEach(clearInterval); server.closeAllConnections(); server.close(); });
  const port = await portOf(server);
  const guard = new Promise((ok) => setTimeout(() => ok('still running'), 3000).unref()); // the bound that shows an endless request
  const answer = await Promise.race([httpGet('127.0.0.1', port, '/', 300), guard]);
  assert.notEqual(answer, 'still running');
  assert.equal(/** @type {any} */ (answer).status, 200);
});

/** Stand-in of a Creality printer: answers the upgrade and sends one message. @param {import('node:test').TestContext} t @param {string} message */
async function creality(t, message) {
  const sockets = [];
  const server = http.createServer();
  server.on('upgrade', (req, socket) => {
    sockets.push(socket);
    socket.on('error', () => {});
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.write(wsFrame(1, message));
  });
  t.after(() => { sockets.forEach((s) => s.destroy()); server.close(); });
  return portOf(server);
}

test('printer search: a Creality message above 1 MiB is refused, a normal one is read', { timeout: 10000 }, async (t) => {
  const normal = await creality(t, JSON.stringify({ state: 0, model: 'K1' }));
  assert.equal((await crealityProbe('127.0.0.1', normal, 2000))?.model, 'K1');
  const huge = await creality(t, JSON.stringify({ state: 0, model: 'K1', filler: 'x'.repeat(2 * 1024 * 1024) }));
  assert.equal(await crealityProbe('127.0.0.1', huge, 2000), null);
});

test('the socket with the diagnosis listener has the same limit and still hands on the messages', { timeout: 10000 }, async (t) => {
  const heard = [];
  t.after(subscribe(keyPrinter(424242), (/** @type {any} */ ...a) => heard.push(a)));
  const Socket = /** @type {any} */ (subscribeSocket(424242));
  /** What a socket to this port gets. @param {number} port */
  const open = (port) => new Promise((ok) => {
    const s = new Socket(`ws://127.0.0.1:${port}`);
    s.onmessage = () => setImmediate(() => { s.close(); ok('message'); });
    s.onerror = () => { s.close(); ok('refused'); };
  });
  assert.equal(await open(await creality(t, '{"state":0}')), 'message');
  assert.equal(heard.length, 1);
  assert.equal(await open(await creality(t, 'x'.repeat(2 * 1024 * 1024))), 'refused');
});
