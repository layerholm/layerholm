// HueForge: output own filaments as a library and read measured TD values back in.
// Format (HueForge library, as in the example of the HueForge community libraries):
//   { "Filaments": [ { "Brand", "Color": "#rrggbb", "Name", "Owned": true, "Transmissivity": 2.8, "Type": "PLA", "uuid" } ] }
// Transmissivity = TD value. It is stored per sort in the data sheet (sorts.td), otherwise taken from the manufacturer's color table.
import crypto from 'node:crypto';
// Manufacturer name/material and color name simplified: the same keys as the color tables (one version)
import { tdFor, makerKey as plainKey, colorKey } from '../inventory/color-tables.js';
import { HUEFORGE_PREFIX } from '../core/format-ids.js';
import { profileKey } from '../inventory/varieties.js';

/** Maximum number of filaments read per import file (protection against huge files) */
const MAX_IMPORT_FILAMENTS = 5000;
/** Maximum number of names in the lists "changed"/"not matched" of the response */
const MAX_LISTED_NAMES = 50;
/** Valid range for TD values */
const MAX_TD = 100;

/**
 * Sort in stock, as the export query returns it.
 * @typedef {object} StockSort
 * @property {string} manufacturer
 * @property {string} material
 * @property {string} color
 * @property {string|null} hex largest stored color code of the sort
 * @property {number} present number of non-empty spools
 * @property {number|null} td TD value from the data sheet
 */


/** Material family for matching (PETG, ABS, ASA, PLA, TPU, otherwise the simplified name). @param {unknown} material @returns {string} */
const familyKey =(material) => {
  const upper = String(material || '').toUpperCase();
  for (const fam of ['PETG', 'ABS', 'ASA', 'PLA', 'TPU']) if (upper.includes(fam)) return fam;
  return plainKey(upper);
};

/**
 * Stable uuid (version 5 form) per sort: same sort → always the same uuid, so HueForge recognizes it again on a repeated
 * read.
 * @param {string} key
 * @returns {string}
 */
const uuidOf = (key) => {
  // Start value of the IDs stays unchanged: the same filaments keep the same ID
  const h = crypto.createHash('sha1').update(Buffer.concat([HUEFORGE_PREFIX, Buffer.from(key)])).digest('hex');
  const variant = (8 + (parseInt(h[16], 16) & 3)).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/**
 * Sorts in stock with the largest color code, number of spools on hand and TD value from the data sheet.
 * @param {import('../core/types.js').Db} db
 * @returns {StockSort[]}
 */
function stockSorts(db) {
  return /** @type {StockSort[]} */ (db.prepare(`SELECT s.manufacturer, s.material, COALESCE(s.color, '') AS color, MAX(s.color_hex) AS hex,
      SUM(CASE WHEN s.status <> 'empty' THEN 1 ELSE 0 END) AS present, so.td AS td
    FROM spools s LEFT JOIN sorts so ON namekey(so.manufacturer) = namekey(s.manufacturer)
      AND namekey(so.material) = namekey(s.material) AND namekey(so.color) = namekey(COALESCE(s.color, ''))
    GROUP BY namekey(s.manufacturer), namekey(s.material), namekey(COALESCE(s.color, ''))
    ORDER BY s.manufacturer, s.material, s.color`).all());
}

/** A sort as a HueForge filament. @param {StockSort} sort @param {string} hex @param {number} td @returns {object} */
function hueforgeFilament(sort, hex, td) {
  return { Brand: sort.manufacturer, Color: hex, Name: sort.color || sort.material, Owned: sort.present > 0, Transmissivity: Number(td), Type: sort.material,
    uuid: uuidOf(`${plainKey(sort.manufacturer)}|${plainKey(sort.material)}|${colorKey(sort.color)}`) };
}

/**
 * Sorts in stock (not used up) with color code and TD value as a HueForge library.
 * @param {import('../core/types.js').Db} db
 * @param {{ all?: boolean }} [options] all: also sorts without a spool on hand
 * @returns {{ file: { Filaments: object[] }, count: number, noTd: string[], noHex: string[] }}
 */
export function hueforgeExport(db, { all = false } = {}) {
  const out = [], noTd = [], noHex = [];
  for (const sort of stockSorts(db)) {
    if (!all && !sort.present) continue;
    const label = `${sort.manufacturer} ${sort.material} ${sort.color}`.trim();
    const hex = /^#[0-9a-f]{6}/i.test(sort.hex || '') ? sort.hex.slice(0, 7).toUpperCase() : null;
    const td = sort.td != null ? sort.td : tdFor(sort.manufacturer, sort.material, sort.color);
    if (!hex) { noHex.push(label); continue; }
    if (td == null) { noTd.push(label); continue; }
    out.push(hueforgeFilament(sort, hex, td));
  }
  return { file: { Filaments: out }, count: out.length, noTd, noHex };
}

/**
 * Filament list from a HueForge file (list directly or under "Filaments").
 * @param {string} text
 * @returns {object[]}
 * @throws {Error} on invalid JSON or a missing list
 */
function parseFilamentList(text) {
  let json;
  try { json = JSON.parse(String(text).replace(/^﻿/, '')); } catch { throw new Error('Keine gültige JSON-Datei'); }
  const list = Array.isArray(json) ? json : Array.isArray(json && json.Filaments) ? json.Filaments : null;
  if (!list) throw new Error('Keine HueForge-Filamentliste („Filaments“) in der Datei');
  return list;
}

/**
 * Matching sorts in stock for a HueForge filament. The name can be "PLA Matte Black", then it also counts
 * when it starts with the material and ends with the color.
 * @param {{ manufacturer: string, material: string, color: string }[]} sorts
 * @param {{ Brand?: string, Name?: string, Type?: string }} filament
 * @returns {{ manufacturer: string, material: string, color: string }[]}
 */
function matchingSorts(sorts, filament) {
  const brand = plainKey(filament.Brand), name = colorKey(filament.Name), family = familyKey(filament.Type);
  /**
   * Does the filament name match the sort (color, "material color" or starts with the material and ends with the color)?
   * @param {{ material: string, color: string }} s type
   * @returns {boolean|string} truthy if the name matches (an empty color yields '')
   */
  const nameMatches = (s) => colorKey(s.color) === name || colorKey(`${s.material} ${s.color}`) === name
    || (s.color && name.endsWith(colorKey(s.color)) && name.startsWith(colorKey(s.material)));
  return sorts.filter((s) => plainKey(s.manufacturer) === brand && familyKey(s.material) === family && nameMatches(s));
}

/**
 * TD value of a HueForge entry (comma or dot), null if invalid.
 * @param {{ Transmissivity?: unknown, td?: unknown }} filament
 * @returns {number|null}
 */
function filamentTd(filament) {
  const td = Number(String(filament.Transmissivity ?? filament.td ?? '').replace(',', '.'));
  return Number.isFinite(td) && td >= 0 && td <= MAX_TD ? td : null;
}

/**
 * Read a HueForge library (JSON): take over TD values for existing sorts.
 * @param {import('../core/types.js').Db} db
 * @param {string} text Dateiinhalt
 * @returns {{ total: number, updated: number, changed: string[], unmatched: string[], unmatched_count: number }}
 */
export function hueforgeImport(db, text) {
  const list = parseFilamentList(text);
  const sortQuery = db.prepare("SELECT DISTINCT manufacturer, material, COALESCE(color, '') AS color FROM spools");
  const sorts = /** @type {{ manufacturer: string, material: string, color: string }[]} */ (sortQuery.all());
  const upsertTd = db.prepare(`INSERT INTO sorts (manufacturer, material, color, td) VALUES (?, ?, ?, ?)
    ON CONFLICT(manufacturer, material, color) DO UPDATE SET td = excluded.td`);
  let updated = 0;
  const unmatched = [], changed = [];
  for (const filament of list.slice(0, MAX_IMPORT_FILAMENTS)) {
    const td = filamentTd(filament);
    if (td == null) continue;
    const hits = matchingSorts(sorts, filament);
    if (!hits.length) { unmatched.push(`${filament.Brand || '?'} ${filament.Type || ''} ${filament.Name || ''}`.replace(/\s+/g, ' ').trim()); continue; }
    for (const s of hits) {
      upsertTd.run(...profileKey(db, [s.manufacturer, s.material, s.color]), Math.round(td * 100) / 100); // to 2 decimal places
      updated++;
      changed.push(`${s.manufacturer} ${s.material} ${s.color}`.trim());
    }
  }
  return { total: list.length, updated, changed: changed.slice(0, MAX_LISTED_NAMES), unmatched: unmatched.slice(0, MAX_LISTED_NAMES), unmatched_count: unmatched.length };
}
