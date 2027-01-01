// Free filament database (SpoolmanDB, community project): manufacturer, variety, color, weight,
// empty spool, temperatures. Stored locally in reduced form and refreshed weekly. Nothing is fetched before somebody uses a
// function that needs it (search, colour suggestions, empty weights): a fresh installation asks nobody.
import { monoMs } from '../util/clock.js';
import fs from 'node:fs';
import path from 'node:path';
import { FILAMENT_TEMPLATES } from './filament-templates.js';
import { DEFAULT_SPOOL_G, errorText, withoutBrackets, plural } from '../util/util.js';
import { DE_SEARCH_WORDS, DE_COLOR_WORDS } from './word-tables.js';
import { readWithLimit } from '../printers/adapters/common.js';

const URL_DB = 'https://donkie.github.io/SpoolmanDB/filaments.json';
const WEEK_MS = 7 * 86400000;
const FETCH_TIMEOUT_MS = 60000;
const MAX_LIST_BYTES = 40 * 1024 * 1024; // the whole list is a few MB; only a wrong answer is far bigger
const SEARCH_WAIT_MS = 8000;       // the search does not hang longer than this; the download goes on in the background
const RETRY_GAP_MS = 10 * 60000;    // after a failed fetch, background uses do not try again at once
const LOADING_TEXT = 'Die Filament-Datenbank wird gerade geladen. Suche in ein paar Sekunden noch einmal.';
const NO_FETCH_TEXT = 'kein Abruf möglich (keine Internetverbindung?)';
const NOT_LOADED_TEXT = 'Die Filament-Datenbank ist noch nicht geladen, der Abruf hat nicht geklappt. Prüfe die Internetverbindung.';
const FILAMENT_DIAMETER_MM = 1.75, DIAMETER_TOLERANCE_MM = 0.01; // take over only 1.75 mm filament
const DEFAULT_SEARCH_LIMIT = 30;
const MAX_COMBO_WORDS = 3;     // color names with more words are not translated/rearranged
const MAX_COMBOS = 40;         // at most this many translation combinations per color name
const MAX_COLOR_NAMES = 300;   // suggestions in the color field
// Material families for the color code comparison – order matters (PETG before PLA etc.)
const MATERIAL_FAMILIES = ['PETG', 'ABS', 'ASA', 'PLA', 'TPU', 'PCTG'];

/**
 * @typedef {object} FilamentEntry Reduced entry of the filament database
 * @property {string} m maker
 * @property {string} n name (usually color)
 * @property {string} mat Material
 * @property {number|null} w spool weight g
 * @property {number|null} sw weight of the empty spool g
 * @property {string|null} st spool type
 * @property {string|null} hex color code #rrggbb
 * @property {string} [more] up to two further color codes of a two- or three-color filament, comma-separated
 * @property {number[]|null} et nozzle temperature [min, max]
 * @property {number[]|null} bt bed temperature [min, max]
 * @property {number|null} d density g/cm³
 */

/**
 * Color code of the database as "#rrggbb" (lowercase, without alpha).
 * @param {unknown} code z. B. „FF0000FF“
 * @returns {string} color code
 */
const toHex = (code) => `#${String(code).slice(0, 6).toLowerCase()}`;
/** Color code "#rrggbb" as [r, g, b]; invalid → null. @param {unknown} hex @returns {number[]|null} */
export const rgbOut = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};
// perceived color distance and threshold "similar": one version for server and browser in lib/inventory/color-rules.js
import { colorDistancePerceived, COLOR_SIMILAR_DISTANCE } from './color-rules.js';
export { colorDistancePerceived, COLOR_SIMILAR_DISTANCE };
/**
 * Colors of a database entry: a filament with several colors lists them in "color_hexes"; the app keeps the first and two more.
 * @param {Record<string, any>} f SpoolmanDB entry
 * @returns {{ hex: string|null, more?: string }}
 */
function slimColors(f) {
  const several = Array.isArray(f.color_hexes) ? f.color_hexes.filter(Boolean).map(toHex) : [];
  const hex = f.color_hex ? toHex(f.color_hex) : several[0] || null;
  const more = several.filter((c) => c !== hex).slice(0, 2).join(',');
  return { hex, ...(more && { more }) };
}
/**
 * Reduce a foreign database entry to the fields the app needs.
 * @param {Record<string, any>} f SpoolmanDB entry
 * @returns {FilamentEntry} reduced entry
 */
const slimEntry = (f) => ({
  m: f.manufacturer, n: f.name, mat: f.material, w: f.weight || null, sw: f.spool_weight || null, st: f.spool_type || null,
  ...slimColors(f),
  et: f.extruder_temp_range || (f.extruder_temp ? [f.extruder_temp, f.extruder_temp] : null),
  bt: f.bed_temp_range || (f.bed_temp ? [f.bed_temp, f.bed_temp] : null),
  d: f.density || null,
});

/**
 * Simplify text for the search (lowercase, without ™/®, special characters → space).
 * @param {unknown} s Text
 * @returns {string}
 */
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[™®]/g, '').replace(/[^a-z0-9+ ]/g, ' ');
/**
 * Lowercase and spell out German umlauts (a-umlaut → ae …).
 * @param {unknown} s Text
 * @returns {string}
 */
const deUmlaut = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
/**
 * Simplified key: lowercase, only letters and digits.
 * @param {unknown} s Text
 * @returns {string}
 */
const simpleKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/**
 * Counts per key how often which empty weight occurs.
 * @param {Map<string, Map<number, number>>} map counter per key (is extended)
 * @param {string} key key
 * @param {number} spoolG empty weight
 * @returns {void}
 */
const countWeight = (map, key, spoolG) => {
  if (!map.has(key)) map.set(key, new Map());
  const counts = map.get(key);
  counts.set(spoolG, (counts.get(spoolG) || 0) + 1);
};
/**
 * Per key: most common value (the smaller one on a tie), number of varieties, number of distinct values.
 * @param {Map<string, Map<number, number>>} counts counter per key
 * @returns {Map<string, { grams: number, n: number, variants: number }>} summary per key
 */
const summarizeCounts = (counts) => new Map([...counts].map(([k, c]) => {
  const vals = [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return [k, { grams: Math.round(vals[0][0]), n: vals.reduce((s, v) => s + v[1], 0), variants: vals.length }];
}));

/**
 * Local copy of the SpoolmanDB: search, empty spool weights, color codes and color names.
 * @param {{ DATA_DIR: string, waitMs?: number }} deps waitMs = longest wait of the search (tests)
 * @returns {{ search: (q: string, limit?: number) => Promise<{ items: FilamentEntry[], total: number, error: string|null }>,
 *   refresh: () => Promise<void>, maybeRefresh: () => void, spoolWeight: (manufacturer: string, weight?: number, needed?: boolean) => object|null,
 *   info: () => { count: number, at: string|null, error: string|null }, hexFor: (manufacturer: string, material: string, color: string) => string|null,
 *   colorNames: (manufacturer: string, material: string) => Array<{ name: string, hex: string }>,
 *   nearestColors: (material: string, hex: string, count?: number) => Array<{ maker: string, name: string, material: string, hex: string, distance: number }> }}
 */
export function createFilamentDb({ DATA_DIR, waitMs = SEARCH_WAIT_MS }) {
  const file = path.join(DATA_DIR, 'filament-db.json');
  let list = null, loading = null, error = null, triedAt = -Infinity;

  /**
   * Load the stored list (once, then remembered); never loaded or file broken: empty, refresh() reloads.
   * @returns {FilamentEntry[]} entries
   */
  const load = () => {
    if (list) return list;
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { list = []; }
    return list;
  };
  /**
   * Fetch the database from the internet, reduce and store it. If a fetch is already running, it is awaited.
   * Errors end up in `error` (and in the log), the promise is never rejected.
   * @returns {Promise<void>}
   */
  async function refresh() {
    if (loading) return loading;
    triedAt = monoMs();
    loading = (async () => {
      const response = await fetch(URL_DB, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': 'Layerholm' } });
      if (!response.ok) throw new Error(`Filament-Datenbank: HTTP ${response.status}`);
      const raw = /** @type {Array<Record<string, any>>} foreign JSON list */ (JSON.parse((await readWithLimit(response, MAX_LIST_BYTES, 'Filament-Datenbank: Liste')).toString()));
      // only 1.75 mm and only the fields the app needs
      const slim = raw.filter((f) => !f.diameter || Math.abs(f.diameter - FILAMENT_DIAMETER_MM) < DIAMETER_TOLERANCE_MM).map(slimEntry);
      fs.writeFileSync(file, JSON.stringify(slim));
      list = slim; error = null;
      console.log(`Filament-Datenbank: ${slim.length} ${plural(slim.length, 'Sorte', 'Sorten')} geladen`);
    })().catch((e) => {
      console.error('Filament-Datenbank:', errorText(e));
      // the status page and the search show this text: our own message as it is, anything else in plain words
      error = e.message.startsWith('Filament-Datenbank') ? e.message : NO_FETCH_TEXT;
    }).finally(() => { loading = null; });
    return loading;
  }
  /** Reload a stored copy older than a week, in the background. Never loaded: nothing, only a use fetches it. @returns {void} */
  function maybeRefresh() {
    let age = 0;
    try { age = Date.now() - fs.statSync(file).mtimeMs; } catch { return; /* never loaded */ }
    if (age > WEEK_MS) refresh();
  }
  /** A function needs the list: if there is none yet, fetch it in the background (not right after a failure). @returns {void} */
  function want() {
    if (!load().length && monoMs() - triedAt >= RETRY_GAP_MS) refresh();
  }
  /** Fetch for the search, waiting at most `waitMs`. @returns {Promise<void>} */
  async function refreshBriefly() {
    let timer;
    await Promise.race([refresh(), new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
    clearTimeout(timer);
  }
  /**
   * Search varieties: every search word (also translated from German) must occur in manufacturer, material or name.
   * @param {string} q search text
   * @param {number} [limit] at most this many hits
   * @returns {Promise<{ items: FilamentEntry[], total: number, error: string|null }>} hits and size of the database
   */
  async function search(q, limit = DEFAULT_SEARCH_LIMIT) {
    if (!load().length) await refreshBriefly();
    // without a list the search says in plain words why: still loading, or the fetch failed
    const note = list.length ? error : loading ? LOADING_TEXT : NOT_LOADED_TEXT;
    const words = deUmlaut(q).split(/\s+/).map((w) => w.replace(/[^a-z0-9+]/g, '')).filter(Boolean);
    if (!words.length) return { items: [], total: list.length, error: note };
    const alternatives = words.map((w) => [w, ...(DE_SEARCH_WORDS[w] || [])]);
    const out = [];
    // own templates (lib/inventory/filament-templates.js: Princore, Nobufil …) first, then the free database
    for (const f of [...FILAMENT_TEMPLATES, ...list]) {
      const haystack = norm(`${f.m} ${f.mat} ${f.n}`);
      if (!alternatives.every((a) => a.some((w) => haystack.includes(w)))) continue;
      out.push(f);
      if (out.length >= limit) break;
    }
    return { items: out, total: list.length, error: note };
  }
  // Weight of the empty spool per manufacturer: most common value of all varieties (plastic and cardboard spools
  // can differ). Manufacturer names are compared in simplified form ("Bambu Lab" = "BambuLab").
  let spoolWeightCache = null, spoolWeightCacheFor = null, spoolWeightBySize = null;
  /**
   * Compute empty spool weights per manufacturer (and per manufacturer + spool weight); remembered until the list is reloaded.
   * @returns {Map<string, { grams: number, n: number, variants: number }>} per manufacturer
   */
  function spoolWeights() {
    const entries = load();
    if (spoolWeightCache && spoolWeightCacheFor === entries) return spoolWeightCache;
    // per manufacturer and spool weight (for 3/5 kg spools)
    const bySize = new Map();
    for (const f of entries) if (f.sw && f.m && f.w) countWeight(bySize, `${simpleKey(f.m)}|${Math.round(Number(f.w))}`, f.sw);
    spoolWeightBySize = summarizeCounts(bySize);
    // prefers the values of 1 kg spools (large 3/5 kg spools weigh noticeably more when empty); if there are none, all
    const byMaker = new Map(), byMakerStandard = new Map();
    for (const f of entries) {
      if (!f.sw || !f.m) continue;
      countWeight(byMaker, simpleKey(f.m), f.sw);
      if (Number(f.w) === DEFAULT_SPOOL_G) countWeight(byMakerStandard, simpleKey(f.m), f.sw);
    }
    for (const [k, c] of byMakerStandard) byMaker.set(k, c);
    spoolWeightCache = summarizeCounts(byMaker);
    spoolWeightCacheFor = entries;
    return spoolWeightCache;
  }
  /**
   * Empty spool weight of a manufacturer. 1 kg (default): most common 1 kg value or of all varieties;
   * other sizes only if the database knows them.
   * @param {string} manufacturer manufacturer
   * @param {number} [weight] spool weight in g
   * @param {boolean} [needed] the value is needed: fetch the database if there is none yet
   * @returns {{ grams: number, n: number, variants: number }|null} empty weight or null
   */
  const spoolWeight = (manufacturer, weight = DEFAULT_SPOOL_G, needed = true) => {
    if (needed && manufacturer) want();
    const all = spoolWeights();
    const rounded = Math.round(Number(weight) || DEFAULT_SPOOL_G);
    if (rounded === DEFAULT_SPOOL_G) return all.get(simpleKey(manufacturer)) || null;
    return spoolWeightBySize.get(`${simpleKey(manufacturer)}|${rounded}`) || null;
  };
  /**
   * State of the local copy.
   * @returns {{ count: number, at: string|null, error: string|null }} number of varieties, load time, last error
   */
  function info() {
    let at = null;
    try { at = fs.statSync(file).mtime.toISOString(); } catch { /* never */ }
    return { count: load().length, at, error };
  }

  // ---------- Color code from the database (supplement to the manufacturer tables in color-tables.js) ----------
  // Manufacturer compared in simplified form, with common short forms (Prusa → Prusament, Bambu → Bambu Lab …)
  const MAKER_ALIAS = {
    prusa: 'prusament', bambu: 'bambulab', qidi: 'qiditech', elegoo: 'elegoo', esun: 'esun', anycubic: 'anycubic', creality: 'creality',
    jayo: 'jayo', sunlu: 'sunlu',
  };
  /**
   * Comparison key of a manufacturer including short forms.
   * @param {unknown} s manufacturer
   * @returns {string}
   */
  const makerKey = (s) => { const k = simpleKey(s); return MAKER_ALIAS[k] || k; };
  /**
   * Material family (PETG, ABS, ASA, PLA, TPU, PCTG), otherwise the simplified material name.
   * @param {unknown} m Material
   * @returns {string} family
   */
  const materialFamily = (m) => {
    const s = String(m || '').toUpperCase();
    return MATERIAL_FAMILIES.find((family) => s.includes(family)) || simpleKey(s);
  };
  /**
   * Simplify a color name (umlauts, without brackets and special characters).
   * @param {unknown} s color name
   * @returns {string}
   */
  const colorKey = (s) => withoutBrackets(deUmlaut(s).normalize('NFKD').replace(/[™®]/g, ''), ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  /**
   * Comparison forms of a color name: "Matt Schwarz" → ["matt schwarz", "matte black", "black matte" …].
   * @param {string} color color name
   * @returns {string[]} spellings
   */
  function colorKeys(color) {
    const base = colorKey(color);
    const out = new Set([base]);
    const words = base.split(' ').filter(Boolean);
    const translations = words.map((w) => [w, ...(DE_COLOR_WORDS[w] || [])]);
    // all combinations (at most 3 words, otherwise only the original)
    if (words.length && words.length <= MAX_COMBO_WORDS) {
      let combos = [[]];
      for (const alts of translations) combos = combos.flatMap((c) => alts.map((a) => [...c, a]));
      for (const c of combos.slice(0, MAX_COMBOS)) { out.add(c.join(' ')); out.add([...c].reverse().join(' ')); }
    }
    return [...out].filter(Boolean);
  }
  /**
   * Most common color code of a hit list.
   * @param {FilamentEntry[]} rows hits
   * @returns {string|null} color code or null for an empty list
   */
  const mostFrequentHex = (rows) => {
    if (!rows.length) return null;
    const counts = new Map();
    for (const f of rows) counts.set(f.hex, (counts.get(f.hex) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0][0];
  };
  /**
   * Color code for manufacturer + material + color; with several hits the most common value.
   * @param {string} manufacturer manufacturer
   * @param {string} material Material
   * @param {string} color color name
   * @returns {string|null} color code or null
   */
  function hexFor(manufacturer, material, color) {
    const entries = load();
    if (manufacturer && color) want();
    if (!entries.length || !manufacturer || !color) return null;
    const maker = makerKey(manufacturer), family = materialFamily(material);
    const rows = entries.filter((f) => f.hex && makerKey(f.m) === maker && (!family || materialFamily(f.mat) === family));
    if (!rows.length) return null;
    const keys = colorKeys(color);
    // 1. name exactly equal, 2. equal without general prefixes ("Basic Black", "PolyLite Black", "(RFID) Black").
    // Better no color code than a wrong one: the German word for gray does not match "Light Grey", the German word for black not "Galaxy Black".
    return mostFrequentHex(rows.filter((f) => keys.includes(colorKey(f.n))))
      || mostFrequentHex(rows.filter((f) => keys.includes(coreName(f.n))));
  }
  const GENERIC = new Set(['basic', 'basics', 'plus', 'pro', 'standard', 'classic', 'original', 'premium', 'essential', 'solid', 'refill', 'rfid', 'nfc', 'the', 'filament',
    'pla', 'petg', 'abs', 'asa', 'tpu', 'polylite', 'polyterra', 'panchroma', 'hyper', 'rapid', 'hs', 'high', 'speed', 'v2', 'new', 'spool', 'cardboard', 'eco',
    'prusa', 'prusament', 'cr', 'easy', 'esun', 'elegoo', 'creality', 'sunlu', 'bambu']);
  /**
   * Color name without general words (series, material, manufacturer).
   * @param {unknown} n Name
   * @returns {string} Core
   */
  const coreName = (n) => colorKey(n).split(' ').filter((w) => w && !GENERIC.has(w)).join(' ');
  /**
   * Color names of a manufacturer (for suggestions in the color field).
   * @param {string} manufacturer manufacturer
   * @param {string} material material (empty = all)
   * @returns {{ name: string, hex: string }[]} color names with color code
   */
  function colorNames(manufacturer, material) {
    const entries = load();
    if (manufacturer) want();
    if (!entries.length || !manufacturer) return [];
    const maker = makerKey(manufacturer), family = materialFamily(material);
    const seen = new Map();
    /** Does the entry fit manufacturer and material family? @param {FilamentEntry} f @returns {boolean} */
    const matches = (f) => f.hex && makerKey(f.m) === maker && (!family || materialFamily(f.mat) === family);
    for (const f of entries) {
      if (!matches(f)) continue;
      const name = String(f.n || '').replace(/[™®]/g, '').trim();
      if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), { name, hex: f.hex });
    }
    return [...seen.values()].slice(0, MAX_COLOR_NAMES);
  }
  /**
   * Varieties with the nearest color code within a material family (for the suggestion in guest wishes).
   * @param {string} material material of the wish (empty = all)
   * @param {string} hex wanted color #rrggbb
   * @param {number} [count] at most this many (once per manufacturer + name)
   * @returns {{ maker: string, name: string, material: string, hex: string, distance: number }[]}
   */
  function nearestColors(material, hex, count = 3) {
    const target = rgbOut(hex), family = materialFamily(material);
    if (!target) return [];
    want();
    const seen = new Set(), out = [];
    const candidates = load().filter((f) => f.hex && rgbOut(f.hex) && (!family || materialFamily(f.mat) === family))
      .map((f) => ({ f, distance: colorDistancePerceived(target, rgbOut(f.hex)) })).sort((a, b) => a.distance - b.distance);
    for (const { f, distance: gap } of candidates) {
      const key = `${makerKey(f.m)}|${String(f.n).toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ maker: f.m, name: String(f.n || '').replace(/[™®]/g, '').trim(), material: f.mat, hex: f.hex, distance: Math.round(gap) });
      if (out.length >= count) break;
    }
    return out;
  }
  return { search, refresh, maybeRefresh, spoolWeight, info, hexFor, colorNames, nearestColors };
}
