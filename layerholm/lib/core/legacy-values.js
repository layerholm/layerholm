// Old spellings of request values that the browser or a script may still send (data: layerholm/legacy/aliases-p<N>.tsv, kind `value`).
// A line reads: value <TAB> scope:old <TAB> new <TAB> note. The scope names the place that reads the value (for example `ams.action`).
// Entry point: acceptValue(scope, value) returns the new spelling of an old value; a new or unknown value comes back unchanged.
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';
import { legacyUseNote } from './legacy-use.js';

/** @type {Map<string, string>|null} `scope:old` -> new */
let table = null;

/**
 * The table of old value spellings, read once.
 * @returns {Map<string, string>}
 */
function load() {
  if (!table) table = new Map(legacyAliases(fileURLToPath(new URL('../../legacy/', import.meta.url))).filter((a) => a.kind === 'value').map((a) => [a.old, a.name]));
  return table;
}

/**
 * Give an old spelling of a request value its new spelling.
 * @param {string} scope place that reads the value
 * @param {unknown} value value of the request
 * @returns {any} new spelling, or the value as it is
 */
export function acceptValue(scope, value) {
  if (typeof value !== 'string') return value;
  const name = load().get(`${scope}:${value}`);
  if (name === undefined) return value;
  legacyUseNote('read', `${scope}:${value}`, name);
  return name;
}

/**
 * Old spelling of a value for tests and for reading old stored files: every old value of a scope.
 * @param {string} scope place that reads the value
 * @returns {Map<string, string>} old -> new
 */
export function valuesOfScope(scope) {
  return new Map([...load()].filter(([key]) => key.startsWith(`${scope}:`)).map(([key, name]) => [key.slice(scope.length + 1), name]));
}

/** @type {{ old: string, name: string }[]|null} response headers that had another name before (kind `header` of the alias files) */
let headers = null;

/**
 * Old names of a response header: a script that still reads the old name keeps working while the server also sends it.
 * @param {string} name new name of the header
 * @returns {string[]} old names (empty when there is none)
 */
export function oldHeaderNames(name) {
  headers ||= legacyAliases(fileURLToPath(new URL('../../legacy/', import.meta.url))).filter((a) => a.kind === 'header');
  return headers.filter((h) => h.name.toLowerCase() === name.toLowerCase()).map((h) => h.old);
}
