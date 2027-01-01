// Send responses and read request bodies: send (JSON, gzipped from 2 KB), readBody (JSON body, at most 2 MB and 60 s),
// sendSimplePage (plain page without scripts), sendRequestError (error -> response, for 500 without details); for the
// static files (static.js) also MIME, acceptsGzip and GZIP_MIN_BYTES.
// Needs only HttpError; server.js imports send/readBody and passes them on to the factories (deps.send, deps.readBody).
// Why a separate file: pure functions without state - every module can use them without the server having been created.
import { replacerFor, bodyFor } from '../core/view-visibility.js';
import { writeCause, writeCode } from '../core/write-failure.js';
import zlib from 'node:zlib';
import { HttpError, READ_ONLY } from './http-error.js';
import { errorText } from '../util/util.js';
import { fieldAliasBody } from './field-aliases.js';
import { plainError } from '../util/plain-error.js';

/** @typedef {import('../core/types.js').AppRequest} AppRequest Request, extended by the signed-in user and the origin */
/**
 * @typedef {import('node:http').ServerResponse & { staticPage?: boolean, printPage?: boolean, guestPage?: boolean }} AppResponse
 * Response (staticPage = page without scripts, the guest-page flag = guest page with its own security policy)
 */

/** Content type per file extension (app files, generated scripts) @type {Record<string, string>} */
export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.csv': 'text/csv; charset=utf-8',
};

// Send responses gzipped from 2 KB if the browser supports it (lists such as roles/prints become about 5-10x smaller)
/**
 * Returns true if the browser understands gzipped responses.
 * @param {AppResponse} res Response (the request hangs off res.req)
 * @returns {boolean} true if the browser understands gzipped responses
 */
export const acceptsGzip = (res) => /\bgzip\b/.test(String((res.req && res.req.headers['accept-encoding']) || ''));
export const GZIP_MIN_BYTES = 2048;
// from this size on, gzipping happens in a background thread so the server keeps answering meanwhile
const GZIP_ASYNC_BYTES = 256 * 1024;
const MAX_BODY_BYTES = 2_000_000;

/**
 * Gzip a large response in a background thread and send it (if gzipping fails: send it uncompressed).
 * @param {AppResponse} res Response
 * @param {number} status HTTP status
 * @param {Object<string, string>} head Headers
 * @param {string} body JSON text
 * @returns {void}
 */
function sendGzipAsync(res, status, head, body) {
  zlib.gzip(body, { level: 4 }, (err, gz) => {
    if (res.writableEnded) return;
    if (err) { res.writeHead(status, head); res.end(body); return; }
    res.writeHead(status, { ...head, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    res.end(gz);
  });
}

/** Filter for the answer: only an account that may not see names or amounts has one. @param {any} res */
const viewReplacer = (res) => (res.req?.me ? replacerFor(res.req.me, res.req.url) : undefined);

/**
 * Send a JSON response (gzipped from 2 KB if the browser supports it).
 * @param {AppResponse} res Response
 * @param {number} status HTTP status
 * @param {*} data sent as JSON
 * @returns {*} nothing usable (callers use it only for "return send(...)")
 */
export function send(res, status, data) {
  const body = JSON.stringify(data, viewReplacer(res));
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (body.length <= GZIP_MIN_BYTES || !acceptsGzip(res)) {
    res.writeHead(status, head);
    res.end(body);
    return; // deliberately without a return value (callers do not rely on it)
  }
  // gzip large responses (e.g. export, all prints) in a background thread, small ones immediately
  if (body.length > GZIP_ASYNC_BYTES) return sendGzipAsync(res, status, head, body);
  res.writeHead(status, { ...head, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  return res.end(zlib.gzipSync(body, { level: 5 }));
}

/**
 * Collect the parts of a request body (at most MAX_BODY_BYTES).
 * @param {AppRequest} req
 * @returns {Promise<Buffer[]>}
 * @throws {HttpError} 413 if the body is too large
 */
async function bodyChunks(req) {
  const chunks = [];
  let size = 0;
  // destroyOnReturn: false - on 413 the request stays open so that sendRequestError can drain the rest and answer cleanly
  for await (const c of req.iterator({ destroyOnReturn: false })) {
    size += c.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Anfrage zu groß');
    chunks.push(c);
  }
  return chunks;
}
/** The server reads away the rest of the body before a 413 response for at most this long, then it answers anyway and closes */
const BEFORE_413_DERIVE_MS = 10000;

/**
 * Before a 413 response: discard the rest of the body so that the sender can finish sending and read the response.
 * Only then answer (with "Connection: close" Node closes the socket right after the response; if unread
 * data were still pending, the connection would break hard and browsers and fetch would see only a "network error" instead of "too large").
 * At the latest after BEFORE_413_DERIVE_MS the answer is sent anyway.
 * @param {import('node:http').IncomingMessage} req Request
 * @param {() => void} reply sends the 413 response
 * @returns {void}
 */
function toDeriveReply(req, reply) {
  let done = false;
  /** answer exactly once (end, abort or deadline) @returns {void} */
  const on = () => { if (done) return; done = true; clearTimeout(t); reply(); };
  const t = setTimeout(on, BEFORE_413_DERIVE_MS);
  t.unref();
  req.once('end', on);
  req.once('close', on);
  req.resume();
}
/** a JSON body (at most 2 MB) may take this long in total (EXT-2) */
const JSON_BODY_DEADLINE_MS = Number(process.env.JSON_BODY_DEADLINE_MS) || 60000; // environment variable for tests only
/**
 * Read the JSON body of a request (at most 2 MB, at most 60 s); empty body = {}.
 * @param {AppRequest} req Request
 * @returns {Promise<*>} the parsed JSON
 * @throws {HttpError} 413 if the body is too large, 400 for invalid JSON (too slow: the connection is closed)
 */
export async function readBody(req) {
  const deadline = setTimeout(() => req.destroy(Object.assign(new Error('Anfrage kam zu langsam'), { code: 'ETIMEDOUT' })), JSON_BODY_DEADLINE_MS);
  let chunks;
  try { chunks = await bodyChunks(req); } finally { clearTimeout(deadline); }
  if (!chunks.length) return {};
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Ungültiges JSON'); }
  // null, a number or a text as body gave 500 in many routes, even unauthenticated at auth/login (A9e-07); lists stay allowed
  if (body === null || typeof body !== 'object') throw new HttpError(400, 'Ungültige Anfrage: Objekt erwartet');
  const named = fieldAliasBody(req, body); // old API field names -> new ones (field-aliases.tsv), only for a signed-in request with a rule
  return bodyFor(req.me, req.url ?? '', named);
}

/**
 * Plain page without scripts (block page 403, "not found" 404).
 * @param {AppResponse} res Response
 * @param {number} status HTTP status
 * @param {string} message Notice (HTML, only fixed texts from the code)
 * @returns {void}
 */
export function sendSimplePage(res, status, message) {
  res.staticPage = true;
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Layerholm</title>'
    + `<body style="font-family:sans-serif;max-width:32em;margin:3em auto;padding:0 1em"><h2>Layerholm</h2><p>${message}</p></body>`);
}

/**
 * Is the error "database locked" (a foreign process holds a write lock longer than busy_timeout)?
 * @param {any} e Error
 * @returns {boolean}
 */
function isDbBusy(e) {
  return e && (e.errcode === 5 || e.errcode === 6 || /database is locked|SQLITE_BUSY/i.test(String(e.message || '')));
}

/**
 * Response to "database locked" (503).
 * @param {AppResponse} res
 * @param {Error} e
 * @returns {void}
 */
function databaseLocked(res, e) {
  // only to the system log: console.* would also write to the app log - into the locked database (another 1 s of waiting)
  process.stderr.write(`Datenbank von einem anderen Programm gesperrt: ${e.message}\n`);
  if (!res.headersSent) send(res, 503, { error: 'Die Datenbank ist von einem anderen Programm gesperrt. Versuche es gleich noch einmal' });
  else res.end();
}

/**
 * Response to EROFS: the service may not write to this folder (without the path to the outside, that is in the server log).
 * @param {AppResponse} res
 * @param {Error} e
 * @returns {void}
 */
function readOnly(res, e) {
  console.error('Schreibzugriff verweigert (EROFS):', errorText(e));
  if (!res.headersSent) send(res, 507, { error: READ_ONLY });
  else res.end();
}

/** HTTP status `storage full` and `unavailable` */
const HTTP_NO_SPACE = 507, HTTP_UNAVAILABLE = 503;
/**
 * Response to a failed write (disk full, permissions, faulty drive): the cause in German, without the path (that is in the server log).
 * @param {AppResponse} res
 * @param {Error} e
 * @returns {void}
 */
function writeFailed(res, e) {
  console.error('Schreiben oder Lesen gescheitert:', errorText(e));
  const status = ['ENOSPC', 'EDQUOT'].includes(writeCode(e)) ? HTTP_NO_SPACE : HTTP_UNAVAILABLE;
  if (!res.headersSent) send(res, status, { error: `Das hat nicht geklappt: ${writeCause(e)}. Behebe die Ursache und versuche es noch einmal.` });
  else res.end();
}

/** What a refused request may say besides the message */
const EXTRA_FIELDS = /** @type {const} */ (['hint', 'certificate', 'duplicate', 'occupied', 'lent', 'in_slot', 'alarm', 'confirm', 'reason']);

/**
 * Answer the error of a request (500 without internal details).
 * @param {AppResponse} res Response
 * @param {Error & { status?: number, need_code?: boolean, auth?: boolean, hint?: string, certificate?: object, duplicate?: boolean,
 *   lent?: boolean, in_slot?: boolean, occupied?: object[], alarm?: boolean, confirm?: boolean, reason?: string }} e Error
 * @returns {void}
 */
export function sendRequestError(res, e) {
  if (!e.status && isDbBusy(e)) return databaseLocked(res, e);
  // bk2-2: the service runs with ProtectSystem=strict; a folder outside ReadWritePaths is read-only for it
  if (!e.status && /** @type {any} */ (e).code === 'EROFS') return readOnly(res, e);
  if (!e.status && writeCode(e)) return writeFailed(res, e); // disk full, no permission, faulty drive: say so instead of "internal error"
  // badly encoded address (e.g. "/%E0") is an error of the request, not of the server
  const status = e.status || (e instanceof URIError ? 400 : 500);
  if (status === 500) console.error(e);
  // For 500 give no internal messages (paths, SQL) to the outside; pass on extra fields such as need_code
  /** @type {Record<string, any>} */
  const body = { error: status === 500 ? 'Interner Fehler. Einzelheiten stehen im Server-Protokoll' : plainError(e.message || 'Fehler') };
  if (e.need_code) body.need_code = true;
  if (e.auth) body.auth = true;
  // duplicate = booked before: the app asks and sends again
  if (status !== 500) for (const key of EXTRA_FIELDS) if (e[key]) body[key] = e[key];
  // 413: the rest of the body was not read; the connection cannot be reused (otherwise the next request hangs
  // on the same socket until the idle timeout, a1c-01). First drain the rest, then answer with "Connection: close".
  if (status === 413 && !res.headersSent) {
    res.setHeader('Connection', 'close');
    const req = res.req;
    if (req && !req.complete && !req.destroyed) return toDeriveReply(req, () => { if (!res.headersSent) send(res, status, body); });
  }
  if (!res.headersSent) send(res, status, body);
  else res.end();
}
