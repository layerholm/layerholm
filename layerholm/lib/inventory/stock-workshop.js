// Stock workshop: assembles the smaller stock and workshop functions and distributes their routes –
// print wishes, calibration values, small parts, queue material, humidity in storage, label sheet
// and color swatches, variety numbers. Each function can be switched off under Settings › Features.
import { createStockWorkshopTables } from './stock-workshop-tables.js';
import { createPrintWishes } from '../printing/print-wishes.js';
import { createCalibration } from '../printers/calibration.js';
import { createSmallParts } from './small-parts.js';
import { createQueuesMaterial } from '../printing/queue-material.js';
import { createStockHumidity } from './stock-humidity.js';
import { createLabelSheet } from '../labels/label-sheet.js';
import { createVarieties } from './varieties.js';
import { quietReport } from '../util/util.js';

// The check of guest uploads lives in lib/library/model-check.js; still exported here so that existing imports keep working
export { checkModelFile } from '../library/model-check.js';

/**
 * @typedef {object} WorkbenchDeps
 * @property {import('../core/types.js').Db} db
 * @property {<T>(fn: () => T) => T} transaction
 * @property {() => Record<string, any>} getSettings
 * @property {(table: string, id: number) => any} getRow
 * @property {(kind: string, key: string|null, message: { title: string, hash?: string, text: string }) => any} notify
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {(res: import('node:http').ServerResponse, code: number, body: any) => void} send
 * @property {(req: import('node:http').IncomingMessage) => Promise<any>} readBody
 * @property {(req: import('node:http').IncomingMessage) => string} qrBase base address for QR codes
 * @property {ReturnType<typeof import('../library/library.js').createLibrary>} library
 * @property {(full: string, file: string, opts: { qty: number }) => { ids: number[] }} queueAddFile
 * @property {(key: string) => boolean} featOn
 * @property {(full: string) => any} [slicedPath]
 * @property {{ scan: (file: string) => Promise<{ state: string, detail: string }> }|null} [virusScan]
 * @property {string} DATA_DIR
 * @property {(name: string) => string} [safeName]
 * @property {(spoolId: number) => any} [liveKOf] K value the printer is currently reporting
 * @property {() => any} [filamentDb] filament database (color suggestions for guest wishes)
 * @property {((bytes: number) => boolean)|null} [canWrite] is there enough free space for that many bytes? (lib/db/storage.js)
 * @property {{ onDeleted: (wishId: number) => void, refresh?: (ref: string) => Promise<void>, connected?: () => boolean }|null} [gatewayWishes]
 *   also delete deleted wishes in the guest gateway, fetch the guest's newest state, is it reachable (lib/gateway/gateway-wishes.js)
 * @property {{ retrieve: (userId: number) => Promise<any> }|null} [gatewayInfo] gateway part of the guest information (lib/gateway/gateway-info.js)
 * @property {{ rememberWish: (id: number) => void }|null} [deleteList] deleted wishes survive a restore (lib/db/delete-list.js)
 * @property {{ putRow: Function }} [trash] deleted small parts go here (lib/db/trash.js)
 */
/**
 * What every workbench part gets: the dependencies (with defaults) and notifyQuietly.
 * @typedef {Required<WorkbenchDeps> & { notifyQuietly: (kind: string, key: string|null,
 *   message: { title: string, hash?: string, text: string, formerly?: string, urgent?: boolean }) => Promise<any> }}
 *   StockWorkbenchContext
 */

/** Complete the dependencies with defaults. @param {WorkbenchDeps} deps @returns {StockWorkbenchContext} */
function workbenchContext(deps) {
  const { notify } = deps;
  // notifications are a bonus: if they fail (service unreachable), the actual action must not fail
  const notifyQuietly = (kind, key, message) => quietReport(notify, kind, key, message);
  return { slicedPath: () => false, virusScan: null, safeName: (s) => s, liveKOf: () => null, filamentDb: () => null, deleteList: null, gatewayWishes: null,
    gatewayInfo: null, canWrite: null,
    ...withoutUndefined(deps), notifyQuietly };
}

/** Drop unspecified (undefined) dependencies so that the defaults apply. @param {Record<string, any>} deps @returns {any} */
const withoutUndefined = (deps) => Object.fromEntries(Object.entries(deps).filter(([, value]) => value !== undefined));

/**
 * Workbench: print wishes, calibration values, small parts, humidity, labels, color swatches.
 * Creates the tables on creation and starts the query of the humidity sensors.
 * @param {WorkbenchDeps} deps
 * @returns {{ handle: (req: any, res: any, parts: string[], url: URL, me: any) => Promise<boolean>, status: () => object,
 *   fileFromGateway: (wishId: number, content: Buffer, name: string) => Promise<{ state: string, detail: string|null }> }}
 */
export function createStockWorkshop(deps) {
  const ctx = workbenchContext(deps);
  const { db } = ctx;
  createStockWorkshopTables(db);
  const varieties = createVarieties(ctx);
  const printWishes = createPrintWishes(ctx);
  const calibration = createCalibration(ctx);
  const smallParts = createSmallParts(ctx);
  const queuesMaterial = createQueuesMaterial(ctx, smallParts);
  const stockHumidity = createStockHumidity(ctx);
  const labelSheet = createLabelSheet(ctx, varieties);

  /**
   * Routes of the workbench (wishes, calib, planned/…/parts, parts, humidity, labels, 'sorte').
   * @param {any} req
   * @param {any} res
   * @param {string[]} parts path parts after /api/
   * @param {URL} url
   * @param {any} me logged-in user
   * @returns {Promise<boolean>} true if the request was answered
   */
  async function handle(req, res, parts, url, me) {
    const [resource, action, sub] = parts;
    const id = action && /^\d+$/.test(action) ? Number(action) : null;
    if (resource === 'wishes') return printWishes.handleRoutes(req, res, action, sub, id, url, me);
    if (resource === 'calib') return calibration.handleRoutes(req, res, action, id, url);
    if (resource === 'planned') return queuesMaterial.handleRoutes(req, res, action, sub, id);
    if (resource === 'parts') return smallParts.handleRoutes(req, res, action, sub, id);
    if (resource === 'humidity') return stockHumidity.handleRoutes(req, res, action);
    if (resource === 'labels') return labelSheet.handleRoutes(req, res, action, url);
    if (resource === 'sort-card') return varieties.handleRoutes(req, res, action, sub, id, url);
    return false;
  }

  /**
   * Short status for the status page: open wishes, scarce small parts, latest humidity values.
   * @returns {{ wishes: number, parts_low: number, humidity: object[] }}
   */
  const status = () => ({
    wishes: printWishes.openCount(),
    parts_low: db.prepare('SELECT COUNT(*) AS n FROM parts WHERE min IS NOT NULL AND stock < min').get().n,
    humidity: stockHumidity.statusList(),
  });
  return { handle, status, fileFromGateway: printWishes.fileFromGateway };
}
