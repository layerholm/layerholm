// Fake printer with an RTSPS camera (like port 322 of the H2/X1 series) for tests without a real printer: TLS server with its own
// test certificate, demands the RTSP login bblp:<code> (Digest or Basic) and answers OPTIONS, DESCRIBE, SETUP (only
// RTP over TCP, interleaved=0-1), PLAY, GET_PARAMETER and TEARDOWN. The test sends video data itself through sendFrame() - a fixed
// frame in the unit test, in a Linux container the RTP packets of a real ffmpeg (a script there, not in the repository).
// Deliberately its own small parser (not lib/auth/rtsp-login.js) - otherwise the test would check the app with its own code.
import tls from 'node:tls';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** fixed values of the challenge (the fake printer checks the answer against them) */
export const REALM = 'Schein-Drucker';
const NONCE = 'a1b2c3d4e5f6';
const SESSION = '47110815';
/** SDP without real video data (unit test) */
export const SDP_STANDARD = 'v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=Schein\r\nt=0 0\r\nm=video 0 RTP/AVP 26\r\na=control:trackID=0\r\n';

/**
 * MD5 as hex text.
 * @param {string} t
 * @returns {string}
 */
const md5 = (t) => crypto.createHash('md5').update(t).digest('hex');

/**
 * Parameters of an Authorization value (digest).
 * @param {string} value
 * @returns {Record<string, string>}
 */
function digestParts(value) {
  /** @type {Record<string, string>} */
  const p = {};
  for (const m of value.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g)) p[m[1]] = m[2] ?? m[3];
  return p;
}

/**
 * Is the login of a request correct?
 * @param {string} value Authorization (empty = none)
 * @param {string} method
 * @param {string} uri
 * @param {{ code: string, scheme: string }} o
 * @returns {boolean}
 */
export function loginValid(value, method, uri, o) {
  if (o.scheme === 'basic') return value === `Basic ${Buffer.from(`bblp:${o.code}`).toString('base64')}`;
  if (!value.startsWith('Digest ')) return false;
  const p = digestParts(value), ha1 = md5(`bblp:${REALM}:${o.code}`), ha2 = md5(`${method}:${p.uri}`);
  const expected = p.qop ? md5(`${ha1}:${NONCE}:${p.nc}:${p.cnonce}:${p.qop}:${ha2}`) : md5(`${ha1}:${NONCE}:${ha2}`);
  return p.username === 'bblp' && p.realm === REALM && p.nonce === NONCE && p.uri === uri && p.response === expected;
}

/**
 * Answer to a request (without login: 401).
 * @param {{ httpMethod: string, uri: string, cseq: string, auth: string }} a
 * @param {{ code: string, scheme: string, qop: boolean, sdp: string }} o
 * @returns {string}
 */
function answerText(a, o) {
  const head = [`CSeq: ${a.cseq}`];
  if (!loginValid(a.auth, a.httpMethod, a.uri, o)) {
    const request = o.scheme === 'basic' ? `Basic realm="${REALM}"` : `Digest realm="${REALM}", nonce="${NONCE}"${o.qop ? ', qop="auth"' : ''}`;
    return ['RTSP/1.0 401 Unauthorized', ...head, `WWW-Authenticate: ${request}`, '', ''].join('\r\n');
  }
  if (a.httpMethod === 'OPTIONS') head.push('Public: OPTIONS, DESCRIBE, SETUP, PLAY, GET_PARAMETER, TEARDOWN');
  if (a.httpMethod === 'DESCRIBE') head.push('Content-Type: application/sdp', `Content-Base: ${a.uri}/`, `Content-Length: ${Buffer.byteLength(o.sdp)}`);
  if (a.httpMethod === 'SETUP') head.push('Transport: RTP/AVP/TCP;unicast;interleaved=0-1', `Session: ${SESSION};timeout=60`);
  if (a.httpMethod === 'PLAY') head.push(`Session: ${SESSION}`);
  return ['RTSP/1.0 200 OK', ...head, '', a.httpMethod === 'DESCRIBE' ? o.sdp : ''].join('\r\n');
}

/**
 * Read a request from a message head.
 * @param {string} head
 * @returns {{ httpMethod: string, uri: string, cseq: string, auth: string, head: string }}
 */
function requestRead(head) {
  const [method = '', uri = ''] = head.split('\r\n')[0].split(' ');
  /** Value of a header field (empty when missing). @type {(name: string) => string} */
  const field = (name) => (head.split('\r\n').find((z) => z.toLowerCase().startsWith(`${name}:`)) || '').slice(name.length + 1).trim();
  return { httpMethod: method, uri, cseq: field('cseq'), auth: field('authorization'), head };
}

/**
 * Take the first complete block from the buffer: a "$" frame (RTCP from ffmpeg - skipped) or a request head.
 * @param {Buffer} buf
 * @returns {{ rest: Buffer, head: string|null }|null} null = incomplete
 */
function blockTake(buf) {
  if (buf[0] === 0x24) return buf.length >= 4 && buf.length >= 4 + buf.readUInt16BE(2) ? { rest: buf.subarray(4 + buf.readUInt16BE(2)), head: null } : null;
  const end = buf.indexOf('\r\n\r\n');
  return end < 0 ? null : { rest: buf.subarray(end + 4), head: buf.subarray(0, end).toString('latin1') };
}

/**
 * @typedef {{ receivedBuffers: Buffer[], requestLog: ReturnType<typeof requestRead>[], playing: Set<import('node:tls').TLSSocket>,
 *   all: Set<import('node:tls').TLSSocket> }} State
 */

/**
 * Serve one connection: collect payload data, answer requests, allow frames after PLAY.
 * @param {import('node:tls').TLSSocket} s
 * @param {State} z
 * @param {{ code: string, scheme: string, qop: boolean, sdp: string }} o
 * @returns {void}
 */
function connection(s, z, o) {
  let buf = Buffer.alloc(0);
  z.all.add(s); s.on('close', () => { z.all.delete(s); z.playing.delete(s); }); s.on('error', () => z.all.delete(s));
  s.on('data', (d) => {
    z.receivedBuffers.push(d); buf = Buffer.concat([buf, d]);
    for (let b = blockTake(buf); b; b = blockTake(buf)) {
      buf = b.rest;
      if (b.head === null) continue;
      const a = requestRead(b.head), t = answerText(a, o);
      z.requestLog.push(a); s.write(t);
      if (a.httpMethod === 'PLAY' && t.startsWith('RTSP/1.0 200')) z.playing.add(s);
    }
  });
}

/**
 * Start the fake printer.
 * @param {{ pair: { key: Buffer, cert: Buffer }, code: string, scheme?: string, qop?: boolean, sdp?: string, port?: number, host?: string }} options
 * @returns {Promise<State & { port: number, sendFrame: (b: Buffer) => void, shut: () => Promise<void> }>} receivedBuffers = payload data after the TLS handshake
 */
export async function fakePrinterStart(options) {
  const o = { scheme: 'digest', qop: false, sdp: SDP_STANDARD, port: 0, host: '127.0.0.1', ...options };
  /** @type {State} */
  const z = { receivedBuffers: [], requestLog: [], playing: new Set(), all: new Set() };
  const srv = tls.createServer(o.pair, (s) => connection(s, z, o));
  await new Promise((ok) => srv.listen(o.port, o.host, () => ok(undefined)));
  /** Data frame (channel 0) to all running playbacks. @type {(b: Buffer) => void} */
  const frame = (b) => { const k = Buffer.from([0x24, 0, 0, 0]); k.writeUInt16BE(b.length, 2); for (const s of z.playing) s.write(Buffer.concat([k, b])); };
  /** Close the server and all connections. @returns {Promise<void>} */
  const shut = () => { for (const s of z.all) s.destroy(); return new Promise((ok) => srv.close(() => ok(undefined))); };
  return { ...z, port: /** @type {import('node:net').AddressInfo} */ (srv.address()).port, sendFrame: frame, shut };
}

/** Folder with the two self-signed test certificates */
const CERT_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'tls');
/**
 * Read key and certificate from tests/data/tls.
 * @param {string} suffix '' = "real printer", '2' = another device
 * @returns {{ key: Buffer, cert: Buffer }}
 */
const certificatePair = (suffix) => ({ key: fs.readFileSync(path.join(CERT_FOLDER, `k${suffix}.pem`)), cert: fs.readFileSync(path.join(CERT_FOLDER, `c${suffix}.pem`)) });
/** Certificate of the "real" fake printer and the one of an impostor */
export const PAIRS = { real: certificatePair(''), foreignPair: certificatePair('2') };
