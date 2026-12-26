// Routes for filament data: manufacturer color tables, HueForge (TD values) and search in the filament database.
//   GET  /api/color-table?m=&mat=[&color=]    { hex, td, colors } (feature "color_charts" off: empty answer)
//   GET  /api/hueforge/info · /api/hueforge/export(.json)[?all=1]   POST /api/hueforge/import   (feature "hueforge" off: 404)
//   GET  /api/filamentdb?q=                   own Bambu Studio profiles first, then the free database
// Core part createFilamentDataRoutes (lib/core/core.js); filamentDb and profiles from the core, data from lib/inventory/color-tables.js and lib/profiles/hueforge.js.
import { hexFor, tdFor, colorsFor } from '../inventory/color-tables.js';
import { hueforgeExport, hueforgeImport } from '../profiles/hueforge.js';
import { readRawLimited, sendBuffer, MB } from './routes-helper.js';

/** longest search term or manufacturer, material and color name from the address (characters) */
const MAX_QUERY_CHARS = 100;
/** largest HueForge file on import */
const HUEFORGE_MAX_BYTES = 10 * MB;

/**
 * What createFilamentDataRoutes registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreFilamentDataRoutes
 * @property {({ res, url, method }: ApiRoute) => boolean} colorTableRoute
 * @property {({ req, res, url, method, action }: ApiRoute) => Promise<boolean>} hueforgeRoutes
 * @property {({ res, url, method }: ApiRoute) => Promise<boolean>} filamentDbRoute
 */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * API routes for color tables, HueForge and the filament database.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createFilamentDataRoutes(core) {
  const { HttpError, db, today, reply, profiles, filamentDb, functionAn } = core;

  // Manufacturer color tables: ?m=manufacturer&mat=material[&color=color] -> { hex, td, colors }
  /** Route: manufacturer color tables. @param {ApiRoute} route @returns {boolean} */
  function colorTableRoute({ res, url, method }) {
    if (method !== 'GET') return false;
    if (!functionAn('color_charts')) return reply(res, 200, { hex: null, colors: [] });
    /** Search parameter of the address, shortened to the maximum length. @param {string} key @returns {string} */
    const param = (key) => String(url.searchParams.get(key) || '').slice(0, MAX_QUERY_CHARS);
    const maker = param('m'), material = param('mat'), color = param('color');
    // manufacturer table first, otherwise the free filament database
    const own = colorsFor(maker, material);
    const hex = color ? hexFor(maker, material, color) || filamentDb.hexFor(maker, material, color) : null;
    return reply(res, 200, { hex, td: color ? tdFor(maker, material, color) : null, colors: own.length ? own : filamentDb.colorNames(maker, material) });
  }
  // HueForge: GET hueforge/export(.json)[?all=1] -> library; GET hueforge/info -> counts; POST hueforge/import (JSON) -> take over TD values
  /** Routes for HueForge (TD values, export). @param {ApiRoute} route @returns {Promise<boolean>} */
  async function hueforgeRoutes({ req, res, url, method, action }) {
    if (!functionAn('hueforge')) throw new HttpError(404, 'HueForge ist unter Einstellungen › Funktionen abgeschaltet');
    const all = url.searchParams.get('all') === '1';
    if (method === 'GET' && action === 'info') {
      const hfExport = hueforgeExport(db, { all });
      return reply(res, 200, { count: hfExport.count, noTd: hfExport.noTd, noHex: hfExport.noHex });
    }
    if (method === 'GET' && /^export(\.json)?$/.test(action || '')) {
      const hfExport = hueforgeExport(db, { all });
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="layerholm-hueforge-${today()}.json"` };
      return sendBuffer(res, headers, JSON.stringify(hfExport.file, null, 2));
    }
    if (method !== 'POST' || action !== 'import') return false;
    const text = (await readRawLimited(req, HUEFORGE_MAX_BYTES, 'Datei zu groß (höchstens 10 MB)', HttpError)).toString('utf8');
    try { return reply(res, 200, hueforgeImport(db, text)); } catch (e) { throw new HttpError(400, e.message); }
  }
  // Search the filament database (when creating/editing a roll):
  // own Bambu Studio profiles first, then the free database
  /** Route: search in the filament database. @param {ApiRoute} route @returns {Promise<boolean>} */
  async function filamentDbRoute({ res, url, method }) {
    if (method !== 'GET') return false;
    const query = String(url.searchParams.get('q') || '').slice(0, MAX_QUERY_CHARS);
    const found = await filamentDb.search(query);
    return reply(res, 200, { ...found, items: [...profiles.search(query), ...found.items] });
  }

  Object.assign(core, /** @satisfies {CoreFilamentDataRoutes} */ ({ colorTableRoute, hueforgeRoutes, filamentDbRoute }));
}
