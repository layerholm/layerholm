// Check of uploaded model files (files for print wishes that guests may also send).
// Only model files are allowed (no G-code, no sliced 3MF). A 3MF is cut back to geometry and preview images:
// project settings (among others post-processing scripts a slicer would run), G-code and
// everything else are dropped, so a foreign file cannot do any harm when opened in the slicer.
import fs from 'node:fs';
import { zipList, readZipEntriesAsync } from '../util/zip3mf.js';
import { zipFilesAsync } from '../util/zip.js';

/** Extensions of allowed model files */
export const MODEL_FILE_EXTENSIONS = /\.(stl|obj|3mf|step|stp)$/i;
const MB = 1024 * 1024;
/** Maximum size of an uploaded model file (it sits fully in memory during the check) */
export const MAX_MODEL_UPLOAD_BYTES = 100 * MB;
// Limits against "zip bombs": a tiny file that fills memory when unpacked. Guests may upload, so
// the limits apply to the sum of ALL entries; a bomb made of many small entries would otherwise stay below every
// per-entry check (780 × 1 MB of zeros in a 0.9 MB file).
/** even a large project has no more parts (one file per object under 3D/Objects) */
const TMF_MAX_ENTRIES = 1000;
/** unpacked at most this much; the cleaned file sits fully in memory during the check (up to two uploads at once) */
const TMF_MAX_UNPACKED = 200 * MB;
/** Compression ratio from which an entry or the whole file is suspicious (normal 3MF meshes pack about 3 to 15 times) */
const TMF_MAX_RATIO = 50;
/** check the compression ratio only from this unpacked size (small, well compressible XML files are harmless) */
const TMF_RATIO_MIN_SIZE = 4 * MB;
/** binary STL: 80 bytes header + 4 bytes triangle count, then 50 bytes per triangle */
const STL_HEADER_BYTES = 84;
const STL_TRIANGLE_BYTES = 50;
const STL_COUNT_OFFSET = 80;
/** this much of the file start is enough to tell text from binary files and to recognize the STEP header */
const TEXT_SNIFF_BYTES = 65536;
const STL_ASCII_SNIFF_BYTES = 200;

// These entries stay in a cleaned 3MF: table of contents, references, models, preview images
const TMF_KEEP_PATTERNS = [
  /^\[Content_Types\]\.xml$/, /^_rels\/\.rels$/, /^3D\/[^/]+\.model$/i, /^3D\/Objects\/[^/]+\.model$/i, /^3D\/_rels\/[^/]+\.rels$/i,
  /^Metadata\/[^/]+\.png$/i,
];

/**
 * Does this entry stay in the 3MF when cleaning?
 * @param {string} entryName path in the archive
 * @returns {boolean}
 */
const keepTmfEntry = (entryName) => TMF_KEEP_PATTERNS.some((re) => re.test(entryName));

/**
 * Throws if the 3MF would become suspiciously large when unpacked (zip bomb); only the directory is checked, nothing
 * is unpacked for it.
 * @param {{ usize: number, csize: number }[]} list entries with unpacked (usize) and packed size (csize)
 * @param {number} fileSize size of the uploaded file
 * @returns {void}
 * @throws {Error}
 */
function rejectZipBomb(list, fileSize) {
  if (list.length > TMF_MAX_ENTRIES) throw new Error(`3MF mit ungewöhnlich vielen Teilen (über ${TMF_MAX_ENTRIES})`);
  const total = list.reduce((sum, entry) => sum + entry.usize, 0);
  const suspiciousEntry = list.some((e) => e.csize > 0 && e.usize / e.csize > TMF_MAX_RATIO && e.usize > TMF_RATIO_MIN_SIZE);
  const suspiciousTotal = total > TMF_RATIO_MIN_SIZE && total / Math.max(1, fileSize) > TMF_MAX_RATIO;
  if (total > TMF_MAX_UNPACKED || suspiciousEntry || suspiciousTotal) throw new Error('3MF entpackt zu groß (Verdacht auf „Zip-Bombe“)');
}

/**
 * Check a 3MF and cut it back to geometry + preview images. Unpacking and repacking happen asynchronously in the
 * thread pool so a large upload does not stall the server for everyone.
 * @param {Buffer} buf file content
 * @returns {Promise<{ buf: Buffer, removed: string[], kind: '3mf' }>} removed = removed entries
 * @throws {Error} on zip bomb, sliced file or missing model
 */
async function clean3mf(buf) {
  const list = zipList(buf);
  rejectZipBomb(list, buf.length);
  if (list.some((e) => /\.(b?gcode)$/i.test(e.name))) throw new Error('Geslicte 3MF (enthält G-Code). Schick das Modell oder Projekt ohne G-Code.');
  if (!list.some((e) => /^3D\/3dmodel\.model$/i.test(e.name))) throw new Error('Keine gültige 3MF (3D/3dmodel.model fehlt)');
  const keep = await readZipEntriesAsync(buf, keepTmfEntry);
  const removed = list.filter((e) => !keepTmfEntry(e.name) && !e.name.endsWith('/')).map((e) => e.name);
  return { buf: await zipFilesAsync(Object.entries(keep)), removed, kind: '3mf' };
}

/**
 * Is this an STL? Binary: the file size matches the triangle count in the header exactly; otherwise ASCII, starts with "solid".
 * @param {Buffer} buf file content
 * @returns {boolean}
 */
function isStl(buf) {
  const binaryOk = buf.length >= STL_HEADER_BYTES && STL_HEADER_BYTES + buf.readUInt32LE(STL_COUNT_OFFSET) * STL_TRIANGLE_BYTES === buf.length;
  return binaryOk || /^\s*solid/i.test(buf.subarray(0, STL_ASCII_SNIFF_BYTES).toString('latin1'));
}

/** a ZIP ends with this record; with the longest comment it starts at most this far before the end */
const ZIP_END = Buffer.from('PK\x05\x06');
const ZIP_END_BYTES = 22;
const ZIP_COMMENT_MAX = 65535;
const ZIP_END_MAX = ZIP_END_BYTES + ZIP_COMMENT_MAX;
const ZIP_START = Buffer.from('PK\x03\x04');

/** Bytes of an open file from a position on. @param {number} fd @param {number} length @param {number} position @returns {Buffer} */
function readAt(fd, length, position) {
  const buf = Buffer.alloc(length);
  return buf.subarray(0, fs.readSync(fd, buf, 0, length, position));
}

/**
 * Why a stored upload is no usable model file, or null. Reads only the start and the end. Deliberately lenient: it catches
 * empty and cut-off files and nothing a slicer or CAD program writes (a binary STL may have extra bytes at the end).
 * @param {string} file full path
 * @param {string} kind kind of the model (stl, 3mf, gcode.3mf, obj, …)
 * @returns {string|null} sentence for the user
 */
export function brokenModelFile(file, kind) {
  const size = fs.statSync(file).size;
  if (!size) return 'Die Datei ist leer.';
  if (!['stl', '3mf', 'gcode.3mf'].includes(kind)) return null;
  const fd = fs.openSync(file, 'r');
  try {
    const head = readAt(fd, STL_HEADER_BYTES, 0);
    if (kind === 'stl') return binaryStlFits(head, size) || /^(\xef\xbb\xbf)?\s*solid/i.test(head.toString('latin1')) ? null : 'Die STL ist unvollständig oder keine STL.';
    const tail = readAt(fd, Math.min(size, ZIP_END_MAX), Math.max(0, size - ZIP_END_MAX));
    return head.subarray(0, 4).equals(ZIP_START) && tail.includes(ZIP_END) ? null : 'Die 3MF ist beschädigt oder unvollständig.';
  } finally { fs.closeSync(fd); }
}

/** Binary STL with at least one triangle and all the triangles its header names? @param {Buffer} head @param {number} size @returns {boolean} */
function binaryStlFits(head, size) {
  if (head.length < STL_HEADER_BYTES) return false;
  const count = head.readUInt32LE(STL_COUNT_OFFSET);
  return count > 0 && size >= STL_HEADER_BYTES + count * STL_TRIANGLE_BYTES;
}

/**
 * Checks an uploaded model file (guest uploads) and cleans a 3MF.
 * @param {Buffer} buf file content
 * @param {string} name file name
 * @returns {Promise<{ buf: Buffer, removed: string[], kind: '3mf'|'stl'|'obj'|'step' }>}
 * @throws {Error} with an understandable message if the file is not allowed
 */
export async function checkModelFile(buf, name) {
  if (!MODEL_FILE_EXTENSIONS.test(name) || /\.gcode\.3mf$/i.test(name)) {
    throw new Error('Erlaubt sind nur STL, OBJ, 3MF und STEP (keine geslicte Datei, kein G-Code)');
  }
  if (!buf.length) throw new Error('Die Datei ist leer.');
  if (/\.3mf$/i.test(name)) return clean3mf(buf);
  if (/\.stl$/i.test(name)) {
    if (!isStl(buf)) throw new Error('Keine gültige STL-Datei');
    return { buf, removed: [], kind: 'stl' };
  }
  const head = buf.subarray(0, TEXT_SNIFF_BYTES);
  if (head.includes(0)) throw new Error('Keine Textdatei: OBJ und STEP müssen Text sein');
  if (/\.(step|stp)$/i.test(name) && !/ISO-10303-21/.test(head.toString('latin1'))) throw new Error('Keine gültige STEP-Datei');
  return { buf, removed: [], kind: /\.obj$/i.test(name) ? 'obj' : 'step' };
}
