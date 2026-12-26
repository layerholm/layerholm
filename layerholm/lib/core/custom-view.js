// Own view per user account: start page (feature „home_page“) and bottom bar (feature „bottom_bar“, rules in lib/core/toolbar.js).
//   GET/PUT comfort/startpage    → start page of the signed-in user (admin: ?all=1 reads all, user_id sets other users')
//   GET/PUT comfort/tabbar       → own bottom bar of the signed-in user
// Both are stored in settings as JSON „user ID → choice“, so the choice applies on all devices of the account.
import { STRIP_SETTING, stripOutput, stripCheck } from './toolbar.js';
import { requireObjectBody } from '../http/routes-helper.js';
import { settingSet } from './setting-save.js';
import { routeNew, routeFromRequest } from './route-names.js';

const START_PAGES_SETTING = 'start_pages';
const CHART_TYPES_SETTING = 'chart_types';
/** Chart types a user can choose (public/charts.js draws them) */
const CHART_KINDS = ['bar', 'line', 'area', 'pie'];
const CHART_ID = /^[a-z][a-z0-9_]{1,30}$/;
// Page names are routes in lower case, words joined by a hyphen (stock, printer, order-mail, tablet …); the old German names are read too
const PAGE_NAME = /^(?=.{2,30}$)[a-z]+(?:-[a-z]+)*$/;

/**
 * Is the signed-in user an admin?
 * @param {any} req request
 * @returns {boolean}
 */
const isAdmin = (req) => !!(req.me && req.me.role === 'admin');

/**
 * Start page and bar per user.
 * @param {{ db: import('./types.js').Db, HttpError: import('./types.js').HttpErrorClass, send: import('./types.js').SendFn,
 *   readBody: import('./types.js').ReadBodyFn, featOn: (key: string) => boolean }} deps
 * @returns {{ handleStartPage: (req: any, res: any, method: string, url: URL) => Promise<boolean>,
 *   handleTabBar: (req: any, res: any, method: string) => Promise<boolean>, handleChartTypes: (req: any, res: any, method: string) => Promise<boolean> }}
 */
export function createOwnView({ db, HttpError, send, readBody, featOn }) {
  /**
   * Read a JSON setting; broken content counts as „nothing chosen“ (everyone gets the default again).
   * @param {string} key setting key
   * @returns {Record<string, any>}
   */
  function readSettingMap(key) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    try { return row ? JSON.parse(row.value) || {} : {}; } catch { return {}; }
  }

  // ---------- Start page ----------
  /**
   * Whom is it saved for? Admins may set the start page of another account (e.g. workshop account → workshop tablet).
   * @param {any} req request
   * @param {any} body body with optional user_id
   * @param {string} ownId own user ID
   * @returns {string} user ID
   */
  function startPageTarget(req, body, ownId) {
    if (body.user_id == null || String(body.user_id) === ownId) return ownId;
    if (!isAdmin(req)) throw new HttpError(403, 'Nur Admins legen die Startseite anderer Konten fest');
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(Number(body.user_id))) throw new HttpError(404, 'Konto nicht gefunden');
    return String(Number(body.user_id));
  }

  /**
   * PUT comfort/startpage { page, user_id? }. An empty page = delete own choice.
   * @param {any} req request
   * @param {any} res response
   * @param {string} ownId own user ID
   * @returns {Promise<void>}
   */
  async function saveStartPage(req, res, ownId) {
    // API keys do not belong to a real user, so they must not set a start page
    if (req.me && req.me.api) throw new HttpError(403, 'Nur für angemeldete Benutzer');
    const body = requireObjectBody(await readBody(req), HttpError);
    // read only AFTER the body is read: two accounts saving at the same time would otherwise overwrite each other
    const map = readSettingMap(START_PAGES_SETTING);
    const sent = String(body.page || '').trim();
    if (sent && !PAGE_NAME.test(sent)) throw new HttpError(400, 'Unbekannte Seite');
    const page = sent ? routeFromRequest(sent, 'comfort/startpage') : '';
    const target = startPageTarget(req, body, ownId);
    if (page) map[target] = page; else delete map[target];
    settingSet(db, START_PAGES_SETTING, map);
    send(res, 200, { page });
  }

  /**
   * GET/PUT comfort/startpage.
   * @param {any} req request
   * @param {any} res response
   * @param {string} method HTTP method
   * @param {URL} url address (?alle=1 for the admin overview)
   * @returns {Promise<boolean>} true if answered
   */
  async function handleStartPage(req, res, method, url) {
    const ownId = req.me ? String(req.me.id) : '0';
    const map = readSettingMap(START_PAGES_SETTING);
    // Default without own choice: the account „Werkstatt“ starts in the workshop tablet (if the feature is on)
    const fallback = req.me && req.me.role === 'workshop' && featOn('tablet') ? 'tablet' : '';
    // Admin: read all start pages (for the user list)
    if (method === 'GET' && url.searchParams.get('all') === '1') {
      if (!isAdmin(req)) throw new HttpError(403, 'Nur für Admins');
      send(res, 200, Object.fromEntries(Object.entries(map).map(([id, page]) => [id, typeof page === 'string' ? routeNew(page) : page])));
      return true;
    }
    if (method === 'GET') { send(res, 200, { page: featOn('home_page') ? routeNew(String(map[ownId] || fallback)) : '' }); return true; }
    if (method === 'PUT') { await saveStartPage(req, res, ownId); return true; }
    return false;
  }

  // ---------- Bottom bar ----------
  /**
   * Check and save the own bar (empty = restore default).
   * @param {any} req request
   * @param {any} res response
   * @param {string} ownId own user ID
   * @param {string} role own role
   * @returns {Promise<void>}
   */
  async function saveTabBar(req, res, ownId, role) {
    if (!featOn('bottom_bar')) throw new HttpError(403, 'Eigene Leiste ist unter Einstellungen › Funktionen abgeschaltet');
    // Keys (even with read access) must not set a bar: it belongs to a real user (also auth.js API_NEVER)
    if (req.me.api) throw new HttpError(403, 'Nur für angemeldete Benutzer');
    const body = requireObjectBody(await readBody(req), HttpError);
    const checked = stripCheck(body.tabs, role, featOn);
    if (checked.error) throw new HttpError(400, checked.error);
    // read only AFTER the body is read: two accounts saving at the same time would otherwise overwrite each other
    // (both would have read the old state while their body was still in transit)
    const map = readSettingMap(STRIP_SETTING);
    if (checked.tabs.length) map[ownId] = checked.tabs; else delete map[ownId];
    settingSet(db, STRIP_SETTING, map);
    send(res, 200, { tabs: checked.tabs.length ? checked.tabs : null, on: true });
  }

  /**
   * GET/PUT comfort/tabbar, own account only: reading or setting other accounts is deliberately not possible
   * (everyone sets their own bar).
   * @param {any} req request
   * @param {any} res response
   * @param {string} method HTTP method
   * @returns {Promise<boolean>} true if answered
   */
  async function handleTabBar(req, res, method) {
    if (!req.me) throw new HttpError(401, 'Bitte anmelden');
    const ownId = String(req.me.id), role = req.me.role;
    if (method === 'GET') { send(res, 200, { tabs: stripOutput(readSettingMap(STRIP_SETTING)[ownId], role, featOn), on: featOn('bottom_bar') }); return true; }
    if (method === 'PUT') { await saveTabBar(req, res, ownId, role); return true; }
    return false;
  }

  // ---------- Diagrammart ----------
  /**
   * GET/PUT comfort/charttypes: chosen chart type per chart for the own account. GET → { types: { <chart>: <type> } };
   * PUT { chart, type } saves one choice (type '' removes it). The page decides which types fit a chart.
   * @param {any} req request
   * @param {any} res response
   * @param {string} method HTTP method
   * @returns {Promise<boolean>} true if answered
   */
  async function handleChartTypes(req, res, method) {
    if (!req.me) throw new HttpError(401, 'Bitte anmelden');
    const ownId = String(req.me.id);
    if (method === 'GET') { send(res, 200, { types: req.me.api ? {} : readSettingMap(CHART_TYPES_SETTING)[ownId] || {} }); return true; }
    if (method !== 'PUT') return false;
    if (req.me.api) throw new HttpError(403, 'Nur für angemeldete Benutzer');
    const body = requireObjectBody(await readBody(req), HttpError);
    const chart = String(body.chart || ''), type = String(body.type || '');
    if (!CHART_ID.test(chart) || (type && !CHART_KINDS.includes(type))) throw new HttpError(400, 'Unbekanntes Diagramm oder Diagrammart');
    const map = readSettingMap(CHART_TYPES_SETTING); // read after the body: two users saving at once must not overwrite each other
    const own = (map[ownId] && typeof map[ownId] === 'object') ? map[ownId] : {};
    if (type) own[chart] = type; else delete own[chart];
    map[ownId] = own;
    settingSet(db, CHART_TYPES_SETTING, map);
    send(res, 200, { types: own });
    return true;
  }

  return { handleStartPage, handleTabBar, handleChartTypes };
}
