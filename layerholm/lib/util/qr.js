// QR code generator (version 1–6, error correction M) without a third-party library: module matrix for shelf holders, lids, labels
// and the setup of two-factor login (otpauth link). The browser loads this very file as /gen/qr.js (lib/http/static.js), where a code must
// not reach the server (WLAN of the scale): so no import and nothing that only Node has.

/** @type {Record<number, [number, number[][]]>} version: [ec per block, [[number of blocks, data bytes per block], ...]] */
const EC_M = {
  1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]], 6: [16, [[4, 27]]],
};
/** @type {Record<number, number[]>} */
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] };
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const QR_MAX_VERSION = 6;
const QR_MODE_ALNUM = 2;
const QR_MODE_BYTE = 4;
const QR_PAD_BYTE_A = 0xec;
const QR_PAD_BYTE_B = 0x11;
const QR_EC_LEVEL_M = 0; // bit pattern 00 in the format field
const QR_FORMAT_GENERATOR = 0x537;
const QR_FORMAT_MASK = 0x5412;
const QR_MASK_COUNT = 8;

const GF_POLYNOMIAL = 0x11d; // Reed-Solomon in the Galois field GF(256), polynomial x^8 + x^4 + x^3 + x^2 + 1

/**
 * Multiplication in the Galois field GF(256).
 * @param {number} x
 * @param {number} y
 * @returns {number} 0–255
 */
const gfMul = (x, y) => {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * GF_POLYNOMIAL);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
};

/**
 * Multiply a polynomial by (x − root) (coefficients in place, highest first, leading 1 omitted).
 * @param {number[]} coefficients
 * @param {number} root
 * @returns {void}
 */
function rsMultiplyByRoot(coefficients, root) {
  const degree = coefficients.length;
  for (let j = 0; j < degree; j++) {
    coefficients[j] = gfMul(coefficients[j], root);
    if (j + 1 < degree) coefficients[j] ^= coefficients[j + 1];
  }
}

/**
 * Generator polynomial of the error correction: product (x − 2^i) for i = 0 … degree−1.
 * @param {number} degree number of correction bytes
 * @returns {number[]}
 */
function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    rsMultiplyByRoot(result, root);
    root = gfMul(root, 2);
  }
  return result;
}

/** Correction bytes: remainder of the polynomial division of the data by the generator. @param {number[]} data @param {number[]} divisor @returns {number[]} */
function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    divisor.forEach((coefficient, i) => { result[i] ^= gfMul(coefficient, factor); });
  }
  return result;
}

/** Appends `length` bits of `value` (most significant first) to `bits`. @param {number[]} bits @param {number} value @param {number} length @returns {void} */
function pushBits(bits, value, length) {
  for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
}

/**
 * Data capacity of a version (error correction M) in bits.
 * @param {number} version 1–6
 * @returns {number}
 */
const qrCapacityBits = (version) => EC_M[version][1].reduce((sum, [blocks, bytes]) => sum + blocks * bytes, 0) * 8;

/**
 * Mode, length and payload as a bit sequence (alphanumeric if possible – otherwise bytes/UTF-8).
 * @param {string} text
 * @returns {number[]} Bits (0/1)
 */
function qrPayloadBits(text) {
  /** @type {number[]} */ const bits = [];
  const isAlnum = [...text].every((c) => ALNUM.includes(c));
  if (!isAlnum) {
    const bytes = [...new TextEncoder().encode(text)];
    pushBits(bits, QR_MODE_BYTE, 4);
    pushBits(bits, bytes.length, 8);
    bytes.forEach((byte) => pushBits(bits, byte, 8));
    return bits;
  }
  pushBits(bits, QR_MODE_ALNUM, 4);
  pushBits(bits, text.length, 9);
  for (let i = 0; i + 1 < text.length; i += 2) pushBits(bits, ALNUM.indexOf(text[i]) * 45 + ALNUM.indexOf(text[i + 1]), 11);
  if (text.length % 2) pushBits(bits, ALNUM.indexOf(text[text.length - 1]), 6);
  return bits;
}

/**
 * Choose the smallest fitting version and pad the data bytes up to the capacity.
 * @param {string} text
 * @returns {{ version: number, bytes: number[] }}
 * @throws {Error} if the text is too long for version 6
 */
function qrDataCodewords(text) {
  const bits = qrPayloadBits(text);
  let version = 0;
  for (let v = 1; v <= QR_MAX_VERSION && !version; v++) if (bits.length <= qrCapacityBits(v)) version = v;
  if (!version) throw new Error('Text zu lang für den QR-Code');
  const capacity = qrCapacityBits(version);
  pushBits(bits, 0, Math.min(4, capacity - bits.length)); // end marker
  while (bits.length % 8) bits.push(0);
  for (let pad = QR_PAD_BYTE_A; bits.length < capacity; pad ^= QR_PAD_BYTE_A ^ QR_PAD_BYTE_B) pushBits(bits, pad, 8);
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  return { version, bytes };
}

/**
 * Split data into blocks, append error correction and output everything interleaved (column by column).
 * @param {number[]} data
 * @param {number} version
 * @returns {number[]}
 */
function qrInterleavedCodewords(data, version) {
  const [ecLength, groups] = EC_M[version];
  const divisor = rsDivisor(ecLength);
  const blocks = [];
  let offset = 0;
  for (const [blockCount, bytesPerBlock] of groups) {
    for (let i = 0; i < blockCount; i++) {
      const blockData = data.slice(offset, offset + bytesPerBlock);
      offset += bytesPerBlock;
      blocks.push({ data: blockData, ec: rsRemainder(blockData, divisor) });
    }
  }
  /** @type {number[]} */ const codewords = [];
  const maxDataLength = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxDataLength; i++) blocks.forEach((b) => { if (i < b.data.length) codewords.push(b.data[i]); });
  for (let i = 0; i < ecLength; i++) blocks.forEach((b) => codewords.push(b.ec[i]));
  return codewords;
}

/**
 * @typedef {object} QrGrid
 * @property {number} size
 * @property {boolean[][]} dark      module dark? [y][x]
 * @property {boolean[][]} reserved  function module (finder, timing, format …) – is neither written nor masked
 */
/**
 * Empty module grid.
 * @param {number} size modules per side
 * @returns {QrGrid}
 */
function qrCreateGrid(size) {
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  return { size, dark, reserved };
}
/**
 * Set a function module (is later neither written nor masked).
 * @param {QrGrid} grid
 * @param {number} x
 * @param {number} y
 * @param {boolean} isDark
 * @returns {void}
 */
function qrSetFunction(grid, x, y, isDark) {
  grid.dark[y][x] = isDark;
  grid.reserved[y][x] = true;
}

/**
 * Finder pattern (7 × 7 with a light border, 9 × 9) – cut off at the edge of the grid.
 * @param {QrGrid} grid
 * @param {number} centerX
 * @param {number} centerY
 * @returns {void}
 */
function qrDrawFinder(grid, centerX, centerY) {
  const last = grid.size - 1;
  for (let y = Math.max(0, centerY - 4); y <= Math.min(last, centerY + 4); y++) {
    for (let x = Math.max(0, centerX - 4); x <= Math.min(last, centerX + 4); x++) {
      const ring = Math.max(Math.abs(x - centerX), Math.abs(y - centerY));
      qrSetFunction(grid, x, y, ring !== 2 && ring !== 4);
    }
  }
}

/** Alignment pattern (5 × 5). @param {QrGrid} grid @param {number} centerX @param {number} centerY @returns {void} */
function qrDrawAlignment(grid, centerX, centerY) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) qrSetFunction(grid, centerX + dx, centerY + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
}

/**
 * Positions of the alignment patterns of a version – without the three that would lie on a finder pattern.
 * @param {number} version
 * @returns {Array<[number, number]>} [x, y]
 */
function qrAlignmentCenters(version) {
  const positions = ALIGN[version];
  const last = positions.length - 1;
  const overlapsFinder = (/** @type {number} */ i, /** @type {number} */ j) => (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
  return positions.flatMap((x, i) => positions.flatMap((y, j) => (overlapsFinder(i, j) ? [] : [/** @type {[number, number]} */ ([x, y])])));
}

/** Draw the timing lines, three finders and the alignment patterns of the version. @param {QrGrid} grid @param {number} version @returns {void} */
function qrDrawFunctionPatterns(grid, version) {
  const { size } = grid;
  for (let i = 0; i < size; i++) {
    qrSetFunction(grid, 6, i, i % 2 === 0);
    qrSetFunction(grid, i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) qrDrawFinder(grid, cx, cy);
  for (const [cx, cy] of qrAlignmentCenters(version)) qrDrawAlignment(grid, cx, cy);
}

/**
 * Write the format information (error correction level + mask, BCH-protected) at both places.
 * @param {QrGrid} grid
 * @param {number} mask 0–7
 * @returns {void}
 */
function qrDrawFormat(grid, mask) {
  const { size } = grid;
  const formatData = (QR_EC_LEVEL_M << 3) | mask;
  let remainder = formatData;
  for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ ((remainder >>> 9) * QR_FORMAT_GENERATOR);
  const formatBits = ((formatData << 10) | remainder) ^ QR_FORMAT_MASK;
  const bit = (/** @type {number} */ i) => ((formatBits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) qrSetFunction(grid, 8, i, bit(i));
  qrSetFunction(grid, 8, 7, bit(6));
  qrSetFunction(grid, 8, 8, bit(7));
  qrSetFunction(grid, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) qrSetFunction(grid, 14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) qrSetFunction(grid, size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) qrSetFunction(grid, 8, size - 15 + i, bit(i));
  qrSetFunction(grid, 8, size - 8, true); // always dark according to the standard
}

/**
 * Write the data bits in a zigzag (two columns wide, from the bottom right) into the free modules.
 * @param {QrGrid} grid
 * @param {number[]} codewords
 * @returns {void}
 */
function qrPlaceData(grid, codewords) {
  const { size } = grid;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing line
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const y = upward ? size - 1 - vert : vert;
      bitIndex = qrPlaceBitPair(grid, codewords, right, y, bitIndex, totalBits);
    }
  }
}
/**
 * Write the two modules of a row in the current double column (skip reserved ones).
 * @param {QrGrid} grid
 * @param {number[]} codewords
 * @param {number} right right column of the double column
 * @param {number} y row
 * @param {number} bitIndex next data bit
 * @param {number} totalBits
 * @returns {number} new bitIndex
 */
function qrPlaceBitPair(grid, codewords, right, y, bitIndex, totalBits) {
  for (let j = 0; j < 2; j++) {
    const x = right - j;
    if (grid.reserved[y][x] || bitIndex >= totalBits) continue;
    grid.dark[y][x] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
    bitIndex++;
  }
  return bitIndex;
}

/** @type {((x: number, y: number) => boolean)[]} */
const QR_MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
/**
 * Invert the mask – applied twice it cancels itself out. Walk the modules row by row.
 * @param {QrGrid} grid
 * @param {number} mask 0–7
 * @returns {void}
 */
function qrToggleMask(grid, mask) {
  const { size } = grid;
  for (let i = 0; i < size * size; i++) {
    const x = i % size, y = Math.floor(i / size);
    if (!grid.reserved[y][x] && QR_MASKS[mask](x, y)) grid.dark[y][x] = !grid.dark[y][x];
  }
}

/** Penalty points for runs of at least 5 equal modules in a row/column. @param {boolean[]} line @returns {number} */
function qrRunPenalty(line) {
  let penalty = 0, run = 1;
  for (let i = 1; i <= line.length; i++) {
    const current = i < line.length ? line[i] : null;
    if (current === line[i - 1]) { run++; continue; }
    if (run >= 5) penalty += run - 2;
    run = 1;
  }
  return penalty;
}
/** Penalty points for same-colored 2×2 blocks (3 per block). @param {boolean[][]} dark @returns {number} */
function qrBlockPenalty(dark) {
  const inner = dark.length - 1; // top-left corners of possible blocks per axis
  let penalty = 0;
  for (let i = 0; i < inner * inner; i++) {
    const x = i % inner, y = Math.floor(i / inner), c = dark[y][x];
    if (c === dark[y][x + 1] && c === dark[y + 1][x] && c === dark[y + 1][x + 1]) penalty += 3;
  }
  return penalty;
}

/** Scoring according to the QR standard (runs, 2×2 blocks, light/dark ratio) – lower is better. @param {QrGrid} grid @returns {number} */
function qrPenalty(grid) {
  const { size, dark } = grid;
  let penalty = 0;
  for (let r = 0; r < size; r++) penalty += qrRunPenalty(dark[r]) + qrRunPenalty(dark.map((row) => row[r]));
  penalty += qrBlockPenalty(dark);
  const darkCount = dark.flat().filter(Boolean).length;
  penalty += Math.floor(Math.abs(darkCount * 20 - size * size * 10) / (size * size)) * 10;
  return penalty;
}

/** Try all 8 masks and apply the one with the fewest penalty points. @param {QrGrid} grid @returns {void} */
function qrApplyBestMask(grid) {
  let bestMask = 0, bestPenalty = Infinity;
  for (let mask = 0; mask < QR_MASK_COUNT; mask++) {
    qrToggleMask(grid, mask);
    qrDrawFormat(grid, mask);
    const penalty = qrPenalty(grid);
    if (penalty < bestPenalty) { bestPenalty = penalty; bestMask = mask; }
    qrToggleMask(grid, mask);
  }
  qrToggleMask(grid, bestMask);
  qrDrawFormat(grid, bestMask);
}

/**
 * QR code (error correction M, version 1–6) as a module matrix.
 * @param {string} text
 * @returns {boolean[][]} [y][x], true = dark
 */
export function qrMatrix(text) {
  const { version, bytes } = qrDataCodewords(text);
  const codewords = qrInterleavedCodewords(bytes, version);
  const grid = qrCreateGrid(version * 4 + 17);
  qrDrawFunctionPatterns(grid, version);
  qrDrawFormat(grid, 0); // reserve the format areas as function modules before the data comes
  qrPlaceData(grid, codewords);
  qrApplyBestMask(grid);
  return grid.dark;
}

/**
 * One QR row including the light quiet zone (`quiet` modules on each side).
 * @param {boolean[][]} qr
 * @param {number} quiet
 * @param {number} y row including the quiet zone
 * @returns {boolean[]}
 */
export function qrRowWithQuietZone(qr, quiet, y) {
  const n = qr.length;
  return Array.from({ length: n + 2 * quiet }, (_, x) => {
    const qx = x - quiet, qy = y - quiet;
    return qx >= 0 && qy >= 0 && qx < n && qy < n && !!qr[qy][qx];
  });
}
