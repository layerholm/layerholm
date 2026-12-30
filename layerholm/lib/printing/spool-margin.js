// The reserve on a spool's remaining weight ("is this spool enough?"): one rule for the server (print-start-check.js) and the browser
// (public/companion.js). The browser gets the source text via /gen/rules.js (lib/http/static.js), hence no imports.

/** Factor on the need: 3 % for inaccuracy of the remaining weight */
export const SAFETY_FACTOR = 1.03;
/** Grams on top of the need: purging */
export const SAFETY_EXTRA_G = 5;

/**
 * Returns the need with a safety margin.
 * @param {number} grams need
 * @returns {number} need with a safety margin
 */
export const withSafetyMargin = (grams) => grams * SAFETY_FACTOR + SAFETY_EXTRA_G;

/** Source text for the browser (part of /gen/rules.js): the same rule as above. @returns {string} */
export function spoolMarginScript() {
  return `const SAFETY_FACTOR = ${SAFETY_FACTOR}, SAFETY_EXTRA_G = ${SAFETY_EXTRA_G};\nconst withSafetyMargin = ${withSafetyMargin};\n`;
}
