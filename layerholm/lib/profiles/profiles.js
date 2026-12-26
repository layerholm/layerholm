// Take over own filament profiles from the slicer: Bambu Studio, OrcaSlicer, PrusaSlicer/SuperSlicer and Cura.
// Reading and recognizing the format: lib/profiles/profile-reader.js (Bambu/Orca JSON, preset packages), lib/profiles/profile-prusa.js (INI),
// lib/profiles/profile-cura.js (XML). All formats end up in the same inner model (keys as in Bambu Studio, see
// lib/profiles/profile-model.js); from it come name, manufacturer, material, temperatures, flow rate, price, density and color.
// Values the profile inherits from the system profile ("inherits") are not in the file; material and manufacturer are
// then derived from the name of the base profile. The comparison is made with the Generic profile of the material from Bambu Studio
// (default) or with another own profile. The app has no Generic values of other slicers.
import fs from 'node:fs';
import { errorText, germanDecimal } from '../util/util.js';
import { fileURLToPath } from 'node:url';
import { FIELDS, SKIP, VARIANT, TABS } from '../printers/bambu-labels.js';
import { INTERNAL_FIELDS, ProfileError, SOURCES, extraFrom, materialOf, sourceFrom } from './profile-model.js';
import { profileFileRead } from './profile-reader.js';
import { profileBaseName } from './profile-name.js';
import { mustExist, mustChange } from '../http/http-error.js';
import { headerValue } from './profile-legacy.js';
import { cutText } from '../../shared/cut-text.js';

// Generic profiles from Bambu Studio ("Generic … @BBL H2C" per nozzle), created with tools/bambu-ref.mjs
let REF = { families: {} };
try {
  REF = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../printers/bambu-ref.json', import.meta.url)), 'utf8'));
} catch (e) { console.error('bambu-ref.json:', errorText(e)); }

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const DEFAULT_NOZZLE = '0.4';
const STANDARD_VARIANT = 'Direct Drive Standard'; // value of the normal nozzle for multiple values per extruder variant
const UNKNOWN_FIELD_ORDER = 1e4; // unknown fields to the end
const OTHER_TAB = 'Sonstiges';
const DEFAULT_SEARCH_LIMIT = 10;  // hits for the search when creating a spool
// Sources with the same keys as Bambu Studio: complete missing values in the data sheet from the Generic profile
const BAMBU_KEY = new Set(['bambu', 'orca']);
const BAMBU = 'bambu';
const MAX_FILE_NAME = 200;
const NO_PROFILE_TEXT = 'Keine Filamentprofile gefunden. Layerholm liest Exporte aus Bambu Studio/OrcaSlicer (Preset-Paket oder .json), '
  + 'PrusaSlicer/SuperSlicer (.ini oder Config-Bundle) oder Cura (.xml.fdm_material).';
// Data sheet of a sort: build plates with key in the profile and display name
const PLATES = [
  ['textured_plate_temp', 'Textured PEI'], ['hot_plate_temp', 'Smooth PEI / High Temp'], ['eng_plate_temp', 'Engineering'],
  ['cool_plate_temp', 'Cool Plate'], ['supertack_plate_temp', 'SuperTack'],
];
const UPSERT_PROFILE_SQL = `INSERT INTO filament_profiles (name, vendor, type, nozzle, nozzle_min, nozzle_max, bed, flow, cost, density, color, max_vol, inherits, raw,
        source, imported_at)
      VALUES (@name, @vendor, @type, @nozzle, @nozzle_min, @nozzle_max, @bed, @flow, @cost, @density, @color, @max_vol, @inherits, @raw, @source, @imported_at)
      ON CONFLICT(name) DO UPDATE SET vendor = excluded.vendor, type = excluded.type, nozzle = excluded.nozzle, nozzle_min = excluded.nozzle_min,
        nozzle_max = excluded.nozzle_max, bed = excluded.bed, flow = excluded.flow, cost = excluded.cost, density = excluded.density,
        color = excluded.color, max_vol = excluded.max_vol, inherits = excluded.inherits, raw = excluded.raw, source = excluded.source,
        imported_at = excluded.imported_at`;
const LIST_PROFILES_SQL = `SELECT name, vendor, type, nozzle, nozzle_min, nozzle_max, bed, flow, cost, density, color, max_vol, inherits, source, imported_at
  FROM filament_profiles ORDER BY sortkey(vendor), sortkey(name)`;

/** @typedef {Record<string, any>} ProfileJson inner model: profile with keys as in Bambu Studio (values often as a list per extruder variant) */
/** @typedef {{ variant: string|null, mine: unknown, std: unknown }} FieldValuePair own value and default value */
/** @typedef {{ key: string, tab: string, group: string, label: string, unit: string, kind: string, vals: FieldValuePair[], extra?: boolean }} DiffRow */

/** First value (Bambu stores many values as a list). @param {unknown} v @returns {unknown} */
const first = (v) => (Array.isArray(v) ? v[0] : v);

/** First value as a number, otherwise null. @param {unknown} v @returns {number|null} */
const firstNumber = (v) => { const n = parseFloat(String(first(v))); return Number.isFinite(n) ? n : null; };

/** First value as trimmed text ('' for a missing value). @param {unknown} v @returns {string} */
const firstText = (v) => { const s = first(v); return s === undefined || s === null ? '' : String(s).trim(); };
/** longest profile name (slicer names are short; longer ones are not taken over, otherwise megabytes would sit in list and log) */
const PROFILE_NAME_MAX = 200;

/** Source of a profile ('bambu', 'orca', 'prusa', 'superslicer', 'cura'). @param {ProfileJson|null|undefined} j @returns {string} */
const sourceOf = (j) => (j && SOURCES[sourceFrom(j)] ? sourceFrom(j) : BAMBU);

/**
 * Manufacturer from the name of the base profile ("Bambu PLA Basic @BBL X1C" → "Bambu"); not for templates ("fdm_filament_pla", "*PLA*").
 * @param {string} inherits
 * @returns {string}
 */
const vendorFromInherits = (inherits) => (inherits && !/^(fdm_|\*)/i.test(inherits) ? inherits.split(/[\s;]+/)[0] : '');

/** Make numbers comparable ('220' = '220.0'), text stays text. @param {unknown} v @returns {string} */
const comparable = (v) => { const s = String(v ?? '').trim(); const n = Number(s); return s !== '' && Number.isFinite(n) ? String(n) : s; };


// Sort name without printer/nozzle: one version for server and browser (lib/profiles/profile-name.js)
const baseNameOf = profileBaseName;

/**
 * Returns field keys in the order of Bambu Studio.
 * @returns {string[]} field keys in the order of Bambu Studio
 */
const fieldOrder = () => [...FIELDS.keys()];

/**
 * Sort rows in the order of the fields from Bambu Studio (sorts the list itself).
 * @template {{ key: string }} T
 * @param {T[]} rows
 * @returns {T[]}
 */
const sortByFieldOrder = (rows) => {
  const order = fieldOrder();
  return rows.sort((a, b) => (order.indexOf(a.key) + 1 || UNKNOWN_FIELD_ORDER) - (order.indexOf(b.key) + 1 || UNKNOWN_FIELD_ORDER));
};
/** Stored profile file of a record. @param {{ raw?: string|null }|null|undefined} p @returns {ProfileJson|null} */
const rawOf = (p) => { try { return p && p.raw ? JSON.parse(p.raw) : null; } catch { return null; } }; // broken profile file = like none

/** Does the JSON look like a filament profile? (Bambu Studio also exports printer and process profiles) @param {ProfileJson} j @returns {boolean} */
function looksLikeFilament(j) {
  if (j.type && j.type !== 'filament') return false;
  return ['filament_type', 'filament_vendor', 'nozzle_temperature', 'filament_flow_ratio', 'filament_settings_id'].some((k) => k in j)
    || /@|filament/i.test(String(j.inherits || ''));
}

/**
 * Profile JSON → record for the table.
 * @param {unknown} raw
 * @returns {Record<string, string|number|null>|null} null if it is not a filament profile
 */
function parseProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const j = /** @type {ProfileJson} */ (raw);
  const name = firstText(j.name);
  if (!name || !looksLikeFilament(j)) return null;
  const inherits = firstText(j.inherits);
  const vendor = firstText(j.filament_vendor) || vendorFromInherits(inherits) || null;
  const type = firstText(j.filament_type) || materialOf(inherits) || materialOf(name);
  const color = firstText(j.default_filament_colour) || firstText(j.filament_colour);
  return {
    name, vendor: vendor === 'Generic' ? null : vendor, type: type || null,
    nozzle: firstNumber(j.nozzle_temperature), nozzle_min: firstNumber(j.nozzle_temperature_range_low), nozzle_max: firstNumber(j.nozzle_temperature_range_high),
    bed: firstNumber(j.hot_plate_temp) ?? firstNumber(j.textured_plate_temp) ?? firstNumber(j.cool_plate_temp),
    flow: firstNumber(j.filament_flow_ratio), cost: firstNumber(j.filament_cost), density: firstNumber(j.filament_density),
    color: /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7).toLowerCase() : null,
    max_vol: firstNumber(j.filament_max_volumetric_speed), inherits: inherits || null, raw: JSON.stringify(j), source: sourceOf(j),
  };
}

// ---------- Comparison with the Generic profile from Bambu Studio or an own profile ----------
/**
 * Nozzle from the printer of the profile ("Bambu Lab H2C 0.4 nozzle") or from the name.
 * @param {ProfileJson} j
 * @returns {string} e.g. "0.4"
 */
const nozzleOf = (j) => {
  const match = `${[].concat(j.compatible_printers || []).join(' ')} ${j.name || ''}`.match(/(\d\.\d)\s*nozzle/i);
  if (match) return match[1];
  // PrusaSlicer: "nozzle_diameter[0]==0.6" in the condition for matching printers
  const condition = firstText(j.compatible_printers_condition).match(/nozzle_diameter\[\d\]\s*==\s*(\d(?:\.\d+)?)/);
  return condition ? String(Number(condition[1])) : DEFAULT_NOZZLE;
};
/**
 * Nozzles for which a profile has values: its nozzle, plus "… HF" if it contains a high-flow variant or knows no
 * variants at all (profiles of other slicers do not distinguish this).
 * @param {ProfileJson} j
 * @returns {string[]} e.g. ['0.4', '0.4 HF']
 */
export function nozzlesFrom(j) {
  const n = nozzleOf(j);
  const vars = [].concat(j.filament_extruder_variant || []).map(String);
  return !vars.length || vars.some((v) => /high flow/i.test(v)) ? [n, `${n} HF`] : [n];
}
/**
 * Matching Generic profile from Bambu Studio: type from the profile, special cases by name (Silk, High Speed, HF, TPU for AMS).
 * @param {ProfileJson} j
 * @returns {string|null} Name in bambu-ref.json
 */
function familyOf(j) {
  const type = firstText(j.filament_type).toUpperCase() || materialOf(firstText(j.inherits)) || materialOf(j.name) || '';
  const name = String(j.name || '');
  /**
   * Family, if it exists in bambu-ref.json.
   * @param {string} family Name
   * @returns {string|null}
   */
  const has = (family) => (REF.families[family] ? family : null);
  if (type === 'PLA' && /silk|seide/i.test(name)) return has('Generic PLA Silk') || has('Generic PLA');
  if (type === 'PLA' && /\bHS\b|high.?speed/i.test(name)) return has('Generic PLA High Speed') || has('Generic PLA');
  if (type === 'PETG' && /\bHF\b/i.test(name)) return has('Generic PETG HF') || has('Generic PETG');
  if (type === 'TPU' && /ams/i.test(name)) return has('Generic TPU for AMS') || has('Generic TPU');
  return has(`Generic ${type}`) || has(`Generic ${type.replace(/[-+ ].*$/, '')}`) || null;
}
/**
 * Values of the Generic profile for a nozzle (base values + deviations of the nozzle).
 * @param {string} family
 * @param {string} nozzle nozzle
 * @returns {{ name: string, exact: boolean, values: ProfileJson }|null}
 */
function refValues(family, nozzle) {
  const familyRef = REF.families[family];
  if (!familyRef) return null;
  const nozzleRef = familyRef.nozzles[nozzle] || familyRef.nozzles[DEFAULT_NOZZLE];
  return {
    name: nozzleRef ? nozzleRef.name : familyRef.base, exact: nozzleRef ? nozzleRef.exact : false,
    values: { ...familyRef.values, ...(nozzleRef ? nozzleRef.diff : {}) },
  };
}
/**
 * Extruder variants of the own profile and of the comparison profile (for multiple values per variant).
 * @param {ProfileJson} j
 * @param {ProfileJson} standardValues
 * @returns {{ myVar: string[], stdVar: string[] }}
 */
function variantsOf(j, standardValues) {
  return {
    myVar: [].concat(j.filament_extruder_variant || standardValues.filament_extruder_variant || []),
    stdVar: [].concat(standardValues.filament_extruder_variant || []),
  };
}

/**
 * Values of a field in pairs (own ↔ comparison profile); per extruder variant only if the list is exactly as long,
 * otherwise simply value 1, 2, …
 * @param {unknown} mineRaw
 * @param {unknown} stdRaw
 * @param {{ myVar: string[], stdVar: string[] }} variants
 * @returns {FieldValuePair[]}
 */
function pairFieldValues(mineRaw, stdRaw, { myVar, stdVar }) {
  const mine = [].concat(mineRaw), std = [].concat(stdRaw);
  const perVar = mine.length > 1 && mine.length === myVar.length;
  return mine.map((m, i) => {
    const variantName = perVar ? myVar[i] : null;
    let stdIndex = variantName ? stdVar.indexOf(variantName) : i;
    if (stdIndex < 0 || stdIndex >= std.length) stdIndex = std.length === 1 ? 0 : Math.min(i, std.length - 1);
    return { variant: variantName ? (VARIANT[variantName] || variantName) : mine.length > 1 ? `Wert ${i + 1}` : null, mine: m, std: std[stdIndex] };
  });
}
/**
 * Row for a changed field.
 * @param {string} key
 * @param {FieldValuePair[]} vals
 * @returns {DiffRow|null} null if it equals the comparison profile
 */
function diffRow(key, vals) {
  const changed = vals.filter((v) => comparable(v.mine) !== comparable(v.std));
  if (!changed.length) return null;
  const field = FIELDS.get(key) || { tab: OTHER_TAB, group: 'Weitere Werte', label: key, unit: '', kind: 'num' };
  // all variants changed the same → one row without a variant
  const same = changed.length === vals.length
    && vals.every((v) => comparable(v.mine) === comparable(vals[0].mine) && comparable(v.std) === comparable(vals[0].std));
  return { key, ...field, vals: same ? [{ ...vals[0], variant: null }] : changed };
}
/**
 * Differences per field; multiple values (per extruder variant) are assigned via the name of the variant.
 * @param {ProfileJson} j
 * @returns {{ family: string|null, nozzle: string, base: string|null, exact?: boolean, rows: DiffRow[] }}
 */
function diffOf(j) {
  const family = familyOf(j), nozzle = nozzleOf(j);
  const ref = family ? refValues(family, nozzle) : null;
  if (!ref) return { family: null, nozzle, base: null, rows: extraRows(j, {}) };
  const standardValues = ref.values;
  const variants = variantsOf(j, standardValues);
  const rows = [];
  for (const [k, mineRaw] of Object.entries(j)) {
    if (SKIP.has(k) || !(k in standardValues)) continue;
    const row = diffRow(k, pairFieldValues(mineRaw, standardValues[k], variants));
    if (row) rows.push(row);
  }
  sortByFieldOrder(rows);
  return { family, nozzle, base: ref.name, exact: ref.exact, rows: rows.concat(extraRows(j, standardValues)) };
}

/**
 * Row for a value without a comparison value: known fields in their tab, otherwise "Sonstiges".
 * @param {string} key key
 * @param {unknown} value value
 * @param {string} group group for unknown fields
 * @returns {DiffRow}
 */
function extraRow(key, value, group) {
  const text = [].concat(value ?? '').join(' / ');
  const kind = text !== '' && Number.isFinite(Number(text)) ? 'num' : 'text';
  const field = FIELDS.get(key) || { tab: OTHER_TAB, group, label: key, unit: '', kind };
  return { key, ...field, extra: true, vals: [{ variant: null, mine: text, std: null }] };
}

/**
 * Values from OrcaSlicer, PrusaSlicer or Cura that do not exist in the Generic profile; they are only shown, not counted.
 * @param {ProfileJson} j
 * @param {ProfileJson} standardValues values of the default profile
 * @returns {DiffRow[]}
 */
function extraRows(j, standardValues) {
  const source = sourceOf(j);
  if (source === BAMBU) return [];
  const group = `Weitere Werte aus ${SOURCES[source]}`;
  const own = Object.entries(j).filter(([k]) => !SKIP.has(k) && !INTERNAL_FIELDS.has(k) && !(k in standardValues));
  const extraPart = extraFrom(j);
  const extra = extraPart && typeof extraPart === 'object' ? Object.entries(extraPart) : [];
  return own.concat(extra).map(([k, v]) => extraRow(k, v, group));
}

/** Number of changes against the comparison profile (without values that do not exist there). @param {DiffRow[]} rows @returns {number} */
const changeCount = (rows) => rows.filter((r) => !r.extra).length;

/**
 * Comparable values of a profile: without administration fields, values without a Bambu counterpart (extraFrom) included.
 * @param {ProfileJson} j
 * @returns {ProfileJson}
 */
function ownValues(j) {
  const out = {};
  const extraPart = extraFrom(j);
  const extra = extraPart && typeof extraPart === 'object' ? extraPart : {};
  for (const [k, v] of Object.entries({ ...extra, ...j })) if (!SKIP.has(k) && !INTERNAL_FIELDS.has(k)) out[k] = v;
  return out;
}
/**
 * Effective values: in Bambu Studio/OrcaSlicer an own profile inherits everything that is not in it from the Generic profile.
 * @param {ProfileJson} j
 * @returns {ProfileJson}
 */
function effectiveValues(j) {
  const family = BAMBU_KEY.has(sourceOf(j)) ? familyOf(j) : null;
  const ref = family ? refValues(family, nozzleOf(j)) : null;
  return { ...(ref ? ref.values : {}), ...ownValues(j) };
}
/**
 * Differences to another own profile. The values compared are those that one of the two sets itself; what the
 * comparison profile lacks appears as a row without a comparison value (extra) and does not count.
 * @param {ProfileJson} j own profile
 * @param {ProfileJson} other comparison profile
 * @returns {{ family: string|null, nozzle: string, base: string, exact: boolean, rows: DiffRow[] }}
 */
function diffToProfile(j, other) {
  const mine = effectiveValues(j), theirs = effectiveValues(other);
  const variants = variantsOf(mine, theirs);
  const group = `Weitere Werte aus ${SOURCES[sourceOf(j)]}`;
  const rows = [], extra = [];
  for (const k of new Set([...Object.keys(ownValues(j)), ...Object.keys(ownValues(other))])) {
    if (!(k in mine)) continue;
    if (!(k in theirs)) { extra.push(extraRow(k, mine[k], group)); continue; }
    const row = diffRow(k, pairFieldValues(mine[k], theirs[k], variants));
    if (row) rows.push(row);
  }
  sortByFieldOrder(rows);
  return { family: familyOf(j), nozzle: nozzleOf(j), base: String(other.name || ''), exact: true, rows: rows.concat(extra) };
}

/**
 * Value of the normal nozzle ("Direct Drive Standard"), for multiple values per extruder variant.
 * @param {unknown} arr value or list per variant
 * @param {string[]} vars variants
 * @param {string} [want]
 * @returns {unknown}
 */
function valueAt(arr, vars, want = STANDARD_VARIANT) {
  const a = [].concat(arr ?? []);
  if (!a.length) return null;
  const i = a.length > 1 && a.length === vars.length ? vars.indexOf(want) : 0;
  return a[i < 0 ? 0 : i];
}

/**
 * @typedef {object} SheetBuilder
 * @property {(k: string) => { v: unknown, std: unknown, changed: boolean }} get value (own, otherwise default)
 * @property {(label: string, unit: string, ks: string|string[], sep?: string) => void} add add a row
 * @property {Array<{ label: string, val: string, std: string, changed: boolean }>} rows
 */

/**
 * Collect data sheet rows: several keys in one row ("1st layer / afterwards"), equal values only once.
 * @param {ProfileJson} j own profile
 * @param {ProfileJson} standardValues values of the default profile
 * @returns {SheetBuilder}
 */
function createSheetBuilder(j, standardValues) {
  const { myVar, stdVar } = variantsOf(j, standardValues);
  /**
   * Value of a field: own, otherwise default; changed if both exist and differ.
   * @param {string} k field key
   * @returns {{ v: unknown, std: unknown, changed: boolean }}
   */
  const get = (k) => {
    const mine = valueAt(j[k], myVar), std = valueAt(standardValues[k], stdVar);
    return { v: mine ?? std, std, changed: mine != null && std != null && comparable(mine) !== comparable(std) };
  };
  const rows = [];
  /**
   * Add a row (empty fields are skipped).
   * @param {string} label display name
   * @param {string} unit unit
   * @param {string|string[]} keys field keys
   * @param {string} [sep] separator between the values
   * @returns {void}
   */
  const add = (label, unit, keys, sep = ' / ') => {
    const fields = [].concat(keys).map(get);
    if (fields.every((x) => x.v == null || x.v === '')) return;
    /**
     * Join values, leave out duplicates.
     * @param {unknown[]} xs values
     * @returns {string}
     */
    const joinValues = (xs) => xs.map((x) => germanDecimal(x)).filter((x, i, a) => a.indexOf(x) === i).join(sep);
    /**
     * Returns the value with its unit.
     * @param {string} t value
     * @returns {string} value with unit
     */
    const withUnit = (t) => `${t}${unit ? ` ${unit}` : ''}`;
    const val = joinValues(fields.map((x) => x.v)), std = joinValues(fields.map((x) => x.std));
    rows.push({ label, val: withUnit(val), std: std && std !== val ? withUnit(std) : '', changed: fields.some((x) => x.changed) });
  };
  return { get, add, rows };
}

/**
 * Bed temperatures per build plate; 0 °C means: plate not suitable for this filament.
 * @param {SheetBuilder} builder
 * @returns {Array<{ name: string, ok: boolean, temp?: number, first?: number }>}
 */
function addPlateRows({ get, add }) {
  const plates = [];
  for (const [k, name] of PLATES) {
    const firstLayer = get(`${k}_initial_layer`), other = get(k);
    if (other.v == null) continue;
    if (Number(other.v) === 0) { plates.push({ name, ok: false }); continue; }
    add(`Bett ${name}`, '°C', [`${k}_initial_layer`, k]);
    plates.push({ name, ok: true, temp: Number(other.v), first: Number(firstLayer.v ?? other.v) });
  }
  return plates;
}

/**
 * Suggestions for the empty fields in the data sheet of the sort.
 * @param {SheetBuilder['get']} get
 * @param {Array<{ name: string, ok: boolean, temp?: number }>} plates
 * @returns {{ nozzle_temp: string, bed_temp: string, plate: string, flow_ratio: string, k_value: string }}
 */
function sheetFill(get, plates) {
  const pressureAdvance = String(get('enable_pressure_advance').v) === '1' ? get('pressure_advance').v : null;
  const okPlates = plates.filter((p) => p.ok);
  const badPlates = plates.filter((p) => !p.ok);
  const nozzleTemp = get('nozzle_temperature').v, firstLayerNozzleTemp = get('nozzle_temperature_initial_layer').v;
  const flow = get('filament_flow_ratio').v;
  const firstLayerPart = firstLayerNozzleTemp != null && comparable(firstLayerNozzleTemp) !== comparable(nozzleTemp) ? `${firstLayerNozzleTemp} / ` : '';
  return {
    nozzle_temp: nozzleTemp != null ? `${firstLayerPart}${nozzleTemp} °C` : '',
    bed_temp: okPlates.length ? [...new Set(okPlates.map((p) => p.temp))].map((t) => `${t} °C`).join(' / ') : '',
    plate: okPlates.map((p) => p.name).join(', ') + (badPlates.length ? ` (nicht: ${badPlates.map((p) => p.name).join(', ')})` : ''),
    flow_ratio: flow != null ? germanDecimal(flow) : '',
    k_value: pressureAdvance != null ? germanDecimal(pressureAdvance) : '',
  };
}

/**
 * Data sheet of a sort: the most important print values per nozzle (own value, otherwise default), compact to read.
 * @param {ProfileJson} j
 * @returns {{ nozzle: string, base: string|null, source: string, source_label: string, rows: SheetBuilder['rows'], fill: object }}
 */
function sheetOf(j) {
  const family = familyOf(j), nozzle = nozzleOf(j), source = sourceOf(j);
  // Profiles from PrusaSlicer/Cura have other base values; show only the own values there
  const ref = family && BAMBU_KEY.has(source) ? refValues(family, nozzle) : null;
  const builder = createSheetBuilder(j, ref ? ref.values : {});
  const { get, add, rows } = builder;
  add('Düse · 1. Schicht / danach', '°C', ['nozzle_temperature_initial_layer', 'nozzle_temperature']);
  add('Düse empfohlen', '°C', ['nozzle_temperature_range_low', 'nozzle_temperature_range_high'], '–');
  const plates = BAMBU_KEY.has(source) ? addPlateRows(builder) : addBedRow(builder);
  add('Flussverhältnis', '', 'filament_flow_ratio');
  if (String(get('enable_pressure_advance').v) === '1') add('Pressure Advance (K)', '', 'pressure_advance');
  add('Max. Volumengeschwindigkeit', 'mm³/s', 'filament_max_volumetric_speed');
  add('Kammer', '°C', 'chamber_temperatures');
  add('Lüfter min / max', '%', ['fan_min_speed', 'fan_max_speed']);
  add('Keine Kühlung erste', 'Schichten', 'close_fan_the_first_x_layers');
  add('AMS-Trocknung', '°C', 'filament_dev_ams_drying_temperature');
  return { nozzle, base: ref ? ref.name : null, source, source_label: SOURCES[source], rows, fill: sheetFill(get, plates) };
}

/**
 * One bed row for slicers without build plate values (PrusaSlicer, Cura: one value for the bed).
 * @param {SheetBuilder} builder
 * @returns {Array<{ name: string, ok: boolean, temp?: number }>} one "plate" without a name for the suggestions
 */
function addBedRow({ get, add }) {
  const bed = get('hot_plate_temp');
  if (bed.v == null) return [];
  add('Bett · 1. Schicht / danach', '°C', ['hot_plate_temp_initial_layer', 'hot_plate_temp']);
  return [{ name: '', ok: true, temp: Number(bed.v) }];
}

/**
 * Filament profiles from an uploaded file (format recognized from the content), already as records for the table.
 * @param {Buffer} buf Dateiinhalt
 * @param {string} fileName name of the file (for single PrusaSlicer .ini)
 * @returns {{ found: Array<Record<string, string|number|null>>, reasons: string[] }} profiles and reasons for unreadable parts
 * @throws {ProfileError} on a broken package or too many profiles
 */
function profilesOfFile(buf, fileName) {
  const { profile, reasons } = profileFileRead(buf, fileName);
  return { found: profile.map((x) => parseProfile(x)).filter(Boolean), reasons };
}

/**
 * File name from the header "X-File-Name" (set by the browser with encodeURIComponent; the old header name is read too), shortened.
 * @param {{ headers?: Record<string, string|string[]|undefined> }} req
 * @returns {string}
 */
function fileNameOf(req) {
  const raw = headerValue(req, 'x-file-name');
  try { return cutText(decodeURIComponent(raw), MAX_FILE_NAME); } catch { return ''; } // broken encoding = no name
}

/** Delete the filament profile with this name. @param {import('../core/types.js').Db} db @param {string} name @returns {void} @throws 404 if unknown */
const profileDelete = (db, name) => mustChange(db.prepare('DELETE FROM filament_profiles WHERE name = ?').run(name), 'Profil nicht gefunden');

/**
 * Own filament profiles (import from Bambu Studio, OrcaSlicer, PrusaSlicer/SuperSlicer, Cura; comparison with the Generic profile or an
 * other own profile, data sheet, search).
 * @param {{ db: import('../core/types.js').Db, HttpError: import('../core/types.js').HttpErrorClass,
 *   send: (res: object, status: number, body: any) => void }} deps
 * @returns {{ handle: Function, search: Function }}
 */
export function createProfiles({ db, HttpError, send }) {
  db.exec(`CREATE TABLE IF NOT EXISTS filament_profiles (
    name TEXT PRIMARY KEY, vendor TEXT, type TEXT, nozzle REAL, nozzle_min REAL, nozzle_max REAL, bed REAL,
    flow REAL, cost REAL, density REAL, color TEXT, max_vol REAL, inherits TEXT, imported_at TEXT NOT NULL)`);
  // complete profile file, for the comparison
  if (!db.prepare('PRAGMA table_info(filament_profiles)').all().some((c) => c.name === 'raw')) db.exec('ALTER TABLE filament_profiles ADD COLUMN raw TEXT');
  // slicer the profile comes from (empty = Bambu Studio, older entries)
  if (!db.prepare('PRAGMA table_info(filament_profiles)').all().some((c) => c.name === 'source')) db.exec('ALTER TABLE filament_profiles ADD COLUMN source TEXT');

  /**
   * Stored profile including its profile file.
   * @param {string} name profile name
   * @param {boolean} [asReference] true = as comparison profile (different error message)
   * @returns {{ profile: Record<string, any>, j: ProfileJson }}
   */
  function loadProfile(name, asReference = false) {
    const profile = db.prepare('SELECT * FROM filament_profiles WHERE name = ?').get(name);
    if (!profile) throw new HttpError(404, asReference ? 'Vergleichsprofil nicht gefunden' : 'Profil nicht gefunden');
    const j = rawOf(profile);
    const which = asReference ? 'das Vergleichsprofil' : 'dieses Profil';
    if (!j) throw new HttpError(422, `Für ${which} fehlt die Profildatei. Lade den Export aus dem Slicer noch einmal hoch.`);
    return { profile, j };
  }
  /**
   * Differences of a stored profile to the Generic profile from Bambu Studio or to another own profile.
   * @param {string} name profile name
   * @param {string} [vsName] own comparison profile (empty = Generic profile)
   * @returns {Record<string, any>} profile, tabs, comparison profile (compared) and differences
   */
  function diffByName(name, vsName = '') {
    const { profile, j } = loadProfile(name);
    const other = vsName ? loadProfile(vsName, true) : null;
    const diff = other ? diffToProfile(j, other.j) : diffOf(j);
    const compared = other
      ? { kind: 'profile', name: other.profile.name, source_label: SOURCES[sourceOf(other.j)] }
      : { kind: 'generic', name: diff.base, source_label: SOURCES[BAMBU] };
    return { name: profile.name, vendor: profile.vendor, type: profile.type, color: profile.color, tabs: TABS.map((t) => t[0]).concat(OTHER_TAB),
      source_label: SOURCES[sourceOf(j)], changes: changeCount(diff.rows), ...diff, compared };
  }
  /**
   * Comparison of all own profiles of a material at one nozzle: what deviates from the Generic profile, and how did the others set it?
   * @param {string} family default profile family
   * @param {string} nozzle nozzle
   * @returns {Record<string, any>} columns (profiles) and rows (fields)
   */
  function compare(family, nozzle) {
    const ref = mustExist(refValues(family, nozzle), 'Kein Generic-Profil für dieses Material');
    const profiles = db.prepare('SELECT * FROM filament_profiles WHERE raw IS NOT NULL ORDER BY sortkey(vendor), sortkey(name)').all()
      .map((p) => ({ p, j: rawOf(p) })).filter(({ j }) => j && familyOf(j) === family && nozzleOf(j) === nozzle);
    const cols = profiles.map(({ p, j }) => ({ name: p.name, short: baseNameOf(p.name), color: p.color, diff: diffOf(j) }));
    const keys = new Map();
    for (const r of cols.flatMap((c) => c.diff.rows)) if (!r.extra && !keys.has(r.key)) keys.set(r.key, r);
    const rows = sortByFieldOrder([...keys.values()]).map((r) => ({
      key: r.key, tab: r.tab, group: r.group, label: r.label, unit: r.unit, kind: r.kind,
      std: [].concat(ref.values[r.key])[0],
      cells: cols.map((c) => { const d = c.diff.rows.find((x) => x.key === r.key); return d ? d.vals : null; }),
    }));
    return { family, nozzle, base: ref.name, cols: cols.map(({ name, short, color }) => ({ name, short, color })), rows };
  }
  /**
   * Sort data sheets for all nozzles (profiles with the same name before the "@").
   * @param {unknown} base Sortenname
   * @returns {{ nozzles: object[] }} one data sheet per nozzle
   */
  function sheet(base) {
    const baseName = String(base || '').trim().toLowerCase();
    if (!baseName) return { nozzles: [] };
    const nozzles = db.prepare('SELECT name, raw FROM filament_profiles WHERE raw IS NOT NULL').all()
      .filter((p) => baseNameOf(p.name).toLowerCase() === baseName)
      .map((p) => ({ name: p.name, ...sheetOf(rawOf(p) || {}) }))
      .sort((x, y) => String(x.nozzle).localeCompare(String(y.nozzle)));
    return { nozzles };
  }
  /**
   * Overview: which materials/nozzles exist among the own profiles, and how many values deviate?
   * @returns {object[]} one entry per profile: family, nozzle and number of changes
   */
  function overview() {
    return db.prepare('SELECT name, vendor, type, color, raw FROM filament_profiles ORDER BY sortkey(vendor), sortkey(name)').all().map((p) => {
      const j = rawOf(p);
      const base = { name: p.name, vendor: p.vendor, type: p.type, color: p.color };
      if (!j) return { ...base, family: null, nozzle: null, changes: null, source_label: SOURCES[BAMBU] };
      const diff = diffOf(j);
      return { ...base, family: diff.family, nozzle: diff.nozzle, changes: changeCount(diff.rows), source_label: SOURCES[sourceOf(j)] };
    });
  }

  /**
   * Which nozzles do the imported profiles cover, compared with the installed hotends? For the hint "profile missing" in the stock.
   * @returns {{ nozzles: string[], bases: Record<string, string[]> }} 'duesen' of the installed hotends (e.g. '0.4', '0.4 HF');
   *   bases: profile name lowercase without "@…" → nozzles for which there are values
   */
  function coverage() {
    const nozzles = [...new Set(db.prepare("SELECT size, flow FROM hotends WHERE status = 'installed' AND size > 0").all()
      .map((h) => `${Number(h.size).toFixed(1)}${/high/i.test(String(h.flow || '')) ? ' HF' : ''}`))].sort();
    // without a prototype: a profile "constructor" or "__proto__" would otherwise hit Object properties (test run 6, A2-12: then 500)
    /** @type {Record<string, string[]>} */
    const bases = Object.create(null);
    for (const p of db.prepare('SELECT name, raw FROM filament_profiles').all()) {
      const j = rawOf(p);
      if (j) (bases[baseNameOf(p.name).toLowerCase()] ||= []).push(...nozzlesFrom(j));
    }
    return { nozzles: nozzles, bases: bases };
  }

  /**
   * Read an uploaded file (size limited).
   * @param {AsyncIterable<Buffer>} req request
   * @param {number} [max] maximum size in bytes
   * @returns {Promise<Buffer>} content
   */
  async function readRaw(req, max = MAX_UPLOAD_BYTES) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > max) throw new HttpError(413, 'Datei zu groß (höchstens 20 MB)');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  /**
   * Take over profiles from a file (format recognized from the content); profiles with the same name are replaced.
   * @param {Buffer} buf Dateiinhalt
   * @param {string} [fileName] name of the file
   * @returns {{ imported: number, names: any[] }} count and names
   */
  function importBuffer(buf, fileName = '') {
    let result;
    try { result = profilesOfFile(buf, fileName); } catch (e) {
      if (e instanceof ProfileError) throw new HttpError(422, e.message);
      throw e;
    }
    const { reasons } = result;
    // all formats (Bambu/Orca, PrusaSlicer, Cura): do not take over overly long names
    const found = result.found.filter((p) => String(p.name || '').length <= PROFILE_NAME_MAX);
    if (found.length < result.found.length) reasons.unshift(`Profilname länger als ${PROFILE_NAME_MAX} Zeichen`);
    if (!found.length) throw new HttpError(422, reasons.length ? `Keine Filamentprofile gefunden: ${reasons[0]}` : NO_PROFILE_TEXT);
    const upsert = db.prepare(UPSERT_PROFILE_SQL);
    const now = new Date().toISOString();
    for (const p of found) upsert.run({ ...p, imported_at: now });
    return { imported: found.length, names: found.map((p) => p.name) };
  }

  /** All profiles (without profile file), with the display name of the source. @returns {any[]} profiles */
  const list = () => db.prepare(LIST_PROFILES_SQL).all().map((p) => ({ ...p, source: p.source || BAMBU, source_label: SOURCES[p.source] || SOURCES[BAMBU] }));
  /**
   * For the search when creating a spool (same format as the free database, with own: true).
   * @param {unknown} q search text
   * @param {number} [limit] at most this many hits
   * @returns {object[]} hits
   */
  function search(q, limit = DEFAULT_SEARCH_LIMIT) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return list().filter((p) => words.every((w) => `${p.vendor || ''} ${p.type || ''} ${p.name}`.toLowerCase().includes(w))).slice(0, limit)
      .map((p) => ({ own: true, m: p.vendor || '', n: p.name, mat: p.type || '', hex: p.color, w: null, sw: null,
        et: p.nozzle_min != null && p.nozzle_max != null ? [p.nozzle_min, p.nozzle_max] : p.nozzle != null ? [p.nozzle, p.nozzle] : null,
        bt: p.bed != null ? [p.bed, p.bed] : null, flow: p.flow, cost: p.cost }));
  }

  /**
   * Routes under /api/profiles, deliberately one list that is read from top to bottom.
   * @param {any} req request
   * @param {any} res response
   * @param {string[]} parts path parts after /api/
   * @returns {Promise<boolean>} true = handled
   */
  async function handle(req, res, parts) {
    const [route, action] = parts;
    if (route !== 'profiles') return false;
    const method = req.method;
    if (!action && method === 'GET') return send(res, 200, list()), true;
    const url = new URL(req.url, 'http://x');
    if (action === 'overview' && method === 'GET') {
      const ref = { printer: REF.printer || null, created: REF.created || null, families: Object.keys(REF.families) };
      return send(res, 200, { ref, items: overview() }), true;
    }
    if (action === 'coverage' && method === 'GET') return send(res, 200, coverage()), true;
    if (action === 'diff' && method === 'GET') {
      return send(res, 200, diffByName(String(url.searchParams.get('name') || ''), String(url.searchParams.get('vs') || ''))), true;
    }
    if (action === 'sheet' && method === 'GET') return send(res, 200, sheet(url.searchParams.get('base'))), true;
    if (action === 'compare' && method === 'GET') {
      const family = String(url.searchParams.get('family') || ''), nozzle = String(url.searchParams.get('nozzle') || DEFAULT_NOZZLE);
      return send(res, 200, compare(family, nozzle)), true;
    }
    if (action === 'import' && method === 'POST') return send(res, 200, importBuffer(await readRaw(req), fileNameOf(req))), true;
    if (action && method === 'DELETE') { profileDelete(db, decodeURIComponent(action)); return send(res, 200, list()), true; }
    return false;
  }
  return { handle, search };
}
