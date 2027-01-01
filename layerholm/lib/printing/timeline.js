// Timeline per printer (feature "printer_timeline", off by default): what runs now, what the queue plans next and when a printer is free.
// It only shows. The plan comes from queueFit (lib/core/schedule.js), the dates from the next print part; nothing is calculated a second time.
import { MS_PER_MINUTE } from '../util/time-units.js';
import { zonedNow, zoneInstant } from '../util/local-time.js';
import { TZ } from '../util/util.js';
import { ago } from '../util/ago.js';
import { lockOf } from '../printers/printer-lock.js';
import { peopleHidden } from '../core/view-visibility.js';
import { deadlineOf, GUEST_DATE } from './next-print.js';

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createTimeline adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreTimeline
 * @property {(me?: { role?: string }|null) => Record<string, any>} timelineView Timeline for one reader.
 */

/** Features the timeline needs */
const NEEDS = ['printer_timeline', 'queue', 'queue_schedule'];

/**
 * Copies of an entry the schedule has to place: the running ones do not count.
 * @param {Record<string, any>} row queue row
 * @returns {number}
 */
const copiesToPlan = (row) => Math.max(0, row.qty - row.printers.filter((/** @type {any} */ p) => p.running).length);

/**
 * The start of the day after a YYYY-MM-DD, in the app's time zone: a date is met until then.
 * @param {string} ymd
 * @returns {string} ISO time
 */
function endOfDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return zoneInstant(TZ, y, m, d + 1, 0, 0).toISOString();
}

/**
 * The print that is running on a printer right now.
 * @param {Record<string, any>} live live state of a printer that is printing
 * @param {Record<string, any>[]} rows queue rows
 * @param {number} pid
 * @returns {Record<string, any>}
 */
function runningOf(live, rows, pid) {
  const row = rows.find((r) => r.printers.some((/** @type {any} */ p) => p.id === pid && p.running));
  const rest = live.print.remaining_min;
  const end = rest == null ? null : new Date(Date.now() + Math.max(0, Number(rest)) * MS_PER_MINUTE).toISOString();
  return { entry_id: row?.id ?? null, name: row?.name || live.print.file || 'Druck ohne Namen', percent: live.print.percent ?? null,
    paused: live.print.state === 'PAUSE', end };
}

/**
 * Last known state of a printer the app cannot reach.
 * @param {Record<string, any>} live
 * @param {boolean} printing did the last report say that it prints?
 * @returns {Record<string, any>}
 */
function lastSeen(live, printing) {
  const print = live.print || {};
  return { silent: !!live.silent, ready: live.configured !== false, seen: live.last_msg_at ? ago(live.last_msg_at) : null, printing, file: print.file || null,
    percent: print.percent ?? null, remaining_min: print.remaining_min ?? null };
}

/**
 * Planned copies of one printer in the order of their start.
 * @param {Record<string, any>[]} rows queue rows with plan
 * @param {number} pid
 * @param {Map<number, Record<string, any>>} dates entry ID → date
 * @returns {Record<string, any>[]}
 */
function itemsOf(rows, pid, dates) {
  const items = rows.flatMap((row) => row.plan.filter((/** @type {any} */ p) => p.printer_id === pid)
    .map((/** @type {any} */ p) => ({ entry_id: row.id, name: row.name, start: p.start, end: p.end, change: p.change, quiet_shift: p.quiet_shift,
      quiet_run: p.quiet_run, due: dates.get(row.id) || null })));
  return items.sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * When is the printer free? Unknown (null) if it cannot be reached, is blocked or prints without a remaining time.
 * @param {Record<string, any>} lane lane without free_at
 * @returns {string|null} ISO time
 */
function freeAt(lane) {
  if (lane.offline || lane.block || (lane.running && !lane.running.end)) return null;
  const ends = [new Date().toISOString(), lane.running?.end || '', ...lane.items.map((/** @type {any} */ i) => i.end)];
  return ends.sort().pop() || null;
}

/**
 * Why the printer takes nothing: locked by a person, reported defective or in error.
 * @param {Core} core
 * @param {number} pid
 * @param {Record<string, any>} live
 * @param {Set<number>} defects
 * @returns {string} '' = nothing
 */
function blockOf(core, pid, live, defects) {
  const lock = core.late.featOn('printer_lock') ? lockOf(core.db, pid) : null;
  if (lock) return `Gesperrt: ${lock.reason}`;
  if (defects.has(pid)) return 'Als defekt gemeldet';
  return live.status === 'connected' && live.error ? 'Der Drucker meldet einen Fehler' : '';
}

/**
 * Due maintenance tasks per printer (feature "maintenance"); the plan does not move for them.
 * @param {Core} core
 * @returns {Map<number, number>} printer ID → number of due tasks
 */
function dueTasks(core) {
  if (!core.late.featOn('maintenance')) return new Map();
  return new Map(core.maintenance.list().map((/** @type {any} */ d) => [d.printer.id, d.tasks.filter((/** @type {any} */ t) => t.due).length]));
}

/**
 * One line of the timeline.
 * @param {Core} core
 * @param {Record<string, any>} printer
 * @param {{ rows: Record<string, any>[], dates: Map<number, Record<string, any>>, defects: Set<number>, due: Map<number, number> }} data
 * @returns {Record<string, any>}
 */
function laneOf(core, printer, { rows, dates, defects, due }) {
  const live = core.late.bambuLive(printer.id);
  const offline = live.status !== 'connected' || !!live.silent;
  const lane = { id: printer.id, name: printer.name, offline: offline ? lastSeen(live, core.late.isBusy(live)) : null,
    block: blockOf(core, printer.id, live, defects), running: !offline && core.late.isBusy(live) ? runningOf(live, rows, printer.id) : null,
    items: itemsOf(rows, printer.id, dates), maintenance_due: due.get(printer.id) || 0 };
  return { ...lane, free_at: freeAt(lane) };
}

/**
 * The date of every entry that has one, without judgement.
 * @param {Core} core
 * @param {Record<string, any>[]} rows
 * @param {{ role?: string }|null|undefined} me
 * @returns {Map<number, Record<string, any>>} entry ID → { date, word, at }
 */
function datesOf(core, rows, me) {
  const found = rows.map((row) => ({ id: row.id, date: deadlineOf(core, row) })).filter((x) => x.date && !(peopleHidden(me) && x.date.word === GUEST_DATE));
  return new Map(found.map((/** @type {any} */ x) => [x.id, { ...x.date, at: endOfDay(x.date.date) }]));
}

/**
 * Does the date of an entry still fit? "late" = a copy ends after the day (or the day is over), "open" = not all copies have an end.
 * @param {Record<string, any>} row
 * @param {Record<string, any>} date
 * @param {Record<string, any>[]} lanes
 * @returns {'ok'|'open'|'late'}
 */
function judge(row, date, lanes) {
  const running = lanes.filter((l) => l.running?.entry_id === row.id).map((l) => l.running.end);
  const ends = [...running, ...row.plan.map((/** @type {any} */ p) => p.end)];
  if (date.date < zonedNow().ymd || ends.some((e) => e && zonedNow(new Date(e)).ymd > date.date)) return 'late';
  const missing = row.plan.length < copiesToPlan(row) || running.some((e) => !e) || !ends.length;
  return missing ? 'open' : 'ok';
}

/** Why an entry fixed to a printer is not planned. @param {{ name: string, gone?: boolean }} pin @returns {string} */
const pinnedReason = (pin) => (pin.gone ? 'Der zugeordnete Drucker ist gelöscht' : `Zugeordnet zu ${pin.name}, der ist gerade nicht verfügbar`);

/**
 * Copies the plan leaves out, with the reason. They get no bar: the app does not invent a duration.
 * @param {Record<string, any>[]} rows
 * @param {Map<number, Record<string, any>>} dates
 * @returns {Record<string, any>[]}
 */
function unplannedOf(rows, dates) {
  return rows.filter((row) => copiesToPlan(row) > row.plan.length).map((row) => {
    const none = row.pinned ? pinnedReason(row.pinned) : 'Kein Drucker dafür verfügbar';
    const more = row.plan.length ? 'Die App plant nur die ersten Stücke ein' : none;
    return { entry_id: row.id, name: row.name, count: copiesToPlan(row) - row.plan.length, reason: row.duration_s ? more : 'Ohne Druckzeit',
      due: dates.get(row.id) || null };
  });
}

/**
 * The timeline for one reader.
 * @param {Core} core
 * @param {{ role?: string }|null|undefined} me
 * @returns {Record<string, any>}
 */
function viewOf(core, me) {
  if (!NEEDS.every((k) => core.late.featOn(k))) return { enabled: false };
  const rows = core.late.queueFit(), dates = datesOf(core, rows, me), runtimes = core.late.runtimes();
  const data = { rows, dates, due: dueTasks(core), defects: core.late.featOn('repairs') ? core.late.repair().defectPrinters() : new Set() };
  const printers = core.db.prepare('SELECT id, name FROM printers WHERE active = 1 ORDER BY id').all().filter((p) => runtimes.has(p.id));
  const lanes = printers.map((p) => laneOf(core, p, data));
  for (const row of rows) {
    const date = dates.get(row.id);
    if (date) date.state = judge(row, date, lanes);
  }
  return { enabled: true, printers: lanes, unplanned: unplannedOf(rows, dates) };
}

/**
 * Timeline per printer (see the header).
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createTimeline(core) {
  /** Timeline for one reader. @param {{ role?: string }|null} [me] @returns {Record<string, any>} */
  const timelineView = (me) => viewOf(core, me);
  Object.assign(core, /** @satisfies {CoreTimeline} */ ({ timelineView }));
}
