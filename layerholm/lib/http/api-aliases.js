// Old API paths (R32 stage 2b): the table old -> new is in api-aliases.tsv. The entry point (request-chain.js) rewrites the path of a
// request right after cleanup, before any check runs. After that, CSRF protection, sign-in, roles, feature lock
// and all handlers see only the new names: an old path cannot get past any check, and there is no second version of the handlers.
// It is not a redirect: method, body and cookies stay, also for POST, PUT and DELETE. The request is reported with a throttled
// log line per old path.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { legacyAliases } from '../../shared/legacy-files.js';
import { legacyUseNote } from '../core/legacy-use.js';

/** @typedef {{ area: string, words: Map<string, string>, lasting: boolean }} AliasRule new area, subpaths, permanent for third parties */
/** @typedef {Map<string, AliasRule>} AliasTable old area -> rule */

const API_START = '/api/';
const LOG_EVERY_MS = 3600000; // at most one line per hour for each old path
const LOG_MAX_PATHS = 500; // the throttle store remembers this many different old paths
const LOG_MAX_LINES = 50; // at most this many lines per period, no matter how many different paths are requested anonymously (s12-2)
const SHAPE_DEPTH = 4; // this many path parts after the area count for the shape, the rest is dropped
/** Identifiers and keys in paths: number or long key; in the log only as * */
const ID_SEGMENT = /^(\d+|[\w-]{20,})$/;

/**
 * Read the table: per line old area, new area, subpaths (old=new;old=new) and duration, separated by a tab.
 * @param {string} text content of api-aliases.tsv
 * @returns {AliasTable}
 */
export function aliasParse(text) {
  /** @type {AliasTable} */
  const table = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [old, area, words = '', lasting = ''] = line.split('\t').map((part) => part.trim());
    const pairs = words.split(';').filter(Boolean).map((pair) => /** @type {[string, string]} */ (pair.split('=')));
    if (old && area) table.set(old, { area, words: new Map(pairs), lasting: lasting === 'permanent' });
  }
  return table;
}

/**
 * Rows of the legacy tables (layerholm/legacy/aliases-p*.tsv, kind `route`, old and new as <area>/<part>) added to a table: the part of the
 * area is renamed, the area stays (or becomes the new one). An area that is already in the table keeps its other parts.
 * @param {AliasTable} table table that is changed
 * @param {{ kind: string, old: string, name: string }[]} rows rows of the legacy tables
 * @returns {AliasTable} the same table
 */
export function aliasAddRoutes(table, rows) {
  for (const { kind, old, name } of rows) {
    const [oldArea, oldPart] = old.split('/');
    const [area, part] = name.split('/');
    if (kind !== 'route' || !oldArea || !oldPart || !area || !part) continue;
    const rule = table.get(oldArea) ?? { area, words: new Map(), lasting: false };
    rule.words.set(oldPart, part);
    table.set(oldArea, rule);
  }
  return table;
}

/** Folder of the legacy tables of the app. */
const LEGACY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'legacy');

/** The table old -> new from api-aliases.tsv and the `route` rows of the legacy tables */
export const API_ALIASES = aliasAddRoutes(aliasParse(fs.readFileSync(new URL('./api-aliases.tsv', import.meta.url), 'utf8')), legacyAliases(LEGACY_DIR));

/**
 * Rewrite a path with old names to the new ones. Paths without an old name (and everything outside /api/) stay as they are.
 * @param {string} pathname cleaned path (normalizePath)
 * @param {AliasTable} [table] table old -> new
 * @returns {{ pathname: string, changed: boolean, lasting: boolean }} new path; lasting = an area that third parties can use
 */
export function aliasApply(pathname, table = API_ALIASES) {
  const same = { pathname, changed: false, lasting: false };
  if (!pathname.startsWith(API_START)) return same;
  const parts = pathname.slice(API_START.length).split('/');
  const rule = table.get(parts[0]);
  if (!rule) return same;
  const next = [rule.area, ...parts.slice(1).map((part) => rule.words.get(part) ?? part)];
  const out = API_START + next.join('/');
  return { pathname: out, changed: out !== pathname, lasting: rule.lasting };
}

/**
 * Shape of a path for the log: known subpaths of the area stay, numbers and long keys become *, free text becomes * and
 * ends the path. So any number of made-up paths yield only a few shapes (s12-2).
 * @param {string} path path
 * @param {AliasTable} [table] table old -> new
 * @returns {string} path with * in place of free parts
 */
export function aliasShape(path, table = API_ALIASES) {
  const [area = '', ...rest] = path.split('/').slice(2);
  const words = table.get(area)?.words;
  const out = [];
  for (const part of rest.slice(0, SHAPE_DEPTH)) {
    const known = words?.has(part);
    if (known) out.push(part);
    else if (out.at(-1) !== '*') out.push('*');
    if (!known && !ID_SEGMENT.test(part)) break;
  }
  return `${API_START}${[area, ...out].join('/')}`;
}

/**
 * Throttle for hint lines about old names: per key at most one line per period, in total at most maxLines lines per period.
 * Also for the old API fields (field-aliases.js).
 * @param {{ everyMs?: number, now?: () => number, max?: number, maxLines?: number }} [options] interval, clock, upper limit of remembered keys, lines per period
 * @returns {(key: string) => number} 0 = do not write a line, otherwise the number of the line in this period (maxLines = the last one)
 */
export function aliasThrottle({ everyMs = LOG_EVERY_MS, now = Date.now, max = LOG_MAX_PATHS, maxLines = LOG_MAX_LINES } = {}) {
  /** @type {Map<string, number>} */
  const last = new Map();
  const span = { from: 0, lines: 0 };
  return (key) => {
    const at = now();
    if (last.has(key) && at - /** @type {number} */ (last.get(key)) < everyMs) return 0;
    if (at - span.from >= everyMs) { span.from = at; span.lines = 0; }
    if (span.lines >= maxLines) return 0;
    if (last.size >= max) last.clear();
    last.set(key, at);
    return ++span.lines;
  };
}

/**
 * Log line for an old path, at most once per shape and period and at most maxLines lines per period.
 * @param {{ log?: (line: string) => void, everyMs?: number, now?: () => number, max?: number, maxLines?: number }} [options] output,
 *   interval, clock, upper limit of remembered paths, lines per period
 * @returns {(oldPath: string) => boolean} true if a line was written
 */
export function aliasLogger({ log = console.log, maxLines = LOG_MAX_LINES, ...rest } = {}) {
  const allow = aliasThrottle({ maxLines, ...rest });
  return (oldPath) => {
    const key = aliasShape(oldPath);
    const line = allow(key);
    if (!line) return false;
    const more = line === maxLines ? ' Weitere alte Pfade werden in diesem Zeitraum nicht mehr einzeln gemeldet.' : '';
    log(`Hinweis: Alter API-Pfad ${key} ist veraltet, bitte ${aliasApply(key).pathname} verwenden (der alte Pfad gilt weiter).${more}`);
    return true;
  };
}

/** Old path shape of a rewritten request, until the caller is known. @type {WeakMap<object, string>} */
const oldShapes = new WeakMap();

/**
 * Count the old path of this request for the status page (m12d2-V8), once. Call it only after the caller has signed in:
 * counted before, anonymous requests fill the 200 places and hide real use (s12d3-2).
 * @param {object} req the request that went through the rewriter
 * @returns {void}
 */
export function aliasCountUse(req) {
  const shape = oldShapes.get(req);
  if (shape === undefined) return;
  oldShapes.delete(req);
  legacyUseNote('api_path', shape, aliasApply(shape).pathname);
}

/**
 * Rewriter for the entry point: rewrites the path of a request (url.pathname and req.url) and reports the old path throttled.
 * @param {Parameters<typeof aliasLogger>[0]} [options] like aliasLogger
 * @returns {(req: { url?: string }, url: URL) => boolean} true if an old path was rewritten
 */
export function aliasRewriter(options) {
  const logOld = aliasLogger(options);
  return (req, url) => {
    const alias = aliasApply(url.pathname);
    if (!alias.changed) return false;
    oldShapes.set(req, aliasShape(url.pathname)); // counted later, only for a signed-in caller (aliasCountUse, s12d3-2)
    logOld(url.pathname);
    url.pathname = alias.pathname;
    req.url = url.pathname + url.search;
    return true;
  };
}
