// Core › entry of all API routes (handle) and return to server.js (see lib/core/core.js).
// Structure: simpleRoutes (small areas as a table), areaHandler (area → handler), then createApiEntry,
// which puts both together, creates the label printer, interface and metrics and builds the object for server.js.
import { createVatRoutes } from '../inventory/vat-routes.js';
import { slotTracked } from '../inventory/spool-undo.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMetrics } from '../billing/metrics.js';
import { createInterface } from '../core/interface.js';
import { createLabelPrinter } from '../labels/label-printer.js';
import { routeHandler } from './routes-helper.js';
import { errorText } from '../util/util.js';
import { targetLabel } from '../backup/network-target.js';
import { dataFolderState } from '../backup/docker-data.js';
import { periodOutRequest, periodContains } from '../util/period.js';
import { compareFigures } from '../billing/period-compare.js';
import { createScaleKitRoute } from '../scale/scale-kit.js';
import { mustChange } from './http-error.js';
import { withoutEmpty } from '../printers/empty-record.js';
import { createHotendPlaceRoutes } from '../printers/hotend-place.js';
import { moneyHidden, peopleHidden, purchaseHidden, printerCostsForView } from '../core/view-visibility.js';
import { stopVariety } from '../inventory/order-stopped.js';
import { stockSummary } from '../inventory/spool-value.js';

/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/types.js').RouteFn} RouteFn */
/** @typedef {import('../core/types.js').RouteTable} RouteTable */
/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/core.js').CoreApi} CoreApi */

/**
 * Liability notice for the "I sell" feature: if the browser confirms with liability_confirmed, the server sets name and time itself;
 * a sale_liability sent along by the browser is discarded (cannot be forged).
 * @param {Record<string, any>} body body of PUT settings
 * @param {{ name?: string }|null|undefined} me signed-in account
 * @returns {Record<string, any>} the same body
 */
function liabilityStamp(body, me) {
  delete body.sale_liability;
  if (body.liability_confirmed === true) body.sale_liability = { name: me && me.name ? me.name : '', at: new Date().toISOString() };
  delete body.liability_confirmed;
  return body;
}

/**
 * Call a handler from a table "action → { method → handler }" (false if none matches).
 * @param {RouteTable} table action → method → handler
 * @param {ApiRoute} route the request
 * @returns {boolean|Promise<boolean>}
 */
function tableRoute(table, route) {
  const handler = routeHandler(table, route.action, route.method);
  return handler ? handler(route) : false;
}

/**
 * Handler from simpleRoutes: key '' = without a second path part, '*' = any second path part.
 * @param {RouteTable} table action → method → handler
 * @param {string|undefined} action second path part
 * @param {string} method HTTP method
 * @returns {RouteFn|null}
 */
function simpleRouteHandler(table, action, method) {
  return routeHandler(table, action || '', method) || routeHandler(table, '*', method);
}

/**
 * Overview of the data backup; if package encryption and receipt archive are both on, `receipt_archive_plain` names the location of the receipt archive that is not
 * encrypted (K1c, the page says it in one sentence). The location comes without credentials.
 * @param {Record<string, any>} overview response of backup.overview()
 * @param {Record<string, any>} receipts state of the receipt archive (receiptArchive.summary())
 * @param {boolean} encryptionOn encryption on, key usable
 * @returns {Record<string, any>}
 */
function overviewWithReceiptNote(overview, receipts, encryptionOn) {
  if (!encryptionOn || !receipts.on || !receipts.target) return overview;
  return { ...overview, receipt_archive_plain: targetLabel(receipts.target) };
}
/**
 * The window „Update verfügbar“: its data and the answers of the account (admin only, lib/auth/auth.js).
 * @param {ReturnType<typeof import('../core/update-prompt.js').createUpdatePrompt>} prompt
 * @param {ReturnType<typeof import('../core/update-helper.js').createUpdateHelper>} helper
 * @param {() => string} version running version
 * @param {Core['readBody']} readBody
 * @param {Core['reply']} reply
 * @returns {RouteTable}
 */
function updateRoutes(prompt, helper, version, readBody, reply) {
  /** Id of the signed-in account (0 without accounts). @param {ApiRoute} route @returns {number} */
  const account = ({ req }) => Number(req.me?.id) || 0;
  return {
    '': { GET: (route) => reply(route.res, 200, prompt.view(account(route))) },
    check: { POST: async (route) => reply(route.res, 200, await prompt.checkNow(account(route))) },
    later: { POST: (route) => reply(route.res, 200, prompt.later(account(route))) },
    skip: { POST: async (route) => reply(route.res, 200, prompt.skip(account(route), (await readBody(route.req)).tag)) },
    seen: { POST: (route) => reply(route.res, 200, prompt.seen(account(route))) },
    install: {
      GET: (route) => reply(route.res, 200, { setup: helper.setup(), run: helper.run() }),
      POST: async (route) => reply(route.res, 202, await installStart(route, prompt, helper, version, await readBody(route.req))),
    },
  };
}

/**
 * „Update starten“: only a signed-in admin, and only the release the window offers right now. Everything else is checked in
 * lib/core/update-helper.js; only the release name goes on to the helper.
 * @param {ApiRoute} route
 * @param {ReturnType<typeof import('../core/update-prompt.js').createUpdatePrompt>} prompt
 * @param {ReturnType<typeof import('../core/update-helper.js').createUpdateHelper>} helper
 * @param {() => string} version
 * @param {Record<string, any>} body
 * @returns {Promise<Record<string, any>>}
 */
async function installStart({ req }, prompt, helper, version, body) {
  const me = req.me;
  if (!me || me.role !== 'admin' || me.api || !me.name) throw Object.assign(new Error('Nur für Admins mit eigenem Konto'), { status: 403 });
  const release = prompt.release();
  return { run: await helper.start({ release, tag: body.tag, from: version(), by: me.name }) };
}

/**
 * Small areas as a table area → action → method → handler (one-line routes).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {Record<string, RouteTable>}
 */
function simpleRoutes(core) {
  const {
    readBody, HttpError, reply, archivePage, archiveDownload, archiveRestore, queueFit, orderSuggest, timelapse: timelapse, listTare, saveTare, assist, saveIdleConfig,
    publicSettings, getSettings, setSettings, pv, pvTest, getAms, loadSlot, unloadSlot, listShipping, saveShipping, getAlerts, snooze, dismiss, seenLent,
    dismissWarranty, storage, platformInfo, updatePrompt, spoolmanApi, ha, haEntities, backup: backup, encryption, offsite, runOffsiteNow, receiptArchive,
      IMPORT_ROUTES, WASTE_ROUTES, SHOP_ROUTES,
  } = core;
  /**
   * Handler that sends fn() as JSON with status 200.
   * @param {() => any} fn returns the response
   * @returns {RouteFn}
   */
  const ok200 = (fn) => ({ res }) => reply(res, 200, fn());
  /**
   * Route of the package encryption: API names are the names of the key module (lib/auth/backup-key.js).
   * @param {'setup'|'applyChange'|'check'|'codeSet'|'codeNew'|'switchOff'} method function of the key module
   * @returns {RouteFn}
   */
  const encryptionRoute = (method) => async ({ req, res }) =>
    reply(res, 200, await encryption[method](await readBody(req)));
  /**
   * Delete unencrypted packages: only with explicit confirmation in the body.
   * @param {ApiRoute} route
   * @returns {Promise<boolean>}
   */
  async function plainPackagesRoute({ req, res }) {
    /** @type {Record<string, any>} */
    const body = await readBody(req).catch(() => ({}) /* without a body: not confirmed */);
    if (body.confirmed !== true) throw new HttpError(400, 'Bitte bestätigen');
    return reply(res, 200, core.plainPackages.remove(req.me ? req.me.name : null));
  }
  return {
    archive: {
      '': { GET: ({ res, url }) => reply(res, 200, archivePage(url)) },
      download: { GET: ({ res, url }) => archiveDownload(res, url) },
      restore: { POST: async ({ req, res }) => reply(res, 200, archiveRestore(String((await readBody(req)).file || ''))) },
    },
    // for "view only" and API read keys without the link of a print wish (it comes from the guest)
    queue: {
      fit: { GET: async ({ req, res }) => reply(res, 200, queueFitFor(req.me, queueFit())) },
      // feature "next_print": proposal per idle printer; POST skips or hides it, a start goes through planned/<id>/send
      next: { GET: ({ req, res }) => reply(res, 200, core.nextPrintList(req.me)), POST: async ({ req, res }) => reply(res, 200, core.nextPrintChoose(await readBody(req))) },
      // features "batch_start" (POST: a person starts or cancels a run, never an API key, see lib/auth/auth.js) and "operator_view" (read only)
      batch: { GET: ({ req, res }) => reply(res, 200, core.batchView(req.me)),
        POST: async ({ req, res }) => reply(res, 200, core.batchPost(req.me, await readBody(req))) },
      operator: { GET: ({ res, url }) => reply(res, 200, core.operatorView(Number(url.searchParams.get('printer_id')))) },
      // feature "printer_timeline": running and planned prints per printer, read only
      timeline: { GET: async ({ req, res }) => reply(res, 200, core.timelineView(req.me)) },
    },
    order: { suggest: { GET: ok200(() => orderSuggest()) },
      stopped: { POST: async ({ req, res }) => reply(res, 200, stopVariety(core.db, [orderSuggest()].flatMap((o) => [...o.items, ...o.used_up]), await readBody(req))) } },
    timelapse: { status: { GET: ok200(() => timelapse.status()) } },
    spool_tare: { '*': { GET: ok200(() => listTare()), PUT: async ({ req, res }) => reply(res, 200, saveTare(await readBody(req))) } },
    idle: { '*': { GET: ok200(() => ({ ...assist.idleConfig(), blocked: assist.offBlocked() })), PUT: async ({ req, res }) => reply(res, 200,
      saveIdleConfig(await readBody(req))) } },
    settings: {
      // Never give the printer access code and Telegram token to the browser
      '*': {
        GET: ({ req, res }) => reply(res, 200, publicSettings(getSettings(), req.me)),
        PUT: async ({ req, res }) => reply(res, 200, publicSettings(setSettings(liabilityStamp(await readBody(req), req.me)))),
      },
    },
    pv: {
      status: { GET: ok200(() => pv.status()) },
      test: { POST: async ({ req, res }) => reply(res, 200, await pvTest(await readBody(req))) },
      price: { GET: ok200(() => pv.tariff.status()) },
      'price-test': { POST: async ({ req, res }) => reply(res, 200, await pv.tariff.test((await readBody(req)).ha_price_entity)) },
    },
    ams: {
      '': { GET: ok200(() => getAms()) },
      load: { POST: async ({ req, res }) => reply(res, 200, slotTracked(core.db, await readBody(req), loadSlot)) },
      unload: { POST: async ({ req, res }) => reply(res, 200, slotTracked(core.db, await readBody(req), unloadSlot)) },
    },
    shipping: { '*': { GET: ok200(() => listShipping()), PUT: async ({ req, res }) => reply(res, 200, saveShipping(await readBody(req))) } },
    alerts: {
      // storage: notice "storage low/full" only for admins (the storage hint creator in lib/db/storage.js)
      '': { GET: async ({ req, res }) => reply(res, 200, { ...(await getAlerts()), storage: storage.startHint(req.me) }) },
      storage: { POST: ({ req, res }) => reply(res, 200, storage.hintLater(req.me)) },
      snooze: { POST: async ({ req, res }) => reply(res, 200, snooze(Number((await readBody(req)).id))) },
      dismiss: { POST: async ({ req, res }) => reply(res, 200, dismiss(Number((await readBody(req)).id))) },
      warranty: { POST: async ({ req, res }) => reply(res, 200, dismissWarranty(Number((await readBody(req)).id))) },
      lent: { POST: async ({ req, res }) => reply(res, 200, seenLent(Number((await readBody(req)).id))) },
    },
    update: updateRoutes(updatePrompt, core.updateHelper, () => core.appVersion || '', readBody, reply),
    storage: {
      '': {
        /**
         * Storage state including platform – for the matching "more storage" guide (Proxmox, Pi, Home Assistant, Docker, Windows).
         * @param {ApiRoute} route request
         * @returns {Promise<boolean>} answered
         */
        GET: async ({ res }) => {
          const platform = platformInfo();
          const { warn, text } = dataFolderState({ dataDir: core.DATA_DIR });
          return reply(res, 200, { ...(await storage.status()), platform: platform.host || platform.kind, data_folder_warning: warn ? text : '' });
        },
      },
      files: {
        /**
         * GET storage/files?kind=…: list of one kind for cleaning up with selection (admin only, lib/auth/auth.js).
         * @param {ApiRoute} route request
         * @returns {Promise<boolean>} answered
         */
        GET: async ({ res, url }) => reply(res, 200, await storage.fileList(String(url.searchParams.get('kind') || ''))),
        /**
         * POST storage/files { kind, ids, with_linked }: delete the chosen files. If something is attached to a print, project or
         * queue and with_linked is missing, 409 is returned with the list and nothing is deleted.
         * @param {ApiRoute} route request
         * @returns {Promise<boolean>} answered
         */
        POST: async ({ req, res }) => {
          const body = await readBody(req);
          const r = await storage.fileDelete(String(body.kind || ''), body.ids, { withLinked: body.with_linked === true, who: req.me ? req.me.name : null });
          if (r.confirm_needed) return reply(res, 409, { error: 'Es hängt etwas daran. Erst bestätigen.', ...r });
          return reply(res, 200, { ...r, status: await storage.status(true) });
        },
      },
      cleanup: {
        /**
         * Cleans up and counts the folders afresh afterwards, so that the page shows the new state right away.
         * @param {ApiRoute} route request
         * @returns {Promise<boolean>} answered
         */
        POST: async ({ res }) => {
          const r = await storage.cleanup(true);
          return reply(res, 200, { ...r, status: await storage.status(true) });
        },
      },
    },
    spoolmanapi: {
      '': { GET: ok200(() => spoolmanApi.publicConfig()), PUT: async ({ req, res }) => reply(res, 200, spoolmanApi.save(await readBody(req), HttpError)) },
    },
    homeassistant: {
      '': { GET: ok200(() => ha.publicConfig()), PUT: async ({ req, res }) => reply(res, 200, ha.save(await readBody(req))) },
      test: { POST: async ({ res }) => reply(res, 200, await ha.test()) },
      preview: { GET: ok200(() => haEntities().map((s) => ({ ...s, entity_id: ha.entityId(s) }))) },
    },
    // Data backup: overview, retention levels, full backup (admin only, see lib/auth/auth.js)
    'backup-plan': {
      '': {
        GET: ok200(() => ({ ...overviewWithReceiptNote(backup.overview(), receiptArchive.summary(), Boolean(encryption['active']())),
          ...(encryption['active']() ? { plain_packages: core.plainPackages.summary() } : {}) })),
        PUT: async ({ req, res }) => reply(res, 200, backup.save(await readBody(req))) },
      // 202: keeps running in the background, progress via GET backup-plan (full.progress)
      full: { POST: async ({ res }) => reply(res, 202, backup.runNow()) },
      estimate: { GET: async ({ res }) => reply(res, 200, await backup.estimate()) },
      space: { POST: async ({ res }) => reply(res, 200, (await backup.refreshSpace()) || {}) },
      // Encrypt backup packages (lib/auth/backup-key.js): state, switch on, change/check password, switch off
      encryption: { GET: ok200(() => encryption.status()) },
      'encryption-setup': { POST: encryptionRoute('setup') },
      'encryption-change': { POST: encryptionRoute('applyChange') },
      'encryption-check': { POST: encryptionRoute('check') },
      'encryption-code-set': { POST: encryptionRoute('codeSet') },
      'encryption-code-new': { POST: encryptionRoute('codeNew') },
      'encryption-off': { POST: encryptionRoute('switchOff') },
      // unencrypted packages in the local backup folder: numbers, delete on click (the click must say confirmed)
      'plain-packages': { GET: ok200(() => core.plainPackages.summary()), POST: plainPackagesRoute },
    },
    offsite: {
      '': { GET: ok200(() => offsite.publicConfig()), PUT: async ({ req, res }) => reply(res, 200, offsite.save(await readBody(req))) },
      test: { POST: async ({ res }) => reply(res, 200, await offsite.test()) },
      run: { POST: async ({ res }) => reply(res, 200, await runOffsiteNow()) },
    },
    // Receipt archive (admin only, see lib/auth/auth.js); switched off → 404
    'receipt-archive': {
      '': { GET: ok200(() => receiptArchive.publicConfig()), PUT: async ({ req, res }) => reply(res, 200, receiptArchive.save(await readBody(req))) },
      test: { POST: async ({ res }) => reply(res, 200, await receiptArchive.test()) },
      // 202: keeps running in the background, progress via GET receipt-archive (progress)
      run: { POST: async ({ req, res }) => reply(res, 202, receiptArchive.runNow(await readBody(req))) },
    },
    import: IMPORT_ROUTES, waste: WASTE_ROUTES, 'shop-orders': SHOP_ROUTES,
  };
}

/**
 * The queue with suitability for one reader: "view only" gets the number of a print wish, never the link the guest gave.
 * @param {{ role?: string }|null|undefined} me
 * @param {Record<string, any>[]} rows queueFit()
 * @returns {Record<string, any>[]}
 */
function queueFitFor(me, rows) {
  return peopleHidden(me) ? rows.map((row) => (row.wish ? { ...row, wish: { id: row.wish.id, link: null, withdrawn: row.wish.withdrawn } } : row)) : rows;
}

/**
 * Delete a drying entry. A spool whose "last dried" came from it falls back to the newest remaining entry.
 * @param {import('../core/types.js').Db} db
 * @param {number} id entry
 * @returns {{ changes: number|bigint }}
 */
function removeDrying(db, id) {
  const entry = db.prepare('SELECT spool_id, date FROM dry_log WHERE id = ?').get(id);
  const result = db.prepare('DELETE FROM dry_log WHERE id = ?').run(id);
  if (entry) db.prepare('UPDATE spools SET dried_at = (SELECT MAX(date) FROM dry_log WHERE spool_id = ?) WHERE id = ? AND dried_at = ?')
    .run(entry.spool_id, entry.spool_id, entry.date);
  return result;
}

/**
 * Build the handler of the drying log /api/drylog/….
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {(route: ApiRoute) => Promise<boolean>}
 */
function dryingRoutes(core) {
  const { db, reply, readBody, dryLogOf, dryLogSave } = core;
  /**
   * /api/drylog/…: GET ?spool= (list), POST (add), DELETE /<id>.
   * @param {ApiRoute} route the request
   * @returns {Promise<boolean>}
   */
  return async function dryLogRoutes({ req, res, url, method, action, numericId: id }) {
    if (method === 'GET' && !action) return reply(res, 200, dryLogOf(Number(url.searchParams.get('spool'))));
    if (method === 'POST' && !action) return reply(res, 200, dryLogSave(await readBody(req)));
    if (method !== 'DELETE' || !id) return false;
    mustChange(removeDrying(db, id), 'Eintrag nicht gefunden');
    return reply(res, 200, { ok: true });
  };
}

/**
 * Area handlers per first path part (/api/<area>/…); within an area the handler decides itself
 * (the order of the checks there is intentional: specific sub-paths before general ones).
 * If you are looking for a route: simple one-line routes are not here but in simpleRoutes
 * (there '' means "without sub-path" and '*' means "any sub-path").
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @param {ReturnType<typeof createLabelPrinter>} labelPrinter label printer in the network
 * @returns {Record<string, RouteFn>}
 */
function areaHandler(core, labelPrinter) {
  const {
    reply, HttpError, assist, stockTools, printStatistics, salesRoutes, invoiceRoutes, comfort, security,
      colorTableRoute, hueforgeRoutes, filamentDbRoute,
    profiles, maintenance, repair, purchase_receipt: purchaseReceipt, library, diagnosis, accessories, products, jobSlips, SPOOLTAG_ROUTES, PRINTER_ROUTES, failReasons,
      SPOOLPHOTO_ROUTES, QUOTEPHOTO_ROUTES, STATUSLIGHT_ROUTES, COLORMIXER_ROUTES,
      printReview, printRoutes, plannedRoutes,
    powerRoutes, labelRoutes, mailRoutes, customFieldRoutes, traceRoute, partialSpoolRoutes, sortRoutes, codeRoutes, botPreview, notifyRoutes, ratesOverview,
    statusRoutes, logRoutes, uiRoutes, nfc, printFileRoutes, spoolUsage, usageStats, projectSummaryRoute, projectQuote, allCosts, shoppingRoutes,
    insights, printerCosts, featOn, spoolForecast, inventoryRoutes, backupRoutes, yearReview, monthReview, badges, emptySpoolRoutes, exportRoute,
    whatCosts: whatCostsOf, glance, waiting, wasteOfPeriod, today,
    db,
  } = core;
  /**
   * Overview with costs per printer in the period (query parameter period).
   * @param {URL} url
   * @param {import('../core/types.js').AppUser|null} me reader: "Nur ansehen" gets no purchase amounts and no business settings
   * @returns {object}
   */
  const insightsImPeriod = (url, me) => {
    const period = periodOutRequest(url, db, null);
    const byPrinter = printerCosts(period);
    const compare = period ? compareFigures(db, period, today()) : null;
    return { ...insights(period, me), compare, by_printer: purchaseHidden(me) ? printerCostsForView(byPrinter) : byPrinter, waste: wasteOfPeriod(period) };
  };
  /** Consumption log of a spool with its empty forecast (the same calculation as the list). @param {number} id @param {URL} url @param {any} me @returns {object} */
  const usageWithForecast = (id, url, me) => ({ ...spoolUsage(id, url, me), forecast: featOn('empty_forecast') ? spoolForecast(true)[id] ?? null : null });
  /** Costs: without the period query parameter the whole list as before; with a period { items (only entries dated within it), period }. @param {URL} url @returns {object} */
  const costsImPeriod = (url) => {
    const period = periodOutRequest(url, db, null);
    return period ? { items: allCosts().filter((e) => periodContains(period, e.date)), period: period } : allCosts();
  };
  return {
    // For friends and acquaintances (lib/guests/friends.js)
    'what-costs': ({ req, res, parts, url }) => whatCostsOf.handle(req, res, parts, url),
    glance: ({ req, res, parts }) => glance.handle(req, res, parts),
    waiting: ({ req, res, parts }) => waiting.handle(req, res, parts),
    reprints: ({ req, res, parts }) => core.reprintRoutes(req, res, parts),
    pickup: ({ req, res, parts }) => core.pickupRoutes(req, res, parts),
    'license-hints': ({ req, res, parts }) => core.licenseRoutes(req, res, parts),
    shelfwarmers: ({ res, method }) => method === 'GET' && reply(res, 200, assist.shelfWarmers()),
    'stock-summary': ({ req, res, method }) => method === 'GET' && reply(res, 200, stockSummary(core, moneyHidden(req.me))),
    stockplus: ({ req, res, url, method, action }) => stockTools.handle(action, method, url, req, res),
    'vat-prices': /** @type {any} */ (createVatRoutes(/** @type {any} */ (core))),
    printplus: ({ req, res, url, method, action }) => printStatistics.handle(action, method, url, req, res),
    sales: salesRoutes,
    invoices: invoiceRoutes,
    comfort: ({ req, res, url, method, resource, action }) => comfort.handle(req, res, resource, action, method, url),
    safety: ({ req, res, method, action, sub }) => security.handle(action, sub, method, req, res, req.me),
    'color-table': colorTableRoute,
    hueforge: hueforgeRoutes,
    filamentdb: filamentDbRoute,
    profiles: ({ req, res, parts }) => profiles.handle(req, res, parts),
    maintenance: ({ req, res, parts }) => maintenance.handle(req, res, parts),
    repairs: ({ req, res, parts }) => repair.handle(req, res, parts),
    diagnosis: ({ req, res, parts }) => diagnosis.handle(req, res, parts),
    accessories: ({ req, res, parts }) => accessories.handle(req, res, parts),
    products: ({ req, res, parts }) => products.handle(req, res, parts),
    slips: ({ req, res, parts }) => jobSlips.handle(req, res, parts),
    'purchase-receipts': ({ req, res, parts, url }) => purchaseReceipt.handle(req, res, parts, url),
    library: ({ req, res, parts, url }) => library.handle(req, res, parts, url),
    layers: (route) => /** @type {any} */ (core).layerRoutes(route),
    spooltag: (route) => tableRoute(SPOOLTAG_ROUTES, route),
    spoolphoto: (route) => tableRoute(SPOOLPHOTO_ROUTES, route),
    quotephoto: (route) => tableRoute(QUOTEPHOTO_ROUTES, route),
    statuslight: (route) => tableRoute(STATUSLIGHT_ROUTES, route),
    mixer: (route) => tableRoute(COLORMIXER_ROUTES, route),
    printer: (route) => tableRoute(PRINTER_ROUTES, route),
    failreasons: ({ res, method }) => method === 'GET' && reply(res, 200, failReasons()),
    printreview: ({ res, method }) => method === 'GET' && reply(res, 200, printReview()),
    prints: printRoutes,
    // Drying advice as data (no page of its own: for Home Assistant, scripts and the tests)
    dryadvice: ({ res, method }) => method === 'GET' && reply(res, 200, assist.dryAdvice()),
    timefactor: ({ res, method }) => method === 'GET' && reply(res, 200, assist.timeFactor()),
    planned: plannedRoutes,
    power: powerRoutes,
    labels: (route) => labelRoutes.handleLabels(route),
    caps: (route) => labelRoutes.handleCaps(route),
    'label-printers': ({ req, res, parts }) => !!labelPrinter && labelPrinter.handle(req, res, parts, req.me),
    mail: mailRoutes,
    'extra-fields': customFieldRoutes,
    traceback: traceRoute,
    'partial-spools': partialSpoolRoutes,
    sorts: sortRoutes,
    codes: codeRoutes,
    bot: ({ res, url, method, action }) => action === 'preview' && method === 'GET' && reply(res, 200, botPreview(url)),
    notify: notifyRoutes,
    costrates: ({ res, method }) => method === 'GET' && reply(res, 200, ratesOverview()),
    status: statusRoutes,
    log: logRoutes,
    ui: uiRoutes,
    // NFC chips and scale
    nfc: ({ req, res, parts }) => nfc.handle(req, res, parts),
    scale: ({ req, res, parts }) => nfc.handle(req, res, parts),
    // DIY scale: build guide and files to download, independent of the scale feature (lib/scale/scale-kit.js)
    'scale-kit': createScaleKitRoute({ reply, HttpError, appDir: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..') }),
    printfiles: printFileRoutes,
    spoolusage: ({ req, res, url, method, numericId }) => method === 'GET' && !!numericId && reply(res, 200, usageWithForecast(numericId, url, req.me ?? null)),
    usagestats: ({ res, method }) => method === 'GET' && reply(res, 200, { hotends: usageStats('hotends'), plates: usageStats('plates') }),
    projectsummary: ({ req, res, url, method }) => method === 'GET' && reply(res, 200, projectSummaryRoute(req, url)),
    projectquote: ({ res, method, numericId }) => method === 'GET' && !!numericId && reply(res, 200, projectQuote(numericId)),
    costs: ({ res, url, method }) => method === 'GET' && reply(res, 200, costsImPeriod(url)),
    shopping: shoppingRoutes,
    insights: ({ req, res, url, method }) => method === 'GET' && reply(res, 200, insightsImPeriod(url, req.me ?? null)),
    forecast: ({ res, method }) => method === 'GET' && reply(res, 200, featOn('empty_forecast') ? spoolForecast() : {}),
    stocktaking: inventoryRoutes,
    backups: backupRoutes,
    review: ({ res, url, method }) => method === 'GET' && reply(res, 200, yearReview(url.searchParams.get('year'))),
    monthreview: ({ res, url, method }) => method === 'GET' && reply(res, 200, monthReview(url.searchParams.get('month'))),
    badges: ({ res, method }) => method === 'GET' && reply(res, 200, badges()),
    drylog: dryingRoutes(core),
    hotends: createHotendPlaceRoutes(core),
    emptyspools: emptySpoolRoutes,
    export: exportRoute,
  };
}

/**
 * Entry of all API routes of the core (handle): table area → handler, small areas as a table
 * action → method → handler. Also creates the label printer, interface and metrics and
 * assembles the object for server.js.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {CoreApi} what server.js uses from the core
 */
export function createApiEntry(core) {
  const {
    db, HttpError, send, readBody, getSettings, logEvent, featOn, NOTIFY_TYPES, notifyConfig, appVersion, bambuLive, stockWorkshop, logUsage,
    effRemaining, listShopping, nfc, spoolmanApi, sales, queueDownload, backupBefore, vacuumInto, runBackup, syncPrinters, filamentDb, dryLogAdd,
    onSpoolEmptied, onSpoolRevived, onSpoolEmptiedAgain, syncReels, reelGiveBack, checkReelChoice, notify, guestData, systemStatus, loadSlot, unloadSlot,
  } = core;
  // Label printer in the network (feature "label_printer"): Brother QL and ZPL directly via port 9100
  const labelPrinter = createLabelPrinter({ db, HttpError, send, readBody, getSettings: () => getSettings(), featOn: (k) => featOn(k), logEvent });
  const ROUTE_HANDLERS = areaHandler(core, labelPrinter);
  for (const [resource, table] of Object.entries(simpleRoutes(core))) {
    /**
     * Area from simpleRoutes: find the matching handler per action and method.
     * @param {ApiRoute} route the request
     * @returns {boolean|Promise<boolean>}
     */
    ROUTE_HANDLERS[resource] = (route) => {
      const handler = simpleRouteHandler(table, route.action, route.method);
      return handler ? handler(route) : false;
    };
  }

  /**
   * Entry for all API routes of the core.
   * @param {import('../core/types.js').AppRequest} req request
   * @param {import('node:http').ServerResponse} res response
   * @param {string[]} parts path parts after /api/
   * @param {URL} url address
   * @returns {Promise<boolean>} true if answered
   */
  async function handle(req, res, parts, url) {
    const [resource, action, sub] = parts;
    if (!Object.hasOwn(ROUTE_HANDLERS, resource || '')) return false;
    const numericId = action && /^\d+$/.test(action) ? Number(action) : null;
    const route = { req, res, parts, url, method: req.method, resource, action, sub, numericId };
    return !!(await ROUTE_HANDLERS[resource](route));
  }

  // API keys and webhooks (feature "api_keys"); other parts fetch them via core.late.apiEntry
  const iface = createInterface({ db, HttpError, send, readBody, featOn: (k) => featOn(k), logEvent, notifyTypes: () => NOTIFY_TYPES,
    appUrl: () => notifyConfig().app_url || '' });
  core.apiEntry = iface;
  // Metrics for Prometheus/Grafana (feature "prometheus"): GET /metrics with its own key
  const metrics = createMetrics({ db, getSettings: () => getSettings(), featOn: (k) => featOn(k), version: appVersion, HttpError, send,
    printers: () => withoutEmpty(db, db.prepare('SELECT id, name, model FROM printers WHERE active = 1 ORDER BY id').all()), live: (pid) => bambuLive(pid) });
  return {
    stockWorkshop, handle, logUsage, effRemaining, listShopping, scaleAuthorized: (req, urlPath) => nfc.scaleAuthorized(req, urlPath), scaleLevel2: () => nfc.level2On(),
    scaleRestOn: () => nfc.restOn(),
    spoolmanApi, metrics, apiEntry: iface,
    featOn: (k) => featOn(k), systemStatus,
    // Status link only for projects now (feature "guest_link"). Guests with an account see the status of their wishes after signing in;
    // the public status of a wish without an account (the earlier wish link) no longer exists.
    publicOrder: (token) => (featOn('guest_link') && sales.publicView(token)) || null,
    publicAnswer: (token, body) => (featOn('guest_link') && sales.publicAnswer(token, body)) || null,
    notify, guestData, updateHelper: core.updateHelper,
    queueDownload, logEvent, backupBefore: async () => path.basename(await backupBefore()), vacuumInto, runBackup,
    encryption: core.encryption, syncPrinters: () => syncPrinters(), queueFolder: core.QUEUE_DIR, queueAddFile: core.queueAddFile, // for the sample data
    hexFromDb: (mm, mat, c) => filamentDb.hexFor(mm, mat, c),
    /**
     * Records a dried spool in the drying log; an error there goes to the log and does not stop saving.
     * @param {number} id spool
     * @param {string} date date
     * @returns {void}
     */
    onSpoolDried: (id, date) => {
      try { dryLogAdd(id, { date }); } catch (e) { console.error('Trocknungsprotokoll:', errorText(e)); }
    },
    onSpoolEmptied, onSpoolRevived, onSpoolEmptiedAgain, syncReels, reelGiveBack, checkReelChoice, loadSlot, unloadSlot,
  };
}
