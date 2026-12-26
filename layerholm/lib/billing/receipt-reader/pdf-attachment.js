// Embedded files and images of a PDF for the receipt reader:
//  - attachments (/EmbeddedFile) – for ZUGFeRD/Factur-X they hold the invoice as XML
//  - images of the first pages – in a scanned receipt the page is a single image that
//    text recognition (Tesseract) can read. JPEG (DCTDecode) is taken over unchanged; uncompressed or
//    Flate-packed grayscale, colour and black-and-white images are output as a PNM file (which Tesseract reads).
//    Other kinds (JPEG 2000, CCITT fax, JBIG2, colour palettes) are skipped.
import { isDict, nameOf, numOf, PdfRef } from './pdf-syntax.js';
import { dget, dictAt, getObject, resolve, streamData } from './pdf-file.js';
import { pdfPages } from './pdf-text.js';

/** @typedef {import('./pdf-syntax.js').PdfDict} PdfDict @typedef {import('./pdf-file.js').PdfDoc} PdfDoc */
/** @typedef {{ data: Buffer, ext: 'jpg'|'pnm', mime: string, w: number, h: number }} PdfImage */

/** /EmbeddedFile must appear within this distance after "obj" for us to look at the object more closely */
const PEEK_CHARS = 2000;
const MAX_ATTACHMENTS = 20;
const IMAGE_PAGES = 3;
const MAX_IMAGES = 3;
/** smaller images are logos or lines, not a scanned receipt */
const MIN_SCAN_PIXELS = 200 * 200;
const MAX_PIXELS = 60_000_000;
const BITS_PER_BYTE = 8;
const GRAY_COMPONENTS = 1;
const RGB_COMPONENTS = 3;

/** All embedded files (content unpacked). @param {PdfDoc} doc @returns {Buffer[]} */
export function embeddedFiles(doc) {
  const out = [];
  for (const [num, e] of doc.index) {
    if (out.length >= MAX_ATTACHMENTS) break;
    if (e.off === undefined || !doc.s.slice(e.off, e.off + PEEK_CHARS).includes('/EmbeddedFile')) continue;
    const obj = getObject(doc, num);
    if (!obj || !obj.stream || !isDict(obj.value) || nameOf(obj.value.get('Type')) !== 'EmbeddedFile') continue;
    const raw = streamData(doc, obj);
    if (raw && !raw.imageFilter) out.push(raw.data);
  }
  return out;
}

/**
 * Number of colour components of a colour space (1 grey, 3 RGB) – others (CMYK, palette …) → 0 = do not take over.
 * @param {PdfDoc} doc
 * @param {any} cs
 * @returns {number}
 */
function components(doc, cs) {
  const n = nameOf(cs);
  if (n === 'DeviceGray' || n === 'G' || n === 'CalGray') return GRAY_COMPONENTS;
  if (n === 'DeviceRGB' || n === 'RGB' || n === 'CalRGB') return RGB_COMPONENTS;
  if (!Array.isArray(cs)) return 0;
  const family = nameOf(cs[0]);
  if (family === 'CalGray') return GRAY_COMPONENTS;
  if (family === 'CalRGB') return RGB_COMPONENTS;
  const icc = family === 'ICCBased' ? resolve(doc, cs[1]) : null;
  const iccN = icc instanceof Map ? numOf(icc.get('N')) : null;
  return iccN === GRAY_COMPONENTS || iccN === RGB_COMPONENTS ? iccN : 0;
}

/**
 * Black-and-white image (1 bit) as PBM. In the PDF 0 = black, in PBM 1 = black – so invert (except with /Decode [1 0]).
 * @param {Buffer} data
 * @param {number} w
 * @param {number} h
 * @param {boolean} invert
 * @returns {Buffer|null}
 */
function pbm(data, w, h, invert) {
  const row = Math.ceil(w / BITS_PER_BYTE);
  if (data.length < row * h) return null;
  const px = Buffer.from(data.subarray(0, row * h));
  if (invert) for (let i = 0; i < px.length; i++) px[i] = ~px[i] & 0xff;
  return Buffer.concat([Buffer.from(`P4\n${w} ${h}\n`, 'latin1'), px]);
}

/** 8-bit image as PGM (gray) or PPM (RGB). @param {Buffer} data @param {number} w @param {number} h @param {number} comps @returns {Buffer|null} */
function pnm8(data, w, h, comps) {
  const need = w * h * comps;
  if (data.length < need) return null;
  return Buffer.concat([Buffer.from(`${comps === 1 ? 'P5' : 'P6'}\n${w} ${h}\n255\n`, 'latin1'), data.subarray(0, need)]);
}

/**
 * Convert an image XObject into a file for text recognition.
 * @param {PdfDoc} doc
 * @param {import('./pdf-file.js').PdfObject} obj
 * @returns {PdfImage|null}
 */
function toImage(doc, obj) {
  const d = /** @type {PdfDict} */ (obj.value);
  const w = numOf(dget(doc, d, 'Width')) || 0, h = numOf(dget(doc, d, 'Height')) || 0;
  if (w * h < MIN_SCAN_PIXELS || w * h > MAX_PIXELS) return null;
  const raw = streamData(doc, obj);
  if (!raw) return null;
  if (raw.imageFilter === 'DCTDecode') return { data: Buffer.from(raw.data), ext: 'jpg', mime: 'image/jpeg', w, h };
  if (raw.imageFilter) return null;
  const bpc = numOf(dget(doc, d, 'BitsPerComponent')) || 1;
  const decode = dget(doc, d, 'Decode');
  const flipped = Array.isArray(decode) && decode[0] === 1;
  const mask = dget(doc, d, 'ImageMask') === true;
  const comps = mask ? GRAY_COMPONENTS : components(doc, dget(doc, d, 'ColorSpace'));
  const data = bpc === 1 && comps === GRAY_COMPONENTS ? pbm(raw.data, w, h, mask ? flipped : !flipped) : bpc === BITS_PER_BYTE && comps ? pnm8(raw.data, w, h, comps) : null;
  return data ? { data, ext: 'pnm', mime: 'image/x-portable-anymap', w, h } : null;
}

/**
 * Image objects from the resources of a page (including one level of forms).
 * @param {PdfDoc} doc
 * @param {PdfDict|null} res
 * @param {Set<number>} seen
 * @param {number} depth
 * @returns {number[]} Objektnummern
 */
function imageRefs(doc, res, seen, depth = 0) {
  const xo = dictAt(doc, res, 'XObject');
  const out = [];
  for (const v of xo ? xo.values() : []) {
    if (!(v instanceof PdfRef) || seen.has(v.num)) continue;
    seen.add(v.num);
    const o = getObject(doc, v.num);
    const sub = o && isDict(o.value) ? nameOf(o.value.get('Subtype')) : null;
    if (sub === 'Image') out.push(v.num);
    if (sub === 'Form' && depth < 1) out.push(...imageRefs(doc, dictAt(doc, /** @type {PdfDict} */ (o.value), 'Resources'), seen, depth + 1));
  }
  return out;
}

/** Largest usable image among several. @param {PdfDoc} doc @param {number[]} nums @returns {PdfImage|null} */
function largestImage(doc, nums) {
  const imgs = nums.map((n) => toImage(doc, getObject(doc, n))).filter(Boolean);
  return imgs.sort((a, b) => b.w * b.h - a.w * a.h)[0] || null;
}

/**
 * Per page (the first three) the largest image – in a scan that is the page itself. Order as the pages.
 * @param {PdfDoc} doc
 * @returns {PdfImage[]}
 */
export function scanImages(doc) {
  const seen = new Set();
  return pdfPages(doc).slice(0, IMAGE_PAGES).map((p) => largestImage(doc, imageRefs(doc, p.resources, seen))).filter(Boolean).slice(0, MAX_IMAGES);
}
