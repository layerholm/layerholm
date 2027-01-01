// Varieties in the core: save the profile (minimum stock, temperatures, TD, density, extra fields), rename a color everywhere,
// complete the profile from the filament database and assign carton barcodes to a variety.
//   GET/PUT /api/sorts · POST /api/sorts/rename · /api/sorts/fill   GET /api/codes[/<code>] · PUT /api/codes · DELETE /api/codes/<code>
// Core parts createVarietiesProfile (upsertSort) and createVarietiesRoutes (lib/core/core.js).
// Why not in lib/inventory/varieties.js: there the variety numbers live as an add-on module of the workbench (without the core) and the shared
// rules (varietyWhere, varietyKey), which the workbench, stock tools and this file also use.
import { readDefs, cleanExtra } from '../core/extra-fields.js';
import { varietyWhere, profileKey } from './varieties.js';
import { isStopped, moveStop, stoppedVarieties } from './order-stopped.js';
import { normCode, codeVariants } from '../util/barcode.js';
import { readBatchNumber } from '../labels/label-number.js';
import { checkText } from '../http/text-limits.js';
import { LEAD_MIN_DAYS, LEAD_MAX_DAYS } from './lead-times.js';
import { strictNumber } from '../core/input-values.js';
import { mustChange } from '../http/http-error.js';

/**
 * What createVarietiesProfile registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreVarietyProfile
 * @property {(body: JsonBody) => DbRow} upsertSort Save the profile of a variety (fields not sent keep their value).
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/** Number fields of a variety profile: [name, smallest, largest, decimals] @type {Record<string, [string, number, number, number]>} */
const NUMBERS = { min_stock: ['Mindestbestand', 0, Infinity, 0], lead_days: ['Lieferzeit (Tage)', LEAD_MIN_DAYS, LEAD_MAX_DAYS, 0],
  td: ['TD', 0, 100, 2], density: ['Dichte', 0.5, 3, 3] };

/** A number of the profile; empty stays empty, unreadable or outside the range is refused. @param {string} f @param {unknown} value @returns {number|null} */
function profileNumber(f, value) {
  const [label, min, max, decimals] = NUMBERS[f];
  const n = strictNumber(value, label, { min, max });
  return n === null ? null : Math.round(n * 10 ** decimals) / 10 ** decimals;
}

/** Value from the filament database worth taking over: not empty and, for numbers, readable and in range. @param {string} f @param {unknown} value */
function usableValue(f, value) {
  if (value == null || value === '') return false;
  if (!NUMBERS[f]) return true;
  const [, min, max] = NUMBERS[f], n = Number(String(value).replace(',', '.'));
  return n >= min && n <= max;
}

/**
 * Profile and minimum stock per variety.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createVarietiesProfile(core) {
  const { HttpError, db } = core;

  // ---------- Profile / minimum stock per variety ----------
  const SORT_FIELDS = ['min_stock', 'lead_days', 'nozzle_temp', 'bed_temp', 'plate', 'flow_ratio', 'k_value', 'studio_profile', 'notes', 'td', 'density', 'extra'];
  /**
   * Save the profile of a variety (fields not sent keep their value).
   * @param {JsonBody} body manufacturer, material, color and SORT_FIELDS
   * @returns {DbRow} variety afterwards
   */
  function upsertSort(body) {
    const key = profileKey(db, [String(body.manufacturer || '').trim(), String(body.material || '').trim(), String(body.color || '').trim()]);
    if (!key[0] || !key[1]) throw new HttpError(400, 'Hersteller und Material fehlen');
    // fields that are not sent (forms without TD/density, switched-off features) keep their value
    const old = db.prepare('SELECT * FROM sorts WHERE manufacturer = ? AND material = ? AND color = ?').get(...key) || {};
    body = { ...body };
    for (const f of SORT_FIELDS) if (!(f in body)) body[f] = old[f] ?? null;
    const vals = SORT_FIELDS.map((f) => {
      if (NUMBERS[f]) return profileNumber(f, body[f]);
      if (f === 'extra') { try { return cleanExtra(readDefs(db), 'sort', body[f]); } catch (e) { throw new HttpError(400, e.message); } }
      const v = body[f] === undefined || body[f] === null ? null : String(body[f]).trim();
      return v || null;
    });
    db.prepare(`INSERT INTO sorts (manufacturer, material, color, ${SORT_FIELDS.join(', ')}) VALUES (?, ?, ?, ${SORT_FIELDS.map(() => '?').join(', ')})
      ON CONFLICT(manufacturer, material, color) DO UPDATE SET ${SORT_FIELDS.map((f) => `${f} = excluded.${f}`).join(', ')}`).run(...key, ...vals);
    return db.prepare('SELECT * FROM sorts WHERE manufacturer = ? AND material = ? AND color = ?').get(...key);
  }

  Object.assign(core, /** @satisfies {CoreVarietyProfile} */ ({ upsertSort }));
}

/**
 * What createVarietiesRoutes registers in the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreVarietyRoutes
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} sortRoutes /api/sorts/…
 * @property {({ req, res, method, action }: ApiRoute) => Promise<boolean>} codeRoutes /api/codes/…
 */
/**
 * API routes for varieties (profile, rename color, complete) and carton barcodes.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createVarietiesRoutes(core) {
  const { db, HttpError, transaction, readBody, reply, upsertSort } = core;
  const { featOn } = core.late; // will only be created later: looked up at call time

  // ---------- Varieties and carton barcodes ----------
  // Rename a color (e.g. "Schokobraun" → "Kaffeebraun"): all spools, variety settings, remembered codes,
  // shopping/wish list entries with manufacturer + material + color. POST sorts/rename { manufacturer, material, color, new_color }
  const COLOR_RENAME_TABLES = ['spools', 'sorts', 'sort_codes', 'shopping', 'planned_prints'];
  /**
   * Rename a color in a table (tables without the columns: 0).
   * @param {string} table from COLOR_RENAME_TABLES
   * @param {string} manufacturer
   * @param {string} material
   * @param {string} from old color
   * @param {string} to new color
   * @returns {number|bigint} changed rows
   */
  function renameColorIn(table, manufacturer, material, from, to) {
    const cols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    if (!cols.has('manufacturer') || !cols.has('material') || !cols.has('color')) return 0;
    const where = varietyWhere();
    // profile: if the target color already exists, its entry stays (UPDATE OR IGNORE), the old one is dropped – not for a mere spelling change
    const changed = db.prepare(`UPDATE OR IGNORE ${table} SET color = ? WHERE ${where}`).run(to, manufacturer, material, from).changes;
    if (table === 'sorts' && from.toLowerCase() !== to.toLowerCase()) db.prepare(`DELETE FROM sorts WHERE ${where}`).run(manufacturer, material, from);
    return changed;
  }
  /**
   * Returns changed rows per table.
   * @param {JsonBody} body manufacturer, material, color, new_color
   * @returns {{ ok: boolean, changed: Record<string, number> }} changed rows per table
   */
  function renameSortColor(body) {
    const manufacturer = String(body.manufacturer || '').trim(), material = String(body.material || '').trim();
    const from = String(body.color ?? '').trim(), to = String(body.new_color ?? '').trim();
    if (!manufacturer || !material) throw new HttpError(400, 'Hersteller und Material fehlen');
    if (!to) throw new HttpError(400, 'Neuer Farbname fehlt');
    if (to === from) return { ok: true, changed: {} };
    const changed = /** @type {Record<string, number>} */ ({});
    transaction(() => {
      for (const table of COLOR_RENAME_TABLES) {
        const n = renameColorIn(table, manufacturer, material, from, to);
        if (n) changed[table] = Number(n);
      }
      moveStop(db, { manufacturer, material, color: from }, { manufacturer, material, color: to });
    });
    return { ok: true, changed };
  }
  // only complete the profile (fill empty fields) – e.g. temperatures and density from the filament database
  /**
   * Returns filled fields.
   * @param {JsonBody} body manufacturer, material, color, nozzle_temp, bed_temp, density
   * @returns {{ filled: string[] }} filled fields
   */
  function fillSort(body) {
    const key = profileKey(db, [String(body.manufacturer || '').trim(), String(body.material || '').trim(), String(body.color || '').trim()]);
    const old = db.prepare('SELECT * FROM sorts WHERE manufacturer = ? AND material = ? AND color = ?').get(...key) || {};
    /** Is the value empty (null, undefined or '')? @param {any} v @returns {boolean} */
    const isEmpty = (v) => v == null || v === '';
    /** @type {Record<string, any>} */
    const add = {};
    for (const field of ['nozzle_temp', 'bed_temp', 'density']) if (usableValue(field, body[field]) && isEmpty(old[field])) add[field] = body[field];
    if (!Object.keys(add).length) return { filled: [] };
    upsertSort({ manufacturer: key[0], material: key[1], color: key[2], ...add });
    return { filled: Object.keys(add) };
  }
  /** All profiles; one nobody wants to buy again says so, the stock page then offers no rebuy. @returns {DbRow[]} */
  function sortList() {
    const stopped = stoppedVarieties(db);
    return db.prepare('SELECT * FROM sorts').all().map((so) => (isStopped(stopped, so) ? { ...so, stopped: true } : so));
  }
  /** /api/sorts/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function sortRoutes({ req, res, method, action }) {
    if (action === 'rename' && method === 'POST') return reply(res, 200, renameSortColor(await readBody(req)));
    if (action === 'fill' && method === 'POST') return reply(res, 200, fillSort(await readBody(req)));
    if (method === 'GET') return reply(res, 200, sortList());
    if (method === 'PUT') return reply(res, 200, upsertSort(await readBody(req)));
    return false;
  }
  // Carton barcode → variety: GET codes/4062345678901 → { code, sort | null }, PUT codes { code, manufacturer, material, color }
  // Normalize the code (normCode in lib/util/barcode.js): EAN/UPC uniformly as EAN-13, otherwise Code 128 (e.g. X002DI79YP)
  // or a typed number (e.g. filament Unger "C33/023") in capital letters
  /** Variety from a row. @param {DbRow} row @returns {{ manufacturer: string, material: string, color: string }} */
  const sortOf = (row) => ({ manufacturer: row.manufacturer, material: row.material, color: row.color });
  /**
   * Look up a carton barcode (unknown lot: same variety via the part before the slash).
   * @param {string} rawCode path part (URL-encoded)
   * @returns {{ code: string, sort: { manufacturer: string, material: string, color: string }|null, via?: string }}
   */
  function lookupCode(rawCode) {
    const code = normCode(decodeURIComponent(rawCode));
    // also the older spelling without a leading 0 (UPC-A): previously remembered codes should still be found
    const row = codeVariants(code).map((c) => db.prepare('SELECT * FROM sort_codes WHERE code = ?').get(c)).find(Boolean);
    if (row) return { code, sort: sortOf(row) };
    // unknown number "C33/031": another lot of the same variety? (part before the slash equal and unambiguous)
    if (!code.includes('/')) return { code, sort: null };
    const prefix = code.split('/')[0];
    const rows = db.prepare("SELECT * FROM sort_codes WHERE code LIKE ? ESCAPE '\\'").all(`${prefix.replace(/[%_\\]/g, '\\$&')}/%`);
    const sorts = new Set(rows.map((x) => `${x.manufacturer}|${x.material}|${x.color}`.toLowerCase()));
    if (rows.length && sorts.size === 1) return { code, sort: sortOf(rows[0]), via: rows[0].code };
    return { code, sort: null };
  }
  /**
   * Assign a barcode to a variety.
   * @param {JsonBody} body code, manufacturer, material, color
   * @returns {{ code: string, sort: { manufacturer: string, material: string, color: string } }}
   */
  function saveCode(body) {
    const code = normCode(body.code);
    if (!/^\d{8,14}$/.test(code) && !/^[A-Z0-9][A-Z0-9/-]{2,23}$/.test(code)) throw new HttpError(400, 'Code ungültig');
    const manufacturer = checkText(body.manufacturer, 'manufacturer'), material = checkText(body.material, 'material'), color = checkText(body.color, 'color');
    if (!manufacturer || !material) throw new HttpError(400, 'Hersteller und Material fehlen');
    db.prepare(`INSERT INTO sort_codes (code, manufacturer, material, color) VALUES (?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET manufacturer = excluded.manufacturer, material = excluded.material, color = excluded.color`).run(code, manufacturer, material, color);
    return { code, sort: { manufacturer, material, color } };
  }
  /** /api/codes/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function codeRoutes({ req, res, method, action }) {
    // all remembered codes, newest first (for checking and deleting wrong assignments)
    if (!action && method === 'GET') return reply(res, 200,
      db.prepare('SELECT code, manufacturer, material, color, created_at FROM sort_codes ORDER BY created_at DESC, rowid DESC').all());
    if (action === 'ocr' && method === 'POST') return reply(res, 200, await readBatchNumber({ HttpError, featOn }, await readBody(req)));
    if (action && method === 'GET') return reply(res, 200, lookupCode(action));
    if (!action && method === 'PUT') return reply(res, 200, saveCode(await readBody(req)));
    if (!action || method !== 'DELETE') return false;
    const drop = db.prepare('DELETE FROM sort_codes WHERE code = ?');
    const removed = codeVariants(normCode(decodeURIComponent(action))).reduce((n, c) => n + Number(drop.run(c).changes), 0);
    mustChange({ changes: removed }, 'Code nicht gefunden');
    return reply(res, 200, { ok: true });
  }

  Object.assign(core, /** @satisfies {CoreVarietyRoutes} */ ({ sortRoutes, codeRoutes }));
}
