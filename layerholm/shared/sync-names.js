// Old German words as data. Versions from before the beta spoke German names on the wire between app and gateway; some of them are still read and
// written: stored values of the app, the database steps of the gateway (also the way back to an older version) and old guest pages. The table is
// legacy/wire9.tsv (block <TAB> German <TAB> English; the blocks for paths, headers and commands are history). The wire itself is English only.
// shared/ is the source, gateway/lib/ an identical copy (sync-check.mjs).
import fs from 'node:fs';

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

export const EVENT_TABLE = blockTable('event');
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
