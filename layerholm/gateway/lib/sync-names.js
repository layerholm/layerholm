// Names on the wire between app and gateway. Inside the programs and on the wire of protocol 10 all names are English. Protocol 9 (the older German dialect)
// lives only as data: legacy/wire9.tsv holds the German names (block <TAB> German <TAB> English) and this file translates between the two at the border,
// so an older gateway or an older app keeps working while an update runs. shared/ is the source, gateway/lib/ an identical copy (sync-check.mjs).
// Rule: every new name on the wire gets one line in the English column of legacy/wire9.tsv (the German column repeats the English name, because protocol 9
// does not know it). tests/unit/sync-names.test.mjs fails for a name that is not in the table.
import fs from 'node:fs';

/** Protocol of the German names (the oldest dialect). */
export const DIALECT_GERMAN = 9;
/** Protocol of the English names with a few German values (levels of protection). */
export const DIALECT_PREVIOUS = 10;
/** Protocol of the English names and values (the standard). */
export const DIALECT_ENGLISH = 11;

/**
 * Read the lines of one block of the table into pairs `[german, english]`.
 * @param {string} text content of legacy/wire9.tsv
 * @returns {Map<string, Array<[string, string]>>} pairs by block name
 */
export function parseWire9(text) {
  /** @type {Map<string, Array<[string, string]>>} */
  const blocks = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [block, german, english] = line.split('\t');
    if (!block || !german || !english) throw new Error(`wire9.tsv: a line needs block, German and English name: ${line}`);
    blocks.set(block, [...(blocks.get(block) || []), [german, english]]);
  }
  return blocks;
}

/**
 * Both directions of one block.
 * @param {Array<[string, string]>} list pairs `[german, english]`
 * @returns {{ pairs: Array<[string, string]>, toEnglish: Map<string, string>, toGerman: Map<string, string> }}
 */
function table(list) {
  return { pairs: list, toEnglish: new Map(list), toGerman: new Map(list.map(([german, english]) => [english, german])) };
}

const BLOCKS = parseWire9(fs.readFileSync(new URL('./legacy/wire9.tsv', import.meta.url), 'utf8'));
/** The table of a block. @param {string} name */
const blockTable = (name) => table(BLOCKS.get(name) || []);

export const PATH_TABLE = blockTable('path');
export const HEADER_TABLE = blockTable('header');
export const EVENT_TABLE = blockTable('event');
export const COMMAND_TABLE = blockTable('command');
export const KEY_TABLE = blockTable('key');

/** English keys whose object value has free keys (kinds of material, ids of questions): those inner keys are never translated. */
const OPAQUE = new Set(['points', 'catalog_answers']);
/** Keys that are opaque only when the value is an object (a map, not a list): `answers` is a list in the catalog and a map in an order. */
const OPAQUE_IF_MAP = new Set(['answers']);

/**
 * Check the key table; every problem would translate a name wrongly, so each one is an error.
 * @returns {string[]} the problems found, empty if the table is whole
 */
export function keyTableProblems() {
  const problems = [];
  const german = new Set(KEY_TABLE.pairs.map((p) => p[0]));
  if (german.size !== KEY_TABLE.pairs.length) problems.push('a German key stands twice in the key table');
  if (KEY_TABLE.toGerman.size !== KEY_TABLE.pairs.length) problems.push('two German keys have the same English name');
  for (const [g, e] of KEY_TABLE.pairs) if (e !== g && german.has(e)) problems.push(`the English name ${e} of ${g} is the German name of another key (double translation)`);
  return problems;
}

/**
 * German key names that exist only in the German dialect (identical pairs excluded).
 * @returns {Set<string>}
 */
export function germanOnlyKeys() {
  return new Set(KEY_TABLE.pairs.filter(([german, english]) => german !== english).map(([german]) => german));
}

/**
 * Is a value a plain object (not a list, not null)?
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isMap(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Translate the keys of a JSON value, deep. Values are kept. A map under an opaque key keeps its own keys (the values inside are translated).
 * @param {unknown} value
 * @param {Map<string, string>} names key table of the direction
 * @param {Set<string>} opaque keys (in the source language) whose map value keeps its keys
 * @param {Set<string>} [missing] collects keys that are not in the table
 * @returns {unknown}
 */
function walk(value, names, opaque, missing) {
  if (Array.isArray(value)) return value.map((item) => walk(item, names, opaque, missing));
  if (!isMap(value)) return value;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (!names.has(key) && missing) missing.add(key);
    const deeper = isMap(item) && opaque.has(key)
      ? Object.fromEntries(Object.entries(item).map(([k, v]) => [k, walk(v, names, opaque, missing)])) : walk(item, names, opaque, missing);
    out[names.get(key) ?? key] = deeper;
  }
  return out;
}

/** Opaque keys of the German side (the German names of the English opaque keys). */
const OPAQUE_GERMAN = new Set([...OPAQUE, ...OPAQUE_IF_MAP].map((e) => KEY_TABLE.toGerman.get(e) ?? e));
/** Opaque keys of the English side. */
const OPAQUE_ENGLISH = new Set([...OPAQUE, ...OPAQUE_IF_MAP]);

/**
 * Internal (English) keys to the German keys of protocol 9, deep.
 * @param {unknown} value
 * @param {Set<string>} [missing] collects keys that are not in the table
 * @returns {unknown}
 */
export function keysToWire9(value, missing) {
  return walk(value, KEY_TABLE.toGerman, OPAQUE_ENGLISH, missing);
}

/**
 * German keys of protocol 9 to the internal (English) keys, deep.
 * @param {unknown} value
 * @param {Set<string>} [missing] collects keys that are not in the table
 * @returns {unknown}
 */
export function keysFromWire9(value, missing) {
  return walk(value, KEY_TABLE.toEnglish, OPAQUE_GERMAN, missing);
}

/**
 * Does a JSON value contain a key that exists only in the German dialect (a mixed dialect)? Keys inside opaque maps do not count.
 * @param {unknown} value
 * @returns {string[]} the German-only keys found
 */
export function germanKeysIn(value) {
  const only = germanOnlyKeys();
  /** @type {Set<string>} */
  const found = new Set();
  /**
   * Visit a value.
   * @param {unknown} v
   * @returns {void}
   */
  const visit = (v) => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!isMap(v)) return;
    for (const [key, item] of Object.entries(v)) {
      if (only.has(key)) found.add(key);
      if (!(isMap(item) && OPAQUE_ENGLISH.has(key))) visit(item);
    }
  };
  visit(value);
  return [...found];
}

/**
 * Pattern of a path with `:id` as one free part.
 * @param {string} pattern
 * @returns {RegExp}
 */
function pathPattern(pattern) {
  return new RegExp(`^${pattern.split('/').map((part) => (part === ':id' ? '([^/]+)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/')}$`);
}

/**
 * Translate a path (without query) with one table side.
 * @param {string} pathname
 * @param {Array<[string, string]>} list pairs in the direction (source, target)
 * @returns {string|null} null if no pattern matches
 */
function pathMap(pathname, list) {
  for (const [from, to] of list) {
    const m = pathPattern(from).exec(pathname);
    if (!m) continue;
    let index = 0;
    return to.split('/').map((part) => (part === ':id' ? m[++index] : part)).join('/');
  }
  return null;
}

/**
 * Which dialect does a path belong to? The German and the English paths are different strings, so the signed path decides.
 * The English paths of protocols 10 and 11 are the same, so the protocol number the sender claims (the signed header) tells them apart; the signature check
 * then verifies that claim.
 * @param {string} pathname path without query
 * @param {unknown} [claimed] protocol number from the header of the request
 * @returns {{ dialect: 9|10|11, path: string }|null} the internal (English) path; null if it is no known path of the sync protocol
 */
export function pathDialect(pathname, claimed) {
  const english = pathMap(pathname, PATH_TABLE.pairs.map(([, e]) => [e, e]));
  if (english) return { dialect: String(claimed) === String(DIALECT_PREVIOUS) ? DIALECT_PREVIOUS : DIALECT_ENGLISH, path: english };
  const german = pathMap(pathname, PATH_TABLE.pairs);
  return german ? { dialect: DIALECT_GERMAN, path: german } : null;
}

/**
 * Path of protocol 9 for an internal path.
 * @param {string} path path without query
 * @returns {string}
 */
export function pathToWire9(path) {
  return pathMap(path, PATH_TABLE.pairs.map(([g, e]) => [e, g])) ?? path;
}

/**
 * Translate the query keys of a URL search string.
 * @param {string} search with or without a leading question mark
 * @param {Map<string, string>} names key table of the direction
 * @returns {string} search string without a question mark
 */
function queryMap(search, names) {
  const out = new URLSearchParams();
  for (const [key, value] of new URLSearchParams(search)) out.append(names.get(key) ?? key, value);
  return out.toString();
}

/**
 * Path with query of protocol 9 for an internal path with query (what the app sends and signs in protocol 9).
 * @param {string} target path and optional query (internal names)
 * @returns {string}
 */
export function targetToWire9(target) {
  const [pathname, query = ''] = target.split('?');
  const translated = queryMap(query, KEY_TABLE.toGerman);
  return `${pathToWire9(pathname)}${translated ? `?${translated}` : ''}`;
}

/**
 * Query of a request of protocol 9 as search string with the internal keys.
 * @param {string} search
 * @returns {string}
 */
export function queryFromWire9(search) {
  return queryMap(search, KEY_TABLE.toEnglish);
}

/**
 * Header names of a dialect.
 * @param {9|10|11} dialect
 * @returns {{ time: string, nonce: string, signature: string, protocol: string, fileSha: string }}
 */
export function headerNames(dialect) {
  /** Header name of the dialect for an English one. */
  const pick = (/** @type {string} */ english) => (dialect === DIALECT_GERMAN ? HEADER_TABLE.toGerman.get(english) : english) ?? english;
  return { time: pick('x-time'), nonce: pick('x-nonce'), signature: pick('x-signature'), protocol: pick('x-gateway-protocol'), fileSha: pick('x-file-sha256') };
}

/**
 * Header name in the usual capital form (`x-file-sha256` to `X-File-Sha256`).
 * @param {string|undefined} name
 * @returns {string}
 */
export function headerCase(name) {
  return String(name).split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('-');
}

/**
 * Rename answer headers to protocol 9 (`X-File-Sha256` to `X-Datei-Sha256`); other names stay.
 * @param {Record<string, string|number>} headers
 * @returns {Record<string, string|number>}
 */
export function headersToWire9(headers) {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => {
    const german = HEADER_TABLE.toGerman.get(name.toLowerCase());
    return [german ? headerCase(german) : name, value];
  }));
}

/**
 * Event kind of protocol 9 for an internal kind.
 * @param {unknown} kind
 * @returns {string|undefined} undefined if the kind is not in the table (no guessing)
 */
export function eventKindToWire9(kind) {
  return EVENT_TABLE.toGerman.get(String(kind));
}

/**
 * Command name of protocol 9 for an internal command name.
 * @param {unknown} name internal command name
 * @returns {string|undefined} undefined if the name is not a command of the table (no guessing)
 */
export function commandToWire9(name) {
  return COMMAND_TABLE.toGerman.get(String(name));
}

/**
 * Internal command name for a German command name of protocol 9. An English name in a protocol 9 body is a mixed dialect, so it is undefined
 * (the gateway answers 400), unless both dialects spell it the same.
 * @param {unknown} name German wire name
 * @returns {string|undefined} undefined if it is no German wire name of the table
 */
export function commandFromWire9(name) {
  return COMMAND_TABLE.toEnglish.get(String(name));
}

/**
 * Payload of an event (JSON text) with the keys translated; anything that is not valid JSON text stays as it is.
 * @param {unknown} text
 * @param {(value: unknown) => unknown} translate
 * @returns {unknown}
 */
function payloadMap(text, translate) {
  if (typeof text !== 'string') return text;
  try {
    const parsed = JSON.parse(text);
    const out = JSON.stringify(translate(parsed));
    return out === JSON.stringify(parsed) ? text : out; // nothing renamed: the text stays byte for byte
  } catch (e) { return text; /* not JSON: pass it on, the receiver rejects it by its strict field lists */ }
}

/**
 * Event lines of an answer: the payload text of each line gets the keys `translate` produces. The keys of the answer itself follow in the key
 * functions; the event kinds are values (`valuesToWire9` and `valuesFromWire9`).
 * @param {any} answer keys are internal (English)
 * @param {(value: unknown) => unknown} translate keys of the payload
 * @returns {any}
 */
function mapEvents(answer, translate) {
  if (!answer || !Array.isArray(answer.events)) return answer;
  /** One event line with its payload words moved. */
  const moveLine = (/** @type {any} */ line) => (line && typeof line === 'object' ? { ...line, payload: payloadMap(line.payload, translate) } : line);
  return { ...answer, events: answer.events.map(moveLine) };
}

/**
 * Event lines of an answer with internal keys to protocol 9 (the payload keys).
 * @param {any} answer
 * @returns {any}
 */
export function eventsToWire9(answer) {
  return mapEvents(answer, (v) => keysToWire9(v));
}

/**
 * Event lines of an answer (keys already internal) with German payload keys (protocol 9) back to the internal ones.
 * @param {any} answer
 * @returns {any}
 */
export function eventsFromWire9(answer) {
  return mapEvents(answer, (v) => keysFromWire9(v));
}

/** Value tables by name (event kinds come from EVENT_TABLE and sit under `event`). Blocks `value:` are German in protocol 9 only, blocks `value10:` in 9 and 10. */
export const VALUE_TABLES = Object.freeze({ event: EVENT_TABLE,
  ...Object.fromEntries([...BLOCKS.keys()].filter((b) => /^value(?:10)?:/.test(b)).map((b) => [b.replace(/^value(?:10)?:/, ''), blockTable(b)])) });
/** Names of the value tables that protocol 10 still carries in German. */
const VALUE_TABLES_10 = new Set([...BLOCKS.keys()].filter((b) => b.startsWith('value10:')).map((b) => b.slice('value10:'.length)));

/** Internal field name to value table; `kind` is not here because its table depends on the parent (see VALUE_KIND_PARENTS). */
export const VALUE_FIELDS = Object.freeze({ state: 'wishState', sender: 'sender', appointment_by: 'sender', appointment_state: 'appointmentState', status: 'accountStatus',
  scan_status: 'scanStatus', app_status: 'appStatus', protection: 'protection', purpose: 'purpose', reason: 'reason' });
/** Internal parent key of a field `id` to value table: the questions of a catalog carry a question id, the answers of a question an answer id. */
export const VALUE_ID_PARENTS = Object.freeze({ questions: 'catalogQuestion', answers: 'catalogAnswer' });
/** Keys of a map from question id to answer id (the answers of a wish): its keys and values are ids of the catalog tables. */
const CHOICE_MAPS = new Set(['catalog_answers', 'answers']);
/** Internal parent key of a field `kind` to value table: the lines of the events carry an event kind, a message a message kind. */
export const VALUE_KIND_PARENTS = Object.freeze({ events: 'event', message: 'messageKind', messages: 'messageKind' });

/**
 * Value table that rules the string value of a field, by the field name and the key of the object or list it sits in.
 * @param {string} key
 * @param {string} parent
 * @returns {string|undefined} undefined if the field carries no enumerated value
 */
function tableOf(key, parent) {
  if (key === 'kind') return /** @type {Record<string, string>} */ (VALUE_KIND_PARENTS)[parent];
  if (key === 'id') return /** @type {Record<string, string>} */ (VALUE_ID_PARENTS)[parent];
  return /** @type {Record<string, string>} */ (VALUE_FIELDS)[key];
}

/**
 * Translate a map from question id to answer id (both are words of the catalog tables); ids that are not in the table stay.
 * @param {Record<string, unknown>} map
 * @param {'toGerman'|'toEnglish'} way
 * @param {(table: string) => boolean} used which value tables the dialect translates
 * @returns {Record<string, unknown>}
 */
function choicesMap(map, way, used) {
  if (!used('catalogQuestion')) return map;
  const tables = /** @type {Record<string, { toEnglish: Map<string, string>, toGerman: Map<string, string> }>} */ (VALUE_TABLES);
  return Object.fromEntries(Object.entries(map).map(([question, answer]) => [tables.catalogQuestion[way].get(question) ?? question,
    typeof answer === 'string' ? tables.catalogAnswer[way].get(answer) ?? answer : answer]));
}

/**
 * Translate the enumerated values of a JSON value with internal keys, deep. The keys decide: a text field is never touched, a map under an opaque key is left alone.
 * @param {unknown} value
 * @param {'toGerman'|'toEnglish'} way
 * @param {string} parent key of the object or list this value sits in
 * @param {(table: string) => boolean} [used] which value tables the dialect translates (all by default)
 * @returns {unknown}
 */
function walkValues(value, way, parent, used = () => true) {
  if (Array.isArray(value)) return value.map((item) => walkValues(item, way, parent, used));
  if (!isMap(value)) return value;
  const tables = /** @type {Record<string, { toEnglish: Map<string, string>, toGerman: Map<string, string> }>} */ (VALUE_TABLES);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (OPAQUE_ENGLISH.has(key) && isMap(item)) return [key, CHOICE_MAPS.has(key) ? choicesMap(item, way, used) : item];
    const tableName = tableOf(key, parent);
    if (tableName && typeof item === 'string' && used(tableName)) return [key, tables[tableName][way].get(item) ?? item];
    return [key, walkValues(item, way, key, used)];
  }));
}

/**
 * Internal (English) values to the German values of protocol 9. Unknown values stay as they are. The keys of `value` are internal.
 * @param {unknown} value JSON value
 * @returns {unknown}
 */
export function valuesToWire9(value) {
  return walkValues(value, 'toGerman', '');
}

/**
 * German values of protocol 9 to the internal (English) values. Unknown values stay as they are. The keys of `value` are internal.
 * @param {unknown} value JSON value
 * @returns {unknown}
 */
export function valuesFromWire9(value) {
  return walkValues(value, 'toEnglish', '');
}

/**
 * Internal (English) values to the values of protocol 10 (only the words that protocol 10 still carries in German). The keys of `value` are internal.
 * @param {unknown} value JSON value
 * @returns {unknown}
 */
export function valuesToWire10(value) {
  return walkValues(value, 'toGerman', '', (table) => VALUE_TABLES_10.has(table));
}

/**
 * Values of protocol 10 to the internal (English) values. The keys of `value` are internal.
 * @param {unknown} value JSON value
 * @returns {unknown}
 */
export function valuesFromWire10(value) {
  return walkValues(value, 'toEnglish', '', (table) => VALUE_TABLES_10.has(table));
}
