// Request chain: how every HTTP request runs through the checks and where it ends up. Entry point: createApiChain({ … }) for everything under /api/
// (CSRF → sign-in → roles → feature lock → stock workshop → handleApi) and createRequestHandler({ … }) for the entry (handleRequest).
// Created in server.js after all modules exist. The security checks at the entry come from lib/http/request-security.js,
// the body limits from lib/http/body-limits.js. The order is security-relevant – do not change it.
import { auditArea, auditText } from './audit-words.js';
import { send, sendRequestError } from './http-answer.js';
import { redirectQrCode } from './public-pages.js';
import { bodyIdle } from './body-limits.js';
import { API_PREFIX, apiParts, normalizePath, setSecurityHeaders } from './request-security.js';
import { HttpError } from './http-error.js';
import { aliasRewriter, aliasCountUse } from './api-aliases.js';
import { fieldAliasBegin } from './field-aliases.js';
import { TABLES } from '../db/tables.js';
import { checkFunctionAn } from '../core/feature-lock.js';
import { isDevicesWay } from '../util/device-routes.js';

/** @typedef {import('../core/types.js').AppRequest} AppRequest request */
/** @typedef {import('../core/types.js').AppUser} AppUser signed-in user or API key */
/** @typedef {import('./http-answer.js').AppResponse} AppResponse response */
/** @typedef {keyof typeof TABLES} TableName one of the tables from TABLES */
/** @typedef {import('../core/core.js').CoreApi} Core core */
/** @typedef {ReturnType<typeof import('../auth/auth.js').createAuth>} Auth sign-in */
/** @typedef {(req: AppRequest, res: AppResponse, parts: string[], ...rest: any[]) => any} PartsHandler route with path parts; true/Promise<true> = answered */

/**
 * @typedef {object} ApiChainDeps What the request chain needs from the modules
 * @property {Core} core core (stock workshop, interface, metrics, event log)
 * @property {Auth} auth sign-in
 * @property {Record<string, any>} ai AI (order mail, receipt)
 * @property {{ handle: (req: AppRequest, res: AppResponse, parts: string[], url: URL, me: AppUser|null) => Promise<boolean> }} migration migration
 * @property {Record<string, any>} demo sample data
 * @property {ReturnType<typeof import('../auth/assistants.js').createAssistants>} assistants sign-in for AI assistants
 * @property {Record<string, any>} gatewayRebuild rebuild of the guest gateway
 * @property {Record<string, any>} gatewayGuests guests of the guest gateway
 * @property {Record<string, any>} gatewayPickup pickup of the guest gateway
 * @property {Record<string, any>} gatewayCatalog catalog of the guest gateway
 * @property {() => ({ ui: Record<string, any>|null }|null)} uiSetting the "ui" setting (feature switches)
 * @property {(req: AppRequest, res: AppResponse, parts: string[]) => boolean} handleTrash trash
 * @property {(req: AppRequest, res: AppResponse) => any} handleSpoolBulk bulk change of the spools
 * @property {(req: AppRequest, res: AppResponse) => any} handleSpoolUndo step back of spool changes
 * @property {(req: AppRequest, res: AppResponse) => any} handleLocationOrder own order of the storage locations
 * @property {(resource: string, method: string|undefined, id: number|null) => void} rejectBlockedDeletes blocked delete routes
 * @property {(req: AppRequest, res: AppResponse, parts: string[], url: URL, id: number) => Promise<boolean>} handleShopGroup shop groups
 * @property {(req: AppRequest, res: AppResponse, table: TableName, id: number|null, url: URL) => Promise<boolean>} handleTable generic CRUD
 * @property {(req: AppRequest, res: AppResponse, resource: string, id: number|null, parts: string[], url: URL) => Promise<boolean>} handlePurchaseRoutes goods receipt
 * @property {(req: AppRequest, res: AppResponse, id: number|null) => Promise<boolean>} handleIncoming incoming deliveries
 * @property {(res: AppResponse, resource: string, method: string|undefined, url: URL) => boolean} handleInfoRoutes info routes
 */

// Protection against requests from foreign pages (CSRF): the browser says via Sec-Fetch-Site/Origin where a request comes from.
// Foreign pages (also other subdomains, e.g. *.ddnss.de) must not trigger anything – not even GETs that create something
// (assign lid numbers …). Without these headers (old browsers, curl) only the SameSite=Lax cookie protection remains.
/**
 * Returns true if the request comes from a foreign page.
 * @param {AppRequest} req request
 * @returns {boolean} true if the request comes from a foreign page
 */
function isForeignSiteRequest(req) {
  const fetchSite = String(req.headers['sec-fetch-site'] || '');
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') return true;
  const origin = req.headers.origin;
  if (origin === undefined || req.method === 'GET' || req.method === 'HEAD') return false;
  try { return new URL(origin).host !== req.headers.host; } catch { return true; /* unreadable Origin = foreign */ }
}

/**
 * Message why the request is not allowed for this role.
 * @param {AppUser} me signed-in user
 * @returns {string}
 */
function forbiddenMessage(me) {
  if (me.areas) return 'Dafür hat dieses Konto keine Berechtigung';
  if (me.role === 'view') return 'Nur ansehen. Dieses Konto darf nichts ändern';
  return 'Nur für Admins';
}

/**
 * Log: who changed what (only kind and target, no contents) – recorded when the response was successful.
 * @param {Core} core core (event log)
 * @param {AppRequest} req request
 * @param {AppResponse} res response
 * @param {string[]} parts path parts after /api/
 * @param {AppUser|null} me signed-in user
 * @returns {void}
 */
function auditChanges(core, req, res, parts, me) {
  if (!me || ['GET', 'HEAD'].includes(String(req.method)) || parts[0] === 'auth') return;
  if (parts[0] === 'oauth') return; // connecting and disconnecting write their own line, with the name
  if (parts[0] === 'invoices' && parts[1] === 'preview') return; // a preview changes nothing
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    core.logEvent('change', auditArea(parts[0]), auditText(String(req.method), parts), me.name);
  });
}

// ---------- API chain: every request to /api/ ----------
// Before, in handleRequest: access from outside → host name (rebinding) → keyed routes (/api/v1 …) →
// APP_PASSWORD → public pages (/api/public/…). After that in handleApiRequest, in this order (security-relevant –
// do not change):
//   1. foreign page (CSRF via Sec-Fetch-Site/Origin) → 403
//   2. sign-in: session or API key; API key never on /api/auth (except state) → 403; note changes for the log;
//      /api/auth/* and /api/migration (data package) check themselves and also work without sign-in; otherwise without sign-in → 401
//   3. role permissions (auth.allowed) → 403
//   4. areas with their own check, before the feature lock: demo, gateway (permissions are in the handler), metrics, interface
//   5. feature lock: area of a switched-off feature → 404 (lockSwitchedOff)
//   6. stock workshop (core.stockWorkshop: wishes, calib, planned, parts, humidity, labels, sort-card)
//   7. core (handleApi): AI → core.handle (lib/http/routes-table.js) → trash, bulk change, shop groups → tables (CRUD)
//      → goods receipt → incoming deliveries → info routes → otherwise 404
// Special routes: devices with their own key (scale, chip reader; only the routes in lib/util/device-routes.js, key checked in handleRequest)
// do not sign in – for them only 5. and 7., without the stock workshop. Internal calls (internalApi, lib/http/internal-api.js: sample data,
// MCP) come without a network: internalReject = 3. with the caller's permissions (and never /api/demo), then distributeToRights = 5.–7.
// The feature lock thus runs exactly once on every route before stock workshop or core (earlier additionally twice in handleApi).

/**
 * Create the core interface (step 7): AI, core, trash, tables, goods receipt, incoming deliveries, info routes.
 * @param {ApiChainDeps} deps
 * @returns {(req: AppRequest, res: AppResponse, parts: string[], url: URL) => Promise<void>} handleApi
 */
function createHandleApi(deps) {
  const { core, ai, handleTrash, handleSpoolBulk, handleSpoolUndo, rejectBlockedDeletes, handleShopGroup, handleTable, handlePurchaseRoutes, handleIncoming,
    handleInfoRoutes, handleLocationOrder } = deps;
  /**
   * Core interface /api/… (stock, goods receipt, incoming deliveries, trash …), after the AI and core modules (step 7.).
   * Sign-in, permissions and feature lock have already been checked here.
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {string[]} parts path parts after /api/
   * @param {URL} url address
   * @returns {Promise<void>}
   * @throws {HttpError} 400 for an invalid ID, 404 for an unknown request
   */
  return async function handleApi(req, res, parts, url) {
    if (await ai.handle(req, res, parts)) return;
    if (await core.handle(req, res, parts, url)) return;
    const [resource, idStr] = parts;
    if (resource === 'trash' && handleTrash(req, res, parts)) return;
    if (resource === 'spools' && idStr === 'bulk' && req.method === 'POST' && !parts[2]) return handleSpoolBulk(req, res);
    if (resource === 'spools' && idStr === 'undo' && req.method === 'POST' && !parts[2]) return handleSpoolUndo(req, res);
    if (resource === 'locations' && idStr === 'order' && req.method === 'POST' && !parts[2]) return handleLocationOrder(req, res);
    const id = idStr ? Number(idStr) : null;
    if (idStr && !Number.isInteger(id)) throw new HttpError(400, 'Ungültige ID');
    rejectBlockedDeletes(resource, req.method, id);
    if (resource === 'shop_groups' && id && await handleShopGroup(req, res, parts, url, id)) return;
    // hasOwn instead of "in": otherwise inherited names such as "constructor" or "toString" would also count as a table
    if (Object.hasOwn(TABLES, resource) && await handleTable(req, res, /** @type {TableName} */ (resource), id, url)) return;
    if (await handlePurchaseRoutes(req, res, resource, id, parts, url)) return;
    if (resource === 'incoming' && await handleIncoming(req, res, id)) return;
    if (handleInfoRoutes(res, resource, req.method, url)) return;
    throw new HttpError(404, 'Unbekannte Anfrage');
  };
}

/**
 * Create the API chain (steps 1.–7.): requests from the network (handleApiRequest) and internal calls (internalReject, distributeToRights).
 * @param {ApiChainDeps} deps modules the chain needs
 * @returns {{ handleApiRequest: (req: AppRequest, res: AppResponse, url: URL, device: boolean) => Promise<any>,
 *   internalReject: (me: any, method: string, parts: string[]) => ({ status: number, body: { error: string } }|null),
 *   distributeToRights: (req: AppRequest, res: AppResponse, parts: string[], url: URL, me: any) => Promise<void> }}
 */
export function createApiChain(deps) {
  const { core, auth, migration, demo, assistants, gatewayRebuild, gatewayGuests, gatewayPickup, gatewayCatalog, uiSetting } = deps;
  const handleApi = createHandleApi(deps);

  /**
   * Block switched-off features on the server side too: API areas of a switched-off feature answer with 404
   * (table area → key in lib/core/feature-lock.js). Runs after the permission check (devices: after the device key).
   * @param {string[]} parts path parts after /api/
   * @param {string|undefined} method HTTP method
   * @returns {void}
   * @throws {HttpError} 404 if the feature of the area is off
   */
  function lockSwitchedOff(parts, method) {
    checkFunctionAn(uiSetting() || {}, parts, method, HttpError);
  }

  /**
   * Steps 5.–7. after sign-in and permissions – for requests from the network and internal calls: feature lock, stock workshop, core.
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {string[]} parts path parts after /api/
   * @param {URL} url address
   * @param {any} me signed-in user (or API key)
   * @returns {Promise<void>}
   * @throws {HttpError} 404 if the feature of the area is off or the request does not exist
   */
  async function distributeToRights(req, res, parts, url, me) {
    lockSwitchedOff(parts, req.method);
    if (await core.stockWorkshop.handle(req, res, parts, url, me)) return;
    await handleApi(req, res, parts, url);
  }

  /**
   * Internal call (internalApi): same role check as a request from the network (MCP tools run with the permissions
   * of the API key); /api/demo/… never internal – otherwise the import of the sample data could call itself.
   * @param {any} me signed-in user (or API key)
   * @param {string} method HTTP method
   * @param {string[]} parts path parts after /api/
   * @returns {{ status: number, body: { error: string } }|null} response if rejected, otherwise null
   */
  function internalReject(me, method, parts) {
    if (!me || !auth.allowed(me, method, parts)) return { status: 403, body: { error: 'Nicht erlaubt' } };
    if (parts[0] === 'demo') return { status: 404, body: { error: 'Unbekannte Anfrage' } };
    return null;
  }

  /**
   * Areas with their own check after the permissions (step 4.): sample data, assistants, guest gateway, metrics, interface.
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {string[]} parts path parts after /api/
   * @param {AppUser} me signed-in user
   * @param {URL} url address
   * @returns {Promise<boolean>} true if answered there
   */
  async function ownAreas(req, res, parts, me, url) {
    if (parts[0] === 'demo' && await demo.handle(req, res, parts, me)) return true;
    if (await assistants.api(req, res, parts, me, url)) return true;
    if (parts[0] === 'gateway' && await gatewayRebuild.handle(req, res, parts)) return true;
    if (parts[0] === 'gateway' && (await gatewayGuests.handle(req, res, parts, me)
      || await gatewayPickup.handle(req, res, parts) || await gatewayCatalog.handle(req, res, parts))) return true;
    if (parts[0] === 'metrics' && core.metrics.handleApi(req, res, parts, me)) return true;
    return parts[0] === 'interface' && await core.apiEntry.handle(req, res, parts, me);
  }

  /**
   * Everything under /api/ from the network: check origin, sign in, check permissions, then distribute (steps 1.–7. in the section header).
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {URL} url address
   * @param {boolean} device true = device (scale, chip reader) with its own key
   * @returns {Promise<*>} nothing usable
   */
  async function handleApiRequest(req, res, url, device) {
    const parts = apiParts(url.pathname);
    // Device: without sign-in, only feature lock and core (5., 7.)
    if (device) { aliasCountUse(req); lockSwitchedOff(parts, req.method); return await handleApi(req, res, parts, url); }
    if (isForeignSiteRequest(req)) return send(res, 403, { error: 'Anfrage von einer fremden Seite abgelehnt' });
    // Sign-in: /api/auth/* always works, everything else needs a session with a matching role
    // signed in via session – or via API key (the api_keys feature, lib/core/interface.js)
    const me = auth.userOf(req, res) || core.apiEntry.apiUser(req);
    req.me = me; // for modules that show less per role (e.g. library for guests without server paths)
    if (me) aliasCountUse(req); // old API names are counted only for a signed-in caller (s12d3-2)
    if (me && me.api && parts[0] === 'auth' && parts[1] !== 'state') return send(res, 403, { error: 'Mit einem API-Schlüssel geht das nicht' });
    auditChanges(core, req, res, parts, me);
    // any change may switch the assistant sign-in off or take an admin's right away: end what may no longer run
    if (me && req.method !== 'GET') res.on('finish', () => assistants.tidy());
    if (await auth.handle(req, res, parts, me)) return;
    if (parts[0] === 'migration' && await migration.handle(req, res, parts, url, me)) return;
    if (!me) return send(res, 401, { error: auth.userCount() ? 'Bitte anmelden' : 'Zuerst ein Admin-Konto anlegen', auth: true, setup: !auth.userCount() });
    if (!auth.allowed(me, req.method, parts)) return send(res, 403, { error: forbiddenMessage(me) });
    fieldAliasBegin(req, String(req.method), parts, url); // old query fields now, old body fields in readBody: after login and rights, so never past a check
    if (await ownAreas(req, res, parts, me, url)) return;
    return await distributeToRights(req, res, parts, url, me);
  }

  return { handleApiRequest, internalReject, distributeToRights };
}

// ---------- Entry: every request ----------
/**
 * @typedef {object} RequestHandlerDeps What the entry needs
 * @property {Core} core core (keyed routes, device key)
 * @property {ReturnType<typeof import('../auth/assistants.js').createAssistants>} assistants sign-in for AI assistants
 * @property {{ handle: (req: AppRequest, res: AppResponse) => Promise<any> }} mcp AI assistant interface
 * @property {ReturnType<typeof import('./request-security.js').createRequestSecurity>} security checks at the entry
 * @property {(req: AppRequest, res: AppResponse, url: URL, device: boolean) => Promise<any>} handleApiRequest API chain
 * @property {(req: AppRequest, res: AppResponse, url: URL) => Promise<boolean>} sendPublicPages public pages
 * @property {(res: AppResponse, url: URL) => boolean} sendLegalText license texts
 * @property {(req: AppRequest, res: AppResponse, pathname: string) => any} serveStatic app files
 */

const HTTP_OK = 200, HTTP_NOT_FOUND = 404;

/**
 * GET /health/update-ready: is a print running? Only for the update helper, otherwise 404.
 * @param {Core} core
 * @param {AppRequest} req
 * @param {AppResponse} res
 * @returns {void}
 */
function updateReadyReply(core, req, res) {
  const answer = core.updateHelper.ready(req.headers['x-layerholm-nonce']);
  if (answer) send(res, HTTP_OK, answer);
  else send(res, HTTP_NOT_FOUND, { error: 'Nicht gefunden' });
}

/**
 * Create the access points with their own key or signed link instead of sign-in (slicer download, Spoolman, Prometheus, MCP).
 * @param {Pick<RequestHandlerDeps, 'core' | 'mcp' | 'assistants'>} deps
 * @returns {(req: AppRequest, res: AppResponse, url: URL) => Promise<boolean>} handleKeyedRoutes
 */
function createKeyedRoutes({ core, mcp, assistants }) {
  /**
   * Access points with their own key or signed link instead of sign-in (slicer download, Spoolman, Prometheus, MCP).
   * Everything with await, so that an error there lands in the catch of handleRequest instead of as an unhandled rejection.
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @param {URL} url address
   * @returns {Promise<boolean>} true if the request was answered here
   */
  return async function handleKeyedRoutes(req, res, url) {
    // Health check (Docker HEALTHCHECK): without sign-in and without data – with APP_PASSWORD everything else answers
    // with 401, and the container would permanently count as "unhealthy"
    if (url.pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) { send(res, 200, { ok: true }); return true; }
    // The update helper asks before it stops the app (only with the number it has put into its root-owned folder)
    if (url.pathname === '/health/update-ready' && req.method === 'GET') { updateReadyReply(core, req, res); return true; }
    // Slicer fetches a file from the queue: signed, short-lived link instead of sign-in
    if (url.pathname.startsWith('/dl/') && req.method === 'GET') { core.queueDownload(req, res, url); return true; }
    // Spoolman-compatible interface (Klipper/Moonraker, OctoPrint, OrcaSlicer): own release instead of sign-in
    if ((url.pathname === '/api/v1' || url.pathname.startsWith('/api/v1/')) && await core.spoolmanApi.handle(req, res, url)) return true;
    // Metrics for Prometheus/Grafana: own key instead of sign-in (lib/billing/metrics.js)
    if (url.pathname === '/metrics') { await core.metrics.handleScrape(req, res, url); return true; }
    // AI assistant interface (MCP): API key or the token of a connected assistant instead of sign-in (lib/ai/mcp.js)
    if (url.pathname === '/mcp') { await mcp.handle(req, res); return true; }
    // Sign-in for assistants: metadata, registration, authorization, token (lib/auth/assistant-oauth.js)
    if (assistants.handles(url.pathname)) { await assistants.handle(req, res, url); return true; }
    return false;
  };
}

/**
 * Create the entry: handleRequest, the callback of http.createServer.
 * @param {RequestHandlerDeps} deps
 * @returns {{ handleRequest: (req: AppRequest, res: AppResponse) => Promise<any> }}
 */
export function createRequestHandler(deps) {
  const { core, security, handleApiRequest, sendPublicPages, sendLegalText, serveStatic } = deps;
  const handleKeyedRoutes = createKeyedRoutes(deps);
  const rewriteOldPath = aliasRewriter();

  /**
   * Does the request come from a device (scale, chip reader) with a valid key on one of its routes (lib/util/device-routes.js)?
   * The switches "scale level 2" and "weigh with scale" are read for /api/scale/ only. A device gets req.device = true (tighter limits in lib/scale/scale-measurement.js).
   * @param {AppRequest} req request
   * @param {URL} url address
   * @returns {boolean} true = device with a valid key
   */
  function isDeviceWithKey(req, url) {
    const scaleWay = req.method === 'POST' && url.pathname.startsWith('/api/scale/');
    const device = isDevicesWay(String(req.method), url.pathname, scaleWay && core.scaleLevel2(), scaleWay && core.scaleRestOn())
      && core.scaleAuthorized(req, url.pathname);
    if (device) /** @type {any} */ (req).device = true;
    return device;
  }

  /**
   * Every HTTP request: the order of the checks is security-relevant (first access from outside, then host name, then key/sign-in).
   * @param {AppRequest} req request
   * @param {AppResponse} res response
   * @returns {Promise<*>} nothing usable
   */
  async function handleRequest(req, res) {
    try {
      bodyIdle(req);
      setSecurityHeaders(res);
      security.setTransportSecurity(req, res);
      // "//api/…" would be a foreign machine "api" with a base address – so always attach paths to the base
      const raw = String(req.url || '/');
      const url = new URL(raw.startsWith('/') ? `http://localhost${raw}` : raw, 'http://localhost');
      url.pathname = normalizePath(url.pathname); // from here on all checks and the forwarding see the same path
      req.url = url.pathname + url.search; // and so does everything that reads the address later (which amounts an answer may show)
      rewriteOldPath(req, url); // old API paths (lib/http/api-aliases.tsv) mapped to the new names before any check: internal, without redirect
      if (security.rejectExternal(req, res)) return;
      if (security.rejectRebinding(req, res, url)) return;
      if (await handleKeyedRoutes(req, res, url)) return;
      const device = isDeviceWithKey(req, url);
      if (!device && !security.checkAuth(req, res)) return;
      if (await sendPublicPages(req, res, url)) return;
      if (url.pathname.startsWith(API_PREFIX)) return await handleApiRequest(req, res, url, device);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      if (sendLegalText(res, url) || redirectQrCode(res, url)) return;
      serveStatic(req, res, decodeURIComponent(url.pathname));
    } catch (e) {
      sendRequestError(res, e);
    }
  }

  return { handleRequest };
}
