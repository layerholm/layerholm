// Call the app's own interface within the same process (sample data, MCP): rebuilt request and response - without network, without
// cookie and without a log entry per line. Entry point: createInternalApi({ apiParts, reject, forward }) -> { internalApi }.
// Created in server.js; the checks (reject: permissions, never /api/demo; forward: feature lock, workbench, handleApi)
// come from there, so the whole check chain stays in one place. Here only the rebuild and the collection of the response.
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';

/** @typedef {import('../core/types.js').AppRequest} AppRequest Request */
/** @typedef {import('./http-answer.js').AppResponse} AppResponse Response */

// an internal call waits at most this long for a response that is only sent later (asynchronously)
const INTERNAL_API_TIMEOUT_MS = 30000;

/**
 * @typedef {EventEmitter & { req: object, statusCode: number, writtenStatus: number, headersSent: boolean,
 *   writableEnded: boolean, chunks: Buffer[], ended: Promise<void> }} FakeResponse Response of an internal call
 */

/**
 * writeHead of the rebuilt response: remember the status, take over headers from a passed object.
 * @param {FakeResponse} res rebuilt response
 * @param {Record<string, any>} headers collected headers (lower case)
 * @param {number} code HTTP status
 * @param {any[]} rest further arguments of writeHead (status text and/or headers)
 * @returns {FakeResponse}
 */
function rebuiltWriteHead(res, headers, code, rest) {
  res.writtenStatus = code;
  res.statusCode = code;
  res.headersSent = true;
  const headerObject = rest.find((x) => x && typeof x === 'object');
  if (headerObject) for (const [k, v] of Object.entries(headerObject)) headers[k.toLowerCase()] = v;
  return res;
}

/**
 * end of the rebuilt response: collect the last part, mark as ended (only on the first call).
 * @param {FakeResponse} res rebuilt response
 * @param {Buffer|string|undefined} chunk last part
 * @param {() => void} markEnded fulfils res.ended
 * @returns {FakeResponse}
 */
function rebuiltEnd(res, chunk, markEnded) {
  if (res.writableEnded) return res;
  if (chunk) res.chunks.push(Buffer.from(chunk));
  res.writableEnded = true;
  markEnded();
  res.emit('finish');
  return res;
}

/**
 * Rebuild of the parts of http.ServerResponse that the modules use; collects status and content (for internalApi).
 * writtenStatus = only what writeHead has set (a directly set statusCode does not count here).
 * @param {object} req rebuilt request
 * @returns {FakeResponse}
 */
function rebuiltAnswer(req) {
  const res = /** @type {FakeResponse} */ (new EventEmitter()); // completed right below via Object.assign
  const headers = {};
  let markEnded;
  const ended = new Promise((resolve) => { markEnded = resolve; });
  Object.assign(res, {
    req, statusCode: 200, writtenStatus: 200, headersSent: false, writableEnded: false, chunks: [], ended,
    setHeader: (k, v) => { headers[String(k).toLowerCase()] = v; },
    getHeader: (k) => headers[String(k).toLowerCase()],
    removeHeader: (k) => { delete headers[String(k).toLowerCase()]; },
    writeHead: (code, ...rest) => rebuiltWriteHead(res, headers, code, rest),
    write: (chunk) => { if (chunk) res.chunks.push(Buffer.from(chunk)); return true; },
    end: (chunk) => rebuiltEnd(res, chunk, markEnded),
  });
  return res;
}

/**
 * Returns the JSON of the response, or the text if it is not JSON.
 * @param {FakeResponse} res collected response
 * @returns {*} JSON of the response, or the text if it is not JSON
 */
function parseFakeResponseBody(res) {
  const text = Buffer.concat(res.chunks).toString('utf8');
  try { return JSON.parse(text); } catch { return text; /* not a JSON response: return the text */ }
}

/**
 * Create internal calls.
 * @param {object} deps
 * @param {(pathname: string) => string[]} deps.apiParts path parts after /api/ (same rule as for requests from the network)
 * @param {(me: object, method: string, parts: string[]) => { status: number, body: any }|null} deps.reject response if the call
 *   is not allowed, otherwise null
 * @param {(req: AppRequest, res: AppResponse, parts: string[], url: URL, me: object) => Promise<any>} deps.forward feature lock,
 *   workbench and handleApi (server.js)
 * @returns {{ internalApi: (me: object, method: string, p: string, body?: any) => Promise<{ status: number, body: any }> }}
 */
export function createInternalApi({ apiParts, reject, forward }) {
  /**
   * Call the app's own interface within the same process (sample data, MCP): same checks as a request from the
   * app, but without network, without cookie and without a log entry per line.
   * @param {object} me signed-in user (or API key)
   * @param {string} method HTTP method
   * @param {string} p path after /api/ (with query part)
   * @param {*} [body] JSON body
   * @returns {Promise<{ status: number, body: * }>}
   */
  async function internalApi(me, method, p, body) {
    const url = new URL(`/api/${p}`, 'http://localhost');
    const parts = apiParts(url.pathname);
    // rebuilt request: a data stream, extended below with the fields of an IncomingMessage
    const req = /** @type {AppRequest} */ (/** @type {unknown} */ (Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))])));
    Object.assign(req, {
      method, url: url.pathname + url.search, headers: { host: 'localhost', 'content-type': 'application/json' }, me,
      socket: { remoteAddress: '127.0.0.1' }, internal: true,
    });
    const res = rebuiltAnswer(req);
    // same checks as a request from the network (the reject check from server.js)
    const rejected = reject(me, method, parts);
    if (rejected) return rejected;
    try {
      // the rebuild covers only the parts of a ServerResponse that the routes use - hence the cast
      await forward(req, /** @type {AppResponse} */ (/** @type {unknown} */ (res)), parts, url, me);
      if (!res.writableEnded) await Promise.race([res.ended, new Promise((r) => setTimeout(r, INTERNAL_API_TIMEOUT_MS))]);
    } catch (e) {
      return { status: e.status || 500, body: { error: e.status ? e.message : 'Fehler' } };
    }
    return { status: res.writtenStatus, body: parseFakeResponseBody(res) };
  }

  return { internalApi };
}
