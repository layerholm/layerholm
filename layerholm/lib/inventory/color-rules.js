// Color rules for server AND browser (check run 7, J7-6: they were duplicated in server and UI). There is ONE formula for the
// color distance: the perceived distance ("redmean", weighted by color perception – green counts more because the eye is
// more sensitive there). Until Dec 1 the printer matched spools by the plain RGB distance; then e.g. black and
// dark green counted as "the same color" (decision Dec 1: switched to the perceived formula).
// The thresholds are chosen so that gray gradations are rated as before (perceived ≈ 1.73 × RGB); otherwise the verdict differs
// only where the eye sees differently from the plain RGB calculation.
// The browser gets the same source text via /gen/rules.js (colorRulesScript below, server.js) – hence pure functions without imports.

/** “almost equal”: color search in stock, RFID spool recognized again (previously RGB 25) */
export const COLOR_SAME_DISTANCE = 40;
/** "the same spool": replacement spool, print start check, print file "same color" (formerly RGB 40) */
export const COLOR_SAME_SPOOL_GAP = 70;
/** "fits the print": queue, sending to the printer (AMS slot), AMS view "color differs" (formerly RGB 70 or 60;
 *  for gray, RGB 70 corresponds to a perceived distance of ≈ 121) */
export const COLOR_PRINT_FITS_DISTANCE = 120;
/** "similar" – the same everywhere: color search, palette, guest wish "is in stock" (decision Nov 30, check run 6 F5-5),
 *  print file "similar" and RFID link (formerly RGB 90 or 80) */
export const COLOR_SIMILAR_DISTANCE = 110;

/** Color code "#rrggbb…" (rest like alpha is ignored) as [r, g, b]; invalid → null. @param {unknown} hex @returns {[number, number, number]|null} */
export function colorRgb(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/**
 * Perceived color distance ("redmean") of two RGB colors – small = similar, 0 = equal, ~765 = maximum.
 * @param {number[]} a [r, g, b]
 * @param {number[]} b [r, g, b]
 * @returns {number}
 */
export function colorDistancePerceived(a, b) {
  const rm = (a[0] + b[0]) / 2, dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

/**
 * Perceived distance of two color codes; null without a valid color.
 * @param {unknown} a color code
 * @param {unknown} b color code
 * @returns {number|null}
 */
export function colorDistanceHex(a, b) {
  const x = colorRgb(a), y = colorRgb(b);
  return x && y ? colorDistancePerceived(x, y) : null;
}

/** Source text for the browser: thresholds and the same functions as above. @returns {string} */
export function colorRulesScript() {
  const thresholds = { COLOR_SAME_DISTANCE, COLOR_SAME_SPOOL_GAP, COLOR_PRINT_FITS_DISTANCE, COLOR_SIMILAR_DISTANCE };
  return Object.entries(thresholds).map(([name, value]) => `const ${name} = ${value};\n`).join('')
    + `${colorRgb}\n${colorDistancePerceived}\n${colorDistanceHex}\n`;
}
