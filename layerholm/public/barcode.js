'use strict';
/* Barcode reader for EAN-13 / EAN-8 / UPC-A and Code 128 (retailer/Amazon labels) from a photo (e.g. a filament box).
   Reads many horizontal and vertical lines through the image, converts light/dark into bar widths
   and searches them for the EAN pattern (guard bars 101, middle 01010, check digit). No library needed. */
// Prefix: bc (barcode) – global names of this file are called bc… or BC_… (tools/global-names.mjs checks this)

/**
 * One possible digit for 4 measured bar widths.
 * @typedef {object} BcDigitMatch
 * @property {number} d  digit 0–9
 * @property {'L'|'G'|'R'} kind  code set (L/G left, R right)
 * @property {number} err  deviation from the pattern (smaller = better)
 */
/**
 * Grayscale image for the line scan.
 * @typedef {{ gray: Uint8Array, w: number, h: number }} BcGrayImage
 */

const BC_EAN_L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map((s) => [...s].map(Number));
const BC_EAN_G = ['1123', '1222', '2212', '1141', '2311', '1321', '4111', '2131', '3121', '2113'].map((s) => [...s].map(Number));
const BC_EAN_FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

// Structure of an EAN code in bars/gaps ("runs") and modules (narrowest bar width)
const BC_EAN_EDGE_RUNS = 3;        // guard 101
const BC_EAN_CENTER_RUNS = 5;      // center guard 01010
const BC_EAN_RUNS_PER_DIGIT = 4;
const BC_EAN_MODULES_PER_DIGIT = 7;
const BC_EAN_GUARD_MODULES = 11;   // const BC_EAN_GUARD_MODULES = 11;   // 3 + 5 + 3 modules of the guard and middle bars
const BC_EAN13_HALF = 6;           // const BC_EAN13_HALF = 6;           // digits per half in EAN-13
const BC_EAN8_HALF = 4;            // … for EAN-8
const BC_GUARD_MIN = 0.4;          // allowed width of a guard bar in modules
const BC_GUARD_MAX = 1.9;
const BC_EDGE_WEIGHT = 0.25;       // const BC_EDGE_WEIGHT = 0.25;       // weight of the single widths relative to the edge-to-edge distances
const BC_SECOND_BEST_GAP = 0.6;    // const BC_SECOND_BEST_GAP = 0.6;    // the second-best digit counts as "almost as good" if it is at most this much worse
const BC_EAN_QUIET_MODULES = 4;    // light quiet zone before the code
const BC_EAN_MAX_ERR = 1.6;
const BC_EAN_MAX_ERR_BLURRED = 1.25;

const BC_C128_MODULES = 11;        // modules per Code-128 character
const BC_C128_RUNS = 6;            // const BC_C128_RUNS = 6;            // bars + gaps per character
const BC_C128_START_A = 103;
const BC_C128_START_B = 104;
const BC_C128_START_C = 105;
const BC_C128_STOP = 106;
const BC_C128_MAX_SYMBOLS = 48;
const BC_C128_QUIET_MODULES = 2;   // label printers often leave only 2–3 modules of margin
const BC_C128_MIN_LENGTH = 4;
const BC_C128_MAX_ERR = 2.2;       // const BC_C128_MAX_ERR = 2.2;       // generous per character – protection against misreads via checksum and several lines
const BC_C128_MARK = '#';          // const BC_C128_MARK = '#';          // marks Code 128 hits in the vote list (pick() removes it again)

const BC_MIN_CONTRAST = 40;        // less difference light/dark: no bars in this row
const BC_MIN_LOCAL_CONTRAST = 30;
const BC_SCAN_SIDES = [1400, 2600, 4200]; // const BC_SCAN_SIDES = [1400, 2600, 4200]; // small codes on large photos need the full resolution
const BC_SCAN_LINES = 140;         // const BC_SCAN_LINES = 140;         // many lines, so that narrow codes are hit too
// Rotation search: phone photos are rarely straight – purely horizontal/vertical lines miss a code that lies 15–35° tilted.
// The image is therefore rotated by these angles (degrees) and rescanned; first the coarse steps, then the intermediate angles.
const BC_ROTATE_ANGLES = [15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 8, -8, 22, -22, 37, -37, 52, -52, 67, -67];
const BC_ROTATE_SIDE = 1400;       // const BC_ROTATE_SIDE = 1400;       // longest side when rotating (time versus sharpness)
const BC_HALF_TURN = 180;          // degrees
const BC_WHITE = 255;              // const BC_WHITE = 255;              // brightness of the white border when rotating
const BC_ROTATE_MODES = [0, 1];    // const BC_ROTATE_MODES = [0, 1];    // threshold kinds when rotating (mode 2 brings little here but costs time)

/**
 * Deviation of measured widths (normalized to `modules`) from a pattern.
 * Mainly edge-to-edge distances count – they stay the same when bars are printed or exposed too thick/thin.
 * pairCount: how many edge-to-edge pairs count (EAN: all 3, Code 128: only the first 4 of 5).
 * @param {number[]} normalized widths normalized to modules
 * @param {number[]} pattern target pattern in modules
 * @param {number} pairCount
 * @returns {number} error measure
 */
function bcPatternError(normalized, pattern, pairCount) {
  let err = 0;
  for (let k = 0; k < pairCount; k++) err += Math.abs(normalized[k] + normalized[k + 1] - pattern[k] - pattern[k + 1]);
  for (let k = 0; k < pattern.length; k++) err += BC_EDGE_WEIGHT * Math.abs(normalized[k] - pattern[k]);
  return err;
}

/**
 * 4 bar widths → possible digits (L, G or R code), best first, with error measure.
 * @param {number[]} runs 4 Strichbreiten in Pixeln
 * @param {Array<[BcDigitMatch['kind'], number[][]]>} sets code sets as [kind, pattern per digit]
 * @returns {BcDigitMatch[]}
 */
function bcMatchDigits(runs, sets) {
  const total = runs[0] + runs[1] + runs[2] + runs[3];
  const normalized = runs.map((r) => (r * BC_EAN_MODULES_PER_DIGIT) / total);
  /** @type {BcDigitMatch[]} */
  const all = [];
  for (const [kind, set] of sets) {
    for (let digit = 0; digit < 10; digit++) all.push({ d: digit, kind, err: bcPatternError(normalized, set[digit], 3) });
  }
  return all.sort((a, b) => a.err - b.err);
}
/**
 * Does the EAN check digit (last position) match?
 * @param {number[]} digits all digits incl. check digit
 * @returns {boolean}
 */
const bcEanCheckOk = (digits) => {
  const body = digits.slice(0, -1), checkDigit = digits[digits.length - 1];
  let sum = 0;
  for (let i = body.length - 1, weight = 3; i >= 0; i--, weight = weight === 3 ? 1 : 3) sum += body[i] * weight;
  return (10 - (sum % 10)) % 10 === checkDigit;
};

/**
 * Result for a selection (per position: index in the candidate list) → code number or null
 * @param {BcDigitMatch[][]} candidates candidates per position
 * @param {number[]} selection chosen index per position
 * @param {number} digitsPerHalf digits per half
 * @param {number} maxErrAllowed largest allowed error per digit
 * @returns {string|null}
 */
function bcEanFromSelection(candidates, selection, digitsPerHalf, maxErrAllowed) {
  const chosen = candidates.map((list, i) => list[selection[i]]);
  if (Math.max(...chosen.map((m) => m.err)) > maxErrAllowed) return null;
  const digits = chosen.map((m) => m.d);
  let code = digits;
  if (digitsPerHalf === BC_EAN13_HALF) {
    // The first digit of EAN-13 is encoded in the pattern of L and G codes of the left half
    const first = BC_EAN_FIRST.indexOf(chosen.slice(0, BC_EAN13_HALF).map((m) => m.kind).join(''));
    if (first < 0) return null;
    code = [first, ...digits];
  }
  return bcEanCheckOk(code) ? code.join('') : null;
}

/**
 * Position of the digit blocks of an EAN code in the bar sequence; null if the guard and middle bars do not match.
 * @param {number[]} runs
 * @param {number} n  digits per half
 * @returns {{ rightStart: number }|null}
 */
function bcEanLayout(runs, n) {
  const halfRuns = n * BC_EAN_RUNS_PER_DIGIT;
  const centerStart = BC_EAN_EDGE_RUNS + halfRuns;
  const rightStart = centerStart + BC_EAN_CENTER_RUNS;
  const need = rightStart + halfRuns + BC_EAN_EDGE_RUNS;
  if (runs.length < need) return null;
  const total = runs.slice(0, need).reduce((a, b) => a + b, 0);
  const moduleWidth = total / (n * 2 * BC_EAN_MODULES_PER_DIGIT + BC_EAN_GUARD_MODULES);
  const guardOk = (start, count) => runs.slice(start, start + count).every((r) => r >= moduleWidth * BC_GUARD_MIN && r <= moduleWidth * BC_GUARD_MAX);
  if (!guardOk(0, BC_EAN_EDGE_RUNS) || !guardOk(centerStart, BC_EAN_CENTER_RUNS) || !guardOk(need - BC_EAN_EDGE_RUNS, BC_EAN_EDGE_RUNS)) return null;
  return { rightStart };
}
/**
 * Digit candidates (best first) per position: left L/G pattern (EAN-13) or only L, right R.
 * @param {number[]} runs
 * @param {number} n  digits per half
 * @param {number} rightStart  first bar of the right half
 * @returns {BcDigitMatch[][]}
 */
function bcEanCandidates(runs, n, rightStart) {
  /** @type {Array<[BcDigitMatch['kind'], number[][]]>} */
  const leftSets = n === BC_EAN13_HALF ? [['L', BC_EAN_L], ['G', BC_EAN_G]] : [['L', BC_EAN_L]];
  const digitRuns = (start, i) => runs.slice(start + i * BC_EAN_RUNS_PER_DIGIT, start + (i + 1) * BC_EAN_RUNS_PER_DIGIT);
  const candidates = [];
  for (let i = 0; i < n; i++) candidates.push(bcMatchDigits(digitRuns(BC_EAN_EDGE_RUNS, i), leftSets));
  for (let i = 0; i < n; i++) candidates.push(bcMatchDigits(digitRuns(rightStart, i), [['R', BC_EAN_L]]));
  return candidates;
}
/**
 * runs: alternating bar/gap, starting with a bar (start character); n = digits per half (6 = EAN-13, 4 = EAN-8)
 * @param {number[]} runs
 * @param {number} n
 * @param {number} [maxErrAllowed=BC_EAN_MAX_ERR] largest allowed error per digit
 * @returns {string|null} code number
 */
function bcDecodeRuns(runs, n, maxErrAllowed = BC_EAN_MAX_ERR) {
  const layout = bcEanLayout(runs, n);
  if (!layout) return null;
  const candidates = bcEanCandidates(runs, n, layout.rightStart);
  const bestSelection = candidates.map(() => 0);
  const hit = bcEanFromSelection(candidates, bestSelection, n, maxErrAllowed);
  if (hit) return hit;
  // Uncertain digit (second best almost as good): try the second best individually – check digit and pattern of the first digit decide
  for (let i = 0; i < candidates.length; i++) {
    if (candidates[i][1].err - candidates[i][0].err > BC_SECOND_BEST_GAP) continue;
    const selection = bestSelection.slice(); selection[i] = 1;
    const alternative = bcEanFromSelection(candidates, selection, n, maxErrAllowed);
    if (alternative) return alternative;
  }
  return null;
}

/* ---- Code 128 (retailer/Amazon labels, e.g. "X002DI79YP" or "09760412Z2") ---- */
/** Code 128: per character value the widths of bar/gap (6 digits) – lookup table for reading. */
const BC_C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 '
  + '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 '
  + '131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 '
  + '213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 '
  + '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 '
  + '421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 233111')
  .split(' ').map((s) => [...s].map(Number)); // Index 106 = stop character (without the last bar)

/**
 * One character from R[i] → best pattern { v, err, t } (t = total width in pixels)
 * @param {number[]} R run lengths
 * @param {number} i start index
 * @returns {{ v: number, err: number, t: number }|null}
 */
function bcC128Sym(R, i) {
  if (i + BC_C128_RUNS > R.length) return null;
  const symbolRuns = R.slice(i, i + BC_C128_RUNS);
  const totalWidth = symbolRuns.reduce((a, b) => a + b, 0);
  const normalized = symbolRuns.map((r) => (r * BC_C128_MODULES) / totalWidth);
  let best = null;
  for (let value = 0; value < BC_C128.length; value++) {
    const err = bcPatternError(normalized, BC_C128[value], 4);
    if (!best || err < best.err) best = { v: value, err, t: totalWidth };
  }
  return best;
}

/**
 * Read character values from the start character up to before the stop character; null on a read error or missing stop
 * @param {number[]} R run lengths
 * @param {number} i first bar of the start character
 * @param {number} maxErr largest allowed error per character
 * @returns {number[]|null} start character, data, check character
 */
function bcC128Values(R, i, maxErr) {
  const start = bcC128Sym(R, i);
  if (!start || start.v < BC_C128_START_A || start.v > BC_C128_START_C || start.err > maxErr) return null;
  if (R[i - 1] < (start.t / BC_C128_MODULES) * BC_C128_QUIET_MODULES) return null; // quiet zone before it
  const values = [start.v];
  let position = i + BC_C128_RUNS;
  for (let k = 0; k < BC_C128_MAX_SYMBOLS; k++) {
    const symbol = bcC128Sym(R, position);
    if (!symbol || symbol.err > maxErr) return null;
    if (symbol.v === BC_C128_STOP) return values;
    if (symbol.v >= BC_C128_START_A) return null;
    values.push(symbol.v); position += BC_C128_RUNS;
  }
  return null;
}

/**
 * Checksum: start value + sum(position × value), modulo 103 = last character
 * @param {number[]} values start character, data, check character
 * @returns {boolean}
 */
function bcC128ChecksumOk(values) {
  let sum = values[0];
  for (let j = 1; j < values.length - 1; j++) sum += j * values[j];
  return sum % 103 === values[values.length - 1];
}

/**
 * Reading state while converting the Code 128 characters
 * @typedef {object} BcC128State
 * @property {'A'|'B'|'C'} set  current code set
 * @property {boolean} shift  next character from the respective other set (A↔B)
 * @property {string} text
 */
/**
 * One character in set C: digit pair or switch to B/A.
 * @param {BcC128State} state
 * @param {number} v  character value
 * @returns {void}
 */
function bcC128StepC(state, v) {
  if (v < 100) state.text += String(v).padStart(2, '0');
  else if (v === 100) state.set = 'B'; else if (v === 101) state.set = 'A';
}
/**
 * One character in set A/B: control character (shift, set switch, FNC) or printable ASCII.
 * @param {BcC128State} state
 * @param {number} v  character value
 * @param {'A'|'B'} current  set for this character (after a shift the other one)
 * @returns {void}
 */
function bcC128StepAorB(state, v, current) {
  if (v === 98) { state.shift = true; return; }
  if (v === 99) { state.set = 'C'; return; }
  if (v === 100) { if (current === 'A') state.set = 'B'; return; }
  if (v === 101) { if (current === 'B') state.set = 'A'; return; }
  if (v >= 96) return; // FNC
  const ch = current === 'B' || v < 64 ? v + 32 : v - 64;
  if (ch >= 32 && ch < 127) state.text += String.fromCharCode(ch);
}
/**
 * Character values → text. Character sets: A (capital letters + control characters), B (ASCII), C (digit pairs)
 * @param {number[]} values start character, data, check character
 * @returns {string}
 */
function bcC128Text(values) {
  /** @type {BcC128State} */
  const state = { set: values[0] === BC_C128_START_A ? 'A' : values[0] === BC_C128_START_B ? 'B' : 'C', text: '', shift: false };
  for (let j = 1; j < values.length - 1; j++) {
    const current = state.shift ? (state.set === 'A' ? 'B' : 'A') : state.set;
    state.shift = false;
    if (current === 'C') bcC128StepC(state, values[j]);
    else bcC128StepAorB(state, values[j], current);
  }
  return state.text;
}

/**
 * R[i] = first bar of the start character
 * @param {number[]} R run lengths
 * @param {number} i
 * @param {number} maxErr largest allowed error per character
 * @returns {string|null} text read
 */
function bcDecodeC128(R, i, maxErr) {
  const values = bcC128Values(R, i, maxErr);
  if (!values || values.length < 3 || !bcC128ChecksumOk(values)) return null;
  const text = bcC128Text(values).trim();
  return text.length >= BC_C128_MIN_LENGTH ? text : null;
}

/**
 * brightest and darkest value in the window around i
 * @param {Uint8Array} lum brightness values
 * @param {number} i center
 * @param {number} radius window radius
 * @returns {{ low: number, high: number }}
 */
function bcLocalRange(lum, i, radius) {
  let low = 255, high = 0;
  for (let q = Math.max(0, i - radius), end = Math.min(lum.length, i + radius + 1); q < end; q++) {
    if (lum[q] < low) low = lum[q];
    if (lum[q] > high) high = lum[q];
  }
  return { low, high };
}

/**
 * Brightness values → 1 = dark / 0 = light. mode 0 = local + global, 1 = local only (blurry photos), 2 = local middle light/dark
 * @param {Uint8Array} lum Helligkeiten
 * @param {number} mode 0, 1 or 2
 * @param {number} lo darkest value of the row
 * @param {number} hi brightest value of the row
 * @returns {Uint8Array}
 */
function bcBinarize(lum, mode, lo, hi) {
  const w = lum.length;
  const bits = new Uint8Array(w);
  if (mode === 2) {
    // Middle between the locally brightest and darkest value – helps with pale, gray print
    const radius = Math.max(4, Math.round(w / 250));
    for (let i = 0; i < w; i++) {
      const { low, high } = bcLocalRange(lum, i, radius);
      const threshold = high - low > BC_MIN_LOCAL_CONTRAST ? (low + high) / 2 : (lo + hi) / 2;
      bits[i] = lum[i] < threshold ? 1 : 0;
    }
    return bits;
  }
  // local threshold (moving average via prefix sums), so that light from the side does not disturb
  const win = Math.max(8, Math.round(w / (mode ? 60 : 40)));
  const prefix = new Float64Array(w + 1);
  for (let i = 0; i < w; i++) prefix[i + 1] = prefix[i] + lum[i];
  for (let i = 0; i < w; i++) {
    const a = Math.max(0, i - win), b = Math.min(w, i + win + 1);
    const mean = (prefix[b] - prefix[a]) / (b - a);
    bits[i] = (mode ? lum[i] < mean : lum[i] < Math.min(mean - 2, (lo + hi) / 2 + (hi - lo) * 0.15)) ? 1 : 0;
  }
  return bits;
}

/**
 * Bit sequence → run lengths { runs, dark } (dark[i] = 1 if runs[i] is a bar)
 * @param {Uint8Array} bits 1 = dark
 * @returns {{ runs: number[], dark: number[] }}
 */
function bcRunLengths(bits) {
  const runs = [], dark = [];
  let current = bits[0], length = 1;
  for (let i = 1; i < bits.length; i++) {
    if (bits[i] === current) { length++; continue; }
    runs.push(length);
    dark.push(current);
    current = bits[i];
    length = 1;
  }
  runs.push(length); dark.push(current);
  return { runs, dark };
}

/**
 * all codes that start at bar R[i] (EAN-13, EAN-8, Code 128 – in this order)
 * @param {number[]} R run lengths
 * @param {number} i
 * @param {number} mode threshold mode (0 = sharp)
 * @returns {string[]} hits; Code 128 with BC_C128_MARK in front
 */
function bcCodesAt(R, i, mode) {
  const found = [];
  const quiet = R[i - 1]; // a light quiet zone before it
  for (const n of [BC_EAN13_HALF, BC_EAN8_HALF]) {
    const segment = R.slice(i, i + BC_EAN_EDGE_RUNS + n * 8 + 8);
    const moduleWidth = segment.reduce((a, b) => a + b, 0) / (n * 2 * BC_EAN_MODULES_PER_DIGIT + BC_EAN_GUARD_MODULES);
    if (quiet < moduleWidth * BC_EAN_QUIET_MODULES) continue;
    const code = bcDecodeRuns(segment, n, mode ? BC_EAN_MAX_ERR_BLURRED : BC_EAN_MAX_ERR);
    if (code) found.push(code);
  }
  const c128 = bcDecodeC128(R, i, BC_C128_MAX_ERR);
  if (c128) found.push(`${BC_C128_MARK}${c128}`);
  return found;
}

/**
 * one reading direction: search for a code at every bar
 * @param {number[]} R run lengths
 * @param {number[]} D 1 = bar
 * @param {number} mode threshold mode
 * @param {string[]} out hits, is extended
 * @returns {void}
 */
function bcScanRuns(R, D, mode, out) {
  for (let i = 1; i < R.length - 10; i++) {
    if (D[i]) out.push(...bcCodesAt(R, i, mode));
  }
}

/**
 * one image row (brightness values) → found codes; mode 0 = local + global, 1 = local only (for blurry photos)
 * @param {Uint8Array} lum Helligkeiten
 * @param {number} [mode=0]
 * @returns {string[]}
 */
function bcScanLine(lum, mode = 0) {
  const out = [];
  let lo = 255, hi = 0;
  for (let i = 0; i < lum.length; i++) { lo = Math.min(lo, lum[i]); hi = Math.max(hi, lum[i]); }
  if (hi - lo < BC_MIN_CONTRAST) return out;
  const { runs, dark } = bcRunLengths(bcBinarize(lum, mode, lo, hi));
  bcScanRuns(runs, dark, mode, out);
  bcScanRuns([...runs].reverse(), [...dark].reverse(), mode, out); // The code may also be upside down
  return out;
}

/**
 * Shrink the image to at most maxSide pixels and convert to grayscale
 * @param {ImageBitmap} img
 * @param {number} maxSide longest side in pixels
 * @returns {BcGrayImage}
 */
function bcGrayImage(img, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (px[j] * 299 + px[j + 1] * 587 + px[j + 2] * 114) / 1000;
  return { gray, w, h };
}

/**
 * Brightness at a point (fractions of pixels, bilinearly blended); white outside the image.
 * @param {BcGrayImage} image
 * @param {number} sx column
 * @param {number} sy row
 * @returns {number} 0–255
 */
function bcSampleGray({ gray, w, h }, sx, sy) {
  if (sx < 0 || sy < 0 || sx >= w - 1 || sy >= h - 1) return BC_WHITE;
  const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
  return gray[i] * (1 - fx) * (1 - fy) + gray[i + 1] * fx * (1 - fy) + gray[i + w] * (1 - fx) * fy + gray[i + w + 1] * fx * fy;
}
/**
 * Rotate a grayscale image around its center (degrees, clockwise); the new border is filled with white.
 * @param {BcGrayImage} image
 * @param {number} deg rotation angle
 * @returns {BcGrayImage} larger image that completely contains the rotated one
 */
function bcRotateGray(image, deg) {
  const { w, h } = image;
  const rad = (deg * Math.PI) / BC_HALF_TURN, cos = Math.cos(rad), sin = Math.sin(rad);
  const nw = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin)), nh = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos));
  const out = new Uint8Array(nw * nh);
  for (let i = 0; i < out.length; i++) {
    const dx = (i % nw) - nw / 2, dy = Math.floor(i / nw) - nh / 2;
    out[i] = bcSampleGray(image, dx * cos + dy * sin + w / 2, -dx * sin + dy * cos + h / 2); // backward mapping
  }
  return { gray: out, w: nw, h: nh };
}

/**
 * Read the rotated image in all threshold kinds of the rotation search.
 * @param {BcGrayImage} image
 * @param {Map<string, number>} votes votes, is extended
 * @returns {string|null} unambiguous hit or null
 */
function bcVoteRotated(image, votes) {
  for (const mode of BC_ROTATE_MODES) {
    bcVoteLines(image, mode, votes);
    const hit = bcPick(votes);
    if (hit) return hit;
  }
  return null;
}
/**
 * Rotation search: rotate the image by the angles from BC_ROTATE_ANGLES and read the lines each time.
 * @param {BcGrayImage} base unrotated grayscale image
 * @param {Map<string, number>} votes votes, is extended
 * @returns {string|null} unambiguous hit or null
 */
function bcScanRotated(base, votes) {
  for (const deg of BC_ROTATE_ANGLES) {
    const hit = bcVoteRotated(bcRotateGray(base, deg), votes);
    if (hit) return hit;
  }
  return null;
}

/** Counts every hit of a line as a vote. @param {Map<string, number>} votes @param {string[]} codes @returns {void} */
const bcAddVotes = (votes, codes) => { for (const c of codes) votes.set(c, (votes.get(c) || 0) + 1); };

/**
 * read horizontal and vertical lines (box photographed upright) and count the hits
 * @param {BcGrayImage} options
 * @param {number} mode threshold mode
 * @param {Map<string, number>} votes votes, is extended
 * @returns {void}
 */
function bcVoteLines({ gray, w, h }, mode, votes) {
  for (let l = 1; l < BC_SCAN_LINES; l++) {
    const y = Math.round((h * l) / BC_SCAN_LINES);
    bcAddVotes(votes, bcScanLine(gray.subarray(y * w, y * w + w), mode));
  }
  const column = new Uint8Array(h);
  for (let l = 1; l < BC_SCAN_LINES; l++) {
    const x = Math.round((w * l) / BC_SCAN_LINES);
    for (let y = 0; y < h; y++) column[y] = gray[y * w + x];
    bcAddVotes(votes, bcScanLine(column, mode));
  }
}

/**
 * Search the image at one resolution with all threshold kinds; the votes accumulate in votes.
 * @param {ImageBitmap} img
 * @param {number} maxSide  longest image side in pixels
 * @param {Map<string, number>} votes
 * @returns {string|null} unambiguous hit or null
 */
function bcScanAtSize(img, maxSide, votes) {
  const image = bcGrayImage(img, maxSide);
  for (const mode of [0, 1, 2]) {
    bcVoteLines(image, mode, votes);
    if (bcPick(votes)) return bcPick(votes);
  }
  return null;
}
/**
 * Main function: image (ImageBitmap) → barcode number or null.
 * First straight lines at three resolutions, then (if rotate) the rotation search.
 * @param {ImageBitmap} img
 * @param {{ rotate?: boolean }} [options] rotate: false turns the rotation search off (feature "read barcodes at an angle"); default: on
 * @returns {string|null}
 */
function bcReadEanFromBitmap(img, { rotate = true } = {}) {
  const votes = new Map();
  for (const maxSide of BC_SCAN_SIDES) {
    const hit = bcScanAtSize(img, maxSide, votes);
    if (hit) return hit;
  }
  const upright = bcPick(votes);
  if (upright || !rotate) return upright;
  return bcScanRotated(bcGrayImage(img, BC_ROTATE_SIDE), votes);
}

/**
 * unambiguous winner of a list sorted by votes: alone or with at least twice as many votes
 * @param {Array<[string, number]>} list [code, votes], sorted descending
 * @returns {string|null}
 */
const bcClearWinner = (list) => (list.length === 1 || list[0][1] >= list[1][1] * 2 ? list[0][0] : null);

/**
 * Only codes that were read identically on several image lines (protection against chance hits).
 * EAN-8 only if no EAN-13 was recognized (EAN-8 patterns sometimes appear by chance inside EAN-13).
 * @param {Map<string, number>} votes code → votes
 * @returns {string|null} code without Code-128 marker
 */
function bcPick(votes) {
  const list = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  const ean13 = list.filter(([c, n]) => c.length === 13 && n >= 2);
  if (ean13.length) return bcClearWinner(ean13);
  const c128 = list.filter(([c, n]) => c[0] === BC_C128_MARK && n >= 2);
  if (c128.length) { const winner = bcClearWinner(c128); return winner ? winner.slice(1) : null; }
  const ean8 = list.filter(([c, n]) => c.length === 8 && c[0] !== BC_C128_MARK && n >= 3);
  if (ean8.length && !list.some(([c]) => c.length === 13 && c[0] !== BC_C128_MARK)) return bcClearWinner(ean8);
  return null;
}
