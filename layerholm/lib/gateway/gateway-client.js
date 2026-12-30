// App side of the guest gateway: signed requests to the gateway, checks of its answers, the collector on a fixed beat (E1: every 20 s, no
// long poll) and the encrypted account capsule (E7). Entry points: createGatewayClient, createGatewayCollector, capsuleEncrypt/capsuleDecrypt.
// Everything from the gateway counts as untrusted (SEC-1/2/10): only the configured address, no redirects, size and time limits,
// strict schema checks, foreign text without control characters. This only runs with the feature "guest_gateway" (default off).
import crypto from 'node:crypto';
import net from 'node:net';
import { signedHeaders } from '../../shared/signature.js';
import { PROTOCOL_LATEST, PROTOCOL_OLDEST, PROTOCOL_PREVIOUS } from '../../shared/protocol.js';
import {
  commandToWire9, eventsFromWire9, headerNames, keysFromWire9, keysToWire9, targetToWire9, valuesFromWire10, valuesFromWire9, valuesToWire10, valuesToWire9,
} from '../../shared/sync-names.js';
import { jsonOr, plural } from '../util/util.js';
import { cutText } from '../../shared/cut-text.js';

/** Polling interval of the app (decision E1) */
export const COLLECT_INTERVAL_MS = 20000;
const ANSWER_MAX_BYTES = 1048576;
const TIME_LIMIT_MS = 10000;
/** A file of up to 50 MB may load for up to two minutes (weak line between gateway and app) */
const FILE_TIME_LIMIT_MS = 120000;
const PAYLOAD_MAX_BYTES = 4096;
const TEXT_MAX = 200;
/** The gateway never sends more events in one answer (page: 100); an answer with more is dropped as a whole (a3bd3-5). */
export const EVENTS_PER_ANSWER_MAX = 500;
/** Pages the collector fetches one after the other in one pass while more is waiting (bt3d3-08) */
export const PAGES_PER_PASS = 50;
/** This many invalid events of a page are reported one by one, the rest in one summary line (a3bd3-5) */
const INVALID_SINGLE_MAX = 3;
/** From this clock deviation (seconds) the app reports it (concept Q8) */
export const CLOCK_DEVIATION_SEC = 20;
const KIND_FORM = /^[a-z_]{1,40}$/;
const DB_ID_FORM = /^[0-9a-f]{8,64}$/;
const CAPSULE_VERSION = 'v1';
const GCM_IV_BYTES = 12;
const AES_KEY_BYTES = 32;
const COMMAND_ID_BYTES = 9;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60, SECONDS_PER_HOUR = 3600;
/** Below this a deviation is named in seconds or minutes */
const SECONDS_UP_TO = 120, MINUTES_UP_TO = 7200;
const HTTP_NOT_FOUND = 404;

/**
 * Make text from the gateway harmless: no control characters, shortened (shown later only as a text node).
 * @param {unknown} value
 * @param {number} [max] longest result; a field with a longer limit of its own says so
 * @param {boolean} [multiline] keep line breaks (notes and messages)
 * @returns {string}
 */
export function foreignText(value, max = TEXT_MAX, multiline = false) {
  return cutText(String(value ?? '').replace(/[\p{Cc}\p{Cf}]/gu, (z) => (multiline && z === '\n' ? z : ' ')).trim(), max);
}

/**
 * Check an event line from the gateway and reduce it to known fields.
 * @param {any} z
 * @returns {{ seq: number, kind: string, account_id: string|null, payload: Record<string, unknown>, generated_at?: number }}
 * @throws {Error} on an unknown shape
 */
export function checkEvent(z) {
  if (!z || !Number.isSafeInteger(z.seq) || z.seq < 1 || typeof z.kind !== 'string' || !KIND_FORM.test(z.kind)) throw new Error('Ereignis des Gast-Zugangs ungültig');
  if (typeof z.payload !== 'string' || z.payload.length > PAYLOAD_MAX_BYTES) throw new Error('Nutzlast des Gast-Zugangs ungültig');
  const n = JSON.parse(z.payload);
  if (!n || typeof n !== 'object' || Array.isArray(n)) throw new Error('Nutzlast des Gast-Zugangs ungültig');
  const clean = Object.fromEntries(Object.entries(n).map(([k, v]) => [k.slice(0, TEXT_MAX), typeof v === 'string' ? foreignText(v) : v]));
  return { seq: z.seq, kind: z.kind, account_id: typeof z.account_id === 'string' ? foreignText(z.account_id) : null, payload: clean,
    ...(Number.isSafeInteger(z.generated_at) ? { generated_at: z.generated_at } : {}) };
}

/**
 * Read an answer body and limit it while reading: the stream is cancelled as soon as more than "max" bytes arrive
 * (a gateway machine that sends gigabytes never fills the memory of the app).
 * @param {Response} r
 * @param {number} max Bytes
 * @returns {Promise<string>}
 * @throws {Error} on an answer that is too large
 */
export async function bodyLimited(r, max) {
  if (Number(r.headers.get('content-length') || 0) > max) {
    await discard(r.body?.cancel());
    throw tooLarge();
  }
  if (!r.body) {
    const text = await r.text();
    if (Buffer.byteLength(text) > max) throw tooLarge();
    return text;
  }
  return (await readBytes(r.body.getReader(), max).catch(brokenOff)).toString('utf8');
}

/**
 * Read an answer body as bytes, limited while reading (counterpart of bodyLimited for files).
 * @param {Response} r
 * @param {number} max Bytes
 * @returns {Promise<Buffer>}
 * @throws {Error} on an answer that is too large
 */
export async function bytesLimited(r, max) {
  if (Number(r.headers.get('content-length') || 0) > max || !r.body) {
    await discard(r.body?.cancel());
    throw tooLarge();
  }
  return readBytes(r.body.getReader(), max).catch(brokenOff);
}

/** Error for an answer that is too large. */
const tooLarge = () => new Error(TOO_LARGE);
const TOO_LARGE = 'Antwort des Gast-Zugangs zu groß';

/**
 * A body that stops half way is a fault of the line: say so instead of the bare "terminated" of fetch.
 * @param {unknown} e
 * @returns {never}
 * @throws {Error} always
 */
function brokenOff(e) {
  if (e instanceof Error && e.message === TOO_LARGE) throw e;
  throw new Error(`Die Antwort des Gast-Zugangs brach mitten in der Übertragung ab (${networkReason(e)})`);
}

/**
 * JSON of an answer; a web page instead (maintenance page of a proxy, wrong address) gets a German reason.
 * @param {string} text
 * @returns {any}
 */
function parsedAnswer(text) {
  try { return JSON.parse(text); } catch { throw new Error('Antwort des Gast-Zugangs ungültig (keine Daten, vielleicht eine Fehlerseite vor dem Gast-Zugang)'); }
}

/**
 * Discard the rest of the answer (an error here does not matter, the answer is rejected anyway).
 * @param {Promise<void>|undefined} p
 * @returns {Promise<void>|undefined}
 */
function discard(p) {
  return p?.catch(() => { /* cancelling a discarded answer */ });
}

/**
 * Read the answer piece by piece and cancel at once when the limit is exceeded.
 * @param {ReadableStreamDefaultReader<Uint8Array>} reader
 * @param {number} max
 * @returns {Promise<Buffer>}
 * @throws {Error} on an answer that is too large
 */
async function readBytes(reader, max) {
  /** @type {Uint8Array[]} */
  const parts = [];
  let sum = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    sum += value.length;
    if (sum > max) {
      await discard(reader.cancel());
      throw tooLarge();
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

/**
 * JSON of an answer body with the English names the app uses inside (German keys of protocol 9 are translated back).
 * @param {string} text answer body
 * @param {9|10|11} [dialect] dialect of the request (default 9)
 * @returns {any} null if it is not JSON
 */
function answerJson(text, dialect = PROTOCOL_OLDEST) {
  // keysFromWire9 passes English keys through, so an older gateway that sends German keys even in protocol 10 is read, too
  const body = keysFromWire9(jsonOr(text, null));
  return dialect === PROTOCOL_OLDEST ? valuesFromWire9(body) : body;
}

/**
 * Short reason from the error body of the gateway ({ "error": "…" }, German { "fehler": "…" }), shortened as foreign text (j2d2-2).
 * @param {string} text answer body
 * @param {9|10|11} [dialect] dialect of the request (default 9)
 * @returns {string} ": reason" or empty if there is none
 */
export function errorReason(text, dialect = PROTOCOL_OLDEST) {
  const j = answerJson(text, dialect);
  const raw = j && j.error;
  const g = typeof raw === 'string' ? foreignText(raw) : '';
  return g ? `: ${g}` : '';
}

/**
 * Why a request did not arrive: error code of the network (ECONNREFUSED …), timeout or the message; without secrets (j2d2-3).
 * @param {unknown} e
 * @returns {string}
 */
export function networkReason(e) {
  const err = /** @type {any} */ (e);
  if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) return 'Zeitüberschreitung';
  const c = err && err.cause;
  return foreignText((c && (c.code || c.message)) || (err && err.message) || 'unknown');
}

/** Message for different protocol versions (update in progress: first one side, then the other is updated). */
export const VERSIONS_TEXT = 'Gast-Zugang und App haben unterschiedliche Versionen. Beide aktualisieren';

/**
 * Error "other protocol version": belongs to an update in two steps and does not count as a connection error (M5).
 * @returns {Error}
 */
function versionsError() {
  return Object.assign(new Error(VERSIONS_TEXT), { versionWindow: true });
}

/**
 * Did the gateway (with a valid signature) answer 401 "protocol" (German "protokoll")?
 * @param {Response} r
 * @param {string} text answer body
 * @param {9|10|11} [dialect] dialect of the request (default 9)
 * @returns {boolean}
 */
function isLogAnswer(r, text, dialect = PROTOCOL_OLDEST) {
  const reason = answerJson(text, dialect)?.reason;
  return r.status === 401 && reason === 'protocol';
}

/**
 * The protocol a gateway names in its 401 answer for a wrong protocol number (`gateway_protocol`); the app speaks it next if it is lower than the one it tried.
 * @param {string} text answer body
 * @param {9|10|11} dialect dialect of the request
 * @returns {number|null}
 */
function advertisedProtocol(text, dialect) {
  const number = answerJson(text, dialect)?.gateway_protocol;
  return [PROTOCOL_OLDEST, PROTOCOL_PREVIOUS, PROTOCOL_LATEST].includes(number) ? number : null;
}

/**
 * Error for a 401 answer with a wrong protocol number; `advertised` is the protocol the gateway names (or null).
 * @param {string} text answer body
 * @param {9|10|11} dialect dialect of the request
 * @returns {Error}
 */
function protocolError(text, dialect) {
  return Object.assign(versionsError(), { advertised: advertisedProtocol(text, dialect) });
}

/**
 * Read the answer: only JSON, limited size (while reading), no redirect. In protocols 9 and 10 the names come back translated
 * (the event lines of /sync/events with kind and payload, too); the app always sees the same English names.
 * @param {Response} r
 * @param {9|10|11} [dialect] dialect of the request (default 9)
 * @param {string} [target] English path of the request without query
 * @param {() => number} [nowSec] clock of the app (for the hint on a clock deviation)
 * @returns {Promise<any>}
 * @throws {Error} on an error status (with status) or an answer that is too large
 */
async function answerRead(r, dialect = PROTOCOL_OLDEST, target = '', nowSec = undefined) {
  const text = await bodyLimited(r, ANSWER_MAX_BYTES);
  if (isLogAnswer(r, text, dialect)) throw protocolError(text, dialect);
  if (!r.ok) throw refusedError(r, text, dialect, nowSec);
  const answer = parsedAnswer(text);
  if (dialect === PROTOCOL_LATEST) return answer;
  if (dialect === PROTOCOL_PREVIOUS) return valuesFromWire10(answer);
  const inner = keysFromWire9(answer);
  return valuesFromWire9(target === '/sync/events' ? eventsFromWire9(inner) : inner);
}

/**
 * Error for a refused request. A 401 says only "not allowed", also when the clocks differ too much for the signature: the Date header of
 * the answer shows that, and the gateway reveals nothing more for it.
 * @param {Response} r
 * @param {string} text answer
 * @param {9|10|11} dialect
 * @param {(() => number)|undefined} nowSec clock of the app
 * @returns {Error}
 */
function refusedError(r, text, dialect, nowSec) {
  const theirs = Date.parse(r.headers.get('date') ?? '') / MS_PER_SECOND;
  const off = r.status === 401 && theirs ? Math.abs(theirs - (nowSec ? nowSec() : Date.now() / MS_PER_SECOND)) : 0;
  const clock = off > CLOCK_DEVIATION_SEC ? `. Die Uhren von App und Gast-Zugang weichen um etwa ${clockText(off)} ab. Stelle beide auf die richtige Zeit` : '';
  return Object.assign(new Error(`Gast-Zugang antwortet mit ${r.status}${errorReason(text, dialect)}${clock}`), { status: r.status });
}
/** "45 Sekunden", "20 Minuten", "3 Stunden". @param {number} sec @returns {string} */
function clockText(sec) {
  const [n, one, many] = sec < SECONDS_UP_TO ? [sec, 'Sekunde', 'Sekunden'] : sec < MINUTES_UP_TO ? [sec / SECONDS_PER_MINUTE, 'Minute', 'Minuten']
    : [sec / SECONDS_PER_HOUR, 'Stunde', 'Stunden'];
  return `${Math.round(Number(n))} ${plural(Math.round(Number(n)), String(one), String(many))}`;
}

/** Message if the address of the gateway is not https (says how to do it; there is no switch against it). */
export const HTTPS_REQUIRED_TEXT = 'Die Verbindung zum Gast-Zugang läuft immer verschlüsselt (https), auch im Heimnetz: Die Antworten tragen Passwort-Prüfwerte und '
  + 'Geheimnisse. Trage bei GATEWAY_URL eine https-Adresse ein, zum Beispiel https://pforte.example.de. Dafür stellst du einen '
  + 'Reverse-Proxy (zum Beispiel Caddy oder nginx) mit Zertifikat vor den internen Port des Gast-Zugangs (Standard 3101) und trägst dessen https-Adresse ein. '
  + 'Nur auf demselben Gerät (localhost oder 127.0.0.1) ist http erlaubt.';

/**
 * May the app trust this address without encryption (http)? Only on the own device: localhost, 127.x.x.x and ::1.
 * @param {string} host host name from the address (URL.hostname)
 * @returns {boolean}
 */
export function plaintextAllowed(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(h)) return h.startsWith('127.');
  if (net.isIPv6(h)) return h === '::1';
  return h === 'localhost';
}

/**
 * Take the self test from the answer of the gateway (M5): only known fields and values; an older gateway sends none (then "unknown").
 * @param {any} raw
 * @returns {{ permission_system: boolean|null, separation: 'ok'|'readable'|'unknown', checked_at: number|null, clamd: 'off'|'on'|'strict'|'unknown' }}
 */
export function selfTestOut(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return { permission_system: typeof o.permission_system === 'boolean' ? o.permission_system : null,
    separation: o.separation === 'ok' || o.separation === 'readable' ? o.separation : 'unknown', checked_at: Number.isSafeInteger(o.checked_at) ? o.checked_at : null,
    clamd: o.clamd === 'off' || o.clamd === 'on' || o.clamd === 'strict' ? o.clamd : 'unknown' };
}

/** Hint counters the gateway may name (a11a-3) */
const HINT_KINDS = ['throttle', 'scan_error', 'throttle_account', 'virus', 'heavy_fetch'];
const HINT_MAX = 1000000;
const HASH_FORM = /^[0-9a-f]{64}$/;
const VERSION_FORM = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
/** A switch of the answer; null: an older gateway does not send it. @param {unknown} v @returns {boolean|null} */
const flagOf = (v) => (typeof v === 'boolean' ? v : null);
/** A check value of the program files in the fixed form, else null. @param {unknown} v @returns {string|null} */
const hashOf = (v) => (typeof v === 'string' && HASH_FORM.test(v) ? v : null);

/**
 * Take the hint counters from the answer of the gateway: only known kinds, only whole numbers from 0 to one million; an older gateway sends none (then 0).
 * @param {any} raw
 * @returns {{ throttle: number, scan_error: number, throttle_account: number, virus: number, heavy_fetch: number }}
 */
export function hintsOut(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  /** Counter of this kind, else 0. */
  const number = (/** @type {string} */ kind) => (Number.isSafeInteger(o[kind]) && o[kind] >= 0 && o[kind] <= HINT_MAX ? o[kind] : 0);
  return /** @type {any} */ (Object.fromEntries(HINT_KINDS.map((kind) => [kind, number(kind)])));
}

/** Gateway versions that speak protocol 10 and 11: 0.10.0 and 0.11.0 (table in shared/protocol.js). */
const PREVIOUS_FROM_MINOR = 10;
const LATEST_FROM_MINOR = 11;

/**
 * The newest protocol a gateway of this program version speaks.
 * @param {unknown} version gateway version from the answer, e.g. "0.11.0"
 * @returns {9|10|11}
 */
export function protocolOf(version) {
  if (typeof version !== 'string' || !VERSION_FORM.test(version)) return PROTOCOL_OLDEST;
  const [major, minor] = version.split('.').map(Number);
  if (major > 0 || minor >= LATEST_FROM_MINOR) return PROTOCOL_LATEST;
  return minor >= PREVIOUS_FROM_MINOR ? PROTOCOL_PREVIOUS : PROTOCOL_OLDEST;
}

/**
 * Body for protocol 9: the values go back to German words (the app holds English values, protocol 10 carries them as they are).
 * @param {object|Buffer|null} body
 * @returns {object|Buffer|null}
 */
function bodyValuesToWire9(body) {
  return !body || Buffer.isBuffer(body) ? body : /** @type {object} */ (keysToWire9(valuesToWire9(body)));
}

/**
 * Body for protocol 9: as `bodyValuesToWire9`, and a command goes out with its German name (the app holds the English one since S4).
 * @param {string} pathname path without query
 * @param {object|Buffer|null} body
 * @returns {object|Buffer|null}
 */
export function bodyToWire9(pathname, body) {
  if (pathname === '/sync/command' && body && !Buffer.isBuffer(body)) {
    const named = /** @type {any} */ (body);
    return bodyValuesToWire9({ ...named, kind: commandToWire9(named.kind) ?? named.kind });
  }
  return bodyValuesToWire9(body);
}

/**
 * Body of a request for protocol 10 or 11: protocol 10 carries the German words of the protection level, protocol 11 the English ones.
 * @param {object|Buffer|null} body
 * @param {9|10|11} dialect
 * @returns {object|Buffer|null}
 */
function bodyToWire10(body, dialect) {
  return dialect === PROTOCOL_PREVIOUS && body && !Buffer.isBuffer(body) ? /** @type {object} */ (valuesToWire10(body)) : body;
}

/**
 * The line to the gateway: signed requests in the dialect that applies now. The app starts with 11 (all English). If the gateway does not know the path
 * (404 before the signature check), it falls back to 10 and then 9 and asks every answer for the gateway version: if it names a higher
 * protocol, the app switches up again. All dialects carry the same checks (signature over the sent path and body, time window, nonce, protocol number).
 * Translation happens before signing and after reading; everything outside this function sees only the English names.
 * @param {{ base: URL, key: Buffer, fetchFn: typeof fetch, nowSec?: () => number, startProtocol: number, reportProtocol?: (protocol: 9|10|11, why: string) => void }} o
 * @returns {{ send: (method: string, target: string, body?: object|Buffer|null) => Promise<any>,
 *   sendFile: (target: string, max: number) => Promise<{ buf: Buffer, sha256: string }>,
 *   protocol: () => 9|10|11, noteVersion: (version: unknown) => void }}
 */
function createWire({ base, key, fetchFn, nowSec, startProtocol, reportProtocol }) {
  /** @type {9|10|11} */
  let dialect = [PROTOCOL_OLDEST, PROTOCOL_PREVIOUS].includes(startProtocol) ? /** @type {9|10} */ (startProtocol) : PROTOCOL_LATEST;
  /** Gateway version at which the newer dialect was refused (the app does not try the same version again). */
  let refused = '';
  /** After a fallback: the next version the gateway names belongs to the gateway that refused the newer dialect. */
  let learnRefused = false;
  /** Switch the dialect and report it. */
  const switchTo = (/** @type {9|10|11} */ next, /** @type {string} */ why) => {
    if (next === dialect) return;
    dialect = next;
    if (reportProtocol) reportProtocol(next, why);
  };
  /** Request in dialect "d": translate path, query and body, sign, send, translate the answer back. */
  const request = async (/** @type {9|10|11} */ d, /** @type {string} */ method, /** @type {string} */ target, /** @type {object|Buffer|null} */ body) => {
    const [pathname] = target.split('?');
    const path = d === PROTOCOL_OLDEST ? targetToWire9(target) : target;
    const payload = d === PROTOCOL_OLDEST ? bodyToWire9(pathname, body) : bodyToWire10(body, d);
    const raw = Buffer.isBuffer(payload) ? payload : payload ? JSON.stringify(payload) : '';
    const head = signedHeaders(key, { httpMethod: method, path: path, payload: raw, now: nowSec ? nowSec() : undefined, dialect: d });
    /** @type {Response} */
    let r;
    try {
      const kind = Buffer.isBuffer(payload) ? 'application/octet-stream' : 'application/json';
      r = await fetchFn(new URL(path, base), { method, headers: { ...head, ...(payload ? { 'Content-Type': kind } : {}) },
        body: payload ? raw : undefined, redirect: 'error', signal: AbortSignal.timeout(TIME_LIMIT_MS) });
    } catch (e) { throw new Error(`Adresse ${base.origin} nicht erreichbar (${networkReason(e)})`); }
    return answerRead(r, d, pathname, nowSec);
  };
  /** Signed GET request for a file in dialect "d": bytes (limited) and the checksum from the header. */
  const fileRequest = async (/** @type {9|10|11} */ d, /** @type {string} */ target, /** @type {number} */ max) => {
    const path = d === PROTOCOL_OLDEST ? targetToWire9(target) : target;
    const head = signedHeaders(key, { httpMethod: 'GET', path: path, payload: '', now: nowSec ? nowSec() : undefined, dialect: d });
    /** @type {Response} */
    let r;
    try {
      r = await fetchFn(new URL(path, base), { method: 'GET', headers: head, redirect: 'error', signal: AbortSignal.timeout(FILE_TIME_LIMIT_MS) });
    } catch (e) { throw new Error(`Adresse ${base.origin} nicht erreichbar (${networkReason(e)})`); }
    if (!r.ok) {
      const text = await bodyLimited(r, ANSWER_MAX_BYTES);
      if (isLogAnswer(r, text, d)) throw protocolError(text, d);
      throw refusedError(r, text, d, nowSec);
    }
    return { buf: await bytesLimited(r, max), sha256: String(r.headers.get(headerNames(d).fileSha) || '') };
  };
  /** Does the gateway refuse the English path? Asks for the events once more in the newest dialect; only a 404 means: older gateway, back to 9. */
  const englishRefused = async () => {
    try { await request(PROTOCOL_LATEST, 'GET', '/sync/events?since=0', null); return false; } catch (e) {
      if (/** @type {any} */ (e)?.status !== HTTP_NOT_FOUND) return false;
      refused = '';
      learnRefused = true;
      switchTo(PROTOCOL_OLDEST, 'Der Gast-Zugang kennt Protokoll 10 nicht (ältere Version), die App spricht Protokoll 9');
      return true;
    }
  };
  /** The lower protocol a gateway names in a protocol answer: the app speaks it from now on (11, then 10; 9 comes from a 404 on the English path). */
  const lowerNamed = (/** @type {9|10|11} */ used, /** @type {any} */ e) => (
    e?.advertised && e.advertised < used && e.advertised > PROTOCOL_OLDEST ? /** @type {9|10|11} */ (e.advertised) : null);
  /** Request in the current dialect: a lower protocol named by the gateway is used; a 404 in an English dialect falls back to 9 once if the English path is unknown. */
  const withFallback = async (/** @type {(d: 9|10|11) => Promise<any>} */ run) => {
    const used = dialect;
    try { return await run(used); } catch (e) {
      const lower = lowerNamed(used, e);
      if (lower) { learnRefused = false; refused = ''; switchTo(lower, `Der Gast-Zugang spricht nur Protokoll ${lower}`); return run(lower); }
      if (used === PROTOCOL_OLDEST || /** @type {any} */ (e)?.status !== HTTP_NOT_FOUND || !(await englishRefused())) throw e;
      return run(PROTOCOL_OLDEST);
    }
  };
  return {
    send: (method, target, body = null) => withFallback((d) => request(d, method, target, body)),
    sendFile: (target, max) => withFallback((d) => fileRequest(d, target, max)),
    protocol: () => dialect,
    /** Remember the gateway version from an answer: a gateway from 0.10.0 speaks protocol 10 or higher, then the app switches up from 9 (gateway after an update). */
    noteVersion(version) {
      if (learnRefused && dialect === PROTOCOL_OLDEST && typeof version === 'string') { refused = version; learnRefused = false; }
      const spoken = Math.min(startProtocol, protocolOf(version));
      if (dialect < spoken && version !== refused) switchTo(/** @type {9|10|11} */ (spoken), `Der Gast-Zugang ${version} spricht Protokoll ${spoken}`);
    },
  };
}

/**
 * Client for the gateway at the configured address.
 * @param {{ address: string, key: Buffer, fetchFn?: typeof fetch, nowSec?: () => number, protocol?: number, onProtocol?: (protocol: 9|10|11, why: string) => void }} opt
 *   address e.g. https://gateway.example.com or, on the same device, http://127.0.0.1:3101;
 *   protocol: protocol the app starts with (11, the default, with fallback to 10 and 9; 9 stays at 9); onProtocol: report on every switch
 * @returns {{ address: string, clockOffset: () => number, protocol: () => 9|10|11, events: (since: number) => Promise<{ events: ReturnType<typeof checkEvent>[],
 *   invalid: Array<{ seq: number, reason: string }>, until_seq: number, open: number, db_id: string|null, time?: number|null, max_seq?: number|null,
 *   self_test?: ReturnType<typeof selfTestOut>, hints?: ReturnType<typeof hintsOut>, gateway_version?: string|null, integrity?: string|null,
 *   integrity_full?: string|null, emergency?: boolean|null, files_on?: boolean|null,
 *   home_network_unknown?: boolean|null }>,
 *   runCommand: (kind: string, fields?: object) => Promise<any>, capsule: (accountId?: string) => Promise<any[]>, receipt: (untilSeq: number) => Promise<void>,
 *   wish: (ref: string) => Promise<any>, state: (fields: object) => Promise<any>, wishReconcile: (sinceRef: string) => Promise<any>, accountState: () => Promise<any>,
 *   rebuildWishes: (wishes: object[]) => Promise<any>, rebuildAccounts: (accounts: object[]) => Promise<any>,
 *   info: (accountId: string) => Promise<any>,
 *   photo: (ref: string, buf: Buffer) => Promise<any>, deletePhoto: (ref: string) => Promise<any>, wishImage: (extId: number, buf: Buffer) => Promise<any>,
 *   file: (id: string, max: number) => Promise<{ buf: Buffer, sha256: string }>, fileResult: (id: string, fields: { app_status: string, reason?: string }) => Promise<any>,
 *   image: (id: string, max: number) => Promise<{ buf: Buffer, sha256: string }> }}
 */
export function createGatewayClient({ address, key, fetchFn = fetch, nowSec, protocol: startProtocol = PROTOCOL_LATEST, onProtocol: reportProtocol }) {
  const base = new URL(address);
  if (!/^https?:$/.test(base.protocol) || base.username || base.password || base.pathname !== '/')
    throw new Error('Adresse des Gast-Zugangs ungültig (nur http(s)://Rechner:Port)');
  if (base.protocol === 'http:' && !plaintextAllowed(base.hostname)) throw new Error(HTTPS_REQUIRED_TEXT);
  const { send, sendFile, protocol, noteVersion } = createWire({ base, key, fetchFn, nowSec, startProtocol, reportProtocol });
  let ahead = 0; // seconds the clock of the gateway is ahead of the app's, as of the last events
  /** Remember how far the gateway clock is ahead. @param {unknown} time of the gateway, seconds @returns {void} */
  const noteTime = (time) => {
    if (Number.isSafeInteger(time)) ahead = Number(time) - (nowSec ? nowSec() : Math.floor(Date.now() / MS_PER_SECOND));
  };
  return {
    /** Seconds the clock of the gateway is ahead of the app's (negative: behind); 0 until the gateway named its time. */
    clockOffset: () => ahead,
    /** Address of the gateway (only protocol and host, no path). */
    address: base.origin,
    /** Protocol version spoken now: 11 (English names), 10 or 9 (older gateway). */
    protocol,
    /** New events since the number "since"; a wrong protocol version is not processed. */
    async events(since) {
      const a = await send('GET', `/sync/events?since=${Math.max(0, Math.trunc(since))}`);
      if (a.protocol !== protocol()) throw versionsError();
      noteVersion(a.gateway_version); noteTime(a.time);
      if (!Array.isArray(a.events) || !Number.isSafeInteger(a.until_seq)) throw new Error('Antwort des Gast-Zugangs ungültig');
      if (a.events.length > EVENTS_PER_ANSWER_MAX) throw new Error(`Antwort des Gast-Zugangs ungültig (mehr als ${EVENTS_PER_ANSWER_MAX} Ereignisse)`);
      /** @type {ReturnType<typeof checkEvent>[]} */
      const good = [];
      /** @type {Array<{ seq: number, reason: string }>} */
      const invalid = [];
      // An unusable event must not stop the queue: it is reported and skipped
      for (const z of a.events) {
        try { good.push(checkEvent(z)); } catch (e) {
          invalid.push({ seq: Number.isSafeInteger(z && z.seq) ? z.seq : 0, reason: foreignText(e instanceof Error ? e.message : e) });
        }
      }
      // db_id: id of the gateway database (bt2d2-04); an older gateway does not send it (then null)
      return { events: good, invalid, until_seq: a.until_seq, open: Number(a.open) || 0, db_id: typeof a.db_id === 'string' && DB_ID_FORM.test(a.db_id) ? a.db_id :
        null,
        time: Number.isSafeInteger(a.time) ? a.time : null, max_seq: Number.isSafeInteger(a.max_seq) && a.max_seq >= 0 ? a.max_seq : null,
        self_test: selfTestOut(a.self_test), hints: hintsOut(a.hints), files_on: flagOf(a.files_on), home_network_unknown: flagOf(a.home_network_unknown),
        // Data breach: version and checksum of the program files (only in a fixed form), state of the emergency lock; an older gateway does not send them (then null)
        gateway_version: typeof a.gateway_version === 'string' && VERSION_FORM.test(a.gateway_version) ? a.gateway_version : null,
        integrity: hashOf(a.integrity), integrity_full: hashOf(a.integrity_full), emergency: flagOf(a.emergency) };
    },
    /** Command to the gateway; every run gets a new id (repeating with the same id would have no effect). */
    runCommand: (kind, fields = {}) => send('POST', '/sync/command', { command_id: crypto.randomBytes(COMMAND_ID_BYTES).toString('base64url'), kind, ...fields }),
    /** Accounts with their secrets (for the encrypted capsule). */
    async capsule(accountId) {
      const a = await send('GET', accountId ? `/sync/accounts-capsule?account=${encodeURIComponent(accountId)}` : '/sync/accounts-capsule');
      if (!Array.isArray(a.accounts)) throw new Error('Antwort des Gast-Zugangs ungültig');
      return a.accounts;
    },
    /** The live state without secrets (gateway-state-check.js); an older gateway ignores "view" and answers with the capsules, the same account fields in them. */
    accountState: () => send('GET', '/sync/accounts-capsule?view=state'),
    /** A wish with its history (since protocol 2); unknown: error with status 404. */
    wish: (ref) => send('GET', `/sync/wish?ref=${encodeURIComponent(ref)}`),
    /** Set state, parts and message of the workshop for a wish (the app is authoritative). */
    state: (fields) => send('POST', '/sync/state', fields),
    /** Store the photo of the finished print (M8, protocol 4): raw bytes, signed; the gateway rewrites the image once more. */
    photo: (ref, buf) => send('PUT', `/sync/photo?ref=${encodeURIComponent(ref)}`, buf),
    /** Image of the workshop for a guest (switch guest_gateway_wish_for): raw bytes, signed; the gateway writes, checks and stores it as a loose image of the guest. */
    wishImage: (extId, buf) => send('PUT', `/sync/wish-image?ext_id=${Math.trunc(extId)}`, buf),
    /** Delete the photo of the finished print in the gateway (M8). */
    deletePhoto: (ref) => send('DELETE', `/sync/photo?ref=${encodeURIComponent(ref)}`),
    /** One page of the wish list (only numbers and states) from "sinceRef". */
    wishReconcile: (sinceRef) => send('GET', `/sync/reconcile?since_ref=${encodeURIComponent(sinceRef)}`),
    /** Rebuild (since protocol 8): hand back wishes with history (in small packages, the gateway limits the body). */
    rebuildWishes: (wishes) => send('POST', '/sync/rebuild-wishes', { wishes }),
    /** Rebuild (since protocol 6): hand back accounts from the capsules, only those the gateway does not know yet. */
    rebuildAccounts: (accounts) => send('POST', '/sync/rebuild-accounts', { accounts }),
    /** Information on the gateway part of an account (since protocol 6); unknown account: error with status 404. */
    info: (accountId) => send('GET', `/sync/info/${encodeURIComponent(accountId)}`),
    /** Bytes of a file of the gateway (at most max); the checksum comes from the header X-File-Sha256. */
    file: (id, max) => sendFile(`/sync/files/${encodeURIComponent(id)}`, max),
    /** Bytes of a guest photo of the gateway (at most max); the checksum comes from the header 'X-Datei-Sha256'. */
    image: (id, max) => sendFile(`/sync/images/${encodeURIComponent(id)}`, max),
    /** Report the result of a file check to the gateway (checked or rejected, with reason). */
    fileResult: (id, fields) => send('POST', `/sync/files/${encodeURIComponent(id)}/result`, fields),
    /** Report events up to the number as taken over. */
    async receipt(untilSeq) {
      await send('POST', '/sync/ack', { until_seq: untilSeq });
    },
  };
}

/**
 * Encrypt the account capsule (AES-256-GCM): hash and TOTP secret never lie in plain text in the app database.
 * @param {object} content
 * @param {Buffer} key 32 bytes from the app configuration
 * @returns {string} „v1.iv.tag.daten“ (Base64url)
 */
export function capsuleEncrypt(content, key) {
  if (key.length !== AES_KEY_BYTES) throw new Error('Kapsel-Schlüssel muss 32 Bytes haben');
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(content), 'utf8'), c.final()]);
  return [CAPSULE_VERSION, iv, c.getAuthTag(), data].map((t) => (Buffer.isBuffer(t) ? t.toString('base64url') : t)).join('.');
}

/**
 * Decrypt the capsule; a changed capsule or a wrong key throws an error.
 * @param {string} text
 * @param {Buffer} key
 * @returns {any}
 */
export function capsuleDecrypt(text, key) {
  const [v, iv, tag, data] = String(text).split('.');
  if (v !== CAPSULE_VERSION || !iv || !tag || !data) throw new Error('Kapsel unlesbar');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8'));
}

/**
 * Collector: asks the gateway, hands every event to "handleEvent" and acknowledges only afterwards.
 * If processing fails (network, disk), nothing is acknowledged: the event comes again in the next pass (nothing gets lost).
 * An event with an unusable form does not stop the queue: it is reported, counted and skipped (also when "handleEvent"
 * returns 'skipped' because the content of the gateway is wrong, f2d2-1).
 * Gateway database exchanged (bt2d2-04): if the gateway sends an id of its database and it is new or different from the last one, the collector calls
 * "reconcile" (compare capsules with the gateway again) and starts at number 1. An older gateway without an id: as before only the fallback
 * (open events, but none after "since" → start over).
 * Several pages per pass (bt3d3-08): if more waits after a page, the next is fetched at once (at most PAGES_PER_PASS). A restored older
 * database (same id, but the highest number of the gateway lies below "since") is treated like a rebuilt one (f3d3-03).
 * The beat is set by the caller (gateway-start.js); the collector itself has no timer.
 * @param {{ client: ReturnType<typeof createGatewayClient>,
 *   handleEvent: ((e: ReturnType<typeof checkEvent>) => Promise<void|'skipped'>) & { afterPage?: () => void },
 *   reportInvalid?: (seq: number, reason: string) => void, reconcile?: () => Promise<void>, reportClock?: (deviationSec: number) => void,
 *   reportHints?: (h: ReturnType<typeof hintsOut>) => void, newDatabase?: (info: { dbId: string|null, rolledBack: boolean }) => void,
 *   reportAnswer?: (a: Awaited<ReturnType<ReturnType<typeof createGatewayClient>['events']>>) => void }} opt
 * reportAnswer (data breach) gets the whole checked answer (self test, hints, version and checksum, lock; lib/gateway/gateway-security.js);
 * handleEvent.afterPage (if present) runs after every page before the acknowledgement; newDatabase (M7) reports every new or restored database of the gateway (rebuild
 * reserve)
 * @returns {{ once: (opt?: { wait?: boolean }) => Promise<number>,
 *   status: () => { lastSync: number|null, errors: number, lastError: string, skipped: number, dbId: string|null,
 *   selfTest: ReturnType<typeof selfTestOut>, hints: ReturnType<typeof hintsOut>, emergency: boolean|null, filesOn: boolean|null,
 *   homeUnknown: boolean|null } }}
 */
export function createGatewayCollector({ client, handleEvent, reportInvalid, reconcile: sync, reportClock, reportHints, reportAnswer:
  reportAnswer, newDatabase }) {
  let since = 0;
  let running = false;
  /** @type {string|null} */
  let dbId = null;
  const state = { lastSync: /** @type {number|null} */ (null), errors: 0, lastError: '', skipped: 0,
    selfTest: /** @type {ReturnType<typeof selfTestOut>} */ (selfTestOut(null)), hints: hintsOut(null),
    emergency: /** @type {boolean|null} */ (null), filesOn: /** @type {boolean|null} */ (null),
    homeUnknown: /** @type {boolean|null} */ (null) };
  /**
   * New gateway database (other id) or a restored older one (highest number below "since", f3d3-03): reconcile capsules, numbers start
   * at the front. Returns true if the page has to be fetched again with the new "since".
   */
  const databaseCheck = async (/** @type {Awaited<ReturnType<typeof client.events>>} */ a) => {
    const fresh = Boolean(a.db_id) && a.db_id !== dbId;
    const back = !fresh && typeof a.max_seq === 'number' && a.max_seq < since;
    if (!fresh && !back) return false;
    if (newDatabase) newDatabase({ dbId: a.db_id || null, rolledBack: back });
    // first answer after the start: only reconcile; otherwise (rebuilt or restored) the numbers start at the front
    const fromFront = back || dbId !== null;
    if (sync) await sync();
    if (fresh) dbId = a.db_id;
    if (fromFront && since > 0) { since = 0; return true; }
    return false;
  };
  /** Count and report invalid events of a page: the first ones one by one, the rest in one summary line (a3bd3-5). */
  const reportPage = (/** @type {Array<{ seq: number, reason: string }>} */ invalid) => {
    state.skipped += invalid.length;
    if (!reportInvalid) return;
    for (const u of invalid.slice(0, INVALID_SINGLE_MAX)) reportInvalid(u.seq, u.reason);
    const rest = invalid.slice(INVALID_SINGLE_MAX);
    if (rest.length) reportInvalid(rest[0].seq, `und ${rest.length - 1} ${plural(rest.length - 1, 'weiteres ungültiges Ereignis', 'weitere ungültige Ereignisse')} dieser Seite`);
  };
  /** If the clocks differ by more than CLOCK_DEVIATION_SEC, a message goes out (concept Q8). */
  const clockCheck = (/** @type {{ time?: number|null }} */ a) => {
    if (!reportClock || !Number.isSafeInteger(a.time)) return;
    const deviation = Math.abs(/** @type {number} */ (a.time) - Math.floor(Date.now() / MS_PER_SECOND));
    if (deviation > CLOCK_DEVIATION_SEC) reportClock(deviation);
  };
  /** Fetch a page, process and acknowledge it; returns the number of processed events and whether more is waiting. */
  const pass = async () => {
    const a = await client.events(since);
    if (a.self_test) state.selfTest = a.self_test;
    if (a.hints) { state.hints = a.hints; if (reportHints) reportHints(a.hints); }
    state.emergency = typeof a.emergency === 'boolean' ? a.emergency : null;
    state.filesOn = typeof a.files_on === 'boolean' ? a.files_on : null;
    state.homeUnknown = typeof a.home_network_unknown === 'boolean' ? a.home_network_unknown : null;
    if (reportAnswer) { try { reportAnswer(a); } catch { /* the monitoring must never stop the collector */ } }
    clockCheck(a);
    if (await databaseCheck(a)) return pass();
    const invalid = a.invalid || [];
    // Older gateway without id, rebuilt (numbers start at 1 again): open events, but none after "since" → start over
    if (since > 0 && !a.events.length && !invalid.length && a.open > 0) {
      since = 0;
      return { n: 0, more: false };
    }
    reportPage(invalid);
    for (const e of a.events) if (await handleEvent(e) === 'skipped') state.skipped += 1;
    if (handleEvent.afterPage) handleEvent.afterPage();
    if (a.events.length || invalid.length) await client.receipt(a.until_seq);
    since = a.until_seq;
    return { n: a.events.length, more: a.open > a.events.length + invalid.length };
  };
  /** Fetch pages while more is waiting (at most PAGES_PER_PASS); returns the number of processed events. */
  const allPages = async () => {
    let n = 0;
    for (let i = 0; i < PAGES_PER_PASS; i += 1) {
      const r = await pass();
      n += r.n;
      if (!r.more) break;
    }
    return n;
  };
  /** The pass running now (so rebuild and restore can wait for it). */
  let current = /** @type {Promise<unknown>} */ (Promise.resolve());
  /** One pass with status upkeep. Two passes never run at the same time; if one runs already, the beat returns with 0,
   *  whoever wants to wait (rebuild) waits for it and then fetches itself. */
  const once = async (/** @type {{ wait?: boolean }} */ { wait: wait = false } = {}) => {
    if (running && !wait) return 0;
    while (running) {
      try { await current; } catch { /* the error of the other pass belongs to its caller */ }
    }
    const run = runPass();
    current = run;
    return run;
  };
  /** The pass itself: fetch pages, keep the status, count errors and pass them on. @returns {Promise<number>} */
  const runPass = async () => {
    running = true;
    try {
      const n = await allPages();
      Object.assign(state, { lastSync: Date.now(), lastError: '' });
      return n;
    } catch (e) {
      // Update in two steps (first gateway, then app or the other way round): short window with another protocol version, do not count an error (M5)
      if (!/** @type {any} */ (e)?.versionWindow) state.errors += 1;
      state.lastError = foreignText(e instanceof Error ? e.message : e);
      throw e;
    } finally {
      running = false;
    }
  };
  return { once, status: () => ({ ...state, dbId }) };
}
