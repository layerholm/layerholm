// Dashboard page (feature "overview", route #glance, can be chosen as start page): tiles with the most important facts from what the app already holds.
//   GET glance         → { available: string[], layout: { order, hidden }, tiles: { <id>: data } }   (only tiles this user may see)
//   PUT glance/layout  → { order: string[], hidden: string[] }   own tile order and choice, saved per user (setting "glance_layout"); { reset: true } forgets it
// A tile shows up only when its feature is on and the user's role may read the area of the matching page (same rule as that page, lib/auth/auth.js).
import { allowed } from '../auth/auth.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { settingSet } from './setting-save.js';
import { createTileLoaders } from './glance-tiles.js';
import { cutText } from '../../shared/cut-text.js';

const LAYOUT_SETTING = 'glance_layout';

/**
 * Tiles in their default order. feats: at least one must be on ([] = always); also: must be on too; area: first part of the API path of the page that shows the same data.
 * @type {Array<{ id: string, feats: string[], also?: string[], area: string, method?: string }>}
 */
export const GLANCE_TILES = [
  { id: 'printers', feats: ['printing'], area: 'printer' },
  // POST: only for those who can settle something
  { id: 'waiting', feats: ['waiting_list'], area: 'waiting', method: 'POST' },
  { id: 'next_print', feats: ['next_print'], also: ['queue'], area: 'queue' },
  { id: 'low_spools', feats: [], area: 'spools' },
  { id: 'reorders', feats: ['shopping'], area: 'order' },
  { id: 'finished_low', feats: ['product_stock'], area: 'products' },
  { id: 'maintenance', feats: ['maintenance'], area: 'maintenance' },
  { id: 'wishes', feats: ['wishes'], area: 'wishes' },
  { id: 'appointments', feats: ['delivery_date'], also: ['projects'], area: 'projects' },
  { id: 'queue', feats: ['queue'], area: 'planned' },
  { id: 'stock_total', feats: [], area: 'spools' },
  { id: 'humidity', feats: ['humidity'], area: 'humidity' },
  { id: 'scale', feats: ['scale'], area: 'scale' },
  { id: 'last_print', feats: [], also: ['printing'], area: 'prints' },
  { id: 'what_costs', feats: ['what_costs'], area: 'what-costs', method: 'POST' },
];

/**
 * Dashboard.
 * @param {object} deps
 * @param {import('./types.js').Db} deps.db
 * @param {import('./types.js').HttpErrorClass} deps.HttpError
 * @param {Function} deps.send
 * @param {import('./types.js').ReadBodyFn} deps.readBody
 * @param {(k: string) => boolean} deps.featOn
 * @param {import('./glance-tiles.js').TileDeps} deps.sources data sources of the tiles (see glance-tiles.js)
 * @returns {{ handle: (req: any, res: any, parts: string[]) => Promise<boolean>, data: (me: any) => Record<string, any> }}
 */
export function createGlance({ db, HttpError, send, readBody, featOn, sources }) {
  const loaders = createTileLoaders({ ...sources, featOn });
  /** Saved layouts of all users. @returns {Record<string, { order?: string[], hidden?: string[] }>} */
  function savedLayouts() {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(LAYOUT_SETTING);
    try { return row ? JSON.parse(row.value) || {} : {}; } catch { return {}; }
  }
  /** Tiles this user may see (feature on, role may read the area). @param {any} me @returns {string[]} ids in default order */
  const availableFor = (me) => GLANCE_TILES.filter((t) => (!t.feats.length || t.feats.some(featOn)) && (t.also || []).every(featOn)
    && allowed(me, t.method || 'GET', [t.area])).map((t) => t.id);
  /**
   * Own order and choice, limited to the available tiles; new tiles come last. `own` = this account has saved a choice.
   * @param {any} me
   * @param {string[]} available
   * @returns {{ order: string[], hidden: string[], own: boolean }}
   */
  function layoutOf(me, available) {
    const saved = me && me.id != null ? savedLayouts()[String(me.id)] : null, own = saved || {};
    const order = [...new Set([...(Array.isArray(own.order) ? own.order : []).filter((id) => available.includes(id)), ...available])];
    return { order, hidden: (Array.isArray(own.hidden) ? own.hidden : []).filter((id) => available.includes(id)), own: !!saved };
  }
  /** Everything for the page; hidden tiles are not loaded. @param {any} me @returns {Record<string, any>} */
  function data(me) {
    const available = availableFor(me), layout = layoutOf(me, available);
    const tiles = Object.fromEntries(layout.order.filter((id) => !layout.hidden.includes(id)).map((id) => [id, tileData(id, me)]));
    return { available, layout, tiles };
  }
  /** Data of one tile; a failing source leaves the tile empty instead of breaking the page. @param {string} id @returns {any} */
  function tileData(id, me) {
    if (id === 'what_costs' || id === 'next_print') return {}; // the page fills these itself
    try { return loaders[id](me); } catch (e) { return { error: cutText(String(e && /** @type {Error} */ (e).message || e), 120) }; }
  }
  /** List of known tile ids from the body, without duplicates. @param {any} list @param {string[]} available @returns {string[]} */
  function idList(list, available) {
    if (!Array.isArray(list) || list.some((id) => typeof id !== 'string' || !available.includes(id))) throw new HttpError(400, 'Unbekannte Kachel');
    return [...new Set(list)];
  }
  /**
   * Tiles that are not available right now (module or right switched off) keep their place and their "hidden" mark,
   * otherwise they would come back shown and last when switched on again.
   * @param {{ order?: unknown, hidden?: unknown }|undefined} old saved layout
   * @param {{ order: string[], hidden: string[] }} next layout of the available tiles
   * @param {string[]} available
   * @returns {{ order: string[], hidden: string[] }}
   */
  function keepUnavailable(old, next, available) {
    /** Entries of a stored list. @param {unknown} list @returns {string[]} */
    const stored = (list) => (Array.isArray(list) ? list : []);
    const order = [...next.order];
    stored(old && old.order).forEach((id, i) => { if (!available.includes(id)) order.splice(i, 0, id); });
    return { order, hidden: [...next.hidden, ...stored(old && old.hidden).filter((id) => !available.includes(id))] };
  }
  /** Back to the standard order: nothing saved for this account any more. @param {any} req @param {any} res @returns {void} */
  function forgetLayout(req, res) {
    const all = savedLayouts();
    delete all[String(req.me.id)];
    settingSet(db, LAYOUT_SETTING, all);
    send(res, 200, layoutOf(req.me, availableFor(req.me)));
  }
  /** PUT glance/layout. @param {any} req @param {any} res @returns {Promise<void>} */
  async function saveLayout(req, res) {
    if (!req.me || req.me.api || req.me.id == null) throw new HttpError(403, 'Nur für angemeldete Benutzer');
    const body = requireObjectBody(await readBody(req), HttpError);
    if (body.reset === true) return forgetLayout(req, res);
    const available = availableFor(req.me);
    const layout = { order: idList(body.order ?? available, available), hidden: idList(body.hidden ?? [], available) };
    const all = savedLayouts(); // read after the body: two users saving at once must not overwrite each other
    all[String(req.me.id)] = keepUnavailable(all[String(req.me.id)], layout, available);
    settingSet(db, LAYOUT_SETTING, all);
    send(res, 200, layoutOf(req.me, available));
  }
  /** Routes GET glance and PUT glance/layout. @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function handle(req, res, parts) {
    if (req.method === 'GET' && !parts[1]) { send(res, 200, data(req.me)); return true; }
    if (req.method === 'PUT' && parts[1] === 'layout' && !parts[2]) { await saveLayout(req, res); return true; }
    return false;
  }
  return { handle, data };
}
