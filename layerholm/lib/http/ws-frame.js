// Read and write WebSocket frames (RFC 6455) - shared by the Spoolman replacement (server, lib/inventory/spoolman.js) and the
// limited WebSocket client of the Creality integration (lib/printers/adapters/creality.js). The length is in the frame header: a frame that is
// too large is rejected BEFORE its content is in memory (audit run 6, A2-21 - the built-in WebSocket of Node
// buffers a message of up to ~128 MB completely).
import net from 'node:net';
import crypto from 'node:crypto';

export const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const WS_OP = { CONTINUE: 0, TEXT: 1, BINARY: 2, CLOSE: 8, PING: 9, PONG: 10 };
const LENGTH_16 = 126, LENGTH_64 = 127, SHORT_MAX = 125, MEDIUM_MAX = 65535;
/** at most this many parts per message - empty continuations do not increase the length, only the count */
export const WS_PARTS_MAX = 1000;
/** Answer (pong, status) only while this little is waiting in the write buffer - otherwise the peer is not reading along */
const WS_WRITE_MAX = 64 * 1024;
/** the handshake (HTTP upgrade) of the client may take this long at most */
const HANDSHAKE_MS = 10000;

/**
 * Control frame (close, ping, pong) according to RFC 6455: not fragmented and at most 125 bytes. Data frames: always ok.
 * @param {{ op: number, fin: boolean, data: Buffer }} r
 * @returns {boolean}
 */
export const wsTaxFrameOk = (r) => r.op < WS_OP.CLOSE || (r.fin && r.data.length <= SHORT_MAX);
/** May this socket still be answered (back pressure)? @param {import('node:net').Socket} sock @returns {boolean} */
export const wsMayReply = (sock) => sock.writableLength <= WS_WRITE_MAX;

/**
 * Build a frame. Server -> client unmasked, client -> server masked (RFC 6455 requires this).
 * @param {number} op Opcode (WS_OP)
 * @param {string|Buffer} payload
 * @param {boolean} [masked]
 * @returns {Buffer}
 */
export function wsFrame(op, payload, masked = false) {
  const p = Buffer.from(payload), m = masked ? 128 : 0;
  let head;
  if (p.length <= SHORT_MAX) head = Buffer.from([0x80 | op, m | p.length]);
  else if (p.length <= MEDIUM_MAX) head = Buffer.from([0x80 | op, m | LENGTH_16, p.length >> 8, p.length & 255]);
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = m | LENGTH_64; head.writeBigUInt64BE(BigInt(p.length), 2); }
  if (!masked) return Buffer.concat([head, p]);
  const mask = crypto.randomBytes(4);
  for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
  return Buffer.concat([head, mask, p]);
}

/**
 * Read one frame from the start of the buffer (masked frames are unmasked).
 * @param {Buffer} buf at least 2 bytes
 * @param {number} max largest allowed payload
 * @returns {{ incomplete: true }|{ tooLarge: true }|{ op: number, fin: boolean, masked: boolean, data: Buffer, consumed: number }}
 */
export function parseWsFrame(buf, max) {
  const op = buf[0] & 15, fin = !!(buf[0] & 128), masked = buf[1] & 128;
  let len = buf[1] & 127, off = 2;
  if (len === LENGTH_16) {
    if (buf.length < 4) return { incomplete: true };
    len = buf.readUInt16BE(2); off = 4;
  } else if (len === LENGTH_64) {
    if (buf.length < 10) return { incomplete: true };
    len = Number(buf.readBigUInt64BE(2)); off = 10;
  }
  if (len > max) return { tooLarge: true };
  const mask = masked ? buf.subarray(off, off + 4) : null;
  if (masked) off += 4;
  if (buf.length < off + len) return { incomplete: true };
  const data = Buffer.from(buf.subarray(off, off + len));
  if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
  return { op, fin, masked: !!masked, data, consumed: off + len };
}

/**
 * Small WebSocket client (ws:// only, like the Creality firmware) with the same interface as the built-in one
 * (onopen/onmessage/onclose/onerror, send, close, readyState), but with a size limit per message: too large -> connection closed.
 */
export class LimitedWebSocket {
  /**
   * Connects at once and sends the upgrade request; if the handshake does not arrive in time, it aborts.
   * @param {string} url ws://host:port/path
   * @param {number} max largest message in bytes
   */
  constructor(url, max) {
    const u = new URL(url);
    this.max = max;
    this.receivers = []; this.readyState = 0; this.onopen = null; this.onmessage = null; this.onclose = null; this.onerror = null;
    this.buffer = Buffer.alloc(0); this.parts = []; this.partsLength = 0; this.opened = false;
    this.sock = net.connect({ host: u.hostname, port: Number(u.port) || 80 });
    this.sock.on('connect', () => this.handshake(u));
    this.handshakeTimer = setTimeout(() => { if (!this.opened) this.abort('Handschlag dauert zu lange'); }, HANDSHAKE_MS);
    this.handshakeTimer.unref?.();
    this.sock.on('data', (d) => this.onData(d));
    this.sock.on('error', (e) => { this.onerror?.(e); });
    this.sock.on('close', () => { const war = this.readyState; this.readyState = 3; if (war !== 3) this.onclose?.({}); });
  }
  /**
   * Send the upgrade request.
   * @param {URL} u target
   * @returns {void}
   */
  handshake(u) {
    this.key = crypto.randomBytes(16).toString('base64');
    this.sock.write(`GET ${u.pathname || '/'}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
      + `Sec-WebSocket-Key: ${this.key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  }
  /**
   * Incoming bytes: first the upgrade response, then frames.
   * @param {Buffer} d received bytes
   * @returns {void}
   */
  onData(d) {
    this.buffer = Buffer.concat([this.buffer, d]);
    if (!this.opened && !this.readAnswer()) return;
    this.readFrames();
  }
  /** Check the upgrade response (101 and matching Sec-WebSocket-Accept). @returns {boolean} opened */
  readAnswer() {
    const end = this.buffer.indexOf('\r\n\r\n');
    if (end < 0) { if (this.buffer.length > 8192) this.close(); return false; }
    const head = this.buffer.subarray(0, end).toString('latin1');
    const expected = crypto.createHash('sha1').update(this.key + WS_GUID).digest('base64');
    if (!/^HTTP\/1\.1 101/.test(head) || !head.toLowerCase().includes(`sec-websocket-accept: ${expected.toLowerCase()}`)) { this.close(); return false; }
    this.buffer = this.buffer.subarray(end + 4); this.opened = true; this.readyState = 1; clearTimeout(this.handshakeTimer);
    this.onopen?.({});
    return true;
  }
  /** Process all complete frames in the buffer. @returns {void} */
  readFrames() {
    while (this.readyState === 1 && this.buffer.length >= 2) {
      const r = parseWsFrame(this.buffer, this.max);
      if ('incomplete' in r) return;
      if ('tooLarge' in r) { this.abort('Meldung zu groß'); return; }
      this.buffer = this.buffer.subarray(r.consumed);
      this.onFrame(r);
    }
  }
  /**
   * Evaluate one frame: check and answer control frames, collect data parts until fin.
   * It aborts on a rule violation (masked frame from the server, fragmented/too large control frame, continuation without
   * a start, new message in the middle of a fragmented one) and when the peer does not collect pongs.
   * @param {{ op: number, fin: boolean, masked: boolean, data: Buffer }} r
   * @returns {void}
   */
  onFrame(r) {
    if (r.masked) { this.abort('Server-Rahmen maskiert'); return; }
    if (!wsTaxFrameOk(r)) { this.abort('Steuerrahmen ungültig'); return; }
    if (r.op === WS_OP.PING && !wsMayReply(this.sock)) { this.abort('Gegenstelle liest nicht'); return; }
    if (r.op === WS_OP.PING) { this.sock.write(wsFrame(WS_OP.PONG, r.data, true)); return; }
    if (r.op === WS_OP.CLOSE) { this.close(); return; }
    if (r.op === WS_OP.TEXT || r.op === WS_OP.BINARY || r.op === WS_OP.CONTINUE) this.onDataPart(r);
  }
  /**
   * Collect a part of a message; on fin report the whole message.
   * @param {{ op: number, fin: boolean, data: Buffer }} r frame
   * @returns {void}
   */
  onDataPart(r) {
    if ((r.op === WS_OP.CONTINUE) !== (this.parts.length > 0)) { this.abort('Rahmenfolge ungültig'); return; }
    this.parts.push(r.data); this.partsLength += r.data.length;
    if (this.partsLength > this.max || this.parts.length > WS_PARTS_MAX) { this.abort('Meldung zu groß'); return; }
    if (!r.fin) return;
    const ganz = Buffer.concat(this.parts); this.parts = []; this.partsLength = 0;
    const message = { data: ganz.toString('utf8') };
    this.onmessage?.(message);
    for (const receiver of this.receivers) receiver(message);
  }
  /**
   * One more receiver for the messages, besides onmessage (diagnosis).
   * @param {'message'} type only messages
   * @param {(ev: { data: string }) => void} receiver receiver
   * @returns {void}
   */
  addEventListener(type, receiver) { if (type === 'message') this.receivers.push(receiver); }
  /**
   * Report the error and close.
   * @param {string} reason error text
   * @returns {void}
   */
  abort(reason) { this.parts = []; this.partsLength = 0; this.onerror?.(new Error(reason)); this.close(); }
  /**
   * Send text (only when the connection is open).
   * @param {string} text message
   * @returns {void}
   */
  send(text) { if (this.readyState === 1) this.sock.write(wsFrame(WS_OP.TEXT, text, true)); }
  /** Close. @returns {void} */
  close() {
    clearTimeout(this.handshakeTimer);
    if (this.readyState === 3) return;
    try { if (this.readyState === 1) this.sock.write(wsFrame(WS_OP.CLOSE, Buffer.alloc(0), true)); } catch { /* already closed */ }
    this.readyState = 2; this.sock.destroy();
  }
}

/**
 * Class with a fixed size limit (for WebSocketImpl of the Creality integration).
 * @param {number} max largest message in bytes
 * @returns {new (url: string) => LimitedWebSocket}
 */
export const limitedWebSocket = (max) => class extends LimitedWebSocket { constructor(/** @type {string} */ url) { super(url, max); } };
/** The socket for everything that talks to a Creality printer (port 9999 without login): real messages are a few KB. */
export const CrealitySocket = limitedWebSocket(1024 * 1024);
