// Core of Layerholm: stock, prints, costs, queue, purchasing, printers, backup, status and the API routes for them.
//
// How the core is built (for newcomers):
// - createCore(ctx) creates a shared object 'core' and calls the parts in order (createBasics,
//   createSettings, createPrintCosts …). Each part lives in a file named after its subject area (purchase.js, prints-capture.js …).
// - Each part reads what it needs from others out of core (const { db, getSettings } = core;) and at the end registers its
//   own functions there (Object.assign(core, { … })).
// - If a part needs a function from a part that is created LATER, it gets it from core.late: that returns
//   a function that only looks it up in core when called. By then all parts have been created.
// - The order of the calls below is intentional: tables, timers and printer connections are created in the same
//   order as ever. Append new parts at the end.
// - Values that only a later part creates (timelapse, apiEntry) sit directly in core and are read as core.<name>.
import path from 'node:path';
import { createBasics, createHelpers } from './core-basics.js';
import { createPriceHistory, createShoppingList, createPriceCheck, createShopSearch, createOrderSuggestion } from '../inventory/purchasing.js';
import { createSettings, createSettingsForBrowser } from './settings.js';
import { createDevicesModule, createMessages, createExtraModules, createTelegramButtons } from './extra-modules.js';
import { createConsumptionLog, createPrintCapture } from '../printing/prints-capture.js';
import { createPrintArchive } from '../printing/prints-archive.js';
import { createPrintList, createProjectOverview } from '../printing/prints-list.js';
import { createPrintRebooking } from '../printing/prints-rebooking.js';
import { createPrintRefetch } from '../printing/print-refetch.js';
import { createImageSize, createUiRoutes } from './ui-texts.js';
import { createPrintCosts, createCalculation } from '../printing/print-costs.js';
import { createAmsOccupancy, createAmsDrying } from '../inventory/ams-occupancy.js';
import { createPrintFiles, createPrintFileRoutes } from '../printing/print-files.js';
import { createQueueFiles, createQueueSend, createOrderSync } from '../printing/queue.js';
import { createSchedule, createPrinterFit } from './schedule.js';
import { createNextPrint } from '../printing/next-print.js';
import { createTimeline } from '../printing/timeline.js';
import { createBatchStart } from '../printing/batch-start.js';
import { createBedGuard } from '../printing/bed-watch.js';
import { createOperatorView } from '../printing/operator-view.js';
import { createReprint } from '../printing/reprint.js';
import { createPickup } from '../guests/pickup.js';
import { createLayerPreview } from '../printing/layer-preview.js';
import { createLicenseHint } from '../library/license-hint.js';
import { createEvaluations, createYearReview } from '../billing/evaluations.js';
import { createMonthReview } from '../billing/month-review.js';
import { createBadges } from '../billing/badges.js';
import { createBackups, createBackupRoutes } from '../backup/backups.js';
import { createDryingAndEmptySpools, createEmptySpoolsWeight, createEmptySpoolsRoutes } from '../inventory/stock-care.js';
import { createVarietiesProfile, createVarietiesRoutes } from '../inventory/variety-profile.js';
import { createStocktaking } from '../inventory/stocktaking.js';
import { createImport, createImportRoutes } from '../util/import-export.js';
import { createShopRoutes } from '../util/shop-orders.js';
import { createPrinterConnections, createPrinterSync, createPowerAndOrders, createPrinterSettings } from '../printers/printer-connections.js';
import { createStatus, createStatusSecurity } from './status.js';
import { createLabelsRoutes } from '../labels/labels-routes.js';
import { createSalesRoutes } from '../http/routes-sales.js';
import { createFilamentDataRoutes } from '../http/routes-filament-data.js';
import { createSpooltagRoutes } from '../http/routes-spooltags.js';
import { createSpoolPhotoRoutes } from '../inventory/spool-photo.js';
import { createQuotePhotoRoutes } from '../billing/quote-photos.js';
import { createStatusLightRoutes } from '../printers/status-light.js';
import { createPrintWaste } from '../printing/waste.js';
import { createColorMixerRoutes } from '../inventory/color-mixer.js';
import { createPrinterRoutes, createPrintRoutes } from '../http/routes-printer.js';
import { createMailRoutes } from '../mail/routes-mail.js';
import { createTracebackRoutes, createConsumptionHistory } from '../http/routes-stock.js';
import { createPurchasingRoutes } from '../inventory/purchasing-routes.js';
import { createFriends } from '../guests/friends.js';
import { createApiEntry } from '../http/routes-table.js';

/** @typedef {import('./types.js').Db} Db */
/** @typedef {import('./types.js').DbRow} DbRow */
/** @typedef {import('./types.js').AppRequest} AppRequest */
/** @typedef {import('./types.js').AppResponse} AppResponse */
/** @typedef {import('./types.js').HttpErrorClass} HttpErrorClass */
/** @typedef {import('./types.js').SendFn} SendFn */
/** @typedef {import('./types.js').ReadBodyFn} ReadBodyFn */
/** @typedef {import('./types.js').GetRowFn} GetRowFn */
/** @typedef {import('./types.js').TransactionFn} TransactionFn */
/** @typedef {import('./types.js').TodayFn} TodayFn */
/** @typedef {import('./types.js').JsonBody} JsonBody */
/** @typedef {import('./types.js').ApiRoute} ApiRoute */
/** @typedef {import('./types.js').RouteFn} RouteFn */
/** @typedef {import('./types.js').RouteTable} RouteTable */
/**
 * Dependencies from server.js for createCore.
 * @typedef {object} CoreCtx
 * @property {Db} db
 * @property {(table: any, body: Record<string, any>) => Record<string, any>} createRecord create a record like the API of the tables does
 * @property {ReturnType<typeof import('../db/delete-list.js').createDeleteList>} [deleteList] deletions that survive restoring a backup
 * @property {{ onDeleted: (wishId: number) => void, refresh?: (ref: string) => Promise<void>, connected?: () => boolean }} [gatewayWishes]
 *   wishes of the guest gateway (lib/gateway/gateway-wishes.js):
 *   a deleted wish is deleted there as well
 * @property {{ retrieve: (userId: number) => Promise<any> }} [gatewayInfo] Gateway part of the guest information (lib/gateway/gateway-info.js)
 * @property {HttpErrorClass} HttpError
 * @property {TodayFn} today
 * @property {(n: number) => number} round2 round to 2 decimal places
 * @property {(v: any) => number|null} parseNumber Number from input (also „1,5“), otherwise null
 * @property {(type: string, value: any, field: string) => any} cleanValue Check an input value against the field type (server.js cleanValue)
 * @property {TransactionFn & { active?: () => boolean }} transaction
 * @property {GetRowFn} getRow
 * @property {SendFn} send
 * @property {ReadBodyFn} readBody
 * @property {ReturnType<typeof import('../db/trash.js').createTrash>} [trash] Trash (lib/db/trash.js)
 * @property {(table: 'spools', id: number, body: JsonBody) => DbRow} updateRecord Change a record (server.js updateRecord; here only for spools)
 * @property {string} DATA_DIR Data folder
 * @property {string} PRINTFILES_DIR Folder „Drucke“ of the share
 * @property {string} [SHARE_DIR] Share (default: below PRINTFILES_DIR)
 * @property {(text: string) => any} [mailJob] Evaluate an order email (lib/ai/ai.js)
 */
/**
 * Plate from a file (parse3mf/parseGcode); filament fields depend on the slicer.
 * @typedef {Omit<import('../util/zip3mf.js').PlateInfo, 'filaments'> & { filaments: Record<string, any>[] }} FilePlate
 */
/** @typedef {{ plates: FilePlate[], error: string|null }} FileContent content of a print file; error = unreadable (then without plates) */
/**
 * Connection data of a printer (printerConfig).
 * @typedef {object} PrinterCfg
 * @property {number|null} id
 * @property {string} name
 * @property {string} model
 * @property {string} [own_model] model as chosen, empty = none chosen (model then holds the drawing default)
 * @property {string} iface Interface (bambu, moonraker, octoprint, prusalink, creality, raise3d, elegoo, flashforge)
 * @property {string} login
 * @property {string} ip
 * @property {string} serial
 * @property {string} code Access code
 * @property {boolean} enabled Listening on
 * @property {boolean} fetch
 * @property {string} [track_switch]
 * @property {string} [camera_url] Extra camera (only with feature „extra_camera“)
 * @property {boolean} [sample] printer of the sample data: invented, never connected (lib/printers/sample-printer.js)
 */
/**
 * Runtime of a connected printer (entry in runtimes).
 * @typedef {object} PrinterRuntime
 * @property {number} pid
 * @property {string} iface
 * @property {{ state: string|null, name: string|null, key: string|null }} lastSeen last reported job
 * @property {Map<any, number>} dryingSince Printer AMS → start of drying (ms)
 * @property {Map<any, Set<number>>} [dryingRolls] Printer AMS → spools that were in the slot when drying began
 * @property {Record<string, any>[]} lastAms last reported AMS
 * @property {Record<string, any>} [conn] Connection (printer-adapters: start, stop, live, fetchFile, snapshot …)
 */
/**
 * Options for createConnection; feat reads the Moonraker and Creality connections (feature „multi_slot“),
 * even if printers/adapters/index.js does not list it; WebSocketImpl only Creality (listener for the diagnosis, lib/printers/printer-listener.js).
 * @typedef {Parameters<typeof import('../printers/adapters/index.js').createConnection>[1] & { feat?: (name: string) => boolean,
 *   WebSocketImpl?: typeof WebSocket }} ConnOpts
 */
/**
 * lib/db/storage.js with the exact signature of canWrite (listed there only as Function).
 * @typedef {ReturnType<typeof import('../db/storage.js').createStorage> & { canWrite: (bytes?: number, fresh?: boolean) => boolean }} StorageApi
 */
/**
 * lib/mail/notifications.js with the exact signatures of the parts the core passes on (listed there only as Function).
 * @typedef {ReturnType<typeof import('../mail/notifications.js').createNotifications> & {
 *   notifyConfig: () => Record<string, any>,
 *   notify: (type: string, key: string|null, msg: Record<string, any>) => Promise<boolean>,
 *   clearNotify: (key: string) => void,
 *   checkPriceAlerts: () => Promise<void>,
 *   stockTick: () => Promise<void>,
 *   notifyRoutes: RouteFn,
 * }} NotifyApi
 */
/**
 * lib/power/power.js with the exact signatures of the parts the core passes on (listed there only as Function).
 * @typedef {ReturnType<typeof import('../power/power.js').createPower> & {
 *   powerConfig: () => { strips: string[], map: Record<string, string> },
 *   powerSwitch: (key: string, on: boolean) => Promise<any>,
 *   powerRoutes: RouteFn,
 * }} PowerApi
 */
/** @typedef {{ html: string, done: boolean, buttons?: object[][], video?: Buffer }} BotAnswer Answer to a Telegram button */
/** @typedef {{ to: string, label: string, attachments: { filename: string, contentType?: string, content: any }[] }} MailPartList Recipient, label and attachments of a
*   receipt email */
/**
 * Create a row of the status overview (systemStatus); state: ok, warn, error, off or info.
 * @typedef {(group: string, name: string, state: string, text?: string, hash?: string, action?: string) => number} StatusAddFn
 */
/**
 * Report the demand of a spool type for the order suggestion (orderSuggest).
 * @typedef {(key: string, label: { manufacturer: string, material: string, color: string }, need: number, reason: string, extra?: Record<string, any>) => void} DemandFn
 */

/**
 * What createCore returns to server.js.
 * @typedef {object} CoreApi
 * @property {ReturnType<typeof import('../inventory/stock-workshop.js').createStockWorkshop>} stockWorkshop Workbench (print wishes, calibration values, small parts …)
 * @property {(req: AppRequest, res: import('node:http').ServerResponse, parts: string[], url: URL) => Promise<boolean>} handle
 *   Entry point for all API routes of the core
 * @property {ReturnType<typeof import('./update-helper.js').createUpdateHelper>} updateHelper Update helper (GET /health/update-ready)
 * @property {string} queueFolder stored files of the queue (sample data, lib/core/demo.js)
 * @property {import('../printing/queue.js').CoreQueueFiles['queueAddFile']} queueAddFile file into the queue
 * @property {(spoolId: number, date: string|null, delta: number, after: number|null, source: string, printId?: number|null) => void} logUsage Log usage
 * @property {(s: DbRow) => number|null} effRemaining Remaining amount of a spool
 * @property {() => object[]} listShopping Shopping list with price comparison
 * @property {(req: object, path?: string) => boolean} scaleAuthorized may the scale send without login?
 * @property {() => boolean} scaleLevel2 is the „Waage Stufe 2“ switch on (lib/scale/scale-level2.js)?
 * @property {() => boolean} scaleRestOn is „Rest mit Waage wiegen“ on (lib/scale/scale-rest.js)?
 * @property {ReturnType<typeof import('../inventory/spoolman.js').createSpoolman>} spoolmanApi Spoolman-compatible interface
 * @property {ReturnType<typeof import('../billing/metrics.js').createMetrics>} metrics Metrics for Prometheus
 * @property {ReturnType<typeof import('./interface.js').createInterface>} apiEntry API keys and webhooks
 * @property {(k: string) => boolean} featOn is the feature switched on?
 * @property {() => { items: { group?: string, state?: string }[] }} systemStatus Overview 'Mehr › Status' (for the text of 'Problem melden')
 * @property {(token: string) => Record<string, any>|null} publicOrder public view of an order (feature „guest_link“)
 * @property {(token: string, body: Record<string, any>) => Record<string, any>|null} publicAnswer accept or decline its offer (feature „offer_accept“)
 * @property {ReturnType<typeof import('../guests/guest-data.js').createGuestData>} guestData Deleting a guest's data
 * @property {(type: string, key: string|null, msg: Record<string, any>) => Promise<boolean>} notify Notification (e.g. guest account locked)
 * @property {(req: AppRequest, res: AppResponse, url: URL) => boolean} queueDownload signed download for the slicer
 * @property {(level: string, area: string, text: string, user?: string|null) => void} logEvent Log entry
 * @property {() => Promise<string>} backupBefore Save the current state (in the backup thread), returns the file name
 * @property {(file: string) => Promise<string>} vacuumInto Database copy in the backup thread (path of the copy)
 * @property {(force?: boolean) => Promise<string|null>} runBackup Write the nightly package (force = replace today's, e.g. after restoring)
 * @property {ReturnType<typeof import('../auth/backup-key.js').createBackupKey>} encryption Key of the backup packages
 *   (the move writes encrypted with it)
 * @property {() => void} syncPrinters Adjust connections to the printer list
 * @property {(manufacturer: string, material: string, color: string) => string|null} hexFromDb Color code from the filament database
 * @property {(id: number, date: string) => void} onSpoolDried Spool was dried (drying log)
 * @property {(s: DbRow) => void} onSpoolEmptied Spool is empty (empty spool stock)
 * @property {(spoolId: number) => void} onSpoolRevived A booked-out spool is in use again
 * @property {(spoolId: number) => void} onSpoolEmptiedAgain A returned spool is empty again (trash restore)
 * @property {() => void} syncReels Match the empty spools with refills and samples
 * @property {(body: any) => any} loadSlot Put a spool into a slot
 * @property {(body: any) => any} unloadSlot Take a spool out of a slot
 * @property {(s: DbRow) => void} reelGiveBack Give back the spool a sample is wound on
 * @property {(existing: DbRow, rec: Record<string, any>) => void} checkReelChoice Check the chosen spool of a sample
 */

/**
 * Values that createCore itself puts into the core (from server.js), and modules that a later part sets afterwards.
 * @typedef {object} CoreBase
 * @property {CoreCtx} ctx all dependencies from server.js
 * @property {Db} db Database
 * @property {HttpErrorClass} HttpError Throw an error with an HTTP status
 * @property {TodayFn} today today's date (local time, YYYY-MM-DD)
 * @property {(n: number) => number} round2 round to 2 decimal places
 * @property {(v: any) => number|null} parseNumber Number from input (also „1,5“), otherwise null
 * @property {CoreCtx['transaction']} transaction Run a function in a database transaction
 * @property {GetRowFn} getRow read one row by table and id
 * @property {SendFn} send Send a response
 * @property {ReadBodyFn} readBody Read the request content as JSON
 * @property {string} DATA_DIR Data folder
 * @property {string} PRINTFILES_DIR Folder „Drucke“ of the share
 * @property {string} SHARE_DIR Share
 * @property {CoreCtx['trash']} trash Trash (lib/db/trash.js)
 * @property {ReturnType<typeof import('../camera/timelapse.js').createTimelapse>|null} timelapse Time-lapse (set by createExtraModules)
 * @property {ReturnType<typeof import('./interface.js').createInterface>|null} apiEntry API keys and webhooks
 *   (set by createApiEntry)
 */
/**
 * Area basics: log, settings, small helpers, device modules, messages, status.
 * @typedef {import('./core-basics.js').CoreBasics & import('./core-basics.js').CoreHelpers
 *   & import('./settings.js').CoreSettings & import('./settings.js').CoreSettingsForBrowser
 *   & import('./ui-texts.js').CoreImageSizes & import('./extra-modules.js').CoreDeviceModules
 *   & import('./extra-modules.js').CoreMessages & import('./status.js').CoreStatus & import('./status.js').CoreStatusSafety} CoreAreaBasics
 */
/**
 * Area stock: usage, drying, empty spools, types, stocktaking, import, AMS occupancy.
 * @typedef {import('../printing/prints-capture.js').CoreUsageLog & import('../inventory/stock-care.js').CoreDryingAndEmptySpools
 *   & import('../inventory/stock-care.js').CoreEmptySpoolWeight & import('../inventory/variety-profile.js').CoreVarietyProfile
 *   & import('../inventory/stocktaking.js').CoreStocktaking & import('../util/import-export.js').CoreImport
 *   & import('../inventory/ams-occupancy.js').CoreAmsOccupancy & import('../inventory/ams-occupancy.js').CoreAmsDrying} CoreAreaStock
 */
/**
 * Area prints: print files, capture, list, booking, projects, queue, schedule, matching with orders.
 * @typedef {import('../printing/print-files.js').CorePrintFiles & import('../printing/prints-capture.js').CorePrintCapture &
 *   import('../printing/prints-archive.js').CorePrintArchive
 *   & import('../printing/prints-list.js').CorePrintList & import('../printing/prints-rebooking.js').CorePrintRebooking &
 *   import('../printing/prints-list.js').CoreProjectOverview
 *   & import('../printing/queue.js').CoreQueueFiles & import('../printing/queue.js').CoreQueueSend
 *   & import('./schedule.js').CoreSchedule & import('./schedule.js').CorePrinterFit
 *   & import('../printing/queue.js').CoreOrderMatching & import('../printing/next-print.js').CoreNextPrint
 *   & import('../printing/timeline.js').CoreTimeline
 *   & import('../printing/batch-start.js').CoreBatchStart & import('../printing/bed-watch.js').CoreBedGuard
 *   & import('../printing/operator-view.js').CoreOperatorView & import('../printing/reprint.js').CoreReprint
 *   & import('../guests/pickup.js').CorePickup & import('../library/license-hint.js').CoreLicenseHint} CoreAreaPrints
 */
/**
 * Area costs: print costs, calculation, reports, year review.
 * @typedef {import('../printing/print-costs.js').CorePrintCosts & import('../printing/print-costs.js').CoreCalculation
 *   & import('../billing/evaluations.js').CoreEvaluations & import('../billing/evaluations.js').CoreYearReview
 *   & import('../billing/month-review.js').CoreMonthReview & import('../billing/badges.js').CoreBadges & import('../printing/waste.js').CorePrintWaste
 *   & import('../printing/print-refetch.js').CorePrintRefetch} CoreAreaCosts
 */
/**
 * Area purchasing: price history, shopping list, shop search, order suggestion.
 * @typedef {import('../inventory/purchasing.js').CorePriceHistory & import('../inventory/purchasing.js').CoreShoppingList &
 *   import('../inventory/purchasing.js').CorePriceCheck
 *   & import('../inventory/purchasing.js').CoreShopSearch & import('../inventory/purchasing.js').CoreOrderSuggestion} CoreAreaPurchasing
 */
/**
 * Area printers: connections, power and jobs, printer settings.
 * @typedef {import('../printers/printer-connections.js').CorePrinterConnections & import('../printers/printer-connections.js').CorePowerAndJobs
 *   & import('../printers/printer-connections.js').CorePrinterSettings} CoreAreaPrinter
 */
/**
 * Area extra modules: larger modules with their own file (maintenance, library, sales …), Telegram buttons, backups.
 * @typedef {import('./extra-modules.js').CoreExtraModules & import('./extra-modules.js').CoreTelegramButtons
 *   & import('../backup/backups.js').CoreBackups & import('../guests/friends.js').CoreFriends} CoreAreaModules
 */
/**
 * Area routes: handlers for the API that createApiEntry (lib/http/routes-table.js) wires up, one part per subject area.
 * @typedef {import('../labels/labels-routes.js').CoreLabelRoutes & import('../http/routes-sales.js').CoreSalesRoutes
 *   & import('../http/routes-filament-data.js').CoreFilamentDataRoutes & import('../http/routes-spooltags.js').CoreSpoolTagRoutes
 *   & import('../inventory/spool-photo.js').CoreSpoolPhotoRoutes & import('../billing/quote-photos.js').CoreQuotePhotoRoutes
 *   & import('../printers/status-light.js').CoreStatusLightRoutes & import('../inventory/color-mixer.js').CoreColorMixerRoutes
 *   & import('../http/routes-printer.js').CorePrinterRoutes & import('../http/routes-printer.js').CorePrintRoutes & import('../mail/routes-mail.js').CoreMailRoutes
 *   & import('../http/routes-stock.js').CoreTraceRoutes & import('../inventory/variety-profile.js').CoreVarietyRoutes
 *   & import('./ui-texts.js').CoreUiRoutes & import('../printing/print-files.js').CorePrintFileRoutes
 *   & import('../http/routes-stock.js').CoreUsageHistory & import('../inventory/purchasing-routes.js').CorePurchaseRoutes
 *   & import('../backup/backups.js').CoreBackupRoutes & import('../inventory/stock-care.js').CoreEmptySpoolRoutes
 *   & import('../util/import-export.js').CoreImportRoutes & import('../util/shop-orders.js').CoreShopRoutes} CoreAreaRoutes
 */
/**
 * All names in the core except 'late' itself.
 * @typedef {CoreBase & CoreAreaBasics & CoreAreaStock & CoreAreaPrints & CoreAreaCosts & CoreAreaPurchasing
 *   & CoreAreaPrinter & CoreAreaModules & CoreAreaRoutes} CoreContent
 */
/**
 * Late calls: per name a function that only looks it up in the core when called. If the name is a function, it is
 * called with the same arguments; otherwise (module object, value) the call without arguments returns the value.
 * (Without a fixed type, any or Function, the call takes any arguments.)
 * @typedef {{ [K in keyof CoreContent]: 0 extends (1 & CoreContent[K]) ? (...args: any[]) => any
 *   : CoreContent[K] extends (...args: infer A) => infer R ? (...args: A) => R
 *   : CoreContent[K] extends Function ? (...args: any[]) => any : () => CoreContent[K] }} CoreLate
 */
/**
 * Shared store of all core parts: values from server.js (db, HttpError …), the names of the areas and late.
 * Each part describes what it registers as a type ('Core…') in its file (checked with „satisfies“ at Object.assign).
 * @typedef {CoreContent & { late: CoreLate }} Core
 */

/**
 * Late calls (core.late): returns per name a function that only looks it up in the core when called (see CoreLate).
 * Every name asked for here is remembered in `erfragt` and checked after all parts have been created.
 * @param {Record<string, any>} core the core object itself (not the observer)
 * @param {{ name: string, part: string }[]} asked List of the names asked for
 * @param {() => string} currentPart Name of the part currently being created ('' = done)
 * @returns {CoreLate}
 */
function lateCalls(core, asked, currentPart) {
  return /** @type {CoreLate} */ (new Proxy({}, {
    /**
     * Returns per name a function that only looks in the core when called; while creating, the name is remembered.
     * @param {unknown} _target empty proxy target
     * @param {string|symbol} name name asked for
     * @returns {(...args: any[]) => any} Call into the core (without arguments: its value)
     */
    get: (_target, name) => {
      const key = String(name);
      if (currentPart()) asked.push({ name: key, part: currentPart() });
      return (/** @type {any[]} */ ...args) => {
        if (typeof core[key] === 'function') return core[key](...args);
        if (!(key in core)) throw new Error(`Core: ${key} fehlt`);
        if (args.length) throw new Error(`Core: ${key} ist keine Funktion`);
        return core[key];
      };
    },
  }));
}

/**
 * Observer for creation: remembers every name a part reads from the core while it does not exist yet.
 * @param {Record<string, any>} core the core object
 * @param {{ name: string, part: string }[]} read List of the names read too early
 * @param {() => string} currentPart Name of the part currently being created ('' = done)
 * @returns {Record<string, any>} Proxy that goes to the parts
 */
function observer(core, read, currentPart) {
  return new Proxy(core, {
    /**
     * Remembers names a part reads during creation although they do not exist yet; otherwise returns the normal value.
     * @param {Record<string, any>} target core object
     * @param {string|symbol} name name read
     * @param {unknown} recipient Proxy (for Reflect.get)
     * @returns {any} Value from the core
     */
    get: (target, name, recipient) => {
      if (currentPart() && typeof name === 'string' && !(name in target)) read.push({ name, part: currentPart() });
      return Reflect.get(target, name, recipient);
    },
  });
}

/**
 * After all parts have been created: every name read directly or asked for via core.late must now exist in the core, and no part may
 * have directly read a name that only a later part creates (the value would stay undefined forever).
 * @param {Record<string, any>} core the core object
 * @param {{ name: string, part: string }[]} read names read directly too early
 * @param {{ name: string, part: string }[]} asked names asked for via core.late
 * @returns {void}
 * @throws {Error} with all places found, if something does not fit
 */
function checkNames(core, read, asked) {
  const error = [];
  for (const { name, part } of read) {
    error.push(name in core
      ? `${part} liest „${name}“, bevor ein späterer Teil es anlegt – über core.late holen`
      : `${part} liest „${name}“, das kein Teil anlegt (Tippfehler?)`);
  }
  for (const { name, part } of asked) if (!(name in core)) error.push(`${part} holt „${name}“ über core.late, das kein Teil anlegt (Tippfehler?)`);
  if (error.length) throw new Error(`Core: ${error.length} unbekannte Namen:\n  ${error.join('\n  ')}`);
}

/**
 * Core parts in the order in which they are created (intentional: tables, timers, connections). Append new parts at the end.
 * Where a combined part used to stand (spool weights with stocktaking, route basics, area routes), its
 * successors stand in the same place. The order of the other parts is unchanged.
 */
const PARTS = [
  createBasics, createPriceHistory, createHelpers, createSettings, createDevicesModule, createConsumptionLog, createImageSize,
  createPrintCosts, createAmsOccupancy, createPrintFiles, createPrintCapture, createPrintArchive, createQueueFiles,
  createQueueSend, createSchedule, createPrinterFit, createOrderSync, createNextPrint, createTimeline, createReprint, createPickup, createPrintList, createPrintRebooking,
  createProjectOverview, createLicenseHint, createCalculation, createShoppingList, createPriceCheck, createShopSearch, createOrderSuggestion,
  createSettingsForBrowser, createEvaluations, createBackups, createYearReview, createMonthReview, createBadges,
  createDryingAndEmptySpools, createImport, createVarietiesProfile, createStocktaking, createEmptySpoolsWeight, createPrinterConnections,
  createMessages, createAmsDrying, createPrinterSync, createPowerAndOrders, createPrinterSettings, createExtraModules, createStatus,
  createStatusSecurity, createTelegramButtons,
  createLabelsRoutes, createSalesRoutes, createFilamentDataRoutes, createSpooltagRoutes, createSpoolPhotoRoutes, createQuotePhotoRoutes,
  createStatusLightRoutes, createColorMixerRoutes, createPrintWaste, createPrintRefetch,
  createPrinterRoutes, createPrintRoutes, createMailRoutes, createTracebackRoutes, createVarietiesRoutes, createUiRoutes,
  createPrintFileRoutes, createConsumptionHistory, createPurchasingRoutes, createBackupRoutes, createEmptySpoolsRoutes, createImportRoutes,
  createFriends, createBedGuard, createBatchStart, createOperatorView, createShopRoutes, createLayerPreview,
];

/**
 * Create the core of Layerholm: database additions, timers, connections to the printers and all API routes of the core.
 * @param {CoreCtx} ctx Dependencies from server.js
 * @returns {CoreApi}
 */
export function createCore(ctx) {
  const { db, HttpError, today, round2, parseNumber, transaction, getRow, send, readBody, DATA_DIR, PRINTFILES_DIR, trash } = ctx;
  const SHARE_DIR = ctx.SHARE_DIR || path.dirname(PRINTFILES_DIR); // share; PRINTFILES_DIR = its folder „Drucke“
  /** @type {Record<string, any>} */
  const storage = { ctx, db, HttpError, today, round2, parseNumber, transaction, getRow, send, readBody, DATA_DIR, PRINTFILES_DIR, trash, SHARE_DIR,
    timelapse: null, apiEntry: null };
  let current = '';
  /** @type {{ name: string, part: string }[]} */
  const read = [];
  /** @type {{ name: string, part: string }[]} */
  const asked = [];
  storage.late = lateCalls(storage, asked, () => current);
  // The parts get the observer instead of the object itself, so a wrong name is noticed at startup.
  const core = /** @type {Core} */ (observer(storage, read, () => current));
  for (const part of PARTS) {
    current = part.name;
    part(core);
  }
  current = 'createApiEntry';
  const api = createApiEntry(core);
  current = '';
  checkNames(storage, read, asked);
  return api;
}
