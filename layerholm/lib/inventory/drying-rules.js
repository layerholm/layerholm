// How long an open spool may lie without drying – server (lib/inventory/drying-advice.js: message "drying recommended")
// and browser (public/stock.js: hint "drying_log" in stock) use the same table and function (was duplicated before).
// The browser gets the source text via the generated script /gen/rules.js (lib/http/static.js). Hence: no imports,
// the function uses only its arguments and MATERIAL_WEEKS.

// Weeks after which an open spool should be dried again (otherwise the setting "drying_weeks")
/** @type {Array<[string, number]>} very moisture-sensitive: flexible, water-soluble, nylon (PAHT, PEBA: check run 9, F9-05) */
const TO_ONE_WEEK = [['tpu', 1], ['tpe', 1], ['peba', 1], ['pva', 1], ['bvoh', 1], ['pa', 1], ['nylon', 1], ['ppa', 1], ['paht', 1]];
/** @type {Array<[string, number]>} [material, weeks] */
export const MATERIAL_WEEKS = [...TO_ONE_WEEK, ['pc', 2], ['petg', 4], ['pet', 4], ['asa', 6], ['abs', 6]];

/**
 * Weeks an open spool of this material may lie without drying.
 * @param {unknown} material material (words are compared individually, "PLA-CF" → "pla", "cf")
 * @param {number} fallbackWeeks value for materials without an entry of their own
 * @returns {number}
 */
export function matWeeks(material, fallbackWeeks) {
  const words = String(material || '').toLowerCase().split(/[^a-z]+/);
  for (const [key, weeks] of MATERIAL_WEEKS) if (words.includes(key)) return weeks;
  return fallbackWeeks;
}

/** Source text for the browser (part of /gen/rules.js): the same table and function as above. @returns {string} */
export function dryingRulesScript() {
  return `const MATERIAL_WEEKS = ${JSON.stringify(MATERIAL_WEEKS)};\n${matWeeks}\n`;
}
