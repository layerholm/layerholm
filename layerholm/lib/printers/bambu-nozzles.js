// Hotends and nozzle changer from the Bambu raw data (MQTT print.device.nozzle): pure functions for summarize (lib/printers/printer-state.js),
// the hotend detection (lib/printers/hotend-detection.js) and the tests.
//
// This is how an H2C reports (evaluated from diagnostic recordings, not described by Bambu):
//  - device.nozzle.info[] = hotends with id, diameter (mm), type (e.g. "HS01"), sn (serial number), wear, p_t, tm, fila_id, color_m.
//  - id 0 and 1 = hotend currently mounted on the extruder (number as in device.extruder.info[].id, H2C: 0 = right, 1 = left);
//    id 16 ... 21 = the six compartments of the Vortek changer (compartment 1 ... 6). The changer hangs on extruder 0 (right).
//  - device.nozzle.exist = bitmask, bit n set = entry with id n occupied. An empty compartment means: its hotend is currently
//    on the print head.
//  - The reports are partial updates: info contains only the occupied entries. Therefore only entries with the bit set count
//    (and merge in lib/printers/printer-state.js replaces nozzle.info completely on every report instead of merging entries).
//  - src_id/tar_id (255 = none) show a change in progress.
//  - p_t = presumably print time of the hotend in seconds (assumption: 2125273 = about 590 h fits a heavily used hotend).

/** first id of a changer compartment in device.nozzle.info (compartment 1) */
export const CHANGER_FIRST_ID = 16;
/** Compartments in the Vortek changer (H2C): the app shows this many as soon as a changer is reported */
const CHANGER_COMPARTMENTS = 6;
/** Extruder the changer hangs on (number on the printer, H2C: 0 = right) */
export const CHANGER_EXTRUDER = 0;
/** src_id/tar_id without a change in progress */
const NO_CHANGE = 255;
const SECONDS_PER_HOUR = 3600;
const NOZZLE_MIN_MM = 0.1;
const NOZZLE_MAX_MM = 2;

/**
 * Interpret the type code of a Bambu hotend (ASSUMPTION, not confirmed by Bambu): 1st letter H = hotend, 2nd letter S = standard flow,
 * H (also E/U) = high flow; digits 00 = stainless steel, 01 = hardened steel (0.2 mm nozzles exist only in stainless steel, which fits).
 * Unknown parts stay null, the code is kept raw in `code`.
 * @param {unknown} type e.g. "HS01"
 * @returns {{ code: string, flow: 'Standard'|'High Flow'|null, material: string|null }} material is a German display text
 */
export function hotendTypeMeaning(type) {
  const code = typeof type === 'string' ? type.trim().toUpperCase() : '';
  const flowChars = /^[A-Z]([SHEU])/.exec(code);
  const flow = !flowChars ? null : flowChars[1] === 'S' ? 'Standard' : 'High Flow';
  const digits = /^[A-Z]{2}(\d\d)$/.exec(code);
  const material = !digits ? null : digits[1] === '00' ? 'Edelstahl' : digits[1] === '01' ? 'gehärteter Stahl' : null;
  return { code, flow, material };
}

/**
 * Is the entry with this id occupied according to exist? Without exist (older firmware) every reported entry counts as occupied.
 * Calculates without bit operators because the ids may exceed 31.
 * @param {unknown} exist bitmask from device.nozzle.exist
 * @param {number} id
 * @returns {boolean}
 */
export function bitSet(exist, id) {
  if (exist === undefined || exist === null || exist === '') return true;
  const n = Number(exist);
  if (!Number.isFinite(n) || n < 0) return true;
  return Math.floor(n / 2 ** id) % 2 === 1;
}

/**
 * Occupied hotends from device.nozzle (only entries with the bit set in exist), by id.
 * @param {Record<string, any>|null|undefined} nozzle device.nozzle
 * @returns {Map<number, Record<string, any>>}
 */
export function usedHotends(nozzle) {
  const out = new Map();
  const infos = nozzle && Array.isArray(nozzle.info) ? nozzle.info : [];
  for (const info of infos) {
    const id = Number(info && info.id);
    if (Number.isInteger(id) && id >= 0 && bitSet(nozzle.exist, id)) out.set(id, info);
  }
  return out;
}

/** Number or null. @type {(v: unknown) => number|null} */
const number = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Short form of a reported hotend for app and browser.
 * @param {Record<string, any>|undefined} info entry from device.nozzle.info
 * @returns {{ diameter: number|null, type: string|null, flow: string|null, material: string|null, sn: string|null, runtime_h: number|null }|null}
 */
export function hotendShort(info) {
  if (!info) return null;
  const d = number(info.diameter);
  const meaning = hotendTypeMeaning(info.type);
  const seconds = number(info.p_t);
  const sn = typeof info.sn === 'string' && info.sn.trim() ? info.sn.trim() : null;
  return { diameter: d !== null && d > NOZZLE_MIN_MM && d < NOZZLE_MAX_MM ? d : null, type: meaning.code || null, flow: meaning.flow, material: meaning.material, sn,
    runtime_h: seconds !== null && seconds >= 0 ? Math.round(seconds / SECONDS_PER_HOUR) : null };
}

/**
 * Does the printer report a nozzle changer? (entries or bits from id 16)
 * @param {Record<string, any>} nozzle device.nozzle
 * @returns {boolean}
 */
function hatChanger(nozzle) {
  const infos = Array.isArray(nozzle.info) ? nozzle.info : [];
  if (infos.some((x) => Number(x && x.id) >= CHANGER_FIRST_ID)) return true;
  const n = Number(nozzle.exist);
  return Number.isFinite(n) && n >= 2 ** CHANGER_FIRST_ID;
}

/**
 * Compartments of the nozzle changer: occupied (with hotend) or empty; if exactly one compartment is empty and a hotend sits on the changer extruder,
 * the empty compartment is the one of the hotend on the head (at_head true). With several empty compartments it is ambiguous (at_head null).
 * @param {Record<string, any>|null|undefined} nozzle device.nozzle
 * @returns {Array<{ compartment: number, occupied: boolean, at_head: boolean|null } & Partial<NonNullable<ReturnType<typeof hotendShort>>>>}
 */
export function changerCompartments(nozzle) {
  if (!nozzle || typeof nozzle !== 'object' || !hatChanger(nozzle)) return [];
  const used = usedHotends(nozzle);
  const compartments = Array.from({ length: CHANGER_COMPARTMENTS }, (_, i) => {
    const info = used.get(CHANGER_FIRST_ID + i);
    return info ? { compartment: i + 1, occupied: true, at_head: false, ...hotendShort(info) } : { compartment: i + 1, occupied: false, at_head: null };
  });
  const empty = compartments.filter((f) => !f.occupied);
  const headUsed = used.has(CHANGER_EXTRUDER);
  for (const f of empty) f.at_head = !headUsed ? false : empty.length === 1 ? true : null;
  return compartments;
}

/**
 * Is a nozzle change running right now? The changer's job is decisive (device.holder.job, 0 = none); in the recordings
 * of the H2C src_id/tar_id at rest are often both on the same compartment (e.g. 17/17), which is no change. Without holder: only if
 * exactly one side is 255 or source and target differ.
 * @param {Record<string, any>|null|undefined} nozzle device.nozzle
 * @param {Record<string, any>|null|undefined} [holder] device.holder
 * @returns {boolean}
 */
export function changeRunning(nozzle, holder) {
  const order = holder ? number(holder.job) : null;
  if (order !== null) return order !== 0;
  if (!nozzle) return false;
  const source = number(nozzle.src_id), target = number(nozzle.tar_id);
  if (source === null || target === null || (source === NO_CHANGE && target === NO_CHANGE)) return false;
  return source !== target;
}
