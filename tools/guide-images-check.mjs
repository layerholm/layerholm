// Checks of tools/guide-images.mjs: does the script still speak the names of the app? The sample data must arrive as data (not be refused
// or silently dropped), no request may take an old address or field (the server counts them, lib/core/legacy-use.js), and every page,
// settings group, style and tab a shot asks for must exist in the source. Used by `node tools/guide-images.mjs --check`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRoute } from '../layerholm/gateway/lib/route-aliases.js';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm');
/** @typedef {(method: string, path: string) => Promise<any>} Get */

/** Text of the scripts of the interface. @returns {string} */
const interfaceText = () => fs.readdirSync(path.join(APP, 'public')).filter((f) => f.endsWith('.js'))
  .map((f) => fs.readFileSync(path.join(APP, 'public', f), 'utf8')).join('\n');

/** First group of every match. @param {string} text @param {RegExp} re with the flag g @returns {string[]} */
const found = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

/** Items of the list `const <name> = [ … ];` (first entry of each row). @param {string} text @param {string} name @returns {string[]} */
function listKeys(text, name) {
  const body = new RegExp(`const ${name} = (\\[[\\s\\S]*?\\]);`).exec(text)?.[1] ?? '';
  return found(body, /\[\s*'([^']+)'/g);
}

/**
 * The names the interface knows: pages (#…), settings groups, styles, accent choices and printer tabs.
 * @returns {{ pages: Set<string>, groups: Set<string>, styles: Set<string>, accents: Set<string>, printerTabs: Set<string> }}
 */
export function interfaceNames() {
  const text = interfaceText();
  // ROUTES is filled as an object literal (router.js), by Object.assign (more.js and others) and by single assignments
  const objects = found(text, /(?:const ROUTES = |Object\.assign\(ROUTES, )\{([\s\S]*?)\}\)?;/g).join('\n');
  const pages = [...found(text, /ROUTES(?:\.|\[')([a-z][a-z-]*)/g), ...found(objects, /(?:^|[{,])\s*'?([a-z][a-z-]*)'?\s*(?=[:,\n}]|$)/gm)];
  return { pages: new Set(pages), groups: new Set(found(text, /grpOpen\('([a-z_]+)'/g)), styles: new Set(listKeys(text, 'STYLES_LIST')),
    accents: new Set(listKeys(text, 'STYLES_ACCENT_MODES')), printerTabs: new Set(listKeys(text, 'PRINTER_TABS')) };
}

/** Problems of the address of one shot. @param {string} url @param {ReturnType<typeof interfaceNames>} names @returns {string[]} */
function addressProblems(url, names) {
  const [page, query = ''] = url.replace(/^\/#?/, '').split('?');
  const q = new URLSearchParams(query), out = [];
  if (page && !names.pages.has(page)) out.push(`no page #${page}`);
  if (q.has('g') && !names.groups.has(String(q.get('g')))) out.push(`no settings group ${q.get('g')}`);
  if (q.has('t') && !names.printerTabs.has(String(q.get('t')))) out.push(`no printer tab ${q.get('t')}`);
  return out;
}

/** Problems of the excerpt selectors and the stored appearance of one shot. @param {any} shot @param {ReturnType<typeof interfaceNames>} names @returns {string[]} */
function lookProblems(shot, names) {
  const out = [];
  for (const group of found([shot.clip, shot.clipD, shot.clipM].join(' '), /data-grp="([^"]+)"/g)) if (!names.groups.has(group)) out.push(`no settings group ${group}`);
  const pref = typeof shot.store === 'object' && shot.store.uiPref ? JSON.parse(shot.store.uiPref) : {};
  if (pref.style && !names.styles.has(pref.style)) out.push(`no style ${pref.style}`);
  if (pref.accent && !names.accents.has(pref.accent)) out.push(`no accent choice ${pref.accent}`);
  if (pref.theme && !['light', 'dark', 'time'].includes(pref.theme)) out.push(`no theme ${pref.theme}`);
  return out;
}

/**
 * Static check of all shots against the source of the interface (gateway pages have their own addresses and are opened in the run).
 * @param {any[]} shots SHOTS of guide-images.mjs
 * @param {object} ids IDs from seed() for the addresses that are functions
 * @returns {string[]}
 */
export function shotProblems(shots, ids) {
  const names = interfaceNames();
  if (Object.values(names).some((set) => !set.size)) return ['names of the interface not found'];
  return shots.flatMap((shot) => {
    const url = typeof shot.url === 'function' ? shot.url(ids) : shot.url;
    const own = shot.gateway || shot.html ? [] : addressProblems(url, names);
    return [...own, ...lookProblems(shot, names)].map((p) => `shot ${shot.n}: ${p}`);
  });
}

/** Stored words of an old version that must not come out of a fresh database (layerholm/legacy/values-p*.json, plain columns). */
export function oldStoredWords() {
  const dir = path.join(APP, 'legacy');
  return fs.readdirSync(dir).filter((f) => /^values-p\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).values)
    .filter((v) => v.table && v.column && v.map && !v.field && !v.list);
}

/**
 * Old words in the database the sample data was written to.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {string[]}
 */
export function databaseProblems(db) {
  return oldStoredWords().flatMap((words) => columnProblems(db, words));
}

/** Old words in one column of the database. @param {import('node:sqlite').DatabaseSync} db @param {{ table: string, column: string, map: object }} words @returns {string[]} */
function columnProblems(db, { table, column, map }) {
  if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(table, column)) return [];
  const old = Object.keys(map).filter((k) => !Object.values(map).includes(k));
  return db.prepare(`SELECT DISTINCT "${column}" AS v FROM "${table}"`).all().filter((row) => old.includes(String(row.v)))
    .map((row) => `${table}.${column} holds the old word ${row.v}`);
}

/** Entries of an answer that is a list or has them in `items` (or the given field). @param {any} answer @param {string} [field] @returns {any[]} */
const rows = (answer, field = 'items') => (Array.isArray(answer) ? answer : answer?.[field] ?? []);
/** How much of a wrong answer the message shows (characters) */
const SHOWN_CHARS = 300;
/** Sample data the effects expect: guests, hotends, accessories, spools in the AMS */
const GUESTS = 2, HOTENDS = 4, ACCESSORIES = 3, LOADED_SPOOLS = 4;
/** How many entries satisfy the condition. @param {any[]} list @param {(x: any) => unknown} f @returns {number} */
const count = (list, f) => list.filter(f).length;

/** What the sample data must have produced: [what, address, test of the answer]. Silently dropped fields show here. */
const EFFECTS = [
  ['two permanent guests', 'gateway/guests', (a) => count(rows(a, 'guests'), (g) => g.permanent) === GUESTS],
  ['wishes with title, purpose and note', 'wishes', (a) => ['outdoor', 'decor', 'advice'].every((p) => rows(a).some((w) => w.purpose === p && w.title && w.note))],
  ['accounts workshop and view only', 'users', (a) => ['workshop', 'view'].every((r) => rows(a, 'users').some((u) => u.role === r))],
  ['usage type selling', 'settings', (a) => a.usage_type === 'selling'],
  ['four hotends, in stock or installed', 'hotends',
    (a) => count(rows(a), (h) => ['stock', 'installed'].includes(h.status)) >= HOTENDS && rows(a).some((h) => h.status === 'installed')],
  ['three accessories with a place', 'accessories', (a) => count(rows(a), (x) => x.rows.some((r) => r.location)) >= ACCESSORIES],
  ['a repair with ticket number', 'repairs', (a) => rows(a).some((r) => r.ticket_no && r.warranty)],
  ['a purchase receipt with a device', 'purchase-receipts', (a) => rows(a, 'receipts').length >= 1],
  ['opened spools in the AMS', 'spools', (a) => count(rows(a), (s) => s.status === 'opened' && s.ams_unit_id) >= LOADED_SPOOLS],
  ['an order on the way', 'incoming', (a) => rows(a).length >= 1],
  ['an invoice with a payment', 'invoices/ledger', (a) => rows(a, 'list').some((i) => Number(i.paid) > 0)],
];

/**
 * Effects of the sample data and use of old names, after the seed (and again after the shots).
 * @param {Get} api request to the app
 * @param {string[]} gatewayPaths paths the script requested from the gateway
 * @returns {Promise<string[]>}
 */
export async function seedProblems(api, gatewayPaths) {
  const out = [];
  for (const [what, address, ok] of EFFECTS) {
    const answer = await api('GET', address);
    if (!ok(answer)) out.push(`sample data: ${what} is missing (GET ${address}: ${JSON.stringify(answer).slice(0, SHOWN_CHARS)})`);
  }
  const use = (await api('GET', 'status')).legacy_use;
  if (!use) return [...out, 'GET status has no legacy_use'];
  for (const e of [...use.api_paths, ...use.read]) out.push(`old name used: ${e.old} (now ${e.new})`);
  for (const p of new Set(gatewayPaths)) if (resolveRoute(p) !== p) out.push(`old gateway address: ${p}`);
  return out;
}
