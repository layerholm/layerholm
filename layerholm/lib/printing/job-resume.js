// Find the job of a running print again after a restart or a lost connection, and close jobs whose end nobody saw.
// Part of lib/printing/orders.js (createJobResume); reads and writes printer_jobs and, for booked jobs, prints.
// Why: some printers report no job number (Moonraker without history, OctoPrint, Bambu "task_id 0"). Memory is gone after a
// restart, so the database is the only proof that a print is already booked. The printer's start time decides where it exists.
import { errorText } from '../util/util.js';
import { REPLACEMENT } from '../util/name-search.js';
import { monoMs } from '../util/clock.js';

/** Start times that differ by at most this much belong to the same print; also the slack for "started before last seen" */
const SAME_START_MS = 60 * 1000;
/** A job seen this recently was followed without a gap, small jumps of the progress do not matter then */
const FRESH_MS = 90 * 1000;
/** After a gap of this length the time of the end is no longer known */
const GAP_MS = 5 * 60 * 1000;
/** An older job is never taken for the current print */
const MATCH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** Tell the user about an unseen end only if the print was seen this recently (old leftovers are closed silently) */
const TELL_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** The printer must report "not printing" this long and this often before open jobs count as over */
export const QUIET_MS = 15 * 1000;
const QUIET_REPORTS = 3;
/** Progress may differ this much (percentage points) between two sources of the same print */
const SLACK_WITH_START = 10;
const SLACK_WITHOUT_START = 2;
const SLACK_FRESH = 50;
/** Interfaces whose start time is computed from the printing time without pauses: a long pause shifts it */
const PAUSES_SHIFT_START = new Set(['octoprint', 'prusalink', 'raise3d', 'creality', 'elegoo', 'flashforge']);
/** Keys of jobs that were created without a job number (see startJob) */
const UNNUMBERED_KEY = /^(p\d+:)?n/;
const EPOCH_MIN_S = 1e9;
const MS_PER_S = 1000;
/** A start time of the printer counts as a date only from this long ago (long prints, pauses) … */
const START_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** … up to this far ahead (small differences between the clocks) */
const START_MAX_AHEAD_MS = 5 * 60 * 1000;
/** A finished job that runs again without a start time comes back only this long after its end */
const RESUME_MS = 60 * 60 * 1000;
/** The name a report has when the printer names no file (see jobName in orders.js) */
export const NO_NAME = 'Druck';
export const UNSEEN_NOTE = 'Die App hat das Ende dieses Drucks nicht gesehen, die Verbindung war weg. Sieh bitte nach, ob er fertig wurde. '
  + 'Gebucht ist die volle Menge. Ist er abgebrochen, trag die richtige Menge ein.';

/** When did the app last see the job running (old rows: its start)? @param {any} job @returns {number} ms */
const seenMs = (job) => Date.parse(job.seen_at || job.started_at);

/** Was the job followed without a longer interruption? @param {any} job @returns {boolean} */
export const followedWithoutGap = (job) => !!job.seen_at && Date.now() - Date.parse(job.seen_at) <= GAP_MS;

/**
 * Has the reported progress not fallen below the stored one (within the slack)?
 * @param {any} job
 * @param {number|null} percent
 * @param {number} slack
 * @returns {boolean}
 */
const progressFits = (job, percent, slack) => percent === null || job.percent === null || percent >= job.percent - slack;

/**
 * Start time as the printer reports it, by its own clock: good for comparing with a stored start time, not as a date.
 * @param {any} print raw.print
 * @returns {number|null} ms
 */
export function reportedStart(print) {
  const seconds = Number(print.gcode_start_time);
  return seconds > EPOCH_MIN_S ? seconds * MS_PER_S : null;
}

/**
 * The printer's start time as a date. A printer without time sync may be years off: then the app's clock counts.
 * @param {any} print raw.print
 * @returns {number|null} ms
 */
export function plausibleStart(print) {
  const start = reportedStart(print), age = Date.now() - (start ?? 0);
  return start !== null && age <= START_MAX_AGE_MS && age >= -START_MAX_AHEAD_MS ? start : null;
}

/** Does the printer name the start time stored for the job? @param {any} job @param {any} report @returns {boolean} */
export function startsAt(job, report) {
  const start = reportedStart(report.print);
  return start !== null && Math.abs(start - Date.parse(job.started_at)) <= SAME_START_MS;
}

/**
 * The report shows the end of a print. Computed start times are frozen or useless then, only Bambu's real one counts.
 * @param {any} job
 * @param {any} report
 * @returns {'same'|'other'}
 */
function endedVerdict(job, report) {
  if (Date.now() - seenMs(job) >= MATCH_MAX_AGE_MS) return 'other';
  const start = report.raw._iface ? null : plausibleStart(report.print);
  if (start === null || startsAt(job, report)) return 'same';
  return start <= seenMs(job) + SAME_START_MS ? 'same' : 'other';
}

/**
 * The reported print started after the job was last seen: a second print, unless a pause shifted the computed start.
 * @param {any} job
 * @param {any} report
 * @returns {'same'|'other'|'doubt'}
 */
function laterStartVerdict(job, report) {
  if (!PAUSES_SHIFT_START.has(report.raw._iface)) return 'other';
  const unmoved = report.percent !== null && job.percent !== null && Math.abs(report.percent - job.percent) <= SLACK_WITHOUT_START;
  if (report.state === 'PAUSE' && unmoved) return 'same';
  return progressFits(job, report.percent, SLACK_WITHOUT_START) ? 'doubt' : 'other';
}

/**
 * The report shows a running print: is it the print of this stored job?
 * @param {any} job
 * @param {any} report
 * @returns {'same'|'other'|'doubt'}
 */
function runningVerdict(job, report) {
  const age = Date.now() - seenMs(job), start = plausibleStart(report.print);
  if (startsAt(job, report)) return progressFits(job, report.percent, SLACK_WITH_START) ? 'same' : 'other';
  if (age >= MATCH_MAX_AGE_MS) return 'other';
  if (start !== null && start > seenMs(job) + SAME_START_MS) return laterStartVerdict(job, report);
  if (age <= FRESH_MS) return progressFits(job, report.percent, SLACK_FRESH) ? 'same' : 'other';
  return progressFits(job, report.percent, start === null ? SLACK_WITHOUT_START : SLACK_WITH_START) ? 'same' : 'other';
}

/**
 * Is the reported print the one of this job? Another plate of the same file is another print.
 * @param {any} job
 * @param {any} report
 * @param {boolean} running printer reports a running print
 * @returns {'same'|'other'|'doubt'}
 */
function verdict(job, report, running) {
  if (report.plate && job.plate && report.plate !== job.plate) return 'other';
  return running ? runningVerdict(job, report) : endedVerdict(job, report);
}

/** What the name search and the anonymizing of a customer write where a name was */
const REMOVED = [REPLACEMENT, '[Kunde]'];
/** Jobs of one name that are looked at, newest first */
const CANDIDATE_MAX = 5;

/**
 * Is the stored job name the reported one? A removed name (privacy) stands for any text, otherwise the next report of the
 * same print would open a second job and book it again.
 * @param {string} stored
 * @param {string} reported
 * @returns {boolean}
 */
export function sameJobName(stored, reported) {
  if (stored === reported) return true;
  const parts = REMOVED.reduce((list, mark) => list.flatMap((part) => part.split(mark)), [String(stored)]);
  if (parts.length === 1) return false;
  const pattern = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+');
  return new RegExp(`^${pattern}$`, 'is').test(String(reported));
}

/** Same file and plate, as far as both name one. @param {any} job @param {any} report @returns {boolean} */
function sameFile(job, report) {
  if (report.plate && job.plate && report.plate !== job.plate) return false;
  return sameJobName(job.name, report.name) || job.name === NO_NAME || report.name === NO_NAME;
}

/**
 * A job that was only ever seen as ended, moments ago: a printer may report the previous print's end under the new number first.
 * @param {any} job
 * @returns {boolean}
 */
const justAppearedEnded = (job) => !job.seen_at && !job.print_id && !!job.ended_at && job.state !== 'UNKNOWN' && Date.now() - Date.parse(job.ended_at) <= GAP_MS;

/**
 * A finished job's number is reported as running: the same print (end reported too early) or a new one that got the number again?
 * @param {any} job
 * @param {any} report
 * @returns {'same'|'other'|'doubt'}
 */
function rerunVerdict(job, report) {
  if (startsAt(job, report)) return 'same';
  if (!progressFits(job, report.percent, SLACK_WITHOUT_START)) return 'other';
  const start = plausibleStart(report.print), ended = Date.parse(job.ended_at);
  if (start === null) return Date.now() - ended <= RESUME_MS ? 'same' : 'other';
  return start <= ended + SAME_START_MS ? 'same' : laterStartVerdict(job, report);
}

/**
 * A finished job's number is reported as ended: normally the same message again. Long after the end nobody can tell.
 * @param {any} job
 * @param {any} report
 * @returns {'same'|'other'|'doubt'}
 */
function repeatVerdict(job, report) {
  // reported without a break since this app is running: the same print, however long the printer keeps showing it
  if (report.runtime.lastSeen.key === job.task_key || startsAt(job, report)) return 'same';
  const start = report.raw._iface ? null : plausibleStart(report.print), ended = Date.parse(job.ended_at);
  if (start !== null && start > ended + SAME_START_MS) return 'other';
  return Date.now() - ended < MATCH_MAX_AGE_MS ? 'same' : 'doubt';
}

/**
 * The number of an open (or unseen) job after a gap. If the progress fits but the start does not, nobody can tell.
 * @param {any} job
 * @param {any} report
 * @param {boolean} running
 * @returns {'same'|'other'|'doubt'}
 */
function gapVerdict(job, report, running) {
  if (!running) {
    const ended = startsAt(job, report) ? 'same' : endedVerdict(job, report);
    return ended === 'other' && Date.now() - seenMs(job) >= MATCH_MAX_AGE_MS ? 'doubt' : ended;
  }
  const result = runningVerdict(job, report);
  if (result !== 'other' || !progressFits(job, report.percent, SLACK_WITHOUT_START)) return result;
  const start = plausibleStart(report.print);
  return start === null || start > seenMs(job) ? 'doubt' : result;
}

/**
 * The printer names the number of a stored job. Numbers come again (history cleared, printer set up anew or swapped), so
 * the number alone does not prove it is the same print.
 * @param {any} job
 * @param {any} report
 * @param {boolean} running
 * @returns {'same'|'other'|'doubt'}
 */
function numberVerdict(job, report, running) {
  if (justAppearedEnded(job)) return 'same';
  const followed = !job.ended_at && Date.now() - seenMs(job) <= FRESH_MS;
  if (followed && progressFits(job, report.percent, SLACK_FRESH)) return 'same';
  if (!sameFile(job, report)) return 'other';
  if (!job.ended_at || job.state === 'UNKNOWN') return gapVerdict(job, report, running);
  return running ? rerunVerdict(job, report) : repeatVerdict(job, report);
}

/**
 * The job stored under the reported number. One of another print gives the number free, so that the new job can have it.
 * @param {import('../core/types.js').Db} db
 * @param {boolean} running printer reports a running print
 * @param {any} report
 * @param {(taskKey: string) => any} jobByKey
 * @returns {{ job: any|null, doubt: boolean }}
 */
function byNumber(db, running, report, jobByKey) {
  const job = jobByKey(`${report.prefix}t${report.taskId}`);
  if (!job) return { job: null, doubt: false };
  if (!running && report.state !== 'FINISH' && report.state !== 'FAILED') return { job, doubt: false };
  const result = numberVerdict(job, report, running);
  if (result === 'same') return { job, doubt: false };
  db.prepare("UPDATE printer_jobs SET task_key = task_key || '~' || id WHERE id = ?").run(job.id);
  return { job: null, doubt: result === 'doubt' };
}

/**
 * Without a job number, one side names no file (job details not readable for a round): it is the followed running job.
 * @param {import('../core/types.js').Db} db
 * @param {Set<string>} ACTIVE
 * @param {any} report
 * @returns {any|null}
 */
function nameless(db, ACTIVE, report) {
  if (report.taskId) return null;
  const job = db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1').get(report.runtime.pid);
  if (!job || !followedWithoutGap(job) || (report.name !== NO_NAME && job.name !== NO_NAME)) return null;
  return !ACTIVE.has(report.state) || progressFits(job, report.percent, SLACK_WITH_START) ? job : null;
}

/**
 * A job created without a file name takes the name the printer gives later; its file is fetched again.
 * @param {import('../core/types.js').Db} db
 * @param {any} report
 * @param {any} job
 * @returns {any} job with its name
 */
function takeName(db, report, job) {
  if (job.name !== NO_NAME || report.name === NO_NAME) return job;
  db.prepare('UPDATE printer_jobs SET name = ?, plate = ?, file_error = NULL WHERE id = ?').run(report.name, report.plate, job.id);
  return { ...job, name: report.name, plate: report.plate, file_error: null };
}

/** Close the job as not seen and say so in its history. @param {{ db: any, jobEvent: Function }} deps @param {number} id @param {string} ended */
function markUnseen({ db, jobEvent }, id, ended) {
  db.prepare("UPDATE printer_jobs SET state = 'UNKNOWN', ended_at = ?, end_unseen = 1, energy_start_wh = NULL WHERE id = ?").run(ended, id);
  jobEvent(id, 'warn', '❓ Ende nicht gesehen', 'Die Verbindung war weg. Sieh bitte nach, ob der Druck fertig wurde.');
}

/**
 * Close the job as not seen: end = last time it was seen.
 * @param {{ db: any, transaction: Function, jobEvent: Function, askRating: (job: any) => void, due: any, sendUnseen: (jobId: number) => Promise<any> }} deps
 * @param {any} job
 * @param {boolean} tell send a message
 * @returns {void}
 */
function storeUnseen({ db, transaction, jobEvent, askRating, due, sendUnseen }, job, tell) {
  const ended = new Date(seenMs(job)).toISOString();
  const say = tell && !job.dismissed && Date.now() - Date.parse(ended) < TELL_MAX_AGE_MS;
  // one transaction: nobody (page, restart) may see the job as closed while its booking is not yet shared between the spools
  transaction(() => { markUnseen({ db, jobEvent }, job.id, ended); askRating(job); if (say) due.markTell(job.id); });
  console.log(`Drucker: Ende von „${job.name}“ nicht gesehen`);
  if (say) sendUnseen(job.id).catch((e) => console.error('Druck-Meldung:', errorText(e)));
}

/**
 * Lookup of jobs in the database and closing of jobs whose end nobody saw.
 * @param {object} deps
 * @param {import('../core/types.js').Db} deps.db
 * @param {(fn: Function) => any} deps.transaction
 * @param {Set<string>} deps.ACTIVE states of a running print
 * @param {(jobId: number|null, kind: string, title: string, text?: string|null) => void} deps.jobEvent
 * @param {(jobId: number, printId: number) => any} deps.applyBackupSplit
 * @param {(jobId: number, printId: number) => void} deps.undoSplit take the split back while the print runs again
 * @param {(jobId: number) => Promise<any>} deps.sendUnseen message about an unseen end
 * @param {(job: any, done: (job: any) => void) => boolean} [deps.recall] asks the printer's history first; true = it takes over
 * @param {(jobId: number) => void} deps.withdrawMessage take back the job's message, also one still waiting
 * @param {{ markTell: (jobId: number) => void }} [deps.due] notes that a message is due (lib/printing/end-due.js)
 * @returns {{ find: Function, noteQuiet: Function, closeOthers: Function, touch: Function, revive: Function, takeName: Function }}
 */
export function createJobResume({ db, transaction, ACTIVE, jobEvent, applyBackupSplit, undoSplit, sendUnseen, withdrawMessage, due, recall }) {
  /** Jobs of this printer with this name that are open, or closed only because the end was not seen. @param {any} report @returns {any[]} */
  const candidates = (report) => db.prepare(`SELECT * FROM printer_jobs WHERE printer_id = ? AND (ended_at IS NULL OR state = 'UNKNOWN')
    ORDER BY id DESC`).all(report.runtime.pid).filter((job) => sameJobName(job.name, report.name)).slice(0, CANDIDATE_MAX);

  /**
   * A closed job only comes back if the printer's start time proves it is the same print.
   * @param {any} job
   * @param {any} report
   * @param {boolean} running
   * @returns {'same'|'other'|'doubt'}
   */
  function judge(job, report, running) {
    if (!job.ended_at) return verdict(job, report, running);
    return running && startsAt(job, report) ? 'same' : 'other';
  }

  /**
   * Stored job of the reported print (without a job number, or number not found).
   * @param {any} report
   * @param {(job: any) => boolean} [fits] restrict the jobs
   * @returns {{ job: any|null, doubt: boolean }} doubt = it may be the same print, nobody can tell
   */
  function findOpen(report, fits = () => true) {
    const running = ACTIVE.has(report.state);
    let doubt = false;
    for (const job of candidates(report).filter(fits)) {
      const result = judge(job, report, running);
      if (result === 'same') return { job, doubt: false };
      doubt = doubt || result === 'doubt';
    }
    return { job: null, doubt };
  }

  /**
   * The printer reports a job number now, but not before: give the stored job this key.
   * @param {any} report
   * @returns {{ job: any|null, doubt: boolean }}
   */
  function adoptNumber(report) {
    const found = findOpen(report, (job) => UNNUMBERED_KEY.test(job.task_key));
    if (!found.job) return found;
    const key = `${report.prefix}t${report.taskId}`;
    db.prepare('UPDATE printer_jobs SET task_key = ? WHERE id = ?').run(key, found.job.id);
    return { job: { ...found.job, task_key: key }, doubt: false };
  }

  /** Remember that the job was seen running, at most twice a minute. @param {any} job @returns {void} */
  function touch(job) {
    if (job.seen_at && Math.abs(Date.now() - Date.parse(job.seen_at)) < SAME_START_MS / 2) return;
    db.prepare('UPDATE printer_jobs SET seen_at = ? WHERE id = ?').run(new Date().toISOString(), job.id);
  }

  /** The print runs again: its split goes back, the end books it anew. @param {any} job @returns {void} */
  function reopenBooking(job) {
    if (!job.print_id) return;
    try { undoSplit(job.id, job.print_id); } catch (e) { console.error('Ersatzrolle:', errorText(e)); }
    db.prepare('UPDATE prints SET review = 2, notes = NULLIF(notes, ?) WHERE id = ? AND review = 1').run(UNSEEN_NOTE, job.print_id);
  }

  /**
   * A job that was closed as unseen is running after all: open it again, keep start and counters.
   * @param {any} job
   * @param {string} state
   * @returns {any}
   */
  function revive(job, state) {
    // one transaction: a running job must not keep the split and the "please rate" of its supposed end
    transaction(() => { db.prepare('UPDATE printer_jobs SET ended_at = NULL, end_unseen = 0, state = ? WHERE id = ?').run(state, job.id); reopenBooking(job); });
    withdrawMessage(job.id);
    jobEvent(job.id, 'start', '🖨 Druck läuft doch noch');
    return { ...job, ended_at: null, end_unseen: 0, state };
  }

  /**
   * The booked print of an unseen job: replacement spool as observed, then ask for a rating and say why.
   * @param {any} job
   * @returns {void}
   */
  function askRating(job) {
    if (!job.print_id) return;
    try { applyBackupSplit(job.id, job.print_id); } catch (e) { console.error('Ersatzrolle:', errorText(e)); }
    db.prepare("UPDATE prints SET review = 1, notes = COALESCE(NULLIF(notes, ''), ?) WHERE id = ? AND review = 2").run(UNSEEN_NOTE, job.print_id);
  }

  /**
   * End a job whose outcome nobody saw: the printer's history first, otherwise state UNKNOWN.
   * @param {any} job
   * @param {boolean} tell send a message
   * @returns {void}
   */
  function closeUnseen(job, tell) {
    /** Nothing tells how it ended. */
    const unseen = (/** @type {any} */ open) => storeUnseen({ db, transaction, jobEvent, askRating, due, sendUnseen }, open, tell);
    if (!recall?.(job, unseen)) unseen(job);
  }

  /**
   * Close every open job of the printer except the current one: a printer prints one thing at a time.
   * @param {number} pid printer
   * @param {number|null} keepId current job
   * @param {boolean} [tell] false = it may still be the same print, keep quiet
   * @returns {void}
   */
  function closeOthers(pid, keepId, tell = true) {
    const open = db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? AND ended_at IS NULL AND id IS NOT ?').all(pid, keepId);
    for (const job of open) closeUnseen(job, tell);
  }

  /**
   * Count reports without a running print; once the printer has clearly stopped, no job can still be open.
   * A printer that OctoPrint cannot reach proves nothing; one that reports an error itself is no longer printing.
   * @param {any} report
   * @returns {void}
   */
  function noteQuiet(report) {
    const runtime = report.runtime;
    if (ACTIVE.has(report.state) || report.raw._unreachable) { runtime.quiet = null; return; }
    runtime.quiet = runtime.quiet || { since: monoMs(), reports: 0 };
    runtime.quiet.reports += 1;
    if (runtime.quiet.reports >= QUIET_REPORTS && monoMs() - runtime.quiet.since >= QUIET_MS) closeOthers(runtime.pid, null);
  }

  /**
   * Matching job: via the job number, otherwise the stored open job of the same print (database, so it survives a restart).
   * Without a job number also the just ended job, for repeated end messages. report.doubt = it may be a job we cannot tell apart.
   * @param {any} report
   * @param {(taskKey: string) => any} jobByKey
   * @returns {any|null|undefined}
   */
  function find(report, jobByKey) {
    const known = report.taskId ? byNumber(db, ACTIVE.has(report.state), report, jobByKey) : null;
    if (known && known.job) return known.job;
    const followed = nameless(db, ACTIVE, report);
    if (followed) return followed;
    const found = report.taskId ? adoptNumber(report) : findOpen(report);
    report.doubt = found.doubt || !!known?.doubt;
    if (found.job || report.taskId) return found.job;
    const last = report.runtime.lastSeen;
    const ended = last.key && last.name === report.name ? jobByKey(last.key) : null;
    if (!ended || !ended.ended_at) return null;
    // a job closed as unseen only comes back if it can still be this print
    return ACTIVE.has(report.state) && ended.state === 'UNKNOWN' && runningVerdict(ended, report) !== 'same' ? null : ended;
  }

  return { find, noteQuiet, closeOthers, touch, revive, takeName: (report, job) => takeName(db, report, job) };
}
