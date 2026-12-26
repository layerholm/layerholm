// Helpers for the tests of the sync protocol between app and gateway (protocol 11 = English names and words, 10 = English names with German words for the
// levels of protection, 9 = German names): start the app and the gateway from this clone or from an OLD state (a git commit, extracted from the repository,
// not rebuilt by hand), list the names that crossed the wire, and check them against the table in layerholm/shared/sync-names.js.
import http from 'node:http';
import path from 'node:path';
import { fixedPort, ok, TESTS } from './helpers.mjs';
import { runIn, start } from './gateway-helpers.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { startWireRecorder } from './wire-recorder.mjs';
import { COMMAND_TABLE, HEADER_TABLE, KEY_TABLE, headerNames, pathDialect, valuesFromWire10, valuesFromWire9 } from '../layerholm/shared/sync-names.js';
import { PROTOCOL_LATEST, PROTOCOL_OLDEST, PROTOCOL_PREVIOUS } from '../layerholm/shared/protocol.js';

/** The state before the English protocol (the base of step E1b2): it speaks protocol 9 only. */
export const OLD_COMMIT = 'e59999f8';
/** The state before the package P2 (all names English): app and gateway speak protocol 10 and 9, the guest interface and the switch words are German. */
export const P2_PREVIOUS_COMMIT = '0ef7ae38';
export const NEW_ROOT = path.resolve(TESTS, '..');

/**
 * Folder with the old state (layerholm/ of OLD_COMMIT).
 * @returns {string|null} the folder that holds layerholm/, or null if git, tar or the commit are not available (the test then skips)
 */
export function oldRoot() {
  return extractCommit(OLD_COMMIT, ['layerholm', 'server.js']);
}

/**
 * Folder with layerholm/ of a previous commit (the real previous version, taken from git).
 * @param {string} [commit] default P2_PREVIOUS_COMMIT
 * @returns {string|null} the folder that holds layerholm/, or null if git, tar or the commit are not available
 */
export function previousRoot(commit = P2_PREVIOUS_COMMIT) {
  return extractCommit(commit, ['layerholm', 'server.js']);
}

/**
 * Is a folder the state that speaks German values and German switch keys (OLD_COMMIT)? Every other state (this clone, P2_PREVIOUS_COMMIT) is English there.
 * @param {string} root folder that holds layerholm/
 * @returns {boolean}
 */
export const isGermanState = (root) => root !== NEW_ROOT && root.endsWith(`layerholm-old-${OLD_COMMIT}`);

/**
 * The newest protocol a state speaks (it asks with this one first or answers it).
 * @param {string} root folder that holds layerholm/
 * @returns {9|10|11}
 */
export function protocolOfRoot(root) {
  if (root === NEW_ROOT) return PROTOCOL_LATEST;
  return isGermanState(root) ? PROTOCOL_OLDEST : PROTOCOL_PREVIOUS;
}

/**
 * The protocol a pair ends up with: the newest one both sides speak.
 * @param {string} appRoot
 * @param {string} gatewayRoot
 * @returns {9|10|11}
 */
export const agreedProtocol = (appRoot, gatewayRoot) => /** @type {9|10|11} */ (Math.min(protocolOfRoot(appRoot), protocolOfRoot(gatewayRoot)));

/**
 * Create the sync key of a gateway data folder with the gateway of a state.
 * @param {string} root folder that holds layerholm/
 * @param {string} data data folder of the gateway
 * @returns {string} path of the key file
 */
export function createKey(root, data) {
  const r = runIn(path.join(root, 'layerholm', 'gateway'), data, {}, '--create-key');
  if (r.code !== 0) throw new Error(`--create-key failed: ${r.text}`);
  return path.join(data, 'sync-key.json');
}

/**
 * Start the gateway of a state as a real process and wait until it reports its ports.
 * @param {string} root folder that holds layerholm/
 * @param {string} data data folder
 * @param {{ guestPort: number, internalPort: number }} ports fixed ports (so a replaced gateway comes back on the same ports)
 * @returns {Promise<{ running: boolean, log: () => string, G: string, stop: () => Promise<void> }>}
 */
export async function startGatewayFrom(root, data, ports) {
  // GATEWAY_FILES: files of the guests are on, GATEWAY_IMAGE_SCAN=0: photos are taken without clamd (the flows send a file and a photo)
  const extra = { GATEWAY_PORT: String(ports.guestPort), GATEWAY_SYNC_PORT: String(ports.internalPort), GATEWAY_FILES: '1', GATEWAY_IMAGE_SCAN: '0' };
  const g = await start(data, extra, path.join(root, 'layerholm', 'gateway'));
  return { running: g.running, log: g.log, G: g.G, stop: g.stop };
}

export { fixedPort }; // moved to helpers.mjs (also used by the unit tests)

/**
 * Two free ports for a gateway.
 * @returns {Promise<{ guestPort: number, internalPort: number }>}
 */
export async function gatewayPorts() {
  const guestPort = await fixedPort();
  let internalPort = await fixedPort();
  while (internalPort === guestPort) internalPort = await fixedPort();
  return { guestPort, internalPort };
}

/**
 * Pipe one request through to a port.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} port
 * @param {Record<string, string>} extra headers that are added
 * @returns {void}
 */
function pipeThrough(req, res, port, extra) {
  const out = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: { ...req.headers, ...extra } }, (answer) => {
    res.writeHead(answer.statusCode || 502, answer.headers);
    answer.pipe(res);
  });
  out.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(out);
}

/**
 * The marker name for the protocol that a request claims (`x-claim-11`). The wire recorder keeps the names of the headers, not their values, and the
 * English paths of protocols 10 and 11 are the same, so the claimed number (a signed header) is the only difference between the two.
 * @param {http.IncomingHttpHeaders} headers
 * @returns {string}
 */
function claimMarker(headers) {
  const names = [PROTOCOL_LATEST, PROTOCOL_OLDEST].map((dialect) => headerNames(dialect).protocol);
  const value = names.map((name) => headers[name]).find((v) => v !== undefined);
  return `x-claim-${String(value).replace(/\D/g, '') || 'none'}`;
}

/**
 * A recording proxy in front of the internal port of a gateway (tests/wire-recorder.mjs) that also notes the protocol number each request claims.
 * @param {number} targetPort internal port of the gateway
 * @returns {Promise<{ url: string, port: number, exchanges: any[], stop: () => Promise<void> }>}
 */
export async function startRecorder(targetPort) {
  const inner = await startWireRecorder(targetPort);
  const front = http.createServer((req, res) => pipeThrough(req, res, inner.port, { [claimMarker(req.headers)]: '1' }));
  await new Promise((resolve) => front.listen(0, '127.0.0.1', () => resolve(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (front.address()).port;
  /** Close the front server, then the recorder behind it. */
  const stop = async () => { front.closeAllConnections(); await new Promise((resolve) => front.close(() => resolve(undefined))); await inner.stop(); };
  return { url: `http://127.0.0.1:${port}`, port, exchanges: inner.exchanges, stop };
}

const HTTP_NOT_FOUND = 404;
const OPAQUE_KEYS = new Set(['points', 'catalog_answers', ...['points', 'catalog_answers'].map((k) => KEY_TABLE.toGerman.get(k) ?? k)]);
/** Header name of the marker of the front proxy (not a name of the protocol). */
const CLAIM_MARKER = /^x-claim-/;

/**
 * Which protocol number did the request of an exchange claim?
 * @param {any} e recorded exchange
 * @returns {string|undefined}
 */
function claimedOf(e) {
  return /** @type {string[]} */ (e.requestHeaders || []).find((n) => CLAIM_MARKER.test(n))?.replace(CLAIM_MARKER, '');
}

/**
 * Which dialect did an exchange use (by its path and the number it claims)? null for /health and anything outside /sync/.
 * @param {any} exchange
 * @returns {9|10|11|null}
 */
export function dialectOf(exchange) {
  if (!exchange.path.startsWith('/sync/')) return null;
  return pathDialect(exchange.path, exchange.claimed ?? claimedOf(exchange))?.dialect ?? null;
}

/**
 * Is a name of this kind in the table in this dialect?
 * @param {Array<[string, string]>} pairs
 * @param {string} name
 * @param {9|10|11} dialect protocol 9 uses the old column, the others the English one
 * @returns {boolean}
 */
const inTable = (pairs, name, dialect) => pairs.some((pair) => pair[dialect === PROTOCOL_OLDEST ? 0 : 1] === name);

/**
 * Collect keys of a JSON value that are not in the table for this dialect (free keys inside material maps do not count).
 * @param {unknown} value
 * @param {9|10|11} dialect
 * @param {Set<string>} out
 * @returns {void}
 */
function collectUnknown(value, dialect, out) {
  if (Array.isArray(value)) { value.forEach((item) => collectUnknown(item, dialect, out)); return; }
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (key !== 'bytes' && !inTable(KEY_TABLE.pairs, key, dialect)) out.add(key);
    const isMap = item && typeof item === 'object' && !Array.isArray(item);
    if (isMap && OPAQUE_KEYS.has(key)) Object.values(item).forEach((inner) => collectUnknown(inner, dialect, out));
    else collectUnknown(item, dialect, out);
  }
}

/**
 * The event lines of an answer as parsed payloads (a payload is a JSON text; one that is no JSON gives `undefined`).
 * @param {any} answer
 * @param {9|10|11} dialect
 * @returns {unknown[]}
 */
function payloadsOf(answer, dialect) {
  /** The key as the dialect writes it. */
  const name = (/** @type {string} */ english) => (dialect === PROTOCOL_OLDEST ? KEY_TABLE.toGerman.get(english) ?? english : english);
  const lines = answer && answer[name('events')];
  if (!Array.isArray(lines)) return [];
  return lines.map((line) => { try { return JSON.parse(line[name('payload')]); } catch { /* not JSON */ return undefined; } });
}

/**
 * Names of one exchange that are not in the table. The body of a 404 answer is not checked: an old gateway answers the English path it does not know
 * with its own German error (the app takes that as the sign to fall back to protocol 9).
 * @param {any} e recorded exchange
 * @param {9|10|11} dialect
 * @returns {Set<string>}
 */
function namesOutsideTable(e, dialect) {
  /** @type {Set<string>} */
  const found = new Set();
  collectUnknown(e.request, dialect, found);
  if (e.status !== HTTP_NOT_FOUND) {
    collectUnknown(e.response, dialect, found);
    for (const payload of payloadsOf(e.response, dialect)) if (payload === undefined) found.add('(payload is no JSON)'); else collectUnknown(payload, dialect, found);
  }
  for (const q of e.query) if (!inTable(KEY_TABLE.pairs, q, dialect)) found.add(`?${q}`);
  for (const h of e.requestHeaders.filter((/** @type {string} */ name) => name.startsWith('x-') && !CLAIM_MARKER.test(name))) {
    if (!inTable(HEADER_TABLE.pairs, h, dialect)) found.add(`header ${h}`);
  }
  return found;
}

/**
 * Names on the wire that are not in the table for the dialect the exchange used: keys of both bodies and of the event payloads, query keys, request headers.
 * @param {any[]} exchanges recorded by startRecorder
 * @returns {string[]} one line per exchange with a name that is not in the table; empty if all names are known
 */
export function unknownNames(exchanges) {
  return exchanges.flatMap((e) => {
    const dialect = dialectOf(e);
    const found = dialect ? namesOutsideTable(e, dialect) : new Set();
    return found.size ? [`${e.method} ${e.path}: ${[...found].join(', ')}`] : [];
  });
}

/**
 * Words that a translation changes (a word of an older dialect on a newer one), as `key=word`.
 * @param {any} before
 * @param {any} after the same value translated
 * @param {string[]} out
 * @param {string} [key]
 * @returns {void}
 */
function changedWords(before, after, out, key = '') {
  if (Array.isArray(before)) { before.forEach((item, i) => changedWords(item, after[i], out, key)); return; }
  if (before && typeof before === 'object') { for (const [k, item] of Object.entries(before)) changedWords(item, after[k], out, k); return; }
  if (before !== after) out.push(`${key}=${before}`);
}

/**
 * Words on the wire that do not belong to the dialect of the exchange: protocol 11 carries English words only, protocol 10 English ones except the levels of
 * protection (a word that a table of an older dialect translates is a word of that dialect). Protocol 9 is not checked here (its keys are German).
 * @param {any[]} exchanges recorded by startRecorder
 * @returns {string[]} one line per word
 */
export function unknownWords(exchanges) {
  return exchanges.flatMap((e) => {
    const dialect = dialectOf(e);
    if (dialect !== PROTOCOL_LATEST && dialect !== PROTOCOL_PREVIOUS) return [];
    const bodies = [e.request, ...(e.status === HTTP_NOT_FOUND ? [] : [e.response, ...payloadsOf(e.response, dialect)])];
    /** @type {string[]} */
    const found = [];
    for (const body of bodies) {
      // protocol 11: no word of protocol 10 or older; protocol 10: the words of protocol 10 are fine, so look at what is left after translating them
      const base = dialect === PROTOCOL_LATEST ? body : valuesFromWire10(body);
      changedWords(base, valuesFromWire9(base), found);
    }
    return found.map((w) => `${e.method} ${e.path}: ${w}`);
  });
}

/**
 * The command names that crossed the wire (path /sync/command), checked against the column of the table that belongs to the dialect of the exchange.
 * @param {any[]} exchanges recorded by startRecorder
 * @returns {{ seen: Set<string>, strays: string[] }} the English names of all commands sent, and the lines for names that are not in the table
 */
export function commandsOnWire(exchanges) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const strays = [];
  for (const e of exchanges.filter((x) => x.method === 'POST' && dialectOf(x) !== null && pathDialect(x.path)?.path === '/sync/command')) {
    const dialect = /** @type {9|10|11} */ (dialectOf(e));
    const name = e.request && e.request[dialect === PROTOCOL_OLDEST ? KEY_TABLE.toGerman.get('kind') : 'kind'];
    if (typeof name !== 'string') continue;
    seen.add(dialect === PROTOCOL_OLDEST ? (COMMAND_TABLE.toEnglish.get(name) ?? name) : name);
    if (!inTable(COMMAND_TABLE.pairs, name, dialect)) strays.push(`${e.path} (protocol ${dialect}): ${name}`);
  }
  return { seen, strays };
}

/**
 * The exchanges of /sync/ in the order they happened, with their dialect.
 * @param {any[]} exchanges
 * @returns {Array<{ dialect: 9|10|11, status: number, method: string, path: string }>}
 */
export function syncOnly(exchanges) {
  return exchanges.map((e) => ({ dialect: dialectOf(e), status: e.status, method: e.method, path: e.path })).filter((e) => e.dialect !== null)
    .map((e) => /** @type {{ dialect: 9|10|11, status: number, method: string, path: string }} */ (e));
}

/**
 * Check that every name, word and command name on the wire is in the table.
 * @param {string} label text of the checks
 * @param {any[]} exchanges recorded by startRecorder
 * @returns {{ seen: Set<string>, strays: string[] }} the commands on the wire
 */
export function checkWireTable(label, exchanges) {
  ok(unknownNames(exchanges).length === 0, `${label}: every name on the wire is in the table (${unknownNames(exchanges).slice(0, 5).join(' | ')})`);
  ok(unknownWords(exchanges).length === 0, `${label}: every word on the wire is in the table (${unknownWords(exchanges).slice(0, 5).join(' | ')})`);
  const commands = commandsOnWire(exchanges);
  ok(commands.strays.length === 0, `${label}: every command name on the wire is in the table (${commands.strays.slice(0, 5).join(' | ')})`);
  return commands;
}

/**
 * The lines for names and words on the wire that are not in the table.
 * @param {any[]} exchanges recorded by startRecorder
 * @returns {string[]}
 */
function wireStrays(exchanges) {
  return [...unknownNames(exchanges), ...unknownWords(exchanges)];
}

/**
 * Check that no name or word on the wire is outside the table.
 * @param {{ recorder: { exchanges: any[] } }} harness
 * @param {string} message text of the check
 * @returns {void}
 */
export function checkNoStrays(harness, message) {
  const strays = wireStrays(harness.recorder.exchanges);
  ok(strays.length === 0, `${message} (${strays.slice(0, 5).join(' | ')})`);
}
