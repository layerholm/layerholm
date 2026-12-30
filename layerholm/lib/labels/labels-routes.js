// API routes for labels and QR lids; puts the parts together:
// - labels/…: paper labels (SVG) for parts and spools, QR lids (lib/library/lid.js), compartment labels (lib/labels/compartment-labels.js),
//   own clips (lib/inventory/own-clips.js), preview, label → storage location assignment, delete printed compartment labels
// - caps/…:   state of the lid numbers, look up lids, assign them and delete printed lids (lib/library/lid.js)
// Entry point createLabelRoutes(deps); the core creates them with createLabelsRoutes (lib/core/core.js), wired up in lib/http/routes-table.js.
import { routeHandler, sendBuffer } from '../http/routes-helper.js';
import { createLid } from '../library/lid.js';
import { createOwnClips } from '../inventory/own-clips.js';
import { createCompartmentLabels } from './compartment-labels.js';
import { printerLabelSvg } from './spool-labels.js';
import { createCompartmentCreate } from '../inventory/compartment-create.js';
import { mustExist } from '../http/http-error.js';

const MODEL_3MF_TYPE = 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml';
const SVG_TYPE = 'image/svg+xml; charset=utf-8';

/**
 * @typedef {object} Route
 * @property {import('node:http').IncomingMessage & { me?: object }} req
 * @property {import('node:http').ServerResponse} res
 * @property {string[]} parts path parts after /api/
 * @property {URL} url
 * @property {string} method
 * @property {string} [action] second path part
 * @property {string} [sub] third path part
  * @property {number|null} numericId second path part as a number (otherwise null)
 */

/**
 * @typedef {object} LabelDeps
 * @property {import('../core/types.js').Db} db
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {import('../core/types.js').SendFn} send
 * @property {import('../core/types.js').ReadBodyFn} readBody
 * @property {<T>(fn: () => T) => T} transaction
 * @property {(table: string, id: number) => any} getRow
 * @property {() => string} today
 * @property {string} DATA_DIR
 * @property {(key: string) => boolean} featOn
 * @property {() => any} getSettings
 * @property {(level: string, area: string, text: string) => void} logEvent
  * @property {any} assist helpers for part/spool labels (labelSvg, partLabelSvg)
 * @property {(req: import('../core/types.js').AppRequest) => string} qrBase start of the links in QR codes
 * @property {(spool: object) => string} spoolLabel
 * @property {() => number} capLast last assigned normal lid number
 * @property {() => number} capHeatLast last assigned heat-resistant lid number
 * @property {(no: number, spoolId: number|null) => void} assignCap
 * @property {(url: URL) => number} capHole hub hole in mm
 * @property {number} HEAT0 from this number on (exclusive) lids are heat-resistant
 * @property {string} HOT_DRY_DEFAULT
 */
/**
  * What each label part gets: the dependencies and helpers for sending SVG and 3MF.
 * @typedef {LabelDeps & { sendSvg: (res: any, svg: string) => true, send3mf: (res: any, fileName: string, file: Buffer) => true }} LabelContext
 */

/**
  * Routes for labels and QR lids.
 * @param {LabelDeps} deps
 * @returns {{ handleLabels: (route: Route) => Promise<boolean>, handleCaps: (route: Route) => Promise<boolean> }}
 */
export function createLabelRoutes(deps) {
  /** @type {LabelContext} */
  const ctx = {
    ...deps,
    sendSvg: (res, svg) => sendBuffer(res, { 'Content-Type': SVG_TYPE, 'Cache-Control': 'no-store' }, svg),
    send3mf: (res, fileName, file) => sendBuffer(res, { 'Content-Type': MODEL_3MF_TYPE, 'Content-Disposition': `attachment; filename="${fileName}"` }, file),
  };
  const { getRow, assist, qrBase, sendSvg } = ctx;
  const lid = createLid(ctx);
  const clips = createOwnClips(ctx);
  const compartment = createCompartmentLabels(ctx, clips);
  const compartmentCreate = createCompartmentCreate(ctx);

  /** Label for the finished part as SVG: labels/part.svg?id=<print>. @param {Route} route @returns {true} */
  function partLabel({ req, res, url }) {
    const print = mustExist(getRow('prints', Number(url.searchParams.get('id'))), 'Druck nicht gefunden');
    return sendSvg(res, assist.partLabelSvg(print, qrBase(req)));
  }
  /** Paper label for a spool (62 × 29 mm) as SVG: labels/label.svg?id=<spool>. @param {Route} route @returns {true} */
  function spoolLabelSvg({ req, res, url }) {
    const spool = mustExist(getRow('spools', Number(url.searchParams.get('id'))), 'Rolle nicht gefunden');
    return sendSvg(res, assist.labelSvg(spool, qrBase(req)));
  }

  /** Sticker of a printer as SVG: labels/printer.svg?id=<printer>. @param {Route} route @returns {true} */
  function printerSticker({ req, res, url }) {
    const printer = mustExist(getRow('printers', Number(url.searchParams.get('id'))), 'Drucker nicht gefunden');
    return sendSvg(res, printerLabelSvg(printer, qrBase(req)));
  }

  /** Routes under labels/: action → { method → handler } */
  /** @type {Record<string, Record<string, (route: Route) => any>>} */
  const LABEL_ROUTES = {
    'part.svg': { GET: partLabel },
    'label.svg': { GET: spoolLabelSvg },
    'printer.svg': { GET: printerSticker },
    'cap.3mf': { GET: lid.capLabels },
    'compartment.3mf': { GET: compartment.compartmentLabels },
    map: { GET: compartment.readLabelMapping, PUT: compartment.saveLabelMapping },
    codes: { GET: compartment.listLabelCodes },
    assign: { PUT: compartment.assignLabelsToLocation },
    create: { POST: compartmentCreate.createCompartmentLocations },
    printed: { GET: compartment.listPrintedLabels },
    'preview.svg': { GET: compartment.previewLabel },
    'delete-info': { GET: compartment.labelDeleteInfo },
    delete: { POST: compartment.deleteLabels },
  };

  /** Routes labels/… (own clips under labels/clips). @param {Route} route @returns {Promise<boolean>} */
  async function handleLabels(route) {
    if (route.action === 'clips') return clips.clipRoutes(route);
    const handler = routeHandler(LABEL_ROUTES, route.action, route.method);
    return handler ? handler(route) : false;
  }

  return { handleLabels, handleCaps: lid.handleCaps };
}

/**
  * What createLabelsRoutes adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreLabelRoutes
 * @property {ReturnType<typeof createLabelRoutes>} labelRoutes routes labels/… and caps/… (wired up in lib/http/routes-table.js)
 */
/**
  * Core part: creates the label routes with the dependencies from the core (lid numbers, heat lid, assistant).
 * @param {import('../core/core.js').Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createLabelsRoutes(core) {
  const {
    HttpError, db, send, readBody, transaction, getRow, today, DATA_DIR, logEvent, spoolLabel, getSettings, qrBase, HEAT0, HOT_DRY_DEFAULT, capLast,
    capHeatLast, assignCap, capHole: capGet, assist, functionAn,
  } = core;
  const labelRoutes = createLabelRoutes({ db, HttpError, send, readBody, transaction, getRow, today, DATA_DIR, featOn: (k) => functionAn(k),
    getSettings: () => getSettings(), logEvent, assist, qrBase, spoolLabel, capLast, capHeatLast, assignCap, capHole: capGet, HEAT0, HOT_DRY_DEFAULT });
  Object.assign(core, /** @satisfies {CoreLabelRoutes} */ ({ labelRoutes }));
}
