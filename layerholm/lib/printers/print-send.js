// Send a sliced file from the queue directly to the printer (and start it right away on request),
// for Klipper (Moonraker), OctoPrint and PrusaLink. Not Bambu Lab here: either "Open in slicer" or,
// at your own risk, feature "bambu_send", via lib/printers/bambu-send.js (FTPS + MQTT).
//   Moonraker:  POST /server/files/upload (multipart: file, root=gcodes, print=true)
//   OctoPrint:  POST /api/files/local     (multipart: file, select=true, print=true), Header X-Api-Key
//   PrusaLink:  PUT  /api/v1/files/<storage>/<name>, header Print-After-Upload, Overwrite; Digest or X-Api-Key
// The addresses come from the printer setting (same as for the live connection).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { baseUrl, readWithLimit } from './adapters/common.js';
import { PRINTER_TYPES, PRINTER_UNREACHABLE_HINT, printerType, suffixFits, sendTypesText } from './printer-types.js';
import { cutText } from '../../shared/cut-text.js';

/**
 * Credentials: API key or user/password (Digest).
 * @typedef {{ apiKey?: string, user?: string, pass?: string }} SendAuth
 */

/**
 * Types that receive files directly, derived from lib/printers/printer-types.js (property send).
 * @type {Record<string, { name: string, port: number, extensions: string[] }>}
 */
export const SEND_IFACES = Object.fromEntries(Object.entries(PRINTER_TYPES).filter(([, t]) => t.send)
  .map(([id, t]) => [id, { name: /** @type {{ name: string }} */ (t.send).name, port: t.port, extensions: [.../** @type {{ extensions: string[] }} */ (t.send).extensions] }]));
/**
 * MD5 checksum: HTTP Digest (RFC 2617) prescribes MD5.
 * @param {string} s text
 * @returns {string} MD5 as hex
 */
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
/** Counter value of the request (nc): only one attempt per challenge, therefore fixed 1 */
const DIGEST_NONCE_COUNT = '00000001';
/** Length of the own random number cnonce in bytes */
const DIGEST_CNONCE_BYTES = 8;
/**
 * HTTP Digest response to the printer's challenge (only one attempt per challenge, therefore nc fixed 1).
 * @param {string} challenge WWW-Authenticate header line
 * @param {{ user: string, pass: string, method: string, uri: string }} request
 * @returns {string} value for Authorization
 */
function digest(challenge, { user, pass, method, uri }) {
  const params = Object.fromEntries([...challenge.matchAll(/(?<!\w)(\w+)=(?:"([^"]*)"|([^,\s]+))/g)].map((m) => [m[1].toLowerCase(), m[2] ?? m[3]]));
  const ha1 = md5(`${user}:${params.realm}:${pass}`), ha2 = md5(`${method}:${uri}`);
  const qop = params.qop ? params.qop.split(',').map((x) => x.trim()).find((x) => x === 'auth') : null;
  const cnonce = crypto.randomBytes(DIGEST_CNONCE_BYTES).toString('hex'), nc = DIGEST_NONCE_COUNT;
  const response = qop ? md5(`${ha1}:${params.nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : md5(`${ha1}:${params.nonce}:${ha2}`);
  return `Digest username="${user}", realm="${params.realm}", nonce="${params.nonce}", uri="${uri}", response="${response}"`
    + `${params.opaque ? `, opaque="${params.opaque}"` : ''}`
    + `${qop ? `, qop=${qop}, nc=${nc}, cnonce="${cnonce}"` : ''}`
    + `${params.algorithm ? `, algorithm=${params.algorithm}` : ''}`;
}
/**
 * Network error as an understandable text (without credentials).
 * @param {any} e error from fetch
 * @param {string} url requested address
 * @returns {string} message with host name
 */
const netText = (e, url) => {
  const host = (() => { try { return new URL(url).host; } catch { return url; } })();
  const code = (e && e.cause && e.cause.code) || e.code || '';
  if (e.name === 'TimeoutError') return `${host} antwortet nicht`;
  if (code === 'ECONNREFUSED') return `${host} lehnt die Verbindung ab (Drucker aus oder falscher Port?)`;
  if (code === 'EHOSTUNREACH' || code === 'ENOTFOUND') return `${host} nicht erreichbar. ${PRINTER_UNREACHABLE_HINT}`;
  return `${host}: ${(e.cause && e.cause.message) || e.message}`;
};
const SEND_TIMEOUT_MS = 300000;      // large files take a while over Wi-Fi
/** Wait time for the empty request that only fetches the Digest challenge (ms) */
const DIGEST_PROBE_TIMEOUT_MS = 10000;
/** Largest answer of a printer to an upload or a start command that is read */
const ANSWER_BYTES = 1024 * 1024;
const PRUSALINK_STORAGES = ['usb', 'local']; // mostly "usb" (MK4, MINI, XL); older/other: "local"
/** at most this much of the response text goes into the error message */
const MAX_ERROR_TEXT = 200;
/**
 * Discard the response content so that the connection is freed.
 * @param {Response} r response
 * @returns {Promise<void>|undefined}
 */
const discardBody = (r) => r.body?.cancel().catch(() => {}); // abort error does not matter: the response is not needed

/**
 * Printer's error message from the response (JSON with error/message/title or text).
 * @param {string} text response text
 * @returns {string} message
 */
function printerErrorMessage(text) {
  let msg = cutText(text, MAX_ERROR_TEXT);
  try {
    const parsed = JSON.parse(text);
    msg = (parsed.error && (parsed.error.message || parsed.error)) || parsed.message || parsed.title || msg;
  } catch { /* no JSON, take the text */ }
  return msg;
}

/**
 * Digest: fetch the challenge with an empty request so that the large file is transferred only once.
 * @param {string} url target address
 * @param {string} method HTTP method
 * @param {SendAuth} auth user/password
 * @param {(extraHeaders?: object) => Promise<Response>} go the actual request
 * @returns {Promise<Response>}
 */
async function sendWithDigest(url, method, auth, go) {
  const probe = await fetch(new URL('/api/v1/info', url), { signal: AbortSignal.timeout(DIGEST_PROBE_TIMEOUT_MS) });
  let challenge = probe.headers.get('www-authenticate') || '';
  await discardBody(probe);
  const target = new URL(url);
  /** Authorization header line for the current challenge (empty if the printer does not require Digest). @returns {Record<string, string>} */
  const authHeader = () => (/^digest/i.test(challenge)
    ? { Authorization: digest(challenge, { user: auth.user, pass: auth.pass || '', method, uri: target.pathname + target.search }) }
    : {});
  let r = await go(authHeader());
  // Nonce expired ("stale"): repeat once with the new challenge
  if (r.status === 401 && /^digest/i.test(r.headers.get('www-authenticate') || '')) {
    challenge = r.headers.get('www-authenticate');
    await discardBody(r);
    r = await go(authHeader());
  }
  return r;
}

/**
 * Request with a body; for PrusaLink with Digest login (first without, then with the answer to the challenge).
 * @param {string} url target address
 * @param {{ method: string, headers?: object, body?: any, auth?: SendAuth|null, timeout?: number }} options
 *   body may be a function (created anew per attempt)
 * @returns {Promise<string>} response text
 */
export async function send(url, { method, headers = {}, body, auth, timeout = SEND_TIMEOUT_MS }) {
  /**
   * The request itself. Do not follow redirects: otherwise the API key (X-Api-Key) would go along to another address.
   * @param {object} [extra] additional header lines (login)
   * @returns {Promise<Response>}
   */
  const go = (extra = {}) => fetch(url, {
    method, headers: { ...headers, ...extra }, body: typeof body === 'function' ? body() : body, signal: AbortSignal.timeout(timeout), redirect: 'manual',
  });
  let r;
  try {
    if (auth && auth.user) r = await sendWithDigest(url, method, auth, go);
    else r = await go(auth && auth.apiKey ? { 'X-Api-Key': auth.apiKey } : {});
  } catch (e) { throw new Error(netText(e, url)); }
  if (r.status === 401 || r.status === 403) {
    await discardBody(r);
    throw new Error(auth && auth.user ? 'Anmeldung abgelehnt (Benutzer/Passwort prüfen)' : 'Zugriff verweigert (API-Key prüfen)');
  }
  const text = (await readWithLimit(r, ANSWER_BYTES, 'Antwort des Druckers').catch(() => Buffer.alloc(0))).toString('utf8'); // unreadable or huge: no text
  if (!r.ok) {
    const msg = printerErrorMessage(text);
    throw Object.assign(new Error(`Drucker meldet HTTP ${r.status}${msg ? `: ${msg}` : ''}`), { status: r.status });
  }
  return text;
}

/**
 * Multipart form (Moonraker/OctoPrint): file plus fixed fields, "print" only when starting.
 * @param {() => Blob} blob delivers the file content
 * @param {string} name file name on the printer
 * @param {Array<[string, string]>} fields fixed form fields
 * @param {boolean} start print right away?
 * @returns {() => FormData} creates a new form per attempt
 */
const uploadForm = (blob, name, fields, start) => () => {
  const form = new FormData();
  form.append('file', blob(), name);
  for (const [key, value] of fields) form.append(key, value);
  if (start) form.append('print', 'true');
  return form;
};

/**
 * One upload attempt; returns the error instead of throwing it so that the caller can try the next storage.
 * @param {string} url target address
 * @param {object} options as for send()
 * @returns {Promise<(Error & { status?: number })|null>} null = uploaded
 */
async function sendOrError(url, options) {
  try {
    await send(url, options);
    return null;
  } catch (e) {
    return e;
  }
}

/**
 * PrusaLink: PUT into the first storage that exists (404 → try the next).
 * @param {{ login?: string, code?: string }} cfg printer setting
 * @param {string} base base URL
 * @param {string} name file name on the printer
 * @param {{ blob: () => Blob, size: number, start: boolean }} file content, size in bytes, print right away?
 * @returns {Promise<void>}
 */
async function uploadPrusaLink(cfg, base, name, { blob, size, start }) {
  const auth = cfg.login ? { user: cfg.login, pass: cfg.code } : { apiKey: cfg.code };
  const headers = {
    'Content-Type': 'application/octet-stream', 'Content-Length': String(size), 'Print-After-Upload': start ? '?1' : '?0', Overwrite: '?1',
  };
  let lastError;
  for (const storage of PRUSALINK_STORAGES) {
    lastError = await sendOrError(`${base}/api/v1/files/${storage}/${encodeURIComponent(name)}`, { method: 'PUT', headers, body: blob, auth });
    if (!lastError || lastError.status !== 404) break;
  }
  if (lastError) throw lastError;
}

/**
 * Upload per type: (cfg, base, name, file); every type with "send" in lib/printers/printer-types.js needs an entry here
 * (tests/unit/printer-types.test.mjs compares that; if it is missing, sendToPrinter reports that instead of crashing).
 * @type {Record<string, (cfg: { code?: string, login?: string }, base: string, name: string, file: { blob: () => Blob, size: number, start: boolean }) => Promise<void>>}
 */
export const UPLOAD = {
  /**
   * Moonraker: multipart to /server/files/upload (API key only if entered).
   * @param {{ code?: string }} cfg printer setting
   * @param {string} base base URL
   * @param {string} name file name on the printer
   * @param {{ blob: () => Blob, start: boolean }} file content, print right away?
   * @returns {Promise<void>}
   */
  moonraker: async (cfg, base, name, { blob, start }) => {
    await send(`${base}/server/files/upload`, { method: 'POST', body: uploadForm(blob, name, [['root', 'gcodes']], start), auth: cfg.code ? { apiKey: cfg.code } : null });
  },
  /**
   * OctoPrint: multipart to /api/files/local with API key.
   * @param {{ code?: string }} cfg printer setting
   * @param {string} base base URL
   * @param {string} name file name on the printer
   * @param {{ blob: () => Blob, start: boolean }} file content, print right away?
   * @returns {Promise<void>}
   */
  octoprint: async (cfg, base, name, { blob, start }) => {
    await send(`${base}/api/files/local`, { method: 'POST', body: uploadForm(blob, name, [['select', 'true']], start), auth: { apiKey: cfg.code } });
  },
  prusalink: uploadPrusaLink,
};

/**
 * May this file go to this printer type? Returns the way to upload or throws an understandable message.
 * @param {string} iface printer type
 * @param {string} name file name on the printer
 * @returns {{ port: number, upload: typeof UPLOAD[string] }}
 * @throws {Error} type cannot send, sending missing for the type or wrong file kind
 */
function sendWay(iface, name) {
  const type = printerType(iface);
  if (!type || !type.send) throw new Error(`Direkt senden geht nur bei ${sendTypesText()}. Bei Bambu Lab „Im Slicer öffnen“ nehmen`);
  if (!Object.hasOwn(UPLOAD, iface)) throw new Error(`Senden ist für ${type.name} noch nicht möglich`);
  if (!suffixFits(iface, name)) {
    throw new Error(`${type.send.name} braucht eine ${type.send.extensions.join('- oder ')}-Datei, diese ist ${name.split('.').slice(-2).join('.')}`);
  }
  return { port: type.port, upload: UPLOAD[iface] };
}

/**
 * Send the file to the printer and start it right away on request.
 * @param {{ iface: string, ip: string, code?: string, login?: string, name?: string }} cfg printer setting
 * @param {string} full path of the file
 * @param {string} name file name on the printer
 * @param {{ start?: boolean }} [options] start: print right away (default yes)
 * @returns {Promise<{ ok: true, printer: string|undefined, file: string, started: boolean, size: number }>}
 */
export async function sendToPrinter(cfg, full, name, { start = true } = {}) {
  const way = sendWay(cfg.iface, name);
  const base = baseUrl(cfg.ip, way.port);
  if (!base) throw new Error('Beim Drucker fehlt die Adresse');
  const size = fs.statSync(full).size;
  const blob = () => new Blob([fs.readFileSync(full)]);
  await way.upload(cfg, base, name, { blob, size, start });
  return { ok: true, printer: cfg.name, file: name, started: start, size };
}
