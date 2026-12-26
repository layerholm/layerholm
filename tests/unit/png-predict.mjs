// Test data: PNG row prediction as PDF streams and PNG files use it, the filter types 0 to 4 in turn.

/** Rows of `stride` bytes, each preceded by its filter type. @param {Buffer} data @param {number} stride @param {number} bpp bytes per pixel @returns {Buffer} */
export function predict(data, stride, bpp) {
  const rows = [];
  for (let r = 0; r * stride < data.length; r++) {
    const type = r % 5, out = Buffer.alloc(stride + 1);
    out[0] = type;
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp, x = data[r * stride + i];
      const a = left ? data[r * stride + i - bpp] : 0, b = r ? data[(r - 1) * stride + i] : 0, c = r && left ? data[(r - 1) * stride + i - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
      out[i + 1] = (x - guess + 256) % 256;
    }
    rows.push(out);
  }
  return Buffer.concat(rows);
}
