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

/**
 * Hue name from hue and lightness.
 * @param {number} hue hue 0–360°
 * @param {number} lightness lightness 0–1
 * @returns {string}
 */
function hueName(hue, lightness) {
  if (hue < 15 || hue >= 345) return lightness < 0.3 ? 'Dunkelrot' : 'Rot';
  if (hue < 40) return lightness < 0.35 ? 'Braun' : 'Orange';
  if (hue < 65) return 'Gelb';
  if (hue < 160) return lightness < 0.3 ? 'Dunkelgrün' : 'Grün';
  if (hue < 200) return 'Türkis';
  if (hue < 250) return lightness < 0.3 ? 'Dunkelblau' : 'Blau';
  if (hue < 290) return 'Lila';
  return 'Pink';
}

/**
 * Color name from the color value (German, coarse): for a filament the app has no name for.
 * @param {string} hex color value
 * @returns {string} '' for an invalid value
 */
export function colorName(hex) {
  const channels = colorRgb(hex);
  if (!channels) return '';
  const [r, g, b] = channels.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const lightness = (max + min) / 2, chroma = max - min;
  // hardly any color share: achromatic
  if (chroma < 0.08) return lightness > 0.85 ? 'Weiß' : lightness < 0.15 ? 'Schwarz' : 'Grau';
  let hue = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  hue = (hue * 60 + 360) % 360;
  return hueName(hue, lightness);
}

/** A spool colour that says several colours, by its name. */
const MULTI_COLOR_RE = /multi|mehrfarb|rainbow|regenbogen|gradient|verlauf|dual|tri.?colou?r|[\x2f+]/i;
/** A see-through colour, by its name. */
const CLEAR_COLOR_RE = /transparent|translu|durchsichtig|\bklar\b|\bclear\b/i;

/**
 * Colour group of a spool for sorting and alarms: the coarse colour, dark shades with their base colour, and „Transparent“, „Mehrfarbig“, „Natur“ by name.
 * @param {unknown} hex colour value, may be empty
 * @param {unknown} name colour name
 * @returns {string} '' = nothing known
 */
export function colorGroup(hex, name) {
  const text = String(name || '');
  if (MULTI_COLOR_RE.test(text)) return 'Mehrfarbig';
  if (CLEAR_COLOR_RE.test(text) || /^#?[0-9a-f]{6}00$/i.test(String(hex || ''))) return 'Transparent';
  if (/\bnatur|\bnatural\b/i.test(text)) return 'Natur';
  return colorName(String(hex || '')).replace(/^Dunkel(.)/, (_, first) => first.toUpperCase());
}

/** Order of the colour gradient: the rainbow, then white to black, clear, several colours. Also the colours an alarm can name. */
export const COLOR_FLOW = ['Rot', 'Orange', 'Braun', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Lila', 'Pink', 'Weiß', 'Natur', 'Grau', 'Schwarz', 'Transparent',
  'Mehrfarbig'];

/**
 * Sort key along the colour gradient: group first, inside a group from light to dark. Unknown colours come last.
 * @param {unknown} hex colour value, may be empty
 * @param {unknown} name colour name
 * @returns {number}
 */
export function colorFlowRank(hex, name) {
  const place = COLOR_FLOW.indexOf(colorGroup(hex, name));
  const channels = colorRgb(hex);
  const LUMA = [0.299, 0.587, 0.114], WHITEST = 255, GROUP_STEP = 1000;
  const light = channels ? LUMA.reduce((sum, share, i) => sum + share * channels[i], 0) : 0;
  return (place < 0 ? COLOR_FLOW.length : place) * GROUP_STEP + Math.round(WHITEST - light);
}

/**
 * Name of a colour as the stock calls it: the name of the spool that looks (almost) the same, otherwise the coarse one.
 * @param {string} hex color value
 * @param {Iterable<{ color?: string|null, color_hex?: string|null }>} spools
 * @returns {string} '' for an invalid value
 */
export function colorNameLike(hex, spools) {
  let name = '', gap = COLOR_SAME_DISTANCE;
  for (const s of spools) {
    // "#rrggbb00" is a clear spool: its colour says nothing
    if (!s.color || /^#?[0-9a-f]{6}00$/i.test(s.color_hex || '')) continue;
    const distance = colorDistanceHex(hex, s.color_hex);
    if (distance !== null && (distance < gap || (distance === gap && name && s.color < name))) { name = s.color; gap = distance; }
  }
  return name || colorName(hex);
}

/**
 * colorNameLike for a whole list: the colours of the stock are read once, with the first name asked for.
 * @param {{ prepare: (sql: string) => { all: () => any[] } }} db
 * @returns {(hex: string) => string}
 */
export function stockColorNames(db) {
  /** @type {any[]|undefined} */
  let spools;
  return (hex) => colorNameLike(hex, spools ??= db.prepare("SELECT DISTINCT color, color_hex FROM spools WHERE COALESCE(color, '') <> '' AND color_hex IS NOT NULL").all());
}

/** Source text for the browser: thresholds and the same functions as above. @returns {string} */
export function colorRulesScript() {
  const thresholds = { COLOR_SAME_DISTANCE, COLOR_SAME_SPOOL_GAP, COLOR_PRINT_FITS_DISTANCE, COLOR_SIMILAR_DISTANCE };
  const fixed = `const MULTI_COLOR_RE = ${MULTI_COLOR_RE};\nconst CLEAR_COLOR_RE = ${CLEAR_COLOR_RE};\nconst COLOR_FLOW = ${JSON.stringify(COLOR_FLOW)};\n`;
  return Object.entries(thresholds).map(([name, value]) => `const ${name} = ${value};\n`).join('') + fixed
    + `${colorRgb}\n${colorDistancePerceived}\n${colorDistanceHex}\n${hueName}\n${colorName}\n${colorNameLike}\n${colorGroup}\n${colorFlowRank}\n`;
}
