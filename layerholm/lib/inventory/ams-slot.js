// Set an AMS slot from the phone (feature "ams_slot_edit", off by default, test phase) – Bambu Lab only, only on a button press.
// Like "Edit filament" on the printer display: set material, color and nozzle temperature range of a slot.
//   MQTT device/<serial>/request  { print: { command: 'ams_filament_setting', ams_id, tray_id, slot_id,
//                                           tray_info_idx, tray_type, tray_color: 'RRGGBBAA', nozzle_temp_min, nozzle_temp_max } }
// Not for slots with a Bambu chip (the printer reads those itself) and not during a print.
// tray_info_idx = ID of the filament profile; here only the generic "Generic …" profiles. Unknown material → rejected
// (better set it on the printer than guess wrong). Temperature ranges from lib/printers/bambu-ref.json (Bambu Studio, H2C).
import { strictNumber } from '../core/input-values.js';
import fs from 'node:fs';
import { amsLetter } from '../core/terms.js';
import { cutText } from '../../shared/cut-text.js';

// Material kind → [profile ID, display name on the printer, name in bambu-ref.json]
const GENERIC = {
  PLA: ['GFL99', 'PLA', 'Generic PLA'], 'PLA SILK': ['GFL96', 'PLA', 'Generic PLA Silk'], 'PLA-CF': ['GFL98', 'PLA-CF', 'Generic PLA-CF'],
  PETG: ['GFG99', 'PETG', 'Generic PETG'], 'PETG-CF': ['GFG98', 'PETG-CF', 'Generic PETG-CF'],
  ABS: ['GFB99', 'ABS', 'Generic ABS'], ASA: ['GFB98', 'ASA', 'Generic ASA'],
  TPU: ['GFU99', 'TPU', 'Generic TPU'], PA: ['GFN99', 'PA', 'Generic PA'], 'PA-CF': ['GFN98', 'PA-CF', 'Generic PA-CF'],
  PC: ['GFC99', 'PC', 'Generic PC'], PVA: ['GFS99', 'PVA', 'Generic PVA'],
};
const AMS_MATERIALS = Object.keys(GENERIC);

/**
 * Material from the app (e.g. "PLA Basic", "PolyTerra PLA", "PETG HF", "TPU 95A") → key in GENERIC.
 * @param {string|null|undefined} material material name
 * @returns {string|null} key in GENERIC or null if unknown
 */
export function materialKey(material) {
  const upper = String(material || '').toUpperCase(), compact = upper.replace(/[\s_-]+/g, '');
  /**  /** Is k a word of its own (not part of a longer word) in the material? @param {string} k @returns {boolean} */
  const word = (k) => new RegExp(`(^|[^A-Z])${k}([^A-Z]|$)`).test(upper);
  if (word('PLA') && /SILK|SEIDE/.test(upper)) return 'PLA SILK';
  if (compact.includes('PLACF')) return 'PLA-CF';
  if (compact.includes('PETGCF')) return 'PETG-CF';
  if (/(^|[^A-Z])PA(6|12)?CF/.test(compact) && !/PPACF/.test(compact)) return 'PA-CF';
  for (const k of ['PETG', 'PLA', 'ABS', 'ASA', 'TPU', 'PVA', 'PC']) if (word(k)) return k;
  if (word('NYLON') || /(^|[^A-Z])PA(6|12)?([^A-Z0-9]|$)/.test(upper)) return 'PA';
  return null;
}

let referenceCache = null;
/** Nozzle temperature range in °C if bambu-ref.json is missing or the profile has no range */
const DEFAULT_RANGE = [190, 240];
/** Material name in error messages at most this long */
const MATERIAL_TEXT_MAX = 40;

/** Load the reference profiles from bambu-ref.json once. @returns {Record<string, { values?: Record<string, string[]> }>} */
function referenceFamilies() {
  if (referenceCache !== null) return referenceCache;
  try {
    referenceCache = JSON.parse(fs.readFileSync(new URL('../printers/bambu-ref.json', import.meta.url), 'utf8')).families || {};
  } catch { referenceCache = {}; } // without the file: default range
  return referenceCache;
}

/**
 * Recommended nozzle temperature range of a Bambu standard profile.
 * @param {string} name profile name in bambu-ref.json
 * @returns {number[]} [min, max] in °C
 */
function tempRange(name) {
  const families = referenceFamilies();
  const values = families[name] && families[name].values;
  const lo = values && Number((values.nozzle_temperature_range_low || [])[0]), hi = values && Number((values.nozzle_temperature_range_high || [])[0]);
  return lo > 0 && hi >= lo ? [lo, hi] : DEFAULT_RANGE;
}

const BUSY_STATES = ['RUNNING', 'PREPARE', 'PAUSE'];
const EXTERNAL_FIRST_ID = 254;
const EXTERNAL_AMS_ID = 255;   // so the printer addresses the external spool
const SLOTS_PER_AMS = 4;
const MIN_TEMP = 150, MAX_TEMP = 350;

/**
 * @typedef {object} TrayTarget target of the “ams_filament_setting” command
 * @property {object} tray slot from the live state
 * @property {number} amsId
 * @property {number} trayId
 * @property {number} slotId
 * @property {string} where display text
 */

/**
 * External spool (vir_slot/vt_tray) as the target of the command.
 * @param {object} live summarize() state of the printer
 * @param {number} slot number of the external spool, from 1
 * @returns {TrayTarget}
 */
function externalTarget(live, slot) {
  const i = Math.max(0, slot - 1);
  const tray = (live.ext || [])[i];
  if (!tray) throw new Error('Externe Spule nicht gefunden');
  return { tray, amsId: EXTERNAL_AMS_ID, trayId: Number(tray.id) || EXTERNAL_FIRST_ID + i, slotId: 0, where: 'Externe Spule' };
}
/**
 * AMS slot as target; tray_id: AMS HT own number, otherwise unit × 4 + slot.
 * @param {object} live summarize() state of the printer
 * @param {number} amsId number of the AMS unit
 * @param {number} slot slot from 1
 * @returns {TrayTarget}
 */
function amsTarget(live, amsId, slot) {
  const amsUnit = (live.ams || []).find((u) => u.id === amsId);
  if (!amsUnit) throw new Error('AMS nicht gefunden');
  const tray = (amsUnit.trays || []).find((t) => t.slot === slot);
  if (!tray) throw new Error('Fach nicht gefunden');
  const slotId = slot - 1;
  const where = `${amsUnit.name || `AMS ${amsLetter(amsUnit.id + 1)}`}${(amsUnit.trays || []).length > 1 ? ` Fach ${slot}` : ''}`;
  return { tray, amsId: amsUnit.id, trayId: amsUnit.ht ? amsUnit.id : amsUnit.id * SLOTS_PER_AMS + slotId, slotId, where };
}
/**
 * Nozzle temperature: own value (both numbers) or range of the Bambu standard profile.
 * @param {{ temp_min?: number|string, temp_max?: number|string }} body
 * @param {string} refName profile name in bambu-ref.json
 * @returns {number[]} [min, max] in °C
 */
function nozzleRange(body, refName) {
  const own = body.temp_min != null && body.temp_max != null && body.temp_min !== '' && body.temp_max !== '';
  if (!own) return tempRange(refName);
  const lo = Math.round(Number(body.temp_min)), hi = Math.round(Number(body.temp_max));
  if (!(lo >= MIN_TEMP && hi <= MAX_TEMP && hi >= lo)) throw new Error('Temperaturbereich 150–350 °C, min ≤ max');
  return [lo, hi];
}

/**
 * Build the MQTT command "ams_filament_setting" for a slot (the caller sends it).
 * @param {object} live summarize() state of the printer
 * @param {{ ams_id: number|string, slot: number, material: string, color: string, temp_min?: number, temp_max?: number }} body
 * @returns {{ command: object, summary: { where: string, type: string, profile: string, color: string, temp: number[] } }}
 */
export function amsFilamentCommand(live, body) {
  if (!live || live.status !== 'connected') throw new Error('Drucker ist nicht verbunden');
  if (live.print && BUSY_STATES.includes(live.print.state)) throw new Error('Während eines Drucks ändert Layerholm keine Fächer');
  const isExternalSpool = body.ams_id === 'ext' || Number(body.ams_id) >= EXTERNAL_FIRST_ID;
  const slot = strictNumber(body.slot, 'Fach', { min: 0, whole: true }) || 1;
  const { tray, amsId, trayId, slotId, where } = isExternalSpool ? externalTarget(live, slot) : amsTarget(live, Number(body.ams_id), slot);
  if (tray.rfid && !/^0+$/.test(String(tray.rfid))) throw new Error('In diesem Fach steckt eine Rolle mit Bambu-Chip, der Drucker liest sie selbst');
  const key = materialKey(body.material);
  if (!key) {
    throw new Error(`Für „${cutText(String(body.material || ''), MATERIAL_TEXT_MAX)}“ kennt Layerholm kein passendes Drucker-Profil. `
      + `Stell es am Drucker ein (möglich: ${AMS_MATERIALS.join(', ')})`);
  }
  const [idx, type, refName] = GENERIC[key];
  const hex = String(body.color || '').match(/^#?([0-9a-f]{6})$/i);
  if (!hex) throw new Error('Farbe als #RRGGBB angeben');
  const [lo, hi] = nozzleRange(body, refName);
  return {
    command: { print: { command: 'ams_filament_setting', ams_id: amsId, tray_id: trayId, slot_id: slotId, tray_info_idx: idx, tray_type: type,
      tray_color: `${hex[1].toUpperCase()}FF`, nozzle_temp_min: lo, nozzle_temp_max: hi } },
    summary: { where, type, profile: refName, color: `#${hex[1].toLowerCase()}`, temp: [lo, hi] },
  };
}
