// Old names at the edge of the profile import, read from the legacy tables (layerholm/legacy/aliases-p*.tsv, kind `header`), never written in code.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';
import { legacyUseNote } from '../core/legacy-use.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');
/** @type {ReturnType<typeof legacyAliases>|null} */
let headers = null;

/**
 * First value of a header (a header sent twice arrives as a list).
 * @param {string|string[]|undefined} value
 * @returns {string}
 */
const firstOf = (value) => String((Array.isArray(value) ? value[0] : value) ?? '');

/**
 * First value of a request header under its current name; when that one is missing, under an old name (the use is counted).
 * @param {{ headers?: Record<string, string|string[]|undefined> }} req
 * @param {string} name current header name, lower case
 * @returns {string} the value, empty when the request has none of the names
 */
export function headerValue(req, name) {
  headers ??= legacyAliases(LEGACY_DIR).filter((a) => a.kind === 'header');
  const current = firstOf(req.headers?.[name]);
  if (current) return current;
  for (const old of headers.filter((a) => a.name === name)) {
    const value = firstOf(req.headers?.[old.old]);
    if (value) { legacyUseNote('api_path', `header ${old.old}`, name); return value; }
  }
  return '';
}
