// Help for laypeople with a print wish: what each material is meant for (one line per material) and a selection by
// purpose. The texts live only here (MATERIAL_HELP_DEFAULT, USE_PURPOSES); under Settings › Printing for others
// the lines per material can be adjusted and extended for further material kinds (setting material_help).
// Material kinds without help text appear only with their name. Guests see only names and texts – no quantities, no prices.

import { baseKindFrom } from '../../shared/material-choice.js'; // one version for app and gateway (m12d3-5)
import { valuesFromWire10 } from '../../shared/sync-names.js';
import { cutText } from '../../shared/cut-text.js';

/** Default: short line per material kind (key in capital letters, compared without additions like "PLA+", "PLA Matte") */
export const MATERIAL_HELP_DEFAULT = {
  PLA: 'Deko, Figuren, Halter für drinnen, in vielen Farben',
  PETG: 'robuste Gebrauchsteile, leicht biegsam, verträgt Wasser; auch draußen',
  ASA: 'draußen: hält Sonne, Regen und Wärme aus',
  ABS: 'hitzefest und schlagfest, z. B. im Auto',
  PC: 'sehr hitzefest und stabil (Auto, technische Teile)',
  TPU: 'weich und gummiartig: Hüllen, Puffer, Dichtungen',
};

/** Selection by purpose: key, text for laypeople, matching material kinds in the order of the recommendation */
export const USE_PURPOSES = [
  { key: 'decor', text: 'Deko / drinnen', materials: ['PLA'] },
  { key: 'outdoor', text: 'draußen, Sonne und Wetter', materials: ['ASA', 'PETG'] },
  { key: 'sturdy', text: 'robust, leicht biegsam, Gebrauchsteil', materials: ['PETG'] },
  { key: 'heat', text: 'hitzefest (Auto, Spülmaschine)', materials: ['ASA', 'ABS', 'PC'] },
  { key: 'soft', text: 'weich, gummiartig', materials: ['TPU'] },
  { key: 'advice', text: 'weiß ich nicht, bitte beraten', materials: [] },
];
const MAX_HELP_TEXT = 160;
const MAX_HELP_ENTRIES = 40;

/**
 * Help text for a material kind: first the whole name ("PA-CF"), then the base kind ("PLA+", "pla matte" → "PLA"); otherwise null.
 * @param {unknown} material
 * @param {Record<string, string>} help texts (materialHelp)
 * @returns {string|null}
 */
export function helpFor(material, help) {
  const text = String(material || '').trim().toUpperCase();
  const baseType = (/^[A-Z]+/.exec(text) || [''])[0];
  return help[text] || help[baseType] || null;
}

/**
 * Help texts: default, overridden or extended by the setting material_help (empty text = no line).
 * @param {Record<string, any>} settings
 * @returns {Record<string, string>}
 */
export function materialHelp(settings) {
  const own = settings && settings.material_help && typeof settings.material_help === 'object' ? settings.material_help : {};
  return { ...MATERIAL_HELP_DEFAULT, ...own };
}

/**
 * Check the setting material_help: { MATERIAL: text } with short texts, key in capital letters.
 * @param {unknown} value
 * @returns {Record<string, string>}
 */
export function materialHelpNormalize(value) {
  /** @type {Record<string, string>} */
  const out = {};
  const entries = value && typeof value === 'object' ? Object.entries(value).slice(0, MAX_HELP_ENTRIES) : [];
  for (const [k, v] of entries) {
    const key = cutText(String(k).trim().toUpperCase().replace(/[^\p{L}\p{N} +-]/gu, ''), 30);
    if (key) out[key] = cutText(String(v ?? '').trim(), MAX_HELP_TEXT);
  }
  return out;
}

/** Check a purpose (unknown = none). @param {unknown} key @returns {string|null} */
export const purposeOut = (key) => {
  // an older page may still send the German word of the purpose: the table of the wire translates it
  const word = typeof key === 'string' ? /** @type {{ purpose: string }} */ (valuesFromWire10({ purpose: key })).purpose : key;
  return USE_PURPOSES.some((z) => z.key === word) ? String(word) : null;
};

/** Text of a use case. @param {unknown} key @returns {string|null} */
export const purposeText = (key) => (USE_PURPOSES.find((z) => z.key === key) || { text: null }).text;

/**
 * Existing materials that fit the purpose – in the order of the recommendation (USE_PURPOSES.materials), within a
 * kind as present. The first one is the recommendation. Unknown purpose or "please advise": empty.
 * @param {unknown} purpose key from USE_PURPOSES
 * @param {string[]} present names of the materials in stock
 * @returns {string[]}
 */
export function fittingMaterials(purpose, present) {
  const entry = USE_PURPOSES.find((z) => z.key === purpose);
  if (!entry) return [];
  return entry.materials.flatMap((kind) => present.filter((name) => baseKindFrom(name) === kind));
}

/**
 * Material selection for a purpose for the guest page and admin form (both only display what is decided here):
 * fitting = on top, the first one recommended and preselected; others = behind "show other materials". Without a fitting material
 * (no purpose, "please advise" or none of them in stock) fitting is empty – then both show all, nothing preselected.
 * @param {unknown} purpose key from USE_PURPOSES
 * @param {string[]} present names of the materials in stock
 * @returns {{ fitting: string[], others: string[], recommended: string|null, none_fitting: boolean }} none_fitting: the purpose would have materials, none in stock
 */
export function materialSelection(purpose, present) {
  const fitting = fittingMaterials(purpose, present);
  const entry = USE_PURPOSES.find((z) => z.key === purpose);
  return { fitting, others: present.filter((name) => !fitting.includes(name)), recommended: fitting[0] || null,
    none_fitting: !!entry && entry.materials.length > 0 && !fitting.length };
}
