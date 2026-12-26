// Test tool: a recording HTTP proxy in front of the internal port of the gateway. It forwards every request unchanged and appends one JSON
// line per exchange (method, path, query, header names, parsed bodies, status) to a file. Used to list every name on the wire between app
// and gateway (docs/architecture.md, "Sync protocol"). Switched on by the environment variable LAYERHOLM_WIRE_RECORD=<file> in
// tests/gateway-helpers.mjs (start); a recorder is also used by tests/sync-protocol-combos-test.mjs, which checks the traffic against the name table.
import fs from 'node:fs';
import http from 'node:http';

/**
 * Parse a body for the record: JSON if possible, else only its size.
 * @param {Buffer} buf
 * @returns {unknown}
 */
function bodyRecord(buf) {
  if (!buf.length) return null;
  try { return JSON.parse(buf.toString('utf8')); } catch { return { bytes: buf.length }; }
}

/**
 * Collect a stream completely.
 * @param {import('node:stream').Readable} stream
 * @returns {Promise<Buffer>}
 */
function readAll(stream) {
  return new Promise((resolve) => {
    /** @type {Buffer[]} */
    const parts = [];
    stream.on('data', (d) => parts.push(d));
    stream.on('end', () => resolve(Buffer.concat(parts)));
  });
}

/**
 * Forward one request to the gateway and give back its answer.
 * @param {import('node:http').IncomingMessage} req
 * @param {Buffer} body
 * @param {number} port
 * @returns {Promise<{ answer: import('node:http').IncomingMessage, buf: Buffer }|null>} null if the gateway is not reachable
 */
function forward(req, body, port) {
  return new Promise((resolve) => {
    const out = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: req.headers }, (answer) => {
      readAll(answer).then((buf) => resolve({ answer, buf }));
    });
    out.on('error', () => resolve(null));
    out.end(body);
  });
}

/**
 * Record of one exchange.
 * @param {import('node:http').IncomingMessage} req
 * @param {Buffer} body
 * @param {{ answer: import('node:http').IncomingMessage, buf: Buffer }} back
 * @returns {Record<string, unknown>}
 */
function exchangeRecord(req, body, back) {
  const [pathPart, query = ''] = String(req.url).split('?');
  return { method: req.method, path: pathPart, query: [...new URLSearchParams(query).keys()], requestHeaders: Object.keys(req.headers), request: bodyRecord(body),
    status: back.answer.statusCode, responseHeaders: Object.keys(back.answer.headers), response: bodyRecord(back.buf) };
}

/**
 * Start a recording proxy.
 * @param {number} targetPort internal port of the gateway
 * @param {{ file?: string, onExchange?: (e: any) => void }} [opt] file: JSON lines are appended; onExchange: called with each exchange
 * @returns {Promise<{ url: string, port: number, exchanges: any[], stop: () => Promise<void> }>}
 */
export async function startWireRecorder(targetPort, opt = {}) {
  /** @type {any[]} */
  const exchanges = [];
  const server = http.createServer(async (req, res) => {
    const body = await readAll(req);
    const back = await forward(req, body, targetPort);
    if (!back) { res.writeHead(502); res.end(); return; }
    const e = exchangeRecord(req, body, back);
    exchanges.push(e);
    if (opt.file) fs.appendFileSync(opt.file, `${JSON.stringify(e)}\n`);
    if (opt.onExchange) opt.onExchange(e);
    res.writeHead(back.answer.statusCode || 502, back.answer.headers);
    res.end(back.buf);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  return { url: `http://127.0.0.1:${port}`, port, exchanges, stop: closeServer(server) };
}

/**
 * Function that closes a server and its open connections.
 * @param {import('node:http').Server} server
 * @returns {() => Promise<void>}
 */
function closeServer(server) {
  return () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
}
