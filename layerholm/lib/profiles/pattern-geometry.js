// Color swatch tiles (single color, printed in the color of the spool): 50 × 26 mm, 2 mm thick, four steps below
// 0.4 / 0.8 / 1.2 / 1.6 mm (how opaque is the color?), raised text 0.6 mm above, hole for threading; optionally
// a field with a recess for an NFC sticker on the right.
// Entry point: swatchParts (parts for lib/library/model-3mf.js). Used by lib/labels/label-sheet.js (3MF of the color swatches).
// Coordinates: x to the right, y to the back (up in the top view), z upwards.
import { FONT_ROWS, fontText, labelPixelRow } from '../labels/pixel-font.js';
import { box, pixelRuns } from './basic-shapes.js';

/** @typedef {import('./basic-shapes.js').Shape} Shape */
/** @typedef {import('./basic-shapes.js').Parts} Parts */

const SWATCH = { W: 50, H: 26, T: 2.0, textT: 0.6, stepDepth: 8, nfcW: 28 };
const SWATCH_STEPS = [0.4, 0.8, 1.2, 1.6];
const SWATCH_MAX_LINES = 3;
const SWATCH_PIXEL = 0.42;
const SWATCH_TEXT_X0 = 8;
const SWATCH_TEXT_TOP = 19.4;

/** Raised text: up to three lines, first line on top; only dark runs become boxes. @param {string[]} lines @returns {Shape[]} */
function swatchLabelShapes(lines) {
  const { W, T, textT } = SWATCH;
  const px = SWATCH_PIXEL, lineGap = 2 * px;
  const maxChars = Math.floor((W - SWATCH_TEXT_X0 - 1 + px) / (6 * px));
  const shapes = [];
  let yTop = SWATCH_TEXT_TOP;
  for (const raw of lines.map(fontText).filter(Boolean).slice(0, SWATCH_MAX_LINES)) {
    const label = raw.slice(0, maxChars);
    for (let r = 0; r < FONT_ROWS; r++) {
      const y1 = yTop - r * px, y0 = y1 - px;
      pixelRuns(labelPixelRow(label, r), SWATCH_TEXT_X0, px).forEach(([x0, x1, isDark]) => { if (isDark) shapes.push(box(x0, y0, T - 0.01, x1, y1, T + textT)); });
    }
    yTop -= FONT_ROWS * px + lineGap;
  }
  return shapes;
}

/** Color swatch tile in the color of the spool. @param {{ lines?: string[], nfc?: boolean }} options @returns {Parts} */
export function swatchParts({ lines = [], nfc = false }) {
  const { W, H, T, textT, stepDepth } = SWATCH;
  const out = [];
  // Steps at the front (y 0…stepDepth)
  SWATCH_STEPS.forEach((t, i) => out.push(box((i * W) / 4, 0, 0, ((i + 1) * W) / 4, stepDepth, t)));
  // Plate with a 4 × 4 mm hole at the top left (x 2…6, y 20…24)
  out.push(box(0, stepDepth, 0, W, 20, T), box(0, 20, 0, 2, 24, T), box(6, 20, 0, W, 24, T), box(0, 24, 0, W, H, T));
  // NFC: a field 28 × 26 mm attached on the right with a recess 26 × 26 × 0.6 mm for the sticker (Ø 25 mm)
  if (nfc) {
    const x0 = W, x1 = W + SWATCH.nfcW, pocketDepth = 0.6, rim = 1;
    const pocketFloor = T - pocketDepth;
    // rims left and right only: the plate is 26 mm high, so a rim above and below would leave 24 mm and the 25 mm sticker would not lie flat
    out.push(box(x0, 0, 0, x1, H, pocketFloor));
    out.push(box(x1 - rim, 0, pocketFloor - 0.01, x1, H, T), box(x0, 0, pocketFloor - 0.01, x0 + rim, H, T));
  }
  out.push(...swatchLabelShapes(lines));
  return { white: out, black: [], size: [nfc ? W + SWATCH.nfcW : W, H, T + textT] };
}
