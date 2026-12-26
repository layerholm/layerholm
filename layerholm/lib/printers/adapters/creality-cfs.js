// Creality K2 with CFS (colour change unit) via Moonraker: slots and active slot from the "box" object.
// Format according to recordings of a real K2 from 2026-12-12 (type "K1" chosen in the app, CFS firmware 1.5.3):
//   box.T1 … T4          one unit per key; units that are not connected carry "-1" or "None"
//   box.Tn.color_value   list over 4 slots, 7 characters each: leading 0 + RRGGBB ("072a530")
//   box.Tn.material_type list over 4 slots, Creality material code ("001001" = PLA), "-1" = no slot
//   box.Tn.vender        list over 4 slots (here "unknown"), box.Tn.remain_len list of remaining length in metres (here "0", without RFID spool)
//   box.Tn.filament      letter A–D of the slot in the path; briefly empty during a slot change
//   box.same_material    list [code, colour, [slots], plain text] (from it we learn plain text for codes)
// Unchecked (not seen on a real K2): several connected units, Creality RFID spools (manufacturer, remaining length,
// more material codes). remain_len is the remaining length in metres (public HelixScreen research, CREALITY_CFS_K2_INTERNALS.md).
// The app passes the value on unchanged as metres and shows it nowhere.
import { MAX_SLOTS } from './common.js';

/** Known material codes (only what was seen with plain text in real data); cfsSlots learns more from box.same_material. */
export const CFS_MATERIAL_CODES = { '001001': 'PLA' };
/** Value "no slot / not connected". */
const EMPTY = /^(|none|null|-1|-)$/i;
/** Manufacturer values that say nothing. */
const NO_VENDOR = /^(|none|null|-1|-|unknown)$/i;
// Creality RFID spools report a long hex record in vender instead of a brand (K2 Plus recording 15.12.2026): not a name
const RFID_RECORD = /^[0-9a-f]{16,}$/i;
const UNIT_KEY = /^T([1-9])$/;
const SLOTS_PER_CFS = 4;
const CFS_NAME_MAX = 40;
const HEX_COLOR_DIGITS = 6;
const CHAR_A = 65;           // 'A': slot A is index 0

/** Colour like "072a530", "0xFF0000" or "#ff0000" → "#72a530", otherwise empty. @param {unknown} c @returns {string} */
export const cfsColor = (c) => { const h = String(c ?? '').replace(/^#|^0x/i, ''); return /^[0-9a-f]{6,8}$/i.test(h) ? `#${h.slice(-HEX_COLOR_DIGITS).toLowerCase()}` : ''; };
/** Entry i of a list as text (broken or missing gives empty). @param {unknown} list @param {number} i @returns {string} */
const at = (list, i) => (Array.isArray(list) && list[i] !== null && list[i] !== undefined && typeof list[i] !== 'object' ? String(list[i]).trim() : '');

/**
 * Plain text for material codes from box.same_material (list [code, colour, [slots], plain text]); broken entries do not count.
 * @param {unknown} same
 * @returns {Record<string, string>}
 */
function learnedMaterials(same) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const e of Array.isArray(same) ? same : []) {
    const [code, , , name] = Array.isArray(e) ? e : [];
    if (typeof code === 'string' && typeof name === 'string' && !EMPTY.test(name.trim())) out[code.trim()] = name.trim();
  }
  return out;
}
/**
 * Material name for a code; unknown codes honestly stay unknown ("Unbekannt (001002)"), empty slots give empty.
 * @param {string} code
 * @param {Record<string, string>} learned
 * @returns {string}
 */
export function cfsMaterial(code, learned = {}) {
  if (EMPTY.test(code)) return '';
  return CFS_MATERIAL_CODES[/** @type {keyof typeof CFS_MATERIAL_CODES} */ (code)] || learned[code] || `Unbekannt (${code.slice(0, CFS_NAME_MAX)})`;
}
/** Is the unit connected? @param {any} u @returns {boolean} */
const connected = (u) => !!u && typeof u === 'object' && (String(u.state).toLowerCase() === 'connect' || /^cfs/i.test(String(u.type)));

/**
 * One slot of a unit.
 * @param {any} unit box.Tn
 * @param {number} i slot 0–3
 * @param {Record<string, string>} learned plain text for codes
 * @returns {{ type: string, color: string, name?: string, remain_len?: number }}
 */
function cfsSlot(unit, i, learned) {
  const type = cfsMaterial(at(unit.material_type, i), learned);
  if (!type) return { type: '', color: '' };
  const vendor = at(unit.vender, i), remain = Number(at(unit.remain_len, i));
  return { type, color: cfsColor(at(unit.color_value, i)), name: NO_VENDOR.test(vendor) || RFID_RECORD.test(vendor) ? '' : vendor.slice(0, CFS_NAME_MAX),
    ...(Number.isFinite(remain) && remain > 0 ? { remain_len: remain } : {}) };
}
/**
 * Active slot: the letter A–D in box.Tn.filament of the connected unit. If more than one unit has a letter,
 * it is unclear which one is feeding right now: then unknown (null). During a slot change the value is empty: null (the caller keeps the last slot).
 * @param {Array<[number, any]>} units connected units (number from 1, object)
 * @returns {number|null} slot number from 0 across all units
 */
function activeSlot(units) {
  const hits = units.map(([n, u]) => [n, typeof u.filament === 'string' ? u.filament.trim().toUpperCase() : '']).filter(([, f]) => /^[A-D]$/.test(String(f)));
  if (hits.length !== 1) return null;
  const [n, f] = hits[0];
  return (Number(n) - 1) * SLOTS_PER_CFS + String(f).charCodeAt(0) - CHAR_A;
}

/**
 * Enter the slots of one unit into the overall list (slots beyond the end of the list are dropped).
 * @param {object[]} slots overall list (gets filled)
 * @param {number} n unit from 1
 * @param {any} u box.Tn
 * @param {Record<string, string>} learned plain text for codes
 * @returns {void}
 */
function fillUnit(slots, n, u, learned) {
  for (let i = 0; i < SLOTS_PER_CFS && (n - 1) * SLOTS_PER_CFS + i < slots.length; i++) slots[(n - 1) * SLOTS_PER_CFS + i] = cfsSlot(u, i, learned);
}

/**
 * CFS slots and active slot from the "box" object. Broken or missing fields leave the slot empty, nothing throws.
 * @param {Record<string, any>|undefined} box
 * @returns {{ slots?: Array<{ type: string, color: string, name?: string, remain_len?: number }>, slot_now?: number|null }}
 */
export function cfsSlots(box) {
  if (!box || typeof box !== 'object') return {};
  const units = /** @type {Array<[number, any]>} */ (Object.entries(box).map(([k, v]) => [Number((UNIT_KEY.exec(k) || [])[1]), v])
    .filter(([n, v]) => Number(n) > 0 && connected(v)).sort((a, b) => Number(a[0]) - Number(b[0])));
  if (!units.length) return {};
  const learned = learnedMaterials(box.same_material);
  const total = Math.min(Number(units[units.length - 1][0]) * SLOTS_PER_CFS, MAX_SLOTS);
  const slots = Array.from({ length: total }, () => ({ type: '', color: '' }));
  for (const [n, u] of units) fillUnit(slots, n, u, learned);
  const now = activeSlot(units);
  return { slots, slot_now: now !== null && now < total ? now : null };
}

/**
 * During a slot change the CFS briefly reports no slot (box.Tn.filament empty): the last known slot stays while printing.
 * Values that only apply during the change (empty slot, purge temperature) are no state.
 * @param {{ slots?: object[], slot_now?: number|null }} r result of cfsSlots
 * @param {Record<string, any>|undefined} ps print_stats
 * @param {{ last: number|null }} memo last reported slot (is updated)
 * @returns {{ slots?: object[], slot_now?: number|null }}
 */
export function holdSlot(r, ps, memo) {
  if (!ps || (ps.state !== 'printing' && ps.state !== 'paused')) { memo.last = null; return r; }
  if (r.slot_now != null) memo.last = r.slot_now;
  return r.slots && r.slot_now == null && memo.last !== null && memo.last < r.slots.length ? { ...r, slot_now: memo.last } : r;
}
