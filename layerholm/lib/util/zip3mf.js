// Reads the print data from a sliced Bambu Studio file (.gcode.3mf).
// A 3MF is a ZIP archive; we only extract the small metadata files, never the G-code.
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { toolIndex } from '../printers/hotend-slot.js';
import { tagsFrom } from './html-reader.js';
import { beforeBracket } from './util.js';

// Largest 32-/16-bit value: if it appears in the header, the real value is in the ZIP64 part
const MAX32 = 0xffffffff;
const MAX16 = 0xffff;
/** smallest useful thumbnail in bytes – shorter entries are empty or broken */
const MIN_THUMB_BYTES = 100;
/** largest preview image that is unpacked; a 400 MB "image" stays in the archive (A9e-03) */
export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
// The numbers in the read functions (e.g. off + 28) are fixed field positions per the ZIP specification (APPNOTE.TXT).
const MAX_ENTRY = 512 * 1024 * 1024; // anything larger would not fit into a string anyway
const MAX_TOTAL = 1536 * 1024 * 1024; // all entries read, combined
const MAX_ENTRIES = 20000;
// Zip bomb: from 1 MB unpacked, a compression ratio above 1000 : 1 is suspicious (real 3MF/G-code are far below that)
const BOMB_MIN_SIZE = 1024 * 1024;
const BOMB_MAX_RATIO = 1000;
// Zip bomb made of many small entries: from 64 MB unpacked, the total may be at most 100 times as large as the
// whole file (text metadata, tables and profiles compress 5- to 30-fold)
const BOMB_MIN_TOTAL = 64 * 1024 * 1024;
const BOMB_MAX_TOTAL_RATIO = 100;

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const EOCD_SIZE = 22;
const EOCD_MAX_COMMENT = 65535;
const CENTRAL_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const ZIP64_LOCATOR_SIZE = 20;
const ZIP64_EXTRA_ID = 0x0001;
const METHOD_DEFLATE = 8;
const METHOD_STORED = 0;

/**
 * Fixed fields of an entry in the central ZIP directory.
 * @typedef {object} CentralHeader
 * @property {number} method compression method (8 = deflate)
 * @property {number} csize compressed size
 * @property {number} usize uncompressed size
 * @property {number} nameLen
 * @property {number} extraLen
 * @property {number} commentLen
 * @property {number} local position of the local header
 * @property {string} name
 */

/**
 * A print plate as returned by parse3mf/parseGcode.
 * @typedef {object} PlateInfo
 * @property {number} index
 * @property {string} name
 * @property {number} duration_s
 * @property {number} weight_g
 * @property {string} bed_type
 * @property {string|null} printer_model
 * @property {string} print_profile
 * @property {string[]} objects
 * @property {object[]} filaments
 */

/**
 * Thumbnail of a plate (placed in the file by the slicer): Metadata/plate_<n>.png. Without it the one of plate 1, else the first other one;
 * at most two pictures are unpacked.
 * @param {Buffer} buf 3MF file
 * @param {number} [plate] plate number (default 1)
 * @returns {Buffer|null} PNG or null
 */
export function plateThumb(buf, plate = 1) {
  const names = [`Metadata/plate_${plate}.png`, 'Metadata/plate_1.png'];
  /** @param {(name: string) => boolean} wanted @returns {Record<string, Buffer>} */
  const read = (wanted) => readZipEntries(buf, (n, usize) => usize <= MAX_PREVIEW_BYTES && wanted(n), true);
  const images = read((n) => names.includes(n));
  let other = '';
  /** Takes the first picture of any plate. @param {string} n @returns {boolean} */
  const firstOther = (n) => /^Metadata\/plate_\d+\.png$/i.test(n) && (other ||= n) === n;
  const img = images[names[0]] || images[names[1]] || Object.values(read(firstOther))[0];
  return img && img.length > MIN_THUMB_BYTES && img[0] === 0x89 ? img : null; // 0x89 = first byte of every PNG file
}

/**
 * Position of the end-of-central-directory entry (searched from the end, comment up to 64 KB).
 * @param {Buffer} buf ZIP file
 * @returns {number} position or -1
 */
function findEocd(buf) {
  for (let i = buf.length - EOCD_SIZE; i >= Math.max(0, buf.length - EOCD_SIZE - EOCD_MAX_COMMENT); i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

/**
 * Fixed fields of an entry in the central directory starting at `offset`.
 * @param {Buffer} buf ZIP file
 * @param {number} offset position of the entry
 * @returns {CentralHeader}
 */
function readCentralHeader(buf, offset) {
  const nameLen = buf.readUInt16LE(offset + 28);
  return {
    method: buf.readUInt16LE(offset + 10),
    csize: buf.readUInt32LE(offset + 20),
    usize: buf.readUInt32LE(offset + 24),
    nameLen,
    extraLen: buf.readUInt16LE(offset + 30),
    commentLen: buf.readUInt16LE(offset + 32),
    local: buf.readUInt32LE(offset + 42),
    name: buf.toString('utf8', offset + CENTRAL_HEADER_SIZE, offset + CENTRAL_HEADER_SIZE + nameLen),
  };
}
/**
 * Length of an entry in the central directory (fixed part + name + extra fields + comment).
 * @param {CentralHeader} header entry
 * @returns {number}
 */
const centralEntryLength = (header) => CENTRAL_HEADER_SIZE + header.nameLen + header.extraLen + header.commentLen;

/**
 * Table of contents without unpacking – for checks (zip bomb, forbidden contents).
 * @param {Buffer} buf ZIP file
 * @returns {{ name: string, method: number, csize: number, usize: number }[]}
 * @throws {Error} without a ZIP directory, or for ZIP64
 */
export function zipList(buf) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Keine gültige 3MF-Datei (kein ZIP-Verzeichnis)');
  const count = buf.readUInt16LE(eocd + 10);
  const offset = buf.readUInt32LE(eocd + 16);
  if (count === MAX16 || offset === MAX32) throw new Error('ZIP64-Archive nimmt Layerholm nicht an');
  return directoryHeaders(buf, count, offset).map(({ name, method, csize, usize }) => ({ name, method, csize, usize }));
}

/**
 * Number of entries and start of the central directory – taken from the ZIP64 directory for ZIP64.
 * @param {Buffer} buf ZIP file
 * @param {number} eocd position of the end-of-central-directory entry
 * @returns {{ count: number, off: number }} number of entries and start of the directory
 */
function readDirectoryPosition(buf, eocd) {
  let count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  if (offset !== MAX32 && count !== MAX16) return { count, off: offset };
  const locator = eocd - ZIP64_LOCATOR_SIZE;
  if (locator < 0 || buf.readUInt32LE(locator) !== SIG_ZIP64_LOCATOR) return { count, off: offset };
  const zip64Eocd = Number(buf.readBigUInt64LE(locator + 8));
  if (buf.readUInt32LE(zip64Eocd) === SIG_ZIP64_EOCD) {
    count = Number(buf.readBigUInt64LE(zip64Eocd + 32));
    offset = Number(buf.readBigUInt64LE(zip64Eocd + 48));
  }
  return { count, off: offset };
}

/** size of a 64-bit value in the ZIP64 extra field (bytes) */
const ZIP64_VALUE_SIZE = 8;
/** header of an extra field: id (u16) and length (u16) */
const EXTRA_FIELD_HEADER = 4;

/**
 * Apply the values of the ZIP64 extra field: real sizes/offset in the order usize, csize, offset
 * (only those that are MAX32 in the header).
 * @param {Buffer} buf ZIP file
 * @param {number} pos start of the field values
 * @param {CentralHeader} header is modified
 * @returns {void}
 */
function readZip64Values(buf, pos, header) {
  let cursor = pos;
  if (header.usize === MAX32) { header.usize = Number(buf.readBigUInt64LE(cursor)); cursor += ZIP64_VALUE_SIZE; }
  if (header.csize === MAX32) { header.csize = Number(buf.readBigUInt64LE(cursor)); cursor += ZIP64_VALUE_SIZE; }
  if (header.local === MAX32) header.local = Number(buf.readBigUInt64LE(cursor));
}

/**
 * Find the ZIP64 extra field of the entry and apply it if sizes or offset are MAX32 in the header.
 * @param {Buffer} buf ZIP file
 * @param {number} offset position of the entry in the central directory
 * @param {CentralHeader} header is modified
 * @returns {void}
 */
function applyZip64Extra(buf, offset, header) {
  if (header.csize !== MAX32 && header.local !== MAX32 && header.usize !== MAX32) return;
  const end = offset + CENTRAL_HEADER_SIZE + header.nameLen + header.extraLen;
  let pos = offset + CENTRAL_HEADER_SIZE + header.nameLen;
  while (pos + EXTRA_FIELD_HEADER <= end) {
    const id = buf.readUInt16LE(pos), len = buf.readUInt16LE(pos + 2);
    if (id === ZIP64_EXTRA_ID) { readZip64Values(buf, pos + EXTRA_FIELD_HEADER, header); return; }
    pos += EXTRA_FIELD_HEADER + len;
  }
}

/**
 * Area of the file that belongs to one entry (local header, name, extra field, packed data). Every size check counts
 * what the directory states, so an entry whose statements cannot be true is refused here.
 * @param {Buffer} buf ZIP file
 * @param {CentralHeader} h entry from the central directory
 * @returns {{ name: string, from: number, end: number }}
 * @throws {Error} unknown method, stored entry with two different sizes, no local header or data beyond the end of the file
 */
function entryArea(buf, h) {
  if (h.method !== METHOD_STORED && h.method !== METHOD_DEFLATE) throw new Error(`${h.name}: auf eine Art gepackt, die Layerholm nicht liest`);
  if (h.method === METHOD_STORED && h.usize !== h.csize) throw new Error(`${h.name}: Größenangaben widersprechen sich (beschädigt oder „Zip-Bombe“)`);
  const hasHeader = h.local + LOCAL_HEADER_SIZE <= buf.length && buf.readUInt32LE(h.local) === SIG_LOCAL;
  const end = hasHeader ? h.local + LOCAL_HEADER_SIZE + buf.readUInt16LE(h.local + 26) + buf.readUInt16LE(h.local + 28) + h.csize : Infinity;
  if (end > buf.length) throw new Error(`${h.name}: Inhalt fehlt oder reicht über das Dateiende hinaus (beschädigt)`);
  return { name: h.name, from: h.local, end };
}

/**
 * No two entries may use the same bytes: otherwise a small file can be unpacked many times over.
 * @param {Buffer} buf ZIP file
 * @param {CentralHeader[]} headers all entries of the directory
 * @returns {void}
 * @throws {Error} as entryArea, or for overlapping entries
 */
function rejectImplausibleEntries(buf, headers) {
  let used = 0;
  for (const area of headers.map((h) => entryArea(buf, h)).sort((a, b) => a.from - b.from)) {
    if (area.from < used) throw new Error(`${area.name}: teilt sich Daten mit einem anderen Eintrag (beschädigt oder „Zip-Bombe“)`);
    used = area.end;
  }
}

/**
 * The entries of a central directory, ZIP64 values applied, not checked for plausibility (lib/util/zip-file.js reads the file in pieces and
 * checks the one entry it unpacks).
 * @param {Buffer} buf ZIP file or only its central directory
 * @param {number} count number of entries
 * @param {number} [start] position of the directory
 * @returns {CentralHeader[]}
 */
export function zipDirectory(buf, count, start = 0) {
  const out = [];
  let offset = start;
  for (let n = 0; n < count && offset + CENTRAL_HEADER_SIZE <= buf.length; n++) {
    if (buf.readUInt32LE(offset) !== SIG_CENTRAL) break;
    const header = readCentralHeader(buf, offset);
    applyZip64Extra(buf, offset, header);
    offset += centralEntryLength(header);
    out.push(header);
  }
  return out;
}

/**
 * All entries of the central directory, ZIP64 values applied and checked for plausibility. Every reader goes through here.
 * @param {Buffer} buf ZIP file
 * @param {number} count number of entries
 * @param {number} start position of the directory
 * @returns {CentralHeader[]}
 * @throws {Error} as rejectImplausibleEntries
 */
function directoryHeaders(buf, count, start) {
  const out = zipDirectory(buf, count, start);
  rejectImplausibleEntries(buf, out);
  return out;
}

/**
 * Compressed data of an entry (without unpacking) – with per-entry protection against zip bombs.
 * @param {Buffer} buf ZIP file
 * @param {CentralHeader} h entry from the central directory
 * @returns {Buffer}
 * @throws {Error} on a suspicious compression ratio
 */
function packedData(buf, h) {
  if (h.method === METHOD_DEFLATE && h.csize > 0 && h.usize > BOMB_MIN_SIZE && h.usize / h.csize > BOMB_MAX_RATIO) {
    throw new Error(`${h.name}: verdächtig stark gepackt („Zip-Bombe“?)`);
  }
  const localNameLen = buf.readUInt16LE(h.local + 26), localExtraLen = buf.readUInt16LE(h.local + 28);
  const start = h.local + LOCAL_HEADER_SIZE + localNameLen + localExtraLen;
  return buf.subarray(start, start + h.csize);
}

/**
 * Limit for unpacking: never more than stated in the directory (otherwise the earlier size check would be useless –
 * zip bomb), plus a fixed upper limit so that even an honestly huge entry cannot exhaust memory.
 * @param {CentralHeader} h entry
 * @returns {{ maxOutputLength: number }}
 */
const inflateLimit = (h) => ({ maxOutputLength: Math.max(1, Math.min(h.usize, MAX_ENTRY)) });

/**
 * Translate an unpacking error into an understandable message.
 * @param {CentralHeader} h entry
 * @param {any} e error from zlib
 * @returns {Error}
 */
function inflateError(h, e) {
  const tooLarge = e instanceof RangeError || e.code === 'ERR_BUFFER_TOO_LARGE';
  return new Error(tooLarge ? `${h.name}: entpackt größer als angegeben (beschädigt oder „Zip-Bombe“)` : `${h.name}: nicht lesbar (${e.message})`);
}

/**
 * Unpack one entry (synchronously) – with protection against zip bombs.
 * @param {Buffer} buf ZIP file
 * @param {CentralHeader} h entry from the central directory
 * @returns {Buffer}
 * @throws {Error} on a suspicious compression ratio or unreadable data
 */
function extractEntry(buf, h) {
  const data = packedData(buf, h);
  if (h.method !== METHOD_DEFLATE) return data;
  try { return zlib.inflateRawSync(data, inflateLimit(h)); } catch (e) { throw inflateError(h, e); }
}

/** zlib.inflateRaw as a promise: runs in Node's thread pool and does not block the server */
const inflateRawAsync = promisify(zlib.inflateRaw);

/**
 * Unpack one entry without blocking the server (for uploads that guests may also send).
 * @param {Buffer} buf ZIP file
 * @param {CentralHeader} h entry from the central directory
 * @returns {Promise<Buffer>}
 * @throws {Error} on a suspicious compression ratio or unreadable data
 */
async function extractEntryAsync(buf, h) {
  const data = packedData(buf, h);
  if (h.method !== METHOD_DEFLATE) return Buffer.from(data);
  try { return await inflateRawAsync(data, inflateLimit(h)); } catch (e) { throw inflateError(h, e); }
}

/**
 * Checks the total of the wanted entries: at most MAX_TOTAL and – from a minimum size on – at most
 * BOMB_MAX_TOTAL_RATIO times as large as the whole file. This also catches a bomb made of many small entries
 * that each stay below the per-entry check.
 * @param {number} total unpacked size of the wanted entries
 * @param {number} fileSize size of the ZIP file
 * @returns {void}
 * @throws {Error}
 */
function rejectTotal(total, fileSize) {
  if (total > MAX_TOTAL) throw new Error('Datei entpackt zu groß (über 1,5 GB), beschädigt oder „Zip-Bombe“');
  if (total > BOMB_MIN_TOTAL && total / Math.max(1, fileSize) > BOMB_MAX_TOTAL_RATIO) {
    throw new Error('Datei entpackt verdächtig groß im Verhältnis zur Dateigröße („Zip-Bombe“?)');
  }
}

/**
 * Wanted entries from the central directory – read only, nothing is unpacked; checks count and total.
 * @param {Buffer} buf ZIP file
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @returns {CentralHeader[]}
 * @throws {Error} without a ZIP directory, for too many entries or on suspicion of a zip bomb
 */
function wantedHeaders(buf, wanted) {
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('Keine gültige 3MF-Datei (kein ZIP-Verzeichnis gefunden)');
  const { count, off: start } = readDirectoryPosition(buf, eocd);
  if (count > MAX_ENTRIES) throw new Error('Zu viele Einträge in der Datei');
  const out = directoryHeaders(buf, count, start).filter((h) => wanted(h.name, h.usize));
  rejectTotal(out.reduce((sum, h) => sum + h.usize, 0), buf.length);
  return out;
}

/**
 * Unpacked size of the wanted entries according to the directory, without unpacking.
 * @param {Buffer} buf ZIP file
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @returns {number} bytes
 * @throws {Error} as readZipEntries
 */
export const zipUnpackedSize = (buf, wanted) => wantedHeaders(buf, wanted).reduce((sum, h) => sum + h.usize, 0);

/**
 * Unpacks the wanted entries of a ZIP archive as UTF-8 text.
 * @overload
 * @param {Buffer} buf
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @param {false} [binary]
 * @returns {Record<string, string>}
 */
/**
 * Unpacks the wanted entries of a ZIP archive as a Buffer.
 * @overload
 * @param {Buffer} buf
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @param {true} binary
 * @returns {Record<string, Buffer>}
 */
/**
 * Unpacks the wanted entries of a ZIP archive (including ZIP64).
 * @param {Buffer} buf
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @param {boolean} [binary] true → Buffer, otherwise UTF-8 text
 * @returns {Record<string, string|Buffer>}
 */
export function readZipEntries(buf, wanted, binary = false) {
  /** @type {Record<string, string|Buffer>} */
  const out = {};
  let read = 0;
  for (const header of wantedHeaders(buf, wanted)) {
    const raw = extractEntry(buf, header);
    rejectTotal(read += raw.length, buf.length); // the limit once more, on the bytes really read
    out[header.name] = binary ? Buffer.from(raw) : raw.toString('utf8');
  }
  return out;
}

/**
 * Is there a matching entry? Reads only the directory (including ZIP64) – unpacks nothing, fast even with
 * hundreds of MB of G-code in a sliced 3MF.
 * @param {Buffer} buf ZIP file
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @returns {boolean}
 * @throws {Error} on a broken directory or implausible sizes (as with wantedHeaders/rejectTotal)
 */
export const zipHasEntry = (buf, wanted) => wantedHeaders(buf, wanted).length > 0;

/**
 * Unpacks the wanted entries as Buffers without blocking the server: count and total are checked beforehand from the
 * directory, then entries are unpacked one by one in the thread pool.
 * @param {Buffer} buf ZIP file
 * @param {(name: string, usize: number) => boolean} wanted selection by name (and unpacked size according to the directory)
 * @returns {Promise<Record<string, Buffer>>}
 * @throws {Error} as readZipEntries
 */
export async function readZipEntriesAsync(buf, wanted) {
  /** @type {Record<string, Buffer>} */
  const out = {};
  let read = 0;
  for (const header of wantedHeaders(buf, wanted)) {
    out[header.name] = await extractEntryAsync(buf, header);
    rejectTotal(read += out[header.name].length, buf.length); // the limit once more, on the bytes really read
  }
  return out;
}

/**
 * The plate numbers of the G-code entries of a sliced 3MF, ascending.
 * @param {Buffer} buf ZIP file
 * @returns {number[]}
 * @throws {Error} as readZipEntries
 */
export const zipPlateGcodes = (buf) => wantedHeaders(buf, (n) => PLATE_GCODE.test(n))
  .map((h) => Number(/** @type {RegExpExecArray} */ (PLATE_GCODE.exec(h.name))[1])).sort((a, b) => a - b);

const PLATE_GCODE = /^Metadata\/plate_(\d+)\.gcode$/i;

/**
 * One entry as a stream of unpacked bytes, for files too large to hold as text (the G-code of a plate).
 * @param {Buffer} buf ZIP file
 * @param {string} name entry
 * @returns {import('node:stream').Readable|null} null = no such entry
 * @throws {Error} as readZipEntries; errors while unpacking arrive on the stream
 */
export function zipEntryStream(buf, name) {
  const [header] = wantedHeaders(buf, (n) => n === name);
  if (!header) return null;
  const data = packedData(buf, header);
  const source = Readable.from((function* () { for (let at = 0; at < data.length; at += STREAM_CHUNK) yield data.subarray(at, at + STREAM_CHUNK); })(), { objectMode: false });
  if (header.method !== METHOD_DEFLATE) return source;
  const unpack = zlib.createInflateRaw();
  source.pipe(unpack);
  return unpack;
}

/** bytes of packed data fed to the unpacker at a time */
const STREAM_CHUNK = 64 * 1024;

/** maximum length of a tag whose attributes are read (real tags are a few hundred characters) */
const ATTRS_MAX = 4000;
/**
 * Attributes of an XML tag as an object. Only the first ATTRS_MAX characters – the pattern runs quadratically on long word sequences without "="
 * (audit run 6, A2-16: a 390-byte 3MF blocked for 18 s).
 * @param {string} tagText content of the tag
 * @returns {Record<string, string>}
 */
const attrs = (tagText) => Object.fromEntries([...String(tagText).slice(0, ATTRS_MAX).matchAll(/(?<![\w-])([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

/** Value of a `<metadata key="…" value="…">` entry. @param {string} xml @param {string} key @returns {string|null} */
const meta = (xml, key) => {
  const m = xml.match(new RegExp(`<metadata key="${key}" value="([^"]*)"`));
  return m ? m[1] : null;
};
/** no print bed has more plates than this; protects against crafted files with thousands of empty blocks */
const MAX_PLATE_BLOCKS = 1000;

/**
 * Contents of all <plate>…</plate> blocks – linear via indexOf. A search pattern with "anything up to </plate>" takes
 * quadratic time with many never-closed <plate> tags: a crafted file could block the server for seconds.
 * @param {string} text
 * @returns {string[]}
 */
function plateBlocks(text) {
  const out = [];
  let from = 0;
  while (out.length < MAX_PLATE_BLOCKS) {
    const open = text.indexOf('<plate>', from);
    const close = open < 0 ? -1 : text.indexOf('</plate>', open);
    if (close < 0) break; // without a closing tag no further block can follow
    out.push(text.slice(open + '<plate>'.length, close));
    from = close + '</plate>'.length;
  }
  return out;
}

/** An object number must fit into the three colour bytes of the pick picture */
const PICK_ID_LIMIT = 0x1000000;

/**
 * The labelled objects of one plate and the picture in which every object has the colour of its number (red + green × 256 + blue × 65536).
 * This is what a Bambu printer needs to leave out single objects: `identify_id` is the number its command takes.
 * @param {Buffer} buf sliced 3MF
 * @param {number} plate
 * @returns {{ labelled: boolean, objects: { id: number, name: string }[], pick: Buffer|null }}
 */
export function plateLabels(buf, plate) {
  const config = readZipEntries(buf, (n) => n === 'Metadata/slice_info.config')['Metadata/slice_info.config'] || '';
  const block = plateBlocks(config).find((xml) => Number(meta(xml, 'index')) === plate) || '';
  const objects = tagsFrom(block, 'object').map((t) => attrs(t)).map((a) => ({ id: Number(a.identify_id), name: String(a.name || '') }));
  const name = `Metadata/pick_${plate}.png`, picks = readZipEntries(buf, (n, usize) => usize <= MAX_PREVIEW_BYTES && n === name, true);
  return { labelled: meta(block, 'label_object_enabled') === 'true', objects: objects.filter((o) => Number.isInteger(o.id) && o.id > 0 && o.id < PICK_ID_LIMIT),
    pick: picks[name] || null };
}

/**
 * Plate names from model_settings.config.
 * @param {string} modelSettings
 * @returns {Record<string, string>} { "1": "Name", ... }
 */
function readPlateNames(modelSettings) {
  /** @type {Record<string, string>} */
  const names = {};
  for (const block of plateBlocks(modelSettings)) {
    const id = meta(block, 'plater_id'), name = meta(block, 'plater_name');
    if (id && name) names[id] = name;
  }
  return names;
}

/**
 * Filament lists from project_settings.config (one entry per slot); filamentMap = extruder per filament (1-based),
 * extruders = number of extruders according to the printer profile.
 * @typedef {{ vendors: string[], profiles: string[], types: string[], colours: string[], filamentMap: string[], extruders: number }} ProjectFilaments
 */

/** Filament lists of the project settings. @param {Record<string, unknown>} project @returns {ProjectFilaments} */
function readProjectFilaments(project) {
  const listOf = (key) => (Array.isArray(project[key]) ? project[key] : []);
  return { vendors: listOf('filament_vendor'), profiles: listOf('filament_settings_id'), types: listOf('filament_type'), colours: listOf('filament_colour'),
    filamentMap: listOf('filament_map'), extruders: Math.max(listOf('nozzle_diameter').length, listOf('physical_extruder_map').length) };
}

/**
 * Tool (slicer extruder, 0-based) of a filament on printers with several extruders, otherwise null.
 * H2C: <nozzle id="group_id" extruder_id="1|2"> (1-based); H2D: group_id is already the 0-based extruder; otherwise filament_map
 * (1-based). For the meaning of the numbers (0 = left, 1 = right on H2D/H2C) see lib/printers/hotend-slot.js.
 * @param {Record<string, string>} a attributes of the <filament> tag
 * @param {Record<string, Record<string, string>>} nozzles <nozzle> entries of the plate by id
 * @param {ProjectFilaments} projectFilaments
 * @param {number} slot filament slot, 0-based
 * @returns {number|null}
 */
function filamentTool(a, nozzles, projectFilaments, slot) {
  if (projectFilaments.extruders < 2) return null;
  const group = a.group_id !== undefined ? nozzles[a.group_id] : undefined;
  if (group && group.extruder_id !== undefined) return toolIndex(group.extruder_id, 1);
  if (a.group_id !== undefined) return toolIndex(a.group_id);
  return toolIndex(projectFilaments.filamentMap[slot], 1);
}

/**
 * Filaments used on a plate; missing values come from the project settings.
 * @param {string} plateXml
 * @param {ProjectFilaments} projectFilaments
 * @returns {object[]} only filaments with used_g > 0
 */
function plateFilaments(plateXml, projectFilaments) {
  const { vendors, profiles, types, colours } = projectFilaments;
  // Tags via linear search (lib/util/html-reader.js) instead of /<nozzle ([^>]*)\/>/g – that ran quadratically with many open tags (A2-16)
  const nozzles = Object.fromEntries(tagsFrom(plateXml, 'nozzle').map((t) => { const nozzle = attrs(t); return [nozzle.id, nozzle]; }));
  return tagsFrom(plateXml, 'filament').map((t) => {
    const a = attrs(t); // attributes of the <filament> tag
    const slot = Number(a.id) - 1;
    return {
      id: Number(a.id),
      type: a.type || types[slot] || '',
      color: a.color || colours[slot] || '',
      used_g: Number(a.used_g || 0),
      used_m: Number(a.used_m || 0),
      // The slicer reports the filament explicitly as used (Bambu Studio: directly_used / used_for_object) – even tiny amounts
      // such as 0.37 g for eyes then count as real consumption, not rounding noise (lib/printing/print-auto-booking.js bookLohnt)
      used: a.directly_used === 'true' || a.used_for_object === 'true',
      vendor: vendors[slot] || '',
      profile: beforeBracket(String(profiles[slot] || '')).trim(),
      nozzle_diameter: Number(a.nozzle_diameter || 0) || null,
      volume_type: a.volume_type || (nozzles[a.group_id] && nozzles[a.group_id].volume_type) || '',
      tool: filamentTool(a, nozzles, projectFilaments, slot),
    };
  }).filter((f) => f.used_g > 0);
}

/** largest metadata entry of a sliced 3MF that is read (real ones are at most a few MB) */
const META_ENTRY_MAX = 32 * 1024 * 1024;
/** all plate_N.json combined (audit run 6, A2-20: 46 plates of 32 MB each = 1.66 GB of memory from a 15 MB file) */
const PLATES_JSON_MAX = 32 * 1024 * 1024;
const META_CONFIG = /^Metadata\/(slice_info|project_settings|model_settings)\.config$/;
/**
 * Print type of the plate: from plate_<n>.json, otherwise that of the project.
 * @param {Record<string, string>} entries unpacked metadata
 * @param {number} index
 * @param {Record<string, any>} project
 * @returns {string}
 */
function plateBedType(entries, index, project) {
  const fallback = project.curr_bed_type || '';
  const plateJson = entries[`Metadata/plate_${index}.json`];
  if (!plateJson) return fallback;
  try { return JSON.parse(plateJson).bed_type || fallback; } catch { return fallback; } // broken JSON → the project value is enough
}

/**
 * One plate from slice_info.config; name from model_settings, otherwise first object, file name or a "Plate n" default.
 * @param {string} plateXml
 * @param {number} fallbackIndex
 * @param {{ entries: Record<string, string>, project: Record<string, any>, projectFilaments: ProjectFilaments, plateNames: Record<string, string>, baseName: string }} context
 * @returns {PlateInfo}
 */
function readPlate(plateXml, fallbackIndex, { entries, project, projectFilaments, plateNames, baseName }) {
  const index = Number(meta(plateXml, 'index') || fallbackIndex);
  const objects = [...new Set(tagsFrom(plateXml, 'object').map((t) => attrs(t).name).filter(Boolean))];
  return {
    index,
    name: plateNames[String(index)] || objects[0] || baseName || `Platte ${index}`,
    duration_s: Number(meta(plateXml, 'prediction') || 0),
    weight_g: Number(meta(plateXml, 'weight') || 0),
    bed_type: plateBedType(entries, index, project),
    printer_model: meta(plateXml, 'printer_model_id'),
    print_profile: project.print_settings_id || '',
    objects,
    filaments: plateFilaments(plateXml, projectFilaments),
  };
}

/**
 * Print data of a sliced 3MF.
 * @param {Buffer} buf
 * @param {string} [fileName]
 * @returns {{ plates: PlateInfo[] }}
 * @throws {Error} if the file is not sliced or contains no plates
 */
export function parse3mf(buf, fileName = '') {
  // Metadata is small; a huge entry (crafted, audit run 5, A2-06: 2 × 300 MB = 1.5 GB of memory) is skipped
  const entries = readZipEntries(buf, (n, usize) => usize <= META_ENTRY_MAX && META_CONFIG.test(n));
  const slice = entries['Metadata/slice_info.config'];
  if (!slice) throw new Error('Die Datei ist nicht geslict. In Bambu Studio „geslicte Druckplatte exportieren“ verwenden.');
  // Plate JSON only for the sliced plates and limited in total (A2-20: 46 more of 32 MB each = 1.66 GB of memory)
  const searched = new Set(plateBlocks(slice).map((b, i) => `Metadata/plate_${Number(meta(b, 'index') || i + 1)}.json`));
  let plateCount = 0;
  Object.assign(entries, readZipEntries(buf, (n, usize) => usize <= META_ENTRY_MAX && searched.has(n) && (plateCount += usize) <= PLATES_JSON_MAX));
  /** @type {Record<string, any>} */
  let project = {};
  try { project = JSON.parse(entries['Metadata/project_settings.config'] || '{}'); } catch { project = {}; } // works without project data too
  const context = {
    entries,
    project,
    projectFilaments: readProjectFilaments(project),
    plateNames: readPlateNames(entries['Metadata/model_settings.config'] || ''),
    baseName: fileName.replace(/\.gcode\.3mf$/i, '').replace(/\.3mf$/i, ''),
  };
  const plates = [];
  for (const block of plateBlocks(slice)) plates.push(readPlate(block, plates.length + 1, context));
  if (!plates.length) throw new Error('Die Datei enthält keine geslicten Druckplatten.');
  return { plates };
}
