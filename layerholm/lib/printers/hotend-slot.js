// Tool slots of the printers and the hotend suggestion when booking/capturing (lib/printing/print-files.js suggestFor).
//
// Model: every printer has tool slots 0 … n-1 (tool index as in the slicer: T0 … Tn). A hotend sits at exactly one
// slot (hotends.tool_slot) of a printer (hotends.printer_id), optionally in a changer at that slot (hotends.changer,
// compartment optional in hotends.slot_compartment). Filament → tool index from the print file → slot → hotend holds for all designs.
// Only names and the conversion of the printer numbers depend on the model (TOOL_MODELS).
//
// Bambu H2D/H2C/X2D (checked in Bambu Studio, PartPlate.cpp, and in lib/printers/bambu.js / public/printer.js):
//  - Slicer: filament_map per filament 1-based, 1 = left, 2 = right ("logical extruder … 1-left, 2-right in filament_map").
//    slice_info.config: <filament group_id>; on the H2D group_id is the extruder 0-based (0 = left), on the H2C there is a
//    separate table <nozzle id="<group_id>" extruder_id="1|2">, because on the right several nozzles (groups) hang on the same extruder.
//    Tool index = slicer extruder 0-based → 0 = left, 1 = right.
//  - physical_extruder_map (project_settings) = ["1", "0"]: slicer extruder → number on the printer.
//  - Printer (MQTT device.extruder.info[].id, summarize → nozzles[].id): 0 = right, 1 = left.
// H3C/P3C (9 or 7 heads) and Prusa XL (up to 5 tools): tool 1 … n, printer number = tool index (not checked on real
// hardware). Unknown models: count from the live data or the registered hotends (the user simply picks another tool
// for the hotend).
import { HttpError } from '../http/http-error.js';
import { BAMBU_MODELS } from '../core/terms.js';

/** @typedef {import('../core/types.js').Db} Db */
/** @typedef {import('../core/types.js').DbRow} DbRow */
/**
 * Tool slot of a printer.
 * @typedef {{ index: number, name: string, compartments: number }} ToolSlot compartments = compartments in the changer (0 = none)
 */
/**
 * What the printer currently reports (for the inserted nozzle per tool).
 * @typedef {{ model?: string, live?: Record<string, any>|null, raw?: Record<string, any>|null }} PrinterState
 */

/** Shown names of the two sides of a printer with two nozzles. */
export const SIDE_NAMES = { left: 'links', right: 'rechts' };

/** Models with their own naming or their own number on the printer (printerId[tool index] = extruder number in MQTT) */
const TOOL_MODELS = {
  H2D: { names: [SIDE_NAMES.left, SIDE_NAMES.right], printerId: [1, 0] },
  X2D: { names: [SIDE_NAMES.left, SIDE_NAMES.right], printerId: [1, 0] },
  H2C: { names: [SIDE_NAMES.left, SIDE_NAMES.right], printerId: [1, 0], compartments: { 1: 6 } }, // right: Vortek changer with 6 compartments
  H3C: { count: 9, shelf: true }, // shelf: the printer reports its heads like changer compartments, but each one is a tool of its own
  P3C: { count: 7, shelf: true },
  XL: { count: 5 },
};
/** highest tool index the app accepts (protection against nonsense in files) */
const MAX_TOOL = 15;
/** Nozzle diameters count as equal if they are this close to each other (mm) */
const NOZZLE_TOLERANCE = 0.01;
const STANDARD_NOZZLE = 0.4;

/** Entry of the model table (empty = usual naming). @type {(model: string|undefined) => Record<string, any>} */
const modelData = (model) => TOOL_MODELS[String(model || '').toUpperCase()] || {};
/** Is this "High Flow" (also E3D High Flow)? @type {(text: unknown) => boolean} */
const isHighFlow = (text) => /high/i.test(String(text || ''));
/** Diameter as text "0,4 mm". @type {(d: number) => string} */
const mm = (d) => `${String(d).replace('.', ',')} mm`;

/**
 * Tool index from a number in the print file (0-based); null if unusable.
 * @param {unknown} value number or text
 * @param {number} [offset] 1 = value is 1-based (filament_map, extruder_id)
 * @returns {number|null}
 */
export function toolIndex(value, offset = 0) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value) - offset;
  return Number.isInteger(n) && n >= 0 && n <= MAX_TOOL ? n : null;
}

/**
 * Tool slots of a printer: count from model, live data and the registered hotends; names per model.
 * @param {string|undefined} model printer model (printers.model)
 * @param {Record<string, any>|null|undefined} live live state (nozzles)
 * @param {number} [used] this many slots are already used by the hotends (highest slot + 1)
 * @returns {ToolSlot[]}
 */
export function toolPlaces(model, live, used = 0) {
  const m = modelData(model);
  const liveCount = live && Array.isArray(live.nozzles) ? live.nozzles.length : 0;
  const count = Math.max(1, m.count || 0, m.names ? m.names.length : 0, liveCount, used);
  return Array.from({ length: count }, (_, index) => ({
    index, name: count === 1 ? 'single' : (m.names && m.names[index]) || `Werkzeug ${index + 1}`, compartments: (m.compartments && m.compartments[index]) || 0,
  }));
}

/** Compartments assumed when an unknown model reports a changer (Vortek of the H2C) */
const USUAL_COMPARTMENTS = 6;
/**
 * What the numbers from 16 on in device.nozzle mean for this model: compartments of a nozzle changer (H2C), heads of a tool changer
 * (H3C, P3C) or nothing (null, e.g. H2D: two fixed nozzles). Without a known model the report decides, as a nozzle changer.
 * @param {string|undefined} model
 * @returns {{ heads: boolean, count: number }|null}
 */
export function rackOf(model) {
  const m = modelData(model);
  if (m.shelf) return { heads: true, count: m.count };
  if (m.compartments) return { heads: false, count: Math.max(...Object.values(m.compartments).map(Number)) };
  return BAMBU_MODELS.includes(String(model || '').toUpperCase()) ? null : { heads: false, count: USUAL_COMPARTMENTS };
}

/**
 * Can this model carry the large AMS (3H, 3P)? It sits on top of the H3C and the P3C; an unknown model may.
 * @param {string|null|undefined} model
 * @returns {boolean}
 */
export const carriesLargeAms = (model) => !!modelData(model || '').shelf || !BAMBU_MODELS.includes(String(model || '').toUpperCase());

/**
 * Readable name of a slot, e.g. "rechts" or "Werkzeug 3".
 * @param {ToolSlot[]} places
 * @param {number} index tool index
 * @returns {string}
 */
const placeName = (places, index) => (places.find((p) => p.index === index) || { name: `Werkzeug ${index + 1}` }).name;

/**
 * Tool index for an extruder number as the printer reports it (Bambu H2: 0 = right → tool 1).
 * @param {string|undefined} model
 * @param {number} printerId
 * @returns {number}
 */
export function toolFromPrinterId(model, printerId) {
  const table = modelData(model).printerId;
  if (!table) return printerId;
  const index = table.indexOf(printerId);
  return index >= 0 ? index : printerId;
}

/**
 * Flow of the inserted nozzle from device.nozzle.info[].type (Bambu, e.g. "HS01": 2nd character S = standard, H/E/U = high flow).
 * Not checked on real hardware; unknown = null, then only the diameter counts.
 * @param {Record<string, any>|undefined} info entry from device.nozzle.info
 * @returns {boolean|null}
 */
function flowOutType(info) {
  const code = info && typeof info.type === 'string' ? info.type.trim().toUpperCase() : '';
  if (!/^[A-Z][SHEU]/.test(code)) return null;
  return code[1] !== 'S';
}

/**
 * The nozzles in use with their tool index. On a tool changer (live.heads) every head on the shelf counts for its own tool, and the nozzle
 * in use belongs to the head that is missing on the shelf (not clear which one: left out).
 * @param {PrinterState|null|undefined} state
 * @returns {Array<{ tool: number, z: Record<string, any> }>}
 */
function nozzlesPerTool(state) {
  const live = (state && state.live) || {}, nozzles = Array.isArray(live.nozzles) ? live.nozzles : [];
  const heads = Array.isArray(live.heads) ? live.heads : [];
  if (!heads.length) return nozzles.filter((z) => Number.isInteger(Number(z.id))).map((z) => ({ tool: toolFromPrinterId(state?.model, Number(z.id)), z }));
  const inUse = heads.find((h) => h.at_head === true);
  return [...heads.filter((h) => h.occupied).map((h) => ({ tool: h.compartment - 1, z: { diameter: h.diameter, hotend: h } })),
    ...(inUse ? nozzles.slice(0, 1).map((z) => ({ tool: inUse.compartment - 1, z })) : [])];
}

/**
 * Inserted nozzle per tool according to the printer (diameter from summarize, flow from the raw data, as far as reported).
 * @param {PrinterState|null|undefined} state
 * @returns {Map<number, { diameter: number|null, high: boolean|null }>}
 */
export function liveNozzles(state) {
  const out = new Map();
  const raw = state && state.raw;
  const infos = raw && raw.print && raw.print.device && raw.print.device.nozzle && Array.isArray(raw.print.device.nozzle.info) ? raw.print.device.nozzle.info : [];
  for (const { tool, z } of nozzlesPerTool(state)) {
    // summarize already delivers the inserted hotend without outdated entries (nozzle.exist); otherwise the raw data
    const info = z.hotend && z.hotend.type ? { type: z.hotend.type } : infos.find((x) => Number(x.id) === Number(z.id));
    out.set(tool, { diameter: Number(z.diameter) || Number(info && info.diameter) || null, high: flowOutType(info) });
  }
  return out;
}

/** Serial number normalized like hotends.serial (upper case, without blanks/hyphens). @type {(sn: unknown) => string} */
const snNorm = (sn) => String(sn || '').toUpperCase().replace(/[\s-]/g, '');

/**
 * What the printer reports as currently inserted per tool (serial number and short text, e.g. H2C), for the unambiguous suggestion.
 * @param {PrinterState|null|undefined} state
 * @returns {Map<number, { sn: string, text: string }>}
 */
function liveHotendsPerTool(state) {
  const out = new Map();
  for (const { tool, z } of nozzlesPerTool(state)) {
    const h = z.hotend;
    if (!h || !h.sn) continue;
    const text = [h.diameter ? mm(h.diameter) : '', h.material, h.flow].filter(Boolean).join(' · ');
    out.set(tool, { sn: snNorm(h.sn), text });
  }
  return out;
}

/**
 * Installed hotends of a printer; if the printer has none of its own, those without a printer assignment (old stock). Without a printer: all.
 * @param {Db} db
 * @param {number|null} printerId
 * @returns {DbRow[]}
 */
function installedHotends(db, printerId) {
  const installed = db.prepare("SELECT * FROM hotends WHERE status = 'installed' ORDER BY id").all();
  if (!printerId) return installed;
  const own = installed.filter((h) => h.printer_id === printerId);
  return own.length ? own : installed.filter((h) => h.printer_id === null || h.printer_id === undefined);
}

/** Does the hotend match diameter and flow of the filament? @type {(h: DbRow, f: Record<string, any>) => boolean} */
const fitsToFile = (h, f) => Math.abs((h.size || 0) - (f.nozzle_diameter || STANDARD_NOZZLE)) < NOZZLE_TOLERANCE && isHighFlow(h.flow) === isHighFlow(f.volume_type);

/**
 * Hotends that match the currently inserted nozzle (diameter, flow only if reported).
 * @param {DbRow[]} hotends
 * @param {{ diameter: number|null, high: boolean|null }|undefined} nozzle
 * @returns {DbRow[]}
 */
function fitsToLive(hotends, nozzle) {
  if (!nozzle || !nozzle.diameter) return [];
  return hotends.filter((h) => Math.abs((h.size || 0) - nozzle.diameter) < NOZZLE_TOLERANCE && (nozzle.high === null || isHighFlow(h.flow) === nozzle.high));
}

/**
 * Suggestion without slot information (only by diameter and flow): first installed hotend with a matching diameter and flow, none twice.
 * @param {Record<string, any>} f filament of the file
 * @param {DbRow[]} hotends
 * @param {number[]} alreadyChosen
 * @returns {number|null}
 */
function suggestionWithoutPlace(f, hotends, alreadyChosen) {
  const h = hotends.find((x) => fitsToFile(x, f) && !alreadyChosen.includes(x.id));
  return h ? h.id : null;
}

/**
 * Suggestion for a filament with a known tool: hotends of this slot; the inserted nozzle (live) first; if
 * size/flow do not match, still a hotend of this slot, with a hint.
 * @param {Record<string, any>} f filament of the file (tool set)
 * @param {DbRow[]} atPlace hotends at this slot
 * @param {{ diameter: number|null, high: boolean|null }|undefined} nozzle live inserted nozzle at this slot
 * @param {string} name name of the slot
 * @returns {{ id: number, hint: string|null }}
 */
function suggestionForPlace(f, atPlace, nozzle, name) {
  const now = fitsToLive(atPlace, nozzle);
  const fitting = atPlace.filter((h) => fitsToFile(h, f));
  const choice = fitting.find((h) => now.includes(h)) || fitting[0] || now[0] || atPlace[0];
  if (fitting.length) return { id: choice.id, hint: null };
  const expected = `${mm(f.nozzle_diameter || STANDARD_NOZZLE)}${isHighFlow(f.volume_type) ? ' High Flow' : ''}`;
  const actual = `${choice.name} ${choice.size ? mm(choice.size) : ''}${isHighFlow(choice.flow) ? ' High Flow' : ''}`.replace(/\s+/g, ' ').trim();
  return { id: choice.id, hint: `${f.profile || f.type || 'Filament'} (${name}): Datei braucht ${expected}, dort sitzt ${actual}. Prüfe das.` };
}

/**
 * Suggestion by the serial number the printer reports for this tool: registered hotend with this number; if the
 * number is not yet assigned to a hotend, a hint which hotend sat there (so that it gets assigned once).
 * @param {Record<string, any>} f filament of the file
 * @param {DbRow[]} hotends installed hotends of the printer
 * @param {Map<number, { sn: string, text: string }>} reported per tool
 * @param {string} name name of the slot
 * @returns {{ id: number|null, hint: string|null }|null} null = printer reports nothing about it
 */
function suggestionLoudPrinter(f, hotends, reported, name) {
  const g = Number.isInteger(f.tool) ? reported.get(f.tool) : null;
  if (!g) return null;
  const h = hotends.find((x) => snNorm(x.serial) === g.sn);
  if (h) return { id: h.id, hint: null };
  return { id: null, hint: `${name}: Laut Drucker saß dort ${g.text || 'ein Hotend'}, noch keinem eingetragenen Hotend zugeordnet. Wähle selbst und `
    + 'ordne es unter Drucker › Düse „Hotend zuordnen“ einmal zu, dann wählt die App es künftig selbst.' };
}

/**
 * Hotend suggestion for the filaments of a build plate: per filament via the tool index of the file to the slot on the printer.
 * Without slot information (on hotends or in the file) only by diameter and flow; if only the file's slot is empty: no
 * suggestion, but a hint.
 * @param {Db} db
 * @param {number|null} printerId printer of the job (null = all installed hotends)
 * @param {Record<string, any>[]} filaments filaments of the file (tool, nozzle_diameter, volume_type)
 * @param {PrinterState} [state] model and live state of the printer
 * @returns {{ ids: number[], hints: string[], names: (string|null)[] }} names = slot per filament
 */
export function hotendSuggestion(db, printerId, filaments, state = {}) {
  const hotends = installedHotends(db, printerId);
  const used = Math.max(0, ...hotends.map((h) => (Number.isInteger(h.tool_slot) ? h.tool_slot + 1 : 0)));
  const places = toolPlaces(state.model, state.live, used);
  const withPlace = hotends.some((h) => Number.isInteger(h.tool_slot));
  const live = liveNozzles(state), reported = liveHotendsPerTool(state);
  const ids = [], hints = [];
  for (const f of filaments) {
    const atPlace = Number.isInteger(f.tool) ? hotends.filter((h) => h.tool_slot === f.tool) : [];
    // Slots are registered, only this one is not: do not suggest a hotend of another slot (that would book the wrong side)
    const placeEmpty = withPlace && Number.isInteger(f.tool) && !atPlace.length && places.length > 1;
    // If the printer reports the serial number of the inserted hotend, that is unambiguous (several equal hotends in the changer)
    const r = suggestionLoudPrinter(f, hotends, reported, placeName(places, f.tool))
      || (placeEmpty ? { id: null, hint: `Für „${placeName(places, f.tool)}“ ist kein Hotend eingetragen. Wähle selbst.` }
        : withPlace && atPlace.length ? suggestionForPlace(f, atPlace, live.get(f.tool), placeName(places, f.tool))
          : { id: suggestionWithoutPlace(f, hotends, ids), hint: null });
    if (r.id) ids.push(r.id);
    if (r.hint) hints.push(r.hint);
  }
  const names = filaments.map((f) => (Number.isInteger(f.tool) && places.length > 1 ? placeName(places, f.tool) : null));
  return { ids: [...new Set(ids)], hints: [...new Set(hints)], names };
}

/** highest compartment number in the changer */
const MAX_COMPARTMENT = 99;
/**
 * A hotend's serial number may occur only once (otherwise the detection would not know which hotend is meant).
 * @param {Db} db database
 * @param {Record<string, any>} rec cleaned record (only the fields that were sent along)
 * @param {number|null} [id] when changing, the hotend itself
 * @returns {void}
 * @throws {HttpError} 400 if another hotend has the same serial number
 */
export function checkHotendSerialNumber(db, rec, id = null) {
  if (!rec.serial) return;
  const duplicate = db.prepare('SELECT id, name FROM hotends WHERE serial = ? AND id IS NOT ?').get(rec.serial, id);
  if (duplicate) throw new HttpError(400, `Seriennummer schon beim Hotend „${duplicate.name}“ (#${duplicate.id}) eingetragen`);
}

/**
 * Check slot and compartment of a hotend.
 * @param {Record<string, any>} rec input
 * @returns {void}
 * @throws {HttpError} 400 for an invalid slot or compartment
 */
export function checkHotendPlace(rec) {
  if (rec.tool_slot !== null && rec.tool_slot !== undefined && toolIndex(rec.tool_slot) === null) throw new HttpError(400, `Platz im Drucker: Werkzeug 1 bis ${MAX_TOOL + 1}`);
  const compartment = rec.slot_compartment;
  if (compartment !== null && compartment !== undefined && !(compartment >= 1 && compartment <= MAX_COMPARTMENT)) throw new HttpError(400,
    `Fach im Wechsler: 1 bis ${MAX_COMPARTMENT} oder leer`);
}
