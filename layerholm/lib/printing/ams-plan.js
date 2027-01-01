// Which AMS slot a print sent from the app takes, and whether the roll there is enough. One rule (amsMapping in
// lib/printers/bambu-send.js) for the start command, the queue, the send window, the operator view and the batch start.
import { amsMapping } from '../printers/bambu-send.js';
import { isSample } from './spool-pick.js';

/** @typedef {import('../core/core.js').Core} Core */
/** @typedef {(tray: { amsId: number, slot: number }) => { g: number|null, sample: boolean, spool: Record<string, any> }|null} TrayRest */

/**
 * The roll the app has in a slot of the printer and what is left on it.
 * @param {Core} core
 * @param {number} pid printer
 * @param {Record<string, any>} live state of the printer
 * @returns {TrayRest} null = the app knows no roll in this slot
 */
export function trayRest(core, pid, live) {
  const units = core.amsToApp(live.ams || [], pid);
  const read = core.db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'");
  return (tray) => {
    const unit = units.get(tray.amsId);
    const spool = unit ? /** @type {Record<string, any>|undefined} */ (read.get(unit.id, tray.slot)) : null;
    return spool ? { g: core.effRemaining(spool), sample: isSample(spool), spool } : null;
  };
}

/**
 * Does the app itself choose the slots for this entry and printer? Only when it starts a sliced file on a Bambu printer with one nozzle.
 * @param {(key: string) => boolean} featOn
 * @param {{ iface: string, file: string|null, live: Record<string, any>|undefined }} at
 * @returns {boolean}
 */
export const picksSlots = (featOn, { iface, file, live }) => iface === 'bambu' && featOn('bambu_send') && featOn('live_control')
  && /\.gcode\.3mf$/i.test(file || '') && !!live?.ams && (live.nozzles || []).length <= 1;

/**
 * The slot of every filament of the plate, as the start command will name it.
 * @param {Core} core
 * @param {Record<string, any>[]} filaments filaments of the plate
 * @param {number} pid printer
 * @param {Record<string, any>} live state of the printer
 */
export function slotPlan(core, filaments, pid, live) {
  return amsMapping(/** @type {any} */ (filaments), live, trayRest(core, pid, live)).picks.map((p) => ({ ...p,
    label: p.spool ? core.spoolLabel(p.spool) : '' }));
}

/**
 * For the fit of an entry and a printer: the slots the app will name when it starts the file itself. With the check on the rest the
 * warnings are for exactly these rolls.
 * @param {Core} core
 * @param {{ file: string|null, filaments: Record<string, any>[], pid: number, iface: string, live: Record<string, any>|undefined, check: boolean,
 *   reads: import('../util/read-scope.js').ReadScope }} at live: undefined while the printer prints this entry
 * @returns {Record<string, any>} empty where the app does not choose
 */
export function slotFacts(core, { file, filaments, pid, iface, live, check, reads }) {
  const { featOn, assist } = core.late;
  if (!live || !picksSlots(featOn, { iface, file, live })) return {};
  const slots = slotPlan(core, filaments, pid, live);
  const out = { slots: slots.map(({ spool, ...p }) => ({ ...p, short: check && p.short, spool_id: spool?.id ?? null })) };
  if (!check) return out;
  const short = slots.filter((p) => p.short && p.spool).map((p) => ({ spool_id: p.spool.id, label: `${p.label} (${p.ams} · Fach ${p.slot})`,
    color_hex: p.spool.color_hex || null, more_colors: p.spool.more_colors || null, need_g: p.need_g, rem_g: p.rem_g,
    spare: assist().spareFor(p.spool, p.need_g, [], pid, reads) }));
  return { ...out, short, unweighed: slots.filter((p) => p.spool && p.rem_g === null).map((p) => p.label) };
}
