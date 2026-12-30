// Read a TrueType font and shrink it for a PDF ("subset") – own code, no library.
//
// What we need:
//   - character → glyph number (table "cmap", format 4 = Unicode BMP)
//   - width per glyph (tables "hhea" + "hmtx"), metrics for the PDF font descriptor (head, OS/2, post)
//   - a shrunken font file: all glyphs keep their number, only the UNUSED ones are emptied.
//     That keeps the mapping glyph number = character code in the PDF (Identity-H) simple, and the file shrinks from
//     about 700 KB to a few KB.
// Only what the font allows may be embedded (OS/2 fsType: bit 1 = "restricted" → rejected).
import fs from 'node:fs';
import { environment } from '../core/environment.js';

// fsType license bits (OS/2): do not embed / embed bitmaps only / no subsetting
const FS_RESTRICTED = 0x0002, FS_BITMAP_ONLY = 0x0200, FS_NO_SUBSET = 0x0100;
// font descriptor flags: 32 = non-symbolic, 64 = italic
const FLAG_NONSYMBOLIC = 32, FLAG_ITALIC = 64;
const CODE_QUESTION_MARK = 0x3f, CODE_SPACE = 32;
/** Emoji, their skin tones, flags, and the invisible characters that join or style them. */
const EMOJI_PART = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u200d\ufe0e\ufe0f\u20e3]/u;
// Table directory: 12 byte header, then 16 bytes per table (name, checksum, offset, length)
const DIRECTORY_HEADER_SIZE = 12;
const TABLE_ENTRY_SIZE = 16;
// Version tag at the start of a TrueType file (alternatively the text "true" for old Mac fonts)
const SFNT_VERSION_TRUETYPE = 0x00010000;
// Fixed-point number 16.16 (e.g. post.italicAngle) → divisor for converting to a decimal number
const FIXED_16_16 = 65536;
// head.checkSumAdjustment = this value − checksum of the whole file (TrueType specification)
const CHECKSUM_MAGIC = 0xb1b0afba;
// Flags of composite glyphs (glyf): arguments as words, scale 2/4/8 bytes, more parts follow
const COMPONENT_ARGS_ARE_WORDS = 0x0001, COMPONENT_HAS_SCALE = 0x0008, COMPONENT_MORE = 0x0020;
const COMPONENT_XY_SCALE = 0x0040, COMPONENT_2X2 = 0x0080;

/**
 * Position of a table in the font file.
 * @typedef {{ off: number, len: number }} TableEntry
 */

/**
  * Glyph as it is really drawn: g = 0 means "do not draw"; uni = character for the copy table.
 * @typedef {{ g: number, uni: number }} ResolvedGlyph
 */

/**
 * Loaded font.
 * @typedef {object} TtfFont
 * @property {string} file
 * @property {number} unitsPerEm
 * @property {number[]} bbox
 * @property {number} ascent
 * @property {number} descent
 * @property {number} capHeight
 * @property {number} flags font descriptor flags
 * @property {number} italicAngle
 * @property {number} numGlyphs
 * @property {(cp: number) => number} glyphOf character → glyph number (0 = missing)
 * @property {(cp: number) => ResolvedGlyph} resolve
 * @property {(g: number) => number} advance width of a glyph in font units
 * @property {(used: number[]) => Buffer} subset shrunken font file
 * @property {(text: string, size: number) => number} width text width in points
 */

/**
 * Read the table directory.
 * @param {Buffer} buf
 * @returns {Record<string, TableEntry>} name → position
 */
function readTables(buf) {
  const count = buf.readUInt16BE(4);
  /** @type {Record<string, TableEntry>} */
  const tables = {};
  for (let i = 0; i < count; i++) {
    const o = DIRECTORY_HEADER_SIZE + i * TABLE_ENTRY_SIZE;
    tables[buf.toString('latin1', o, o + 4)] = { off: buf.readUInt32BE(o + 8), len: buf.readUInt32BE(o + 12) };
  }
  return tables;
}

/**
  * OS/2: license bits and cap height (only present from version 2).
 * @param {Buffer} buf
 * @param {Record<string, TableEntry>} tables
  * @param {number} ascent replacement for the cap height
 * @returns {{ fsType: number, capHeight: number }}
 */
function readOs2(buf, tables, ascent) {
  if (!tables['OS/2']) return { fsType: 0, capHeight: ascent };
  const os2 = tables['OS/2'].off;
  const fsType = buf.readUInt16BE(os2 + 8);
  const capHeight = buf.readUInt16BE(os2) >= 2 && tables['OS/2'].len >= 90 ? buf.readInt16BE(os2 + 88) : ascent;
  return { fsType, capHeight };
}

/**
 * Character table (cmap): preferably format 12 (whole Unicode range, platform 3/10 or 0/4–6),
  * otherwise format 4 (only up to U+FFFF, platform 3/1 or 0/0–3).
 * @param {Buffer} buf
 * @param {number} cmap position of the cmap table
 * @returns {{ format4: number|null, format12: number|null }} start addresses of the subtables
 */
function findCmapSubtables(buf, cmap) {
  let format4 = null, format12 = null;
  for (let i = 0; i < buf.readUInt16BE(cmap + 2); i++) {
    const platform = buf.readUInt16BE(cmap + 4 + i * 8), encoding = buf.readUInt16BE(cmap + 6 + i * 8), off = buf.readUInt32BE(cmap + 8 + i * 8);
    const format = buf.readUInt16BE(cmap + off);
    if (format === 12 && ((platform === 3 && encoding === 10) || (platform === 0 && encoding >= 4))) format12 = format12 || cmap + off;
    if (format === 4 && ((platform === 3 && encoding === 1) || (platform === 0 && encoding <= 3))) format4 = format4 || cmap + off;
  }
  return { format4, format12 };
}

/**
  * Format 12: groups of 12 bytes each (start, end, first glyph), sorted ascending → binary search.
 * @param {Buffer} buf
 * @param {number|null} sub12 position of the subtable
 * @returns {(cp: number) => number}
 */
function format12Lookup(buf, sub12) {
  const groups = sub12 ? buf.readUInt32BE(sub12 + 12) : 0;
  return (cp) => {
    let lo = 0, hi = groups - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, gp = sub12 + 16 + mid * 12;
      const start = buf.readUInt32BE(gp), end = buf.readUInt32BE(gp + 4);
      if (cp < start) hi = mid - 1; else if (cp > end) lo = mid + 1; else return buf.readUInt32BE(gp + 8) + cp - start;
    }
    return 0;
  };
}

/**
  * Format 4, one segment: glyph for a character directly via delta or via the glyph list (RangeOffset).
 * @param {Buffer} buf
 * @param {{ starts: number, deltas: number, ranges: number }} lists position of the segment lists (start, delta, RangeOffset)
  * @param {number} s byte offset of the segment in the lists (segment number × 2)
 * @param {number} cp character code
 * @returns {number} glyph number (0 = missing)
 */
function format4SegmentGlyph(buf, { starts, deltas, ranges }, s, cp) {
  const start = buf.readUInt16BE(starts + s);
  const delta = buf.readInt16BE(deltas + s), rangeOffset = buf.readUInt16BE(ranges + s);
  if (!rangeOffset) return (cp + delta) & 0xffff;
  const glyph = buf.readUInt16BE(ranges + s + rangeOffset + 2 * (cp - start));
  return glyph ? (glyph + delta) & 0xffff : 0;
}

/**
 * Format 4: segments (end, start, delta, RangeOffset); only characters up to U+FFFF.
 * @param {Buffer} buf
 * @param {number|null} sub position of the subtable
 * @returns {(cp: number) => number}
 */
function format4Lookup(buf, sub) {
  const segX2 = sub ? buf.readUInt16BE(sub + 6) : 0;
  const ends = sub + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
  const lists = { starts, deltas, ranges };
  return (cp) => {
    if (cp > 0xffff) return 0;
    for (let s = 0; s < segX2; s += 2) {
      if (buf.readUInt16BE(ends + s) < cp) continue;
      if (buf.readUInt16BE(starts + s) > cp) return 0;
      return format4SegmentGlyph(buf, lists, s, cp);
    }
    return 0;
  };
}

/**
  * Access to a required table.
  * @param {string} file for the error message
 * @param {Record<string, TableEntry>} tables
 * @returns {(name: string) => TableEntry}
  * @throws {Error} if the table is missing
 */
function requiredTable(file, tables) {
  return (name) => { const entry = tables[name]; if (!entry) throw new Error(`${file}: Tabelle ${name} fehlt`); return entry; };
}

/**
  * Metrics from head, maxp, hhea and the position of hmtx (read in this order – missing tables show up this way).
 * @param {Buffer} buf
 * @param {(name: string) => TableEntry} table
 * @returns {{ unitsPerEm: number, bbox: number[], longLoca: boolean, numGlyphs: number, ascent: number, descent: number, numHMetrics: number, hmtx: number }}
 */
function readMetrics(buf, table) {
  const head = table('head').off;
  const unitsPerEm = buf.readUInt16BE(head + 18);
  const bbox = [buf.readInt16BE(head + 36), buf.readInt16BE(head + 38), buf.readInt16BE(head + 40), buf.readInt16BE(head + 42)];
  const longLoca = buf.readInt16BE(head + 50) === 1;
  const numGlyphs = buf.readUInt16BE(table('maxp').off + 4);
  const hhea = table('hhea').off;
  const ascent = buf.readInt16BE(hhea + 4), descent = buf.readInt16BE(hhea + 6);
  const numHMetrics = buf.readUInt16BE(hhea + 34);
  const hmtx = table('hmtx').off;
  return { unitsPerEm, bbox, longLoca, numGlyphs, ascent, descent, numHMetrics, hmtx };
}

/**
  * Check the license: not embeddable or bitmap only (we have none) → reject. "No subsetting" is allowed –
  * then the whole font is embedded (see subset).
 * @param {string} file
 * @param {number} fsType
 * @returns {void}
  * @throws {Error} if the license forbids embedding
 */
function assertEmbeddable(file, fsType) {
  if (fsType & FS_RESTRICTED) throw new Error(`${file}: Die Schrift darf laut Lizenz nicht eingebettet werden`);
  if (fsType & FS_BITMAP_ONLY) throw new Error(`${file}: Die Schrift darf laut Lizenz nur als Bitmap eingebettet werden`);
}

/**
 * Character → glyph number with cache.
 * @param {string} file
 * @param {Buffer} buf
 * @param {number} cmap position of the cmap table
 * @returns {(cp: number) => number}
 * @throws {Error} without a Unicode character table
 */
function cachedGlyphLookup(file, buf, cmap) {
  const { format4, format12 } = findCmapSubtables(buf, cmap);
  if (!format4 && !format12) throw new Error(`${file}: keine Unicode-Zeichentabelle`);
  const lookup = format12 ? format12Lookup(buf, format12) : format4Lookup(buf, format4);
  const glyphCache = new Map();
  /**
    * Looks the glyph up once and remembers it for every further occurrence of the character.
   * @param {number} cp Unicode code point
   * @returns {number} glyph number
   */
  return function glyphOf(cp) {
    if (!glyphCache.has(cp)) glyphCache.set(cp, lookup(cp));
    return glyphCache.get(cp);
  };
}

/**
 * Position of a glyph in glyf (relative to the start of the table) according to the loca table.
 * @param {Buffer} buf
 * @param {number} loca position of the loca table
  * @param {boolean} longLoca 4-byte entries instead of 2-byte (× 2)
 * @returns {(g: number) => [number, number]} [start, end]
 */
function glyphRangeReader(buf, loca, longLoca) {
  return (g) => (longLoca
    ? [buf.readUInt32BE(loca + 4 * g), buf.readUInt32BE(loca + 4 * g + 4)]
    : [buf.readUInt16BE(loca + 2 * g) * 2, buf.readUInt16BE(loca + 2 * g + 2) * 2]);
}

/**
  * Length of a part entry of a composite glyph: header (4), arguments 2 or 4 bytes, then
 * scale 2, 4 or 8 bytes.
 * @param {number} flagBits
 * @returns {number}
 */
function componentRecordLength(flagBits) {
  const argBytes = flagBits & COMPONENT_ARGS_ARE_WORDS ? 4 : 2;
  const scaleBytes = flagBits & COMPONENT_HAS_SCALE ? 2 : flagBits & COMPONENT_XY_SCALE ? 4 : flagBits & COMPONENT_2X2 ? 8 : 0;
  return 4 + argBytes + scaleBytes;
}

/**
   * Parts of a composite glyph (e.g. A-umlaut = A + diaeresis) – they must go into the shrunken font too.
 * @param {Buffer} buf
 * @param {number} glyf position of the glyf table
 * @param {[number, number]} range start/end of the glyph in glyf
  * @returns {number[]} glyph numbers of the parts (empty for simple glyphs)
 */
function compositeComponents(buf, glyf, [start, end]) {
  if (end <= start || buf.readInt16BE(glyf + start) >= 0) return [];
  const out = [];
  let p = glyf + start + 10, more = true;
  while (more && p + 4 <= glyf + end) { // never read beyond the end of this glyph (broken font)
    const flagBits = buf.readUInt16BE(p);
    out.push(buf.readUInt16BE(p + 2));
    p += componentRecordLength(flagBits);
    more = !!(flagBits & COMPONENT_MORE);
  }
  return out;
}

/**
  * Used glyphs plus all parts of composite glyphs (recursive); glyph 0 (.notdef) is mandatory.
 * @param {number[]} used
 * @param {(g: number) => number[]} componentsOf
 * @returns {Set<number>}
 */
function glyphsToKeep(used, componentsOf) {
  const keep = new Set([0, ...used]);
  const stack = [...keep];
  while (stack.length) {
    // Set: the same glyph can occur several times as a part
    const fresh = [...new Set(componentsOf(stack.pop()))].filter((component) => !keep.has(component));
    fresh.forEach((component) => keep.add(component));
    stack.push(...fresh);
  }
  return keep;
}

/**
  * Rebuild glyf/loca: same glyph numbers, unused glyphs empty, long loca entries.
 * @param {Buffer} buf
 * @param {number} glyf
 * @param {number} numGlyphs
 * @param {(g: number) => [number, number]} glyphRange
 * @param {Set<number>} keep
 * @returns {{ loca: Buffer, glyf: Buffer }}
 */
function rebuildGlyphs(buf, glyf, numGlyphs, glyphRange, keep) {
  const parts = [], locaNew = Buffer.alloc((numGlyphs + 1) * 4);
  let pos = 0;
  for (let g = 0; g < numGlyphs; g++) {
    locaNew.writeUInt32BE(pos, g * 4);
    if (!keep.has(g)) continue;
    const [start, end] = glyphRange(g);
    if (end <= start) continue;
    const data = pad4(buf.subarray(glyf + start, glyf + end));
    parts.push(data); pos += data.length;
  }
  locaNew.writeUInt32BE(pos, numGlyphs * 4);
  return { loca: locaNew, glyf: Buffer.concat(parts) };
}

/**
  * Shrunken font with only the tables a PDF reader needs.
 * @param {Buffer} buf
 * @param {Record<string, TableEntry>} tables
 * @param {{ loca: Buffer, glyf: Buffer }} glyphs rebuilt glyf/loca
 * @returns {Buffer}
 */
function subsetFile(buf, tables, glyphs) {
  /**
    * Copy the table unchanged.
   * @param {string} name table name
    * @returns {Buffer|null} copy or null if it is missing
   */
  const copy = (name) => (tables[name] ? Buffer.from(buf.subarray(tables[name].off, tables[name].off + tables[name].len)) : null);
  const headNew = copy('head');
  headNew.writeUInt32BE(0, 8); // checkSumAdjustment is recalculated in assemble
  headNew.writeInt16BE(1, 50); // long loca table
  return assemble({
    head: headNew, hhea: copy('hhea'), maxp: copy('maxp'), hmtx: copy('hmtx'),
    loca: glyphs.loca, glyf: glyphs.glyf,
    cvt: copy('cvt '), fpgm: copy('fpgm'), prep: copy('prep'),
  });
}

/**
  * Character → glyph as it is really drawn: if the character is missing in the font, a "?" (then the copy
  * table shows "?" too), an emoji or one of its invisible parts is left out. g = 0 means: do not draw at all (.notdef is
  * forbidden in PDF/A). Shared for drawing and width.
 * @param {(cp: number) => number} glyphOf
 * @param {number} cp
 * @returns {ResolvedGlyph}
 */
export function resolveGlyph(glyphOf, cp) {
  const g = glyphOf(cp);
  if (g || cp === CODE_SPACE || EMOJI_PART.test(String.fromCodePoint(cp))) return { g, uni: cp };
  return { g: glyphOf(CODE_QUESTION_MARK), uni: CODE_QUESTION_MARK };
}

/**
 * The text as it is drawn: a line of nothing but emojis would leave no trace (a recipient without a name), so it shows as "?".
 * @param {(cp: number) => ResolvedGlyph} resolve
 * @param {unknown} text
 * @returns {string}
 */
export function drawnText(resolve, text) {
  const whole = String(text);
  return whole.trim() && [...whole].every((ch) => /\s/u.test(ch) || !resolve(Number(ch.codePointAt(0))).g) ? '?' : whole;
}

/**
  * Width of a text in points at font size size (omitted characters do not count).
 * @param {string} text
 * @param {number} size
 * @param {(cp: number) => ResolvedGlyph} resolve
 * @param {(g: number) => number} advance
 * @param {number} unitsPerEm
 * @returns {number}
 */
function textWidth(text, size, resolve, advance, unitsPerEm) {
  let units = 0;
  for (const ch of drawnText(resolve, text)) { const r = resolve(ch.codePointAt(0)); if (r.g) units += advance(r.g); }
  return (units * size) / unitsPerEm;
}

/**
  * Function that builds the shrunken font file for the used glyphs (and their parts).
 * @param {Buffer} buf whole font file
 * @param {Record<string, TableEntry>} tables
 * @param {number} fsType license bits (OS/2)
 * @param {{ glyf: number, numGlyphs: number, glyphRange: (g: number) => [number, number] }} glyphs position of the glyf table,
  *   glyph count and access to the position of a glyph
 * @returns {(used: number[]) => Buffer}
 */
function subsetBuilder(buf, tables, fsType, { glyf, numGlyphs, glyphRange }) {
  /** Parts of a composite glyph. @param {number} g @returns {number[]} */
  const componentsOf = (g) => compositeComponents(buf, glyf, glyphRange(g));
  return (used) => {
    if (fsType & FS_NO_SUBSET) return Buffer.from(buf); // license forbids subsets → whole font
    return subsetFile(buf, tables, rebuildGlyphs(buf, glyf, numGlyphs, glyphRange, glyphsToKeep(used, componentsOf)));
  };
}

/**
 * Load a TrueType file.
 * @param {string} file  path to the .ttf
 * @returns {TtfFont}
  * @throws {Error} on a missing/invalid file, missing tables or a license without embedding
 */
export function loadTtf(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== SFNT_VERSION_TRUETYPE && buf.toString('latin1', 0, 4) !== 'true') throw new Error(`${file}: keine TrueType-Schrift`);
  const tables = readTables(buf);
  const table = requiredTable(file, tables);
  const { unitsPerEm, bbox, longLoca, numGlyphs, ascent, descent, numHMetrics, hmtx } = readMetrics(buf, table);
  /** Width of a glyph; glyphs beyond numHMetrics share the last width. @type {(g: number) => number} */
  const advance = (g) => buf.readUInt16BE(hmtx + 4 * Math.min(g, numHMetrics - 1));
  const { fsType, capHeight } = readOs2(buf, tables, ascent);
  assertEmbeddable(file, fsType);
  const italicAngle = tables.post ? buf.readInt32BE(tables.post.off + 4) / FIXED_16_16 : 0;
  const flags = italicAngle ? FLAG_NONSYMBOLIC | FLAG_ITALIC : FLAG_NONSYMBOLIC;
  const glyphOf = cachedGlyphLookup(file, buf, table('cmap').off);
  const loca = table('loca').off, glyf = table('glyf').off;
  const subset = subsetBuilder(buf, tables, fsType, { glyf, numGlyphs, glyphRange: glyphRangeReader(buf, loca, longLoca) });
  /** Character → actually drawn glyph. @type {(cp: number) => ResolvedGlyph} */
  const resolve = (cp) => resolveGlyph(glyphOf, cp);
  /** Text width in points. @type {(text: string, size: number) => number} */
  const width = (text, size) => textWidth(text, size, resolve, advance, unitsPerEm);
  return { file, unitsPerEm, bbox, ascent, descent, capHeight, flags, italicAngle, numGlyphs, glyphOf, resolve, advance, subset, width };
}

/** Pad to a multiple of 4 bytes (TrueType requires 4-byte alignment). @param {Buffer} data @returns {Buffer} */
const pad4 = (data) => (data.length % 4 ? Buffer.concat([data, Buffer.alloc(4 - (data.length % 4))]) : data);

/** TrueType checksum: sum of all 32-bit words (padded). @param {Buffer} data @returns {number} */
function checksum(data) {
  let sum = 0;
  const padded = pad4(data);
  for (let i = 0; i < padded.length; i += 4) sum = (sum + padded.readUInt32BE(i)) >>> 0;
  return sum;
}

/**
  * Table directory header (count, search helpers) for n tables.
 * @param {number} n
  * @returns {Buffer} directory with room for n entries
 */
function directoryHeader(n) {
  // Search helpers per TrueType specification: largest power of two ≤ n (× entry size), its logarithm and the remainder
  const entrySelector = Math.floor(Math.log2(n)), searchRange = 2 ** entrySelector * TABLE_ENTRY_SIZE;
  const dir = Buffer.alloc(DIRECTORY_HEADER_SIZE + TABLE_ENTRY_SIZE * n);
  dir.writeUInt32BE(SFNT_VERSION_TRUETYPE, 0); dir.writeUInt16BE(n, 4);
  dir.writeUInt16BE(searchRange, 6); dir.writeUInt16BE(entrySelector, 8); dir.writeUInt16BE(n * TABLE_ENTRY_SIZE - searchRange, 10);
  return dir;
}

/**
  * Assemble tables into a valid TrueType file (directory, 4-byte alignment, checksums).
 * @param {Record<string, Buffer|null>} tbls name → content (null = leave out)
 * @returns {Buffer}
 */
function assemble(tbls) {
  /** Table name in the file (always 4 characters). @type {(k: string) => string} */
  const tag = (k) => (k.length === 3 ? `${k} ` : k); // "cvt" is called "cvt " in the file
  const data = Object.fromEntries(Object.entries(tbls).filter(([, v]) => v).map(([k, v]) => [tag(k), v]));
  const names = Object.keys(data).sort();
  const dir = directoryHeader(names.length);
  /** Position of directory entry no. i. @type {(i: number) => number} */
  const entryAt = (i) => DIRECTORY_HEADER_SIZE + i * TABLE_ENTRY_SIZE;
  let offset = dir.length;
  const bodies = [];
  names.forEach((name, i) => {
    const body = data[name], entry = entryAt(i);
    dir.write(name, entry, 'latin1');
    dir.writeUInt32BE(checksum(body), entry + 4); dir.writeUInt32BE(offset, entry + 8); dir.writeUInt32BE(body.length, entry + 12);
    const padded = pad4(body);
    bodies.push(padded); offset += padded.length;
  });
  const font = Buffer.concat([dir, ...bodies]);
  const headIndex = names.indexOf('head');
  if (headIndex >= 0) {
    const headOffset = dir.readUInt32BE(entryAt(headIndex) + 8);
    font.writeUInt32BE((CHECKSUM_MAGIC - checksum(font)) >>> 0, headOffset + 8); // head.checkSumAdjustment
  }
  return font;
}

/**
 * Find fonts: own folder, DejaVu (Debian/Alpine), Liberation, Windows (Arial).
 * @param {string} [dataDir] data folder (subfolder "fonts")
 * @returns {{ regular: string, bold: string }|null}
 */
export function findFonts(dataDir) {
  const candidates = [
    ...(environment('FONT_DIR') ? [[`${environment('FONT_DIR')}/Regular.ttf`, `${environment('FONT_DIR')}/Bold.ttf`]] : []),
    ...(dataDir ? [[`${dataDir}/fonts/Regular.ttf`, `${dataDir}/fonts/Bold.ttf`]] : []),
    ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'],
    ['/usr/share/fonts/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'],
    ['/usr/share/fonts/TTF/DejaVuSans.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'],
    ['/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'],
    ['C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/arialbd.ttf'],
  ];
  for (const [regular, bold] of candidates) if (fs.existsSync(regular)) return { regular, bold: fs.existsSync(bold) ? bold : regular };
  return null;
}
