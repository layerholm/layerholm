// Read the company logo (data: URL from the invoice settings) for the PDF – own code, no library.
//   JPEG: size and color channels from the SOF segment, the file itself goes into the PDF unchanged.
//   PNG:  inflate (zlib), undo the row filters, separate color and transparency (alpha).
//         Supported: 8 bit, grayscale/RGB/palette, with or without alpha, not interlaced.
// SVG, CMYK JPEG and exotic PNGs → null (then the PDF simply has no logo; the invoice stays valid).
import zlib from 'node:zlib';

const PNG_SIGNATURE = 0x89504e47;
// we reject larger logos (memory when inflating; they would be needlessly large in the PDF anyway)
const MAX_PNG_PIXELS = 4e6;
// color type → channels per pixel: 0 gray, 2 RGB, 3 palette, 4 gray+alpha, 6 RGB+alpha
const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const PNG_FILTER = { NONE: 0, SUB: 1, UP: 2, AVERAGE: 3, PAETH: 4 };
const PNG_COLOR_PALETTE = 3;
const PNG_COLOR_GRAY_ALPHA = 4;
const PNG_COLOR_RGB_ALPHA = 6;

/**
  * Logo as read: JPEG unchanged or inflated pixels ('raw') with a separate alpha channel.
 * @typedef {{ kind: 'jpeg'|'raw', data: Buffer, alpha?: Buffer|null, w: number, h: number, comps: number }} LogoImage
 */

/**
 * Sections of a PNG file.
 * @typedef {object} PngInfo
 * @property {number} w
 * @property {number} h
 * @property {number} depth bits per channel
 * @property {number} ctype color type
 * @property {number} interlace
 * @property {Buffer|null} palette
 * @property {Buffer|null} trns
 * @property {Buffer[]} idat
 */

/**
 * Read the logo from a data: URL.
 * @param {string} dataUrl  data:image/png|jpeg;base64,…
 * @returns {LogoImage|null}
 */
export function decodeLogo(dataUrl) {
  const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  try { return m[1] === 'png' ? png(buf) : jpeg(buf); } catch { return null; } // broken file → simply without a logo
}

/** JPEG: find the SOF segment and read size/channels. @param {Buffer} buf @returns {LogoImage|null} */
function jpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let p = 2;
  while (p < buf.length - 9) {
    if (buf[p] !== 0xff) { p++; continue; }
    const marker = buf[p + 1];
    if (marker === 0xff) { p++; continue; }                                         // fill byte
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { p += 2; continue; } // marker without length (TEM, RSTn, SOI)
    if (marker === 0xda || marker === 0xd9) return null;                            // reached image data/end, no SOF found
    const len = buf.readUInt16BE(p + 2);
    // SOF segment (C0–CF except DHT C4, JPG C8, DAC CC) → evaluate
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return jpegFromSof(buf, p, marker);
    p += 2 + len;
  }
  return null;
}
/**
  * Only baseline/extended/progressive with Huffman (C0–C2) – all PDF readers can do that;
  * do not accept arithmetic-coded or lossless JPEGs.
 * @param {Buffer} buf
 * @param {number} p position of the SOF marker
 * @param {number} marker
 * @returns {LogoImage|null}
 */
function jpegFromSof(buf, p, marker) {
  if (marker > 0xc2 || buf[p + 4] !== 8) return null; // only 8 bits per channel
  const comps = buf[p + 9];
  if (comps !== 1 && comps !== 3) return null; // CMYK would need a color profile
  return { kind: 'jpeg', data: buf, h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7), comps };
}

/** Read PNG sections: header (IHDR), palette, transparency, image data. @param {Buffer} buf @returns {PngInfo} */
function readPngChunks(buf) {
  const info = { w: 0, h: 0, depth: 0, ctype: 0, interlace: 0, palette: null, trns: null, idat: [] };
  let p = 8;
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') Object.assign(info, { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], ctype: data[9], interlace: data[12] });
    else if (type === 'PLTE') info.palette = data;
    else if (type === 'tRNS') info.trns = data;
    else if (type === 'IDAT') info.idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  return info;
}
/**
 * Paeth predictor (PNG filter 4).
 * @param {number} a left
 * @param {number} b above
 * @param {number} c above left
 * @returns {number}
 */
export function paeth(a, b, c) {
  const estimate = a + b - c, pa = Math.abs(estimate - a), pb = Math.abs(estimate - b), pc = Math.abs(estimate - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
/**
 * Unfilter one row (a = left, b = above, c = above left).
 * @param {Buffer} raw inflated data (one filter byte per row)
 * @param {Buffer} px target pixels
 * @param {number} y row
 * @param {number} stride bytes per row without the filter byte
 * @param {number} channels bytes per pixel
 * @returns {boolean} false for an unknown filter
 */
function unfilterRow(raw, px, y, stride, channels) {
  const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
  if (filter > PNG_FILTER.PAETH) return false; // unknown filter → file broken
  for (let x = 0; x < stride; x++) {
    const a = x >= channels ? px[dst + x - channels] : 0, b = y ? px[dst - stride + x] : 0, c = x >= channels && y ? px[dst - stride + x - channels] : 0;
    let v = raw[src + x];
    if (filter === PNG_FILTER.SUB) v += a; else if (filter === PNG_FILTER.UP) v += b; else if (filter === PNG_FILTER.AVERAGE) v += (a + b) >> 1;
    else if (filter === PNG_FILTER.PAETH) v += paeth(a, b, c);
    px[dst + x] = v & 255;
  }
  return true;
}
/**
 * Palette → RGB, tRNS → alpha per palette color.
 * @param {Buffer} px palette indices
 * @param {number} n number of pixels
 * @param {Buffer} palette
 * @param {Buffer|null} trns
 * @returns {{ rgb: Buffer, alpha: Buffer|null }}
 */
function splitPalette(px, n, palette, trns) {
  const rgb = Buffer.alloc(n * 3), alpha = trns ? Buffer.alloc(n) : null;
  for (let i = 0; i < n; i++) {
    const k = px[i];
    rgb[i * 3] = palette[k * 3]; rgb[i * 3 + 1] = palette[k * 3 + 1]; rgb[i * 3 + 2] = palette[k * 3 + 2];
    if (alpha) alpha[i] = k < trns.length ? trns[k] : 255;
  }
  return { rgb, alpha };
}
/**
 * Separate gray+alpha or RGB+alpha into color and alpha.
 * @param {Buffer} px
 * @param {number} n number of pixels
 * @param {number} colorChannels 1 or 3
  * @param {number} channels channels per pixel including alpha
 * @returns {{ color: Buffer, alpha: Buffer }}
 */
function splitAlphaChannel(px, n, colorChannels, channels) {
  const color = Buffer.alloc(n * colorChannels), alpha = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < colorChannels; k++) color[i * colorChannels + k] = px[i * channels + k];
    alpha[i] = px[i * channels + colorChannels];
  }
  return { color, alpha };
}
/**
  * Gray/RGB with tRNS: one color counts as transparent (key color, 16-bit values; for 8 bit the lower byte counts).
 * @param {Buffer} px
 * @param {number} n number of pixels
 * @param {number} ctype color type (0 gray, 2 RGB)
 * @param {number} channels
 * @param {Buffer|null} trns
  * @returns {Buffer|null} alpha channel or null without a key color
 */
function keyColorAlpha(px, n, ctype, channels, trns) {
  if (!trns || !(ctype === 0 ? trns.length >= 2 : trns.length >= 6)) return null;
  const key = ctype === 0 ? [trns[1]] : [trns[1], trns[3], trns[5]];
  const alpha = Buffer.alloc(n, 255);
  for (let i = 0; i < n; i++) if (key.every((v, k) => px[i * channels + k] === v)) alpha[i] = 0;
  return alpha;
}

/**
  * Inflate the image data and unfilter all rows.
 * @param {PngInfo} info
 * @param {number} channels
  * @returns {Buffer|null} pixels or null for too short data/unknown filter
 */
function pngPixels({ w, h, idat }, channels) {
  // Upper limit when inflating: exactly as much as the image may have (no "zip bomb")
  const rawSize = h * (w * channels + 1);
  const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: rawSize });
  if (raw.length < rawSize) return null;
  const stride = w * channels, px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) if (!unfilterRow(raw, px, y, stride, channels)) return null;
  return px;
}

/** Read PNG (8 bit, not interlaced) and separate color/alpha. @param {Buffer} buf @returns {LogoImage|null} */
function png(buf) {
  if (buf.readUInt32BE(0) !== PNG_SIGNATURE) return null;
  const info = readPngChunks(buf);
  const { w, h, depth, ctype, interlace, palette, trns } = info;
  if (depth !== 8 || interlace || !w || !h || w * h > MAX_PNG_PIXELS) return null;
  const channels = PNG_CHANNELS[ctype];
  if (!channels) return null;
  const px = pngPixels(info, channels);
  if (!px) return null;
  const n = w * h;
  if (ctype === PNG_COLOR_PALETTE) {
    if (!palette) return null;
    const { rgb, alpha } = splitPalette(px, n, palette, trns);
    return { kind: 'raw', data: rgb, alpha, w, h, comps: 3 };
  }
  if (ctype === PNG_COLOR_GRAY_ALPHA || ctype === PNG_COLOR_RGB_ALPHA) {
    const colorChannels = ctype === PNG_COLOR_GRAY_ALPHA ? 1 : 3;
    const { color, alpha } = splitAlphaChannel(px, n, colorChannels, channels);
    return { kind: 'raw', data: color, alpha, w, h, comps: colorChannels };
  }
  return { kind: 'raw', data: px, alpha: keyColorAlpha(px, n, ctype, channels, trns), w, h, comps: channels };
}
