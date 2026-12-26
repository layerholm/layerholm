// Old API field names (R32 package P0c): the table old -> new is field-aliases.tsv. After login and the role check, the API chain
// (request-chain.js) renames old query fields and readBody (http-answer.js) renames old body fields, before a handler reads them.
// So an old name never passes a check (rights, CSRF, feature lock run on the path, before) and there is only one version of each handler.
// Answers are not touched. Each use is counted for 'Mehr > Status > Alte Namen' and logged at most once per field and hour.
// Entry points: fieldAliasBegin(req, method, parts, url) once per signed-in request, fieldAliasBody(req, body) for each parsed body.
import fs from 'node:fs';
import { legacyUseNote } from '../core/legacy-use.js';
import { aliasThrottle } from './api-aliases.js';

/**
 * @typedef {object} FieldRule one line of the table
 * @property {string} route route text as written (also the label on the status page)
 * @property {string|null} method HTTP method or null for every method
 * @property {string[]} segs path segments, * = any one segment
 * @property {boolean} rest true when the route ends in ** (any further segments)
 * @property {string} old old field
 * @property {string} new new field
 * @property {boolean} body rewrite in the body
 * @property {boolean} deep rewrite at any depth of the body
 * @property {boolean} map the field holds a free map keyed by data (IDs): rename the field, never rename keys inside an object value (a list is still walked)
 * @property {boolean} query rewrite in the query string
 * @property {boolean} lasting third parties may send the old field (permanent)
 */
/** @typedef {{ body: Map<string, FieldRule>, query: FieldRule[] }} FieldPlan rules that apply to one request (body: old field -> rule) */

const LOG_MAX_KEYS = 500; // remembered fields of the throttle
const WEIGHT_METHOD = 100; // specificity of a rule: an own method beats any route length
const WEIGHT_SEGMENT = 2; // each segment, an exact end (no **) adds one more
const MAX_DEPTH = 12; // how deep a deep rule looks into the body
const NAME_RE = /^[A-Za-z_][\w.-]{0,63}$/;
const NO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * One table line as a rule, or null when the line is not valid.
 * @param {string[]} cols route, old, new, where, duration
 * @returns {FieldRule|null}
 */
function ruleOf([route = '', old = '', replacement = '', where = '', lasting = '']) {
  const [first = '', ...more] = route.split(/\s+/).filter(Boolean);
  const hasMethod = /^[A-Z]+$/.test(first) && more.length > 0;
  const path = (hasMethod ? more : [first, ...more]).join('/').replace(/^\/+|\/+$/g, '');
  const kinds = where.split(',').map((x) => x.trim());
  if (!path || !NAME_RE.test(old) || !NAME_RE.test(replacement) || old === replacement || NO_KEYS.has(old) || NO_KEYS.has(replacement)) return null;
  if (!kinds.length || kinds.some((x) => !['body', 'deep', 'map', 'query'].includes(x))) return null;
  const segs = path.split('/');
  const rest = segs.at(-1) === '**';
  /** Does the rule list this kind? @param {string} kind @returns {boolean} */
  const has = (/** @type {string} */ kind) => kinds.includes(kind);
  return { route: route.replace(/\s+/g, ' ').trim(), method: hasMethod ? first : null, segs: rest ? segs.slice(0, -1) : segs, rest, old, new: replacement,
    body: has('body') || has('deep') || has('map'), deep: has('deep'), map: has('map'), query: has('query'), lasting: lasting.trim() === 'permanent' };
}

/**
 * Read the table: tab separated route, old, new, where, duration. Comment lines (#) and empty lines do not count; invalid lines are dropped.
 * @param {string} text content of field-aliases.tsv
 * @returns {FieldRule[]}
 */
export function fieldAliasParse(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const rule = ruleOf(line.split('\t').map((part) => part.trim()));
    if (rule) rules.push(rule);
  }
  return rules;
}

/** The table. LAYERHOLM_FIELD_ALIASES_FILE (tests only) adds the lines of one more file, so a test can probe without a real rename. */
export const FIELD_ALIASES = fieldAliasParse(fs.readFileSync(new URL('./field-aliases.tsv', import.meta.url), 'utf8')
  + (process.env.LAYERHOLM_FIELD_ALIASES_FILE ? `\n${fs.readFileSync(process.env.LAYERHOLM_FIELD_ALIASES_FILE, 'utf8')}` : ''));

/**
 * Does the rule's route fit the request?
 * @param {FieldRule} rule rule
 * @param {string} method HTTP method
 * @param {string[]} parts path parts behind /api/
 * @returns {boolean}
 */
function routeFits(rule, method, parts) {
  if (rule.method && rule.method !== method) return false;
  if (rule.segs.length === 0) return rule.rest; // a lone ** = every route
  if (rule.rest ? parts.length < rule.segs.length : parts.length !== rule.segs.length) return false;
  return rule.segs.every((seg, i) => seg === '*' || seg === parts[i]);
}

/**
 * Rules for one request. For the same old field the more specific rule wins (own method, longer route, no ** ).
 * @param {string} method HTTP method
 * @param {string[]} parts path parts behind /api/
 * @param {FieldRule[]} [table] rules
 * @returns {FieldPlan|null} null when no rule applies
 */
export function fieldAliasPlan(method, parts, table = FIELD_ALIASES) {
  const fits = table.filter((rule) => routeFits(rule, method, parts));
  if (!fits.length) return null;
  /** @param {FieldRule} r @returns {number} */
  const weight = (r) => (r.method ? WEIGHT_METHOD : 0) + r.segs.length * WEIGHT_SEGMENT + (r.rest ? 0 : 1);
  /** @param {(r: FieldRule) => boolean} want @returns {Map<string, FieldRule>} */
  const byOld = (want) => new Map(fits.filter(want).sort((a, b) => weight(a) - weight(b)).map((rule) => [rule.old, rule]));
  return { body: byOld((r) => r.body), query: [...byOld((r) => r.query).values()] };
}

/**
 * Rename the old keys of one object in place; the new key wins when both are there. Descends only for deep rules.
 * @param {Record<string, any>} obj object
 * @param {Map<string, FieldRule>} rules old field -> rule
 * @param {FieldRule[]} found collects the rules that fired
 * @param {number} depth level of obj (0 = top level)
 * @returns {void}
 */
function renameKeys(obj, rules, found, depth) {
  for (const key of Object.keys(obj)) {
    const rule = rules.get(key);
    if (!rule || !(depth === 0 || rule.deep)) continue;
    if (!Object.hasOwn(obj, rule.new)) obj[rule.new] = obj[key];
    delete obj[key];
    found.push(rule);
  }
}

/**
 * Names of the fields that hold a free map (old and new name of each map rule).
 * @param {Map<string, FieldRule>} rules old field -> rule
 * @returns {Set<string>}
 */
function mapNames(rules) {
  const names = new Set();
  for (const rule of rules.values()) if (rule.map) names.add(rule.old).add(rule.new);
  return names;
}

/**
 * Walk a body: top level always, deeper levels only when a deep rule exists. Lists at the top level count per entry.
 * A field of a map rule (old or new name) that holds an object is a free map keyed by data such as question IDs: its keys are never renamed.
 * @param {any} value part of the body
 * @param {Map<string, FieldRule>} rules old field -> rule
 * @param {FieldRule[]} found collects the rules that fired
 * @param {number} depth level (0 = top level)
 * @param {boolean} deep true when any rule is deep
 * @param {Set<string>} [maps] names of the map fields (default: from the rules)
 * @returns {void}
 */
function walk(value, rules, found, depth, deep, maps = mapNames(rules)) {
  if (!value || typeof value !== 'object' || depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    if (deep) for (const item of value) walk(item, rules, found, depth + 1, deep, maps);
    return;
  }
  renameKeys(value, rules, found, depth);
  if (!deep) return;
  for (const [key, item] of Object.entries(value)) {
    if (maps.has(key) && item && typeof item === 'object' && !Array.isArray(item)) continue;
    walk(item, rules, found, depth + 1, deep, maps);
  }
}

/**
 * Throttled log line for old fields: one line per field and hour, at most 50 lines per hour (same rule as the old paths).
 * @param {{ log?: (line: string) => void, everyMs?: number, now?: () => number, max?: number, maxLines?: number }} [options] output, interval, clock, limits
 * @returns {(rule: FieldRule) => boolean} true when a line was written
 */
export function fieldAliasLogger({ log = console.log, ...rest } = {}) {
  const allow = aliasThrottle({ max: LOG_MAX_KEYS, ...rest });
  return (rule) => {
    if (!allow(`${rule.route} ${rule.old}`)) return false;
    log(`Hinweis: Altes API-Feld ${rule.old} (${rule.route}) ist veraltet, bitte ${rule.new} verwenden (das alte Feld gilt weiter).`);
    return true;
  };
}

const logOld = fieldAliasLogger();
/** Plan of the request, set after login and role check. @type {WeakMap<object, FieldPlan>} */
const plans = new WeakMap();

/**
 * Count one use of an old field ('Mehr > Status > Alte Namen') and log it (throttled).
 * @param {FieldRule[]} found rules that fired
 * @returns {void}
 */
function note(found) {
  for (const rule of new Set(found)) {
    legacyUseNote('api_path', `Feld ${rule.route}: ${rule.old}`, rule.new);
    logOld(rule);
  }
}

/**
 * Query string: rename old fields (all values stay), the new one wins when both are present.
 * @param {FieldRule[]} rules query rules
 * @param {URL} url address, changed in place
 * @returns {FieldRule[]} rules that fired
 */
function renameQuery(rules, url) {
  /** @type {FieldRule[]} */
  const found = [];
  for (const rule of rules) {
    if (!url.searchParams.has(rule.old)) continue;
    const values = url.searchParams.getAll(rule.old);
    url.searchParams.delete(rule.old);
    if (!url.searchParams.has(rule.new)) for (const v of values) url.searchParams.append(rule.new, v);
    found.push(rule);
  }
  return found;
}

/**
 * Start for a signed-in request after the role check: rename the query now, remember the plan for the body.
 * Call it only after login and rights: an old name must never be read, counted or rewritten for a request that is refused.
 * @param {{ url?: string }} req request (req.url follows the new query)
 * @param {string} method HTTP method
 * @param {string[]} parts path parts behind /api/
 * @param {URL} url address (changed in place)
 * @param {FieldRule[]} [table] rules
 * @returns {boolean} true when an old field was rewritten in the query
 */
export function fieldAliasBegin(req, method, parts, url, table = FIELD_ALIASES) {
  const plan = fieldAliasPlan(method, parts, table);
  if (!plan) return false;
  plans.set(req, plan);
  const found = renameQuery(plan.query, url);
  if (!found.length) return false;
  req.url = url.pathname + url.search;
  note(found);
  return true;
}

/**
 * Rewrite a parsed body (in place) with the plan of this request, if it has one. Without a plan (not signed in, device, no rule) nothing changes.
 * @param {object} req request
 * @param {any} body parsed JSON body
 * @returns {any} the same body
 */
export function fieldAliasBody(req, body) {
  const plan = plans.get(req);
  if (!plan || !body || typeof body !== 'object') return body;
  const rules = plan.body;
  if (!rules.size) return body;
  /** @type {FieldRule[]} */
  const found = [];
  const deep = [...rules.values()].some((rule) => rule.deep);
  for (const entry of Array.isArray(body) ? body : [body]) walk(entry, rules, found, 0, deep); // a top level list counts per entry
  note(found);
  return body;
}
