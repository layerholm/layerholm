// 5×7 pixel font for everything printed as cuboids: compartment holders (lib/inventory/slot-holder.js), QR lids
// (lib/library/lid-geometry.js), color samples (lib/profiles/pattern-geometry.js) and
// the compartment number on own clips (lib/inventory/own-clip.js). Plus the twelve triangles of a cuboid, from which both build their meshes.

export const FONT = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'], ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'], '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'], D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'], H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'], J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'], L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], N: ['10001', '10001', '11001', '10101', '10011', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'], V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'], X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'], Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

/** Rows per character (font pixels). */
export const FONT_ROWS = 7;
/** Width of a character plus one light column of spacing (font pixels). */
const FONT_CHAR_STEP = 6;
/** Punctuation that the compartment number on own clips does not show (only digits, letters and minus there). */
const ONLY_LABEL = new Set([' ', '.', '/']);

/** Umlauts of the pixel font: the letter without dots. @type {Record<string, string>} */
const FONT_UMLAUTS = { '\u00c4': 'A', '\u00d6': 'O', '\u00dc': 'U' };

/** Text for the pixel font of the labels: capital letters, umlauts without dots, only characters of the font. @param {unknown} text @returns {string} */
export const fontText = (text) => [...String(text).toUpperCase().replace(/[\u00c4\u00d6\u00dc]/g, (c) => FONT_UMLAUTS[c])].filter((c) => FONT[c]).join('');

/**
  * Text for the compartment number on own clips: capital letters, only digits, letters and minus (umlauts are dropped).
 * @param {unknown} text
 * @returns {string}
 */
export const clipFontText = (text) => [...String(text || '').toUpperCase()].filter((c) => FONT[c] && !ONLY_LABEL.has(c)).join('');

/** Width of a text in font pixels: 5 per character plus 1 pixel spacing between them. @param {string} label @returns {number} */
export const labelWidthPixels = (label) => label.length * FONT_CHAR_STEP - 1;

/**
  * One pixel row (0 … 6) of a text in the 5×7 font, with a light column between the characters.
 * @param {string} label
 * @param {number} rowIndex
 * @returns {boolean[]}
 */
export function labelPixelRow(label, rowIndex) {
  const row = [];
  [...label].forEach((ch, i) => {
    row.push(...FONT[ch][rowIndex].split('').map((b) => b === '1'));
    if (i < label.length - 1) row.push(false);
  });
  return row;
}

/** Twelve triangles of a cuboid (corners 0–3 bottom, 4–7 top), normals pointing outward. */
export const BOX_TRIANGLES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
