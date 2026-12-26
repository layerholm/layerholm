// Shared basics for filament profiles from different slicers.
// Inner model = profile JSON with the keys from Bambu Studio (nozzle_temperature, hot_plate_temp …). Profiles from
// OrcaSlicer, PrusaSlicer/SuperSlicer and Cura are mapped onto it; the source is in the field SOURCE_FIELD, values without a
// counterpart in Bambu in the field EXTRA_FIELD (shown under the "other" tab).

import { legacyNamesOf } from '../library/library-legacy.js';

/** Display names of the sources (key = value in filament_profiles.source). */
export const SOURCES = Object.freeze({ bambu: 'Bambu Studio', orca: 'OrcaSlicer', prusa: 'PrusaSlicer', superslicer: 'SuperSlicer', cura: 'Cura' });
/** Field in the inner model: which slicer the profile comes from (missing = Bambu Studio). */
export const SOURCE_FIELD = 'layerholm_source';
/** Old names of that field in stored profiles (written by earlier versions; read, never written). */
const OLD_SOURCE_FIELDS = legacyNamesOf('json-key', SOURCE_FIELD);
/** Field in the inner model: values from the slicer without a counterpart in Bambu Studio (key → value). */
export const EXTRA_FIELD = 'layerholm_extra';
/** Own fields of the inner model, never compare them with a comparison profile. */
export const INTERNAL_FIELDS = new Set([SOURCE_FIELD, EXTRA_FIELD, ...OLD_SOURCE_FIELDS]);

/** Source of a profile. @param {Record<string, any>|null|undefined} j @returns {any} */
export const sourceFrom = (j) => j?.[SOURCE_FIELD] ?? OLD_SOURCE_FIELDS.map((k) => j?.[k]).find((v) => v !== undefined);
/** Extra values of a profile. @param {Record<string, any>|null|undefined} j @returns {any} */
export const extraFrom = (j) => j?.[EXTRA_FIELD];
/** Maximum number of profiles per file (a complete manufacturer bundle has thousands; meant are the own profiles). */
export const MAX_PROFILE_PER_FILE = 500;

// known materials, longer names first so "PLA-CF" is recognized before "PLA"
const MATERIALS = [
  'PLA-CF', 'PETG-CF', 'PA6-CF', 'PAHT-CF', 'PA-CF', 'PET-CF', 'ASA-CF', 'PPS-CF',
  'PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PC', 'PA6', 'PA', 'PVA', 'PET', 'HIPS', 'PPS', 'PPA', 'PP', 'PE', 'BVOH',
];
// other names for the same material (PrusaSlicer "FLEX", Cura "Nylon")
const MATERIAL_ALIAS = { FLEX: 'TPU', NYLON: 'PA', TPE: 'TPU' };

/** Readable error when reading a profile file (reported to the UI as 422). */
export class ProfileError extends Error {}

/** Known material in the text (longer names like "PLA-CF" first). @param {unknown} s @returns {string|null} */
export const materialOf = (s) => {
  const upper = String(s || '').toUpperCase();
  return MATERIALS.find((m) => new RegExp(`(^|[^A-Z])${m.replace('-', '\\-')}([^A-Z]|$)`).test(upper)) || null;
};

/**
 * Bring the material of a foreign slicer to the Bambu name ("FLEX" → "TPU", "Tough PLA" → "PLA").
 * @param {unknown} s material according to the profile
 * @returns {string} recognized material, otherwise the text itself
 */
export const materialNormal = (s) => {
  const text = String(s ?? '').trim();
  return materialOf(text) || MATERIAL_ALIAS[text.toUpperCase()] || text;
};

/**
 * Writes a value only if it is not empty.
 * @param {Record<string, any>} target inner model
 * @param {string} key key
 * @param {unknown} value value
 * @returns {void}
 */
export function setIf(target, key, value) {
  if (value === undefined || value === null || value === '') return;
  target[key] = value;
}
