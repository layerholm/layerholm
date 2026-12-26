// HTTP helpers of the gateway: JSON response with security headers, request body with a size limit and the checked JSON body of the guests.
// Entry point: sendJson, readBody, readJson (with checkWriteAccess). A separate file, so the guest API and the handler do not have to import each other.
import { RequestError } from './sync.js';

const JSON_MAX_BYTES = 16384;
/** Short deadlines of the running requests (timers), so an upload can replace them after login and checks. */
const SHORT_DEADLINES = new WeakMap();

/**
 * Remember the short deadline of a request (the handler sets it for every request).
 * @param {import('node:http').IncomingMessage} req
 * @param {ReturnType<typeof setTimeout>} timer
 * @returns {void}
 */
export function rememberShortDeadline(req, timer) {
  SHORT_DEADLINES.set(req, timer);
}

/**
 * Lift the short deadline: call only when login, quota and readiness are checked and the body is being read.
 * @param {import('node:http').IncomingMessage} req
 * @returns {void}
 */
export function liftShortDeadlineOn(req) {
  const z = SHORT_DEADLINES.get(req);
  if (z) clearTimeout(z);
}

export const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
};

/**
 * Send a JSON response (with security headers); for HEAD without a body.
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {object} content
 * @param {boolean} [onlyHead]
 * @returns {void}
 */
export function sendJson(res, status, content, onlyHead = false) {
  // internal port: an answer to a request of the English dialect gets English names here (sync-dialect.js sets syncAnswer)
  const translate = /** @type {any} */ (res).syncAnswer;
  const text = JSON.stringify(typeof translate === 'function' ? translate(content) : content);
  res.writeHead(status, { ...HEADERS, 'Content-Length': Buffer.byteLength(text) });
  res.end(onlyHead ? undefined : text);
}

/**
 * Read the request body, at most "max" bytes.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} max
 * @returns {Promise<Buffer>}
 * @throws {RequestError} 413 if the body is larger (the connection is closed afterwards)
 */
export function readBody(req, max) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length'] || 0) > max) {
      reject(new RequestError(413, 'Anfrage zu groß.'));
      return;
    }
    /** @type {Buffer[]} */
    const parts = [];
    let sum = 0;
    req.on('data', (c) => {
      sum += c.length;
      if (sum <= max) parts.push(c);
      else reject(new RequestError(413, 'Anfrage zu groß.'));
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

/**
 * Writes only as JSON and from the own site (protection against foreign sites in the browser).
 * @param {import('node:http').IncomingMessage} req
 * @returns {void}
 * @throws {RequestError} 403/415
 */
export function checkWriteAccess(req) {
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new RequestError(415, 'Nur JSON.');
  checkOrigin(req);
}

/**
 * Upload only as raw data (application/octet-stream) and from the own site: a foreign form cannot send this content type without a preflight.
 * @param {import('node:http').IncomingMessage} req
 * @returns {void}
 * @throws {RequestError} 403/415
 */
export function checkUploadAccess(req) {
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/octet-stream')) throw new RequestError(415, 'Nur Dateidaten.');
  checkOrigin(req);
}

/**
 * Does the request come from the own site? A foreign or missing host name in the Origin header is forbidden (without Origin: no browser form).
 * @param {import('node:http').IncomingMessage} req
 * @returns {void}
 * @throws {RequestError} 403
 */
export function checkOrigin(req) {
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let host = '';
    try { host = new URL(String(origin)).host; } catch { host = ''; } // "Origin: null" and unusable values: treated as foreign
    if (!host || host !== req.headers.host) throw new RequestError(403, 'Nicht erlaubt.');
  }
}

/**
 * JSON body of a request (an object).
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<Record<string, any>>}
 * @throws {RequestError} 400/413/415
 */
export async function readJson(req) {
  checkWriteAccess(req);
  const text = (await readBody(req, JSON_MAX_BYTES)).toString('utf8');
  try {
    const value = JSON.parse(text || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch (e) {
    throw new RequestError(400, 'Ungültige Anfrage.', { causeKind: e instanceof Error ? 'json' : '' });
  }
  throw new RequestError(400, 'Ungültige Anfrage.');
}
