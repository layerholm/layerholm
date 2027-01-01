// Shared source for the app and the gateway: gateway/lib/signature.js is an identical copy (sync-check.mjs).
// Signature of the requests app to gateway (A7): HMAC-SHA256 over method, path with query, time, nonce and hash of the body.
// Entry: sign (app side, tests) and checkRequest (gateway). The checks run in this order: headers, time window, signature, protocol (only after a valid
// signature), nonce last, so a wrongly signed request uses up no nonce (the store cannot be filled).
// The nonces live in memory; the start time protects across a restart (see createNonceStorage). The answer to the outside is always the same (401).
import crypto from 'node:crypto';
import { HEADERS, PROTOCOL_LATEST } from './protocol.js';

const MS_PER_SECOND = 1000;
const NONCE_BYTES = 16;
const NONCE_FORM = /^[A-Za-z0-9_-]{16,64}$/;
const SIGNATURE_FORM = /^[0-9a-f]{64}$/;
const TIME_FORM = /^\d{1,12}$/;

/**
 * SHA-256 of the request body as hex (an empty body has a hash, too).
 * @param {Buffer|string} body
 * @returns {string}
 */
export function bodyHash(body) {
  return crypto.createHash('sha256').update(body).digest('hex');
}

/**
 * Text of a request that is signed.
 * @param {{ httpMethod: string, path: string, time: string|number, nonce: string, payload?: Buffer|string }} a path with ?query
 * @returns {string}
 */
function canonical(a) {
  return [a.httpMethod.toUpperCase(), a.path, String(a.time), a.nonce, bodyHash(a.payload || '')].join('\n');
}

/**
 * Compute the signature of a request (app side and tests).
 * @param {Buffer} key
 * @param {{ httpMethod: string, path: string, time: string|number, nonce: string, payload?: Buffer|string }} a
 * @returns {string} Hex
 */
export function sign(key, a) {
  return crypto.createHmac('sha256', key).update(canonical(a)).digest('hex');
}

/** Header name in the usual capital form (x-time becomes X-Time). @param {string} name @returns {string} */
const capital = (name) => name.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('-');

/**
 * Headers of a signed request: X-Time, X-Nonce, X-Signature, X-Gateway-Protocol. The signature covers the path as it is sent.
 * @param {Buffer} key
 * @param {{ httpMethod: string, path: string, payload?: Buffer|string, now?: number, nonce?: string, protocol?: number }} a now in seconds; protocol: only tests claim another one
 * @returns {Record<string, string>}
 */
export function signedHeaders(key, a) {
  const time = String(a.now ?? Math.floor(Date.now() / MS_PER_SECOND));
  const nonce = a.nonce || crypto.randomBytes(NONCE_BYTES).toString('hex');
  const signature = sign(key, { httpMethod: a.httpMethod, path: a.path, time, nonce, payload: a.payload });
  const protocol = String(a.protocol ?? PROTOCOL_LATEST);
  return Object.fromEntries([[HEADERS.time, time], [HEADERS.nonce, nonce], [HEADERS.signature, signature], [HEADERS.protocol, protocol]]
    .map(([name, value]) => [capital(name), value]));
}

/**
 * Nonce store in memory (bt2d2-06: one database row per request cost about 42 MB a day on an SD card). It remembers nonces until the end of the
 * double time window and rejects repeats. The start time protects across a restart: requests whose time stamp lies before the start are rejected, so a
 * command recorded before the restart cannot be replayed.
 * @param {number} windowSec
 * @param {number} [startSec] start of the gateway (seconds); requests with an earlier X-Time count as a repeat (default: no protection, tests only)
 * @returns {{ consume: (nonce: string, nowSec: number, timeSec?: number) => boolean, count: () => number }}
 */
export function createNonceStorage(windowSec, startSec = 0) {
  // If the clock jumps back after the start (start before the time sync, f3d3-09), the start time moves with it: otherwise the gateway would reject all
  // requests until the clock catches up with the false start. The protection against a repeat from before the restart stays (start time at most "now").
  let start = startSec;
  /** @type {Map<string, number>} nonce to end of the memory time; entries come in the order of their end, old ones first */
  const remembered = new Map();
  return {
    /** Remember a nonce; false if it was seen before or the request was made before the gateway started. A nonce counts until twice the window after "now". */
    consume(nonce, nowSec, timeSec = nowSec) {
      for (const [n, until] of remembered) {
        if (until >= nowSec) break;
        remembered.delete(n);
      }
      if (nowSec < start) start = nowSec;
      if (timeSec < start || remembered.has(nonce)) return false;
      remembered.set(nonce, nowSec + 2 * windowSec);
      return true;
    },
    /** Number of remembered nonces (for tests and the upper limit). */
    count: () => remembered.size,
  };
}

/**
 * Does the signature fit the text? Comparison in constant time.
 * @param {Buffer} key
 * @param {Parameters<typeof sign>[1]} a
 * @param {string} signature
 * @returns {boolean}
 */
function signatureMatches(key, a, signature) {
  if (!SIGNATURE_FORM.test(signature)) return false;
  return crypto.timingSafeEqual(Buffer.from(sign(key, a), 'hex'), Buffer.from(signature, 'hex'));
}

/**
 * Check headers and time window (checkRequest checks the protocol version only after the signature); returns the parts or the reason for the rejection.
 * @param {Record<string, string|string[]|undefined>} head headers of the request (lower case)
 * @param {number} nowSec
 * @param {number} windowSec
 * @returns {{ time: string, nonce: string, signature: string } | { reason: string }}
 */
function headCheck(head, nowSec, windowSec) {
  const names = HEADERS;
  const time = String(head[names.time] ?? '');
  const nonce = String(head[names.nonce] ?? '');
  const signature = String(head[names.signature] ?? '');
  if (!TIME_FORM.test(time) || !NONCE_FORM.test(nonce) || !signature) return { reason: 'headers' };
  if (Math.abs(nowSec - Number(time)) > windowSec) return { reason: 'time' };
  return { time, nonce, signature };
}

/**
 * Check a request of the app.
 * @param {{ key: Buffer, nonces: ReturnType<typeof createNonceStorage>, windowSec: number, nowSec: number }} ctx
 * @param {{ httpMethod: string, path: string, payload: Buffer, headers: Record<string, string|string[]|undefined> }} request
 *   path with ?query as it was sent
 * @returns {{ ok: boolean, reason?: 'protocol'|'headers'|'time'|'signature'|'replayed' }} reason only for the log, never for the caller of the gateway
 */
export function checkRequest(ctx, request) {
  const t = headCheck(request.headers, ctx.nowSec, ctx.windowSec);
  if ('reason' in t) return { ok: false, reason: /** @type {'headers'|'time'} */ (t.reason) };
  const text = { httpMethod: request.httpMethod, path: request.path, time: t.time, nonce: t.nonce, payload: request.payload };
  if (!signatureMatches(ctx.key, text, t.signature)) return { ok: false, reason: 'signature' };
  // Protocol only after a valid signature: only who knows the key may learn that the version is the problem (update window, M5); the nonce stays unused.
  if (String(request.headers[HEADERS.protocol]) !== String(PROTOCOL_LATEST)) return { ok: false, reason: 'protocol' };
  if (!ctx.nonces.consume(t.nonce, ctx.nowSec, Number(t.time))) return { ok: false, reason: 'replayed' };
  return { ok: true };
}
