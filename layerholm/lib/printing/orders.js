// Jobs from the printer: detect start, pause and end of a print (printer_jobs), events per job (timeline),
// fetch the print file and the list of open jobs. Related:
//   lib/printing/order-history.js  record color and slot changes during the print
//   lib/core/fallback-role.js      after the print: book the spools the printer really printed from
//   lib/printing/order-message.js  message "print done / cancelled"
// The timing logic of the detection is delicate (every printer reports states slightly differently, sometimes still the old print for a moment):
// every condition below has a reason, change it only with tests against real printer messages.
import fs from 'node:fs';
import { errorText, jsonOr } from '../util/util.js';
import path from 'node:path';
import { isConfigured, ifaceOf } from '../printers/adapters/index.js';
import { handsOutFile } from '../printers/printer-types.js';
import { createOrderHistory } from './order-history.js';
import { createFallbackRole } from '../core/fallback-role.js';
import { createOrderMessage } from './order-message.js';
import { createPastJobs } from './past-job.js';
import { eventsForView } from './event-view.js';
import { createJobResume, followedWithoutGap, plausibleStart, reportedStart, NO_NAME } from './job-resume.js';
import { createJobClock } from './job-clock.js';
import { createEndDue, bookOnFile, bookOnSlot } from './end-due.js';
import { createFileChecks, readFacts } from './print-file-check.js';
import { ONLY_OTHER_FILE } from '../printers/adapters/bambu.js';
import { reportedSpool } from './tray-usage.js';
import { monoMs } from '../util/clock.js';
import { mustExist } from '../http/http-error.js';
import { cfsAutoBook } from '../inventory/cfs-debit.js';
import { cutText } from '../../shared/cut-text.js';

/** A failed print at 100 % never ran that far: the printer still shows the print before. @param {any} report @returns {number|null} */
const percentAtEnd = (report) => (report.state === 'FAILED' && (report.percent ?? 0) >= 100 ? null : report.percent);
/** A new print passes this share within its first messages: a much higher value before it was left over from the print before */
const EARLY_PERCENT = 5;
const STALE_DROP = 10;
/**
 * Progress of a running print: the highest one seen. Printer programs fall back to 0 (or nothing) at the abort (Klipper,
 * Creality, Bambu), so a lower value does not count, except early in a print: then the higher one belonged to the print before.
 * A preparing printer shows no progress of this print yet.
 * @param {number|null} seen stored progress
 * @param {any} report
 * @returns {number|null}
 */
function peakPercent(seen, report) {
  const now = report.percent;
  if (now === null || report.state === 'PREPARE') return seen;
  if (seen === null || now >= seen) return now;
  return now > 0 && now <= EARLY_PERCENT && seen - now > STALE_DROP ? now : seen;
}
/**
 * Progress a print ended with. Of a cancelled one the highest seen; null = the app has nothing to go by (it was not there and
 * the printer names none, or 0), which is not the same as "0 % printed".
 * @param {any} job
 * @param {any} report
 * @param {boolean} followed
 * @returns {number|null}
 */
function endPercent(job, report, followed) {
  if (report.state === 'FINISH') return report.percent ?? job.percent;
  if (followed && job.state === 'PREPARE') return 0;
  const reported = percentAtEnd(report);
  const best = job.percent === null && reported === null ? null : Math.max(job.percent ?? 0, reported ?? 0);
  return !followed && !best ? null : best;
}
/** Title of the timeline entry of a cancelled print. @param {number|null} percent @returns {string} */
const abortedTitle = (percent) => (percent === null ? '⛔ Abgebrochen' : `⛔ Abgebrochen bei ${percent} %`);
/**
 * Only the end was reported although the app was there: note it, so that nobody claims it was away.
 * @param {any} report
 * @param {any} job
 * @param {(id: number, kind: string, title: string, text?: string) => void} jobEvent
 */
function noteUnwatched(report, job, jobEvent) {
  if (!followedWithoutGap({ seen_at: report.runtime.lastSeen.heard })) return;
  jobEvent(job.id, 'unwatched', 'Nur das Ende gemeldet', 'Der Drucker meldete das Ende, ohne dass die App den Druck laufen sah.');
}
/**
 * The timeline of a job that runs after all. Without a start in it, the early "done" was the printer still showing the print before:
 * the note about the end goes, and this is the start.
 * @param {import('../core/types.js').Db} db
 * @param {number} id job
 * @param {{ exact: number }} timing
 * @param {(id: number, kind: string, title: string, text?: string|null) => void} jobEvent
 */
function noteRunsAfterAll(db, id, timing, jobEvent) {
  if (db.prepare("SELECT 1 FROM job_events WHERE job_id = ? AND kind = 'start'").get(id)) return jobEvent(id, 'start', '🖨 Druck läuft wieder');
  db.prepare("DELETE FROM job_events WHERE job_id = ? AND kind = 'unwatched'").run(id);
  jobEvent(id, 'start', '🖨 Druck gestartet', timing.exact ? null : 'Erst mitten im Druck bemerkt, Startzeit geschätzt');
}
/** A message without a job number still belongs to the most recently ended job for this long after the end */
const RECENT_JOB_MS = 60 * 60 * 1000;
/** Progress of a job that knows none yet: so far away that every message counts as a change */
const NO_PERCENT = -99;
/** Fetching the print file: after a failure at most this many times, earliest again after this pause */
const MAX_FETCH_TRIES = 10;
const FETCH_RETRY_MS = 2 * 60 * 1000;
/** This much free space must remain, otherwise no print file is fetched */
const MIN_FREE_FOR_FILE_B = 60 * 1024 * 1024;
/** Lengths in job_events */
const MAX_EVENT_TITLE_CHARS = 200;
const MAX_EVENT_TEXT_CHARS = 1500;
const MAX_FILE_ERROR_CHARS = 300;
/** This many open jobs the list shows */
const OPEN_JOBS_LIMIT = 30;

/**
 * @typedef {object} PrinterReport one state message of the printer, prepared
 * @property {any} raw message as it arrived
 * @property {any} runtime running connection of the printer (pid, lastSeen)
 * @property {any} print raw.print
 * @property {string} state gcode_state (RUNNING, PAUSE, FINISH …)
 * @property {string} prefix prefix of the job key ("" for the main printer, otherwise "p<printer>:")
 * @property {string} name name of the print
 * @property {number|null} plate plate from the file name
 * @property {string|null} taskId job number of the printer (null if it reports none)
 * @property {number|null} percent progress
 * @property {boolean} [doubt] a stored job may or may not be this print (set by the job search, job-resume.js)
 */

/**
 * Name of a print: subtask, otherwise file name without extension, otherwise "Druck".
 * @param {any} print raw.print
 * @returns {string}
 */
function jobName(print) {
  const raw = cutText(String(print.subtask_name || String(print.gcode_file || '').split('/').pop() || 'Druck'), 255); // database, log
  return raw.replace(/\.gcode(\.3mf)?$|\.3mf$/i, '').trim() || 'Druck';
}

/** Now as an ISO time (for timestamps in printer_jobs and job_events). @returns {string} */
function nowIso() {
  return new Date().toISOString();
}

/**
 * Start time: from the printer if its clock is plausible, otherwise now; an implausible one or noticed in the middle of a print = not exact.
 * @param {PrinterReport} report
 * @returns {{ exact: number, started: string }} exact 1/0 wie in printer_jobs.start_exact
 */
function startTiming(report) {
  const start = plausibleStart(report.print);
  if (start !== null) return { exact: 1, started: new Date(start).toISOString() };
  const midPrint = report.state === 'RUNNING' && (report.percent || 0) > 1;
  return { exact: midPrint || reportedStart(report.print) !== null ? 0 : 1, started: nowIso() };
}
/**
 * Timeline per job: write and read events (start, pause, warnings), color history of the running job.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {Map<number, object>} deps.runtimes running printer connections
 * @param {() => object|null} deps.rtMain connection of the main printer
 * @param {(taskKey: string) => object|undefined} deps.jobByKey job for the key
 * @returns {{ jobEvent: (jobId: number|null, kind: string, title: string, text?: string|null, key?: string|null) => void,
 *   eventFromNotify: (type: string, key: string|null, msg: { title?: string, text?: string }) => void, jobEvents: (jobId: number) => any[],
 *   currentColorLog: (runtime: any) => any[]|null }}
 */
function createOrderTimeline({ db, runtimes, rtMain, jobByKey }) {
  /**
   * Event in a job's timeline; with key only once (the same message not twice).
   * @param {number|null} jobId without a job: nothing
   * @param {string} kind start | pause | done | fail | warn | info
   * @param {string} title
   * @param {string|null} [text]
   * @param {string|null} [key]
   * @returns {void}
   */
  function jobEvent(jobId, kind, title, text = null, key = null) {
    if (!jobId) return;
    db.prepare('INSERT OR IGNORE INTO job_events (job_id, ts, kind, title, text, key) VALUES (?, ?, ?, ?, ?, ?)')
      .run(jobId, nowIso(), kind, cutText(String(title), MAX_EVENT_TITLE_CHARS), text ? cutText(String(text), MAX_EVENT_TEXT_CHARS) : null, key);
  }
  /**
   * Write a message (warning, start, cool-down) into the timeline of its job: job from the key of the
   * message (start:12, startmat:12, cool:12, job:12), otherwise the running or just ended job of the printer the key names.
   * Start/end/pause are written by trackJob itself.
   * @param {string} type kind of message
   * @param {string|null} key key of the message
   * @param {{ title?: string, text?: string }} msg
   * @returns {void}
   */
  function eventFromNotify(type, key, msg) {
    if (!['safety', 'hms', 'start', 'cool'].includes(type)) return;
    const keyText = String(key || '');
    if (type === 'safety') return safetyEvent(keyText, msg);
    const jobMatch = keyText.match(/^(start|startmat|cool|job):(\d+)$/);
    let jobId = jobMatch ? Number(jobMatch[2]) : null;
    // pause:<printer>:<time>, hms:<printer>:<code> and quiet:<printer>:… name only the printer
    const printer = keyText.match(/^(?:pause|hms|quiet):(\d+):/);
    if (!jobId) {
      const pausedAt = keyText.match(/^pause:\d+:(\d+)/), recent = recentJob(printer ? printer[1] : null);
      const job = pausedAt ? pausedJob(recent, Number(pausedAt[1])) : recent;
      if (job) jobId = job.id;
    }
    const kind = { hms: 'warn', start: 'warn', cool: 'info' }[type];
    jobEvent(jobId, kind, msg.title || type, msg.text, key ? `n:${type}:${key}:${jobId}` : null);
  }
  /**
   * An alarm or an emergency stop concerns every printer: it stands in each running print. Dryer and detector messages concern none.
   * @param {string} key
   * @param {{ title?: string, text?: string }} msg
   * @returns {void}
   */
  function safetyEvent(key, msg) {
    if (/^(?:dryer|smoke:outage|smoke:back):/.test(key)) return;
    /** @type {any[]} */
    const seen = [...runtimes.values()];
    /** @type {any[]} */
    const jobs = seen.map((runtime) => (runtime?.lastSeen.key ? jobByKey(runtime.lastSeen.key) : null));
    for (const job of jobs) {
      if (job && !job.ended_at) jobEvent(job.id, 'warn', msg.title || 'safety', msg.text, key ? `n:safety:${key}:${job.id}` : null);
    }
  }
  /**
   * The pause message waits for its reason and the camera: by then the next print may run. The message belongs to the print before it.
   * @param {any|null} recent
   * @param {number} pausedAt time of the pause (ms)
   * @returns {any|null}
   */
  function pausedJob(recent, pausedAt) {
    const at = new Date(pausedAt).toISOString();
    if (!recent || !(recent.started_at > at)) return recent;
    return db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? AND started_at <= ? ORDER BY id DESC LIMIT 1').get(recent.printer_id, at) || recent;
  }
  /**
   * Running or just ended job: of the named printer, otherwise of the printer that reported most recently
   * (not simply the main printer first).
   * @param {string|null} printerId from the key of the message
   * @returns {any|null}
   */
  function recentJob(printerId) {
    const all = [rtMain(), ...runtimes.values()].filter(Boolean);
    const candidates = printerId ? all.filter((runtime) => String(runtime.pid) === printerId)
      : all.sort((a, b) => (b.lastSeen.at || 0) - (a.lastSeen.at || 0));
    for (const runtime of candidates) {
      const job = runtime.lastSeen.key ? jobByKey(runtime.lastSeen.key) : null;
      if (job && (!job.ended_at || Date.now() - Date.parse(job.ended_at) < RECENT_JOB_MS)) return job;
    }
    return null;
  }
  /** Timeline of a job. @param {number} jobId @returns {any[]} */
  function jobEvents(jobId) {
    return eventsForView(db, jobId);
  }
  /** Color history of the most recently seen job of a printer (for the print animation). @param {any} runtime @returns {any[]|null} */
  function currentColorLog(runtime) {
    const job = runtime && runtime.lastSeen.key ? jobByKey(runtime.lastSeen.key) : null;
    if (!job || !job.color_log) return null;
    return jsonOr(job.color_log, null);
  }
  return { jobEvent, eventFromNotify, jobEvents, currentColorLog };
}

/**
 * Register the fetched file.
 * @param {import('../core/types.js').Db} db
 * @param {number} jobId
 * @param {string} local file name
 * @returns {boolean} true = the print still runs
 */
function storeFile(db, jobId, local) {
  db.prepare('UPDATE printer_jobs SET file_name = ?, file_error = NULL WHERE id = ?').run(local, jobId);
  return !db.prepare('SELECT ended_at FROM printer_jobs WHERE id = ?').get(jobId)?.ended_at;
}

/** What the printer says right now, only if it is about this job. @param {any} conn @param {any} job @returns {any} raw.print */
function printOfJob(conn, job) {
  const print = conn.raw?.()?.print;
  return print?.gcode_state && print.gcode_state !== 'IDLE' && jobName(print) === job.name ? print : undefined;
}

/**
 * Fetch a job's print file from the printer and the list of open jobs (show, dismiss).
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {(table: string, id: number) => object|undefined} deps.getRow
 * @param {string} deps.PRINTFILES_DIR folder of the print files
 * @param {object} deps.storage storage guard (lib/db/storage.js)
 * @param {(name: string) => object} deps.parseFile
 * @param {(name: string) => void} deps.deleteFile
 * @param {(pid?: number) => object} deps.printerConfig
 * @param {Map<number, object>} deps.runtimes running printer connections
 * @param {(pid: number) => object} deps.connOf connection of a printer
 * @param {() => object} deps.getAssist lib/bot/assist.js (created only after the job module)
 * @param {{ fetching: Set<number>, fetchTries: Map<number, { n: number, at: number }> }} deps.state shared state with the done message
 * @param {(jobId: number) => any[]} deps.jobEvents timeline of a job
 * @param {ReturnType<typeof createEndDue>} deps.due marks of steps that are not yet through
 * @param {(fn: Function) => any} deps.transaction
 * @returns {{ fetchJobFile: (jobId: number, opts?: { force?: boolean }) => Promise<void>, listJobs: () => any[], dismissJob: (id: number) => { ok: true },
 *   checks: ReturnType<typeof createFileChecks> }}
 */
function createOrderFiles({ db, HttpError, getRow, PRINTFILES_DIR, storage, parseFile, deleteFile, printerConfig, runtimes, connOf, getAssist, state,
  jobEvents, due, transaction }) {
  /** The file counts: start warning, automatic booking. @param {number} jobId @param {boolean} inTime */
  function book(jobId, inTime) {
    if (bookOnFile(getAssist(), jobId, inTime)) due.booked(jobId);
  }
  /** The file did not fit: the next one of the printer, at once. @param {number} jobId */
  function fetchNext(jobId) {
    state.fetchTries.delete(jobId);
    setImmediate(() => fetchJobFile(jobId)); // after the fetch that may be running just now
  }
  const checks = createFileChecks({ db, transaction, book, markBook: due.markBook, deleteFile, fetchNext });
  /**
   * Fetch the print file from the printer (Bambu: .3mf via FTPS; Moonraker/OctoPrint/PrusaLink: G-code via HTTP, stored
   * slimmed down) and put it into the print files folder; the connection (printer-adapters) knows how. After a
   * failure do not retry on every printer message.
   * @param {number} jobId
   * @param {{ force?: boolean }} [opts] force = by hand: also without "fetch file" and without waiting time
   * @returns {Promise<void>}
   */
  async function fetchJobFile(jobId, { force = false } = {}) {
    if (state.fetching.has(jobId)) return;
    const tries = state.fetchTries.get(jobId) || { n: 0, at: -Infinity };
    if (!force && (tries.n >= MAX_FETCH_TRIES || monoMs() - tries.at < FETCH_RETRY_MS)) return;
    const job = getRow('printer_jobs', jobId);
    if (!job || job.file_name) return;
    const config = printerConfig(job.printer_id);
    if (!isConfigured(config) || (!force && !config.fetch)) return;
    // Disk almost full: do not fetch the file (the print can still be booked by hand)
    if (!storage.canWrite(MIN_FREE_FOR_FILE_B)) { noteDiskFull(jobId); return; }
    state.fetching.add(jobId);
    state.fetchTries.set(jobId, { n: tries.n + 1, at: monoMs() });
    try {
      await downloadJobFile(jobId, job, config);
    } catch (e) {
      db.prepare('UPDATE printer_jobs SET file_error = ? WHERE id = ?').run(cutText(String(e.message || e), MAX_FILE_ERROR_CHARS), jobId);
      console.error('Drucker-Datei:', errorText(e));
    } finally {
      state.fetching.delete(jobId);
    }
  }
  /**
   * Note "storage almost full" on the job, only if the text changes: otherwise a write on every
   * printer message (and every time an invalid settings cache).
   * @param {number} jobId
   * @returns {void}
   */
  function noteDiskFull(jobId) {
    const text = 'Speicher fast voll. Druckdatei nicht geholt';
    db.prepare('UPDATE printer_jobs SET file_error = ? WHERE id = ? AND file_error IS NOT ?').run(text, jobId, text);
  }
  /**
   * Fetch the file via the connection and register it; then check the start warning and book automatically if applicable.
   * @param {number} jobId
   * @param {any} job
   * @param {any} config printer settings
   * @returns {Promise<void>}
   */
  async function downloadJobFile(jobId, job, config) {
    const want = { ...job, skip: checks.rejected(jobId), picked: '' };
    const local = await connOf(job.printer_id).fetchFile(want, PRINTFILES_DIR);
    // only Bambu finds its file by the name alone, the others are told which file the printer prints
    if (config.iface === 'bambu') return checkFetched(jobId, local, want);
    state.fetchTries.delete(jobId);
    const inTime = transaction(() => {
      const running = storeFile(db, jobId, local);
      if (running) due.markBook(jobId);
      return running;
    });
    console.log(`Drucker: Datei für „${job.name}“ geholt → ${local}`);
    book(jobId, inTime);
  }
  /** Book a fetched file only if it can belong to this print. @param {number} jobId @param {string} local @param {any} want job with picked */
  async function checkFetched(jobId, local, want) {
    const plates = await readFacts(path.join(PRINTFILES_DIR, local), want.plate);
    if (!plates) { // the next try comes after the usual pause
      deleteFile(local);
      throw new Error('Die Datei ist auf dem Drucker noch nicht vollständig. Die App holt sie noch einmal');
    }
    state.fetchTries.delete(jobId);
    transaction(() => checks.hold(jobId, { file: local, id: want.picked, plates, inTime: storeFile(db, jobId, local) }));
    const job = getRow('printer_jobs', jobId);
    checks.settle(job, printOfJob(connOf(job.printer_id), job), { final: !!job.ended_at });
  }

  // ---------- Open jobs ----------
  /** Plates from the print file, shortened for the list. @param {string} fileName @returns {any[]} */
  function platesOf(fileName) {
    return (parseFile(fileName).plates || []).map((plate) => ({ index: plate.index, name: plate.name, duration_s: plate.duration_s, weight_g: plate.weight_g,
      filaments: plate.filaments.map((f) => ({ color: f.color, type: f.type, used_g: f.used_g })) }));
  }
  /** List entry: duration, file (only if still there), plates, timeline, printer name with several printers. @param {any} job @returns {any} */
  function openJobEntry(job) {
    const end = job.ended_at ? Date.parse(job.ended_at) : Date.now();
    const duration = Math.max(0, Math.round((end - Date.parse(job.started_at)) / 1000));
    const fileOk = job.file_name && fs.existsSync(path.join(PRINTFILES_DIR, job.file_name));
    const plates = fileOk ? platesOf(job.file_name) : [];
    const printerName = runtimes.size > 1 && job.printer_id ? (getRow('printers', job.printer_id) || {}).name || null : null;
    const { book_reason: _remembered, ...rest } = job;
    return { ...rest, file_name: fileOk ? job.file_name : null, duration_s: job.start_exact && !job.end_unseen ? duration : null, running: !job.ended_at, plates,
      fetching: state.fetching.has(job.id), can_fetch: canFetch(printerConfig(job.printer_id), !job.ended_at),
      spool_id: reportedSpool(job), events: jobEvents(job.id), printer_name: printerName, auto_reasons: autoReason(job) };
  }
  /**
   * Why not booked automatically? (lib/printing/print-auto-booking.js 'openBookReasons'; without a print file more precisely here: fetching right now, error …)
   * @param {any} job
   * @returns {any[]}
   */
  function autoReason(job) {
    if (checks.waiting(job)) return [{ code: 'file', text: 'Die App prüft noch, ob die geholte Datei zu diesem Druck passt. Dann bucht sie ihn selbst' }];
    try { return getAssist().openBookReasons(job, fileMissingReason); } catch (e) { console.error('Buchungsgrund:', errorText(e)); return []; }
  }
  /**
   * More precise reason when the print file is missing: being fetched, error while fetching, fetching off, printer not set up.
   * @param {any} job
   * @returns {{ code: string, text: string, link?: string, button?: string }}
   */
  function fileMissingReason(job) {
    if (state.fetching.has(job.id)) {
      return { code: 'file', text: `Die Druckdatei wird gerade vom Drucker geholt${job.ended_at ? '' : '. Passt dann alles, bucht die App den Druck selbst'}` };
    }
    if (job.file_error === ONLY_OTHER_FILE) return { code: 'file', text: ONLY_OTHER_FILE };
    if (job.file_error) return { code: 'file', text: `Die Druckdatei konnte nicht vom Drucker geholt werden: ${job.file_error}` };
    const config = printerConfig(job.printer_id);
    if (!isConfigured(config)) return { code: 'file', text: 'Der Drucker ist nicht eingerichtet. Die Druckdatei lässt sich nicht holen' };
    if (!handsOutFile(ifaceOf(config), !job.ended_at)) {
      return { code: 'file', text: handsOutFile(ifaceOf(config), true) ? 'Dieser Drucker gibt die Druckdatei nur während des Drucks heraus'
        : 'Dieser Drucker gibt keine Druckdatei heraus' };
    }
    if (!config.fetch) {
      return { code: 'file', text: '„Druckdatei beim Start vom Drucker holen“ ist für diesen Drucker aus', button: 'Einstellung öffnen',
        link: `#settings?g=printer&f=fetch${job.printer_id ? `&printer=${job.printer_id}` : ''}` };
    }
    return { code: 'file', text: 'Die Druckdatei ist noch nicht vom Drucker geholt' };
  }
  /** Open jobs: not yet captured as a print and not dismissed. @returns {any[]} */
  function listJobs() {
    return db.prepare(`SELECT * FROM printer_jobs WHERE print_id IS NULL AND dismissed = 0 ORDER BY started_at DESC LIMIT ${OPEN_JOBS_LIMIT}`).all().map(openJobEntry);
  }
  /** Dismiss a job (also delete the print file). @param {number} id @returns {{ ok: true }} */
  function dismissJob(id) {
    const job = mustExist(getRow('printer_jobs', id), 'Druck vom Drucker nicht gefunden');
    db.prepare('UPDATE printer_jobs SET dismissed = 1 WHERE id = ?').run(id);
    checks.drop(id);
    if (job.file_name) { try { deleteFile(job.file_name); } catch { /* already gone */ } }
    return { ok: true };
  }
  return { fetchJobFile, listJobs, dismissJob, checks };
}

/**
 * Prefix of the job key, so that equal job numbers of two printers do not collide. The main printer has none, but the key
 * a job already has wins: the main printer can change during a print.
 * @param {{ jobByKey: Function, main: number|null }} known
 * @param {number} pid
 * @param {string|null} taskId
 * @returns {string}
 */
function keyPrefix({ jobByKey, main }, pid, taskId) {
  const own = `p${pid}:`;
  const plain = taskId ? jobByKey(`t${taskId}`) : null;
  if (taskId && jobByKey(`${own}t${taskId}`)) return own;
  if (plain) return plain.printer_id === pid ? '' : own;
  return pid === main ? '' : own;
}

/** Would "fetch file" get anything now? @param {any} config printer settings @param {boolean} running @returns {boolean} */
const canFetch = (config, running) => isConfigured(config) && handsOutFile(ifaceOf(config), running);

/** Silence of this length during a print: a pause may have gone unnoticed */
const WATCH_GAP_MS = 30 * 1000;
/**
 * Note if the running print was not watched all the time, then a pause may have gone unnoticed. Note the slots chosen when sending, too.
 * @param {{ logUnseen: Function, logChosen: Function }} history
 * @param {PrinterReport} report
 * @param {any} job
 * @param {() => any} getAssist lib/bot/assist.js
 * @returns {void}
 */
function noteWatched(history, { runtime, raw, percent }, job, getAssist) {
  if (raw._unreachable) return;
  const seen = runtime.watched;
  if (!seen || seen.id !== job.id || monoMs() - seen.at > WATCH_GAP_MS) history.logUnseen(job, percent);
  runtime.watched = { id: job.id, at: monoMs() };
  if (history.logChosen(job, raw, runtime.pid)) bookOnSlot(getAssist, job);
}

/**
 * The job runs again: take back the end, and the name the early end carried (the previous print's). Both together, otherwise it
 * would keep that name and its file for good.
 * @param {import('../core/types.js').Db} db
 * @param {PrinterReport} report
 * @param {number} id job
 * @param {{ exact: number, started: string }} timing
 * @returns {void}
 */
function storeReopened(db, report, id, timing) {
  db.prepare('UPDATE printer_jobs SET ended_at = NULL, end_unseen = 0, percent = NULL, started_at = ?, start_exact = ?, energy_start_wh = NULL, energy_wh = NULL WHERE id = ?')
    .run(timing.started, timing.exact, id);
  db.prepare("UPDATE printer_jobs SET name = ?, plate = ?, file_name = NULL, file_error = NULL WHERE id = ? AND name IS NOT ? AND ? IS NOT ?")
    .run(report.name, report.plate, id, report.name, report.name, NO_NAME);
}

/**
 * Write the end of a job.
 * @param {import('../core/types.js').Db} db
 * @param {number} id job
 * @param {{ state: string, percent: number|null, followed: boolean }} end followed = the end was seen as it happened
 * @returns {void}
 */
function storeEnd(db, id, { state, percent, followed }) {
  db.prepare(`UPDATE printer_jobs SET state = ?, percent = ?, ended_at = ?, end_unseen = ?,
    energy_start_wh = CASE WHEN ? THEN energy_start_wh END WHERE id = ?`).run(state, percent, nowIso(), followed ? 0 : 1, followed ? 1 : 0, id);
}

/**
 * A file still waiting for its check is decided before the end is booked.
 * @param {{ checks: ReturnType<typeof createFileChecks>, getRow: (table: string, id: number) => any }} deps
 * @param {PrinterReport} report
 * @param {any} job
 * @returns {any} job, freshly read
 */
function decided({ checks, getRow }, report, job) {
  checks.settle(job, report.print, { final: true });
  return getRow('printer_jobs', job.id);
}

/**
 * Create the job module (no timers; trackJob is called on every printer message).
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {import('../core/types.js').HttpErrorClass} deps.HttpError
 * @param {(table: string, id: number) => object|undefined} deps.getRow
 * @param {(fn: Function) => any} deps.transaction
 * @param {(n: number) => number} deps.round2
 * @param {string} deps.PRINTFILES_DIR folder of the print files
 * @param {string} deps.THUMB_DIR folder of the preview images
 * @param {object} deps.storage storage guard (lib/db/storage.js)
 * @param {(s: string) => string} deps.norm
 * @param {(spool: object) => number|null} deps.effRemaining
 * @param {(spool: object) => string} deps.spoolLabel
 * @param {number} deps.DEFAULT_SPOOL_G
 * @param {Function} deps.deductedNow
 * @param {Function} deps.logUsage
 * @param {(name: string) => object} deps.parseFile
 * @param {(name: string) => void} deps.deleteFile
 * @param {Function} deps.suggestFor
 * @param {(jobId: number) => void} deps.queueHintAfter
 * @param {(jobId: number) => void} deps.queueHintDuring
 * @param {Function} deps.rebookPrintItems
 * @param {Function} deps.updatePrint
 * @param {(id: number) => object} deps.costsNewCompute recompute the costs of a print with the same duration
 * @param {() => number|null} deps.mainPrinterId
 * @param {(pid?: number) => object} deps.printerConfig
 * @param {Map<number, object>} deps.runtimes running printer connections
 * @param {() => object|null} deps.rtMain
 * @param {(pid: number) => object} deps.connOf connection of a printer
 * @param {(pid: number|null) => string} deps.prTag " · printer name" with several printers
 * @param {(pid: number) => object[]} deps.unitsOf
 * @param {(ams: object[], pid?: number) => Map<number, object>} deps.amsToApp
 * @param {Set<string>} deps.ACTIVE
 * @param {(taskKey: string) => object|undefined} deps.jobByKey
 * @param {(seconds: number) => string} deps.fmtDur
 * @param {(s: string) => string} deps.escH
 * @param {object} deps.notifications notifyConfig, notify, withdraw, stockTick
 * @param {object} deps.power fresh, keyOf, closeJobEnergy (power per job)
 * @param {(pid: number|null) => string} deps.roleOf
 * @param {() => object} deps.getAssist lib/bot/assist.js (created only after this module)
 * @param {() => object|null} deps.getTimelapse lib/camera/timelapse.js (created only later)
 * @param {(key: string) => boolean} deps.featOn is this function switched on
 * @returns {{ eventFromNotify: Function, jobEvents: Function, applyBackupSplit: Function, currentColorLog: Function, trackJob: Function,
 *   buildJobDoneMsg: Function, fetchJobFile: Function, listJobs: Function, dismissJob: Function }}
 */
export function createOrders({ db, HttpError, getRow, transaction, round2, PRINTFILES_DIR, THUMB_DIR, storage, norm, effRemaining, spoolLabel,
  DEFAULT_SPOOL_G, deductedNow, logUsage, parseFile, deleteFile, suggestFor, queueHintAfter, queueHintDuring, rebookPrintItems, updatePrint, costsNewCompute,
  mainPrinterId, printerConfig, runtimes, rtMain, connOf, prTag, unitsOf, amsToApp, ACTIVE, jobByKey, fmtDur, escH, notifications, power, roleOf,
  getAssist, getTimelapse, featOn }) {
  const { withdraw, stockTick } = notifications;
  /** Take back the job's message (done, end not seen): the printer is printing it. @param {number} jobId @returns {void} */
  const withdrawMessage = (jobId) => { withdraw(`job:${jobId}`); };
  const { fresh, keyOf } = power;
  // Shared state with the done message: which print files are being fetched right now and how often it already failed
  // (job → { n: attempts, at: last attempt }). The most recently seen job per printer is in runtime.lastSeen.
  const state = { fetching: new Set(), fetchTries: new Map() };
  const { jobEvent, eventFromNotify, jobEvents, currentColorLog } = createOrderTimeline({ db, runtimes, rtMain, jobByKey });
  const due = createEndDue({ db, transaction });
  const { fetchJobFile, listJobs, dismissJob, checks } = createOrderFiles({ db, HttpError, getRow, PRINTFILES_DIR, storage, parseFile, deleteFile,
    printerConfig, runtimes, connOf, getAssist, state, jobEvents, due, transaction });
  const history = createOrderHistory({ db, unitsOf, amsToApp, getRow, spoolLabel, jobEvent, transaction });
  const fallbackRole = createFallbackRole({ db, getRow, transaction, round2, effRemaining, spoolLabel, deductedNow, logUsage,
    costsNewCompute, jobEvent });
  const message = createOrderMessage({ db, getRow, PRINTFILES_DIR, THUMB_DIR, effRemaining, spoolLabel, DEFAULT_SPOOL_G, parseFile, suggestFor,
    queueHintAfter, printerConfig, prTag, fmtDur, escH, notifications, power, getAssist, getTimelapse, state, fetchJobFile, featOn, due });
  const past = createPastJobs({ connOf, getRow, end: endJob });
  const resume = createJobResume({ db, transaction, ACTIVE, jobEvent, applyBackupSplit: fallbackRole.applyBackupSplit, undoSplit: fallbackRole.undoSplit,
    sendUnseen: message.sendUnseen, withdrawMessage, due, recall: past.recall });
  const clock = createJobClock(db);
  // ---------- Job detection: on every printer message ----------
  /**
   * Evaluate a printer message: create a job, reopen it, note pause/progress or end it.
   * @param {any} raw printer message
   * @param {any} runtime running connection of the printer
   * @returns {void}
   */
  function trackJob(raw, runtime) {
    const report = readReport(raw, runtime);
    if (!report) return;
    clock.follow(report);
    const lastSeen = runtime.lastSeen;
    let job = resume.find(report, jobByKey);
    if (!ACTIVE.has(report.state)) runtime.watched = null;
    if (ACTIVE.has(report.state)) job = trackActive(report, job);
    else if ((report.state === 'FINISH' || report.state === 'FAILED') && (job || report.taskId)) job = trackEnded(report, job);
    resume.noteQuiet(report);
    rememberLastSeen(report, lastSeen, job);
  }
  /**
   * Process a printer message.
   * @param {any} raw
   * @param {any} runtime
   * @returns {PrinterReport|null} null without a state
   */
  function readReport(raw, runtime) {
    const print = raw.print || {};
    const state = print.gcode_state;
    if (!state) return null;
    const plateMatch = String(print.gcode_file || '').match(/plate_(\d+)\.gcode/i);
    // Job number only 0 means: the printer reports none
    const taskId = print.task_id && !/^0*$/.test(String(print.task_id)) ? String(print.task_id) : null;
    const prefix = keyPrefix({ jobByKey, main: mainPrinterId() }, runtime.pid, taskId);
    const percent = print.mc_percent != null && Number.isFinite(Number(print.mc_percent)) ? Number(print.mc_percent) : null; // Number(null) is 0
    return { raw, runtime, print, state, prefix, name: jobName(print), plate: plateMatch ? Number(plateMatch[1]) : null, taskId, percent };
  }
  /**
   * Printer prints (or prepares, pauses): create or reopen the job, note changes.
   * @param {PrinterReport} report
   * @param {any} job job so far
   * @returns {any} current job
   */
  function trackActive(report, job) {
    const timing = startTiming(report);
    if (job && job.ended_at && job.state === 'UNKNOWN') job = resume.revive(job, report.state);
    else if (!job || (job.ended_at && !report.taskId)) job = startJob(report, timing);
    else if (job.ended_at) job = reopenJob(report, job, timing);
    job = resume.takeName(report, job);
    noteStateChange(report, job);
    updateProgress(report, job);
    resume.touch(job); checks.settle(job, report.print, { message: !report.raw._unreachable });
    if (!job.file_name) fetchJobFile(job.id);
    noteWatched(history, report, job, getAssist);
    if (report.state === 'RUNNING') {
      cfsAutoBook(getAssist, report, job, due); history.logJobColor(job, report.raw, report.percent);
      if (history.logJobTray(job, report.raw, report.percent, report.runtime.pid)) bookOnSlot(getAssist, job);
    } else if (report.state === 'PAUSE') history.logPause(job, report.raw, report.percent);
    return job;
  }
  /**
   * Remember the power meter at the start, only if the print is read from the beginning.
   * @param {PrinterReport} report
   * @param {number} exact
   * @param {number} jobId
   * @returns {void}
   */
  function energyStart(report, exact, jobId) {
    const power = exact ? fresh(keyOf(roleOf(report.runtime.pid))) : null;
    if (power) db.prepare('UPDATE printer_jobs SET energy_start_wh = ? WHERE id = ?').run(power.wh, jobId);
  }
  /**
   * Create a new job (without a job number: name and start time as the key).
   * @param {PrinterReport} report
   * @param {{ exact: number, started: string }} timing
   * @returns {any} new job
   */
  function startJob(report, timing) {
    const key = report.taskId ? `${report.prefix}t${report.taskId}` : `${report.prefix}n${report.name}|${nowIso()}`;
    db.prepare(`INSERT OR IGNORE INTO printer_jobs (task_key, name, plate, state, percent, started_at, start_exact, printer_id, seen_at, doubt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(key, report.name, report.plate, report.state, peakPercent(null, report), timing.started, timing.exact, report.runtime.pid, nowIso(), report.doubt ? 1 : 0);
    const job = /** @type {any} */ (jobByKey(key));
    clock.born(job.id);
    resume.closeOthers(report.runtime.pid, job.id, !report.doubt);
    energyStart(report, timing.exact, job.id);
    jobEvent(job.id, 'start', '🖨 Druck gestartet', timing.exact ? null : 'Erst mitten im Druck bemerkt, Startzeit geschätzt');
    console.log(`Drucker: neuer Druck „${report.name}“`);
    return job;
  }
  /**
   * Job with this number runs (again), e.g. the printer briefly still reported "done" from the previous print at the start
   * with the new number. Reopen so that the done message comes at the end.
   * @param {PrinterReport} report
   * @param {any} job
   * @param {{ exact: number, started: string }} timing
   * @returns {any} job, freshly read
   */
  function reopenJob(report, job, timing) {
    transaction(() => storeReopened(db, report, job.id, timing));
    clock.born(job.id);
    resume.closeOthers(report.runtime.pid, job.id);
    withdrawMessage(job.id);
    energyStart(report, timing.exact, job.id);
    const reopened = getRow('printer_jobs', job.id);
    noteRunsAfterAll(db, reopened.id, timing, jobEvent);
    console.log(`Drucker: Druck „${report.name}“ läuft wieder`);
    return reopened;
  }
  /** Note pause and resume in the timeline. @param {PrinterReport} report @param {any} job @returns {void} */
  function noteStateChange(report, job) {
    if (job.state === report.state) return;
    const layer = report.print.layer_num != null ? ` · Schicht ${report.print.layer_num}/${report.print.total_layer_num ?? '?'}` : '';
    const at = `bei ${report.percent ?? '?'} %${layer}`;
    if (report.state === 'PAUSE') jobEvent(job.id, 'pause', '⏸ Pausiert', at);
    else if (report.state === 'RUNNING' && job.state === 'PAUSE') jobEvent(job.id, 'start', '▶ Fortgesetzt', at);
  }
  /**
   * State, progress (from 1 % difference) and plate: save, only on a change.
   * @param {PrinterReport} report
   * @param {any} job
   * @returns {void}
   */
  function updateProgress(report, job) {
    const { state, plate } = report, percent = peakPercent(job.percent, report);
    const percentMoved = percent !== null && Math.abs((job.percent ?? NO_PERCENT) - percent) >= 1;
    if (job.state !== state || percentMoved || (plate && job.plate !== plate)) {
      db.prepare('UPDATE printer_jobs SET state = ?, percent = ?, plate = COALESCE(?, plate) WHERE id = ?').run(state, percent, plate, job.id);
      try { queueHintDuring(job.id); } catch (e) { console.error('Hinweise im Druck:', errorText(e)); }
    }
  }
  /**
   * Printer reports done or cancelled.
   * @param {PrinterReport} report
   * @param {any} job previous job (may be missing, then there is a job number)
   * @returns {any} job
   */
  function trackEnded(report, job) {
    if (!job) noteUnwatched(report, job = insertOfflineJob(report), jobEvent);
    else if (!job.ended_at) { job = decided({ checks, getRow }, report, job); finishJob(report, job); state.fetchTries.delete(job.id); } // tries may be used up: start again
    // Legacy case (end time already set, state still "running", e.g. after a crash): only correct the state
    else if (ACTIVE.has(job.state)) {
      db.prepare('UPDATE printer_jobs SET state = ?, percent = ? WHERE id = ?').run(report.state, endPercent(job, report, true), job.id);
    }
    if (!job.file_name && !job.dismissed && !job.print_id) fetchJobFile(job.id);
    return job;
  }
  /** Printed while the app was off: create it as a job anyway (duration unknown). @param {PrinterReport} report @returns {any} */
  function insertOfflineJob(report) {
    const key = `${report.prefix}t${report.taskId}`;
    db.prepare(`INSERT OR IGNORE INTO printer_jobs (task_key, name, plate, state, percent, started_at, ended_at, start_exact, printer_id, doubt)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
      .run(key, report.name, report.plate, report.state, percentAtEnd(report) || null, nowIso(), nowIso(), report.runtime.pid, report.doubt ? 1 : 0);
    return jobByKey(key);
  }
  /** After a gap (app off, printer unreachable) the result is known, the time of the end is not. @param {PrinterReport} report @param {any} job */
  function finishJob(report, job) {
    const followed = followedWithoutGap(job);
    const end = { state: report.state, percent: endPercent(job, report, followed), followed };
    if (followed || !past.finish(job, end)) endJob(job, end);
  }
  /** Store the end of the job, note it in the timeline and send the message. @param {any} job @param {{ state: string, percent: number|null, followed: boolean }} end */
  function endJob(job, { state, percent, followed }) {
    const ok = state === 'FINISH';
    // ended and marked together: a start of the app finishes what the app no longer did (lib/printing/end-due.js)
    transaction(() => { storeEnd(db, job.id, { state, percent, followed }); due.mark(job.id); });
    jobEvent(job.id, ok ? 'done' : 'fail', ok ? '✅ Fertig' : abortedTitle(percent), followed ? null : 'Wann er endete, weiß die App nicht');
    console.log(`Drucker: Druck „${job.name}“ ${ok ? 'fertig' : 'abgebrochen'}`);
    message.sendJobDone(job.id).catch((e) => console.error('Druck-Meldung:', errorText(e))).finally(stockTick);
  }
  /**
   * Last seen state: remember; at = when the state or job last changed (for the assignment of
   * messages without a job number).
   * @param {PrinterReport} report
   * @param {any} lastSeen state before this message
   * @param {any} job
   * @returns {void}
   */
  function rememberLastSeen(report, lastSeen, job) {
    const key = job ? job.task_key : lastSeen.key;
    const changed = report.state !== lastSeen.state || key !== lastSeen.key;
    report.runtime.lastSeen = { state: report.state, name: report.name, key, at: changed ? Date.now() : lastSeen.at || Date.now(), heard: new Date().toISOString() };
  }
  return { eventFromNotify, jobEvents, applyBackupSplit: fallbackRole.applyBackupSplit, currentColorLog, trackJob,
    buildJobDoneMsg: message.buildJobDoneMsg, fetchJobFile, listJobs, dismissJob };
}
