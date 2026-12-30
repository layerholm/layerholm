// Print data from G-code files of other slicers (PrusaSlicer, OrcaSlicer, SuperSlicer, Cura) – for printers without
// Bambu connection (Klipper/Moonraker, OctoPrint, PrusaLink). Only the comment lines (;) with the
// slicer information: print time, filament per extruder (mm/g), material, color, maker, preview image.
// So that not every print file is stored completely, the app keeps only these comment lines (a "slim" .gcode file).
// Binary G-code (.bgcode, Prusa MK4/XL/MINI) is converted into the same text form when fetched.
import zlib from 'node:zlib';
import { round2, beforeBracket } from '../util/util.js';
import { toolIndex } from '../printers/hotend-slot.js';
import { imageKind } from '../util/image-signature.js';

/**
 * Lookup of a slicer value: the first of the keys with a non-empty value.
 * @callback CommentGetter
 * @param {...string} keys lower-case keys
 * @returns {string|undefined}
 */

/** Seconds per time unit in values like “1d 2h 3m 4s” */
const SECONDS_PER_UNIT = { d: 86400, h: 3600, m: 60, s: 1 };
/** Millimetres per metre (Cura gives the filament length in metres) */
const MM_PER_M = 1000;
/** Cubic millimeters per cubic centimeter (density is given in g/cm³) */
const MM3_PER_CM3 = 1000;
/** smallest useful PNG preview image in bytes – shorter hits are cut off or broken */
const MIN_THUMB_BYTES = 100;

/**
 * Number from a slicer value (comma or dot).
 * @param {unknown} value slicer value
 * @returns {number|null} null if it is not a number
 */
const toNumber = (value) => { const n = Number(String(value ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? n : null; };

/**
 * Value without surrounding quotation marks.
 * @param {unknown} text slicer value
 * @returns {string}
 */
const unquote = (text) => String(text ?? '').trim().replace(/^"(.*)"$/, '$1').trim();

/**
 * List from a slicer value (“a;b;c” or “a,b”).
 * @param {unknown} value slicer value
 * @param {RegExp} [sep] separator
 * @returns {string[]}
 */
const splitList = (value, sep = /[;,]/) => (value === undefined || value === null ? [] : String(value).split(sep).map(unquote));

/** this long a time specification from the G-code may be */
const DURATION_TEXT_MAX = 64;
/**
 * Print time in seconds: "1d 2h 3m 4s" / "2h 5m" / "35m 10s" or a bare number.
 * @param {unknown} text slicer value
 * @returns {number|null}
 */
function durationSeconds(text) {
  if (text === undefined || text === null) return null;
  // Time specifications are short ("1d 2h 3m 4s"); longer ones are truncated – the pattern ran quadratically on long digit sequences (A2-16)
  const t = String(text).slice(0, DURATION_TEXT_MAX);
  let sum = 0, hit = false;
  for (const [, n, unit] of t.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*([dhms])/gi)) { hit = true; sum += Number(n) * SECONDS_PER_UNIT[unit.toLowerCase()]; }
  if (hit) return Math.round(sum);
  const n = toNumber(t);
  return n !== null ? Math.round(n) : null;
}

/**
 * Colour as `#RRGGBB` (alpha is cut off), otherwise ''.
 * @param {unknown} color slicer value
 * @returns {string}
 */
const hexColor = (color) => { const m = String(color || '').trim().match(/^#?([0-9a-f]{6})/i); return m ? `#${m[1].toUpperCase()}` : ''; };

/**
 * Take over a comment line into the value table. Orca writes several values into one line:
 * „; model printing time: 1h 2m; total estimated time: 1h 5m“.
 * @param {string} body comment without leading ";"
 * @param {Map<string, string>} values value table (gets extended)
 * @returns {void}
 */
function addCommentValues(body, values) {
  for (const part of body.split(/;\s*(?=[a-z ]+(?:time|filament)[^=:]*:)/i)) {
    const eq = part.match(/^([^=:]{1,80}?)\s*[=:]\s*(.*)$/);
    if (eq) values.set(eq[1].trim().toLowerCase(), eq[2].trim());
  }
}

/**
 * Comment lines into a dictionary "key → value" (lower case; the last entry wins).
 * @param {string} text G-Code
 * @returns {Map<string, string>}
 */
function commentMap(text) {
  const values = new Map();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trimStart();
    if (!line.startsWith(';')) continue;
    addCommentValues(line.replace(/^;+\s*/, ''), values);
  }
  return values;
}

const DEFAULT_FILAMENT_DIAMETER = 1.75; // mm
const DEFAULT_FILAMENT_DENSITY = 1.24;  // g/cm³ (PLA)

/**
 * Filament length per extruder in mm. Cura writes "Filament used: 1.23m, 0.4m" (metres), PrusaSlicer/Orca "filament used [mm] = …".
 * @param {CommentGetter} get value lookup
 * @returns {(number|null)[]}
 */
function filamentLengthsMm(get) {
  const mm = splitList(get('filament used [mm]', 'filament_used_mm')).map(toNumber);
  if (mm.some((x) => x)) return mm;
  const cura = get('filament used');
  if (!cura) return mm;
  return splitList(cura, /,/).map((x) => { const n = toNumber(String(x).replace(/m$/i, '')); return n === null ? null : n * MM_PER_M; });
}
/**
 * Filament weight per extruder in g; some slicers only give the sum.
 * @param {CommentGetter} get value lookup
 * @returns {(number|null)[]}
 */
function filamentWeightsG(get) {
  const grams = splitList(get('filament used [g]')).map(toNumber);
  if (grams.some((x) => x)) return grams;
  const total = toNumber(get('total filament used [g]', 'filament_weight_total'));
  return total ? [total] : grams;
}

/**
 * Filament colours per extruder; without filament colour the extruder colour.
 * @param {CommentGetter} get value lookup
 * @returns {string[]}
 */
function filamentColors(get) {
  const colors = splitList(get('filament_colour', 'filament_color', 'filament colour'), /;/).map(hexColor);
  return colors.some(Boolean) ? colors : splitList(get('extruder_colour'), /;/).map(hexColor);
}

/**
 * Weight from the length if the slicer gives none (cylinder: length × cross-section × density), to 2 decimal places.
 * @param {number} usedMm length in mm
 * @param {number} diameter mm
 * @param {number} density g/cm³
 * @returns {number} g
 */
function gramsFromLength(usedMm, diameter, density) {
  return Math.round(((usedMm * Math.PI * (diameter / 2) ** 2) / MM3_PER_CM3) * density * 100) / 100;
}

/**
 * Used filaments per extruder (only those with weight > 0).
 * @param {CommentGetter} get value lookup
 * @returns {object[]} filaments like in parse3mf (id, type, color, used_g, used_m, vendor, profile, nozzle_diameter, volume_type)
 */
function readFilaments(get) {
  const mm = filamentLengthsMm(get);
  const grams = filamentWeightsG(get);
  const types = splitList(get('filament_type', 'material', 'filament type'));
  const colors = filamentColors(get);
  const vendors = splitList(get('filament_vendor'), /;/);
  const profiles = splitList(get('filament_settings_id'), /;/);
  const densities = splitList(get('filament_density')).map(toNumber);
  const diameters = splitList(get('filament_diameter')).map(toNumber);
  const nozzle = toNumber(splitList(get('nozzle_diameter'))[0]);
  const tools = filamentTools(get);
  const filaments = [];
  for (let i = 0; i < Math.max(mm.length, grams.length, 1); i++) {
    const usedMm = mm[i] || 0;
    const usedG = grams[i] || (usedMm ? gramsFromLength(usedMm, diameters[i] || diameters[0] || DEFAULT_FILAMENT_DIAMETER,
      densities[i] || densities[0] || DEFAULT_FILAMENT_DENSITY) : 0);
    if (!(usedG > 0)) continue;
    filaments.push({
      id: i + 1, type: types[i] || types[0] || '', color: colors[i] || '', used_g: round2(usedG),
      used_m: Math.round(usedMm / 10) / 100, vendor: vendors[i] || '', // used_m: mm → m with 2 decimal places
      profile: beforeBracket(String(profiles[i] || '')).trim(), nozzle_diameter: nozzle, volume_type: '', tool: tools ? tools(i) : null,
    });
  }
  return filaments;
}

/**
 * Tool (extruder from 0) per filament for printers with several extruders: filament_map (1-based, Bambu/Orca), otherwise
 * filament i = tool i (PrusaSlicer/Orca on toolchangers like Prusa XL: one filament per tool). One extruder → null.
 * @param {CommentGetter} get value lookup
 * @returns {((i: number) => number|null)|null} null = only one extruder
 */
function filamentTools(get) {
  const extruders = Math.max(splitList(get('nozzle_diameter')).length, splitList(get('physical_extruder_map')).length);
  if (extruders < 2) return null;
  const map = splitList(get('filament_map'));
  return (i) => (map.length ? toolIndex(map[i], 1) : toolIndex(i));
}

/** kept start and end of a large G-code file: the slicer comments and preview images stand there, the moves in between are not needed */
export const GCODE_HEAD_BYTES = 8 * 1024 * 1024, GCODE_END_BYTES = 2 * 1024 * 1024;

/**
 * Start and end of a large G-code file. Splitting hundreds of MB into lines stops the server for seconds; binary G-code stays whole.
 * @param {Buffer} buf whole file
 * @returns {Buffer}
 */
export function gcodeEnds(buf) {
  if (buf.length <= GCODE_HEAD_BYTES + GCODE_END_BYTES || isBgcode(buf)) return buf;
  return Buffer.concat([buf.subarray(0, GCODE_HEAD_BYTES), Buffer.from('\n'), buf.subarray(-GCODE_END_BYTES)]);
}

/**
 * Print data from the slicer comments of a G-code – result like parse3mf.
 * @param {string} text G-code (or slim version)
 * @param {string} [fileName] file name, gives the name of the plate
 * @returns {{ plates: Array<{ index: number, name: string, duration_s: number, weight_g: number, bed_type: string,
 *   printer_model: string|null, print_profile: string, objects: object[], filaments: object[] }> }}
 */
export function parseGcode(text, fileName = '') {
  const comments = commentMap(text);
  /**
   * Value of the first existing comment key.
   * @type {CommentGetter}
   */
  const get = (...keys) => {
    for (const key of keys) if (comments.has(key) && comments.get(key) !== '') return comments.get(key);
    return undefined;
  };
  const filaments = readFilaments(get);
  let duration = durationSeconds(get('estimated printing time (normal mode)', 'estimated printing time', 'total estimated time', 'estimated_time'));
  if (duration === null) duration = durationSeconds(get('time')); // Cura: ;TIME:1234
  if (!filaments.length && !duration) throw new Error('Keine Slicer-Angaben (Druckzeit, Filament) in der Datei gefunden.');
  const base = String(fileName).replace(/\.(b?gcode|gco|g)$/i, '');
  return {
    plates: [{
      index: 1, name: base || 'Druck', duration_s: duration || 0,
      weight_g: round2(filaments.reduce((s, f) => s + f.used_g, 0)),
      bed_type: '', printer_model: get('printer_model') || null, print_profile: unquote(get('print_settings_id') || ''),
      objects: [], filaments,
    }],
  };
}

/** at most this many preview image blocks are read (slicers write 1–4) */
const THUMB_MAX_BLOCKS = 16;
/**
 * Preview image blocks as [_, width, height, content]: start and end each with its own search from the last position – linear.
 * The earlier pattern "begin…([\s\S]*?)…end" ran quadratically with many starts without end (test run 5, A2-07: 20,000
 * starts = 3.7 s); a start without end now ends the search.
 * @param {string} text G-Code
 * @returns {Generator<[string, string, string, string]>}
 */
function* thumbBlocks(text) {
  const start = /^;\s*thumbnail(?:_PNG)?\s+begin\s+(\d+)x(\d+)[^\n]*\n/gim, end = /^;\s*thumbnail(?:_PNG)?\s+end/gim;
  for (let n = 0; n < THUMB_MAX_BLOCKS; n++) {
    const a = start.exec(text);
    if (!a) return;
    end.lastIndex = start.lastIndex;
    const e = end.exec(text);
    if (!e) return;
    yield [a[0], a[1], a[2], text.slice(start.lastIndex, e.index)];
    start.lastIndex = end.lastIndex;
  }
}
/**
 * Largest PNG preview image from the comments ("; thumbnail begin 300x300 1234" … "; thumbnail end").
 * @param {string} text G-Code
 * @returns {Buffer|null}
 */
export function gcodeThumb(text) {
  let best = null;
  for (const match of thumbBlocks(String(text))) {
    const px = Number(match[1]) * Number(match[2]);
    if (best && best.px >= px) continue;
    const b64 = match[3].split(/\r?\n/).map((l) => l.replace(/^;\s?/, '').trim()).join('');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > MIN_THUMB_BYTES && imageKind(buf) === 'image/png') best = { px, buf }; // only real PNG (full signature)
  }
  return best ? best.buf : null;
}

// ---------- Binary G-code (.bgcode): convert metadata blocks and preview images into comment lines ----------
// Structure: "GCDE", version (u32), checksum (u16: 0 none, 1 CRC32); then blocks:
// type (u16), compression (u16), size (u32) [, compressed size (u32)], parameters (metadata 2 bytes, image 6 bytes), data, [CRC 4 bytes]
// Types: 0 file, 1 G-code, 2 slicer, 3 printer, 4 print, 5 preview image. We read up to the first G-code block.
const BG_FILE_HEADER = 10;
/** position of the checksum kind in the file header */
const BG_CHECKSUM_TYPE_OFFSET = 8;
/** checksum kind CRC32 – then every block is followed by a 4-byte checksum */
const BG_CHECKSUM_CRC32 = 1;
const BG_CRC_SIZE = 4;
/** block header without compression: type, compression, size */
const BG_BLOCK_HEADER = 8;
/** block header with compression: additionally the compressed size */
const BG_BLOCK_HEADER_COMPRESSED = 12;
/** parameters of a preview image: format, width, height (each u16) */
const BG_THUMB_PARAMS = 6;
/** Parameters of a metadata block: encoding (u16) */
const BG_METADATA_PARAMS = 2;
const BG_BLOCK_GCODE = 1;
const BG_BLOCK_THUMBNAIL = 5;
const BG_METADATA_BLOCKS = [0, 2, 3, 4];
const BG_COMPRESSION_NONE = 0;
const BG_COMPRESSION_DEFLATE = 1;
const BG_IMAGE_PNG = 0;
const THUMB_LINE_LENGTH = 78;

/**
 * Header of a .bgcode block.
 * @typedef {object} BgBlockHeader
 * @property {number} type block type
 * @property {number} comp compression (0 none, 1 Deflate, otherwise Heatshrink)
 * @property {number} headerSize 8 or 12 bytes
 * @property {number} csize size of the (compressed) data
 */

/**
 * Does the buffer start with the marker of a binary G-code?
 * @param {Buffer} buf file content
 * @returns {boolean}
 */
export const isBgcode = (buf) => buf && buf.length >= BG_FILE_HEADER && buf.toString('latin1', 0, 4) === 'GCDE';

/**
 * Header of a block starting at `offset`.
 * @param {Buffer} buf whole file
 * @param {number} offset start of the block
 * @returns {BgBlockHeader|null} null if the file is cut off here
 */
function readBgBlockHeader(buf, offset) {
  const type = buf.readUInt16LE(offset), comp = buf.readUInt16LE(offset + 2), uncompressedSize = buf.readUInt32LE(offset + 4);
  if (!comp) return { type, comp, headerSize: BG_BLOCK_HEADER, csize: uncompressedSize };
  if (offset + BG_BLOCK_HEADER_COMPRESSED > buf.length) return null;
  return { type, comp, headerSize: BG_BLOCK_HEADER_COMPRESSED, csize: buf.readUInt32LE(offset + BG_BLOCK_HEADER) };
}

/**
 * PNG preview image as a "; thumbnail begin …" comment block (other formats/compressed: skipped).
 * @param {Buffer} buf whole file
 * @param {number} paramsOffset position of the image parameters (format, width, height)
 * @param {BgBlockHeader} block block header
 * @param {Buffer} data image data
 * @returns {string[]}
 */
function bgThumbnailLines(buf, paramsOffset, block, data) {
  const format = buf.readUInt16LE(paramsOffset), width = buf.readUInt16LE(paramsOffset + 2), height = buf.readUInt16LE(paramsOffset + 4);
  if (format !== BG_IMAGE_PNG || block.comp) return [];
  const b64 = data.toString('base64');
  const lines = [`; thumbnail begin ${width}x${height} ${b64.length}`];
  for (let i = 0; i < b64.length; i += THUMB_LINE_LENGTH) lines.push(`; ${b64.slice(i, i + THUMB_LINE_LENGTH)}`);
  lines.push('; thumbnail end');
  return lines;
}

/** at most this much unpacked text per metadata block (real files: a few KB) */
const BG_METADATA_MAX_BYTES = 4 * 1024 * 1024;
/** at most this many comment lines from one file (real files: a few hundred) */
const BG_MAX_LINES = 200000;

/**
 * Metadata "key=value" as comment lines; Heatshrink-compressed metadata (rare) is skipped.
 * @param {BgBlockHeader} block Blockkopf
 * @param {Buffer} data block data
 * @returns {string[]}
 */
function bgMetadataLines(block, data) {
  let text = null;
  try {
    if (block.comp === BG_COMPRESSION_NONE) text = data.toString('utf8');
     // upper limit: a few KB of heavily packed data could otherwise yield gigabytes (pack bomb, crash from lack of memory)
    else if (block.comp === BG_COMPRESSION_DEFLATE) text = zlib.inflateSync(data, { maxOutputLength: BG_METADATA_MAX_BYTES }).toString('utf8');
   } catch { text = null; } // damaged or too large block – metadata is then simply missing
  if (!text) return [];
  return text.split(/\r?\n/).filter((line) => line.includes('=')).map((line) => `; ${line.replace(/=/, ' = ')}`);
}

/**
 * Convert binary G-code into comment lines that parseGcode/gcodeThumb understand.
 * @param {Buffer} buf file content
 * @returns {string}
 */
export function bgcodeToText(buf) {
  if (!isBgcode(buf)) throw new Error('Kein binärer G-Code');
  const crcSize = buf.readUInt16LE(BG_CHECKSUM_TYPE_OFFSET) === BG_CHECKSUM_CRC32 ? BG_CRC_SIZE : 0;
  let offset = BG_FILE_HEADER;
  const out = [];
  while (offset + BG_BLOCK_HEADER <= buf.length) {
    const block = readBgBlockHeader(buf, offset);
     if (!block || block.type === BG_BLOCK_GCODE) break; // from the G-code block on only motion commands
    const paramsOffset = offset + block.headerSize;
    const start = paramsOffset + (block.type === BG_BLOCK_THUMBNAIL ? BG_THUMB_PARAMS : BG_METADATA_PARAMS);
    const end = start + block.csize;
    if (end > buf.length) break;
    const data = buf.subarray(start, end);
    const lines = block.type === BG_BLOCK_THUMBNAIL ? bgThumbnailLines(buf, paramsOffset, block, data)
      : BG_METADATA_BLOCKS.includes(block.type) ? bgMetadataLines(block, data) : [];
     // not via push(...lines): very many lines would otherwise blow the call stack
    for (const line of lines) out.push(line);
    if (out.length > BG_MAX_LINES) break;
    offset = end + crcSize;
  }
  return `${out.join('\n')}\n`;
}

/** Default upper limit of the kept comment lines (8 MB) */
const DEFAULT_SLIM_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Collect comment lines from a text G-code stream (piece by piece, without holding the whole file in memory).
 * @param {number} [maxBytes] keep at most this many characters
 * @param {(line: string) => void} [onLine] sees every line, also the moves that are not kept
 * @returns {{ push: (chunk: Buffer|string) => void, end: () => string }}
 */
export function createSlimmer(maxBytes = DEFAULT_SLIM_MAX_BYTES, onLine = () => {}) {
  let rest = '', size = 0;
  const keep = [];
  /**
   * Keep a line if it is a comment and the upper limit is not yet reached.
   * @param {string} line line without line ending
   * @returns {void}
   */
  const take = (line) => {
    onLine(line);
    const trimmed = line.trimStart();
    if (!trimmed.startsWith(';') || size >= maxBytes) return;
    keep.push(trimmed);
    size += trimmed.length + 1;
  };
  return {
    push(chunk) { const s = rest + chunk.toString('utf8'); const lines = s.split('\n'); rest = lines.pop(); lines.forEach(take); },
    end() { if (rest) take(rest); rest = ''; return `${keep.join('\n')}\n`; },
  };
}
