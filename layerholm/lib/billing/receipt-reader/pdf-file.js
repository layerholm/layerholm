// Open a PDF file for the receipt reader: find objects (also in object streams), unpack streams, resolve references.
// The cross-reference table is deliberately not needed – objects are searched in the text (e.g. "12 0 obj"). So
// PDFs with a broken or missing table can be read as well. Protection against "bombs": every unpacked stream and the total
// of all unpacked data are limited, plus a time limit; then reading aborts with PdfError.
import zlib from 'node:zlib';
import { lexer, parseValue, nextToken, PdfRef, PdfError, PdfLimitError, isDict, nameOf, numOf } from './pdf-syntax.js';
import { paeth } from '../../pdf/images.js';

/** @typedef {import('./pdf-syntax.js').PdfValue} PdfValue @typedef {import('./pdf-syntax.js').PdfDict} PdfDict */
/**
 * @typedef {object} PdfLimits
 * @property {number} streamBytes at most this many bytes per unpacked stream
 * @property {number} totalBytes at most this many unpacked bytes in total
 * @property {number} deadline point in time (Date.now()) after which reading is aborted
 */
/**
 * @typedef {object} PdfObject
 * @property {PdfValue} value value or dictionary of the stream
 * @property {{ start: number, end: number }|null} stream position of the raw data in the file (streams only)
 */
/** @typedef {{ at: number, off?: number, stm?: number, idx?: number }} ObjEntry  at = position in the file (newer ones win) */

const MB = 1024 * 1024;
const DEFAULT_LIMITS = { streamBytes: 20 * MB, totalBytes: 80 * MB, timeMs: 6000 };
/** no purchase receipt has more objects – above that it is no receipt or an attack */
const MAX_OBJECTS = 200000;
const OBJ_RE = /(\d{1,7})\s+(\d{1,5})\s+obj\b/g;
const A85_GROUP = 5;
const A85_BASE = 85;
const A85_OFFSET = 33;
const BYTE = 256;
const CR = 13;
const LF = 10;
// "%PDF-" must be within the first 1024 bytes (common PDF readers require this too)
const HEADER_SCAN_BYTES = 1024;
// "endstream" is searched this far behind the end according to /Length (whitespace before it is allowed)
const ENDSTREAM_LOOKAHEAD = 20;

/**
 * @typedef {object} PdfDoc
 * @property {string} s whole file as latin1
 * @property {Buffer} buf
 * @property {Map<number, ObjEntry>} index
 * @property {Map<number, PdfObject>} cache
 * @property {PdfLimits} limits
 * @property {{ used: number }} budget unpacked bytes so far
 */

/** Time up? Then abort (against deliberately nested or huge files). @param {PdfDoc} doc @returns {void} */
export function checkTime(doc) {
  if (Date.now() > doc.limits.deadline) throw new PdfLimitError('PDF zu aufwendig, Zeitgrenze erreicht');
}

/**
 * Open a PDF: record all directly stored objects and those in object streams.
 * @param {Buffer} buf
 * @param {Partial<typeof DEFAULT_LIMITS>} [opts]
 * @returns {PdfDoc}
 * @throws {PdfError} not a PDF file or limits exceeded
 */
export function openPdf(buf, opts = {}) {
  const limits = { ...DEFAULT_LIMITS, ...opts };
  const s = buf.toString('latin1');
  if (!s.slice(0, HEADER_SCAN_BYTES).includes('%PDF-')) throw new PdfError('Keine PDF-Datei');
  /** @type {PdfDoc} */
  const doc = { s, buf, index: new Map(), cache: new Map(), budget: { used: 0 },
    limits: { streamBytes: limits.streamBytes, totalBytes: limits.totalBytes, deadline: Date.now() + limits.timeMs } };
  for (const m of s.matchAll(OBJ_RE)) {
    if (doc.index.size > MAX_OBJECTS) throw new PdfLimitError('PDF hat zu viele Objekte');
    doc.index.set(Number(m[1]), { at: m.index, off: m.index + m[0].length });
  }
  indexObjectStreams(doc);
  return doc;
}

/** Encrypted? (Entry /Encrypt in the trailer or in the cross-reference stream – which is never compressed.) @param {PdfDoc} doc @returns {boolean} */
export const isEncrypted = (doc) => /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(doc.s);

/**
 * Read an object at a position in the file (value, for streams the position of the data).
 * @param {PdfDoc} doc
 * @param {number} off position after 'n g obj'
 * @returns {PdfObject}
 */
function readDirect(doc, off) {
  const lx = lexer(doc.s, off);
  const value = parseValue(lx);
  const save = lx.i;
  const tok = nextToken(lx);
  if (!(tok.t === 'kw' && tok.v === 'stream') || !isDict(value)) { lx.i = save; return { value, stream: null }; }
  let start = lx.i;
  if (doc.s[start] === '\r') start++;
  if (doc.s[start] === '\n') start++;
  return { value, stream: { start, end: streamEnd(doc, value, start) } };
}

/**
 * End of the stream data: /Length if "endstream" follows – otherwise search for "endstream" (broken length).
 * @param {PdfDoc} doc
 * @param {PdfDict} dict
 * @param {number} start
 * @returns {number}
 */
function streamEnd(doc, dict, start) {
  const length = numOf(resolve(doc, dict.get('Length')));
  const afterLength = length !== null && length >= 0 ? doc.s.slice(start + length, start + length + ENDSTREAM_LOOKAHEAD) : '';
  if (length !== null && length >= 0 && /^\s*endstream/.test(afterLength)) return start + length;
  const found = doc.s.indexOf('endstream', start);
  let end = found < 0 ? doc.s.length : found;
  if (doc.buf[end - 1] === LF) end--;
  if (doc.buf[end - 1] === CR) end--;
  return Math.max(start, end);
}

/** Get the object with a number (cached). @param {PdfDoc} doc @param {number} num @returns {PdfObject|null} */
export function getObject(doc, num) {
  if (doc.cache.has(num)) return doc.cache.get(num);
  const e = doc.index.get(num);
  if (!e) return null;
  doc.cache.set(num, { value: null, stream: null }); // placeholder against endless self-references
  let obj = { value: null, stream: null };
  // broken object = empty; only limits (time, size) abort the whole reading
  try { obj = e.off !== undefined ? readDirect(doc, e.off) : readFromStream(doc, e.stm, e.idx); } catch (err) { if (err instanceof PdfLimitError) throw err; }
  doc.cache.set(num, obj);
  return obj;
}

/** Resolve a reference (chains at most a few links long). @param {PdfDoc} doc @param {PdfValue} v @returns {PdfValue} */
export function resolve(doc, v) {
  let cur = v;
  for (let hop = 0; hop < 8 && cur instanceof PdfRef; hop++) {
    const o = getObject(doc, cur.num);
    cur = o ? o.value : null;
  }
  return cur instanceof PdfRef ? null : cur;
}
/**
 * Returns the entry, reference resolved.
 * @param {PdfDoc} doc
 * @param {PdfDict|null} d
 * @param {string} key
 * @returns {PdfValue} entry, reference resolved
 */
export const dget = (doc, d, key) => (d && isDict(d) ? resolve(doc, d.get(key)) : null);
/** Dictionary under a key (reference resolved), otherwise null. @param {PdfDoc} doc @param {PdfDict|null} d @param {string} key @returns {PdfDict|null} */
export const dictAt = (doc, d, key) => { const v = dget(doc, d, key); return isDict(v) ? v : null; };

/** Count unpacked bytes; too many → abort. @param {PdfDoc} doc @param {Buffer} out @returns {Buffer} */
function account(doc, out) {
  doc.budget.used += out.length;
  if (out.length > doc.limits.streamBytes || doc.budget.used > doc.limits.totalBytes) throw new PdfLimitError('PDF entpackt zu groß');
  return out;
}

/**
 * FlateDecode with an upper limit; read truncated streams (happens in real PDFs) as far as possible.
 * @param {PdfDoc} doc
 * @param {Buffer} data
 * @returns {Buffer}
 */
function inflate(doc, data) {
  const max = doc.limits.streamBytes + 1;
  try { return zlib.inflateSync(data, { maxOutputLength: max }); } catch (e) {
    if (e && (e.code === 'ERR_BUFFER_TOO_LARGE' || e instanceof RangeError)) throw new PdfLimitError('PDF entpackt zu groß');
  }
  try { return zlib.inflateSync(data, { maxOutputLength: max, finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e) {
    if (e && (e.code === 'ERR_BUFFER_TOO_LARGE' || e instanceof RangeError)) throw new PdfLimitError('PDF entpackt zu groß');
    return Buffer.alloc(0);
  }
}

/**
 * Returns ASCIIHexDecode.
 * @param {Buffer} data
 * @returns {Buffer} ASCIIHexDecode
 */
const asciiHex = (data) => { const h = data.toString('latin1').split('>')[0].replace(/[^0-9a-fA-F]/g, ''); return Buffer.from(h.length % 2 ? `${h}0` : h, 'hex'); };

/** ASCII85Decode ('z' = four zero bytes, end '~>'). @param {Buffer} data @returns {Buffer} */
function ascii85(data) {
  const s = data.toString('latin1').split('~>')[0].replace(/\s/g, '').replace(/^<~/, '').replace(/z/g, '!!!!!');
  const out = [];
  for (let i = 0; i < s.length; i += A85_GROUP) {
    const group = s.slice(i, i + A85_GROUP).padEnd(A85_GROUP, 'u');
    let v = 0;
    for (const ch of group) v = v * A85_BASE + (ch.charCodeAt(0) - A85_OFFSET);
    const bytes = [v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
    out.push(...bytes.slice(0, Math.min(4, s.length - i - 1)));
  }
  return Buffer.from(out);
}

/**
 * Reverse the PNG prediction (Predictor ≥ 10) – needed for object streams from some generators.
 * @param {Buffer} data
 * @param {PdfDict|null} parms DecodeParms
 * @returns {Buffer}
 */
function unpredict(data, parms) {
  const pred = numOf(parms && parms.get('Predictor')) || 1;
  if (pred < 10) return data;
  const bitsPerPixel = (numOf(parms.get('Colors')) || 1) * (numOf(parms.get('BitsPerComponent')) || 8);
  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const row = Math.ceil((numOf(parms.get('Columns')) || 1) * bitsPerPixel / 8);
  const out = Buffer.alloc(Math.floor(data.length / (row + 1)) * row);
  for (let r = 0; (r + 1) * (row + 1) <= data.length; r++) unfilterRow(data, out, r, row, bpp);
  return out;
}
/**
 * Unfilter one row (0 none, 1 left, 2 up, 3 average, 4 Paeth).
 * @param {Buffer} data
 * @param {Buffer} out
 * @param {number} r row
 * @param {number} row bytes per row
 * @param {number} bpp
 * @returns {void}
 */
function unfilterRow(data, out, r, row, bpp) {
  const type = data[r * (row + 1)], src = r * (row + 1) + 1, dst = r * row;
  for (let i = 0; i < row; i++) {
    const a = i >= bpp ? out[dst + i - bpp] : 0, b = r ? out[dst - row + i] : 0, c = r && i >= bpp ? out[dst - row + i - bpp] : 0;
    out[dst + i] = (data[src + i] + ([0, a, b, (a + b) >> 1, paeth(a, b, c)][type] || 0)) % BYTE;
  }
}
/** Filters that belong to images: unpacking ends here, the data stay as they are. */
const IMAGE_FILTERS = new Set(['DCTDecode', 'JPXDecode', 'CCITTFaxDecode', 'JBIG2Decode']);

/**
 * Apply one filter; unknown filters (LZW …) → null (stream not readable).
 * @param {PdfDoc} doc
 * @param {Buffer} data
 * @param {string} filter
 * @param {PdfDict|null} parms
 * @returns {Buffer|null}
 */
function applyFilter(doc, data, filter, parms) {
  if (filter === 'FlateDecode' || filter === 'Fl') return unpredict(account(doc, inflate(doc, data)), parms);
  if (filter === 'ASCIIHexDecode' || filter === 'AHx') return asciiHex(data);
  if (filter === 'ASCII85Decode' || filter === 'A85') return ascii85(data);
  return null;
}

/**
 * Unpack the data of a stream. Image filters (JPEG …) are left in place: { data, imageFilter }.
 * @param {PdfDoc} doc
 * @param {PdfObject} obj
 * @returns {{ data: Buffer, imageFilter: string|null }|null} null = not readable
 */
export function streamData(doc, obj) {
  if (!obj || !obj.stream || !isDict(obj.value)) return null;
  checkTime(doc);
  const dict = obj.value;
  const f = dget(doc, dict, 'Filter'), p = dget(doc, dict, 'DecodeParms');
  const filters = (Array.isArray(f) ? f : [f]).map(nameOf).filter(Boolean);
  const parms = Array.isArray(p) ? p.map((x) => resolve(doc, x)) : [p];
  let data = doc.buf.subarray(obj.stream.start, obj.stream.end);
  for (let i = 0; i < filters.length; i++) {
    if (IMAGE_FILTERS.has(filters[i])) return { data, imageFilter: filters[i] };
    const parm = parms[i];
    data = applyFilter(doc, data, filters[i], isDict(parm) ? parm : null);
    if (!data) return null;
  }
  return { data, imageFilter: null };
}

/**
 * Record objects in object streams (/Type /ObjStm). If an object appears twice, the one further back applies
 * (incremental updates append new content at the end).
 * @param {PdfDoc} doc
 * @returns {void}
 */
function indexObjectStreams(doc) {
  for (const [num, e] of [...doc.index]) {
    if (e.off === undefined || !/\/ObjStm\b/.test(doc.s.slice(e.off, e.off + 300))) continue;
    const obj = getObject(doc, num);
    if (!obj || nameOf(dget(doc, /** @type {PdfDict} */ (obj.value), 'Type')) !== 'ObjStm') continue;
    for (const [n, idx] of objStmHeader(doc, num)) addStmEntry(doc, n, { at: e.at, stm: num, idx });
  }
  doc.cache.clear(); // do not leave placeholders from the recording step
}
/** Add an entry of an object stream to the object table. @param {PdfDoc} doc @param {number} n @param {ObjEntry} entry @returns {void} */
function addStmEntry(doc, n, entry) {
  const old = doc.index.get(n);
  if (!old || old.at < entry.at) doc.index.set(n, entry);
}

/** @type {WeakMap<PdfDoc, Map<number, { text: string, first: number, offs: number[] }>>} unpacked object streams */
const STM_CACHE = new WeakMap();

/**
 * Read the header of an object stream: pairs 'object number position'.
 * @param {PdfDoc} doc
 * @param {number} stmNum
 * @returns {Array<[number, number]>} [object number, index]
 */
function objStmHeader(doc, stmNum) {
  const st = loadObjStm(doc, stmNum);
  if (!st) return [];
  const lx = lexer(st.text, 0);
  /** @type {Array<[number, number]>} */
  const out = [];
  for (let k = 0; k < st.offs.length; k++) {
    const n = nextToken(lx), off = nextToken(lx);
    if (n.t !== 'num' || off.t !== 'num') break;
    st.offs[k] = off.v;
    out.push([n.v, k]);
  }
  return out;
}

/** Unpack an object stream (once per stream). @param {PdfDoc} doc @param {number} stmNum @returns {{ text: string, first: number, offs: number[] }|null} */
function loadObjStm(doc, stmNum) {
  if (!STM_CACHE.has(doc)) STM_CACHE.set(doc, new Map());
  const cache = STM_CACHE.get(doc);
  if (cache.has(stmNum)) return cache.get(stmNum);
  const e = doc.index.get(stmNum);
  const obj = e && e.off !== undefined ? readDirect(doc, e.off) : null;
  const raw = obj && streamData(doc, obj);
  const dict = obj && isDict(obj.value) ? obj.value : null;
  const objectStream = raw && dict ? {
    text: raw.data.toString('latin1'),
    first: numOf(dict.get('First')) || 0,
    offs: new Array(Math.min(numOf(dict.get('N')) || 0, MAX_OBJECTS)).fill(0),
  } : null;
  cache.set(stmNum, objectStream);
  return objectStream;
}

/** Read an object from an object stream. @param {PdfDoc} doc @param {number} stmNum @param {number} idx @returns {PdfObject} */
function readFromStream(doc, stmNum, idx) {
  const st = loadObjStm(doc, stmNum);
  if (!st || st.offs[idx] === undefined) return { value: null, stream: null };
  return { value: parseValue(lexer(st.text, st.first + st.offs[idx])), stream: null };
}

/** Catalog (/Root): from the last trailer or cross-reference stream, otherwise the first object /Type /Catalog. @param {PdfDoc} doc @returns {PdfDict|null} */
export function catalog(doc) {
  const roots = [...doc.s.matchAll(/\/Root\s+(\d+)\s+(\d+)\s+R/g)];
  const last = roots.at(-1);
  const root = last ? resolve(doc, new PdfRef(Number(last[1]), Number(last[2]))) : null;
  if (isDict(root)) return root;
  for (const num of doc.index.keys()) {
    const o = getObject(doc, num);
    if (o && isDict(o.value) && nameOf(o.value.get('Type')) === 'Catalog') return o.value;
  }
  return null;
}
