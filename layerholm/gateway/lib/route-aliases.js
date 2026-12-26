// Old names of the gateway that stay valid (routes, switches, cookie, header, settings words, stored JSON keys), read from gateway/legacy/aliases-p2.tsv.
// The rest of the code speaks the new names only; this module is the one place that knows the old ones.
// Entry: legacyRows(kind), resolveRoute(path), legacyMap(kind), oldNameOf(kind, newName), legacyFlags().
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from './legacy-files.js';

const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'legacy');
/** @type {ReturnType<typeof legacyAliases>|null} */
let rows = null;
/** @type {Array<{ re: RegExp, names: string[], target: string }>|null} */
let routes = null;

/**
 * All rows of the alias tables of the gateway (read once).
 * @returns {ReturnType<typeof legacyAliases>}
 */
function allRows() {
  rows ??= legacyAliases(LEGACY_DIR);
  return rows;
}

/**
 * Rows of one kind.
 * @param {string} kind
 * @returns {Array<{ old: string, name: string, note: string }>}
 */
export function legacyRows(kind) {
  return allRows().filter((r) => r.kind === kind);
}

/**
 * Old name -> new name of one kind.
 * @param {string} kind
 * @returns {Map<string, string>}
 */
export function legacyMap(kind) {
  return new Map(legacyRows(kind).map((r) => [r.old, r.name]));
}

/**
 * The old name of a new name (the first row of the kind that has it); the new name itself when there is none.
 * @param {string} kind
 * @param {string} name new name
 * @returns {string}
 */
export function oldNameOf(kind, name) {
  return legacyRows(kind).find((r) => r.name === name)?.old ?? name;
}

/**
 * Old switches of server.js: old -> new.
 * @returns {Record<string, string>}
 */
export function legacyFlags() {
  return Object.fromEntries(legacyMap('server-flag'));
}

/**
 * Compile the route rows: a segment that starts with ":" matches any one segment and is copied into the new path.
 * @returns {Array<{ re: RegExp, names: string[], target: string }>}
 */
function compiledRoutes() {
  routes ??= legacyRows('route').map((r) => {
    const names = /** @type {string[]} */ ([]);
    const source = r.old.split('/').map((s) => {
      if (!s.startsWith(':')) return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(s.slice(1));
      return '([^/]+)';
    }).join('/');
    return { re: new RegExp(`^${source}$`), names, target: r.name };
  });
  return routes;
}

/**
 * The current path of a route: an old path gets the path that replaced it, every other path stays.
 * @param {string} urlPath path of the request (without query)
 * @returns {string}
 */
export function resolveRoute(urlPath) {
  for (const r of compiledRoutes()) {
    const m = r.re.exec(urlPath);
    if (m) return r.names.reduce((target, name, i) => target.replace(`:${name}`, () => m[i + 1]), r.target);
  }
  return urlPath;
}
