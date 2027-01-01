// State model of all printer connections: limit messages, merge partial messages into the raw state, summarize the raw state.
// The message format of Bambu printers (MQTT device/<serial number>/report) is the internal exchange format of all connections:
// lib/printers/bambu.js takes the messages over unchanged, lib/printers/adapters/common.js first translates Klipper/Moonraker, OctoPrint, PrusaLink
// and Creality into this format. summarize() turns it into the single overview for the live view, job detection and notifications.
// Pure functions without network – the Bambu connection (MQTT, camera) lives in lib/printers/bambu.js.
import { usedHotends, hotendShort, changerCompartments, shelfHeads, changeRunning } from './bambu-nozzles.js';
import { jsonLimited, PROTOTYPE_KEY } from '../http/json-limits.js';
import { numberOrNull } from '../util/util.js';
import { SLOT_KIND_TYPES, amsLetter, largeUnitOf } from '../core/terms.js';
import { cutText } from '../../shared/cut-text.js';

// ---------- Merge state (the printer mostly sends only changes) ----------
const FORBIDDEN_KEYS = PROTOTYPE_KEY;
// Lists the printer sends in full in every message (parent.key): replace completely instead of merging.
// device.nozzle.info (H2C) contains only the occupied hotends per message – merged, removed ones would stay behind.
// print.mapping: an empty list would otherwise keep the slots chosen for the print before.
const GANZ_REPLACE = new Set(['nozzle.info', 'print.mapping']);
/** Lists whose entries all have an id (e.g. AMS, slots) are merged entry by entry. @param {any[]} list @returns {boolean} */
const isIdList = (list) => list.every((x) => x && typeof x === 'object' && 'id' in x);

// Limits against crafted printer messages (test run 6, A2-15: 2 × 1.9 MB of valid messages = over 150 s standstill, 48 MB live.raw).
// Real messages have a few dozen entries per list and a few hundred keys per object.
/** at most this many entries a list with id holds (AMS, slots, nozzles …) */
const ID_LIST_MAX = 256;
/** at most this many keys a printer state object gets */
const KEY_MAX = 2000;
// Size instead of just count: real messages are a few dozen KB in size, their texts (file name, URL) a few hundred characters.
/** Limits per message: texts 16 KB, depth 16, lists ID_LIST_MAX, whole 1 MB (lib/http/json-limits.js) */
const MESSAGE_LIMITS = { textMax: 16 * 1024, depthMax: 16, listMax: ID_LIST_MAX, totalMax: 1024 * 1024 };
/** largest merged printer state after a measurement (live.raw, characters as JSON; in between at most twice as large) */
export const RAW_MAX = 1024 * 1024;

/**
 * Limit a printer message before merging ('MESSAGE_LIMITS').
 * @param {unknown} m parsed message
 * @returns {{ notice: Record<string, any>, size: number }|null} null = discard (not an object or too large)
 */
export function messageLimit(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const r = jsonLimited(m, MESSAGE_LIMITS);
  return r && { notice: /** @type {Record<string, any>} */ (r.value), size: r.size };
}
/**
 * Adopt entries with id into an existing list (same id: merge, new: append) – via a table instead of
 * find per entry (that was quadratic) and at most ID_LIST_MAX entries.
 * @param {object[]} target
 * @param {object[]} items
 * @returns {void}
 */
function mergeIdList(target, items) {
  const toId = new Map();
  for (const x of target) if (x && !toId.has(x.id)) toId.set(x.id, x);
  for (const item of items.slice(0, ID_LIST_MAX)) {
    const existing = toId.get(item.id);
    if (existing) { merge(existing, item); continue; }
    if (target.length >= ID_LIST_MAX) continue;
    const fresh = structuredClone(item);
    target.push(fresh);
    toId.set(item.id, fresh);
  }
}

/**
 * Adopt one value of the message under dst[k].
 * @param {Record<string, any>} dst
 * @param {string} k
 * @param {any} v
 * @param {string} parent key of the object dst (for GANZ_REPLACE)
 * @returns {void}
 */
function mergeValue(dst, k, v, parent) {
  if (!Object.hasOwn(dst, k) && Object.keys(dst).length >= KEY_MAX) return; // crafted message with masses of keys
  if (Array.isArray(v)) {
    if (isIdList(v) && Array.isArray(dst[k]) && !GANZ_REPLACE.has(`${parent}.${k}`)) mergeIdList(dst[k], v);
    else dst[k] = structuredClone(v.slice(0, ID_LIST_MAX));
    return;
  }
  if (v && typeof v === 'object') {
    if (!dst[k] || typeof dst[k] !== 'object' || Array.isArray(dst[k])) dst[k] = {};
    merge(dst[k], v, k);
    return;
  }
  dst[k] = v;
}

/**
 * Merge a partial message of the printer deeply into the previous state.
 * @param {Record<string, any>} dst previous state (gets modified)
 * @param {Record<string, any>|null|undefined} src message
 * @param {string} [parent] key of dst in the parent object ('' = top level)
 * @returns {Record<string, any>} dst
 */
export function merge(dst, src, parent = '') {
  for (const [k, v] of Object.entries(src || {})) {
    if (FORBIDDEN_KEYS.has(k)) continue; // no prototype manipulation via printer messages
    mergeValue(dst, k, v, parent);
  }
  return dst;
}

// ---------- Bambu: emptied slots ----------
// The printer says "this slot is empty" by leaving fields out, which a plain merge can never pick up. No official description; taken from
// the Home Assistant integration greghesp/ha-bambulab (pybambu/models.py, const.py AMSTrayStateFlags): a slot with nothing but its id is
// empty (firmware without "state"), a "state" without bit 0x01 (SPOOL) is empty, and tray_exist_bits has one bit per slot of a four slot
// AMS (bit = AMS number * 4 + slot). The bits of AMS HT and of the big AMS are not confirmed, so they are not read.
const SPOOL_BIT = 1, SLOTS_PER_AMS = 4, HEX = 16;

/** Keep only the id (and state): everything else described the spool that is gone. @param {Record<string, any>|undefined} tray */
function trayClear(tray) {
  for (const k of Object.keys(tray || {})) if (k !== 'id' && k !== 'state') delete tray[k];
}

/** Does this tray object of a message report an empty slot? @param {Record<string, any>} t @returns {boolean} */
function trayGone(t) {
  if (t.state !== undefined) return !(Number(t.state) & SPOOL_BIT);
  return Object.keys(t).every((k) => k === 'id');
}

/** AMS units of a message or of the state. @param {Record<string, any>|undefined} raw @returns {any[]} */
const amsOf = (raw) => (Array.isArray(raw?.print?.ams?.ams) ? raw.print.ams.ams : []);

/** Before merging: forget what the state knows about slots the message reports empty. @param {Record<string, any>} dst @param {Record<string, any>} src */
function forgetGone(dst, src) {
  for (const unit of amsOf(src)) {
    const known = amsOf(dst).find((u) => u?.id === unit?.id);
    for (const t of Array.isArray(unit?.tray) ? unit.tray : []) if (t && trayGone(t)) trayClear(known?.tray?.find((k) => k?.id === t.id));
  }
  // external holder: only the bare id (vt_tray, H2 vir_slot)
  for (const t of [src.print?.vt_tray, ...(src.print?.vir_slot || [])]) {
    if (!t || !Object.keys(t).every((k) => k === 'id')) continue;
    trayClear([dst.print?.vt_tray, ...(dst.print?.vir_slot || [])].find((k) => k?.id === t.id));
  }
}

/** After merging: tray_exist_bits of this message. @param {Record<string, any>} dst @param {unknown} bits hex text */
function presenceAdopt(dst, bits) {
  const mask = parseInt(String(bits ?? ''), HEX);
  // all zero is also what a printer reports while it shuts down or starts up, with spools still in: ignored (bare trays still count)
  if (!mask) return;
  for (const unit of amsOf(dst)) {
    const n = Number(unit?.id);
    if (!(n >= 0 && n < SLOTS_PER_AMS) || !Array.isArray(unit.tray) || unit.tray.length > SLOTS_PER_AMS) continue;
    for (const t of unit.tray.filter(Boolean)) trayPresence(t, (mask >>> (n * SLOTS_PER_AMS + Number(t.id))) & 1);
  }
}

/** One slot according to its bit. @param {Record<string, any>} tray @param {number} bit */
function trayPresence(tray, bit) {
  if (bit) { tray.present = true; return; }
  trayClear(tray); delete tray.state; // the state of the spool that is gone
}

/**
 * merge() for a Bambu message: additionally recognises emptied slots in every form the printer uses.
 * @param {Record<string, any>} dst previous state (gets modified)
 * @param {Record<string, any>} src message
 * @returns {Record<string, any>} dst
 */
export function mergeBambu(dst, src) {
  forgetGone(dst, src);
  merge(dst, src);
  presenceAdopt(dst, src.print?.ams?.tray_exist_bits);
  return dst;
}

/** Shown words of the printer states (`state_label`). */
export const STATE_DE = { IDLE: 'bereit', PREPARE: 'bereitet vor', RUNNING: 'druckt', PAUSE: 'pausiert', FINISH: 'fertig', FAILED: 'abgebrochen', SLICING: 'slict' };
// States in which a job is on the printer: only then a remaining time means something
const RUNNING_STATES = new Set(['PREPARE', 'SLICING', 'RUNNING', 'PAUSE']);
// States in which print_error belongs to the current print
const ERROR_STATES = new Set(['PAUSE', 'FAILED']);
/** “FF8800FF” → “#ff8800”, otherwise null. @param {string|null|undefined} c @returns {string|null} */
const trayColorHex = (c) => (/^[0-9a-f]{6,8}$/i.test(c || '') ? `#${c.slice(0, 6).toLowerCase()}` : null);
/** 32-bit number as eight-digit hex code in upper case (for HMS and error codes). @param {number} n @returns {string} */
const hex8 = (n) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');

const AMS_HT_FIRST_ID = 128;      // AMS HT report with id 128, 129 …
const EXTERNAL_FIRST_ID = 254;    // external spool(s): 254/255
const EXTERNAL_LOW_ID = 247;      // P3C/H3C report the slot being printed from as 247 … 255 (not checked on a device); AMS ids end far below
const TRAY_NOW_NONE = 255;        // older models: ams.tray_now = 255 → nothing loaded
const SNOW_NONE = 0xffff;         // H2 models: extruder.info[].snow = 0xFFFF → nothing loaded
const SLOTS_STANDARD_AMS = 4;
const SLOTS_AMS_3H = 9;
/** Plausible nozzle diameters in mm (in between, excluding the limits) – anything else is a placeholder value */
const NOZZLE_DIAMETER_MIN = 0.1, NOZZLE_DIAMETER_MAX = 2;

/**
 * Bring a slot (AMS or external) into the app's shape.
 * @param {Record<string, any>|undefined} t slot according to the printer
 * @param {number} slot slot number from 1
 * @returns {object}
 */
function trayInfo(t, slot) {
  const type = t && t.tray_type ? String(t.tray_type) : '';
  const remaining = numberOrNull(t && t.remain), remainLen = numberOrNull(t && t.remain_len);
  const uuid = t && t.tray_uuid && !/^0+$/.test(t.tray_uuid) ? t.tray_uuid : null;
  return {
    slot, empty: !type, ...(t && t.present ? { present: true } : {}), type, name: (t && (t.tray_sub_brands || t.tray_id_name)) || '', color: trayColorHex(t && t.tray_color),
    remain: remaining !== null && remaining >= 0 ? remaining : null, rfid: uuid,
    remain_len: remainLen !== null && remainLen > 0 ? remainLen : null, // Creality CFS "remain_len", only if greater than 0
    // remain_len is metres of filament left (public HelixScreen research on the CFS); passed on unchanged, not shown in the UI
    temp_min: numberOrNull(t && t.nozzle_temp_min), temp_max: numberOrNull(t && t.nozzle_temp_max),
    // active flow dynamics value (pressure advance) for this slot, as the printer reports it
    k: numberOrNull(t && t.k), n: numberOrNull(t && t.n), cali_idx: numberOrNull(t && t.cali_idx),
  };
}

/**
 * Display name of an AMS unit (“AMS A”, “AMS HT A”, “AMS 3H” …, other units “CFS 1”).
 * @param {number} id
 * @param {boolean} isHt
 * @param {number} slotCount
 * @param {string} [kind] cfs, mmu or tools
 * @returns {string}
 */
function amsUnitName(id, isHt, slotCount, kind) {
  const other = SLOT_KIND_TYPES[/** @type {keyof typeof SLOT_KIND_TYPES} */ (kind)];
  if (other) return `${other} ${id + 1}`;
  if (isHt) return `AMS HT ${amsLetter(id - (AMS_HT_FIRST_ID - 1))}`;
  if (slotCount <= SLOTS_STANDARD_AMS) return `AMS ${amsLetter(id + 1)}`;
  return slotCount >= SLOTS_AMS_3H ? 'AMS 3H' : 'AMS 3P'; // one per printer; its id (from 32 on) is no count
}

// Serial number of an AMS unit, if the printer sends it in the AMS report ("sn") – otherwise null
const AMS_SERIAL_RE = /^[0-9A-Z]{6,32}$/;
/** Serial number of an AMS from the printer's report, cleaned (empty = null). @param {unknown} value @returns {string|null} */
const amsSerial = (value) => { const serial = String(value ?? '').trim().toUpperCase(); return AMS_SERIAL_RE.test(serial) ? serial : null; };

/**
 * One AMS unit with all slots (empty slots are filled up).
 * @param {Record<string, any>} u unit according to the printer (print.ams.ams[])
 * @returns {object}
 */
function amsUnit(u) {
  const id = Number(u.id);
  const ht = id >= AMS_HT_FIRST_ID;
  const slots = Array.isArray(u.tray) ? u.tray : [];
  // Slots: AMS HT 1, AMS / AMS 2 Pro / AMS lite 4, AMS 3P (P3C) 7, AMS 3H (H3C) 9 – by the reported slot numbers.
  // The big AMS sits fixed on top of the tool changer; further AMS units (AMS 2 Pro, HT …) can be attached in addition.
  const maxId = Math.max(-1, ...slots.map((t) => Number(t.id)).filter(Number.isFinite));
  const slotCount = ht ? 1 : Math.max(SLOTS_STANDARD_AMS, maxId + 1);
  return {
    id, ht, big: slotCount > SLOTS_STANDARD_AMS, name: amsUnitName(id, ht, slotCount, u.slot_kind),
    ...(u.slot_kind ? { slot_kind: u.slot_kind } : {}),
    sn: amsSerial(u.sn),
    humidity: numberOrNull(u.humidity_raw) ?? null, humidity_level: numberOrNull(u.humidity), temp: numberOrNull(u.temp),
    // Drying (AMS 2 Pro / HT): remaining time in minutes, > 0 = heating now
    drying: (numberOrNull(u.dry_time) || 0) > 0, dry_min: numberOrNull(u.dry_time),
    trays: Array.from({ length: slotCount }, (_, i) => trayInfo(slots.find((t) => Number(t.id) === i), i + 1)),
  };
}

/**
 * External spool(s): H2 models report vir_slot (one per nozzle), older models vt_tray.
 * @param {Record<string, any>} p print part of the raw data
 * @returns {object[]}
 */
function externalSpools(p) {
  const extRaw = Array.isArray(p.vir_slot) && p.vir_slot.length ? p.vir_slot : p.vt_tray ? [p.vt_tray] : [];
  return extRaw.map((v, i) => ({ ...trayInfo(v, i + 1), id: numberOrNull(v.id) ?? EXTERNAL_FIRST_ID + i }));
}

/**
 * Location of a loaded spool from AMS number and slot.
 * @param {number} amsId AMS number (247 and up: external)
 * @param {number} slot slot from 0
 * @returns {{ ams: number, slot: number, ext: boolean }}
 */
const loadedAt = (amsId, slot) => (amsId >= EXTERNAL_LOW_ID ?{ ams: amsId, slot: 1, ext: true } : { ams: amsId, slot: slot + 1, ext: false });

/** Location of a slot reported in one number: (AMS number << 8) | slot. @param {number} v */
const loadedFrom = (v) => loadedAt(v >> 8, v & 0xff);

/** More filaments than any project has: a longer list is not read */
const MAPPING_MAX = 64;
/**
 * Slots chosen when the print was sent, by filament of the project: print.mapping holds (AMS number << 8) | slot, 0xFFFF = not used.
 * Printers with older firmware do not report it.
 * @param {Record<string, any>|undefined} p print part of the raw data
 * @returns {Array<{ ams: number, slot: number, ext: boolean }|null>} empty = not reported
 */
export function chosenTrays(p) {
  const list = Array.isArray(p?.mapping) && p.mapping.length <= MAPPING_MAX ? p.mapping : [];
  return list.map((/** @type {any} */ v) => (Number.isInteger(v) && v >= 0 && v < SNOW_NONE ? loadedFrom(v) : null));
}

/**
 * Which nozzle has which spool loaded, which nozzle is printing right now?
 * H2 models: device.extruder.info[].snow = (AMS number << 8) | slot, 0xFFFF = nothing; state >> 4 = active nozzle.
 * Older models: ams.tray_now = AMS*4 + slot (AMS HT: 128 …, external: 254/255, 255 = nothing).
 * @param {Record<string, any>} p print part of the raw data
 * @param {object[]} infos device.extruder.info (empty on older models)
 * @returns {Array<{ id: number, loaded: object|null, active: boolean }>}
 */
function nozzleLoadout(p, infos) {
  const extruder = p.device && p.device.extruder;
  const activeExt = extruder && extruder.state !== undefined && extruder.state !== null ? (Number(extruder.state) >> 4) & 0xf : null;
  const nozzles = infos.map((e) => {
    const snow = Number(e.snow);
    const has = Number.isFinite(snow) && snow >= 0 && snow !== SNOW_NONE;
    return { id: Number(e.id), loaded: has ? loadedFrom(snow) : null, active: activeExt !== null ? Number(e.id) === activeExt : infos.length === 1 };
  });
  if (nozzles.length) return nozzles;
  const trayNow = numberOrNull(p.ams && p.ams.tray_now);
  let loaded = null;
  if (trayNow !== null && trayNow !== TRAY_NOW_NONE) {
    loaded = trayNow >= AMS_HT_FIRST_ID ? loadedAt(trayNow, 0) : loadedAt(Math.floor(trayNow / SLOTS_STANDARD_AMS), trayNow % SLOTS_STANDARD_AMS);
  }
  return [{ id: 0, loaded, active: true }];
}

/**
 * AMS is attached to nozzle … (ams.info, bits 8–11), otherwise the nozzle that currently holds a spool from this AMS.
 * @param {object[]} ams processed units (get the field extruder)
 * @param {object[]} amsList units according to the printer
 * @param {object[]} nozzles
 * @returns {void}
 */
function assignAmsExtruders(ams, amsList, nozzles) {
  for (const a of ams) {
    const raw = amsList.find((u) => Number(u.id) === a.id);
    const info = raw && raw.info !== undefined ? parseInt(String(raw.info), 16) : NaN;
    a.extruder = Number.isFinite(info) ? (info >> 8) & 0xf : null;
    if (a.extruder !== null) continue;
    const nozzle = nozzles.find((z) => z.loaded && z.loaded.ams === a.id);
    if (nozzle) a.extruder = nozzle.id;
  }
}

/**
 * Temperatures: H2 models pack actual and target into one number (target << 16 | actual), older models have their own fields.
 * @param {unknown} v
 * @returns {{ cur: number, tgt: number|null }|null}
 */
function unpackTemp(v) {
  const n = numberOrNull(v);
  if (n === null) return null;
  return n > 0xffff ? { cur: n & 0xffff, tgt: n >>> 16 } : { cur: n, tgt: null };
}
/**
 * Temperature from packed value, otherwise from single fields.
 * @param {unknown} packed
 * @param {unknown} cur
 * @param {unknown} tgt
 * @returns {{ cur: number|null, tgt: number|null }|null} cur null: only the target is known
 */
function tempPair(packed, cur, tgt) {
  const unpacked = unpackTemp(packed);
  if (unpacked) return unpacked;
  const current = numberOrNull(cur);
  const target = numberOrNull(tgt);
  return current === null && target === null ? null : { cur: current, tgt: target };
}

/**
 * Add temperature, nozzle diameter and inserted hotend per nozzle (older models: single fields, only for one nozzle).
 * @param {object[]} nozzles get extended (temp, diameter, hotend)
 * @param {object[]} infos device.extruder.info
 * @param {Record<string, any>} p
 * @returns {void}
 */
function addNozzleDetails(nozzles, infos, p) {
  const single = nozzles.length === 1;
  const nozzle = p.device && p.device.nozzle;
  const hotends = usedHotends(nozzle);
  for (const z of nozzles) {
    const e = infos.find((x) => Number(x.id) === z.id);
    z.temp = tempPair(e && e.temp, single ? p.nozzle_temper : null, single ? p.nozzle_target_temper : e && e.target);
     // nozzle diameter (mm), where reported: H2D per nozzle (extruder.info[].diameter), H2C in the inserted hotend
     // (nozzle.info[], id = extruder number), older models nozzle_diameter
    const h = hotends.get(z.id);
    const diameter = numberOrNull(e && e.diameter) ?? numberOrNull(h && h.diameter) ?? (single ? numberOrNull(p.nozzle_diameter) : null);
    z.diameter = diameter && diameter > NOZZLE_DIAMETER_MIN && diameter < NOZZLE_DIAMETER_MAX ? diameter : null;
    if (nozzle) z.hotend = hotendShort(h);
  }
}

/**
 * Heaters that only the connections over HTTP report (more nozzles, heater_generic) and whether they see all nozzles
 * (lib/printers/adapters/common.js toRaw); Bambu reports its nozzles in device.extruder.
 * @param {Record<string, any>} p print part of the raw data
 * @returns {{ extra_heaters: Array<{ name: string, cur: number|null, tgt: number|null }>, heaters_partial: boolean }}
 */
function connectionHeaters(p) {
  return { extra_heaters: Array.isArray(p.extra_heaters) ? p.extra_heaters : [], heaters_partial: !!p.heaters_partial };
}

/** Messages of the printer (HMS): code as text like in the Bambu wiki (XXXX_XXXX_XXXX_XXXX). @param {Record<string, any>} p @returns {string[]} */
function hmsCodes(p) {
  return (Array.isArray(p.hms) ? p.hms : []).map((h) => {
    const attr = hex8(Number(h.attr) || 0), code = hex8(Number(h.code) || 0);
    return `${attr.slice(0, 4)}_${attr.slice(4)}_${code.slice(0, 4)}_${code.slice(4)}`;
  });
}

/**
 * Filament switch (H2 series, accessory): device.fila_switch is only there if one is connected. An H2C with a switch reported
 * at rest info 0 with output mapping out [1, 0] (diagnosis recording 2026-11-28) – so info alone is not enough: detected
 * if info ≠ 0 or the switch reports outputs (out with values ≥ 0).
 * @param {Record<string, any>} dev device part of the raw data
 * @returns {boolean|null} null = printer reports nothing about it (older models / firmware)
 */
function trackSwitch(dev) {
  const filaSwitch = dev.fila_switch && typeof dev.fila_switch === 'object' ? dev.fila_switch : null;
  if (!filaSwitch) return null;
  const outlets = Array.isArray(filaSwitch.out) && filaSwitch.out.some((x) => Number(x) >= 0);
  return Number(filaSwitch.info ?? 1) !== 0 || outlets;
}

/**
 * Error number print_error as code as on the display (XXXX_XXXX).
 * @param {unknown} value number from print_error
 * @returns {string|null} null = no error
 */
export function printErrorCode(value) {
  const n = Number(value) || 0;
  if (!n) return null;
  const hexCode = hex8(n);
  return `${hexCode.slice(0, 4)}_${hexCode.slice(4)}`;
}

// Internal job names of the calibration runs (Bambu sends them as file name): readable own label.
// Order matters – "grob/fein" before the general flow entry. Only partial word checks and linear patterns:
// "flow.*coarse" would run quadratically with long names from a faked printer.
/** Does the name contain all partial words? @param {...string} words @returns {(s: string) => boolean} */
const calibHat = (...words) => (s) => words.every((w) => s.includes(w));
/** @type {[(s: string) => boolean, string][]} */
const CALIB_TITLES = [
  [calibHat('flow', 'coarse'), 'Fluss-Kalibrierung (grob)'],
  [calibHat('flow', 'fine'), 'Fluss-Kalibrierung (fein)'],
  [calibHat('flow'), 'Fluss-Kalibrierung'],
  [(s) => /(^|_)(pa|pressure_advance|k_value)(_|$)/.test(s), 'Druckausgleich-Kalibrierung (K-Wert)'],
  [(s) => /max_?vol|volumetric|vol_speed/.test(s), 'Kalibrierung max. Volumenstrom'],
  [(s) => /temp(erature)?_tower/.test(s), 'Temperaturturm'],
  [(s) => /vfa|vibration/.test(s), 'Vibrations-Kalibrierung'],
];
/** real calibration job names are short; longer ones are not translated */
const CALIB_NAME_MAX = 200;
const PRINT_FILE_EXT_RE = /\.(gcode|3mf)$/i;
/**
 * Display name of a job: calibration runs translated, everything else unchanged.
 * Only names with "calib" count – an own file "temp_tower.3mf" stays as it is called.
 * @param {string} name file name / subtask_name
 * @returns {string}
 */
export function jobTitle(name) {
  const raw = String(name || '');
  if (raw.length > CALIB_NAME_MAX) return raw;
  const bare = raw.replace(PRINT_FILE_EXT_RE, '').toLowerCase();
  if (!bare.includes('calib')) return raw;
  const hit = CALIB_TITLES.find(([fits]) => fits(bare));
  return hit ? hit[1] : `Kalibrierung (${raw})`;
}

/** longest adopted job/file name */
const FILE_NAME_MAX = 255;
/** Running print in short form, null without a reported state. @param {Record<string, any>} p @returns {object|null} */
function printJob(p) {
  const state = p.gcode_state || null;
  if (!state) return null;
  const file = cutText(String(p.subtask_name || p.gcode_file || ''), FILE_NAME_MAX); // goes into the database, log and Telegram
  return {
    state, ...(p.state_unsure && { unsure: true }), state_label: STATE_DE[state] || state, percent: numberOrNull(p.mc_percent),
    remaining_min: RUNNING_STATES.has(state) ? numberOrNull(p.mc_remaining_time) : null, // an aborted print may still report a rest time
    file, title: jobTitle(file), layer: numberOrNull(p.layer_num), total_layers: numberOrNull(p.total_layer_num),
    nozzle_temp: numberOrNull(p.nozzle_temper), bed_temp: numberOrNull(p.bed_temper),
    // show the error number only on pause/abort – otherwise an old, already resolved value could stay
    error: ERROR_STATES.has(state) ? printErrorCode(p.print_error) : null,
  };
}

/**
 * The large AMS as the model carries it: its name, and at least its number of slots (more reported ones stay).
 * @param {Record<string, any>} a reported large unit
 * @param {{ type: string, slots: number }} large the one of the model
 * @returns {Record<string, any>}
 */
const asLargeOfModel = (a, large) => ({ ...a, name: large.type,
  trays: Array.from({ length: Math.max(large.slots, a.trays.length) }, (_, i) => a.trays[i] || trayInfo(undefined, i + 1)) });
/**
 * A model that cannot carry the large AMS (3H, 3P) shows none of it: such data belongs to another printer. A nozzle fed from it counts as empty,
 * so nothing is shown or booked from that unit. A model that carries one gets it under its own name (H3C: 3H, P3C: 3P).
 * @param {Record<string, any>[]} units reported units
 * @param {Record<string, any>[]} nozzles nozzles with `loaded` (changed in place)
 * @param {string|undefined} model unknown model = everything stays as reported
 * @returns {Record<string, any>[]}
 */
function fittingAms(units, nozzles, model) {
  const large = largeUnitOf(model);
  if (large === undefined) return units;
  if (large) return units.map((a) => (a.big ? asLargeOfModel(a, large) : a));
  const gone = new Set(units.filter((a) => a.big).map((a) => a.id));
  for (const z of nozzles) if (z.loaded && !z.loaded.ext && gone.has(z.loaded.ams)) z.loaded = null;
  return units.filter((a) => !a.big);
}

// These Bambu models have no chamber temperature sensor and report a fixed number (tester: 5 °C on a P1S). Source: feature list for the
// chamber temperature of the Home Assistant integration greghesp/ha-bambulab (pybambu/models.py), read 29.12.2026.
const NO_CHAMBER_SENSOR = new Set(['A1M', 'A1', 'A2L', 'P1P', 'P1S']);

/**
 * Convert raw printer data (merged MQTT messages) into a uniform overview.
 * @param {object} raw
 * @param {string} [model] printer model of the settings (decides whether there is a nozzle changer or a shelf with print heads)
 * @param {string} [amsModel] model that decides about the large AMS: the chosen one, not the drawing default (default: model)
 * @returns {{ nozzles: object[], bed: object|null, chamber: object|null, hms: string[], track_switch: boolean|null,
 *   print: object|null, ams: object[], ext: object[], changer: object[], heads: object[],
 *   change_running: boolean }}
 */
export function summarize(raw, model, amsModel = model) {
  const p = (raw && raw.print) || {};
  const amsList = (p.ams && Array.isArray(p.ams.ams)) ? p.ams.ams : [];
  const reported = amsList.map(amsUnit).sort((a, b) => a.id - b.id);
  const ext = externalSpools(p);
  const extruder = p.device && p.device.extruder;
  const infos = extruder && Array.isArray(extruder.info) ? extruder.info : [];
  const nozzles = nozzleLoadout(p, infos);
  const ams = fittingAms(reported, nozzles, amsModel);
  assignAmsExtruders(ams, amsList, nozzles);
  addNozzleDetails(nozzles, infos, p);
  const dev = p.device || {};
  const bed = tempPair(dev.bed && dev.bed.info && dev.bed.info.temp, p.bed_temper, p.bed_target_temper);
  const chamber = NO_CHAMBER_SENSOR.has(String(model)) ? null : tempPair(dev.ctc && dev.ctc.info && dev.ctc.info.temp, p.chamber_temper, null);
  // Nozzle changer (H2C): slots 1–6 with hotend or empty/at the head, empty for printers without a changer; heads = print heads of a tool changer (H3C, P3C)
  return { nozzles, bed, chamber, ...connectionHeaters(p), hms: hmsCodes(p), track_switch: trackSwitch(dev), print: printJob(p), ams, ext,
    changer: changerCompartments(dev.nozzle, model), heads: shelfHeads(dev.nozzle, model), change_running: changeRunning(dev.nozzle, dev.holder) };
}
