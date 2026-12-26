// Check of uploaded models in the gateway (M4, SEC-5): file name, extension and file header. The gateway unpacks nothing and computes no mesh -
// the app does that first, in quarantine (model-check.js). Entry point: fileName(raw), checkHead(file, suffix, size) (async).
// 3MF (ZIP) and STL (binary or text) are allowed. Everything throws RequestError 400 with a short sentence in everyday language.
import fs from 'node:fs/promises';
import { RequestError } from './sync.js';

const NAME_MAX = 120;
const ZIP_HEAD = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_END = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const ZIP_END_MAX = 65557;
const STL_HEAD_BYTES = 84;
const STL_TRIANGLE_BYTES = 50;
const STL_COUNT_AB = 80;
const TEXT_PROBE_BYTES = 1024;
const SUFFIX_FORM = /\.(3mf|stl)$/i;

/**
 * Clean up the file name: only the last part, without control and format characters, without path separators, at most 120 characters; the extension must be .3mf or .stl.
 * @param {unknown} raw Name from the request
 * @returns {{ name: string, extension: '3mf'|'stl' }}
 * @throws {RequestError} 400
 */
export function fileName(raw) {
  const text = typeof raw === 'string' ? raw : '';
  const name = text.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').split(/[\\/]/).pop()?.trim().replace(/^\.+/, '').slice(-NAME_MAX) || '';
  const m = SUFFIX_FORM.exec(name);
  if (!m || name.length < m[0].length + 1) throw new RequestError(400, 'Erlaubt sind nur Dateien vom Typ 3MF und STL.');
  return { name, extension: /** @type {'3mf'|'stl'} */ (m[1].toLowerCase()) };
}

/**
 * Read the start and end of the file.
 * @param {string} file
 * @param {number} size
 * @returns {Promise<{ head: Buffer, tail: Buffer }>}
 */
async function readMargins(file, size) {
  const f = await fs.open(file, 'r');
  try {
    const head = Buffer.alloc(Math.min(size, TEXT_PROBE_BYTES));
    await f.read(head, 0, head.length, 0);
    const n = Math.min(size, ZIP_END_MAX);
    const end = Buffer.alloc(n);
    await f.read(end, 0, n, size - n);
    return { head, tail: end };
  } finally { await f.close(); }
}

/**
 * Does the start look like an STL? Binary: the triangle count in the header matches the file size exactly. Text: starts with "solid", without null bytes in the sample.
 * @param {Buffer} head first bytes
 * @param {number} size File size
 * @returns {boolean}
 */
function isStl(head, size) {
  if (size >= STL_HEAD_BYTES && head.length >= STL_HEAD_BYTES) {
    const count = head.readUInt32LE(STL_COUNT_AB);
    if (count > 0 && STL_HEAD_BYTES + count * STL_TRIANGLE_BYTES === size) return true;
  }
  return /^\s*solid\b/i.test(head.toString('latin1')) && !head.includes(0);
}

/**
 * Check the file header: 3MF must be a ZIP (start and end), STL must be built like an STL; the extension must match the content.
 * @param {string} file Path of the fully written temp file
 * @param {'3mf'|'stl'} suffix
 * @param {number} size
 * @returns {Promise<void>}
 * @throws {RequestError} 400
 */
export async function checkHead(file, suffix, size) {
  const { head, tail: end } = await readMargins(file, size);
  if (suffix === '3mf') {
    if (!head.subarray(0, ZIP_HEAD.length).equals(ZIP_HEAD)) throw new RequestError(400, 'Das ist keine gültige 3MF-Datei.');
    if (!end.includes(ZIP_END)) throw new RequestError(400, 'Die 3MF-Datei ist unvollständig oder beschädigt.');
    return;
  }
  if (head.subarray(0, ZIP_HEAD.length).equals(ZIP_HEAD)) throw new RequestError(400, 'Die Endung passt nicht zum Inhalt: Das ist keine STL-Datei.');
  if (!isStl(head, size)) throw new RequestError(400, 'Das ist keine gültige STL-Datei.');
}
