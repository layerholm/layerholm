// Dialect border of the internal port (sync protocol 11 = English names and values, the standard;
// protocol 10 = English names with a few German values; protocol 9 = German names; the tables for 9 and 10 are in legacy/wire9.tsv).
// The handler calls this file after it has checked the signature (for the request) and just before an answer leaves (for the response); everything
// behind it (routes, commands, database) uses the internal names, which are the English ones: protocol 11 passes them through, protocol 10 translates the
// values it still carries in German, protocol 9 translates keys, values, paths and command names both ways.
// The dialect is not a setting: it follows from the path that was signed, so a request cannot ask for a looser check
// by changing a header. The names are in sync-names.js (identical copy of shared/sync-names.js).
import {
  DIALECT_ENGLISH, DIALECT_GERMAN, DIALECT_PREVIOUS, commandFromWire9, commandToWire9, eventsToWire9, germanKeysIn, headersToWire9, keysFromWire9, keysToWire9,
  pathDialect, queryFromWire9, valuesFromWire9, valuesFromWire10, valuesToWire9, valuesToWire10,
} from './sync-names.js';
import { RequestError } from './sync.js';

const BASE = 'http://gateway.invalid';
const EVENTS_PATH = '/sync/events';
const COMMAND_PATH = '/sync/command';
const HTTP_BAD_REQUEST = 400;

/**
 * Which dialect and which internal route does a path of the internal port have?
 * @param {string} pathname path without query, as received
 * @param {unknown} [claimed] protocol number from the header (tells protocol 10 from 11; the signature check verifies it)
 * @returns {{ dialect: 9|10|11, path: string }|null} null if it is no path of the sync protocol
 */
export function syncRoute(pathname, claimed) {
  return pathDialect(pathname, claimed);
}

/**
 * The URL of a request as the URL the routes expect (internal path, query keys in the internal names).
 * @param {URL} url the URL as received
 * @param {string} path internal route
 * @param {9|10|11} [dialect] dialect of the request (English by default)
 * @returns {URL}
 */
export function urlToInternal(url, path, dialect = DIALECT_ENGLISH) {
  const query = dialect === DIALECT_GERMAN ? queryFromWire9(url.search) : url.search.replace(/^\?/, '');
  return new URL(`${path}${query ? `?${query}` : ''}`, BASE);
}

/**
 * JSON body of a request in the form the commands read (internal keys, English values and command names).
 * An English body must not contain German names (that would be a mixed dialect).
 * @param {9|10|11} dialect
 * @param {string} path route of the request
 * @param {any} body parsed JSON
 * @returns {any}
 * @throws {RequestError} 400 for a mixed dialect
 */
export function bodyToInternal(dialect, path, body) {
  if (dialect === DIALECT_GERMAN) {
    const inner = /** @type {any} */ (valuesFromWire9(keysFromWire9(body)));
    // protocol 9 carries the German command name; an English one in it is a mixed dialect and ends as an unknown command
    if (path === COMMAND_PATH && inner && typeof inner === 'object') inner.kind = commandFromWire9(inner.kind);
    return inner;
  }
  if (germanKeysIn(body).length) throw new RequestError(HTTP_BAD_REQUEST, 'Ungültige Anfrage (deutsche Namen im englischen Dialekt).');
  const inner = dialect === DIALECT_PREVIOUS ? /** @type {any} */ (valuesFromWire10(body)) : body;
  // the command name of protocol 10 is the internal one; a name that is no English name of the table (a German one in the English dialect) is no command
  if (path === COMMAND_PATH && inner && typeof inner === 'object' && commandToWire9(inner.kind) === undefined) return { ...inner, kind: undefined };
  return inner;
}

/**
 * An answer (success or error) in the dialect of the request.
 * @param {9|10|11} dialect
 * @param {string} path route of the request
 * @param {any} content answer with internal keys and values
 * @returns {any}
 */
export function answerToDialect(dialect, path, content) {
  if (dialect === DIALECT_GERMAN) return keysToWire9(valuesToWire9(path === EVENTS_PATH ? eventsToWire9(content) : content));
  return dialect === DIALECT_PREVIOUS ? valuesToWire10(content) : content;
}

/**
 * Let `sendJson` and `writeHead` of a response speak the dialect of the request: JSON answers get the names of the dialect (protocol 9: German names and values),
 * the checksum header of a file its German name in protocol 9.
 * @param {import('node:http').ServerResponse} res
 * @param {9|10|11} dialect
 * @param {string} path
 * @returns {void}
 */
export function prepareResponse(res, dialect, path) {
  const target = /** @type {any} */ (res);
  target.syncAnswer = (/** @type {any} */ content) => answerToDialect(dialect, path, content);
  if (dialect !== DIALECT_GERMAN) return;
  const plain = res.writeHead.bind(res);
  /** writeHead of the answer: the header names go through the table. */
  target.writeHead = (/** @type {number} */ status, /** @type {any} */ headers) => {
    return headers && typeof headers === 'object' ? plain(status, headersToWire9(headers)) : plain(status);
  };
}

/**
 * Body of the 401 answer for a wrong protocol number (the signature was valid): the reason the app reads as "update running".
 * @param {9|10|11} dialect
 * @returns {Record<string, unknown>} internal names; `answerToDialect` renames them
 */
export function protocolMismatchBody(dialect) {
  return { error: 'nicht erlaubt', reason: 'protocol', gateway_protocol: dialect };
}
