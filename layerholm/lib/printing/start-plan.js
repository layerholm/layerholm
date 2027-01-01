// What the batch start and the operator view know about one queue entry on one printer: spools with rest, build plate, nozzle and every
// warning a person should read before the start. It reuses the queue (fit per printer), the notes of the send dialog and the rule of the
// spool suggestion. Nothing is sent here.
import { startNotes, fileBedType } from './start-notes.js';
import { bedKind } from './bed-plate.js';
import { otherModelNote } from './queue-pin.js';
import { elsewhere, unitPrinters } from './spool-pick.js';
import { readScope } from '../util/read-scope.js';

/** @typedef {import('../core/core.js').Core} Core */

/** Filament below this weight does not need a roll of its own (purge leftovers) */
const MIN_USED_G = 0.5;

/**
 * May the app send this file to this printer at all? The same rule as the send button: function on, interface and file type fit.
 * @param {Core} core
 * @param {Record<string, any>} p fit of an entry for the printer
 * @param {string|null} file
 * @returns {boolean}
 */
export function canSendTo(core, p, file) {
  if (p.iface === 'bambu') return core.featOn('bambu_send') && core.featOn('live_control') && /\.gcode\.3mf$/i.test(file || '');
  const name = String(file || '').toLowerCase();
  return core.featOn('direct_send') && p.send_ext.some((/** @type {string} */ e) => name.endsWith(e));
}

/**
 * The queue with printer fit and the stored entries by id.
 * @param {Core} core
 * @returns {{ rows: Record<string, any>[], items: Map<number, any> }}
 */
export function queueNow(core) {
  const items = core.assist.plannedList(undefined, { demand: false }).items;
  return { rows: /** @type {any[]} */ (core.queueFit()), items: new Map(items.map((/** @type {any} */ i) => [i.id, i])) };
}

/**
 * Where a roll sits in this printer.
 * @param {Core} core
 * @param {Record<string, any>} spool
 * @returns {string} '' = in no unit
 */
function placeOf(core, spool) {
  if (!spool.ams_unit_id) return '';
  const unit = core.db.prepare('SELECT name, slots FROM ams_units WHERE id = ?').get(spool.ams_unit_id);
  if (!unit) return '';
  return unit.slots > 1 && spool.ams_slot ? `${unit.name} · Fach ${spool.ams_slot}` : unit.name;
}

/** One filament of the plate with the roll the app would take. @param {Core} core @param {any} f @param {Record<string, any>|null} spool */
function spoolOf(core, f, spool) {
  const rest = spool ? core.effRemaining(spool) : null;
  return { type: f.type || 'Filament', color: f.color || null, need_g: Math.round(f.used_g), spool_id: spool?.id ?? null,
    label: spool ? core.spoolLabel(spool) : '', manufacturer: spool?.manufacturer || '', material: spool?.material || '',
    color_name: spool?.color || '', more_colors: spool?.more_colors || null,
    rest_g: rest === null ? null : Math.max(0, Math.round(rest)), place: spool ? placeOf(core, spool) : '' };
}

/**
 * The spools of an entry on a printer. A roll that sits in another printer counts as unknown.
 * Where the app chooses the slot itself (Bambu), the roll of that slot counts.
 * @param {Core} core
 * @param {Record<string, any>} item stored queue entry (with filaments)
 * @param {number} pid
 * @param {Record<string, any>[]} [slots] slots the start command will name (fit of the queue)
 * @returns {ReturnType<typeof spoolOf>[]}
 */
export function spoolsOf(core, item, pid, slots = []) {
  const reads = readScope(core.db), units = unitPrinters(core.db, core.mainPrinterId());
  const suggestion = /** @type {any} */ (core.suggestFor)({ filaments: item.filaments }, pid, new Set(), false, reads);
  return suggestion.filaments.filter((/** @type {any} */ f) => (f.used_g || 0) >= MIN_USED_G).map((/** @type {any} */ f) => {
    const best = slots.find((s) => s.id === f.id && s.type === f.type && s.color === f.color)?.spool_id ?? f.best;
    const spool = best ? core.getRow('spools', best) : null;
    return spoolOf(core, f, spool && !elsewhere(spool, pid, units) ? spool : null);
  });
}

/** A warning with a key that stays the same while the same thing is wrong (numbers may change). @param {string} key @param {string} text */
const warning = (key, text) => ({ key, text });

/** Warnings about the rest of the spools. @param {Record<string, any>} p @returns {{ key: string, text: string }[]} */
function restWarnings(p) {
  return [...(p.short || []).map((/** @type {any} */ s) => warning(`short:${s.spool_id}`, `${s.label} reicht vielleicht nicht: braucht ${s.need_g} g, Rest ca. ${s.rem_g} g`)),
    ...(p.unweighed || []).map((/** @type {string} */ label) => warning(`unweighed:${label}`, `${label}: Den Rest kennt die App nicht`)),
    ...(p.rest_unchecked ? [warning('unchecked', 'Die App konnte nicht prüfen, ob der Rest reicht')] : [])];
}

/** Warnings about the printer: last print, quiet time, maintenance, note slip, model of the file. @param {Core} core @param {any} c @param {any} notes */
function printerWarnings(core, { row, p, quiet, failed, item }, notes) {
  const model = otherModelNote(core, item, p.id);
  return [failed ? warning('failed', 'Der letzte Druck brach ab oder misslang. Prüfe das Druckbett besonders') : null,
    quiet ? warning('quiet', quiet) : null,
    ...notes.overdue.map((/** @type {string} */ t) => warning(`maint:${t}`, `Wartung fällig: ${t}`)),
    notes.memo ? warning(`memo:${notes.memo.text}`, `Zettel am Drucker: ${notes.memo.text}`) : null,
    model ? warning('model', model) : null, notes.fumes ? warning('fumes', notes.fumes) : null].filter(Boolean);
}

/**
 * Everything to check before entry and printer go together.
 * @param {Core} core
 * @param {Record<string, any>} c candidate of the next-print proposal (row, p, quiet) with the stored entry (item) and failed
 * @returns {{ spools: ReturnType<typeof spoolOf>[], spools_key: string, warnings: { key: string, text: string }[],
 *   plate: { type: string, question: string, entered: string }, nozzle: Record<string, any> }}
 */
export function detailsOf(core, c) {
  const { p, item } = c;
  const spools = spoolsOf(core, item, p.id, p.slots);
  const notes = startNotes(core, item.id, new URL(`http://app/?printer_id=${p.id}`));
  const uncertain = spools.filter((r) => !r.spool_id).map((r) => warning(`roll:${r.type}:${r.color}`, `Welche Rolle ${r.type} der Druck nimmt, weiß die App nicht`));
  return {
    spools, spools_key: JSON.stringify(spools.map((r) => [r.spool_id, r.type, r.color, r.place])),
    warnings: [...restWarnings(p), ...uncertain, ...printerWarnings(core, c, notes)],
    plate: { type: bedKind(fileBedType(core, item))?.label || '', question: notes.bed?.question || '', entered: notes.bed?.entered || '' },
    nozzle: p.nozzle,
  };
}
