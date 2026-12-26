// Read an uploaded profile file: recognize the format from the content and deliver all filament profiles as the inner model.
//   ZIP ("PK")        preset package from Bambu Studio (.bbsflmt/.bbscfg/.zip) or OrcaSlicer (.orca_filament/.zip);
//                     containing JSON, INI, XML and one more level of packages
//   JSON ({ or [)     Bambu Studio or OrcaSlicer (Orca recognized by typical keys or "@System")
//   XML (<)           Cura (.xml.fdm_material)
//   INI               PrusaSlicer/SuperSlicer (single .ini or config bundle)
// The extension does not count, only the content.
import { readZipEntries } from '../util/zip3mf.js';
import { errorText } from '../util/util.js';
import { MAX_PROFILE_PER_FILE, ProfileError, SOURCE_FIELD } from './profile-model.js';
import { prusaProfiles, seesToIniOut } from './profile-prusa.js';
import { curaProfile } from './profile-cura.js';
import { XmlError } from '../util/xml-reader.js';

const ZIP_MAGIC = [0x50, 0x4b]; // 'PK': start of a ZIP archive
const MIN_ZIP_BYTES = 4;
const MAX_PACKAGE_DEPTH = 1; // a package inside a package yes (Bambu export), deeper no
// Limits against crafted packages (test run 5, A2-05: 0.3 MB upload → 5 profiles of 300 MB each, 4 GB memory, huge database).
// Real filament profiles have a few KB, a Bambu export package a few 100 KB.
const PROFILE_ENTRY_MAX = 2 * 1024 * 1024;
const PACKAGE_ENTRY_MAX = 20 * 1024 * 1024;
const PACKAGE_CONTENT_MAX = 32 * 1024 * 1024;
// Entries in preset packages that are read (images; the bundle description as JSON is skipped when reading)
const ZIP_ENTRY = /\.(json|ini|xml|fdm_material|bbsflmt|bbscfg|orca_filament|zip)$/i;
// only in OrcaSlicer (Bambu Studio does not know these keys)
const ORCA_KEY = ['adaptive_pressure_advance', 'adaptive_pressure_advance_model', 'textured_cool_plate_temp', 'idle_temperature',
  'chamber_temperature', 'filament_shrinkage_compensation_z', 'filament_ironing_flow'];
// OrcaSlicer names some fields differently from Bambu Studio: Orca → Bambu
const ORCA_RENAMED = { chamber_temperature: 'chamber_temperatures' };
const INI_SECTION = /^\[[^\]\r\n"{[]+\]\s*$/; // section header of an INI file

/** @typedef {{ text: string, name: string }} ProfileText text of a file or of an entry in the package */
/** @typedef {{ profile: Array<Record<string, any>>, reasons: string[] }} ReadResult */

/** Does the content start like a ZIP archive? @param {Buffer} buf @returns {boolean} */
const isZip = (buf) => buf.length > MIN_ZIP_BYTES && buf[0] === ZIP_MAGIC[0] && buf[1] === ZIP_MAGIC[1];

/**
 * Entries of a package; a broken or too large archive gives an understandable error.
 * @param {Buffer} buf ZIP file
 * @param {{ total: number }} budget unpacked bytes over ALL levels (test run 6, A2-19: counting anew per inner package lifted the
 *   limit; 1 MB upload with 30 inner packages → 900 MB database)
 * @returns {Record<string, Buffer>}
 * @throws {ProfileError}
 */
function zipEntries(buf, budget) {
  /** Read the entry? Matching name, depending on kind at most PROFILE_ENTRY_MAX or PACKAGE_ENTRY_MAX, together at most PACKAGE_CONTENT_MAX. */
  const read = (/** @type {string} */ n, /** @type {number} */ usize) => ZIP_ENTRY.test(n)
    && usize <= (/\.zip$/i.test(n) ? PACKAGE_ENTRY_MAX : PROFILE_ENTRY_MAX) && (budget.total += usize) <= PACKAGE_CONTENT_MAX;
  try { return /** @type {Record<string, Buffer>} */ (readZipEntries(buf, read, true)); } catch (e) {
    throw new ProfileError(`Das Paket (ZIP) ist beschädigt oder zu groß: ${errorText(e)}`);
  }
}

/**
 * All texts of a file; packages are unpacked, packages inside them one level deep.
 * @param {Buffer} buf content
 * @param {string} name file or entry name
 * @param {number} [depth] 0 = uploaded file, 1 = entry in the package, 2 = entry in the inner package
 * @param {{ total: number }} [budget] shared for all levels
 * @returns {ProfileText[]}
 * @throws {ProfileError} too many entries (already before reading, not only after parsing all texts)
 */
function textsOut(buf, name, depth = 0, budget = { total: 0 }) {
  if (!isZip(buf)) return [{ text: buf.toString('utf8'), name }];
  if (depth > MAX_PACKAGE_DEPTH) return [];
  const texts = Object.entries(zipEntries(buf, budget)).flatMap(([n, data]) => textsOut(Buffer.from(data), n, depth + 1, budget));
  if (texts.length > MAX_PROFILE_PER_FILE) {
    throw new ProfileError(`Die Datei enthält mehr als ${MAX_PROFILE_PER_FILE} Profile. Exportiere nur deine eigenen Filamentprofile.`);
  }
  return texts;
}

/** Is this JSON profile from OrcaSlicer? @param {Record<string, any>} j @returns {boolean} */
const isOrca = (j) => ORCA_KEY.some((k) => k in j) || /@System\b|^fdm_filament_/i.test(String([].concat(j.inherits ?? '')[0] ?? ''));

/**
 * Match an OrcaSlicer profile to Bambu (renamed fields) and mark it as Orca; Bambu stays unchanged.
 * @param {unknown} j JSON that was read
 * @returns {unknown}
 */
function jsonAlign(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || !isOrca(/** @type {Record<string, any>} */ (j))) return j;
  /** @type {Record<string, any>} */
  const out = { ...j, [SOURCE_FIELD]: 'orca' };
  for (const [orca, bambu] of Object.entries(ORCA_RENAMED)) {
    if (orca in out && !(bambu in out)) out[bambu] = out[orca];
  }
  return out;
}

/**
 * JSON profiles (Bambu Studio, OrcaSlicer); a file can also be a list.
 * @param {string} text
 * @returns {unknown[]} objects read (which of them are filament profiles is checked by profiles.js)
 * @throws {ProfileError} if it is not valid JSON
 */
function jsonProfile(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new ProfileError('Die Datei sieht nach JSON aus, ist aber kein gültiges JSON.'); }
  return (Array.isArray(j) ? j : [j]).map(jsonAlign);
}

/**
 * Profiles from a text – format recognised from the content.
 * @param {ProfileText} t
 * @returns {unknown[]}
 * @throws {ProfileError|XmlError} on broken or unknown files
 */
function profileOutText({ text, name }) {
  const t = text.replace(/^﻿/, '').trimStart();
  const iniHead = INI_SECTION.test(t.split('\n', 1)[0]); // "[filament:PLA]" is INI, "[{…}]" a JSON list
  if (t.startsWith('{') || (t.startsWith('[') && !iniHead)) return jsonProfile(t);
  if (t.startsWith('<')) return [curaProfile(t)];
  if (seesToIniOut(t)) return prusaProfiles(t, name);
  throw new ProfileError('Unbekanntes Dateiformat. Layerholm liest Exporte aus Bambu Studio, OrcaSlicer, PrusaSlicer, SuperSlicer und Cura.');
}

/**
 * Read one text; read errors become the reason instead of an exception (other errors go on).
 * @param {ProfileText} t
 * @returns {{ profile: unknown[], reason?: string }}
 */
function attempt(t) {
  try { return { profile: profileOutText(t) }; } catch (e) {
    if (e instanceof ProfileError || e instanceof XmlError) return { profile: [], reason: e.message };
    throw e;
  }
}

/**
 * Read an uploaded file.
 * @param {Buffer} buf content
 * @param {string} [fileName] name of the file (only for single PrusaSlicer .ini without a name in the content)
 * @returns {ReadResult} objects read and, if parts were not readable, the reasons
 * @throws {ProfileError} on a broken package or too many profiles
 */
export function profileFileRead(buf, fileName = '') {
  const result = { profile: [], reasons: [] };
  const texts = textsOut(buf, fileName);
  for (const t of texts) {
    const r = attempt(t);
    if (r.reason) result.reasons.push(texts.length > 1 && t.name ? `${t.name}: ${r.reason}` : r.reason);
    result.profile.push(...r.profile);
  }
  if (result.profile.length > MAX_PROFILE_PER_FILE) {
    throw new ProfileError(`Die Datei enthält mehr als ${MAX_PROFILE_PER_FILE} Profile. Exportiere nur deine eigenen Filamentprofile.`);
  }
  return result;
}
