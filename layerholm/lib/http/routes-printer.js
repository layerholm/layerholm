// Core › API routes for printers, prints and queue (entry in lib/http/routes-table.js).
import { reprintEntryGone } from '../printing/reprint-tables.js';
import { amsOpenAnswerTracked } from '../inventory/spool-undo.js';
import { strayUseOf } from '../printing/prints-capture.js';
import { refetchRoutes } from '../printing/print-refetch.js';
import fs from 'node:fs';
import { errorText } from '../util/util.js';
import path from 'node:path';
import { discoverBambu, discoverOthers, localSubnets, parseSubnet } from '../printers/discover.js';
import { addressParts, registeredPrinters } from '../printers/printer-address.js';
import { printerControlLogged } from '../printers/print-control.js';
import { pieceRoute } from '../printing/piece-texts.js';
import { createSkipRoutes } from '../printers/skip-objects.js';
import { createLockRoutes } from '../printers/printer-lock.js';
import { createMemoRoutes } from '../printers/printer-memo.js';
import { createMovedRoutes } from '../printers/printer-relocate.js';
import { createSensorRoutes } from '../power/printer-sensors.js';
import { storeHints } from '../printing/print-hints.js';
import { amsFilamentCommand } from '../inventory/ams-slot.js';
import { routeHandler, sendBuffer, sendFileStream } from './routes-helper.js';
import { onlyView, lineFor } from '../core/view-visibility.js';
import { cameraGate } from '../camera/camera-gate.js';
import { imageKind, NO_IMAGE_TEXT } from '../util/image-signature.js';
import { mustExist, HttpError, mustChange } from './http-error.js';
import { strictNumber } from '../core/input-values.js';
import { once } from '../db/duplicate-lock.js';
import { CAMERA_LABEL, CAMERA_LOG_AREA } from '../camera/extra-camera.js';
import { createQueueOrder } from '../printing/queue-order.js';
import { startNotes } from '../printing/start-notes.js';
import { pinEntry } from '../printing/queue-pin.js';
import { withoutMoved } from '../printers/printer-relocate.js';
import { allOrNothing, inOneStep } from '../db/all-or-nothing.js';
import { mayStartPrints } from '../printing/may-start.js';
import { SAMPLE_REFUSAL } from '../printers/sample-printer.js';
/**
 * Time of an offline queued booking from the address (new parameter, or the old one that old browser tabs still send).
 * @param {URL} url request address
 * @returns {string|null} the time as sent
 */
function queuedAt(url) { return url.searchParams.get('queued_at'); }

/** this many bytes from the start of the file are enough for the image signature */
const IMAGE_HEAD_BYTES = 16;
/** search for printers on the network: how long to wait when ?ms= is missing */
const DISCOVER_DEFAULT_MS = 6000;
/** allowed minutes for the idle notice and for switching off after idle */
const IDLE_HINT_RANGE_MIN = /** @type {[number, number]} */ ([5, 600]);
const IDLE_OFF_RANGE_MIN = /** @type {[number, number]} */ ([10, 1440]);
/** highest quantity of one queue entry */
const PLANNED_QTY_MAX = 99;
const RATING_RESULTS = ['good', 'flawed', 'failed'];

/** Rating from the input (good, flawed, failed; none = good). @param {any} value @returns {string} @throws {HttpError} 400 on any other word */
const ratingOf = (value) => {
  if (!value) return 'good';
  if (!RATING_RESULTS.includes(value)) throw new HttpError(400, 'Ergebnis: good, flawed oder failed');
  return value;
};
/**
 * Record a print, with double submit (double click) blocked (F9d-10). Prints for a job (job_id) already have their own lock
 * with a more precise message ("already recorded as print #…") and may be recorded again right after deletion.
 * @template T
 * @param {Record<string, any>} body input
 * @param {{ id?: number|string|null }|null|undefined} me signed-in account
 * @param {(body: Record<string, any>) => T} savePrint the actual booking
 * @param {string|null} reserved timestamp from the offline pending list: two identical prints recorded offline are submitted
 *   within milliseconds of each other and are still two prints (F9e-01)
 * @returns {T}
 */
function printNew(body, me, savePrint, reserved) {
  if (body && body.job_id) return savePrint(body); // unknown job_id → 404 in savePrint
  return once(reserved ? `print:${reserved}` : 'print', me, body, () => savePrint(body));
}

/**
 * What createPrinterRoutes registers in the core (for the areas see the core type in lib/core/core.js).
 * @typedef {object} CorePrinterRoutes
 * @property {(cfg: Record<string, any>) => Promise<Buffer>} sharedSnapshot camera image of a printer: if a request is already running, wait for the same one;
 *   if the last image is younger than 8 s, use that.
 * @property {RouteTable} PRINTER_ROUTES
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/types.js').AppRequest} AppRequest */
/** @typedef {import('../core/types.js').JsonBody} JsonBody */
/** @typedef {import('../core/types.js').ApiRoute} ApiRoute */
/** @typedef {import('../core/types.js').RouteTable} RouteTable */
/** @typedef {import('../core/core.js').Core} Core */

/**
 * Camera error text for the response: "view only" accounts and API keys do not see the printer address even in errors
 * (audit run 9, A9d-03 – as with GET printers, A9b-05).
 * @param {string} text error message
 * @param {import('../core/types.js').AppRequest} req request (role)
 * @param {string} [liveTip] address of the live page (Creality K2) if the probe did not recognize it as a live page
 * @returns {string}
 */
function cameraError(text, req, liveTip = '') {
  // only the cause without the address: host names and IPv6 would slip through otherwise (A9e-05)
  if (onlyView(req.me) || (req.me && req.me.api)) return 'Kamerabild nicht abrufbar: Drucker aus oder nicht erreichbar';
  // Creality K2: way to the live image, with the address only for accounts that may see the printer address (like live_url)
  return liveTip ? `${text}. Live-Bild am Drucker: ${liveTip} im Browser öffnen.` : text;
}
/**
 * Camera image error: "live video only" is returned as a value (not an error), everything else as 502.
 * @param {any} e error of the fetch
 * @param {import('../core/types.js').AppRequest} req request (role)
 * @returns {any} the hint or a rejected promise with HttpError (Promise<never>)
 */
function cameraFailure(e, req) {
  return e.kind === 'live_only' ? e : Promise.reject(new HttpError(502, cameraError(e.message, req, e.liveTip)));
}
/**
 * Response "camera only as live video". The address of the live page contains the printer address: only for accounts that may see it.
 * @param {any} e LiveOnlyError
 * @param {import('../core/types.js').AppRequest} req request (role)
 * @returns {{ error: string, live_only: true, live_url?: string }}
 */
function liveOnlyAnswer(e, req) {
  return { error: e.message, live_only: true, ...(onlyView(req.me) || (req.me && req.me.api) ? {} : { live_url: e.liveUrl }) };
}
/** interfaces where the still image is a simple fetch (no video stream): only there does the page ask for "live video only" */
const STILL_IMAGE_IFACES = ['moonraker', 'creality'];
/**
 * Response for GET printer/camera-live: does the printer report "camera only as live video"? For the "open live image" button on tile and printer page.
 * Only printers with a simple still image (Moonraker, Creality without extra camera) are asked; the gate remembers the answer,
 * Bambu printers (video stream via ffmpeg) are left untouched. Only accounts that may see the printer address get the address.
 * @param {Record<string, any>} cfg printer (printerConfig)
 * @param {any} req request (req.me: account)
 * @param {(cfg: Record<string, any>) => Promise<Buffer>} snapshot camera gate
 * @returns {Promise<{ live_only: boolean, live_url?: string }>}
 */
async function cameraLiveBody(cfg, req, snapshot) {
  if (!STILL_IMAGE_IFACES.includes(cfg.iface) || cfg.camera_url || !cfg.ip) return { live_only: false };
  /** @type {any} */
  let failure = null;
  try { await snapshot(cfg); } catch (e) { failure = e; }
  if (!failure || failure.kind !== 'live_only') return { live_only: false }; // image present or other error: no button
  const { live_url: liveUrl } = liveOnlyAnswer(failure, req);
  return { live_only: true, ...(liveUrl ? { live_url: liveUrl } : {}) };
}
// While a smoke alarm runs these three ask a person and refuse everybody else (lib/auth/alarm-guard.js)
/** POST printer/power { on, id, anyway }: the socket of a printer. @param {any} core @param {any} route @returns {Promise<boolean>} */
async function switchPowerRoute(core, { req, res }) {
  if (!core.featOn('power_button')) throw new core.HttpError(403, '„Drucker aus- und einschalten“ ist unter Einstellungen › Funktionen ausgeschaltet');
  const b = await core.readBody(req), id = Number(b.id) || core.mainPrinterId();
  if (b.on) core.security.alarmGuard(req.me, b);
  const done = await core.assist.switchPrinter(!!b.on, id, !!b.anyway);
  const what = b.on ? 'Die Steckdose ist eingeschaltet' : 'Die Steckdose ist ausgeschaltet';
  core.logEvent('warn', 'Steckdose', `${core.printerConfig(id).name}: ${what}${b.anyway && !b.on ? ' (Zustand des Druckers war unklar)' : ''}`, req.me?.name || null);
  return core.reply(res, 200, done);
}
/** Resuming and heating start something, pausing and switching off do not. @param {any} core @param {any} req @param {Record<string, any>} body */
function guardControl(core, req, body) {
  if (body.action === 'resume' || Number(body.value) > 0) core.security.alarmGuard(req.me, body);
}
/** Sending a queue entry: only uploading starts nothing. @param {any} core @param {any} req @param {any} body @returns {any} the body */
function guardStart(core, req, body) {
  if (req.me && !mayStartPrints(req.me)) throw new core.HttpError(403, 'Dafür hat dieses Konto keine Berechtigung');
  if (body.start !== false) core.security.alarmGuard(req.me, body);
  return body;
}

/** Notes of the send dialog with the mark of the bed as it is when the dialog opens. @param {Core} core @param {number} id @param {URL} url */
const sendNotes = (core, id, url) => ({ ...startNotes(core, id, url), mark: core.bedWatch.mark(Number(url.searchParams.get('printer_id'))) });

/**
 * API routes /api/printer/…: camera image, control, AMS slot, raw data, search printers, jobs.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrinterRoutes(core) {
  const {
    HttpError, readBody, db, getRow, logEvent, reply, queryId, mainPrinterId, printerConfig, runtimes, bambuLive, liveWithPower, printersOverview, listJobs,
    fetchJobFile, dismissJob, savePrinterConfig, publicPrinterConfig, assist, featOn, hotendDetection,
  } = core;

  // ---------- Printers ----------
  // Single camera image (for testing in the settings)
  /** Route: current camera image of the printer. @param {ApiRoute} route @returns {Promise<boolean>} */
  async function printerSnapshot({ req, res, url }) {
    const cfg = printerConfig(printerIdParam(url));
    // test=1 (test camera) lifts the pause and minimum interval only for admins – "view only" accounts and API keys never
    const test = url.searchParams.get('test') === '1' && !!req.me && req.me.role === 'admin' && !req.me.api && !onlyView(req.me);
    const image = await sharedSnapshot(cfg, { test }).catch((e) => cameraFailure(e, req));
    if (image instanceof Error) return reply(res, 409, liveOnlyAnswer(image, req)); // camera only as live video: hint instead of error
    const type = imageKind(image); // snapshot() already checked the signature; the content type comes from it, never from the remote end
    if (!type) throw new HttpError(502, NO_IMAGE_TEXT);
    return sendBuffer(res, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, image);
  }
  // A camera image costs a connection to the printer (for H2/X1 even an ffmpeg process). All callers (pages, tablet,
  // Telegram, time-lapse, end-of-print photo) go through the camera gate (lib/camera/camera-gate.js): one request at a time,
  // minimum interval, pause after errors. The test in the settings (test=1) may lift the error pause.
  /**
   * Camera image of a printer through the camera gate.
   * @param {Record<string, any>} cfg printer (printerConfig)
   * @param {{ test?: boolean }} [opt] test: lift the error pause (Settings › test camera)
   * @returns {Promise<Buffer>} JPEG
   */
  function sharedSnapshot(cfg, opt = {}) {
    return cameraGate.image(cfg, opt);
  }
  // Live control: POST printer/control { id, action: pause|resume|stop|nozzle|bed, value } – only with the "live_control" feature
  /** Route: control the printer (pause, resume, cancel, heat). @param {ApiRoute} route @returns {Promise<boolean>} */
  async function controlPrinter({ req, res }) {
    if (!featOn('live_control')) throw new HttpError(403, 'Live-Steuerung ist unter Einstellungen › Funktionen abgeschaltet');
    const body = await readBody(req);
    // Explicit confirmation on the server too: without it no command goes to the printer (the UI asks beforehand)
    if (body.confirm !== true) throw new HttpError(400, 'Bestätige, dass der Befehl an den Drucker gehen soll');
    const printerId = Number(body.id) || mainPrinterId();
    const cfg = printerConfig(printerId);
    if (!cfg.id) throw new HttpError(404, 'Drucker nicht gefunden');
    const runtime = runtimes.get(printerId);
    const who = req.me ? req.me.name : 'Nutzer'; guardControl(core, req, body);
    let result;
    try { result = await printerControlLogged(cfg, runtime ? runtime.conn : null, body, who, logEvent); } catch (e) { throw new HttpError(400, e.message); }
    return reply(res, 200, result);
  }
  // Set an AMS slot (feature "ams_slot_edit", Bambu): send material, color, temperature range to the slot – only on a button press
  /** Route: set an AMS slot on the printer (the AMS slot feature). @param {ApiRoute} route @returns {Promise<boolean>} */
  async function setAmsSlot({ req, res }) {
    if (!featOn('ams_slot_edit')) throw new HttpError(403, '„AMS-Fach vom Handy einstellen“ ist unter Einstellungen › Funktionen ausgeschaltet');
    const body = await readBody(req);
    if (body.confirm !== true) throw new HttpError(400, 'Bestätige, dass die Einstellung an den Drucker gehen soll');
    const printerId = Number(body.id) || mainPrinterId();
    const cfg = printerConfig(printerId);
    if (!cfg.id) throw new HttpError(404, 'Drucker nicht gefunden');
    if (cfg.sample || cfg.iface !== 'bambu') throw new HttpError(400, cfg.sample ? SAMPLE_REFUSAL : 'Fächer einstellen geht nur bei Bambu-Druckern');
    const runtime = runtimes.get(printerId);
    if (!runtime || typeof runtime.conn.commandAnswered !== 'function') throw new HttpError(409, 'Drucker ist nicht verbunden');
    let slot;
    try { slot = amsFilamentCommand(bambuLive(printerId), body); } catch (e) { throw new HttpError(400, e.message); }
    try { await runtime.conn.commandAnswered(slot.command); } catch (e) { throw new HttpError(400, e.message); }
    const { where, type, color, temp } = slot.summary;
    logEvent('warn', 'AMS-Fach', `${cfg.name}: ${where} → ${type} ${color} ${temp.join('–')} °C (${req.me ? req.me.name : 'Nutzer'})`);
    return reply(res, 200, { ok: true, ...slot.summary });
  }
  // Raw data (AMS, nozzles) – for checking how a new model reports its data
  /**
   * Raw data of the printer for troubleshooting (without credentials).
   * @param {number|null} printerId without = main printer
   * @returns {Record<string, any>}
   */
  function printerRawData(printerId) {
    const runtime = runtimes.get(printerId || mainPrinterId());
    // other manufacturers: the translated state (in Bambu format) – no credentials in it
    if (runtime && runtime.iface !== 'bambu') return runtime.conn.raw();
    const p = (runtime && runtime.conn.raw().print) || {};
    return { ams: p.ams || null, device: p.device || null, vt_tray: p.vt_tray || null, vir_slot: p.vir_slot || null, gcode_state: p.gcode_state || null };
  }
  // Search for Bambu printers on the home network (listens for their announcements for a few seconds) – marks those already registered.
  // Klipper, OctoPrint, PrusaLink, Creality: short request to all addresses in the own home network (can be switched off: feature "network_search")
  /**
   * Returns found printers including iface and printer_id (already registered)
   * @param {URL} url ?net=, others=0, ms=
   * @returns {Promise<Record<string, any>[]>} found printers including iface and printer_id (already registered)
   */
  async function discoverPrinters(url) {
    const netArg = url.searchParams.get('net');
    const prefix = netArg ? parseSubnet(netArg) : null;
    if (netArg && !prefix) throw new HttpError(400, 'Netz als privates /24-Netz angeben, z. B. 192.168.178.0/24');
    const others = featOn('network_search') && url.searchParams.get('others') !== '0';
    const [bambus, more] = await Promise.all([discoverBambu(Number(url.searchParams.get('ms')) || DISCOVER_DEFAULT_MS),
      others ? discoverOthers(prefix ? { prefixes: [prefix] } : {}).catch((/** @type {Error} */ e) => {
        console.warn('Druckersuche:', errorText(e));
        return /** @type {Awaited<ReturnType<typeof discoverOthers>>} */ ([]);
      }) : []]);
    const configs = db.prepare('SELECT id FROM printers').all().map((p) => ({ id: p.id, c: printerConfig(p.id) }));
    const bySerial = new Map(/** @type {Array<[string, number]>} */ (configs.map(({ id, c }) => [String(c.serial || '').toUpperCase(), id])).filter(([serial]) => serial));
    const registered = await registeredPrinters(configs.map(({ id, c }) => ({ id, ip: c.ip })));
    const bambuIps = new Set(bambus.map((x) => x.ip));
    const rest = more.filter((x) => !bambuIps.has(addressParts(x.ip).host));
    return [
      ...bambus.map((x) => ({ ...x, iface: 'bambu', printer_id: bySerial.get(x.serial.toUpperCase()) || null })),
      ...await Promise.all(rest.map(async (x) => ({ ...x, serial: '', printer_id: await registered(x.ip) }))),
    ];
  }
  /** Job ID from the third path part. @param {string|undefined} sub @returns {number|null} */
  const jobIdOf = (sub) => (sub && /^\d+$/.test(sub) ? Number(sub) : null);
  /** Printer from ?id= (missing = undefined, then main printer). @param {URL} url @returns {number|undefined} */
  const printerIdParam = (url) => { const id = queryId(url) || undefined; return id ? knownRow(getRow, 'printers', id) : id; };
  /** @type {RouteTable} */
  const PRINTER_ROUTES = {
    // Assign a Bambu chip to a spool
    rfid: {
      GET: ({ res, url }) => reply(res, 200, assist.rfidCandidates(String(url.searchParams.get('uuid') || ''))),
      POST: async ({ req, res, sub }) => (sub === 'create'
        ? reply(res, 200, assist.rfidCreate(String((await readBody(req)).uuid || '')))
        : reply(res, 200, assist.rfidLink(await readBody(req)))),
    },
    // AMS: questions "spool out?" / foreign spool in the slot (feature "ams_import", lib/inventory/ams-adopt.js)
    'ams-open': { GET: ({ res }) => reply(res, 200, assist.amsOpen()), POST: async ({ req, res }) => reply(res, 200, amsOpenAnswerTracked(db, assist)(await readBody(req))) },
    'camera-live': { GET: ({ req, res, url }) => cameraLiveBody(printerConfig(printerIdParam(url)), req, sharedSnapshot).then((b) => reply(res, 200, b)) },
    book: { POST: async ({ req, res }) => { const body = await readBody(req); return reply(res, 200, { html: assist.bookJob(jobOf(getRow, body), ratingOf(body.result)) }); } },
    jobbuttons: { GET: ({ res, url }) => reply(res, 200, assist.bookButtons(queryId(url))) },
    power: { POST: (route) => switchPowerRoute(core, route) }, hms: { POST: hmsRoute }, live: { GET: ({ res, url }) => reply(res, 200, liveWithPower(printerIdParam(url))) },
    snapshot: { GET: printerSnapshot }, list: { GET: ({ req, res }) => reply(res, 200, withoutMoved(printersOverview(), req.me)) },
    lock: createLockRoutes({ db, getRow, HttpError, readBody, reply, logEvent, featOn }),
    note: createMemoRoutes({ db, getRow, readBody, reply, logEvent, featOn }), ...createSensorRoutes(core), // sensors from Home Assistant
    moved: createMovedRoutes({ db, getRow, readBody, reply, logEvent, featOn, runtimes, syncPrinters: () => core.syncPrinters() }),
    // hotends reported by the printer with serial number, position and runtime (hotend list: runtime per assigned hotend)
    hotends: { GET: ({ res }) => reply(res, 200, featOn('hotend_detect') ? hotendDetection.reported() : []), POST: hotendWhereabouts },
    control: { POST: controlPrinter }, 'ams-slot': { POST: setAmsSlot }, skip: createSkipRoutes(core),
    raw: { GET: ({ res, url }) => reply(res, 200, printerRawData(printerIdParam(url))) },
    config: {
      GET: ({ res, url }) => reply(res, 200, publicPrinterConfig(printerIdParam(url))),
      PUT: savePrinterRoute,
    },
    discover: { GET: async ({ res, url }) => reply(res, 200, await discoverPrinters(url)) },
    subnets: { GET: ({ res }) => reply(res, 200, localSubnets().map((x) => `${x.prefix}.0/24`)) },
    jobs: { GET: listPrinterJobs, POST: refetchJobFile, DELETE: dismissPrinterJob },
  };
  /**
   * PUT printer/config (admin only, lib/auth/auth.js): save the connection. A new or changed extra camera is written to the log –
   * without the address itself, because its query often contains the camera's credentials.
   * @param {ApiRoute} route
   * @returns {Promise<boolean>}
   */
  async function savePrinterRoute({ req, res }) {
    const body = await readBody(req);
    const before = String((getRow('printers', Number(body.id) || mainPrinterId() || 0) || {}).camera_url || '');
    const cfg = /** @type {{ id: number, name: string }} public connection data (publicPrinterConfig) */ (savePrinterConfig(body));
    const after = String((getRow('printers', cfg.id) || {}).camera_url || '');
    if (before !== after) logEvent('info', CAMERA_LOG_AREA, after ? `${CAMERA_LABEL} geändert: ${cfg.name}` : `${CAMERA_LABEL} entfernt: ${cfg.name}`, req.me?.name || null);
    return reply(res, 200, cfg);
  }
  /**
   * POST printer/hms/refresh: reload HMS messages. POST printer/hms/text { code, text }: save a custom text for a
   * code without a Bambu text (empty = delete) – admin and workshop (auth.js), not via API key.
   * @param {ApiRoute} route
   * @returns {Promise<boolean>}
   */
  async function hmsRoute({ req, res, sub }) {
    if (sub === 'text') { const body = await readBody(req); return reply(res, 200, assist.setOwnHmsText(body.code, body.text)); }
    if (sub !== 'refresh') return false;
    await assist.refreshHms();
    return reply(res, 200, { ok: true });
  }
  /**
   * POST printer/hotends/remaining { id, answer }: answer the question "hotend … is no longer in the printer – where should it go?"
   * (lib/printers/hotend-detection.js; to stock / defective / disposed / later, or inside / kept). Like all POSTs under printer/ not for "view only" and
   * API key (lib/auth/auth.js).
   * @param {ApiRoute} route
   * @returns {Promise<boolean>}
   */
  async function hotendWhereabouts({ req, res, sub }) {
    if (sub !== 'remaining') return false;
    if (!featOn('hotend_detect')) throw new HttpError(403, 'Hotend-Erkennung ist ausgeschaltet');
    const body = await readBody(req), choice = String(body.answer || ''), hotend = hotendDetection.answer(Number(body.id) || 0, choice);
    const about = ['inside', 'kept'].includes(choice) ? 'noch gemeldet' : 'nicht mehr im Drucker';
    logEvent('info', 'hotends', `Hotend „${hotend.name}“ (#${hotend.id}) ${about}: ${choice}`, req.me?.name || null);
    return reply(res, 200, hotend);
  }
  /** GET printer/jobs: jobs from the printer. @param {ApiRoute} route @returns {boolean} */
  function listPrinterJobs({ res, sub }) {
    if (sub) return false;
    return reply(res, 200, listJobs());
  }
  // Fetch the print file of a job from the printer again: POST printer/jobs/:id/fetch
  /** Fetch the print file of a job from the printer again. @param {ApiRoute} route @returns {Promise<boolean>} */
  async function refetchJobFile({ res, sub, parts }) {
    const jobId = jobIdOf(sub);
    if (!jobId || parts[3] !== 'fetch') return false;
    await fetchJobFile(mustExist(getRow('printer_jobs', jobId), 'Druck vom Drucker nicht gefunden').id, { force: true }); // an unknown job now gives the answer status 404 (A9b-04)
    return reply(res, 200, getRow('printer_jobs', jobId));
  }
  /** DELETE printer/jobs/:id: hide a job. @param {ApiRoute} route @returns {boolean} */
  function dismissPrinterJob({ res, sub, parts }) {
    const jobId = jobIdOf(sub);
    if (!jobId || parts[3]) return false;
    return reply(res, 200, dismissJob(jobId));
  }

  Object.assign(core, /** @satisfies {CorePrinterRoutes} */ ({ sharedSnapshot, PRINTER_ROUTES }));
}

/** What a missing row is called, per table. */
const UNKNOWN_ROW = { printers: 'Drucker nicht gefunden', printer_jobs: 'Druck vom Drucker nicht gefunden', prints: 'Druck nicht gefunden' };
/**
 * The id of a row that exists.
 * @param {(table: string, id: number) => any} getRow
 * @param {keyof typeof UNKNOWN_ROW} table
 * @template {number|null} T
 * @param {T} id
 * @returns {T} the same id
 * @throws {HttpError} 404 if unknown
 */
function knownRow(getRow, table, id) {
  mustExist(getRow(table, /** @type {number} */ (id)), UNKNOWN_ROW[table]);
  return id;
}
/** Job of a booking form. @param {(table: string, id: number) => any} getRow @param {Record<string, any>} body @returns {number} */
const jobOf = (getRow, body) => knownRow(getRow, 'printer_jobs', Number(body.job_id));

/** Move in the order, or fix to a printer. @param {any} parts @param {number} id @param {string} sub @param {JsonBody} body */
const moveOrPin = ({ core, queueOrder }, id, sub, body) => (sub === 'pin' ? pinEntry(core, id, body) : queueOrder.move(id, body.direction));

/** New quantity of a planned print: a whole number, never empty. @param {unknown} value @returns {number} */
function plannedQty(value) {
  const qty = strictNumber(value, 'Anzahl', { min: 1, max: PLANNED_QTY_MAX, whole: true });
  if (qty === null) throw new HttpError(400, 'Anzahl darf nicht leer sein');
  return qty;
}

/**
 * One copy ticked off as printed (1) or taken back (-1): the open quantity and the ticked count move against each other.
 * @param {import('../core/types.js').Db} db
 * @param {number} id
 * @param {unknown} step
 * @returns {void}
 */
function tickCopy(db, id, step) {
  if (step !== 1 && step !== -1) throw new HttpError(400, 'Nur eine Stückzahl auf einmal abhaken');
  // taking back a tick on an entry ticked off as a whole meanwhile would change nothing visible: refused
  const done = db.prepare(`UPDATE planned_prints SET qty = qty - ?, ticked_qty = ticked_qty + ? WHERE id = ? AND qty - ? >= 1 AND ticked_qty + ? >= 0
    AND (? = 1 OR done = 0)`).run(step, step, id, step, step, step);
  if (!done.changes) throw new HttpError(409, 'Der Eintrag hat sich inzwischen geändert. Lade die Seite neu');
}

/**
 * Change the quantity, done flag, priority or hints of a queue entry.
 * @param {import('../core/types.js').Db} db
 * @param {{ setPriority: (id: number, value: unknown) => unknown }} order order (lib/printing/queue-order.js)
 * @param {(key: string) => boolean} featOn Funktionsschalter
 * @param {number} id
 * @param {JsonBody} body qty, tick, done, priority, hints
 * @returns {{ ok: boolean }}
 */
function updatePlanned(db, order, featOn, id, body) {
  mustExist(db.prepare('SELECT 1 FROM planned_prints WHERE id = ?').get(id), 'Eintrag nicht gefunden');
  allOrNothing(db, () => {
    if ('qty' in body) db.prepare('UPDATE planned_prints SET qty = ? WHERE id = ?').run(plannedQty(body.qty), id);
    if ('tick' in body) tickCopy(db, id, body.tick);
    if ('done' in body) db.prepare('UPDATE planned_prints SET done = ? WHERE id = ?').run(body.done ? 1 : 0, id);
    if ('priority' in body) order.setPriority(id, body.priority);
    if ('hints' in body) storeHints(db, featOn, id, body.hints);
  });
  return { ok: true };
}

/**
 * What createPrintRoutes registers in the core (for the areas see the core type in lib/core/core.js).
 * @typedef {object} CorePrintRoutes
 * @property {(body: JsonBody) => Record<string, any>} saveIdleConfig set the idle notice and automatic switch-off.
 * @property {() => string[]} failReasons
 * @property {() => { items: DbRow[]; review: number; running: number; }} printReview
 * @property {(route: ApiRoute) => Promise<boolean>} printRoutes /api/prints/…
 * @property {(route: ApiRoute) => Promise<boolean>} plannedRoutes /api/planned/… (queue)
 */
/** Booked prints that run or wait for a rating; end_unseen 1 = the app did not see how the print ended */
const REVIEW_SQL = `SELECT id, name, review, EXISTS(SELECT 1 FROM printer_jobs j WHERE j.print_id = prints.id AND j.end_unseen = 1) AS end_unseen
  FROM prints WHERE review > 0 ORDER BY review DESC, id DESC`;

/** Cost preview of a print, plus printer reports on spools it does not name. @param {Function} cost @param {Parameters<typeof strayUseOf>[0]} deps @param {object} body */
const previewOf = (cost, deps, body) => ({ ...cost(body), other_reports: strayUseOf(deps, body) });

/**
 * API routes for idle, failed prints, rating, prints (image, time-lapse, photo, events) and queue.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrintRoutes(core) {
  const {
    HttpError, db, getRow, readBody, PRINTFILES_DIR, reply, setSettingValue, computeCost, safeName, REASONS, THUMB_DIR, savePrint, ARCHIVE_DIR, isSliced, slicedPath,
    queueAddFile, queueUpload, queueLink, queueSend, printStats, PRINTS_DEFAULT_LIMIT, listPrints, updatePrint, deletePrint, jobEvents, assist, library, spoolLabel,
    timelapse: timelapse,
  } = core;
  const queueOrder = createQueueOrder({ db, HttpError, featOn: (/** @type {string} */ k) => core.featOn(k) });

  // ---------- Idle, failed prints, rating ----------
  /**
   * Minutes from the input, otherwise error 400 with errorText.
   * @param {any} value
   * @param {[number, number]} range allowed range
   * @param {string} errorText
   * @returns {number}
   */
  function rangedMinutes(value, [lo, hi], errorText) {
    const minutes = Math.round(Number(value));
    if (!(minutes >= lo && minutes <= hi)) throw new HttpError(400, errorText);
    return minutes;
  }
  /**
   * Set the idle notice and automatic switch-off.
   * @param {JsonBody} body min, off_min, off
   * @returns {Record<string, any>} settings afterwards (assist.idleConfig)
   */
  const saveIdleConfig = inOneStep(db, function saveIdleConfig(body) {
    if ('min' in body) setSettingValue('idle_min', rangedMinutes(body.min, IDLE_HINT_RANGE_MIN, 'Leerlauf-Hinweis: 5 bis 600 min'));
    if ('off_min' in body) setSettingValue('idle_off_min', rangedMinutes(body.off_min, IDLE_OFF_RANGE_MIN, 'Abschalten nach: 10 bis 1440 min'));
    if ('off' in body) setSettingValue('idle_off', body.off ? 1 : 0);
    return assist.idleConfig();
  });
  // Reasons for failed prints: fixed ones + all that were already used ("Other" always last)
  /** Reasons entered so far for failed prints (for the selection). @returns {string[]} */
  function failReasons() {
    const used = db.prepare("SELECT fail_reason AS r, COUNT(*) AS n FROM prints WHERE fail_reason IS NOT NULL AND fail_reason <> '' GROUP BY fail_reason ORDER BY n DESC")
      .all().map((x) => x.r);
    const fixed = REASONS.filter((x) => x !== 'Sonstiges');
    return [...new Set([...fixed, ...used.filter((x) => x !== 'Sonstiges'), 'Sonstiges'])];
  }
  // running prints and prints to be rated (booked at start)
  /** Prints that still need rating, including counters. @returns {{ items: DbRow[], review: number, running: number }} */
  function printReview() {
    const items = db.prepare(REVIEW_SQL).all();
    return { items, review: items.filter((x) => x.review === 1).length, running: items.filter((x) => x.review === 2).length };
  }

  // ---------- Prints ----------
  /** GET prints/:id/thumb: thumbnail. @param {ApiRoute} route @returns {true} */
  function printThumb({ res, numericId }) {
    const print = getRow('prints', numericId);
    const file = print && print.thumb && /^[\w.-]+\.png$/.test(print.thumb) ? path.join(THUMB_DIR, print.thumb) : null;
    if (!file || !fs.existsSync(file)) throw new HttpError(404, 'Kein Vorschaubild');
    return imageFileSend(res, file);
  }
  /**
   * Saved image (preview from the print file, photo at end of print) is delivered only with a real image signature; the content type comes
   * from the signature. The print file comes from the printer (PrusaLink: any refs.download address) – its content is not trustworthy.
   * @param {any} res
   * @param {string} file
   * @returns {true}
   */
  function imageFileSend(res, file) {
    const head = Buffer.alloc(IMAGE_HEAD_BYTES);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, head, 0, IMAGE_HEAD_BYTES, 0); } finally { fs.closeSync(fd); }
    const type = imageKind(head);
    if (!type) throw new HttpError(502, 'Das gespeicherte Bild ist kein gültiges Bild');
    return sendFileStream(res, { 'Content-Type': type, 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff' }, file);
  }
  /** GET prints/:id/timelapse: time-lapse video. @param {ApiRoute} route @returns {true} */
  function printTimelapse({ res, numericId }) {
    const file = mustExist(timelapse && timelapse.videoPath(numericId), 'Kein Zeitraffer');
    return sendFileStream(res, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(file).size, 'Cache-Control': 'max-age=86400' }, file);
  }
  /** GET prints/:id/photo: photo at end of print. @param {ApiRoute} route @returns {true} */
  function printPhoto({ res, numericId }) {
    const file = mustExist(assist.photoPath(numericId), 'Kein Foto');
    return imageFileSend(res, file);
  }
  // Timeline of a print (via the job it was booked from)
  /** Events of the job for a print (timeline). @param {number} printId @returns {Record<string, any>[]} */
  function printEvents(printId) {
    const job = db.prepare('SELECT id FROM printer_jobs WHERE print_id = ? ORDER BY id DESC').get(knownRow(getRow, 'prints', printId));
    return job ? jobEvents(job.id) : [];
  }
  /** @type {RouteTable} */
  const PRINT_DETAIL_ROUTES = {
    thumb: { GET: printThumb },
    timelapse: { GET: printTimelapse },
    photo: { GET: printPhoto }, ...refetchRoutes(core, reply, readBody),
    rate: { POST: async ({ req, res, numericId }) => reply(res, 200, { html: assist.ratePrint(knownRow(getRow, 'prints', numericId), ratingOf((await readBody(req)).result)) }) },
  };
  // Always paged: without ?limit at most PRINTS_DEFAULT_LIMIT newest prints (all would be many MB per
  // request after years). With ?limit (up to PRINTS_LIMIT_MAX), ?offset, ?pj, ?dr (printer), ?f, ?review, ?id filtered. The CSV export reads
  // all directly via listPrints().
  /** Print list for the request (for "view only" without business data). @param {AppRequest} req @param {URL} url @returns {Record<string, any>[]} */
  function listPrintsFor(req, url) {
    const sp = url.searchParams;
    // Prints of a project (?pj=<number>) always complete – the project page shows and sums all of them. Only with a
    // real project number: otherwise ?pj=x would defeat the page limit without filtering anything
    const limit = Number(sp.get('limit')) > 0 ? sp.get('limit') : /^\d+$/.test(sp.get('pj') || '') ? 0 : PRINTS_DEFAULT_LIMIT;
    const opts = { limit, offset: sp.get('offset'), pj: sp.get('pj') || '', f: sp.get('f') || '', review: sp.get('review') === '1', id: sp.get('id'),
      dr: sp.get('dr') || '', r: sp.get('r') || '', mat: sp.get('mat') || '', q: sp.get('q') || '' };
    const list = listPrints(opts);
    // "view only": without sale price, margin, "for whom" and notes (lib/core/view-visibility.js)
    return list.map((row) => lineFor(row, req.me));
  }
  /** /api/prints/… @param {ApiRoute} route @returns {Promise<boolean>} */
  async function printRoutes(route) {
    const { req, res, url, method, action, sub, numericId: id } = route;
    const detail = id ? routeHandler(PRINT_DETAIL_ROUTES, sub, method) : null;
    if (detail) return detail(route);
    if (id !== null && sub === 'events' && method === 'GET') return reply(res, 200, printEvents(id));
    if (method === 'GET' && !action) return reply(res, 200, listPrintsFor(req, url));
    if (method === 'GET' && action === 'stats') {
      const sp = url.searchParams;
      return reply(res, 200, printStats(Object.fromEntries(['pj', 'f', 'dr', 'r', 'mat', 'q'].map((k) => [k, sp.get(k) || '']))));
    }
    if (method === 'POST' && action === 'preview') { const body = await readBody(req); return reply(res, 200, previewOf(computeCost, { db, getRow, spoolLabel }, body)); }
    if (method === 'POST' && !action) { const body = await readBody(req); return reply(res, 201, printNew(body, req.me, savePrint, queuedAt(url))); }
    if (method === 'PUT' && id) return reply(res, 200, updatePrint(id, await readBody(req)));
    if (method === 'DELETE' && id) return reply(res, 200, deletePrint(id, url.searchParams.get('restore') === '1'));
    return false;
  }
  // ---------- Queue (planned prints) ----------
  // schedule from the release/archive: put the whole file into the queue
  /**
   * Returns the new entry (id, ids)
   * @param {JsonBody} body file (optional), qty, project_id, plate
   * @returns {Record<string, any>} new entry (id, ids)
   */
  function planFromBody(body) {
    const file = String(body.file || '');
    const src = file ? path.join(PRINTFILES_DIR, safeName(file)) : null;
    if (!src || !fs.existsSync(src)) return assist.addPlanned(body);
    const added = queueAddFile(src, file, { qty: body.qty, projectId: body.project_id ? Number(body.project_id) : null, plate: body.plate || null });
    return { id: added.ids[0], ids: added.ids };
  }
  // from the print archive into the queue (only printable, sliced files)
  /**
   * Put a file from the print archive into the queue.
   * @param {JsonBody} body file, qty
   * @returns {{ ids: number[], file: string, plates: number }}
   */
  function planFromArchive(body) {
    const name = path.basename(String(body.file || ''));
    if (!name || !isSliced(name)) throw new HttpError(400, 'Dazu gibt es keine druckbare geslicte Datei im Archiv');
    return queueAddFile(path.join(ARCHIVE_DIR, name), name, { qty: body.qty });
  }
  // from the model library (only sliced print files)
  /**
   * Put a model from the library into the queue.
   * @param {JsonBody} body id (model), qty
   * @param {JsonBody} body id (model), qty
   */
  function planFromLibrary(body) {
    const modelFile = library.fileOf(Number(body.id));
    if (!modelFile || !slicedPath(modelFile.full)) throw new HttpError(400,
      'Diese Datei ist nicht geslict. Erst im Slicer slicen, dann die geslicte Datei (.gcode.3mf) hochladen');
    const added = queueAddFile(modelFile.full, modelFile.file, { qty: body.qty });
    // remember the model: the bill of materials (required material) then also applies to this entry
    for (const plannedId of added.ids) db.prepare('UPDATE planned_prints SET model_id = ? WHERE id = ?').run(Number(body.id), plannedId);
    return added;
  }
  // Also delete the entry's material – otherwise a new entry with a reused number inherits the small parts
  /** Delete a queue entry. @param {number} id @returns {{ ok: boolean }} */
  function deletePlanned(id) {
    reprintEntryGone(db, id); mustChange(db.prepare('DELETE FROM planned_prints WHERE id = ?').run(id), 'Eintrag nicht gefunden');
    try { db.prepare('DELETE FROM planned_parts WHERE planned_id = ?').run(id); } catch { /* table missing (older database) */ }
    return { ok: true };
  }
  /** /api/planned/… (queue) @param {ApiRoute} route @returns {Promise<boolean>} */
  async function plannedRoutes({ req, res, url, method, action, sub, numericId: id }) {
    if (action === 'count' && method === 'GET') return reply(res, 200, { open: db.prepare('SELECT COUNT(*) AS n FROM planned_prints WHERE done = 0').get().n }); // tab badge
    if (!action && method === 'GET') return reply(res, 200, assist.plannedList(url.searchParams.get('project_id') ? Number(url.searchParams.get('project_id')) : null));
    if (!action && method === 'POST') return reply(res, 201, planFromBody(await readBody(req)));
    if (action === 'upload' && method === 'POST') return reply(res, 201, await queueUpload(req, url));
    if (id && method === 'GET' && (sub === 'link' || sub === 'notes')) return reply(res, 200, sub === 'link' ? queueLink(id) : sendNotes(core, id, url));
    if (id && sub === 'send' && method === 'POST') return reply(res, 200, await queueSend(id, guardStart(core, req, await readBody(req))));
    if (action === 'from-archive' && method === 'POST') return reply(res, 201, planFromArchive(await readBody(req)));
    if (action === 'from-library' && method === 'POST') return reply(res, 201, planFromLibrary(await readBody(req)));
    if (id && sub === 'pieces') return reply(res, 200, await pieceRoute(core, { method, me: req.me, id, body: () => readBody(req) }));
    if (id && (sub === 'move' || sub === 'pin') && method === 'POST') return reply(res, 200, moveOrPin({ core, queueOrder }, id, sub, await readBody(req)));
    if (id && method === 'PUT') return reply(res, 200, updatePlanned(db, queueOrder, (/** @type {string} */ key) => core.featOn(key), id, await readBody(req)));
    if (id && method === 'DELETE') return reply(res, 200, deletePlanned(id));
    return false;
  }

  Object.assign(core, /** @satisfies {CorePrintRoutes} */ ({ saveIdleConfig, failReasons, printReview, printRoutes, plannedRoutes }));
}
