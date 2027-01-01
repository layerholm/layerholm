// Core › printer connections: monitoring (MQTT/HTTP), runtimes, reconciliation, power and jobs, printer settings
// (see lib/core/core.js).
import { HttpError } from '../http/http-error.js';
import { controlCaps } from './print-control.js';
import { cameraUrlCheck } from '../camera/extra-camera.js';
import { certificateForgotten, certificateListBroken } from './printer-certificate.js';
import { summarize as summarizePrinter } from './printer-state.js';
import { createConnection, ifaceOf, isConfigured as printerReady, IFACES } from './adapters/index.js';
import { PRINTER_MODELS, missingFields, serialRow, keepSerialApart } from './printer-types.js';
import { DEFAULT_SPOOL_G, TZ, escHtml, errorText, brokenAddress } from '../util/util.js';
import { MS_PER_MINUTE, MS_PER_HOUR } from '../util/time-units.js';
import { createPower } from '../power/power.js';
import { watchOutletOwners } from '../power/outlet-owner.js';
import { createOrders } from '../printing/orders.js';
import { subscribeSocket } from './printer-listener.js';
import { printerType } from './printer-types.js';
import { toolPlaces } from './hotend-slot.js';
import { lockedPrinters } from './printer-lock.js';
import { overdueTasks } from './printer-hints.js';
import { memoOf } from './printer-memo.js';
import { startRelocate, movedOf, forgetMoveStamp } from './printer-relocate.js';
import { createHotendDetection, nozzlesWithNames } from './hotend-detection.js';
import { inOneStep } from '../db/all-or-nothing.js';
import { removeMisfitUnits } from '../db/slot-place.js';
import { emptyRecords } from './empty-record.js';
import { isStandardUnit } from '../core/terms.js';
import { sampleConnection, SAMPLE_REFUSAL } from './sample-printer.js';
import { isSample, sampleIds } from '../db/sample-marks.js';

/**
 * What createPrinterConnections registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CorePrinterConnections
 * @property {() => number | null} mainPrinterId
 * @property {(pid?: number | null) => PrinterCfg} printerConfig Connection data of a printer (without printer: empty default).
 * @property {(pid: number | null) => string} roleOf
 * @property {(role: string) => number | null} pidOfRole Printer for a power role.
 * @property {Map<any, any>} runtimes
 * @property {() => void} syncPrinters Adapt connections to the printer list: stop removed/changed ones, start new ones.
 * @property {(pid: number) => Record<string, any>} connOf
 * @property {() => PrinterRuntime | null} rtMain Runtime of the main printer.
 * @property {(pid?: number | null) => Record<string, any>} bambuLive
 * @property {() => Record<string, any>[]} allLastAms Last reported AMS of all printers.
 * @property {Set<string>} ACTIVE
 * @property {(k: string) => DbRow | undefined} jobByKey Job on the printer by its key.
 * @property {(pid: number | null) => string} prTag
 * @property {(pid: number | null) => DbRow[]} unitsOf
 * @property {(ams: Record<string, any>[], pid?: number | null) => Map<any, DbRow>} amsToApp
 * @property {ReturnType<typeof createHotendDetection>} hotendDetection Assign hotends by serial number (lib/printers/hotend-detection.js)
 */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {import('../core/core.js').PrinterCfg} PrinterCfg */
/** @typedef {import('../core/core.js').PrinterRuntime} PrinterRuntime */
/** @typedef {import('../core/core.js').ConnOpts} ConnOpts */
/** @typedef {import('../core/core.js').PowerApi} PowerApi */

/**
 * A unit saved without a printer belongs to the main printer. Once that one is connected, write its number down:
 * another main printer later must not take the unit (and the filament booked from it) with it.
 * @param {import('../core/types.js').Db} db
 * @param {DbRow[]} units
 * @param {number|null} main
 * @returns {DbRow[]}
 */
function pinUnits(db, units, main) {
  if (!units.some((u) => u.printer_id == null) || !db.prepare("SELECT 1 FROM printers WHERE id = ? AND COALESCE(ip, '') <> ''").get(main)) return units;
  db.prepare('UPDATE ams_units SET printer_id = ? WHERE printer_id IS NULL').run(main);
  return units.map((u) => ({ ...u, printer_id: u.printer_id ?? main }));
}

/** Printers that get a connection: those with an address, and the sample printers (which get a stand-in). @param {any} db */
function wantedPrinters(db) {
  const samples = sampleIds(db, 'printers');
  const rows = db.prepare('SELECT id, ip FROM printers WHERE active = 1').all();
  return { samples, want: new Set(rows.filter((/** @type {any} */ p) => samples.has(p.id) || String(p.ip || '') !== '').map((p) => p.id)) };
}
/** Stand-in of a sample printer with the rolls the app has in its unit. @param {any} db @param {any} cfg */
const sampleFakeConn = (db, cfg) => sampleConnection(cfg, () => db.prepare(`SELECT s.ams_slot AS slot, s.material, s.color_hex AS color FROM spools s
  JOIN ams_units u ON u.id = s.ams_unit_id WHERE u.printer_id = ?`).all(cfg.id));
/** Runtime of a sample printer: nothing is started. @param {any} rt @param {any} cfg @param {any} db */
const sampleRuntime = (rt, cfg, db) => Object.assign(rt, { sample: true, conn: sampleFakeConn(db, cfg) });
/** A sample printer gets no address or access data. @param {any} db @param {any} HttpError @param {number} pid @param {Record<string, any>} body */
function refuseSampleAddress(db, HttpError, pid, body) {
  if (isSample(db, 'printers', pid) && ['ip', 'serial', 'code', 'camera_url'].some((k) => String(body[k] ?? '').trim())) {
    throw new HttpError(400, SAMPLE_REFUSAL);
  }
  return body;
}
/**
 * Connection data of a sample printer: no address and no access data, whatever the row holds, so no path can reach a device.
 * @param {PrinterCfg} cfg
 * @returns {PrinterCfg}
 */
const sampleConfig = (cfg) => ({ ...cfg, ip: '', serial: '', code: '', login: '', camera_url: '', fetch: false, sample: true });

/**
 * Connection data from a row of the table printers.
 * @param {DbRow} row
 * @param {boolean} camera feature "extra_camera" is on (otherwise no extra camera)
 * @returns {PrinterCfg}
 */
function configOfRow(row, camera) {
  const p = serialRow(row), iface = ifaceOf(p);
  return { id: p.id, name: p.name, model: p.model || IFACES[iface].defaultModel, own_model: p.model || '', iface, login: String(p.login || '').trim(),
    ip: String(p.ip || '').trim(), serial: String(p.serial || '').trim(), code: String(p.code || '').trim(), enabled: !!p.live && !!p.active, fetch: !!p.fetch,
    track_switch: p.track_switch || '', camera_url: camera ? String(p.camera_url || '').trim() : '' };
}

/**
 * Monitor printers: one connection per active printer (MQTT or HTTP depending on the interface) and its runtime data
 * (runtimes), assignment of the printer AMS to the app units.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrinterConnections(core) {
  const { db, getRow, spoolLabel, getAms } = core;
  // Parts that are created later: looked up at call time (modules like assist return from the call without arguments)
  const { trackDrying, trackJob, bedNote, featOn, assist: getAssist, timelapse: getTimelapse } = core.late;

  // ---------- Monitor printers (MQTT, read only), one or more printers, each with its own connection ----------
  // Main printer = first active printer with an IP: the default where no printer is named. Nothing stored may depend on it.
  /** ID of the main printer (first active printer) or null. @returns {number|null} */
  const mainPrinterId = () => {
    const r = db.prepare("SELECT id FROM printers WHERE active = 1 AND COALESCE(ip, '') <> '' ORDER BY id LIMIT 1").get()
      || db.prepare('SELECT id FROM printers WHERE active = 1 ORDER BY id LIMIT 1').get() || db.prepare('SELECT id FROM printers ORDER BY id LIMIT 1').get();
    return r ? r.id : null;
  };
  /**
   * Connection data of a printer (without printer: empty default).
   * @param {number|null} [pid] without = main printer
   * @returns {PrinterCfg}
   */
  const printerConfig = (pid = mainPrinterId()) => {
    const p = pid ? getRow('printers', pid) : null;
    if (p && isSample(db, 'printers', p.id)) return sampleConfig(configOfRow(p, false));
    return p ? configOfRow(p, featOn('extra_camera'))
      : { id: null, name: '', model: 'H2C', iface: 'bambu', login: '', ip: '', serial: '', code: '', enabled: false, fetch: false, camera_url: '' };
  };
  // Printers without AMS (other makers): one slot for the printer spool per printer; the spool in it is shown by the live view
  /**
   * Returns the AMS unit of the spool-on-printer slot.
   * @param {number} pid
   * @returns {DbRow|null} AMS unit of the spool-on-printer slot
   */
  function extUnitOf(pid) {
    const u = unitsOf(pid).find((x) => /extern/i.test(x.type || '') || /extern|spule am drucker/i.test(x.name || ''));
    if (u) return u;
    if (printerConfig(pid).model === 'U1') return null; // one holder per tool head, none besides them; an existing unit stays
    const sort = (db.prepare('SELECT COALESCE(MAX(sort),0) AS m FROM ams_units').get().m) + 10;
    db.prepare("INSERT INTO ams_units (name, type, slots, sort, printer_id) VALUES ('Spule am Drucker', 'Extern', 1, ?, ?)").run(sort, pid);
    return unitsOf(pid).find((x) => /extern/i.test(x.type || '')) || null;
  }
  /** Spool on the printer (for printers without AMS). @param {number} pid @returns {{ type?: string, color?: string, name?: string, none?: boolean }|null} */
  const spoolAtPrinter = (pid) => {
    const u = extUnitOf(pid);
    if (!u) return { none: true };
    const s = db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = 1 AND status <> 'empty'").get(u.id);
    return s ? { type: s.material || '', color: s.color_hex || '', name: spoolLabel(s) } : null;
  };
  // Power role of a printer outlet: always with the number, so it stays with its printer (lib/power/outlet-owner.js)
  /** Role of a printer's power outlet, empty without a printer. @param {number|null} pid @returns {string} */
  const roleOf = (pid) => (pid ? `${isSample(db, 'printers', pid) ? 'sample' : 'printer'}:${pid}` : ''); // no outlet for a sample printer
  /** Printer for a power role. @param {string} role @returns {number|null} */
  const pidOfRole = (role) => (/^printer:\d+$/.test(role || '') ? Number(role.slice(8)) : null);
  // printer ID → { pid, iface, conn, lastSeen, dryingSince, lastAms }; conn = connection from printer-adapters (Bambu, Moonraker, OctoPrint, PrusaLink)
  const runtimes = new Map();
  // Assign hotends by serial number (Bambu H2C, feature "hotend_detect"), asked on every message, writes only changes
  const hotendDetection = createHotendDetection({ db, featOn: (k) => featOn(k) });
  /** Adapt connections to the printer list: stop removed/changed ones, start new ones. @returns {void} */
  function syncPrinters() {
    const { samples, want } = wantedPrinters(db);
    // stop removed printers and those with a changed interface
    for (const [pid, rt] of runtimes) if (!want.has(pid) || rt.iface !== printerConfig(pid).iface || !!rt.sample !== samples.has(pid)) { rt.conn.stop(); runtimes.delete(pid); }
    for (const pid of want) {
      if (runtimes.has(pid)) continue;
      const cfg = printerConfig(pid);
      const rt = { pid, iface: cfg.iface, lastSeen: { state: null, name: null, key: null }, dryingSince: new Map(), lastAms: [] };
      if (samples.has(pid)) { runtimes.set(pid, sampleRuntime(rt, cfg, db)); continue; }
      if (cfg.iface !== 'bambu') extUnitOf(pid);
      // Creality: WebSocket with a listener for diagnostics (lib/printers/printer-listener.js), the connection itself stays unchanged
      const WebSocketImpl = cfg.iface === 'creality' ? subscribeSocket(pid) : undefined;
      rt.conn = createConnection(cfg, /** @type {ConnOpts} */ ({ getConfig: () => printerConfig(pid), getSpool: () => spoolAtPrinter(pid), feat: (k) => featOn(k),
        ...(WebSocketImpl ? { WebSocketImpl } : {}),
        onReport: (/** @type {Record<string, any>} Report of the printer */ raw) => reportEvaluate(raw, rt, pid, cfg.iface) }));
      runtimes.set(pid, rt);
      rt.conn.start();
    }
  }
  /**
   * Evaluates every report of a printer: job, drying, helpers, hotend detection (Bambu only) and time-lapse.
   * @param {Record<string, any>} raw Report of the printer
   * @param {any} rt Runtime of the printer (pid, lastSeen, dryingSince, lastAms)
   * @param {number} pid Printer
   * @param {string} iface Interface when connecting
   * @returns {void}
   */
  function reportEvaluate(raw, rt, pid, iface) {
    trackJob(raw, rt);
    bedNote(raw, pid);
    trackDrying(raw, rt);
    getAssist().onReport(raw, pid);
    if (iface === 'bambu') hotendDetection.report(pid, printerConfig(pid).model, raw);
    const timelapse = getTimelapse();
    if (timelapse) timelapse.tick(pid, raw && raw.print ? raw.print.gcode_state : null);
  }
  // Connection of a printer (also without a running connection, e.g. fetching a file while monitoring is switched off)
  /**
   * Returns the connection (printer-adapters: start, stop, live, fetchFile, snapshot …)
   * @param {number} pid
   * @returns {Record<string, any>} Connection (printer-adapters: start, stop, live, fetchFile, snapshot …)
   */
  const connOf = (pid) => (runtimes.get(pid) || {}).conn || (isSample(db, 'printers', pid) ? sampleFakeConn(db, printerConfig(pid)) : createConnection(printerConfig(pid),
    /** @type {ConnOpts} */ ({ getConfig: () => printerConfig(pid), getSpool: () => spoolAtPrinter(pid), feat: (k) => featOn(k), onReport: null })));
  /** Runtime of the main printer. @returns {PrinterRuntime|null} */
  const rtMain = () => runtimes.get(mainPrinterId()) || null;
  // Live state of a printer (without a connection: empty state with a hint)
  /**
   * Returns the live state (fields depend on the interface)
   * @param {number|null} [pid]
   * @returns {Record<string, any>} Live state (fields depend on the interface)
   */
  function bambuLive(pid = mainPrinterId()) {
    const rt = pid ? runtimes.get(pid) : null;
    if (rt) return rt.conn.live();
    const c = printerConfig(pid);
    return { configured: printerReady(c), enabled: c.enabled, iface: c.iface, status: 'off', error: missingFields(c.iface, c) || null, since: null, last_msg_at: null,
      ...summarizePrinter({}) };
  }
  /** Last reported AMS of all printers. @returns {Record<string, any>[]} */
  const allLastAms = () => [...runtimes.values()].flatMap((rt) => rt.lastAms);
  // Print states in which a job is running
  const ACTIVE = new Set(['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']);
  /**
   * Job on the printer by its key.
   * @param {string} k task_key
   * @returns {DbRow|undefined}
   */
  const jobByKey = (k) => db.prepare('SELECT * FROM printer_jobs WHERE task_key = ?').get(k);
  // with several printers: " · name" in messages
  /** Suffix " · printer name" for messages, only with several printers. @param {number|null} pid @returns {string} */
  const prTag = (pid) => (runtimes.size > 1 && pid ? ` · ${(getRow('printers', pid) || {}).name || 'Drucker'}` : '');
  // Assign the printer AMS in order to the app units of the same type (as in the live view)
  // only the app units of this printer (without printer assignment = main printer)
  /** AMS units of a printer (without assignment they belong to the main printer). @param {number|null} pid @returns {DbRow[]} */
  const unitsOf = (pid) => { const main = mainPrinterId(); return pinUnits(db, getAms(), main).filter((u) => (u.printer_id ?? main) === (pid ?? main)); };
  /**
   * Returns the AMS ID of the printer → app unit.
   * @param {Record<string, any>[]} ams AMS from the report
   * @param {number|null} [pid]
   * @returns {Map<any, DbRow>} AMS ID of the printer → app unit
   */
  function amsToApp(ams, pid = mainPrinterId()) {
    const units = unitsOf(pid);
    const std = units.filter((u) => isStandardUnit(u.type)), ht = units.filter((u) => /HT/i.test(u.type)),
      big = units.filter((u) => /3H|3P/i.test(u.type));
    let i = 0, k = 0, g = 0;
    return new Map(ams.map((a) => [a.id, a.ht ? ht[k++] : a.big ? big[g++] : std[i++]]));
  }

  Object.assign(core, /** @satisfies {CorePrinterConnections} */ ({
    mainPrinterId, printerConfig, roleOf, pidOfRole, runtimes, syncPrinters, connOf, rtMain, bambuLive, allLastAms, ACTIVE, jobByKey, prTag, unitsOf, amsToApp,
    hotendDetection,
  }));
}

/**
 * Set up connections shortly after startup and adapt them to the printer list every minute.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrinterSync(core) {
  const { syncPrinters } = core;

  setTimeout(syncPrinters, 3000);
  // Bambu under a new address (lib/printers/printer-relocate.js)
  startRelocate({ db: core.db, featOn: (k) => core.featOn(k), runtimes: core.runtimes, printerConfig: core.printerConfig, syncPrinters,
    logEvent: (/** @type {any} */ level, /** @type {any} */ area, /** @type {any} */ text) => core.logEvent(level, area, text),
    notify: (/** @type {any} */ type, /** @type {any} */ key, /** @type {any} */ msg) => core.notify(type, key, msg) });
  // printer enabled/disabled → follow up connections; only report errors (e.g. database briefly locked),
  // never let the whole process terminate
  setInterval(() => { try { syncPrinters(); } catch (e) { console.error('Drucker abgleichen:', errorText(e)); } }, MS_PER_MINUTE).unref();
}

/**
 * What createPowerAndOrders registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CorePowerAndJobs
 * @property {Function} dryStart
 * @property {Function} dryEnd
 * @property {Function} kwhTxt
 * @property {Function} fresh
 * @property {Function} keyOf
 * @property {Map<string, import('../power/power.js').Outlet>} outlets
 * @property {Function & (() => { strips: string[]; map: Record<string, string>; })} powerConfig
 * @property {Function} shellyGet
 * @property {Function & ((key: string, on: boolean) => Promise<any>)} powerSwitch
 * @property {import('../core/types.js').RouteFn} powerRoutes
 * @property {(pid?: number | null) => Record<string, any>} liveWithPower Live state of the printer plus power (printer outlet, per AMS, total today), HMS plain text,
 *   color change and events.
 * @property {() => Record<string, any>[]} printersOverview All active printers at a glance (connected, defective, state, progress, control).
 * @property {Function} applyBackupSplit
 * @property {Function} trackJob
 * @property {Function} eventFromNotify
 * @property {Function} buildJobDoneMsg
 * @property {Function} listJobs
 * @property {Function} fetchJobFile
 * @property {Function} dismissJob
 * @property {Function} jobEvents
 */
/**
 * Connect power (lib/power/power.js) and jobs from the printer (lib/printing/orders.js); printer overview with power values.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPowerAndOrders(core) {
  const {
    db, HttpError, transaction, getRow, readBody, round2, PRINTFILES_DIR, storage, norm, effRemaining, spoolLabel, fmtDur, reply, getSettings, pv, deductedNow,
    logUsage, getAms, parseFile, deleteFile, suggestFor, THUMB_DIR, queueHintAfter, queueHintDuring, rebookPrintItems, updatePrint, costsNewCompute,
    mainPrinterId, printerConfig, roleOf, pidOfRole,
    runtimes, connOf, rtMain, bambuLive, allLastAms, ACTIVE, jobByKey, prTag, unitsOf, amsToApp, notifications, notify, hotendDetection,
  } = core;
  // Parts that are created later: looked up at call time (modules like assist return from the call without arguments)
  const { featOn, assist: getAssist, timelapse: getTimelapse, repair: getRepair } = core.late;

  // ---------- Power: outlets, consumption, evaluation (lib/power/power.js) ----------
  const power = createPower({ db, HttpError, transaction: /** @type {(fn: Function) => any} as stated in lib/power/power.js */ (transaction), getRow, getSettings, readBody,
    reply, pv, getAms, mainPrinterId, roleOf, pidOfRole,
    runtimes, allLastAms, amsToApp, ACTIVE, jobByKey, notify, getAssist: getAssist });
  const lookOwners = watchOutletOwners(db, notify);
  /** Ask whose outlet it is, if that is open. */
  const askOwners = () => { try { lookOwners(); } catch (e) { console.error('Steckdosen zuordnen:', errorText(e)); } };
  setImmediate(askOwners); // not at once: the message needs parts that are created after this one
  setInterval(askOwners, MS_PER_MINUTE).unref();
  const { powerConfig, outlets, shellyGet, powerSwitch, fresh, keyOf, powerPublic, kwhTxt, dryStart, dryEnd, amsPower, powerRoutes } = /** @type {PowerApi} */ (power);

  /**
   * Power consumption of a printer today (local time): printer outlet and its AMS units.
   * @param {number} pid Printer
   * @returns {number} Wh
   */
  function powerTodayWh(pid) {
    const day = new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * MS_PER_HOUR).toISOString().slice(0, 13); // rough: from the previous day, filtered exactly below
    const roles = new Set([roleOf(pid), ...unitsOf(pid).map((u) => `ams:${u.id}`)]);
    return db.prepare("SELECT hour, wh, role FROM power_log WHERE hour >= ? AND (role LIKE 'printer%' OR role LIKE 'ams:%')").all(from)
      .filter((r) => roles.has(r.role) && new Date(`${r.hour}:00:00Z`).toLocaleDateString('sv-SE', { timeZone: TZ }) === day).reduce((s, r) => s + r.wh, 0);
  }
  // Live state of the printer plus power (printer outlet, per AMS, total today), for the app and the bot
  /**
   * Live state of the printer plus power (printer outlet, per AMS, total today), HMS plain text, color change and events.
   * @param {number|null} [pid] without = main printer
   * @returns {Record<string, any>}
   */
  function liveWithPower(pid = mainPrinterId()) {
    const l = bambuLive(pid);
    const pw = l && Array.isArray(l.ams) ? amsPower(l.ams, pid) : {};
    const power = powerPublic(pid);
    if (power) power.today_wh = powerTodayWh(pid) || (power.ok && power.w === null ? null : 0); // not measured: no 0 kWh
    // pause error number (print_error) also goes into the list: a text from the display can be entered for it too
    const codes = [...(l && Array.isArray(l.hms) ? l.hms : []), ...(l && l.print && l.print.error ? [l.print.error] : [])];
    const hms_info = codes.map((c) => getAssist().hmsInfo(c));
    // per slot: chip linked to a spool / unknown
    /**
     * Slot with the state of its chip (linked to a spool or unknown).
     * @param {Record<string, any>|null} t Slot (live state)
     * @returns {Record<string, any>}
     */
    const withRfid = (t) => (t && t.rfid ? { ...t, rfid_state: getAssist().rfidState(t.rfid) } : t);
    const ams = l && Array.isArray(l.ams) ? l.ams.map((x) => ({ ...x, ...(x.id in pw ? { power_w: pw[x.id] } : {}), trays: (x.trays || []).map(withRfid) })) : null;
    const ext = l && Array.isArray(l.ext) ? l.ext.map(withRfid) : null;
    const rt = runtimes.get(pid);
    const curJob = rt && rt.lastSeen.key ? jobByKey(rt.lastSeen.key) : null;
    const print = l && l.print ? { ...l.print, color_log: currentColorLog(rt), events: curJob ? jobEvents(curJob.id).slice(-20) : [] } : l ? l.print : undefined;
    const cfg = printerConfig(pid);
    return { ...l, ...(ams ? { ams } : {}), ...(ext ? { ext } : {}), ...(print ? { print } : {}), ...namedNozzles(l, cfg),
      power, hms_info, pv: pv.status(), printer: { id: cfg.id, name: cfg.name,
      model: cfg.model, iface: cfg.iface, track_switch: cfg.track_switch }, known_hotends: knownHotends(pid), hotend_questions: hotendDetection.questions(pid) };
  }
  /** Names for nozzles without a chip, see nozzlesWithNames. @param {Record<string, any>|null} l live state @param {{ id: number, model?: string }} cfg printer */
  const namedNozzles = (l, cfg) => (l && Array.isArray(l.nozzles) && featOn('hotend_detect')
    ? { nozzles: nozzlesWithNames(db, cfg, l.nozzles, l.changer || [], l.heads || []) } : {});
  /**
   * Hotends reported by the printer (inserted and in the changer) with their position and the registered hotend (id null = unknown,
   * the live view then offers to create it as a new hotend); null when detection is switched off.
   * @param {number|null} pid
   * @returns {Record<string, { id: number|null, name: string|null, tool_slot: number, changer: number, compartment: number|null,
   *   entered?: DbRow|null }>|null} serial number → assignment; entered = changed by hand, this one sits there according to the app (null = none)
   */
  function knownHotends(pid) {
    if (!featOn('hotend_detect')) return null;
    const list = hotendDetection.reported().filter((h) => h.printer_id === pid);
    const known = hotendDetection.known(list.map((h) => h.sn)), entered = hotendDetection.entered(Number(pid));
    return Object.fromEntries(list.map((h) => [h.sn, { id: known[h.sn] ? known[h.sn].id : null, name: known[h.sn] ? known[h.sn].name : null,
      tool_slot: h.tool_slot, changer: h.changer, compartment: h.compartment, ...(h.sn in entered ? { entered: entered[h.sn] } : {}) }]));
  }
  // all printers at a glance (for the selection at the top of the live view)
  /**
   * What a connected printer reports: the code of a print error, the codes of its messages.
   * @param {Record<string, any>|null} l live state
   * @returns {{ error?: string, messages?: string[] }}
   */
  const reports = (l) => (l?.status === 'connected' && !l.silent ? { ...(l.print?.error ? { error: String(l.print.error) } : {}),
    ...(l.hms?.length ? { messages: l.hms } : {}) } : {});
  /** All active printers at a glance (connected, defective, state, progress, control). @returns {Record<string, any>[]} */
  function printersOverview() {
    // open repair cases: mark the printer as defective (tablet, queue, status)
    const defect = featOn('repairs') ? getRepair().defectPrinters() : new Set();
    const locks = featOn('printer_lock') ? lockedPrinters(db) : new Map(); // locked by a person with reason and name
    const overdue = overdueTasks(featOn, core.maintenance); // due maintenance, a hint on the tile (lib/printers/printer-hints.js)
    const memos = featOn('printer_memo'); // note slip per printer (lib/printers/printer-memo.js)
    const relocate = featOn('printer_relocate'); // Bambu under a new address (lib/printers/printer-relocate.js)
    const empty = emptyRecords(db);
    return db.prepare('SELECT * FROM printers ORDER BY id').all().filter((p) => p.active).map((p) => {
      const l = runtimes.has(p.id) ? runtimes.get(p.id).conn.live() : null;
      const c = printerConfig(p.id);
      return { id: p.id, name: p.name, model: c.model, iface: c.iface, connected: !!(l && l.status === 'connected' && !l.silent),
        silent: !!l?.silent, ...(c.sample ? { sample: true } : {}), configured: c.sample || !!String(p.ip || '').trim(), ready: !!(c.sample || printerReady(c)),
        empty: empty.has(p.id), printed: !!empty.get(p.id),
        defect: defect.has(p.id), locked: locks.get(p.id) || null, overdue: overdue.get(p.id) || [], memo: memos ? memoOf(p) : null,
        moved: relocate ? movedOf(p) : null,
        tools: toolPlaces(c.model, l, (db.prepare('SELECT MAX(tool_slot) AS m FROM hotends WHERE printer_id = ?').get(p.id).m ?? -1) + 1),
        state: l && l.print ? l.print.state : null, percent: l && l.print ? l.print.percent : null, main: p.id === mainPrinterId(), ...reports(l),
        control: featOn('live_control') && !c.sample ? controlCaps(c.iface) : [] };
    });
  }

  // ---------- Jobs from the printer: detect start/end, fetch print file, completion message, lib/printing/orders.js ----------
  const orders = createOrders({ db, HttpError, getRow, transaction: /** @type {(fn: Function) => any} as stated in lib/printing/orders.js */ (transaction), round2,
    PRINTFILES_DIR, THUMB_DIR, storage, norm, effRemaining, spoolLabel,
    DEFAULT_SPOOL_G, deductedNow, logUsage, parseFile, deleteFile, suggestFor, queueHintAfter, queueHintDuring, rebookPrintItems, updatePrint, costsNewCompute,
    mainPrinterId,
    printerConfig, runtimes, rtMain, connOf, prTag, unitsOf, amsToApp, ACTIVE, jobByKey, fmtDur, escH: escHtml, notifications, power, roleOf,
    getAssist: getAssist, getTimelapse, featOn: (k) => featOn(k) });
  const { eventFromNotify, jobEvents, applyBackupSplit, currentColorLog, trackJob, buildJobDoneMsg, fetchJobFile, listJobs, dismissJob } = orders;

  Object.assign(core, /** @satisfies {CorePowerAndJobs} */ ({
    dryStart, dryEnd, kwhTxt, fresh, keyOf, outlets, powerConfig, shellyGet, powerSwitch, powerRoutes, liveWithPower, printersOverview, applyBackupSplit, trackJob,
    eventFromNotify, buildJobDoneMsg, listJobs, fetchJobFile, dismissJob, jobEvents,
  }));
}

/**
 * What createPrinterSettings registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CorePrinterSettings
 * @property {string[]} PRINTER_MODELS
 * @property {(body: object) => object} savePrinterConfig Save the connection of a printer (without id: main printer; if there is none, one is created).
 * @property {(pid?: number | null) => Record<string, any>} publicPrinterConfig Connection data for the browser (without access code, only code_set).
 * @property {number} HEAT0
 * @property {string} HOT_DRY_DEFAULT
 * @property {() => number} capLast Highest assigned number of normal lids.
 * @property {() => number} capHeatLast Highest assigned number of heat-resistant lids (from 901).
 * @property {(no: number, spoolId: number | null) => void} assignCap Assign a lid to a spool (empty spoolId = remove); a lid sits on one spool only.
 * @property {(url: URL) => number} capHole Hub hole for QR lids from ?hole= (30–80 mm, otherwise 55).
 */
/**
 * One serial number belongs to one printer: two entries with the same one show the same device twice, with its AMS and hotends.
 * @param {import('../core/types.js').Db} db
 * @param {number} pid
 * @param {string|null|undefined} serial new serial number
 * @param {string|null|undefined} before the one so far (unchanged stays saveable)
 * @returns {void}
 * @throws {HttpError} 409 if another active printer has it
 */
function refuseSharedSerial(db, pid, serial, before) {
  if (!serial || serial === before) return;
  const other = db.prepare('SELECT name FROM printers WHERE id <> ? AND active = 1 AND UPPER(serial) = ?').get(pid, serial);
  if (other) throw new HttpError(409, `Diese Seriennummer gehört schon zu „${other.name}“. Jeder Drucker hat seine eigene`);
}

/**
 * Save the connection of a printer (model, interface, address, options) and lid settings for QR lids.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createPrinterSettings(core) {
  const { HttpError, db, getRow, getSettings, mainPrinterId, printerConfig, runtimes, syncPrinters } = core;
  const { featOn } = core.late; // parts that are created later: looked up at call time

  // Save the connection of a printer (without id: main printer). The access code stays in the container and never goes back to the browser.
  // Models (drawing in the live view): PRINTER_MODELS in lib/printers/printer-types.js
  /**
   * Interface of the printer from the input (otherwise the existing one), validated.
   * @param {object} body Input (iface)
   * @param {number} pid Printer
   * @returns {string}
   * @throws {HttpError} 400 for an unknown or disabled interface
   */
  function printerIfaceFrom(body, pid) {
    const iface = 'iface' in body ? String(body.iface || 'bambu') : printerConfig(pid).iface;
    if (!Object.hasOwn(IFACES, iface)) throw new HttpError(400, 'Unbekannte Schnittstelle');
    // type with its own feature switch (lib/printers/printer-types.js 'funktion', e.g. Creality): choosing it anew only if it is on
    const toggle = IFACES[iface].feature;
    if (toggle && !featOn(toggle) && printerConfig(pid).iface !== iface) throw new HttpError(400,
      `${IFACES[iface].name} ist unter Einstellungen › Funktionen abgeschaltet`);
    return iface;
  }
  /**
   * Check address and serial number and assemble the basic fields of the connection.
   * @param {object} body Input (ip, serial, enabled)
   * @param {string} iface Interface
   * @returns {object} Column → value
   * @throws {HttpError} 400 for an invalid address or serial number
   */
  function printerAddressSets(body, iface, before) {
    const bambu = iface === 'bambu';
    // serial number without spaces (audit run 6, Lb6-2: a typed "01P 00A 4…" was rejected as invalid)
    const ip = String(body.ip ?? '').trim(), serial = String(body.serial ?? '').replace(/\s+/g, '').toUpperCase();
    // Bambu: IP/hostname only; otherwise also with port and http(s)://, e.g. "192.168.1.30:7125" or "https://octopi.local"
    if (ip && !(bambu ? /^[\w.-]+$/ : /^(https?:\/\/)?[\w.-]+(:\d{1,5})?(\/[\w./-]*)?$/i).test(ip)) throw new HttpError(400, bambu ? 'IP-Adresse ungültig' :
      'Adresse ungültig (IP oder Name, optional :Port)');
    if (brokenAddress(ip, before?.ip)) throw new HttpError(400, 'IP-Adresse ungültig (Beispiel: 192.168.1.50)');
    if (bambu && serial && !/^[0-9A-Z]{8,20}$/.test(serial)) {
      throw new HttpError(400, 'Seriennummer ungültig: 8 bis 20 Buchstaben und Ziffern (steht am Drucker unter Einstellungen › Gerät bzw. auf dem Typenschild)');
    }
    // only fields that were sent change: a call with just { id, camera_url } keeps address, serial and "read along"
    /** @type {Record<string, any>} */
    const sets = { iface };
    if ('ip' in body) sets.ip = ip;
    if ('enabled' in body) sets.live = body.enabled ? 1 : 0;
    if ('serial' in body) sets.serial = printerType(iface)?.fields.serial ? serial : null;
    return sets;
  }
  /**
   * Check and enter further connection fields (user, fetch file, filament switch, model, access code).
   * The access code / API key / password is only changed if something was entered ("-" = delete).
   * @param {object} body Input
   * @param {boolean} bambu Bambu Lab printer
   * @param {object} sets Column → value (gets extended)
   * @param {Record<string, any>|undefined} before Stored row of the printer
   * @returns {void}
   * @throws {HttpError} 400 for invalid input
   */
  function printerOptionSets(body, bambu, sets, before) {
    if ('login' in body) { const lg = String(body.login || '').trim(); if (lg && !/^[\w.@-]{1,40}$/.test(lg)) throw new HttpError(400,
      'Benutzername ungültig'); sets.login = lg || null; }
    if ('fetch' in body) sets.fetch = body.fetch ? 1 : 0;
    if ('track_switch' in body) { const ts = String(body.track_switch || ''); if (!['', 'yes', 'no'].includes(ts)) throw new HttpError(400,
      'Filamentweiche: automatisch, ja oder nein'); sets.track_switch = ts || null; }
    if ('model' in body) { if (body.model && !PRINTER_MODELS.includes(body.model)) throw new HttpError(400, 'Unbekanntes Druckermodell'); sets.model = body.model || null; }
    if ('camera_url' in body && featOn('extra_camera')) sets.camera_url = extraCameraOut(body.camera_url, before?.camera_url);
    const code = String(body.code ?? '').trim();
    if (code === '-') { sets.code = null; return; }
    if (!code) return;
    if (bambu && !/^[0-9A-Za-z]{6,12}$/.test(code)) throw new HttpError(400, 'Zugangscode: 8 Zeichen vom Drucker-Display');
    if (!bambu && !/^[\x21-\x7e]{1,200}$/.test(code)) throw new HttpError(400, 'API-Key/Passwort: ohne Leerzeichen, höchstens 200 Zeichen');
    sets.code = code;
  }
  /**
   * Address of the extra camera from the input (empty = none).
   * @param {unknown} text Input
   * @returns {string|null}
   * @throws {HttpError} 400 for an invalid address
   */
  function extraCameraOut(/** @type {unknown} */ text, /** @type {unknown} */ stored) {
    if (brokenAddress(text, stored)) throw new HttpError(400, 'Kamera-Adresse ungültig (Beispiel: http://192.168.1.50/snapshot)');
    try { return cameraUrlCheck(text) || null; } catch (e) { throw new HttpError(400, e.message); }
  }
  /**
   * Save the connection of a printer (without id: main printer; if there is none, one is created).
   * The access code stays in the container and never goes back to the browser.
   * @param {object} body Input
   * @returns {object} public connection data (without code)
   * @throws {HttpError} 404/400 for an unknown printer or invalid input
   */
  const savePrinterConfig = inOneStep(db, function savePrinterConfig(body) {
    let pid = Number(body.id) || mainPrinterId();
    if (!pid) pid = Number(db.prepare("INSERT INTO printers (name) VALUES ('Drucker')").run().lastInsertRowid);
    if (!getRow('printers', pid)) throw new HttpError(404, 'Drucker nicht gefunden');
    const iface = printerIfaceFrom(refuseSampleAddress(db, HttpError, pid, body), pid);
    const before = getRow('printers', pid);
    const sets = Object.assign(printerAddressSets(body, iface, before), { added_by_user: 1 });
    printerOptionSets(body, iface === 'bambu', sets, before); keepSerialApart(iface, sets);
    refuseSharedSerial(db, pid, sets.serial, before.serial);
    forgetMoveStamp(/** @type {Record<string, any>} */ (before), sets);
    const keys = Object.keys(sets), gone = removeMisfitUnits(core, before, sets);
    db.prepare(`UPDATE printers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => sets[k]), pid);
    // other printer (IP, serial number or access code changed): learn its certificate anew (lib/printers/printer-certificate.js)
    // (a damaged list is also recreated on saving)
    if (certificateListBroken() || ['ip', 'serial', 'code'].some((k) => k in sets && String(sets[k] ?? '') !== String(before[k] ?? ''))) {
      certificateForgotten(before.ip); certificateForgotten(sets.ip);
    }
    // rebuild the connection (start new printers, stop removed and switched ones)
    const rt = runtimes.get(pid);
    syncPrinters();
    if (rt && runtimes.get(pid) === rt) rt.conn.restart();
    return { ...publicPrinterConfig(pid), ...gone };
  });
  /**
   * Connection data for the browser (without access code, only code_set).
   * @param {number|null} [pid] without = main printer
   * @returns {Record<string, any>}
   */
  const publicPrinterConfig = (pid = mainPrinterId()) => { const c = printerConfig(pid); return { id: c.id, name: c.name, model: c.model, iface: c.iface, login: c.login,
    ip: c.ip, serial: c.serial, enabled: c.enabled, code_set: !!c.code, fetch: c.fetch, track_switch: c.track_switch, camera_url: c.camera_url,
    main: c.id === mainPrinterId() }; };

  // Assign a lid to a spool (spoolId null = remove). A lid sits on only one spool at a time,
  // a spool has at most one lid.
  // Lid numbers: normal ones from 1, heat-resistant ones (e.g. made of ASA, for drying > 65 °C) from 901
  const HEAT0 = 900;
  const HOT_DRY_DEFAULT = 'ASA, ABS, PA, PC, PPS, PPA, PET-CF, PAHT';
  /** Highest assigned number of normal lids. @returns {number} */
  const capLast = () => Math.max(Number(getSettings().cap_last_no) || 0, db.prepare(`SELECT MAX(cap_no) AS n FROM spools WHERE cap_no <= ${HEAT0}`).get().n || 0);
  /** Highest assigned number of heat-resistant lids (from 901). @returns {number} */
  const capHeatLast = () => Math.max(Number(getSettings().cap_heat_last_no) || HEAT0, db.prepare(`SELECT MAX(cap_no) AS n FROM spools WHERE cap_no > ${HEAT0}`).get().n || HEAT0);
  /**
   * Assign a lid to a spool (empty spoolId = remove); a lid sits on one spool only.
   * @param {number} no Lid number
   * @param {number|null} spoolId
   * @returns {void}
   */
  function assignCap(no, spoolId) {
    db.prepare('UPDATE spools SET cap_no = NULL WHERE cap_no = ?').run(no);
    if (spoolId) db.prepare('UPDATE spools SET cap_no = ? WHERE id = ?').run(no, spoolId);
  }

  // Hub hole of the spool for QR lids (default 55 mm; large spools e.g. 63 or 32)
  /** Hub hole for QR lids from ?hole= (30–80 mm, otherwise 55). @param {URL} url @returns {number} */
  const capGet = (url) => { const h = Number(String(url.searchParams.get('hole') || '').replace(',', '.')); return h >= 30 && h <= 80 ? h : 55; };

  Object.assign(core, /** @satisfies {CorePrinterSettings} */ ({
    PRINTER_MODELS: [...PRINTER_MODELS], savePrinterConfig, publicPrinterConfig, HEAT0, HOT_DRY_DEFAULT, capLast, capHeatLast, assignCap, capHole: capGet,
  }));
}
