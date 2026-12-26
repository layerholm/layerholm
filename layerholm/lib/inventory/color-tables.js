// Color tables of the manufacturers: color name → color code (hex), so that new spools show the right color right away.
// Sources: manufacturer pages (as of 11/2026) – Filament Unger "color table", SUNLU PETG product page (Color / Hex Code).
// Matching: manufacturer (simplified), material family (PLA/PLA+, PETG, ABS/ABS+) and color name
// (case, umlauts, spaces and brackets do not matter; alias names separated by "|").
import { bracketPairs, withoutBrackets } from '../util/util.js';

// Per entry: name, hex (or "-" without a color code, e.g. natural/transparent) and TD value (HueForge) according to the manufacturer
const UNGER = {
  PLA: `Limette #adff2c 6.5|Leuchtgrün #1eeb40 4.5|Flittergrün #10774a 3.4|Grün #0b664d 0.6|Oliv #414838 0.1|Pastellblau #cbf0f7 1.2
|Glimmer Blau #72adff 4.8|Himmelblau #13aeff 1.2|Perlblau #1753ee 2.8|Ultramarinblau #1c399d 1.7|Dunkelblau #122464 0.5
|Flip Flop Grün Gold #21535f 3.0|Metallic Aubergine #2b1c37 0.1|Flitterlila #3a2174 4.1|Lila #8357dd 0.3|Magenta #c1298d 2.2
|Glimmer Pink #fa45af 2.2|Pastellpink #ffc3e8 1.9|Mintgrün #00ffc6 0.3|Türkis #00eaed 0.5|Braun #381818 0.3|Kupfer #60402b 0.5
|Haselnussbraun #bf8d75 0.3|Elfenbein #ffe0cb 2.6|Vanille #fff2b8 3.2|Leuchtgelb #ffea00 3.1|Gelb #ffd800 3.8|Gold #edb111 7.2
|Leuchtorange #ff6000 7.9|Orange #fe821e 3.2|Leuchthellrot #ff3d3d 2.6|Glimmer Rot #ff472f 4.0|Verkehrsrot #eb0000 2.8|Orientrot #af1b1b 2.0
|Perlrot #920000 1.9|Natur - 100|Signalweiß #ffffff 2.1|Perlweiß #f8f8f8 6.4|Marmor #f5f9f9 2.0|Signalgrau #c1c1c1 0.2|Rapunzelsilber #c3c5cb 3.5
|Anthrazitsilber #292929 0.1|Galaxy Schwarz #031002 1.0|Verkehrsschwarz #00060c 0.1`,
  PETG: `Flittergrün #0ca554 2.6|Mintgrün #50ffd8 0.1|Natur - 100|Grün #0f6046 1.0|Leuchtgrün #03d517 2.8|Limette #90ff00 3.1|Oliv #112e1c 0.7
|Wasserblau #0d746b 0.6|Transparent Rot #961010 14.3|Lila #8b47e7 0.5|Flitterlila #29047e 2.0|Metallic Aubergine #231454 0.2
|Leuchtblau #005dff 1.8|Himmelblau #2cacff 1.0|Pastellblau #bbe4ff 1.9|Ultramarinblau #0a2ab3 1.3|Transparent Grün #2bc92b 78.5
|Pastellrosa #ffe0e0 1.8|Leuchthellrot #fc303a 3.3|Verkehrsrot #ff1520 3.8|Magenta #ff3aa5 2.1|Leuchtgelb #fcff00 6.5|Gelb #ffe21f 4.3
|Orange #ff8a00 4.8|Tiefschwarz #000000 0.1|Perlgold #c69938 4.3|Transparent Blau #152e83 15.6|Transparent Gelb #dce906 48.7
|Signalweiß #ffffff 3.0|Dunkelgrau #393c42 0.5|Marmor #e7f1f1 1.0|Rapunzelsilber #c1c3c6 6.8|Edelstahl #8b8b8d 3.7|Bronze #b07342 1.7
|Signalgrau #999999 0.4|Anthrazitsilber #272727 0.2|Elfenbein #ffe1c1 3.3|Haselnussbraun #cc9e71 0.9|Lehmbraun #714b2a 0.4`,
  ABS: `Weiß #ffffff 1.4|Leuchtorange #ff6920 7.3|Leuchtgelb #ffff00 6.8|Gelb #ffd200 4.0|Schwarz #000000 0.1|Marmor #e3e9e9 1.2|Blau #2647bc 0.7
|Hellgrau #e1e1e1 0.1|Rot #c51d1d 0.1|Dunkelgrau #555961 0.3|Leuchtgrün #18ff00 3.0|Oliv #344125 0.3|Wasserblau #107073 0.1|Grün #237455 0.6`,
};
// SUNLU PETG: English names of the table, plus the German names from the shop (with "/" as alias)
const SUNLU = {
  PETG: `Black/Schwarz #000000|Roasted Chestnut Black/Geröstetes Kastanienschwarz/Kastanienschwarz #1d0e07
|Midnight Black/Mitternachts/Mitternachtsschwarz #28334a|White/Weiß #ffffff|Ceramic White/Keramikweiß #f4f9ff
|Bone White/Knochenweiß #eee7d4|Beige/Hautfarben #f0e0d6|Grey/Gray/Grau #75787b|Red/Rot #bc2726|Magenta #c52e79
|Lavender Purple/Magenta Purple/Lavendelviolett #685bc7|Klein Blue/Blue/Blau/Klein Blau #1729ab|Cyan #00a3e0|Yellow/Gelb #fff13f
|Vivid Yellow/Leuchtendes Gelb #eac642|Sunny Orange/Orange #ed7334|Green/Grün #1daa27|Oak/Wood/Eiche #c2b29a
|Olive Green/Olivgrün/Oliv Grün #5a6d3d|Coffee Brown/Kaffeebraun/Kaffebraun #362111`,
};

/**
 * One entry of the color table.
 * @typedef {object} ColorEntry
 * @property {string} maker maker (“Filament Unger” or “Sunlu”)
 * @property {string} fam material family (PLA, PETG, ABS)
 * @property {string} name main name of the color
 * @property {string[]} names main name and aliases
 * @property {string|null} hex color code `#rrggbb` (null for natural/transparent)
 * @property {number|null} td TD value (HueForge) per the maker
 */

/** Table row: name(s), hex or “-”, optional TD value */
const ENTRY_PATTERN = /^(.*?\S)\s+(#[0-9a-f]{6}|-)(?:\s+(\d+(?:\.\d+)?))?$/i;

/** Simplified maker name (a–z, 0–9 only). @param {unknown} text @returns {string} */
export const makerKey = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Simplified color name (umlauts spelled out, a–z, 0–9 only). @param {unknown} text @returns {string} */
export const colorKey = (text) => String(text || '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/** Material family of a material name (“PLA+ Silk” → PLA). @param {unknown} mat @returns {'PETG'|'ABS'|'PLA'|null} */
export const family = (mat) => {
  const material = String(mat || '').toUpperCase();
  if (/PETG/.test(material)) return 'PETG';
  if (/ABS/.test(material)) return 'ABS';
  if (/PLA/.test(material)) return 'PLA';
  return null;
};

/**
 * Read one table entry (“Name/Alias #hex td”).
 * @param {string} part
 * @param {string} maker
 * @param {string} fam
 * @returns {ColorEntry|null} null if the entry does not match the pattern
 */
function parseEntry(part, maker, fam) {
  const match = part.match(ENTRY_PATTERN);
  if (!match) return null;
  const names = match[1].split('/').map((x) => x.trim());
  return { maker, fam, name: names[0], names, hex: match[2] === '-' ? null : match[2].toLowerCase(), td: match[3] ? Number(match[3]) : null };
}

/**
 * Split the color table of a manufacturer (per family one text with "|"-separated entries) into entries.
 * @param {Record<string, string>} src
 * @param {string} maker
 * @returns {ColorEntry[]}
 */
function parse(src, maker) {
  const out = [];
  for (const [fam, tableText] of Object.entries(src)) {
    const entries = tableText.split('|').map((x) => x.trim()).filter(Boolean).map((part) => parseEntry(part, maker, fam));
    out.push(...entries.filter(Boolean));
  }
  return out;
}
const TABLE = [...parse(UNGER, 'Filament Unger'), ...parse(SUNLU, 'Sunlu')];

/** Manufacturer of the table for an entered manufacturer name. @param {unknown} manufacturer @returns {string|null} */
const makerOf = (manufacturer) => {
  const key = makerKey(manufacturer);
  if (key.includes('unger')) return 'Filament Unger';
  if (key.includes('sunlu')) return 'Sunlu';
  return null;
};

/**
 * Candidates for an entered color name: whole name, without bracket, bracket content, without material prefix ("PLA+ Green").
 * @param {unknown} color
 * @returns {string[]} simplified names
 */
function variants(color) {
  const c = String(color || '').trim();
  const out = new Set([c, withoutBrackets(c), ...bracketPairs(c).map(([a, z]) => c.slice(a + 1, z))]);
  for (const v of [...out]) out.add(v.replace(/^\s*(pla\+?|petg|abs\+?)\s+/i, ''));
  return [...out].map(colorKey).filter(Boolean);
}

/**
 * Table entry for manufacturer + material + color name.
 * @param {string} manufacturer
 * @param {string} material
 * @param {string} color
 * @returns {ColorEntry|null}
 */
export function lookup(manufacturer, material, color) {
  const maker = makerOf(manufacturer), fam = family(material);
  if (!maker || !fam || !color) return null;
  const rows = TABLE.filter((r) => r.maker === maker && r.fam === fam);
  if (!rows.length) return null;
  for (const wanted of variants(color)) {
    const row = rows.find((x) => x.names.some((n) => colorKey(n) === wanted));
    if (row) return row;
  }
  return null;
}

/** Color code from the maker table. @param {string} manufacturer @param {string} material @param {string} color @returns {string|null} */
export const hexFor = (manufacturer, material, color) => (lookup(manufacturer, material, color) || {}).hex || null;

/** TD value from the maker table. @param {string} manufacturer @param {string} material @param {string} color @returns {number|null} */
export const tdFor = (manufacturer, material, color) => {
  const entry = lookup(manufacturer, material, color);
  return entry && entry.td != null ? entry.td : null;
};

/**
 * Color names of a manufacturer (for the selection list when creating), optionally only one material family.
 * @param {string} manufacturer
 * @param {string} [material]
 * @returns {{ name: string, hex: string|null, td: number|null, fam: string }[]}
 */
export function colorsFor(manufacturer, material) {
  const maker = makerOf(manufacturer), fam = family(material);
  if (!maker) return [];
  return TABLE.filter((r) => r.maker === maker && (!fam || r.fam === fam)).map((r) => ({ name: r.name, hex: r.hex, td: r.td, fam: r.fam }));
}

