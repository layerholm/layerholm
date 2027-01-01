// Operator view (feature "operator_view", off by default): what a person standing at one printer needs to know. What runs, what comes next
// and what to do for it. Read only; a start goes through the send dialog of the queue. No prices, no customers, no project data.
import { candidate, ranking, mayRun, printerBlock } from './next-print.js';
import { canSendTo, queueNow, detailsOf } from './start-plan.js';

import { fumeHint } from './fumes.js';
import { clearedPlates, plateKey } from '../core/waiting-sources.js';

/** @typedef {import('../core/core.js').Core} Core */
/**
 * What createOperatorView adds to the core (areas see core in lib/core/core.js).
 * @typedef {object} CoreOperatorView
 * @property {(pid: number) => Record<string, any>} operatorView State, next print and steps of one printer.
 */

/** State of the printer in one word. @param {Core} core @param {any} live @returns {'offline'|'paused'|'printing'|'free'} */
function stateOf(core, live) {
  if (!live || live.status !== 'connected' || live.silent) return 'offline';
  if (live.print?.state === 'PAUSE') return 'paused';
  return core.isBusy(live) ? 'printing' : 'free';
}

/**
 * The entry this printer should print next: one that fits, else the one it would have to be set up for. What the app can send comes
 * first; without any way to send (or for read-only printers) the entry is shown all the same, only without the start button.
 * @param {Core} core
 * @param {Record<string, any>[]} rows
 * @param {number} pid
 * @returns {Record<string, any>|null} candidate
 */
function nextFor(core, rows, pid) {
  const found = rows.map((row, index) => ({ row, index, p: row.printers.find((/** @type {any} */ x) => x.id === pid) }))
    .filter(({ row, p }) => p && !p.running && row.file && mayRun(row, pid)
      && row.qty - row.printers.filter((/** @type {any} */ x) => x.running).length - core.startsUnderWay(row.id) > 0);
  const list = found.map(({ row, index, p }) => candidate(core, row, p, index));
  /** Order: fits, fixed here, the usual ranking (a fitting one), else the recommendation. @param {any} c @returns {number} */
  const best = (c) => Number(c.row.best?.id === pid);
  /** Can the app send it there? @param {any} c @returns {number} */
  const sends = (c) => Number(canSendTo(core, c.p, c.row.file));
  return list.sort((a, b) => sends(b) - sends(a) || Number(b.p.fits) - Number(a.p.fits) || Number(!!b.row.pinned) - Number(!!a.row.pinned) || (a.p.fits ? 0 : best(b) - best(a))
    || ranking(a, b))[0] || null;
}

/**
 * One step per filament: the roll that is loaded, or which roll goes into which compartment.
 * @param {Core} core
 * @param {Record<string, any>} p fit of the entry
 * @param {any[]} spools
 * @returns {Record<string, any>[]}
 */
function spoolSteps(core, p, spools) {
  const missing = [...p.missing], swaps = [...(p.swap || [])];
  return spools.map((r) => {
    const at = missing.findIndex((/** @type {any} */ m) => m.type === r.type && m.color === r.color);
    if (at < 0) return { ...r, loaded: true };
    missing.splice(at, 1);
    const swap = swaps.splice(0, 1)[0];
    return { ...r, ...swapStep(core, swap), loaded: false, need_g: r.need_g, type: r.type, color: r.color };
  });
}

/** What the swap suggestion says, with the roll to fetch. @param {Core} core @param {any} swap @returns {Record<string, any>} */
function swapStep(core, swap) {
  const spool = swap?.take ? core.getRow('spools', swap.take.id) : null;
  const into = swap?.into;
  return { spool_id: spool?.id ?? null, label: spool ? core.spoolLabel(spool) : '', manufacturer: spool?.manufacturer || '', material: spool?.material || '',
    color_name: spool?.color || '', rest_g: swap?.take?.rest ?? null, shelf: swap?.take?.location || '',
    place: into ? `${into.ams}${into.slot ? ` · Fach ${into.slot}` : ''}` : '', take_out: into?.out ? into.out.type : '' };
}

/**
 * The next print with everything to do for it.
 * @param {Core} core
 * @param {Record<string, any>} c candidate
 * @param {any} item stored entry
 */
function nextView(core, c, item) {
  const { row, p } = c, details = detailsOf(core, { ...c, item });
  return { id: row.id, name: row.name, qty: row.qty, piece_texts: row.piece_texts, file: row.file, sendable: canSendTo(core, p, row.file),
    duration_s: row.duration_s, filaments: row.filaments, fits: p.fits, printer: p,
    plate: details.plate, nozzle: details.nozzle, fumes: details.warnings.find((w) => w.key === 'fumes')?.text ?? null,
    warnings: details.warnings.filter((w) => w.key !== 'fumes').map((w) => w.text), spools: spoolSteps(core, p, details.spools) };
}

/** Reminder to air the room for what this printer prints right now, if the queue knows the entry. @param {Core} core @param {number} pid @param {any} queue */
function runningFumes(core, pid, { rows, items }) {
  if (!core.featOn('fume_hint')) return null;
  const row = rows.find((/** @type {any} */ r) => r.printers.some((/** @type {any} */ x) => x.id === pid && x.running));
  return row ? fumeHint(items.get(row.id)?.filaments ?? []) : null;
}

/**
 * The finished print on the plate. `key` names its point in "Wartet auf dich" (ticking "take it off" settles it), `cleared` = somebody did already.
 * @param {Core} core
 * @param {number} pid
 * @param {any} job last job of the printer
 * @param {string|undefined} state what the printer reports
 */
function doneView(core, pid, job, state) {
  const cleared = String(clearedPlates(core.db)[pid] ?? '').endsWith(`:${job.id}`);
  return { name: job.name, failed: job.state !== 'FINISH', job: job.id, key: plateKey(pid, state, job.id), cleared };
}

/**
 * Everything of one printer.
 * @param {Core} core
 * @param {number} pid
 */
function viewOf(core, pid) {
  if (!['operator_view', 'queue', 'tablet'].every((k) => core.featOn(k))) {
    throw new core.HttpError(403, 'Die Bediener-Ansicht ist unter Einstellungen › Funktionen ausgeschaltet');
  }
  const printer = core.getRow('printers', pid);
  if (!printer || !printer.active) throw new core.HttpError(404, 'Drucker nicht gefunden');
  const live = core.bambuLive(pid), state = stateOf(core, live), { rows, items } = queueNow(core);
  const job = core.db.prepare('SELECT id, name, state, ended_at FROM printer_jobs WHERE printer_id = ? ORDER BY id DESC LIMIT 1').get(pid);
  const c = nextFor(core, rows, pid), fit = c?.p || rows[0]?.printers.find((/** @type {any} */ x) => x.id === pid);
  return { printer: { id: pid, name: printer.name, ready: live?.configured !== false }, state, block: fit ? printerBlock(fit) : '',
    current: state === 'printing' || state === 'paused' ? { name: live.print.file || job?.name || '', percent: live.print.percent ?? null,
      remaining_min: live.print.remaining_min ?? null, fumes: runningFumes(core, pid, { rows, items }) } : null,
    done: state === 'free' && job?.ended_at ? doneView(core, pid, job, live.print?.state) : null,
    next: c ? nextView(core, c, items.get(c.row.id)) : null };
}

/**
 * Operator view.
 * @param {Core} core shared store of all core parts (see lib/core/core.js)
 * @returns {void}
 */
export function createOperatorView(core) {
  Object.assign(core, /** @satisfies {CoreOperatorView} */ ({
    /** @param {number} pid */
    operatorView: (pid) => viewOf(core, pid),
  }));
}
