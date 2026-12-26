// Names of the previous states in the sync protocol tests (a legacy file: it holds old names as data).
// Names of the OLD states in the sync protocol tests. The tests are written with the current (English) names; a state from git (OLD_COMMIT, P2_PREVIOUS_COMMIT) speaks
// the guest interface of its time, so a request to its gateway and an answer from it go through `oldGuest`, and the words of the app routes that changed go through `oldAppWord`.
// The tables are data, read from the alias files of this clone (gateway/legacy/aliases-p2.tsv, legacy/aliases-p2.tsv) and the wire table (shared/legacy/wire9.tsv).
import path from 'node:path';
import { GUEST_NAMES } from '../../layerholm/gateway/lib/guest-names.js';
import { legacyMap, legacyRows } from '../../layerholm/gateway/lib/route-aliases.js';
import { legacyAliases } from '../../layerholm/shared/legacy-files.js';
import { VALUE_TABLES, keysFromWire9, valuesFromWire9, valuesToWire9 } from '../../layerholm/shared/sync-names.js';
import { NEW_ROOT } from '../sync-protocol-helpers.mjs';

const DEPTH_MAX = 8;
/** Keys whose value is a map with free keys (question id to answer id): the keys inside stay. */
const FREE_MAPS = new Set(['answers']);
/** Field name of the guest interface: current name -> old name. */
const FIELD_OLD = new Map([...legacyMap('field')].map(([old, name]) => [name, old]));
/** Name on the guest page -> inner name (the page uses a few other names than the services: by, query, rationale). */
const PAGE_TO_INNER = new Map(GUEST_NAMES.map(([inner, page]) => [page, inner]));
const INNER_TO_PAGE = new Map(GUEST_NAMES);
const WORDS_OLD = legacyRows('guest-value').reduce((table, r) => {
  const [key, old] = r.old.split(':');
  table[key] = { ...table[key], [old]: r.name };
  return table;
}, /** @type {Record<string, Record<string, string>>} */ ({}));
/** Route rows: current pattern -> old pattern (`:name` is one free segment). */
const ROUTES = legacyRows('route').map((r) => ({ from: r.name.split('/'), to: r.old.split('/') }));

/**
 * The old route for a current route (path with an optional query).
 * @param {string} target
 * @returns {string}
 */
export function oldRoute(target) {
  const [pathname, query] = target.split('?');
  const parts = pathname.split('/');
  for (const { from, to } of ROUTES) {
    if (from.length !== parts.length || !from.every((p, i) => p.startsWith(':') || p === parts[i])) continue;
    const named = Object.fromEntries(from.map((p, i) => [p, parts[i]]));
    return to.map((p) => (p.startsWith(':') ? named[p] ?? p : p)).join('/') + (query ? `?${query}` : '');
  }
  return target;
}

/**
 * Rename the keys of a JSON value at any depth (free maps stay), and with `words` the words of some values.
 * @param {any} value
 * @param {(key: string) => string} rename
 * @param {(key: string, word: unknown) => unknown} [word]
 * @param {number} [depth]
 * @returns {any}
 */
function renameDeep(value, rename, word = (_k, w) => w, depth = 0) {
  if (!value || typeof value !== 'object' || depth > DEPTH_MAX) return value;
  if (Array.isArray(value)) return value.map((x) => renameDeep(x, rename, word, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [rename(key),
    FREE_MAPS.has(key) && inner && typeof inner === 'object' && !Array.isArray(inner) ? inner : renameDeep(word(key, inner), rename, word, depth + 1)]));
}

/**
 * The words of the purpose in the current form (the previous gateway sends them in German; its other words are English).
 * @param {any} value JSON value with inner keys
 * @returns {any}
 */
function valuesFromWire9Purpose(value) {
  if (Array.isArray(value)) return value.map(valuesFromWire9Purpose);
  if (!value || typeof value !== 'object') return value;
  /** The purpose word in the current form; other values stay. */
  const word = (/** @type {unknown} */ v) => (typeof v === 'string' ? VALUE_TABLES.purpose.toEnglish.get(v) ?? v : v);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'purpose' ? word(v) : valuesFromWire9Purpose(v)]));
}

/**
 * Request function for the guest port of an old gateway: the test writes the current names, the old gateway gets and sends its German ones.
 * @param {(method: string, route: string, body?: unknown, cookie?: string) => Promise<any>} raw guest request function without the dialect header (guestRequest with legacy)
 * @param {boolean} [germanWords] the gateway also speaks the German words of the states (the state before the English values)
 * @returns {(method: string, route: string, body?: unknown, cookie?: string) => Promise<any>}
 */
export function oldGuest(raw, germanWords = false) {
  /** A page key as the inner key. */
  const toPageKey = (/** @type {string} */ key) => PAGE_TO_INNER.get(key) ?? key;
  /** A page key as the key the old gateway uses. */
  const toOld = (/** @type {string} */ key) => FIELD_OLD.get(PAGE_TO_INNER.get(key) ?? key) ?? PAGE_TO_INNER.get(key) ?? key;
  /** An old key as the page key. */
  const toPage = (/** @type {string} */ key) => { const inner = legacyMap('field').get(key) ?? key; return INNER_TO_PAGE.get(inner) ?? inner; };
  /** The word of a value that an old gateway sends in German, in the current word. */
  const word = (/** @type {string} */ key, /** @type {unknown} */ w) => (typeof w === 'string' && WORDS_OLD[key]?.[w] ? WORDS_OLD[key][w] : w);
  /** The word of a purpose that an old gateway gets and sends in German. */
  const purposeOld = (/** @type {string} */ key, /** @type {unknown} */ w) => (key === 'purpose' && typeof w === 'string' ? VALUE_TABLES.purpose.toGerman.get(w) ?? w : w);
  return async (method, route, body, cookie) => {
    const sent = body === undefined || Buffer.isBuffer(body) ? body : renameDeep(body, toOld, (key, w) => purposeOld(toPageKey(key), w));
    const r = await raw(method, oldRoute(route), sent, cookie);
    const inner = renameDeep(r.data, (k) => legacyMap('field').get(k) ?? k, word);
    const english = germanWords ? valuesFromWire9(inner) : valuesFromWire9Purpose(inner);
    return { ...r, data: renameDeep(english, (k) => INNER_TO_PAGE.get(k) ?? k) };
  };
}

/** The action words of the app route PUT /api/gateway/guests/:id and the protection words: current -> old (app alias table of this clone). */
const APP_WORDS = new Map(legacyAliases(path.join(NEW_ROOT, 'layerholm', 'legacy')).filter((a) => a.kind === 'value').map((a) => [a.name, a.old]));

/**
 * A word of an app route as the state of the app speaks it: the current word for this clone, the old word for a state from git.
 * @param {boolean} old is the app a state from git (before the English words)?
 * @param {string} english current word (`block`, `release`, `extend`, `permanent`, `limit`, `two_factor` …)
 * @returns {string}
 */
export const appWord = (old, english) => (old ? APP_WORDS.get(english) ?? english : english);

/**
 * The word that the state before the English values (OLD_COMMIT) uses for a value of the sync (wish state, sender) and for the state of a guest line;
 * other states use the English word.
 * @param {boolean} german is the state the one before the English values?
 * @param {string} english current word (`query`, `finished`, `guest`, `workshop`, `invited`)
 * @returns {string}
 */
export function oldWord(german, english) {
  if (!german) return english;
  if (english === 'invited') return 'eingeladen';
  const probe = /** @type {any} */ (valuesToWire9({ state: english, sender: english }));
  return probe.state !== english ? probe.state : probe.sender;
}

/**
 * The word of a wish purpose as the state under test speaks it (the previous version stores and sends the German word).
 * @param {boolean} old is the state a state from git?
 * @param {string} english current word, e.g. `outdoor`
 * @returns {string}
 */
export const purposeWord = (old, english) => (old ? VALUE_TABLES.purpose.toGerman.get(english) ?? english : english);

/**
 * The document of the guest under Art. 15 from an old gateway, with the current names and words: the old document has the German names of the wire.
 * @param {string} guestUrl address of the guest port
 * @param {string} cookie session cookie of the guest
 * @returns {Promise<any>}
 */
export async function oldReport(guestUrl, cookie) {
  const r = await fetch(`${guestUrl}${oldRoute('/api/auth/data-access')}`, { headers: { cookie } });
  return valuesFromWire9(keysFromWire9(await r.json()));
}

/** Kinds of the deletion log as the state before the English values wrote them: current -> old (the app converts them with lib/db/values-migration.js). */
const DELETION_KINDS_OLD = new Map([['admin_account', 'admin_konto'], ['self', 'selbst'], ['expired', 'abgelaufen'], ['list', 'liste'], ['orphaned', 'verwaist'],
  ['app_guests', 'app_gaeste'], ['old_wishes', 'alte_wuensche']]);

/**
 * A kind of the deletion log in the words of the app under test.
 * @param {string} english current kind, e.g. `self`
 * @param {boolean} [german] is the app the state before the English values? (default: yes)
 * @returns {string}
 */
export const oldKind = (english, german = true) => (german ? DELETION_KINDS_OLD.get(english) ?? english : english);

/**
 * The words of the result of the separation self-test as the gateway under test writes them (the state before P2 writes German ones).
 * @param {boolean} old is the gateway a state from git?
 * @returns {string[]}
 */
export const separationWords = (old) => (old ? ['ok', 'lesbar', 'unbekannt'] : ['ok', 'readable', 'unknown']);
