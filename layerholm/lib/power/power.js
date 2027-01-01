// Power: Shelly outlets and other power sources (strips, single outlets, Shelly Cloud), meter readings and
// hourly history, evaluation for the power page, power per print job and per AMS while drying.
// This file queries the outlets, answers /api/power/... and assembles the parts:
//   power-assignment.js (settings) · power-strips-search.js (find a strip with a new IP) · power-history.js (hourly history)
//   power-evaluation.js (power page) · power-drying.js (AMS drying). lib/http/routes-table.js forwards /api/power/... here.
import { ageMs, monoMs } from '../util/clock.js';
import { createPowerSources, multiCh, relayName } from './powersrc.js';
import { errorText } from '../util/util.js';
import { emptyRecords } from '../printers/empty-record.js';
import { routeHandler } from '../http/routes-helper.js';
import { readPowerConfig, createPowerAssignment } from './power-assignment.js';
import { ASK_OUTLET_ROLE, forgetOutletQuestion } from './outlet-owner.js';
import { askTasmotaRelays } from './tasmota-relays.js';
import { createStripsSearch, formatMac } from './power-strips-search.js';
import { createPowerHistory } from './power-history.js';
import { createPowerEvaluation } from './power-evaluation.js';
import { createPowerDrying, kwhText } from './power-drying.js';
import { createScanCheck } from './power-scan.js';
import { isOn } from '../core/features.js';
import { OUTLET_NEEDS, needsMet } from '../core/feature-needs.js';
import { plainError } from '../util/plain-error.js';
import { sampleIds } from '../db/sample-marks.js';

/** @typedef {{ ip: string, ch: number, w: number|null, wh: number|null, on: boolean, ts: number, mono?: number }} Outlet reading of an outlet; w, wh null = no measurement */

/** Outlets that have not reported for longer are no longer shown or counted as current */
const OUTLET_FRESH_MS = 60000;
/** more than 50 kWh for one print is a measurement error */
const MAX_JOB_WH = 50000;
/** query every 15 s, the first time 2 s after the start */
const POLL_EVERY_MS = 15000;
const FIRST_POLL_AFTER_MS = 2000;

/**
 * @typedef {object} PowerDeps
 * @property {import('../core/types.js').Db} db
 * @property {import('../core/types.js').HttpErrorClass} HttpError
 * @property {(fn: Function) => any} transaction
 * @property {(table: string, id: number) => any} getRow
 * @property {() => any} getSettings
 * @property {(req: object) => Promise<any>} readBody
 * @property {(res: object, status: number, body: any) => true} reply
 * @property {any} pv PV system (lib/power/pv.js)
 * @property {() => any[]} getAms app units (AMS) with slots
 * @property {() => number|null} mainPrinterId
 * @property {(pid: number|null) => string} roleOf power role of the printer outlet (always with the number)
 * @property {(role: string) => number|null} pidOfRole
 * @property {Map<number, any>} runtimes running printer connections
 * @property {() => any[]} allLastAms
 * @property {(ams: object[], pid?: number) => Map<number, any>} amsToApp
 * @property {Set<string>} ACTIVE printer states of a running job
 * @property {(taskKey: string) => any} jobByKey
 * @property {(type: string, key: string|null, msg: object) => Promise<boolean>} notify
 * @property {() => any} getAssist lib/bot/assist.js (created only after this module)
 */
/**
 * What every power part gets: the dependencies and the shared state of the outlets.
 * @typedef {PowerDeps & {
 *   psrc: ReturnType<typeof createPowerSources>,
 *   outlets: Map<string, Outlet>,
 *   stripErr: Map<string, string>,
 *   powerConfig: () => { strips: string[], map: Record<string, string> },
 *   fresh: (key: string|null) => Outlet|null,
 *   keyOf: (role: string) => string|null,
 *   outletName: (key: string) => string,
 * }} PowerContext
 */

/** Shared state: power sources, last readings per outlet, errors per strip and small helpers. @param {PowerDeps} deps @returns {PowerContext} */
function powerContext(deps) {
  const { db, getSettings } = deps;
  const psrc = createPowerSources({ getSettings, getMeter: (k) => { const r = db.prepare('SELECT wh FROM power_meter WHERE key = ?').get(k); return r ? r.wh : null; } });
  /** @type {Map<string, Outlet>} "ip#channel" → last reading */
  const outlets = new Map();
  const powerConfig = () => readPowerConfig(getSettings());
  /** Current reading of an outlet (at most one minute old, with meter reading). @param {string|null} key @returns {Outlet|null} */
  const fresh = (key) => { const o = key && outlets.get(key); return o && ageMs(o.ts, o.mono) < OUTLET_FRESH_MS && (o.wh === null || Number.isFinite(o.wh)) ? o : null; };
  const keyOf = (role) => Object.entries(powerConfig().map).find(([, v]) => v === role)?.[0] || null;
  /** Display name of an outlet ("Leiste 192.168.1.5, Dose 2" or name of the source). @param {string} key @returns {string} */
  const outletName = (key) => { const [src, ch] = key.split('#'); return multiCh(src) ? `Leiste ${src}, Dose ${Number(ch) + 1}` : relayName(src, ch, outlets); };
  return { ...deps, psrc, outlets, stripErr: new Map(), powerConfig, fresh, keyOf, outletName };
}

/**
 * @typedef {object} PowerRoutesParts what the power routes need from the main part
 * @property {Function} powerPublic
 * @property {ReturnType<typeof createStripsSearch>} search
 * @property {Function} scanCheck
 * @property {(ip: string, auto?: boolean|number) => Promise<void>} readStrip
 * @property {ReturnType<typeof createPowerAssignment>} assignment
 * @property {() => Promise<void>} powerPoll
 * @property {ReturnType<typeof createPowerEvaluation>} evaluation
 */
/**
 * Power routes /api/power/...: overview of the outlets, query of the strips, save settings, Shelly Cloud, outlets from Home Assistant.
 * @param {PowerContext} ctx shared state
 * @param {PowerRoutesParts} parts parts of the main part
 * @returns {{ powerRoutes: (route: Record<string, any>) => any }} powerRoutes
 */
function createPowerRoutes(ctx, parts) {
  const { powerConfig, outlets, allLastAms, db, roleOf, stripErr, HttpError, psrc, reply, getAssist, readBody } = ctx;
  const { powerPublic, search, scanCheck, readStrip, assignment, powerPoll, evaluation } = parts;
  /**
   * Printers to choose from: the active ones, and any other one that still owns an outlet (saving must not drop it).
   * @param {Record<string, string>} map
   * @returns {Array<{ id: number, name: string, role: string }>}
   */
  function printerRoles(map) {
    const samples = sampleIds(db, 'printers'); // invented: nothing to switch
    const all = db.prepare('SELECT id, name, active FROM printers ORDER BY id').all().filter((p) => !samples.has(p.id));
    const empty = emptyRecords(db), used = Object.values(map);
    const list = all.filter((p) => (p.active && !empty.has(p.id)) || used.includes(roleOf(p.id))).map((p) => ({ id: p.id, name: p.name, role: roleOf(p.id) }));
    const gone = Object.values(map).filter((role) => /^printer:\d+$/.test(role) && !all.some((p) => roleOf(p.id) === role));
    return [...list, ...gone.map((role) => ({ id: Number(role.split(':')[1]), name: 'im Papierkorb oder gelöscht', role }))];
  }
  /** Overview: all outlets of all strips with power and assignment. @param {string[]} strips @returns {object} */
  function powerView(strips) {
    const { map } = powerConfig();
    /** Current outlets of a strip, sorted by channel, with assignment. @param {string} ip @returns {object[]} */
    const freshOutlets = (ip) => [...outlets.values()].filter((o) => o.ip === ip && ageMs(o.ts, o.mono) < OUTLET_FRESH_MS).sort((x, y) => x.ch - y.ch)
      .map((o) => ({ ip, ch: o.ch, w: o.w, on: o.on, role: map[`${ip}#${o.ch}`] || '' }));
    return {
      strips, map, relays_ok: ctx.getSettings().tasmota_relays_ok || [], live: powerPublic(), drying: allLastAms().filter((x) => x.drying).map((x) => x.name),
      printers: printerRoles(map), ask: Object.values(map).includes(ASK_OUTLET_ROLE),
      errors: strips.filter((ip) => stripErr.has(ip)).map((ip) => ({ ip, error: stripErr.get(ip) })),
      macs: Object.fromEntries(Object.entries(search.powerMacs()).map(([ip, mac]) => [ip, formatMac(mac)])),
      outlets: strips.flatMap(freshOutlets),
    };
  }

  /**
   * Query strips afresh - also unsaved IPs (?ips=...), e.g. during setup (only private addresses, expected ports, limited, logged).
   * @param {URL} url
   * @param {string} who account that triggers the scan (for the log)
   * @returns {Promise<object>} overview like powerView
   */
  async function scanPowerStrips(url, who) {
    const ips = url.searchParams.get('ips');
    const strips = ips != null ? await scanCheck(ips, who) : powerConfig().strips;
    if (!strips.length) throw new HttpError(400, 'IP-Adresse fehlt');
    await Promise.all(strips.map(readStrip));
    return powerView(strips);
  }

  /** Save settings, query right away, return overview including moved strips. @param {Record<string, any>} body @returns {Promise<object>} */
  async function savePowerAndPoll(body) {
    const asked = Object.values(powerConfig().map).includes(ASK_OUTLET_ROLE);
    const saved = await assignment.savePowerConfig(body);
    await powerPoll();
    const view = powerView(powerConfig().strips);
    if (asked && !view.ask) forgetOutletQuestion(db); // answered: a later question is a new one
    return { ...view, moved: (saved && saved.moved) || [] };
  }

  /**
   * Selection list of the outlets from Home Assistant (instead of typing entity IDs). Only for admins: the list shows
   * all devices from Home Assistant, not only those of Layerholm.
   * @param {Record<string, any>} route
   * @returns {Promise<true>}
   */
  async function haOutletList({ req, res }) {
    if (!req.me || req.me.role !== 'admin') throw new HttpError(403, 'Nur für Admins');
    // errors from Home Assistant (no access, not reachable) are hints for the user, not a server error
    const found = await psrc.haOutlets().catch((e) => { throw new HttpError(400, e.message); });
    return reply(res, 200, found);
  }

  /** @typedef {(route: Record<string, any>) => any} PowerRoute handling of a power route (request, response, address ...) */
  /** @type {Record<string, Record<string, PowerRoute>>} */
  const POWER_CLOUD_ROUTES = {
    '': { GET: ({ res }) => reply(res, 200, getAssist().publicCloud()), PUT: async ({ req, res }) => reply(res, 200, getAssist().saveCloud(await readBody(req))) },
    test: { POST: async ({ res }) => reply(res, 200, await getAssist().cloudTest()) },
    import: { POST: async ({ req, res }) => reply(res, 200, await getAssist().cloudImport((await readBody(req)).from)) },
  };
  /** @type {Record<string, Record<string, PowerRoute>>} */
  const POWER_ROUTES = {
    config: { GET: ({ res }) => reply(res, 200, powerView(powerConfig().strips)), PUT: async ({ req, res }) => reply(res, 200, await savePowerAndPoll(await readBody(req))) },
    stats: { GET: ({ res, url }) => reply(res, 200, evaluation.cachedPowerStats(url)) },
    scan: { GET: async ({ req, res, url }) => reply(res, 200, await scanPowerStrips(url, (req.me && req.me.name) || (req.apiKey && 'API-Schlüssel') || 'unbekannt')) },
    'ha-outlets': { GET: haOutletList },
  };

  /**
   * Routes /api/power/... (Shelly Cloud under power/cloud/...).
   * @param {Record<string, any>} route
   * @returns {any} false if no route matches
   */
  function powerRoutes(route) {
    const table = route.action === 'cloud' ? POWER_CLOUD_ROUTES : POWER_ROUTES;
    const key = route.action === 'cloud' ? route.sub || '' : route.action;
    const handler = routeHandler(table, key, route.method);
    return handler ? handler(route) : false;
  }

  return { powerRoutes };
}

/**
 * Create the power module. On creation it starts the regular query of the outlets (every 15 s, the first after 2 s) -
 * that is why the core (lib/printers/printer-connections.js) creates it at the point where the query should begin.
 * @param {PowerDeps} deps
 * @returns {{ powerConfig: Function, outlets: Map<string, Outlet>, shellyGet: Function, powerSwitch: Function, fresh: Function,
 *   keyOf: Function, powerPublic: Function, closeJobEnergy: Function, kwhTxt: Function, dryStart: Function, dryEnd: Function,
 *   amsPower: Function, powerRoutes: Function }}
 */
export function createPower(deps) {
  const ctx = powerContext(deps);
  const { db, HttpError, getRow, pv, mainPrinterId, roleOf, psrc, outlets, stripErr, powerConfig, fresh, keyOf } = ctx;
  const search = createStripsSearch(ctx);
  const assignment = createPowerAssignment(ctx, search);
  const scanCheck = createScanCheck({ HttpError, expand: (l) => psrc.expand(l), splitSources: assignment.splitSources });
  const history = createPowerHistory(ctx);
  const evaluation = createPowerEvaluation(ctx);
  const drying = createPowerDrying(ctx);
  /**
   * Switch an outlet. A device that does not switch is no server fault: the reason goes to the person (409, not 502/503, which the
   * app takes as "offline").
   * @param {string} key "source#channel"
   * @param {boolean} on
   * @returns {Promise<any>}
   */
  const powerSwitch = async (key, on) => {
    const [src, ch] = key.split('#');
    let done;
    try { done = await psrc.setSwitch(src, Number(ch), on); } catch (e) { throw new HttpError(409, errorText(e)); }
    readStrip(src).catch((e) => console.error('Steckdose abfragen:', errorText(e))); // the reading from before the switch would still be shown
    return done;
  };

  /**
   * Query one strip/source and remember the readings. If a Shelly strip does not answer in the regular query
   * (auto), it is searched for in the network - perhaps it has a new IP.
   * @param {string} ip
   * @param {boolean|number} [auto] true = regular query. Note: scanPowerStrips calls strips.map(readStrip),
   *   where the index arrives - so if a strip from the second one on does not answer there, it is also searched for in the network.
   * @returns {Promise<void>}
   */
  async function readStrip(ip, auto = false) {
    try {
      for (const o of await psrc.read(ip)) outlets.set(`${ip}#${o.ch}`, { ip, ch: o.ch, w: o.w, wh: o.wh, on: o.on, ts: Date.now(), mono: monoMs() });
      stripErr.delete(ip);
      if (multiCh(ip)) search.rememberMac(ip);
    } catch (e) {
      stripErr.set(ip, e.name === 'TimeoutError' ? `${ip} antwortet nicht` : plainError(e.message));
      if (auto && multiCh(ip)) search.findMovedStrip(ip).catch((err) => console.error('Leiste suchen:', errorText(err)));
    }
  }

  /** Query all strips and the PV system, write history, detect the drying outlet. @returns {Promise<void>} */
  async function powerPoll() {
    // with every feature that uses outlets off no device is asked, and nothing old stays to act on (idle notice, switching off)
    const used = needsMet(OUTLET_NEEDS, (key) => isOn(ctx.getSettings(), key));
    const strips = used ? powerConfig().strips : [];
    for (const k of outlets.keys()) if (!strips.includes(k.split('#')[0])) outlets.delete(k);
    await Promise.all([...strips.map((ip) => readStrip(ip, true)), pv.poll()]);
    askTasmotaRelays(ctx);
    try { history.logEnergy(); } catch (e) { console.error('Stromverlauf:', errorText(e)); }
    drying.dryAutoDetect();
  }

  /**
   * Power of the printer outlet for the live view.
   * @param {number|null} [pid]
   * @returns {{ w: number|null, on: boolean|null, ok: boolean, error: string|null }|null} null without an assigned outlet
   */
  const powerPublic = (pid = mainPrinterId()) => {
    const k = keyOf(roleOf(pid));
    if (!k) return null;
    const o = fresh(k);
    return { w: o ? o.w : null, on: o ? o.on : null, ok: !!o, error: o ? null : stripErr.get(k.split('#')[0]) || 'keine Messwerte' };
  };
  const powerPollSafe = () => powerPoll().catch((e) => console.error('Strom abfragen:', errorText(e)));
  setInterval(powerPollSafe, POLL_EVERY_MS).unref();
  setTimeout(powerPollSafe, FIRST_POLL_AFTER_MS);

  /**
   * Record the consumption of a finished job: meter reading now minus at the start. If the meter of the outlet was
   * reset on the way (restart), the difference is too small or negative - then the sum of the
   * quarter-minute steps (metered_wh) applies, which the power history counted along.
   * @param {number} jobId
   * @returns {Promise<void>}
   */
  async function closeJobEnergy(jobId) {
    const j = getRow('printer_jobs', jobId);
    if (!j || j.energy_start_wh == null || j.energy_wh != null) return;
    await powerPoll();
    const o = fresh(keyOf(roleOf(j.printer_id)));
    if (!o || o.wh === null) return; // not measured: the print costs use the printer's watt figure
    const diff = o.wh - j.energy_start_wh;
    const wh = Math.max(diff, Number(j.metered_wh) || 0);
    if (wh >= 0 && wh < MAX_JOB_WH) db.prepare('UPDATE printer_jobs SET energy_wh = ? WHERE id = ?').run(Math.round(wh * 10) / 10, jobId);
  }

  const { powerRoutes } = createPowerRoutes(ctx, { powerPublic, search, scanCheck, readStrip, assignment, powerPoll, evaluation });

  return { powerConfig, outlets, shellyGet: psrc.shellyGet, powerSwitch, fresh, keyOf, powerPublic, closeJobEnergy, kwhTxt: kwhText,
    dryStart: drying.dryStart, dryEnd: drying.dryEnd, amsPower: drying.amsPower, powerRoutes };
}
