// Map filament profiles from PrusaSlicer and SuperSlicer (INI) onto the inner model.
// Two forms: a single filament .ini (user folder, without sections, or 'Datei › Export › Konfiguration exportieren'
// with all settings) and config bundle (sections [filament:Name]). In a bundle "inherits = A; B" is resolved:
// first A, then B, then the own values (later ones win). Sections like [filament:*PLA*] are templates and are not
// taken over themselves. Parents that are not in the bundle (system profiles) stay in "inherits".
import { EXTRA_FIELD, ProfileError, SOURCE_FIELD, materialNormal } from './profile-model.js';

const PRESET = 'filament:';
const MAX_INHERIT_DEPTH = 16;        // longer chains exist in no bundle; protects against cycles
const FALLBACK_NAME = 'PrusaSlicer-Profil';
const NUMBER = /^-?\d+(\.\d+)?%?$/;
// PrusaSlicer key → key in the inner model (Bambu Studio)
const PRUSA_KEYS = {
  temperature: 'nozzle_temperature', first_layer_temperature: 'nozzle_temperature_initial_layer',
  bed_temperature: 'hot_plate_temp', first_layer_bed_temperature: 'hot_plate_temp_initial_layer',
  extrusion_multiplier: 'filament_flow_ratio', filament_colour: 'default_filament_colour', chamber_temperature: 'chamber_temperatures',
  min_fan_speed: 'fan_min_speed', max_fan_speed: 'fan_max_speed', disable_fan_first_layers: 'close_fan_the_first_x_layers',
  fan_below_layer_time: 'fan_cooling_layer_time', slowdown_below_layer_time: 'slow_down_layer_time', full_fan_speed_layer: 'full_fan_speed_layer',
  filament_retract_length: 'filament_retraction_length', filament_retract_speed: 'filament_retraction_speed',
  filament_deretract_speed: 'filament_deretraction_speed', filament_retract_lift: 'filament_z_hop',
  start_filament_gcode: 'filament_start_gcode', end_filament_gcode: 'filament_end_gcode',
};
// same meaning, same name
const SAME = new Set(['filament_type', 'filament_vendor', 'filament_density', 'filament_cost', 'filament_diameter', 'filament_max_volumetric_speed',
  'filament_soluble', 'compatible_printers', 'compatible_printers_condition', 'compatible_prints', 'compatible_prints_condition']);
// administration only, do not show
const OMIT = new Set(['filament_settings_id', 'inherits', 'renamed_from', 'filament_notes_old']);
// Filament keys without the leading "filament_", for files with all settings (print, printer, filament)
const FILAMENT_OTHERWISE = new Set(['cooling', 'bridge_fan_speed', 'fan_always_on', 'min_print_speed', 'idle_temperature', 'chamber_minimal_temperature',
  'enable_dynamic_fan_speeds', 'dont_slow_down_outer_wall', ...Object.keys(PRUSA_KEYS), ...SAME]);
const FILAMENT_HINTS = ['filament_type', 'filament_settings_id', 'temperature', 'first_layer_temperature', 'extrusion_multiplier'];
const FULL_CONFIGURATION = ['layer_height', 'print_settings_id', 'printer_settings_id'];

/** @typedef {Record<string, string|string[]>} IniValues */

/** Unpack a quoted string (PrusaSlicer writes "\n", "\"", "\\"). @param {string} v @returns {string} */
const unpack = (v) => v.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 'r' ? '\r' : c));

/**
 * Value of a line: a list per extruder ("215;220", ""A";"B"") as a list, quoted text unpacked.
 * @param {string} v Rohwert
 * @returns {string|string[]}
 */
function iniValue(v) {
  if (/^".*"\s*;\s*".*"$/.test(v)) return v.slice(1, -1).split(/"\s*;\s*"/).map(unpack);
  if (/^"(?:[^"\\]|\\.)*"$/.test(v)) return unpack(v.slice(1, -1));
  const parts = v.split(';').map((s) => s.trim());
  return parts.length > 1 && parts.every((s) => NUMBER.test(s) || s === 'nil') ? parts : v;
}

/**
 * Read an INI: sections ('' = without section) with key → value; also which slicer wrote the file.
 * @param {string} text
 * @returns {{ sections: Map<string, IniValues>, source: string }}
 */
function iniRead(text) {
  /** @type {Map<string, IniValues>} */
  const sections = new Map([['', {}]]);
  let current = sections.get('');
  let source = 'prusa';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#.*SuperSlicer/i.test(line)) source = 'superslicer';
    if (!line || line[0] === '#' || line[0] === ';') continue;
    const head = /^\[(.+)\]$/.exec(line);
    if (head) sections.set(head[1].trim(), (current = {}));
    const same = line.indexOf('=');
    if (!head && same > 0) current[line.slice(0, same).trim()] = iniValue(line.slice(same + 1).trim());
  }
  return { sections, source };
}

/** First value (lists per extruder) as text. @param {string|string[]|undefined} v @returns {string} */
const firstText = (v) => String((Array.isArray(v) ? v[0] : v) ?? '').trim();

/**
 * Take over values from PrusaSlicer into the inner model.
 * @param {IniValues} values resolved values
 * @param {string} name profile name
 * @param {string} source 'prusa' or 'superslicer'
 * @param {string[]} openParent parents that are not in the file
 * @returns {Record<string, any>} inner model
 */
function innerModel(values, name, source, openParent) {
  /** @type {Record<string, any>} */
  const j = { type: 'filament', name, [SOURCE_FIELD]: source };
  /** @type {Record<string, string|string[]>} */
  const extra = {};
  for (const [key, value] of Object.entries(values)) {
    const target = PRUSA_KEYS[key] || (SAME.has(key) ? key : null);
    if (OMIT.has(key) || value === '' || (target && value === 'nil')) continue;
    (target ? j : extra)[target || key] = value;
  }
  if (j.filament_type) j.filament_type = materialNormal(firstText(j.filament_type));
  if (j.default_filament_colour) j.filament_colour = j.default_filament_colour;
  if (openParent.length) j.inherits = openParent.join('; ');
  j[EXTRA_FIELD] = extra;
  return j;
}

/** Parents according to "inherits" ("A; B"). @param {string|string[]|undefined} inherits @returns {string[]} */
const parentFrom = (inherits) => [].concat(inherits ?? []).join(';').split(';').map((s) => s.trim()).filter(Boolean);

/**
 * Values of a bundle profile with all parents (later parents and own values win).
 * @param {string} name profile name without 'filament:'
 * @param {Map<string, IniValues>} profile all filament sections
 * @param {string[]} chain profiles visited so far (against cycles)
 * @returns {{ values: IniValues, unresolved: string[] }} open = parents that are not in the bundle
 */
function resolve(name, profile, chain = []) {
  const own = profile.get(name);
  if (!own) return { values: {}, unresolved: [name] };
  if (chain.includes(name) || chain.length > MAX_INHERIT_DEPTH) return { values: {}, unresolved: [] };
  /** @type {IniValues} */
  const values = {};
  const pending = [];
  for (const parent of parentFrom(own.inherits)) {
    const r = resolve(parent, profile, [...chain, name]);
    Object.assign(values, r.values);
    pending.push(...r.unresolved);
  }
  return { values: Object.assign(values, own), unresolved: [...new Set(pending)] };
}

/**
 * All profiles of a config bundle (without templates "*…*").
 * @param {Map<string, IniValues>} sections
 * @param {string} source
 * @returns {Array<Record<string, any>>}
 */
function bundleProfile(sections, source) {
  /** @type {Map<string, IniValues>} */
  const profile = new Map([...sections].filter(([k]) => k.startsWith(PRESET)).map(([k, v]) => [k.slice(PRESET.length).trim(), v]));
  return [...profile.keys()].filter((name) => !/^\*.*\*$/.test(name)).map((name) => {
    const { values, unresolved } = resolve(name, profile);
    return innerModel(values, name, source, unresolved);
  });
}

/**
 * Single .ini: name from "filament_settings_id", otherwise from the file name; for a complete configuration only filament values.
 * @param {IniValues} top values without a section
 * @param {string} source
 * @param {string} [fileName] name of the uploaded file
 * @returns {Record<string, any>}
 */
function singleProfile(top, source, fileName) {
  const full = FULL_CONFIGURATION.some((k) => k in top);
  const values = full ? Object.fromEntries(Object.entries(top).filter(([k]) => k.startsWith('filament_') || FILAMENT_OTHERWISE.has(k))) : top;
  const outFile = String(fileName || '').replace(/^.*[\\/]/, '').replace(/\.ini$/i, '').trim();
  const name = firstText(top.filament_settings_id) || outFile || FALLBACK_NAME;
  return innerModel(values, name, source, parentFrom(top.inherits));
}

/**
 * Filament profiles from an INI file of PrusaSlicer/SuperSlicer.
 * @param {string} text file content
 * @param {string} [fileName] name of the uploaded file (for single profiles without a name in the file)
 * @returns {Array<Record<string, any>>} inner models
 * @throws {ProfileError} if the file contains no filament settings
 */
export function prusaProfiles(text, fileName) {
  const { sections, source } = iniRead(text);
  if ([...sections.keys()].some((k) => k.startsWith(PRESET))) return bundleProfile(sections, source);
  const top = sections.get('');
  if (!FILAMENT_HINTS.some((k) => k in top)) {
    throw new ProfileError('Die INI-Datei enthält keine Filament-Einstellungen. Wähle in PrusaSlicer „Datei › Export › Config-Bundle exportieren“ '
      + 'oder nimm die .ini aus dem Ordner „filament“.');
  }
  return [singleProfile(top, source, fileName)];
}

/** Does the text look like an INI file (lines "key = value" or "[section]")? @param {string} text @returns {boolean} */
export const seesToIniOut = (text) => /^[^\S\n]*(\[[^\]\r\n]+\]|[\w.-]+\s*=)/m.test(text);
