// Per-color debit for Creality K2 with CFS (Klipper/Moonraker): before the print the printer reports how many grams each color needs
// (print.filament_used_g and print.filament_colors, see lib/printers/adapters/moonraker.js). From that a spool suggestion is built here
// like from a Bambu print file: color no. n belongs in CFS slot n (T1A, T1B … = slot 1, 2 …), and the spool the app holds in that
// slot is charged. If the slot is empty or the spool does not match the variety or the color, the print stays under "To record".
// Hooked into planFor (lib/bot/assist-shared.js) – only if no print file with filament is there. Can be switched off: feature "cfs_debit".
import { isOn } from '../core/features.js';
import { errorText } from '../util/util.js';
import { brandOfKind } from '../util/material-name.js';
import { colorDistanceHex, COLOR_SIMILAR_DISTANCE } from './color-rules.js';

/** Slots per CFS unit (T1A … T1D) – the adapter groups the slots into AMS units this way */
const SLOTS_PER_CFS = 4;

/**
 * Consumption per color from the raw state of the printer. Color n = slot n; colors without consumption are dropped.
 * @param {Record<string, any>|null|undefined} raw raw state (print.filament_used_g, print.filament_colors)
 * @returns {Array<{ index: number, used_g: number, color: string|null }>}
 */
export function cfsConsumption(raw) {
  const p = (raw && raw.print) || {};
  if (!Array.isArray(p.filament_used_g)) return [];
  const colors = Array.isArray(p.filament_colors) ? p.filament_colors : [];
  return p.filament_used_g
    .map((/** @type {unknown} */ g, /** @type {number} */ index) => ({ index, used_g: Number(g), color: typeof colors[index] === 'string' ? colors[index] : null }))
    .filter((/** @type {{ used_g: number }} */ f) => Number.isFinite(f.used_g) && f.used_g > 0);
}

/**
 * Raw state of the running connection of a printer (null = no connection or integration without raw state).
 * @param {Map<number, Record<string, any>>|undefined} runtimes running connections
 * @param {number} pid printer
 * @returns {Record<string, any>|null}
 */
function rawLevelFrom(runtimes, pid) {
  const rt = runtimes && runtimes.get(pid);
  return rt && rt.conn && typeof rt.conn.raw === 'function' ? rt.conn.raw() : null;
}

/**
 * Creality CFS: if the printer reports the consumption per color without a print file being there, book automatically right away
 * (if a slot is unclear, the job stays under "To record" with a reason; called on every printer report while the print runs).
 * @param {() => Record<string, any>} getAssist helpers (lib/bot/assist.js)
 * @param {Record<string, any>} report printer report (raw)
 * @param {Record<string, any>} job job
 * @param {{ markBook: (jobId: number, plan: object) => void, booked: (jobId: number) => void }} due marks of lib/printing/end-due.js
 * @returns {void}
 */
export function cfsAutoBook(getAssist, report, job, due) {
  if (job.file_name || job.print_id || !cfsConsumption(report.raw).length) return;
  /** The booking goes ahead: a start of the app carries it out if the process ends first. */
  const onDue = (/** @type {object} */ plan) => due.markBook(job.id, plan);
  try { if (getAssist().autoBook(job.id, { onDue })) due.booked(job.id); } catch (e) { console.error('Automatisch buchen (CFS):', errorText(e)); }
}

/** Make a variety comparable (“PLA+” = “pla+”). @param {unknown} s @returns {string} */
const variety = (s) => String(s || '').trim().toLowerCase();

/**
 * Does the spool in the slot match what the printer reports (variety and color)? A missing value does not count as a contradiction.
 * @param {Record<string, any>} spool spool of the app
 * @param {{ type?: string, color: string|null }} expected variety of the slot according to the printer, color according to the print file
 * @returns {boolean}
 */
function spoolShouldFit(spool, expected) {
  const mat = variety(spool.material), type = variety(expected.type);
  if (type && mat && mat !== type && !mat.startsWith(type) && !type.startsWith(mat) && !brandOfKind(mat, type)) return false;
  const gap = colorDistanceHex(spool.color_hex, expected.color);
  return gap === null || gap < COLOR_SIMILAR_DISTANCE;
}

/**
 * App slot (unit, number) for color no. n: unit n div 4 of the reported CFS units.
 * @param {number} index position of the color (from 0)
 * @param {Record<string, any>[]} ams units according to the printer (live.ams)
 * @param {Map<any, Record<string, any>>} toApp printer unit → app unit (amsToApp)
 * @returns {{ unitId: number, slot: number, tray: Record<string, any>|undefined }|null}
 */
function compartmentFor(index, ams, toApp) {
  const unit = ams[Math.floor(index / SLOTS_PER_CFS)];
  const app = unit ? toApp.get(unit.id) : null;
  if (!app) return null;
  const slot = (index % SLOTS_PER_CFS) + 1;
  return { unitId: app.id, slot, tray: (unit.trays || []).find((/** @type {{ slot: number }} */ t) => t.slot === slot) };
}

/**
 * Spool for a filament: the spool in the matching CFS slot if it fits variety and color; otherwise null (question).
 * @param {Record<string, any>} db database (table spools)
 * @param {{ index: number, color: string|null }} f Filament
 * @param {Record<string, any>[]} ams units according to the printer
 * @param {Map<any, Record<string, any>>} toApp printer unit → app unit
 * @returns {{ best: number|null, type: string }} best = spool number or null; type = variety in the slot according to the printer
 */
function spoolImCompartment(db, f, ams, toApp) {
  const compartment = compartmentFor(f.index, ams, toApp);
  const type = (compartment && compartment.tray && compartment.tray.type) || '';
  if (!compartment) return { best: null, type };
  const spool = db.prepare("SELECT * FROM spools WHERE ams_unit_id = ? AND ams_slot = ? AND status <> 'empty'").get(compartment.unitId, compartment.slot);
  return { best: spool && spoolShouldFit(spool, { type, color: f.color }) ? Number(spool.id) : null, type };
}

/**
 * Plan (plate and spool suggestion) for a job on a CFS printer – in the same format as planFor from a print file.
 * @param {Record<string, any>} deps db, getSettings, suggestFor, rawOf(pid), bambuLive(pid), amsToApp(ams, pid)
 * @param {Record<string, any>|undefined} job row from printer_jobs
 * @returns {{ plate: Record<string, any>, sug: Record<string, any> }|null} null = switched off or the printer reports no consumption
 */
export function cfsPlan(deps, job) {
  if (!job || !isOn(deps.getSettings(), 'cfs_debit')) return null;
  const consumption = cfsConsumption(rawLevelFrom(deps.runtimes, job.printer_id));
  if (!consumption.length) return null;
  const live = deps.bambuLive(job.printer_id) || {};
  const ams = Array.isArray(live.ams) ? live.ams : [];
  const toApp = deps.amsToApp(ams, job.printer_id);
  const compartment = consumption.map((f) => ({ f, ...spoolImCompartment(deps.db, f, ams, toApp) }));
  const plate = { index: 1, duration_s: 0, filaments: compartment.map((x) => ({ used_g: x.f.used_g, color: x.f.color, type: x.type, vendor: '' })) };
  const sug = deps.suggestFor(plate, job.printer_id);
  // The slot decides, not the score: no matching spool in the slot = no certain spool (To record, candidates stay)
  sug.filaments = sug.filaments.map((/** @type {Record<string, any>} */ s, /** @type {number} */ i) => ({ ...s, best: compartment[i].best, guess: false }));
  return { plate, sug };
}
