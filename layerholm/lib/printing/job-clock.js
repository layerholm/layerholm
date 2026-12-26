// A jump of the clock while a print runs: the stored times of the printer's jobs move along, otherwise the running print would look
// hours old or younger than its own start (second job, second booking, "end not seen"). Only times this process has written itself
// move; older ones come from another, presumably right, clock. The start of a job born here moves even if it lies before the start of
// the app (it is "now minus printed time"). Part of lib/printing/orders.js.
import os from 'node:os';
import { bootTime, monoMs } from '../util/clock.js';
import { reportedStart, startsAt } from './job-resume.js';

/** Smaller differences are normal (time sync, resolution of the uptime) and do not change which print a report belongs to */
const JUMP_MS = 30 * 1000;
/** The uptime counts in whole seconds on Linux, a write may lie that far outside the window */
const EDGE_MS = 5 * 1000;
const MS_PER_S = 1000;

/**
 * The boot time the stored job times are written in, per printer, and the move of the times when the clock jumps.
 * @param {import('../core/types.js').Db} db
 * @returns {{ follow: (report: any) => void, born: (jobId: number) => void }} follow: call with every printer report, before the stored
 *   job is searched; born: this process has written the job's start
 */
export function createJobClock(db) {
  const startUp = os.uptime() * MS_PER_S, atStart = bootTime();
  /** @type {Map<number, { boot: number, lead: number }>} printer → boot time its stored times are written in, and the lead at that time */
  const frames = new Map();
  /** Wall clock minus monotonic clock: a second witness, the uptime alone can change (lxcfs of a container restarts). @returns {number} ms */
  const lead = () => Date.now() - monoMs();
  const leadAtStart = lead();
  /** @type {Set<number>} */
  const own = new Set();
  /** Move the printer's job times if the clock has jumped. @param {any} report */
  const follow = (report) => {
    const pid = report.runtime.pid, { boot: before, lead: leadBefore } = frames.get(pid) ?? { boot: atStart, lead: leadAtStart }, now = bootTime(), jump = now - before;
    if (Math.abs(jump) <= JUMP_MS) return;
    const clockMoved = Math.abs(lead() - leadBefore) > JUMP_MS;
    frames.set(pid, { boot: now, lead: lead() });
    if (!clockMoved) return;
    const from = new Date(before + startUp - EDGE_MS).toISOString(), to = new Date(before + os.uptime() * MS_PER_S + EDGE_MS).toISOString();
    const printerStart = reportedStart(report.print) !== null && !report.raw._iface;
    moveJobTimes(db, { pid, jump, from, to, own, keep: (job) => printerStart && startsAt(job, report) });
    console.log(`Drucker: Die Uhr wurde um ${Math.round(jump / MS_PER_S)} s verstellt, die Zeiten der Aufträge ziehen mit`);
  };
  /** Remember a job whose start this process wrote. @param {number} jobId @returns {void} */
  const born = (jobId) => { own.add(jobId); };
  return { follow, born };
}

/**
 * Move every time of the printer's jobs that lies between from and to.
 * @param {import('../core/types.js').Db} db
 * @param {{ pid: number, jump: number, from: string, to: string, own: Set<number>, keep: (job: any) => boolean }} move
 *   own = jobs born in this process, keep = the printer names this start itself
 * @returns {void}
 */
function moveJobTimes(db, { pid, jump, from, to, own, keep }) {
  const jobs = db.prepare('SELECT * FROM printer_jobs WHERE printer_id = ? AND (started_at BETWEEN ? AND ? OR seen_at BETWEEN ? AND ? OR ended_at BETWEEN ? AND ?)')
    .all(pid, from, to, from, to, from, to);
  /** @param {string} time @returns {string} */
  const later = (time) => new Date(Date.parse(time) + jump).toISOString();
  /** @param {string|null} time @returns {string|null} */
  const moved = (time) => (time && time >= from && time <= to ? later(time) : time);
  /** @param {any} job @returns {string|null} */
  const start = (job) => (own.has(job.id) && job.started_at <= to ? later(job.started_at) : moved(job.started_at));
  const save = db.prepare('UPDATE printer_jobs SET started_at = ?, seen_at = ?, ended_at = ? WHERE id = ?');
  for (const job of jobs) save.run(keep(job) ? job.started_at : start(job), moved(job.seen_at), moved(job.ended_at), job.id);
}
