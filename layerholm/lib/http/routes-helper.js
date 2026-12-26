// Small helpers for API routes: read the raw data of a request (file uploads without JSON) with a size limit or write it to
// a file, replies with fixed content or as a data stream, admin check, pick a handler from a route table,
// paging and search.
import fs from 'node:fs';
import { pipeline } from 'node:stream';
import { HttpError } from './http-error.js';

/** how often (in bytes) a running upload checks the free space – without Content-Length the check never ran before (BT9-06) */
export const PLACE_CHECK_ALL = 64 * 1024 * 1024;
/** message when space runs short in the middle of an upload */
const PLACE_FULL = 'Speicher fast voll, Datei nicht gespeichert. Einstellungen › Speicherplatz ansehen.';

/**
 * Write the request body as a data stream to a file (print files, queue, library – one version instead of three,
 * concept 01.12., stage 3). Above maxBytes the upload aborts immediately (413); on any error the partial file is
 * deleted.
 * @param {import('node:http').IncomingMessage} req incoming request
 * @param {string} target target file (usually a .part/temporary file that the caller renames afterwards)
 * @param {number} maxBytes highest allowed size in bytes
 * @param {import('../core/types.js').HttpErrorClass} HttpError error class of the server
 * @param {((bytes: number, fresh?: boolean) => boolean)|null} [place] space check (canWrite, freshly measured); asked every PLACE_CHECK_ALL bytes, false → 507
 * @returns {Promise<void>}
 * @throws {Error} HttpError 413 if the file is too large, 507 if storage is full, otherwise a write or connection error
 */
export async function requestInFile(req, target, maxBytes, HttpError, place = null) {
  const ws = fs.createWriteStream(target);
  try {
    await /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
      let size = 0, checked = 0;
      /** @param {number} status @param {string} text */
      const cancel = (status, text) => { req.destroy(); reject(new HttpError(status, text)); };
      req.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) return cancel(413, 'Datei zu groß');
        if (!place || size - checked < PLACE_CHECK_ALL) return;
        checked = size;
        if (!place(0, true)) cancel(507, PLACE_FULL); // measure fresh: the value from 30 s ago does not know about this upload (BT9d-04)
      });
      req.pipe(ws);
      ws.on('finish', resolve); ws.on('error', reject); req.on('error', reject);
    }));
  } catch (e) {
    // wait until the write stream is closed: otherwise its pending open creates the file again after the delete
    if (!ws.closed) await /** @type {Promise<void>} */ (new Promise((ok) => { ws.once('close', () => ok()); ws.destroy(); }));
    fs.rmSync(target, { force: true });
    throw e;
  }
}

/**
 * Reads the whole request body as a Buffer. If the limit is exceeded, reading aborts immediately –
 * so nobody can fill the server's memory with a huge file.
 * @param {AsyncIterable<Buffer>} req incoming request
 * @param {number} maxBytes highest allowed size in bytes
 * @param {string} tooLargeText error message for a file that is too large (status 413)
 * @param {import('../core/types.js').HttpErrorClass} HttpError error class of the server
 * @returns {Promise<Buffer>}
 */
export async function readRawLimited(req, maxBytes, tooLargeText, HttpError) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, tooLargeText);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * The request body must be a JSON object. readBody also returns null, numbers, text or lists (valid JSON);
 * an access like `'x' in body` would then abort with a TypeError (500) – so return a clean 400 instead.
 * @param {any} body parsed body
 * @param {import('../core/types.js').HttpErrorClass} HttpError error class of the server
 * @returns {Record<string, any>} the same body
 */
export function requireObjectBody(body, HttpError) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Ungültige Anfrage');
  return body;
}

/**
 * Reply 200 with fixed content (file download, image, CSV) – for JSON there is reply in the core.
 * @param {import('node:http').ServerResponse} res response
 * @param {import('node:http').OutgoingHttpHeaders} headers headers (Content-Type, Content-Disposition …)
 * @param {string|Buffer} body content
 * @returns {true}
 */
export function sendBuffer(res, headers, body) {
  res.writeHead(200, headers);
  res.end(body);
  return true;
}

/**
 * Reply 200: send a file as a data stream (do not load large files such as backups and videos into memory first).
 * @param {import('node:http').ServerResponse} res response
 * @param {import('node:http').OutgoingHttpHeaders} headers headers
 * @param {string} filePath file
 * @returns {true}
 */
export function sendFileStream(res, headers, filePath) {
  res.writeHead(200, headers);
  // pipeline destroys file and response when the client leaves early (a bare pipe() leaks the file handle, a12bd3-2)
  pipeline(fs.createReadStream(filePath), res, () => {});
  return true;
}

/**
 * Admins only, otherwise error 403.
 * @param {import('../core/types.js').AppRequest} req request (req.me = signed-in user)
 * @returns {void}
 * @throws {HttpError} 403 if no admin is signed in
 */
export function requireAdmin(req) {
  if (!req.me || req.me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
}

/** 1 MB in bytes – for readable size limits (`10 * MB`) */
export const MB = 1024 * 1024;

/**
 * Handler from a table "action → { method → handler }" – own entries only, nothing from the prototype
 * (otherwise the action "constructor" would match, for example).
 * @template T
 * @param {Record<string, Record<string, T>>} table
 * @param {string|undefined} action
 * @param {string} method
 * @returns {T|null}
 */
export function routeHandler(table, action, method) {
  const key = action || ''; // no action = entry ''
  if (!Object.hasOwn(table, key)) return null;
  return Object.hasOwn(table[key], method) ? table[key][method] : null;
}

// ---------- Load page by page (lists that grow large over years of data) ----------
// Without ?limit the lists return everything at once – selection lists, exports and scripts need that; with ?limit a page
// as { items, total, offset, limit } – the UI needs total for "load more (x of y)".
/** largest allowed page – more at once would again be the big response that paging is meant to avoid */
const PAGE_MAX = 500;
/** page size when limit is not a valid number */
const PAGE_DEFAULT = 100;
/** highest offset – protects against nonsense numbers (offset=1e400 would otherwise give "Infinity") */
const OFFSET_MAX = 10_000_000;
/** longest search term (characters) */
const QUERY_MAX = 200;

/**
 * Whole number within fixed bounds, otherwise the default.
 * @param {any} value input from the URL (text, null or missing)
 * @param {number} lo smallest allowed value
 * @param {number} hi largest allowed value
 * @param {number} fallback default for empty or invalid input
 * @returns {number} number between lo and hi, or the default
 */
export function clampInt(value, lo, hi, fallback) {
  // empty ("?limit=") or missing would be 0 for Number() → would become the lower bound (1 entry) instead of the default
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  const n = Math.floor(Number(value));
  return Number.isSafeInteger(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

/**
 * Paging values from the URL: null without ?limit (= whole list at once).
 * @param {URLSearchParams} sp search part of the URL
 * @returns {{ limit: number, offset: number, q: string }|null} page size, offset and search term
 */
export function pageParams(sp) {
  if (!sp.has('limit')) return null;
  return {
    limit: clampInt(sp.get('limit'), 1, PAGE_MAX, PAGE_DEFAULT),
    offset: clampInt(sp.get('offset'), 0, OFFSET_MAX, 0),
    q: String(sp.get('q') || '').trim().slice(0, QUERY_MAX),
  };
}

/**
 * One page from a fully sorted list.
 * @template T
 * @param {T[]} list whole (already filtered) list
 * @param {{ limit: number, offset: number }} page
 * @returns {{ items: T[], total: number, offset: number, limit: number }}
 */
export function pageOf(list, page) {
  return { items: list.slice(page.offset, page.offset + page.limit), total: list.length, offset: page.offset, limit: page.limit };
}

/**
 * Search: every word of the search term occurs in one of the texts (case-insensitive).
 * @param {string} q search term (empty = everything matches)
 * @returns {(...texts: any[]) => boolean}
 */
export function queryMatcher(q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return (...texts) => {
    if (!words.length) return true;
    const hay = texts.map((t) => (Array.isArray(t) ? t.join(' ') : String(t ?? ''))).join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  };
}
