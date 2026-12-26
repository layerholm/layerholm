// QR lid for the spool hub hole (standard Ø 55): dimensions per hole size and the printable parts (disc with QR code and
// number in the color layer, springy fingers with a latch bump, optionally a ring for an NFC sticker).
// Entry points: capParts (parts for lib/library/model-3mf.js and lib/labels/preview-svg.js), capGeo (dimensions), CAP_GET (allowed hole sizes).
// Used by lib/library/lid.js (3MF of the lids) and lib/labels/compartment-labels.js (preview).
import { qrMatrix, qrRowWithQuietZone } from '../util/qr.js';
import { FONT_ROWS, fontText, labelPixelRow, labelWidthPixels } from '../labels/pixel-font.js';
import { HttpError } from '../http/http-error.js';
import { COLOR_LAYER, NFC_POCKET, orient, pixelRuns, prismZ, sweep } from '../profiles/basic-shapes.js';

/** @typedef {import('../profiles/basic-shapes.js').MeshShape} MeshShape */
/** @typedef {import('../profiles/basic-shapes.js').Parts} Parts */

// ---------------------------------------------------------------- QR lid for the spool hub hole (Ø 55)
// Round disc with a QR code that sits flush in the hub hole (nothing sticks out, so it suits the AMS).
// Printed with the QR side down; above it 8 springy fingers with a latch bump that clamp in the hole.
// Other hub holes (large spools): disc and QR field grow/shrink with them, fingers and bump stay the same.
// Known sizes: 1 kg (Bambu, Polymaker, eSun …) and Polymaker 3 kg Ø 55 · Sunlu 3 kg Ø 63 · Polymaker 5 kg Ø 32.
export const CAP_GET = { min: 30, max: 80, std: 55 };
// Below this hole diameter the number is dropped so the QR code stays large enough for the 0.4 nozzle
const CAP_SMALL_GET = 45;
const CAP_STRIP_MAX_HEIGHT = 1.0; // edge strips at most 1 mm high → the circle edge is approximated smoothly
/** Lid rim inside the hole (mm per side) */
const CAP_RAND = 0.25;
/** Radius for the standard hole (Ø 55 / 2 − CAP_RAND): reference for the scale s, all dimensions below apply to Ø 55 */
const CAP_R_STD = CAP_GET.std / 2 - CAP_RAND;
const CAP_TEXT_GAP = 1.2;         // gap QR field → number
const CAP_BUMP_START_BELOW_TOP = 4.2;

/**
 * Dimensions of the lid (mm).
 * @typedef {object} CapGeometry
 * @property {number} hole hole diameter
 * @property {number} R disc radius
 * @property {number} T disc thickness including color layer
 * @property {number} fingerH finger height above the disc
 * @property {number} ro finger outer radius
 * @property {number} wall wall thickness of the fingers
 * @property {number} bump bump beyond the fingers
 * @property {number} fingers number of fingers
 * @property {number} gapMm gap between the fingers
 * @property {number} qr QR field including quiet zone
 * @property {number} qrY0 top edge of the QR field (from the center, positive downwards)
 * @property {number} textW space for the number (0 = without)
 * @property {number} quiet quiet zone (modules)
 */

/**
 * Dimensions of the lid for a hub hole.
 * @param {number|string} [get] hole diameter in mm (limited to CAP_GET.min … max)
 * @returns {CapGeometry}
 */
export function capGeo(get = CAP_GET.std) {
  const h = Math.min(CAP_GET.max, Math.max(CAP_GET.min, Number(get) || CAP_GET.std));
  const R = h / 2 - CAP_RAND, s = R / CAP_R_STD;
  // small holes (5 kg spools, Ø 32): without number, QR as large as possible (dots would otherwise be too fine for the 0.4 nozzle)
  if (h < CAP_SMALL_GET) {
    const q = 2 * R * 0.7;
    return { hole: h, R, T: 1.6, fingerH: 8, ro: R - 0.35, wall: 1.7, bump: 1.25, fingers: 6, gapMm: 3, qr: q, qrY0: -q / 2, textW: 0, quiet: 1 };
  }
  return {
    quiet: 2,
    hole: h,
    R,               // disc 0.5 mm smaller than the hole (Ø 54.5 for hole 55)
    T: 1.6,          // disc thickness including 0.6 mm color layer
    fingerH: 8,      // fingers above the disc
    ro: R - 0.35, wall: 1.7, // finger outside / wall thickness (a bit stiffer)
    bump: 1.25,      // bump 1.25 mm beyond the fingers (hole 55: Ø 56.3) → clamps tight (0.95 mm sat too loose)
    fingers: 8, gapMm: 3,
    qr: 34 * s,      // QR field including quiet zone (mm) – 34 for hole 55
    qrY0: -20 * s,   // top edge of the QR field (from the center, positive downwards)
    textW: 28 * s,   // space for the number below the code
  };
}

/** Outer radius of the NFC ring: stays 0.35 mm inside the fingers. @param {CapGeometry} cap @returns {number} */
const capNfcRingOuter = (cap) => cap.ro - cap.wall - 0.35;

/**
 * Half chord length of the disc at height y (from the center).
 * @param {number} R disc radius
 * @param {number} y
 * @returns {number}
 */
const capHalfWidth = (R, y) => Math.sqrt(Math.max(0, R * R - y * y));

/**
 * Point relative to the disc center in part coordinates (the center lies at (R, R)).
 * @param {number} R
 * @param {number} x
 * @param {number} y
 * @returns {[number, number]}
 */
const capPoint = (R, x, y) => [R + x, R + y];

/**
 * Strip of the lid face: from y0 to y1, containing runs [x0, x1, dark] (empty = all white).
 * @typedef {{ y0: number, y1: number, runs: Array<[number, number, boolean]> }} CapStrip
 */

/**
 * Append empty (pure white) strips between y0 and y1, at most CAP_STRIP_MAX_HEIGHT high.
 * @param {CapStrip[]} strips
 * @param {number} y0
 * @param {number} y1
 * @returns {void}
 */
function pushBlankStrips(strips, y0, y1) {
  const count = Math.max(1, Math.ceil((y1 - y0) / CAP_STRIP_MAX_HEIGHT));
  for (let i = 0; i < count; i++) strips.push({ y0: y0 + ((y1 - y0) * i) / count, y1: y0 + ((y1 - y0) * (i + 1)) / count, runs: [] });
}

/**
 * Splits the lid face from top to bottom into strips: edge, QR rows, gap, text rows, edge.
 * @param {CapGeometry} cap
 * @param {boolean[][]} qr
 * @param {number} moduleSize
 * @param {string} label number ('' = without)
 * @returns {CapStrip[]}
 */
function capStrips(cap, qr, moduleSize, label) {
  const { R, quiet } = cap;
  const cells = qr.length + 2 * quiet;
  const px = label ? Math.min(Math.min(1.0, cap.textW / 28), cap.textW / labelWidthPixels(label)) : 0;
  const qrX0 = -cap.qr / 2, qrY0 = cap.qrY0, qrY1 = qrY0 + cap.qr;
  const textY0 = qrY1 + CAP_TEXT_GAP, textY1 = textY0 + FONT_ROWS * px;
  const textWidth = label ? labelWidthPixels(label) * px : 0;
  const textX0 = -textWidth / 2;
  const strips = [];
  pushBlankStrips(strips, -R, qrY0);
  for (let r = 0; r < cells; r++) {
    strips.push({ y0: qrY0 + r * moduleSize, y1: qrY0 + (r + 1) * moduleSize, runs: pixelRuns(qrRowWithQuietZone(qr, quiet, r), qrX0, moduleSize) });
  }
  if (!label) {
    pushBlankStrips(strips, qrY1, R);
    return strips;
  }
  pushBlankStrips(strips, qrY1, textY0);
  for (let r = 0; r < FONT_ROWS; r++) {
    strips.push({ y0: textY0 + r * px, y1: textY0 + (r + 1) * px, runs: pixelRuns(labelPixelRow(label, r), textX0, px) });
  }
  pushBlankStrips(strips, textY1, R);
  return strips;
}

/**
 * Color layer (Z 0 … color layer height): per strip white edges up to the circle, between them the runs black/white.
 * @param {CapStrip[]} strips
 * @param {number} R
 * @returns {{ white: MeshShape[], black: MeshShape[] }}
 */
function capFaceShapes(strips, R) {
  const white = [], black = [];
  const colorT = COLOR_LAYER;
  const half = (y) => capHalfWidth(R, y);
  const at = (x, y) => capPoint(R, x, y);
  for (const { y0, y1, runs } of strips) {
    if (!runs.length) {
      white.push(prismZ([at(-half(y0), y0), at(half(y0), y0), at(half(y1), y1), at(-half(y1), y1)], 0, colorT));
      continue;
    }
    const runsStart = runs[0][0], runsEnd = runs[runs.length - 1][1];
    white.push(prismZ([at(-half(y0), y0), at(runsStart, y0), at(runsStart, y1), at(-half(y1), y1)], 0, colorT));
    white.push(prismZ([at(runsEnd, y0), at(half(y0), y0), at(half(y1), y1), at(runsEnd, y1)], 0, colorT));
    for (const [x0, x1, isDark] of runs) (isDark ? black : white).push(prismZ([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], 0, colorT));
  }
  return { white, black };
}

/**
 * Disc above the color layer, with the same edge points as the strips so everything is flush.
 * @param {CapStrip[]} strips
 * @param {number} R
 * @param {number} thickness
 * @returns {MeshShape|null}
 */
function capDiscShape(strips, R, thickness) {
  const ys = [...new Set(strips.flatMap((s) => [s.y0, s.y1]).map((v) => Math.round(v * 1e6) / 1e6))].sort((p, q) => p - q);
  const outline = [
    ...ys.map((y) => capPoint(R, capHalfWidth(R, y), y)),
    ...ys.slice().reverse().map((y) => capPoint(R, -capHalfWidth(R, y), y)),
  ];
  return prismZ(outline, COLOR_LAYER - 0.01, thickness);
}

/**
 * NFC: on the inside a 0.5 mm high ring around an area of Ø 25.9, where the sticker (Ø 25 mm) sits flush.
 * @param {CapGeometry} cap
 * @returns {MeshShape[]}
 */
function capNfcRingShapes(cap) {
  const { R, T } = cap;
  const outer = capNfcRingOuter(cap);
  /** @type {Array<[number, number]>} */
  const ring = [[NFC_POCKET.r, T - 0.01], [outer, T - 0.01], [outer, T + NFC_POCKET.depth], [NFC_POCKET.r, T + NFC_POCKET.depth]];
  const shapes = [];
  for (let s = 0; s < 8; s++) shapes.push(sweep(ring, (s * Math.PI) / 4, ((s + 1) * Math.PI) / 4, R, R, 6));
  return shapes;
}

/**
 * Fingers with a latch bump (bump below 45° outwards, above 45° back, printable without support).
 * @param {CapGeometry} cap
 * @param {number} fingerTop top edge of the fingers
 * @returns {MeshShape[]}
 */
function capFingerShapes(cap, fingerTop) {
  const { R, T, ro, wall, bump } = cap;
  const ri = ro - wall;
  const bumpStart = fingerTop - CAP_BUMP_START_BELOW_TOP;
  const gapAngle = cap.gapMm / ro, span = (2 * Math.PI) / cap.fingers;
  const shapes = [];
  for (let f = 0; f < cap.fingers; f++) {
    const a0 = f * span + gapAngle / 2, a1 = (f + 1) * span - gapAngle / 2;
    shapes.push(sweep([[ri, T - 0.01], [ro, T - 0.01], [ro, fingerTop], [ri, fingerTop]], a0, a1, R, R));
    shapes.push(sweep([[ro - 0.01, bumpStart], [ro + bump, bumpStart + bump], [ro + bump, fingerTop - 1.6], [ro - 0.01, fingerTop - 0.6]], a0, a1, R, R));
  }
  return shapes;
}

/**
 * QR lid for the hub hole of a spool.
 * @param {{ url: string, text?: string, nfc?: boolean, hole?: number }} options
 * @returns {Parts}
 * @throws {HttpError} (status 400) if the hole is too small for an NFC sticker
 */
export function capParts({ url, text, nfc = false, hole: get = CAP_GET.std }) {
  const cap = capGeo(get);
  if (nfc && capNfcRingOuter(cap) < NFC_POCKET.r + 0.3) throw new HttpError(400, 'Für NFC-Aufkleber ist das Nabenloch zu klein (mindestens 32 mm)');
  const qr = qrMatrix(url);
  const moduleSize = cap.qr / (qr.length + 2 * cap.quiet);
  const label = cap.textW > 0 ? fontText(text || '') : '';
  const strips = capStrips(cap, qr, moduleSize, label);
  const { white, black } = capFaceShapes(strips, cap.R);
  white.push(capDiscShape(strips, cap.R, cap.T));
  if (nfc) white.push(...capNfcRingShapes(cap));
  const fingerTop = cap.T + cap.fingerH;
  white.push(...capFingerShapes(cap, fingerTop));
  return { white: white.filter(Boolean).map(orient), black: black.filter(Boolean).map(orient), size: [2 * cap.R, 2 * cap.R, fingerTop], modules: qr.length, module: moduleSize };
}
