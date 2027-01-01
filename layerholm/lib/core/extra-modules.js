// Core › additional modules: creates the modules with their own file (lib/bot/assist.js, lib/bot/bot.js, lib/inventory/stock-workshop.js …)
// and passes them the core functions they need (see lib/core/core.js).
import { varietyGroupKey } from '../inventory/varieties.js';
import { isStopped, stoppedVarieties } from '../inventory/order-stopped.js';
import { windowsFileName } from '../util/file-name.js';
import fs from 'node:fs';
import path from 'node:path';
import { createFilamentDb } from '../inventory/filament-db.js';
import { createStockTools } from '../inventory/stock-tools.js';
import { WISH_OPEN_STATES } from '../printing/print-wishes.js';
import { createPrintStatistics } from '../printing/print-statistics.js';
import { createSecurity } from '../auth/security.js';
import { createTimelapse } from '../camera/timelapse.js';
import { createSales } from '../billing/sales.js';
import { createBackupTest } from '../backup/backup-test.js';
import { createComfortRoutes } from './comfort-routes.js';
import { createInvoice } from '../billing/invoice.js';
import { createTestMode, testRecipient } from '../billing/test-mode.js';
import { DEFAULTS as KI_DEFAULTS } from '../ai/ai.js';
import { llmConfig } from '../ai/llm.js';
import { withoutEmpty } from '../printers/empty-record.js';
import { summarize as summarizePrinter } from '../printers/printer-state.js';
import { cameraGate as cameraImage, cameraGateSettings } from '../camera/camera-gate.js';
import { fileURLToPath } from 'node:url';
import { versionOf } from './version.js';
import { createBot, commandId } from '../bot/bot.js';
import { BOT_NEEDS, OUTLET_NEEDS, haNeeds, needsMet, offNotice } from './feature-needs.js';
import { createAssist } from '../bot/assist.js';
import { createPv } from '../power/pv.js';
import { createNfc } from '../labels/nfc.js';
import { createProfiles } from '../profiles/profiles.js';
import { createMaintenance } from './maintenance.js';
import { createRepair } from './repair.js';
import { createPurchaseReceipt } from '../billing/purchase-receipt.js';
import { createDunning } from '../billing/dunning.js';
import { createReceiptArchive } from '../billing/receipt-archive.js';
import { createHomeAssistant } from '../power/homeassistant.js';
import { createSpoolman } from '../inventory/spoolman.js';
import { createLibrary } from '../library/library.js';
import { createStockWorkshop } from '../inventory/stock-workshop.js';
import { createVirusScan } from '../backup/virus-scan.js';
import { createTigerTag } from '../labels/spooltags.js';
import { createDiagnosis } from './diagnosis.js';
import { createAccessories } from '../inventory/accessories.js';
import { createProducts } from '../inventory/product-routes.js';
import { createJobSlips } from '../billing/job-slip-routes.js';
import { DEFAULT_SPOOL_G, errorText, escHtml, lowLimit, onShelf } from '../util/util.js';
import { restRound } from '../inventory/spool-booking.js';
import { tracked, undoSpools } from '../inventory/spool-undo.js';
import { auditArea, auditText } from '../http/audit-words.js';
import { createNotifications } from '../mail/notifications.js';
import { settingSet } from './setting-save.js';
import { addOldNames } from '../util/old-names.js';
import { multicolorNameNow } from './terms.js';
import { acceptValue, valuesOfScope } from './legacy-values.js';
import { cutText } from '../../shared/cut-text.js';
import { placeWithPrinter, botPlaceData, haSlotName } from '../db/slot-place.js';

/**
 * Booking by chat on the way of the app: the same change as "Rest ändern" (usage log, empty spool, AMS slot, undo, change log).
 * @param {Core} core
 * @returns {{ bookSpool: (id: number, g: number) => any[], unbook: (items: any[]) => { restored: number, kept: any[] } }}
 */
function botBookingData(core) {
  const { db, transaction, getRow } = core;
  /** Change log entry as for a change in the app. @param {string} method @param {string[]} parts */
  const log = (method, parts) => core.logEvent('change', auditArea('spools'), auditText(method, parts), 'Telegram');
  return {
    /** Take grams off a roll; answers what "undo" needs. @param {number} id @param {number} g */
    bookSpool: (id, g) => {
      const rest = Math.max(0, restRound(core.effRemaining(getRow('spools', id)) - g));
      const change = { remaining_g: rest, ...(rest === 0 ? { status: 'empty' } : {}) };
      const { undo } = transaction(() => tracked(db, [id], () => core.ctx.updateRecord('spools', id, change)));
      log('PUT', ['spools', String(id)]);
      return undo;
    },
    /** Take a booking back. @param {any[]} items */
    unbook: (items) => {
      const result = transaction(() => undoSpools({ db, core, updateRecord: core.ctx.updateRecord, getRow }, items));
      log('POST', ['spools', 'undo']);
      return result;
    },
  };
}

/** Result words of the Telegram buttons "book" and "rate": the new ones and the old ones that buttons in earlier messages still carry (scope bot.print_result) */
const RESULT_WORDS = [...new Set(['good', 'flawed', 'failed', ...valuesOfScope('bot.print_result').keys()])].join('|');

/** Home Assistant sensors: ids and old attribute names as data (lib/core/legacy/ha-sensors.json) */
const HA_SENSORS = JSON.parse(fs.readFileSync(new URL('./legacy/ha-sensors.json', import.meta.url), 'utf8'));
/** Old names of the sensor attributes (new → old). Automations read them; they stay valid next to the new ones until the version after next. */
const OLD_ATTR_NAMES = /** @type {Record<string, string>} */ (HA_SENSORS.attributes);
/** Old words of the storage level, delivered in the old attribute of `level` (automations compare the word); data in lib/core/legacy/ha-sensors.json. */
const OLD_LEVEL_WORDS = /** @type {Record<string, string>} */ (HA_SENSORS.levelWords);

/**
 * Attributes of the storage sensor: the level (new word) with the old word in the old attribute next to it, and the total size.
 * @param {{ level: string, total: number|null }} st state of the storage
 * @returns {Record<string, unknown>}
 */
function storageAttrs(st) {
  const old = OLD_LEVEL_WORDS[st.level];
  return { level: st.level, ...(old ? { [OLD_ATTR_NAMES.level]: old } : {}), total_gb: st.total ? Math.round(st.total / 1e8) / 10 : null };
}

/**
 * The id under which a sensor is published to Home Assistant: the id of its first publication (history, cards and automations of the users depend on it).
 * @param {string} id id inside the program
 * @returns {string}
 */
function haWireId(id) {
  if (Object.hasOwn(HA_SENSORS.ids, id)) return HA_SENSORS.ids[id];
  for (const [now, old] of /** @type {Array<[string, string]>} */ (HA_SENSORS.patterns)) {
    const m = new RegExp(`^${now.replace('{id}', '(\\d+)')}$`).exec(id);
    if (m) return old.replace('{id}', m[1]);
  }
  return id;
}

/**
 * What createDevicesModule registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreDeviceModules
 * @property {ReturnType<typeof import('../power/pv.js').createPv>} pv
 * @property {ReturnType<typeof import('../profiles/profiles.js').createProfiles>} profiles
 * @property {ReturnType<typeof import('../labels/nfc.js').createNfc>} nfc
 */
/** @typedef {import('./types.js').DbRow} DbRow */
/** @typedef {import('./core.js').Core} Core */
/** @typedef {import('./core.js').NotifyApi} NotifyApi */
/** @typedef {import('./core.js').BotAnswer} BotAnswer */

/**
 * Additional modules that need only the settings: PV system (lib/power/pv.js), filament profiles (lib/profiles/profiles.js),
 * NFC chips and scale (lib/labels/nfc.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createDevicesModule(core) {
  const { ctx, db, HttpError, send, getRow, readBody, spoolLabel, getSettings } = core;
  const { filamentDb: getFilamentDb } = core.late; // created only later: looked up at call time

  const pv = createPv({ getSettings, db });
  const profiles = createProfiles({ db, HttpError, send });
  /**
   * Empty weight of a spool according to the filament database (for the scale).
   * @param {string} m manufacturer
   * @param {number} w nominal weight in g
   * @returns {number|null} g or null
   */
  const dbTare = (m, w) => {
    const f = getFilamentDb().spoolWeight(m, w);
    return f ? f.grams : null;
  };
  // Scale stage 2, W6: which printers are printing right now (looked up only at call time: the printer connections are created later)
  const { runtimes: getRuntimes, bambuLive } = core.late;
  /** @returns {{ pid: number, name: string, pct: number|null }[]} printers with a running print */
  const prints = () => [...getRuntimes().keys()].flatMap((/** @type {number} */ pid) => {
    const live = bambuLive(pid);
    const p = live && live.print;
    if (!p || p.state !== 'RUNNING') return [];
    const row = db.prepare('SELECT name FROM printers WHERE id = ?').get(pid);
    return [{ pid, name: String((row && row.name) || `Drucker ${pid}`), pct: Number.isFinite(p.percent) ? Math.round(p.percent) : null }];
  });
  const late = core.late;
  const nfc = createNfc({ db, HttpError, getRow, readBody, send, getSettings, updateRecord: ctx.updateRecord, spoolLabel, dbTare, activePrints: prints,
    lentOn: () => late.featOn('lent'),
    caps: { last: () => late.capLast(), heatLast: () => late.capHeatLast(), assign: (no, spoolId) => late.assignCap(no, spoolId), heat0: () => late.HEAT0(),
      hotDry: () => late.HOT_DRY_DEFAULT() },
    logEvent: (/** @type {string} */ level, /** @type {string} */ area, /** @type {string} */ text, /** @type {string|null|undefined} */ user) =>
      core.logEvent(level, area, text, user) });

  Object.assign(core, /** @satisfies {CoreDeviceModules} */ ({ pv, profiles, nfc }));
}

/**
 * What createMessages registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreMessages
 * @property {ReturnType<typeof import('../mail/notifications.js').createNotifications>} notifications
 * @property {Function & ((type: string, key: string | null, msg: Record<string, any>) => Promise<boolean>)} notify
 * @property {Function & (() => Promise<void>)} stockTick
 * @property {Function & (() => Promise<void>)} checkPriceAlerts
 * @property {Function & ((key: string) => void)} clearNotify
 * @property {Function & (() => Record<string, any>)} notifyConfig
 * @property {Function} mailConfig
 * @property {import('./types.js').RouteFn} notifyRoutes
 * @property {Record<string, string>} NOTIFY_TYPES
 * @property {ReturnType<typeof import('../bot/bot.js').createBot>} bot
 */
/**
 * Notifications to the phone (lib/mail/notifications.js) and Telegram bot (lib/bot/bot.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createMessages(core) {
  const {
    ctx, db, HttpError, today, getRow, readBody, round2, appLog, effRemaining, spoolLabel, reply, setSettingValue, queryId, getSettings, getAms, QUEUE_DIR,
    queueAddFile, allCosts, listShopping, printerConfig, runtimes,
  } = core;
  // Parts that are created only later: looked up at call time (the call without arguments returns the modules)
  const {
    liveWithPower, eventFromNotify, buildJobDoneMsg, featOn, systemStatus, onBotButton, sharedSnapshot,
    apiEntry: getInterface, stockWorkshop: getWorkbench, maintenance: getMaintenance,
  } = core.late;

  // ---------- Notifications to the phone (ntfy, Telegram, email) – lib/mail/notifications.js ----------
  const notifications = createNotifications({ db, HttpError, today, getRow, readBody, reply, setSettingValue, queryId, getSettings,
    effRemaining, spoolLabel, listShopping, featOn: (k) => featOn(k), getInterface,
    eventFromNotify: (type, key, msg) => eventFromNotify(type, key, msg), buildJobDoneMsg: (jobId) => buildJobDoneMsg(jobId) });
  const { NOTIFY_TYPES, notifyConfig, mailConfig, notify, clearNotify, checkPriceAlerts, stockTick, notifyRoutes } = /** @type {NotifyApi} */ (notifications);

  // ---------- Telegram bot: commands and free questions ----------
  /**
   * For the bot: spools almost empty (with replacement in stock) and varieties below minimum stock.
   * @returns {{ limit: number, low: { label: string, rest: number, where: string, spare: number }[], under: { label: string, present: number, min: number }[] }}
   */
  function tightState() {
    const lowG = notifyConfig().low_g;
    const spools = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0").all();
    const shelf = spools.filter(onShelf(featOn('lent'))); // a lent spool is no spare
    /** Variety key of a spool, lowercase. @param {DbRow} s @returns {string} */
    const sk = varietyGroupKey;
    const units = new Map(db.prepare('SELECT id, name FROM ams_units').all().map((u) => [u.id, u.name]));
    const low = [];
    for (const s of spools) {
      const rem = effRemaining(s);
      if (rem === null || rem > lowLimit(s.weight_g, lowG)) continue;
      const inUnit = s.ams_unit_id ? placeWithPrinter(db, s.ams_unit_id, `${units.get(s.ams_unit_id) || multicolorNameNow()} Fach ${s.ams_slot}`) : '';
      low.push({ label: spoolLabel(s), rest: rem, where: inUnit || s.location || 'ohne Ort',
        spare: shelf.filter((x) => x.id !== s.id && !x.is_sample && sk(x) === sk(s) && x.status === 'new').length });
    }
    const under = [], stopped = stoppedVarieties(db);
    for (const so of db.prepare('SELECT * FROM sorts WHERE min_stock IS NOT NULL AND min_stock > 0').all()) {
      const key = varietyGroupKey(so);
      const present = spools.filter((x) => !x.is_sample && sk(x) === key).length;
      if (present < so.min_stock && !isStopped(stopped, so)) under.push({ label: [so.manufacturer, so.material, so.color].filter(Boolean).join(' '), present, min: so.min_stock });
    }
    return { limit: lowG, low: low.sort((a, b) => a.rest - b.rest), under };
  }
  /**
   * For the bot: costs of a month including the total per category.
   * @param {string} ym YYYY-MM
   * @returns {{ rows: Record<string, any>[], total: number, byCat: Array<[string, number]> }}
   */
  function costsOfMonth(ym) {
    const rows = allCosts().filter((c) => String(c.date || '').startsWith(ym));
    const cats = new Map();
    for (const c of rows) cats.set(c.category || 'Sonstiges', round2((cats.get(c.category || 'Sonstiges') || 0) + (Number(c.amount) || 0)));
    return { rows, total: round2(rows.reduce((s, c) => s + (Number(c.amount) || 0), 0)), byCat: [...cats.entries()].sort((a, b) => b[1] - a[1]) };
  }
  const bot = createBot({
    getConfig: notifyConfig,
    getKi: () => llmConfig(getSettings(), KI_DEFAULTS),
    data: {
      spools: () => db.prepare('SELECT * FROM spools').all(),
      rest: (/** @type {DbRow} */ s) => effRemaining(s),
      ams: () => getAms(),
      live: () => liveWithPower(),
      shopping: () => listShopping(),
      tight: tightState,
      costs: costsOfMonth,
      onButton: (/** @type {string} */ d) => onBotButton(d),
      ...botBookingData(core),
      snapshot: () => sharedSnapshot(printerConfig()),
      printers: () => [...runtimes.keys()].filter((pid) => !runtimes.get(pid)?.sample).map((pid) => ({ id: pid, name: printerConfig(pid).name, live: liveWithPower(pid) })),
      ...botPlaceData(db),
      // newer features (queried only at the command – by then workbench, maintenance etc. are created too)
      feat: (/** @type {string} */ k) => featOn(k),
      mailJob: (/** @type {string} */ text) => (ctx.mailJob ? ctx.mailJob(text) : Promise.reject(new Error('Mail-Auswertung fehlt'))),
      queue: () => db.prepare('SELECT id, name, qty, duration_s FROM planned_prints WHERE done = 0 ORDER BY id').all(),
      wishes: () => db.prepare(`SELECT title, status, qty, material, color, file_name, file_state FROM wishes
        WHERE status IN (${WISH_OPEN_STATES.map(() => '?').join(', ')}) ORDER BY status = 'new' DESC, id DESC LIMIT 30`).all(...WISH_OPEN_STATES),
      parts: () => db.prepare('SELECT name, category, unit, stock, min, location FROM parts ORDER BY sortkey(name)').all(),
      // Name in original spelling from a spool of the variety (the key is lowercase)
      calib: () => db.prepare(`SELECT c.kind, c.sort_key, c.nozzle, c.k, c.flow, c.temp, s.manufacturer, s.material, s.color,
          (SELECT trim(x.manufacturer || ' ' || x.material || ' ' || IFNULL(x.color, '')) FROM spools x
            WHERE namekey(trim(IFNULL(x.manufacturer, '')) || '|' || trim(IFNULL(x.material, '')) || '|' || trim(IFNULL(x.color, ''))) = namekey(c.sort_key)
            LIMIT 1) AS sname
        FROM calib c LEFT JOIN spools s ON s.id = c.spool_id ORDER BY c.sort_key, c.nozzle`).all()
        .map((c) => ({ ...c, label: c.kind === 'spool' ? [c.manufacturer, c.material, c.color].filter(Boolean).join(' ') : c.sname || String(c.sort_key || '').split('|')
        .filter(Boolean).join(' ') })),
      cap: (/** @type {number} */ no) => db.prepare("SELECT * FROM spools WHERE cap_no = ? AND status <> 'empty'").get(no) || null,
      humidity: () => getWorkbench().status().humidity,
      maintenance: () => getMaintenance().list(),
      system: () => systemStatus(),
      errors: () => appLog.list({ level: 'error,warn', limit: 10 }).items,
      names: () => db.prepare('SELECT name FROM users').all().map((u) => String(u.name)),
      groupPending: (/** @type {string|number} */ chat, /** @type {string} */ title) =>
        settingSet(db, 'tg_group_pending', { chat: String(chat), title: cutText(String(title), 80), at: new Date().toISOString() }),
      /**
       * Puts a file sent via Telegram into the queue (via a temporary file in the queue folder).
       * @param {Buffer} buf content
       * @param {string} name original file name
       * @returns {{ ids: number[], file: string, plates: number }} new entries
       */
      queueFile: (/** @type {Buffer} */ buf, /** @type {string} */ name) => {
        const tmp = path.join(QUEUE_DIR, `.telegram-${Date.now()}`);
        fs.writeFileSync(tmp, buf);
        try { return queueAddFile(tmp, name, { move: true }); } finally { try { fs.unlinkSync(tmp); } catch { /* already moved */ } }
      },
    },
  });
  if (!process.env.NO_BOT) setTimeout(() => bot.start(), 5000);
  setTimeout(stockTick, 60 * 1000).unref();
  setInterval(stockTick, 15 * 60 * 1000).unref();

  Object.assign(core, /** @satisfies {CoreMessages} */ ({
    notifications, notify, stockTick, checkPriceAlerts, clearNotify, notifyConfig, mailConfig, notifyRoutes, NOTIFY_TYPES, bot,
  }));
}

/**
 * What createExtraModules registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreExtraModules
 * @property {ReturnType<typeof import('../bot/assist.js').createAssist>} assist
 * @property {ReturnType<typeof import('../labels/spooltags.js').createTigerTag>} tigertag
 * @property {ReturnType<typeof import('./maintenance.js').createMaintenance>} maintenance
 * @property {ReturnType<typeof import('../billing/purchase-receipt.js').createPurchaseReceipt>} purchase_receipt
 * @property {ReturnType<typeof import('./repair.js').createRepair>} repair
 * @property {() => object[]} haEntities Home Assistant: all values as sensors (MQTT discovery or directly via the HA connection).
 * @property {string} appVersion
 * @property {ReturnType<typeof import('../power/homeassistant.js').createHomeAssistant>} ha
 * @property {ReturnType<typeof import('../library/library.js').createLibrary>} library
 * @property {ReturnType<typeof import('../inventory/spoolman.js').createSpoolman>} spoolmanApi
 * @property {ReturnType<typeof import('../inventory/filament-db.js').createFilamentDb>} filamentDb
 * @property {ReturnType<typeof import('../backup/virus-scan.js').createVirusScan>} virusScan
 * @property {ReturnType<typeof import('../inventory/stock-tools.js').createStockTools>} stockTools
 * @property {ReturnType<typeof import('../printing/print-statistics.js').createPrintStatistics>} printStatistics
 * @property {ReturnType<typeof import('../backup/backup-test.js').createBackupTest>} backupTest
 * @property {ReturnType<typeof import('./comfort-routes.js').createComfortRoutes>} comfort
 * @property {ReturnType<typeof import('../billing/invoice.js').createInvoice>} invoiceMod
 * @property {ReturnType<typeof import('../billing/test-mode.js').createTestMode>} testMode
 * @property {ReturnType<typeof import('../billing/dunning.js').createDunning>} dunning
 * @property {ReturnType<typeof import("../billing/receipt-archive.js").createReceiptArchive>} receiptArchive
 * @property {ReturnType<typeof import('../billing/sales.js').createSales>} sales
 * @property {ReturnType<typeof import('../auth/security.js').createSecurity>} security
 * @property {ReturnType<typeof import('../inventory/stock-workshop.js').createStockWorkshop>} stockWorkshop
 * @property {ReturnType<typeof import('./diagnosis.js').createDiagnosis>} diagnosis Diagnosis recording per printer (listen only)
 * @property {ReturnType<typeof import('../inventory/accessories.js').createAccessories>} accessories Accessories stock: inventory for cost items (lib/inventory/accessories.js)
 * @property {ReturnType<typeof import('../inventory/product-routes.js').createProducts>} products Stock of finished products (lib/inventory/product-routes.js)
 * @property {ReturnType<typeof import('../billing/job-slip-routes.js').createJobSlips>} jobSlips Job slips per project (lib/billing/job-slip-routes.js)
 */
/**
 * Test mode for selling with what it takes from the core (lib/billing/test-mode.js).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {ReturnType<typeof createTestMode>}
 */
function testModeOf(core) {
  const { db, HttpError, send, readBody, transaction, getSettings, mailConfig } = core;
  return createTestMode({ db, HttpError, send, readBody, transaction, backupBefore: () => core.backupBefore(),
    recipient: () => testRecipient(getSettings(), mailConfig().from), logEvent: (level, area, text, user) => core.logEvent(level, area, text, user) });
}
/** State of a printer for Home Assistant. @param {any} p printer from printersOverview @param {any} pr running print or nothing @returns {string} */
function haState(p, pr) {
  if (p.silent) return 'keine Daten';
  return !p.connected ? 'offline' : pr ? pr.state_label || pr.state || 'bereit' : 'bereit';
}

/** The sensors of switched-on features under their published ids. @param {any[]} sensors @param {(key: string) => boolean} featOn @returns {any[]} */
function haPublished(sensors, featOn) {
  const offered = sensors.filter((e) => needsMet(haNeeds(e.id), featOn));
  return offered.map((e) => ({ ...e, id: haWireId(e.id), ...(e.attrs ? { attrs: addOldNames(e.attrs, OLD_ATTR_NAMES) } : {}) }));
}

/**
 * Create additional modules with their own database logic: helper (lib/bot/assist.js), maintenance, repair, purchase receipts,
 * Home Assistant, library, Spoolman interface, invoices, sales, time-lapse, workbench …
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createExtraModules(core) {
  const {
    db, getRow, HttpError, DATA_DIR, PRINTFILES_DIR, today, send, readBody, transaction, SHARE_DIR, BACKUP_DIR, storage, offsite, effRemaining, spoolLabel,
    getSettings, qrBase, pv, logUsage, getAms, amsDeps, parseFile, suggestFor, savePrint, slicedPath, designKey, archiveList, queueAddFile, typeFits, windowsOf,
    quietFor, updatePrint, costsNewCompute, orderSuggest, listBackups, packageImport, runBackup, dryLogAdd, mainPrinterId, printerConfig, roleOf,
    runtimes, bambuLive, ACTIVE,
    prTag, unitsOf, amsToApp, notifications, notify, clearNotify, notifyConfig, fresh, keyOf, outlets, powerConfig, shellyGet, powerSwitch, printersOverview,
    applyBackupSplit,
  } = core;
  const { featOn } = core.late; // parts that are created only later: looked up at call time
  // ---------- Helpers (booking via Telegram, start warning, HMS, idle, drying, planning, Shelly Cloud, labels) ----------
  const assist = createAssist({
    db, getRow, transaction, getSettings, notify, clearNotify, withdraw: notifications.withdraw, notifyConfig, HttpError, DATA_DIR, PRINTFILES_DIR, ACTIVE,
    parseFile, suggestFor, savePrint, updatePrint, costsNewCompute, effRemaining, spoolLabel, printerConfig, bambuLive, summarize: summarizePrinter,
    mainPrinterId, roleOf, printerIds: () => [...runtimes.keys()].filter((pid) => !runtimes.get(pid)?.sample), prTag, unitsOf, runtimes, amsToApp,
    /**
     * Is the printer in its quiet time right now?
     * @param {number} pid printer
     * @returns {string|null} the quiet-time entry if it is quiet now, otherwise null
     */
    inQuiet: (/** @type {number} */ pid) => { const q = quietFor(pid); if (!q) return null; const n = Date.now(); return windowsOf(q, n, 1).some(([a, b]) => n >= a &&
      n < b) ? q : null; },
    fresh, keyOf, outlets, powerConfig, shellyGet, powerSwitch, backupSplit: applyBackupSplit, today, ...amsDeps, canWrite: (/** @type {number} */ n) => storage.canWrite(n),
      energyCost: (/** @type {number} */ wh, /** @type {number|null} */ grid, /** @type {any} */ job) => pv.cost(wh, grid, pv.tariff.jobPrice(job)),
    onHms: (/** @type {number} */ pid, /** @type {string} */ code, /** @type {string} */ text) => maintenance.fromHms(pid, code, text), typeFits,
    // Replacement for the photo at the end of a print: last time-lapse frame (the time-lapse is created further down)
    replacementImage: (/** @type {number} */ pid) => (core.timelapse ? core.timelapse.lastImage(pid) : null),
  });
  // Open filament chips (OpenPrintTag from the phone, TigerTag from the ESP32 reader)
  const tigertag = createTigerTag({ DATA_DIR });
  // Maintenance per printer (intervals by print hours/days)
  const maintenance = createMaintenance({ db, HttpError, send, readBody, getRow, notify, clearNotify, today, getSettings: () => getSettings() });
  // Repair cases (defective printers/AMS, spare parts, costs) – lib/core/repair.js
  // Purchase receipts for printers/AMS (one receipt for several devices, amount per device) – lib/billing/purchase-receipt.js; repairs suggest the warranty from them
  const purchaseReceipt = createPurchaseReceipt({ db, DATA_DIR, HttpError, send, readBody, today, transaction, featOn: (k) => featOn(k), canWrite: (n) => storage.canWrite(n),
    kiConfig: () => llmConfig(getSettings(), KI_DEFAULTS) });
  const repair = createRepair({ db, HttpError, send, readBody, today, transaction, featOn: (k) => featOn(k),
    receiptOf: (kind, id) => (featOn('purchase_receipts') ? purchaseReceipt.info(kind, id) : null) });
  // Home Assistant: values as sensors (MQTT discovery or directly via the HA connection)
  /**
   * Home Assistant: stock (spools, kg), reorder and shopping list.
   * @returns {object[]} sensors
   */
  function haStockEntities() {
    const spools = db.prepare("SELECT * FROM spools WHERE status <> 'empty' AND COALESCE(is_sample, 0) = 0").all();
    // unknown remainder counts as half a spool
    const g = spools.reduce((s, x) => s + (effRemaining(x) ?? (x.weight_g || DEFAULT_SPOOL_G) / 2), 0);
    let order = null; // stays null when the suggestion fails: then without this sensor, 0 would mean nothing to order
    try { order = orderSuggest().items || []; } catch (e) { console.error('Bestellvorschlag für Home Assistant:', errorText(e)); }
    return [
      { id: 'stock_spools', name: 'Rollen im Lager', state: spools.length, unit: 'Rollen', icon: 'mdi:printer-3d-nozzle', state_class: 'measurement',
        attrs: { new: spools.filter((s) => s.status === 'new').length, opened: spools.filter((s) => s.status === 'opened').length } },
      { id: 'stock_kg', name: 'Filament im Lager', state: Math.round(g) / 1000, unit: 'kg', device_class: 'weight', state_class: 'measurement', icon: 'mdi:weight-kilogram' },
      ...(order ? [{ id: 'reorder', name: 'Sorten nachbestellen', state: order.length, icon: 'mdi:cart-arrow-down', state_class: 'measurement',
        attrs: { varieties: order.map((o) => [o.manufacturer, o.material, o.color].filter(Boolean).join(' ')).slice(0, 30) } }] : []),
      { id: 'shopping_list', name: 'Einkaufszettel', state: db.prepare(`SELECT COUNT(*) AS n FROM shopping${featOn('wishlist') ? '' : ' WHERE COALESCE(wish, 0) = 0'}`).get().n,
        unit: 'Einträge', icon: 'mdi:cart', state_class: 'measurement' },
    ];
  }
  /**
   * Home Assistant: free storage and errors of the NAS copy (only if set up).
   * @returns {object[]} sensors
   */
  function haSystemEntities() {
    const out = [];
    try {
      const st = storage.diskStatus(); // only free space (statfs) – the sensor does not need folder sizes
      if (st.free != null) out.push({ id: 'storage_free', name: 'Speicher frei', state: Math.round(st.free / 1e8) / 10, unit: 'GB', device_class: 'data_size',
        state_class: 'measurement', icon: 'mdi:harddisk',
        attrs: storageAttrs(st) });
    } catch { /* storage state not readable (e.g. network drive gone) – then without this sensor */ }
    const off = offsite.publicConfig();
    if (off.enabled) out.push({ id: 'nas_copy_problem', name: 'NAS-Kopie fehlgeschlagen', binary: true, device_class: 'problem', state: off.status && off.status.ok === false,
      attrs: { last: off.status ? off.status.at || null : null, error: off.status ? off.status.error || null : null, target: off.target } });
    const arc = receiptArchive.summary();
    // Problem = error in the last run or files with different content that were not overwritten
    if (arc.on && arc.target) out.push({ id: 'receipt_archive_problem', name: 'Belegarchiv Problem', binary: true, device_class: 'problem',
      state: arc.receipts.ok === false || arc.customers.ok === false || !!arc.receipts.conflict_count,
      attrs: { receipts_last: arc.receipts.at || null, customers_last: arc.customers.at || null, error: arc.receipts.error || arc.customers.error || null,
        conflicts: arc.receipts.conflict_count || 0 } });
    return out;
  }
  /**
   * Home Assistant: per printer status, progress, remaining time and due maintenance.
   * @param {object} p printer from printersOverview
   * @param {object|undefined} x maintenance of this printer (maintenance.list)
   * @returns {object[]} sensors
   */
  function haPrinterEntities(p, x) {
    const live = bambuLive(p.id), pr = live && live.print;
    return [
      { id: `printer_${p.id}_status`, name: `${p.name} Status`, icon: 'mdi:printer-3d', state: haState(p, pr),
        attrs: { file: pr ? pr.file || null : null, layer: pr && pr.layer != null ? `${pr.layer}/${pr.total_layers ?? '?'}` : null, model: p.model } },
      { id: `printer_${p.id}_progress`, name: `${p.name} Fortschritt`, icon: 'mdi:progress-clock', unit: '%', state_class: 'measurement', state: p.connected && pr &&
        pr.percent != null ? pr.percent : null },
      { id: `printer_${p.id}_remaining`, name: `${p.name} Restzeit`, unit: 'min', device_class: 'duration', state: p.connected && pr && pr.remaining_min != null ?
        pr.remaining_min : null },
      { id: `printer_${p.id}_maintenance`, name: `${p.name} Wartung fällig`, icon: 'mdi:wrench', state_class: 'measurement', state: x ? x.due : 0,
        attrs: { tasks: x ? x.tasks.filter((t) => t.due).map((t) => t.title) : [], print_hours: x ? x.hours : null, kg: x ? x.kg : null } },
    ];
  }
  /**
   * Home Assistant: per AMS slot remaining weight and spool.
   * @param {object} u AMS unit (getAms)
   * @param {{slot: number, spool: object|null}} sl slot
   * @returns {object} sensor
   */
  function haSlotEntity(u, sl) {
    const s = sl.spool, rem = s ? effRemaining(s) : null, full = s ? s.weight_g || DEFAULT_SPOOL_G : null;
    return { id: `ams_${u.id}_${sl.slot}`, name: haSlotName(db, u, sl.slot), unit: 'g', device_class: 'weight', state_class: 'measurement',
      icon: 'mdi:printer-3d-nozzle-outline',
      state: s ? (rem != null ? Math.round(rem) : null) : 0,
      attrs: s ? { spool: spoolLabel(s), manufacturer: s.manufacturer, material: s.material, color: s.color || null, color_hex: s.color_hex || null,
        percent: rem != null && full ? Math.round((rem / full) * 100) : null, spool_id: s.id } : { spool: 'leer' } };
  }
  /** Home Assistant: all values as sensors (MQTT discovery or directly via the HA connection). @returns {object[]} */
  function haEntities() {
    const out = haStockEntities();
    const ml = maintenance.list();
    const dueList = ml.flatMap((x) => x.tasks.filter((t) => t.due).map((t) => `${x.printer.name}: ${t.title}`));
    out.push({ id: 'maintenance_due', name: 'Wartung fällig', state: dueList.length, icon: 'mdi:wrench-clock', state_class: 'measurement', attrs: { tasks: dueList } });
    out.push(...haSystemEntities());
    for (const p of printersOverview().filter((x) => !x.empty)) out.push(...haPrinterEntities(p, ml.find((y) => y.printer.id === p.id)));
    for (const u of getAms()) out.push(...u.slot_list.map((sl) => haSlotEntity(u, sl)));
    return haPublished(out, featOn);
  }
  /** @type {string} Version of the running program (lib/core/version.js) */
  const appVersion = versionOf(fileURLToPath(new URL('../../', import.meta.url)));
  const ha = createHomeAssistant({ db, getSettings: () => getSettings(), HttpError, collect: haEntities, version: appVersion });
  // Model library (STL/3MF with preview); statistics from the print archive via the file name
  /** Check the file name for the model library, otherwise error 400. @param {any} n @returns {string} */
  const libName = (n) => {
    const b = path.basename(String(n || '').replace(/\\/g, '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
    if (!b || b.startsWith('.') || b.length > 200) throw new HttpError(400, 'Ungültiger Dateiname');
    return windowsFileName(b);
  };
  const library = createLibrary({ db, DATA_DIR, PRINTFILES_DIR, SHARE_DIR, HttpError, send, readBody, storage, safeName: libName, slicedPath, getSettings: () =>
    getSettings(), APP_DIR: path.dirname(path.dirname(fileURLToPath(import.meta.url))),
    /**
     * Print statistics for a model from the archive – by file name or model name.
     * @param {string} name model name
     * @param {string} file file name
     * @returns {Record<string, any>|null} count, successful, last print and averages; null without prints
     */
    statsFor: (name, file) => { const k1 = designKey(file), k2 = designKey(name); const g = archiveList().find((x) => x.key === k1 || x.key === k2); return g ?
      { count: g.count, ok: g.ok, unrated: g.unrated, last: g.last, avg_g: g.avg_g, avg_cost: g.avg_cost, avg_s: g.avg_s } : null; } });
  // Spoolman-compatible interface for Klipper/Moonraker, OctoPrint, OrcaSlicer (read spools, report consumption)
  const spoolmanApi = createSpoolman({ db, getSettings: () => getSettings(), getRow, effRemaining, logUsage, today, version: appVersion });
  // Filament database (SpoolmanDB): check at start and every 6 h whether it is older than a week
  const filamentDb = createFilamentDb({ DATA_DIR });
  // Workbench: print wishes, calibration values, small parts, humidity, color swatches, label sheets
  // Virus scanner for guest uploads (signatures are loaded only when print wishes are on)
  const virusScan = createVirusScan({ DATA_DIR, needed: () => featOn('wishes') });
  // K value that the printer reports for the AMS slot holding this spool (Bambu Lab)
  /**
   * K value that the printer reports for the AMS slot holding this spool (Bambu Lab).
   * @param {number} spoolId spool
   * @returns {object|null} {k, n, cali_idx, printer, unit, slot} or null
   */
  function liveKOf(spoolId) {
    const s = getRow('spools', spoolId);
    if (!s || !s.ams_unit_id) return null;
    for (const p of printersOverview()) {
      const hit = liveKInPrinter(p, s);
      if (hit) return hit;
    }
    return null;
  }
  /**
   * Returns the K value of the slot if the spool sits in an AMS of this printer.
   * @param {object} p printer from printersOverview
   * @param {object} s spool (ams_unit_id, ams_slot)
   * @returns {object|null} K value of the slot if the spool sits in an AMS of this printer
   */
  function liveKInPrinter(p, s) {
    const l = bambuLive(p.id);
    if (!l || !Array.isArray(l.ams)) return null;
    const map = amsToApp(l.ams, p.id);
    for (const a of l.ams) {
      const u = map.get(a.id);
      if (!u || u.id !== s.ams_unit_id) continue;
      const tr = (a.trays || []).find((t) => t.slot === s.ams_slot) || (a.trays || [])[(s.ams_slot || 1) - 1];
      if (tr && tr.k != null) return { k: tr.k, n: tr.n, cali_idx: tr.cali_idx, printer: p.name, unit: u.name, slot: s.ams_slot };
    }
    return null;
  }
  // Stock tools (remnants, comparison, tidying up, batch, prices, lent out)
  const stockTools = createStockTools({ db, HttpError, send, effRemaining, spoolLabel, featOn: (k) => featOn(k) });
  const printStatistics = createPrintStatistics({ db, HttpError, send, readBody, spoolLabel, getSettings: () => getSettings() });
  const backupTest = createBackupTest({ db, BACKUP_DIR, listBackups, runBackup, reader: packageImport.reader, notify: (/** @type {Parameters<typeof notify>} */ ...a) =>
    notify(...a), featOn: (k) => featOn(k) });
  const comfort = createComfortRoutes({ db, HttpError, send, readBody, notify: (/** @type {Parameters<typeof notify>} */ ...a) => notify(...a),
    featOn: (/** @type {string} */ k) => featOn(k),
    kiConfig: () => llmConfig(getSettings(), KI_DEFAULTS) });
  const invoiceMod = createInvoice({ db, HttpError, send, readBody, getSettings: () => getSettings(), today, transaction, dataDir: DATA_DIR,
    featOn: (/** @type {string} */ k) => featOn(k) });
  // Dunning (payment reminder, dunning levels) – lib/billing/dunning.js
  const dunning = createDunning({ db, HttpError, send, readBody, today, getSettings: () => getSettings(), invoiceMod });
  // Receipt archive: receipts and customer data as files on a share (feature `receipt_archive`) – lib/billing/receipt-archive.js
  const receiptArchive = createReceiptArchive({ db, DATA_DIR, getSettings: () => getSettings(), notify: (/** @type {Parameters<typeof notify>} */ ...a) => notify(...a), HttpError,
    featOn: (/** @type {string} */ k) => featOn(k), today, offsite, invoiceMod, dunning });
  receiptArchive.start();
  const sales = createSales({ db, HttpError, send, readBody, invoiceMod, transaction, getSettings: () => getSettings(), plannedProgress: (/** @type {number} */ id) =>
    assist.plannedList(id).progress, progressByProject: () => assist.progressByProject(), today, slipCounts: () => core.jobSlips.counts(), featOn: featOn, notify,
    /**
     * After anonymizing a customer, also remove their data from the receipt archive.
     * @param {string} no customer number
     * @param {number} id customer
     * @returns {void}
     */
    onAnonymized: (/** @type {string} */ no, /** @type {number} */ id) => {
      if (no) receiptArchive.purgeCustomer(no);
    },
    beforeAnonymize: (no, id, projects) => core.ctx.deleteList?.rememberCustomer(id, no, projects) }); // so a restored state deletes the customer again (BT-2/K5-1)
  cameraGateSettings(() => getSettings());
  core.timelapse = createTimelapse({ db, DATA_DIR, getSettings: () => getSettings(), featOn: (k) => featOn(k), canWrite: (/** @type {number} */ n) => storage.canWrite(n),
    snapshotOf: (/** @type {number} */ pid) => cameraImage.image(printerConfig(pid)), notify: (/** @type {Parameters<typeof notify>} */ ...a) => notify(...a) });
  const security = createSecurity({ db, getSettings: () => getSettings(), notify: (...a) => notify(...a), featOn: (k) => featOn(k), powerConfig, powerSwitch, outlets,
    dryLogAdd, getRow, today, HttpError, send, readBody });
  notifications.startDailyReminders({ dunning, stockTools, assist, pickupDue: () => core.pickupDue() }); // daily reminders (spools, dunning, dates, pickup)
  const stockWorkshop = createStockWorkshop({ db, transaction, getSettings: () => getSettings(), getRow, notify: (...a) => notify(...a),
    HttpError, send, readBody, qrBase, library, queueAddFile, featOn: (k) => featOn(k), slicedPath, virusScan, DATA_DIR, safeName: libName, liveKOf,
    filamentDb: () => filamentDb, deleteList: core.ctx.deleteList, gatewayWishes: core.ctx.gatewayWishes, gatewayInfo: core.ctx.gatewayInfo, trash: core.ctx.trash,
    canWrite: (/** @type {number} */ n) => storage.canWrite(n) });
  // Diagnosis recording (feature `diagnostics`): listens in on the existing connections – lib/core/diagnosis.js
  const diagnosis = createDiagnosis({ HttpError, send, readBody, printerConfig, runtimes, appVersion });
  const forStock = { db, HttpError, send, readBody, transaction }, accessories = createAccessories(forStock);
  const products = createProducts({ ...forStock, trash: core.trash, today, getSettings });
  const jobSlips = createJobSlips({ ...forStock, getSettings: () => getSettings(), qrBase, plannedList: assist.plannedList, progressByProject: () => assist.progressByProject() });
  Object.assign(core, /** @satisfies {CoreExtraModules} */ ({
    assist, tigertag, maintenance, purchase_receipt: purchaseReceipt, repair, haEntities, appVersion, ha, library, spoolmanApi, filamentDb, virusScan, stockTools, printStatistics,
    backupTest, comfort, invoiceMod, dunning, testMode: testModeOf(core), receiptArchive, sales, security, stockWorkshop,
      diagnosis, accessories, products, jobSlips,
  }));
}

/**
 * What createTelegramButtons registers in the core (for the areas see the core in lib/core/core.js).
 * @typedef {object} CoreTelegramButtons
 * @property {(data: string) => Promise<{ html: string; done: boolean; buttons?: object[][]; video?: Buffer; }>} onBotButton Answers to Telegram buttons (book, rate,
 *   time-lapse, printer socket).
 * @property {(url: URL) => { text: string; }} botPreview Preview of a Telegram command (GET bot/preview, route in lib/http/routes-table.js).
 */
/**
 * Telegram: buttons under notifications (show time-lapse, switch printer socket) and preview of the bot commands without Telegram.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createTelegramButtons(core) {
  const { db, getRow, prTag, assist, timelapse: timelapse, HttpError, bot } = core;

  // Telegram accepts videos from bots only up to 50 MB – leaving room for the rest of the message
  const TELEGRAM_VIDEO_MAX_BYTES = 45 * 1024 * 1024;
  /**
   * Booking/rating removes the buttons of the notification – then offer the time-lapse button again in the reply.
   * @param {number|null} printId print
   * @returns {object[][]} button rows (empty if there is no time-lapse)
   */
  function timelapseAgainButtons(printId) {
    const job = printId ? db.prepare('SELECT id FROM printer_jobs WHERE print_id = ? ORDER BY id DESC LIMIT 1').get(printId) : null;
    return job && timelapse && timelapse.available() ? [[{ text: '🎞 Zeitraffer zeigen', data: `tl:j${job.id}` }]] : [];
  }
  /**
   * Send the time-lapse of a job only on request.
   * @param {number} jobId job
   * @returns {object} reply (with video, if present and small enough)
   */
  function botTimelapse(jobId) {
    const job = getRow('printer_jobs', jobId);
    if (!job) return { html: 'Druck vom Drucker nicht gefunden.', done: false };
    const f = job.print_id && timelapse ? timelapse.videoPath(job.print_id) : null;
    if (f) {
      if (fs.statSync(f).size > TELEGRAM_VIDEO_MAX_BYTES) return { html: '🎞 Das Video ist zu groß für Telegram. In der App beim Druck ansehen.', done: false };
      return { html: `🎞 Zeitraffer: ${escHtml(job.name)}`, done: false, video: fs.readFileSync(f) };
    }
    if (timelapse && timelapse.pending(job.printer_id)) return { html: '⏳ Das Video entsteht noch. Gleich noch einmal tippen.', done: false };
    return { html: job.print_id ? 'Für diesen Druck gibt es keinen Zeitraffer (zu kurz oder keine Kamerabilder).' :
      'Erst buchen. Der Zeitraffer hängt am gebuchten Druck.', done: false };
  }
  /**
   * "Book" under a finished print. The buttons stay until the booking has worked (or the job is settled another way).
   * @param {RegExpMatchArray} mm match [_, job ID, result word]
   * @returns {BotAnswer}
   */
  function botBook(mm) {
    const html = assist.bookJob(Number(mm[1]), acceptValue('bot.print_result', mm[2]));
    const j = getRow('printer_jobs', Number(mm[1]));
    const done = !j || !!j.print_id || !!j.dismissed;
    return { html, done, buttons: done ? timelapseAgainButtons(j && j.print_id) : [] };
  }
  /**
   * "Rate" under a booked print. While it still runs, the buttons stay.
   * @param {RegExpMatchArray} mm match [_, print ID, result word]
   * @returns {BotAnswer}
   */
  function botRate(mm) {
    const printId = Number(mm[1]), html = assist.ratePrint(printId, acceptValue('bot.print_result', mm[2]));
    const done = !(/** @type {Record<string, any>|undefined} */ (getRow('prints', printId))?.review);
    return { html, done, buttons: done ? timelapseAgainButtons(printId) : [] };
  }
  /**
   * Switch the printer socket `off:p:<id>`; the ending `:anyway` confirms the question that comes back when the printer state
   * is unknown. Old buttons `off:p` name no printer: they only work while there is just one.
   * @param {RegExpMatchArray} mm match [_, on|off, printer ID?, anyway?]
   * @returns {Promise<object>} reply
   */
  async function botPowerSwitch(mm) {
    const [, what, id, confirmed] = mm, on = what === 'on', pid = id ? Number(id) : undefined, printer = id ? `:${id}` : '';
    if (!id && withoutEmpty(db, db.prepare('SELECT id FROM printers').all()).length > 1) {
      return { done: false, html: 'Dieser Knopf ist alt und nennt keinen Drucker. Schalte die Steckdose in der App unter Drucker.' };
    }
    try {
      if (on) core.security.alarmGuard(); // nobody to ask here: no while the smoke alarm runs
      await assist.switchPrinter(on, pid, !!confirmed);
      const printerName = core.printerConfig(pid || core.mainPrinterId()).name, state = on ? 'Die Steckdose ist eingeschaltet' : 'Die Steckdose ist ausgeschaltet';
      core.logEvent('warn', 'Steckdose', `${printerName}: ${state} (Telegram)${confirmed && !on ? ' (Zustand des Druckers war unklar)' : ''}`);
      const tag = escHtml(prTag(pid));
      return { html: on ? `🔌 Drucker-Dose ist wieder an${tag}.` : `🔌 Drucker ist aus${tag}.`, done: true,
        buttons: on ? [] : [[{ text: '🔌 Wieder einschalten', data: `on:p${printer}` }]] };
    } catch (e) {
      const ask = { html: escHtml(e.message), buttons: [[{ text: '⚠ Trotzdem ausschalten', data: `off:p${printer}:anyway` }]] };
      return { done: false, ...(e.confirm ? ask : { html: `Geht gerade nicht: ${escHtml(e.message)}` }) };
    }
  }
  // Telegram buttons: pattern of the button data → reply (the first match wins)
  /** @type {Array<[RegExp, (mm: RegExpMatchArray) => BotAnswer | Promise<BotAnswer>, import('./feature-needs.js').Needs]>} */
  const BOT_BUTTONS = [
    [new RegExp(`^b:(\\d+):(${RESULT_WORDS})$`), botBook, ['printing']],
    [new RegExp(`^r:(\\d+):(${RESULT_WORDS})$`), botRate, ['printing']],
    [/^tl:j(\d+)$/, (mm) => botTimelapse(Number(mm[1])), ['timelapse']],
    [/^(on|off):p(?::(\d+))?(?::(anyway))?$/, botPowerSwitch, OUTLET_NEEDS],
  ];
  /**
   * Answers to Telegram buttons (book, rate, time-lapse, printer socket).
   * @param {string} data button data
   * @returns {Promise<{html: string, done: boolean, buttons?: object[][], video?: Buffer}>}
   */
  async function onBotButton(data) {
    for (const [re, answer, needs] of BOT_BUTTONS) {
      const mm = String(data).match(re);
      const off = mm && offNotice(needs, /** @type {any} */ (core.late.featOn));
      if (mm) return off ? { html: off, done: false } : answer(mm);
    }
    return { html: 'Unbekannter Knopf.', done: true };
  }
  // Reply of a bot command as text (for trying out without Telegram): /api/bot/preview?c='bestand'&arg=petg
  /**
   * Preview of a Telegram command (for 'Einstellungen › Benachrichtigungen').
   * @param {URL} url ?c=command&arg=
   * @returns {{ text: string }}
   */
  function botPreview(url) {
    const c = bot._commands, arg = url.searchParams.get('arg') || '';
    /** @type {Record<string, Function>} */
    const commands = { stock: () => c.cmdStock(arg), spool: () => c.cmdSpool(arg), ams: c.cmdAms, printer: c.cmdPrinter, offers: c.cmdOffers,
      cart: () => c.cmdCart(false), wishlist: () => c.cmdCart(true), low: c.cmdTight, costs: () => c.cmdCosts(arg), context: () => c.context(arg) };
    const word = url.searchParams.get('c') || '';
    const id = word === 'kontext' ? 'context' : commandId(word);
    const command = commands[id];
    if (!command) throw new HttpError(400, 'Unbekannter Befehl');
    return { text: offNotice(BOT_NEEDS[id] || [], /** @type {any} */ (c.featureOn)) || command() };
  }

  Object.assign(core, /** @satisfies {CoreTelegramButtons} */ ({ onBotButton, botPreview }));
}
