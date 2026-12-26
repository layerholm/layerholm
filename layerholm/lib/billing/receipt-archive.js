// Receipt archive (feature "receipt_archive", off by default): store receipts and customer data as files outside the container.
//   Receipts:       every invoice, cancellation, credit note and dunning notice as a PDF – depending on the "e-invoice" setting (einvoice_format)
//                   additionally the XRechnung (XML), or directly as a ZUGFeRD PDF – in <target>/Belege/<year>/ (lib/billing/receipt-archive-receipts.js).
//   Customer data:  customers, orders with customer and the outgoing invoice book as CSV in <target>/Kundendaten/<date_time>/;
//                   only a configurable number of snapshots is kept (GDPR) – lib/billing/receipt-archive-customers.js.
//   Target:         the same share as the NAS copy of the backup (lib/backup/offsite.js) or a separate one (lib/backup/network-target.js).
// This file: settings, schedule, runs one after another, status and alerts.
// Why two separate schedules: receipts are added one at a time and never change – they should be stored outside soon after
// being created ("after every new receipt"). Customer data is a complete snapshot each time that displaces an older one –
// "after every receipt" would use up the kept snapshots in a short time; daily or weekly fits there.
import { rejectOwnFolder } from '../backup/offsite.js';
import { storedTime } from '../util/clock.js';
import { createNetworkTarget, targetKind, checkAccessInput, targetLabel } from '../backup/network-target.js';
import { errorText, quietReport } from '../util/util.js';
import { createReceiptsStorage, stableHash } from './receipt-archive-receipts.js';
import { createCustomersStates, dropCsvRows } from './receipt-archive-customers.js';
import { settingSet, settingDelete } from '../core/setting-save.js';
import { RECEIPTS_FOLDER, CUSTOMERS_FOLDER } from '../util/user-file-names.js';
import { wordNew } from '../backup/old-words.js';

export { stableHash, dropCsvRows };

const RECEIPT_MODES = ['per_receipt', 'daily', 'weekly', 'manual'];
const CUSTOMERS_MODES = ['daily', 'weekly', 'manual'];
const DEFAULT_RECEIPTS = { mode: 'per_receipt', time: '02:30', day: 0 };
const DEFAULT_CUSTOMERS = { mode: 'weekly', time: '03:30', day: 0, keep: 8 };
const MAX_KEEP = 100;
const TICK_MS = 60 * 1000;
const RETRY_AFTER_MS = 60 * 60 * 1000; // "after every receipt": retry a failed storage hourly
const AFTER_RECEIPT_DELAY_MS = 1500; // several receipts in quick succession (cancellation + new invoice) in one run
const STATUS_LIST_MAX = 20; // the status remembers this many file names (conflicts, notes)
// Housekeeping (rotation, pending deletions after anonymizing, earlier targets) at most this often
const HOUSEKEEPING_MS = 60 * 60 * 1000;
/** Second line of the alerts about a failed or incomplete archive */
const CHECK_ARCHIVE = 'Einstellungen › Datensicherung & Export › Belegarchiv prüfen.';

/**
 * @typedef {object} ArchivePlan schedule
 * @property {string} mode per_receipt | daily | weekly | manual
 * @property {string} time "HH:MM" (local time of the server)
 * @property {number} day weekday 0 = Sunday … 6 = Saturday
 * @property {number} [keep] customer data only: number of snapshots to keep
 */
/** @typedef {import('./receipt-archive-receipts.js').ReceiptRun} ReceiptRun */

/**
 * Checks a time in the format HH:MM.
 * @param {string} t "HH:MM"
 * @returns {boolean}
 */
const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''));

/** Last scheduled time up to now (daily / weekly), otherwise null. @param {ArchivePlan} plan @param {Date} [now] @returns {Date|null} */
export function lastSlot(plan, now = new Date()) {
  if (plan.mode !== 'daily' && plan.mode !== 'weekly') return null;
  const [h, m] = plan.time.split(':').map(Number);
  const weekly = plan.mode === 'weekly';
  const slot = new Date(now);
  slot.setHours(h, m, 0, 0);
  if (weekly) slot.setDate(slot.getDate() - ((slot.getDay() - plan.day + 7) % 7));
  if (slot > now) slot.setDate(slot.getDate() - (weekly ? 7 : 1));
  return slot;
}
/** Next scheduled time (for display), otherwise null. @param {ArchivePlan} plan @param {Date} [now] @returns {Date|null} */
export function nextSlot(plan, now = new Date()) {
  const last = lastSlot(plan, now);
  if (!last) return null;
  const next = new Date(last);
  next.setDate(next.getDate() + (plan.mode === 'weekly' ? 7 : 1));
  return next;
}
/**
 * Is a scheduled run due? (last attempt before the last scheduled time – also catch up if the
 * server was off at the scheduled time). The timer itself uses planDue (based on the last success);
 * isDue remains as a simple rule for the schedule tests.
 * @param {ArchivePlan} plan
 * @param {string|undefined} lastIso last attempt
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isDue(plan, lastIso, now = new Date()) {
  const slot = lastSlot(plan, now);
  return !!slot && !(storedTime(lastIso, now.getTime()) >= slot.getTime());
}
/**
 * Is a scheduled run (daily/weekly) due? The last SUCCESS is what counts: after an error it is retried hourly
 * until it works – not only at the next appointment (and not every minute).
 * @param {ArchivePlan} plan
 * @param {Record<string, any>} st last state (at = last attempt, ok_at = last success, failed_at = last error)
 * @param {Date} [now]
 * @returns {boolean}
 */
export function planDue(plan, st, now = new Date()) {
  const slot = lastSlot(plan, now);
  if (!slot) return false;
  // states from before ok_at existed: at counts as success if the run worked
  const okAt = st.ok_at || (st.ok !== false ? st.at : null);
  if (storedTime(okAt, now.getTime()) >= slot.getTime()) return false;
  const failedAt = st.ok === false ? st.failed_at || st.at : null;
  return !(now.getTime() - storedTime(failedAt, now.getTime()) < RETRY_AFTER_MS);
}

/**
 * Validate the schedule from the form.
 * @param {any} input
 * @param {ArchivePlan} current
 * @param {string[]} modes allowed modes
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {ArchivePlan}
 */
export function checkPlan(input, current, modes, HttpError) {
  const p = { ...current, ...(input && typeof input === 'object' ? input : {}) };
  p.mode = wordNew('modes', p.mode); // an old word of a request or stored plan
  if (!modes.includes(p.mode)) throw new HttpError(400, 'Häufigkeit unbekannt');
  if (!validTime(p.time)) throw new HttpError(400, 'Uhrzeit wie 02:30 angeben');
  const day = Number(p.day);
  if (!Number.isInteger(day) || day < 0 || day > 6) throw new HttpError(400, 'Wochentag unbekannt');
  const plan = { mode: p.mode, time: p.time, day };
  if (current.keep === undefined) return plan;
  const keep = Math.round(Number(p.keep));
  if (!(keep >= 1 && keep <= MAX_KEEP)) throw new HttpError(400, `Stände behalten: 1 bis ${MAX_KEEP}`);
  return { ...plan, keep };
}

/**
 * Schedule of the receipt archive: timer every minute, store with a delay "after every new receipt", start due runs.
 * Holds its own state (timer, lock, last housekeeping); the runs themselves come from createReceiptArchive.
 * @param {object} deps
 * @param {(name: string) => boolean} deps.featOn is the feature on?
 * @param {() => Record<string, any>} deps.cfg settings of the receipt archive
 * @param {() => { target: string }} deps.access effective target
 * @param {() => Record<string, any>} deps.status last state per part
 * @param {() => Promise<any>} deps.runReceipts run for the receipts
 * @param {() => Promise<any>} deps.runCustomers run for the customer data
 * @param {{ stateTargets: () => any[], housekeeping: () => Promise<any> }} deps.customers customer data snapshots
 * @param {(fn: () => Promise<any>) => Promise<any>} deps.serial queue a run at the back (never two at the same time)
 * @returns {{ afterNewReceipt: () => void, tick: (now?: Date) => Promise<void>, start: () => void }}
 */
function createReceiptArchiveSchedule({ featOn, cfg, access, status, runReceipts, runCustomers, customers, serial }) {
  let pendingTimer = null;
  /** After a new receipt (invoice, cancellation, credit note, dunning notice): with "after every new receipt", store it right away. @returns {void} */
  function afterNewReceipt() {
    if (!featOn('receipt_archive') || cfg().receipts.mode !== 'per_receipt' || !access().target) return;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => runReceipts().catch(() => { /* is in the status and gets reported */ }), AFTER_RECEIPT_DELAY_MS);
    pendingTimer.unref();
  }
  let checkedSinceStart = false;
  /**
   * Are receipts due now? "After every receipt": check once at start and hourly after that – this also catches up
   * what was missed (a receipt while the target was gone; a restart before the delayed run) and retries an error hourly.
   * A run without new receipts only lists the year folders (same size → skipped, nothing is generated again).
   * @param {ArchivePlan} plan
   * @param {Record<string, any>} st last state
   * @param {Date} now
   * @returns {boolean}
   */
  function receiptsDue(plan, st, now) {
    if (plan.mode !== 'per_receipt') return planDue(plan, st, now);
    if (!st.at || !checkedSinceStart) return true;
    return now.getTime() - Date.parse(st.at) >= RETRY_AFTER_MS;
  }
  let ticking = false, lastHousekeeping = 0;
  /**
   * Timer (every minute): start due runs. With a lock: if a pass on a slow share is not finished after one
   * minute, the next one would otherwise start the same runs again (many customer data snapshots that rotate away real
   * older snapshots).
   * @param {Date} [now]
   * @returns {Promise<void>}
   */
  async function tick(now = new Date()) {
    if (ticking) return;
    ticking = true;
    try { await tickOnce(now); } finally { ticking = false; }
  }
  /**
   * One pass of the timer: start due runs for receipts and customer data.
   * @param {Date} now
   * @returns {Promise<void>} one pass of the timer
   */
  async function tickOnce(now) {
    // Housekeeping (GDPR) even with the feature off and in "manual" mode – as soon as there are snapshots of ours anywhere
    if (customers.stateTargets().length && Math.abs(now.getTime() - lastHousekeeping) >= HOUSEKEEPING_MS) {
      lastHousekeeping = now.getTime();
      await serial(customers.housekeeping);
    }
    if (!featOn('receipt_archive') || !access().target) return;
    const c = cfg();
    if (receiptsDue(c.receipts, status().receipts || {}, now)) {
      checkedSinceStart = true;
      await runReceipts().catch(() => {}); // error: status + alert
    }
    // read the status again after the receipts run (it has just written it)
    if (planDue(c.customers, status().customers || {}, now)) await runCustomers().catch(() => {}); // error: status + alert (failed() in runCustomers)
  }
  /**
   * Starts the timer of the receipt archive (every minute).
   * @returns {void}
   */
  function start() { setInterval(() => { tick().catch((e) => console.error('Belegarchiv:', errorText(e))); }, TICK_MS).unref(); }

  return { afterNewReceipt, tick, start };
}

/**
 * The archive settings as the code uses them, with defaults for what is missing.
 * @param {Record<string, any>} s all settings
 * @returns {{ destination: string, target: string, user: string, domain: string, pass: string, receipts: ArchivePlan, customers: ArchivePlan }}
 */
function archiveConfig(s) {
  const o = s.receipt_archive && typeof s.receipt_archive === 'object' ? s.receipt_archive : {};
  return { destination: wordNew('destinations', o.destination) === 'own' ? 'own' : 'nas', target: o.target || '', user: o.user || '', domain: o.domain || '',
    pass: typeof s.receipt_archive_pass === 'string' ? s.receipt_archive_pass : '',
    receipts: { ...DEFAULT_RECEIPTS, ...(o.receipts || {}) }, customers: { ...DEFAULT_CUSTOMERS, ...(o.customers || {}) } };
}
/**
 * Last state per part as stored (setting receipt_archive_status).
 * @param {Record<string, any>} s all settings
 * @returns {Record<string, any>}
 */
function storedStatusOf(s) { return s.receipt_archive_status && typeof s.receipt_archive_status === 'object' ? s.receipt_archive_status : {}; }
/**
 * Last state per part with the English part names.
 * @param {Record<string, any>} s all settings
 * @returns {{ receipts?: Record<string, any>, customers?: Record<string, any>, purge?: Record<string, any> }}
 */
function statusOf(s) {
  const t = storedStatusOf(s);
  return { ...(t.receipts ? { receipts: t.receipts } : {}), ...(t.customers ? { customers: t.customers } : {}), ...(t.purge ? { purge: t.purge } : {}) };
}
/**
 * The part to archive from a request (old or new word; unknown = both).
 * @param {unknown} value what from the request
 * @returns {string} receipts, customers or both
 */
function partOf(value) {
  const part = wordNew('parts', value);
  return part === 'receipts' || part === 'customers' ? part : 'both';
}
/**
 * An own target of the archive: entered and outside the app's backup folder.
 * @param {{ target: string }} own
 * @param {string} dataDir
 * @param {import('../core/types.js').HttpErrorClass} HttpError
 * @returns {void}
 */
function checkOwnTarget(own, dataDir, HttpError) {
  if (!own.target) throw new HttpError(400, 'Eigenes Ziel eintragen');
  rejectOwnFolder(own, dataDir, HttpError);
}

/**
 * Create the receipt archive.
 * @param {{ db: import('../core/types.js').Db, DATA_DIR: string, getSettings: import('../core/types.js').GetSettingsFn,
 *   notify: (kind: string, key: string, message: object) => Promise<any>, HttpError: import('../core/types.js').HttpErrorClass,
 *   featOn: import('../core/types.js').FeatOnFn, today: import('../core/types.js').TodayFn, offsite: { access: () => import('../core/types.js').NetworkAccess },
 *   invoiceMod: Record<string, any>, dunning: Record<string, any> }} deps
 * @returns {ReceiptArchiveApi}
 */
export function createReceiptArchive({ db, DATA_DIR, getSettings, notify, HttpError, featOn, today, offsite, invoiceMod, dunning }) {
  const net = createNetworkTarget({ DATA_DIR });
  // State shared with lib/billing/receipt-archive-receipts.js: activeRun = running receipts run (progress),
  // job = "Back up now" in the background (lock against a double start)
  /** @type {{ activeRun: ReceiptRun|null, job: { what: string, phase: string }|null }} */
  const state = { activeRun: null, job: null };
  // what is already stored (per target): size and comparison value – so not everything has to be read every time
  db.exec(`CREATE TABLE IF NOT EXISTS receipt_archive_files (target TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL,
    hash TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (target, name))`);
  /** Save a setting as JSON. @type {(k: string, v: any) => void} */
  const setKey = (k, v) => { settingSet(db, k, v); };

  /** Stored settings of the receipt archive with defaults. @returns {ReturnType<typeof archiveConfig>} */
  const cfg = () => archiveConfig(getSettings());
  /** Returns the last state per part. @returns {ReturnType<typeof statusOf>} */
  const status = () => statusOf(getSettings());
  /**
   * Returns the effective target (own or that of the NAS copy)
   * @returns {import('../core/types.js').NetworkAccess} effective target (own or that of the NAS copy)
   */
  function access() {
    const c = cfg();
    if (c.destination === 'own') return { target: c.target, user: c.user, pass: c.pass, domain: c.domain };
    return offsite.access();
  }
  /**
   * Throws 404 if the receipt archive feature is switched off.
   * @returns {void} throws 404 if the feature is switched off
   */
  function assertOn() {
    if (!featOn('receipt_archive')) throw new HttpError(404, 'Das Belegarchiv ist unter Einstellungen › Funktionen ausgeschaltet');
  }
  /**
   * Effective access to the target; throws if no target is entered.
   * @returns {import('../core/types.js').NetworkAccess} throws if no target is entered
   */
  function needAccess() {
    const a = access();
    if (a.target) return rejectOwnFolder(a, DATA_DIR, HttpError);
    throw new HttpError(400, cfg().destination === 'own' ? 'Kein Ziel eingetragen'
      : 'Bei der Kopie auf Netzlaufwerk / NAS ist noch kein Ziel eingetragen. Trage dort eins ein oder wähle hier ein eigenes Ziel');
  }

  // ---------- Runs one after another, status, alerts ----------
  let chain = Promise.resolve();
  /**
   * Runs one after another (schedule, "after every receipt" and "Back up now" must not overtake each other)
   * @template T
   * @param {() => Promise<T>} fn
   * @returns {Promise<T>}
   */
  function serial(fn) {
    const p = chain.then(fn);
    chain = p.then(() => {}, () => {});
    return p;
  }
  /** Save the status of a part; at = time of this attempt (always now). @type {(part: 'receipts'|'customers'|'purge', value: Record<string, any>) => void} */
  const setStatus = (part, value) => {
    setKey('receipt_archive_status', { ...storedStatusOf(getSettings()), [part]: { ...value, at: new Date().toISOString() } });
  };
  /** Send an alert about the receipt archive (alert kind receipt_archive). @type {(key: string, title: string, text: string) => void} */
  const sendAlert = (key, title, text) => {
    quietReport(notify, 'receipt_archive', key, { title, text, hash: '#settings?g=backup&f=receipt-archive-settings', priority: 4 });
  };
  const receipts = createReceiptsStorage({ db, net, invoiceMod, dunning, needAccess, state });
  const customers = createCustomersStates({ db, net, getSettings, cfg, access, needAccess, offsite, setKey, invoiceMod, setStatus, sendAlert, serial });

  // ---------- Settings ----------
  /**
   * Returns settings without the password, with status and progress.
   * @returns {Record<string, any>} settings without the password, with status and progress
   */
  function publicConfig() {
    assertOn();
    const c = cfg(), a = access(), nas = offsite.access();
    const count = a.target ? db.prepare('SELECT COUNT(*) AS n FROM receipt_archive_files WHERE target = ?').get(a.target).n : 0;
    const next = (plan) => { const d = nextSlot(plan); return d ? d.toISOString() : null; };
    return { destination: c.destination, target: c.target, user: c.user, domain: c.domain, pass_set: !!c.pass, kind: targetKind(c.target),
      nas_target: nas.target, effective: a.target ? targetLabel(a.target) : '', receipts: c.receipts, customers: c.customers,
      next: { receipts: next(c.receipts), customers: next(c.customers) }, archived: count, format: invoiceMod.defaultFormat(), status: status(),
      // GDPR: customers not yet removed from the snapshots and earlier targets with snapshots (delete there yourself if needed)
      purge_pending: customers.pendingPurges().length, old_targets: customers.oldTargets().map((t) => targetLabel(t, [CUSTOMERS_FOLDER])),
      running: !!(state.job || state.activeRun), progress: progress() };
  }
  /**
   * Save settings (target, access, schedules).
   * @param {import('../core/types.js').JsonBody} body
   * @returns {Record<string, any>} new settings (publicConfig)
   */
  function save(body) {
    assertOn();
    const c = cfg();
    const target = wordNew('destinations', body.destination ?? c.destination) === 'own' ? 'own' : 'nas';
    const own = checkAccessInput(body, c, HttpError);
    if (target === 'own') checkOwnTarget(own, DATA_DIR, HttpError);
    const receiptsPlan = checkPlan(body.receipts, c.receipts, RECEIPT_MODES, HttpError);
    const customersPlan = checkPlan(body.customers, c.customers, CUSTOMERS_MODES, HttpError);
    setKey('receipt_archive', { destination: target, ...own, receipts: receiptsPlan, customers: customersPlan });
    // change the password only if one was entered ("-" = delete) – as with the NAS copy
    if (typeof body.pass === 'string' && body.pass) {
      if (body.pass === '-') settingDelete(db, 'receipt_archive_pass');
      else setKey('receipt_archive_pass', body.pass);
    }
    return publicConfig();
  }

  /** Store receipts, remember the result, report errors/conflicts. @param {{ manual?: boolean }} [opts] @returns {Promise<ReceiptRun>} */
  function runReceipts({ manual = false } = {}) {
    return serial(async () => {
      try {
        const r = await receipts.archiveReceipts();
        const prev = status().receipts || {};
        setStatus('receipts', receiptsStatus(r, prev));
        reportReceipts(r, manual, prev.conflicts || []);
        return r;
      } catch (e) { failed('receipts', e, manual); throw e; }
    });
  }
  /**
   * Status after a receipts run. Remember success and error separately: the schedule is based on the last
   * success (planDue).
   * @param {ReceiptRun} r
   * @param {Record<string, any>} prev previous status
   * @returns {Record<string, any>}
   */
  function receiptsStatus(r, prev) {
    const ok = !r.errors.length, now = new Date().toISOString();
    const times = ok ? { ok_at: now, failed_at: null } : { ok_at: prev.ok_at || null, failed_at: now };
    return { ok, ...times, total: r.total, written: r.written, adopted: r.adopted, skipped: r.skipped, error: ok ? null : `${r.errors.length} Datei(en): ${r.errors[0]}`,
      conflicts: r.conflicts.slice(0, STATUS_LIST_MAX), conflict_count: r.conflicts.length, warnings: r.warnings.slice(0, STATUS_LIST_MAX), warning_count: r.warnings.length };
  }
  /**
   * Alert about receipts: errors once a day, each conflict only once.
   * @param {ReceiptRun} r
   * @param {boolean} manual "Back up now": the result is visible anyway
   * @param {string[]} known conflicts of the last run – do not report again (runs come hourly)
   * @returns {void}
   */
  function reportReceipts(r, manual, known) {
    if (r.written) console.log(`Belegarchiv: ${r.written} Datei(en) abgelegt`);
    if (manual) return;
    if (r.errors.length) {
      sendAlert(`receipt-archive:error:${today()}`, '🗄️ Belegarchiv: Belege nicht abgelegt',
        `${r.errors.length} Datei(en): ${r.errors[0]}\n${CHECK_ARCHIVE}`);
    }
    for (const c of r.conflicts.filter((x) => !known.includes(x))) {
      sendAlert(`receipt-archive:conflict:${c}`, '🗄️ Belegarchiv: Datei nicht überschrieben',
        `${c}\nIm Archiv liegt schon eine Datei mit diesem Namen, aber anderem Inhalt. Sie bleibt unverändert. Prüfe sie selbst.`);
    }
  }
  /**
   * Remember a failed run and report it (except for "Back up now").
   * @param {'receipts'|'customers'} part
   * @param {Error} e
   * @param {boolean} manual
   * @returns {void}
   */
  function failed(part, e, manual) {
    // previous details (including ok_at = last success) stay; failed_at controls the hourly retry
    setStatus(part, { ...(status()[part] || {}), ok: false, error: e.message, failed_at: new Date().toISOString() });
    const label = part === 'receipts' ? RECEIPTS_FOLDER : CUSTOMERS_FOLDER;
    console.error(`Belegarchiv (${label}):`, errorText(e));
    if (!manual) sendAlert(`receipt-archive:${part}:${today()}`, `🗄️ Belegarchiv: ${label} nicht gesichert`, `${e.message}\n${CHECK_ARCHIVE}`);
  }
  /**
   * Back up customer data, remember the result, report errors.
   * @param {{ manual?: boolean }} [opts]
   * @returns {Promise<{ folder: string, files: number, removed: number, warnings: string[] }>}
   */
  function runCustomers({ manual = false } = {}) {
    return serial(async () => {
      try {
        const r = await customers.saveCustomers();
        setStatus('customers', { ok: true, ok_at: new Date().toISOString(), failed_at: null, folder: r.folder, files: r.files, removed: r.removed,
          warnings: r.warnings, error: null });
        return r;
      } catch (e) { failed('customers', e, manual); throw e; }
    });
  }

  /**
   * "Back up now": receipts and customer data in the background. The answer comes immediately – a first run with thousands of
   * receipts takes minutes on a share, and no browser waits that long. Progress: publicConfig().progress.
   * @param {import('../core/types.js').JsonBody} body { what: 'receipts' | 'customers' | 'both' }
   * @returns {Record<string, any>} settings including status and started: true
   * @throws {Error} 409 if "Back up now" is already running (a second click must not queue a second run)
   */
  function runNow(body = {}) {
    assertOn();
    needAccess();
    if (state.job) throw new HttpError(409, 'Die Sicherung läuft schon. Warte, bis sie fertig ist');
    const what = partOf(body.what);
    const j = { what, phase: what === 'customers' ? 'customers' : 'receipts' };
    state.job = j;
    runJob(j).finally(() => { state.job = null; });
    return { ...publicConfig(), started: true };
  }
  /**
   * Runs the job; result and errors are in the status afterwards.
   * @param {{ what: string, phase: string }} j
   * @returns {Promise<void>} result and errors are in the status afterwards
   */
  async function runJob(j) {
    try {
      if (j.what !== 'customers') await runReceipts({ manual: true });
      j.phase = 'customers';
      if (j.what !== 'receipts') await runCustomers({ manual: true });
    } catch { /* failed() has already noted the error in the status; do not even try the customer data after a connection error */ }
  }
  /**
   * Returns the running storage (also from the schedule)
   * @returns {{ manual: boolean, phase: string, done: number, total: number } | null} running storage (also from the schedule)
   */
  function progress() {
    const { job, activeRun } = state;
    if (!job && !activeRun) return null;
    // a receipts run shows files; "Back up now" in the queue or at the customer data shows only the phase
    if (activeRun) return { manual: !!job, phase: 'receipts', done: activeRun.done, total: activeRun.total };
    return { manual: true, phase: job.phase, done: 0, total: 0 };
  }
  /**
   * Returns a write test in the target.
   * @returns {Promise<{ ok: true, message: string }>} write test in the target
   */
  async function test() {
    assertOn();
    const a = needAccess();
    try { await net.probe(a); } catch (e) { throw new HttpError(400, e.message); }
    return { ok: true, message: `${targetLabel(a.target)} beschreibbar. Belege kommen nach ${targetLabel(a.target, [RECEIPTS_FOLDER])}` };
  }

  // ---------- Schedule (createReceiptArchiveSchedule) ----------
  const { afterNewReceipt, tick, start } = createReceiptArchiveSchedule({ featOn, cfg, access, status, runReceipts, runCustomers, customers, serial });
  /**
   * Returns the state for the status page and Home Assistant.
   * @returns {{ on: boolean, target: string, receipts: Record<string, any>, customers: Record<string, any>, purge_pending: number }} state for the status page and Home Assistant
   */
  function summary() {
    const st = status();
    return { on: featOn('receipt_archive'), target: access().target, receipts: st.receipts || {}, customers: st.customers || {}, purge_pending: customers.pendingPurges().length };
  }
  return { publicConfig, save, runNow, test, afterNewReceipt, purgeCustomer: customers.purgeCustomer, tick, start, summary };
}
/**
 * @typedef {object} ReceiptArchiveApi
 * @property {() => Record<string, any>} publicConfig settings without the password, with status
 * @property {(body: import('../core/types.js').JsonBody) => Record<string, any>} save
 * @property {(body?: import('../core/types.js').JsonBody) => Record<string, any>} runNow "Back up now" (starts in the background)
 * @property {() => Promise<{ ok: true, message: string }>} test check the connection
 * @property {() => void} afterNewReceipt call after invoice/cancellation/credit note/dunning notice
 * @property {(customerNo: string) => void} purgeCustomer after anonymizing: remove the customer's rows from the snapshots
 * @property {(now?: Date) => Promise<void>} tick due runs (timer)
 * @property {() => void} start start the timer
 * @property {() => Record<string, any>} summary state for the status page and Home Assistant
 */
