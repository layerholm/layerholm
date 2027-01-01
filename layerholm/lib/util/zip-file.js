// A ZIP (3MF) on disk, read without loading it: the directory from the end of the file, one entry as a stream. For large sliced files, where
// lib/util/zip3mf.js (works on the whole file in memory) would cost hundreds of MB.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';
import { zipDirectory } from './zip3mf.js';

const SIG_EOCD = 0x06054b50, SIG_ZIP64_LOCATOR = 0x07064b50, SIG_ZIP64_EOCD = 0x06064b50, SIG_LOCAL = 0x04034b50;
const EOCD_SIZE = 22, COMMENT_MAX = 65535, LOCATOR_SIZE = 20, ZIP64_EOCD_SIZE = 56, LOCAL_SIZE = 30;
const MAX32 = 0xffffffff, MAX16 = 0xffff;
// fixed field positions of the ZIP format (APPNOTE.TXT)
const EOCD_COUNT = 10, EOCD_LENGTH = 12, EOCD_FROM = 16;
const LOCATOR_PLACE = 8, END64_COUNT = 32, END64_LENGTH = 40, END64_FROM = 48;
const LOCAL_NAME_LENGTH = 26, LOCAL_EXTRA_LENGTH = 28;
const STORED = 0, DEFLATE = 8;
/** the directory of a sliced file is a few KB */
const DIRECTORY_MAX = 4 * 1024 * 1024;
const ENTRIES_MAX = 20000;
/** from 1 MB unpacked, a ratio above 1000 : 1 is a zip bomb (as lib/util/zip3mf.js) */
const BOMB_MIN = 1024 * 1024, BOMB_RATIO = 1000;
const CHUNK = 64 * 1024;

/** The error of a damaged archive. */
const broken = () => new Error('Keine gültige 3MF-Datei (beschädigt oder abgeschnitten)');

/** Bytes of the file at a position; a position outside is a broken file. @param {number} fd @param {number} from @param {number} length */
function bytesAt(fd, from, length) {
  const buf = Buffer.alloc(Math.max(0, length));
  if (from < 0 || fs.readSync(fd, buf, 0, buf.length, from) !== buf.length) throw broken();
  return buf;
}

/** Where the directory lies (ZIP64 too). @param {number} fd @param {number} size @returns {{ count: number, from: number, length: number }} */
function directoryPlace(fd, size) {
  const tail = bytesAt(fd, Math.max(0, size - EOCD_SIZE - COMMENT_MAX - LOCATOR_SIZE), Math.min(size, EOCD_SIZE + COMMENT_MAX + LOCATOR_SIZE));
  let at = tail.length - EOCD_SIZE;
  while (at >= 0 && tail.readUInt32LE(at) !== SIG_EOCD) at--;
  if (at < 0) throw broken();
  const place = { count: tail.readUInt16LE(at + EOCD_COUNT), length: tail.readUInt32LE(at + EOCD_LENGTH), from: tail.readUInt32LE(at + EOCD_FROM) };
  if (place.count !== MAX16 && place.from !== MAX32) return place;
  if (at < LOCATOR_SIZE || tail.readUInt32LE(at - LOCATOR_SIZE) !== SIG_ZIP64_LOCATOR) throw broken();
  const end = bytesAt(fd, Number(tail.readBigUInt64LE(at - LOCATOR_SIZE + LOCATOR_PLACE)), ZIP64_EOCD_SIZE);
  if (end.readUInt32LE(0) !== SIG_ZIP64_EOCD) throw broken();
  /** A 64-bit value of the record. */
  const value = (/** @type {number} */ position) => Number(end.readBigUInt64LE(position));
  return { count: value(END64_COUNT), length: value(END64_LENGTH), from: value(END64_FROM) };
}

/** Run with the open file and close it again. @template T @param {string} file @param {(fd: number, size: number) => T} use @returns {T} */
function withFile(file, use) {
  const fd = fs.openSync(file, 'r');
  try { return use(fd, fs.fstatSync(fd).size); } finally { fs.closeSync(fd); }
}

/** The entries of the directory. @param {number} fd @param {number} size */
function entriesOf(fd, size) {
  const { count, from, length } = directoryPlace(fd, size);
  if (count > ENTRIES_MAX || length > DIRECTORY_MAX || from + length > size) throw broken();
  return zipDirectory(bytesAt(fd, from, length), count);
}

/** Names and sizes of the entries of a ZIP file. @param {string} file @returns {{ name: string, size: number }[]} */
export const zipFileEntries = (file) => withFile(file, (fd, size) => entriesOf(fd, size).map((h) => ({ name: h.name, size: h.usize })));

/** Where the packed data of an entry lies, with the checks against zip bombs. @param {string} file @param {string} name */
const entryPlace = (file, name) => withFile(file, (fd, size) => {
  const h = entriesOf(fd, size).find((x) => x.name === name);
  if (!h || (h.method !== STORED && h.method !== DEFLATE)) throw broken();
  if (h.method === DEFLATE && h.usize > BOMB_MIN && h.usize / Math.max(1, h.csize) > BOMB_RATIO) throw new Error(`${name}: verdächtig stark gepackt („Zip-Bombe“?)`);
  const local = bytesAt(fd, h.local, LOCAL_SIZE);
  if (local.readUInt32LE(0) !== SIG_LOCAL) throw broken();
  const from = h.local + LOCAL_SIZE + local.readUInt16LE(LOCAL_NAME_LENGTH) + local.readUInt16LE(LOCAL_EXTRA_LENGTH);
  if (from + h.csize > size) throw broken();
  return { from, h };
});

/** Lets at most as many bytes through as the directory states. @param {number} max */
function limit(max) {
  let seen = 0;
  return new Transform({
    /** Count and pass on. */
    transform(chunk, _encoding, done) {
      seen += chunk.length;
      done(seen > max ? new Error('Entpackt größer als angegeben (beschädigt oder „Zip-Bombe“)') : null, chunk);
    },
  });
}

/**
 * One entry as a stream of unpacked bytes. Errors (also while unpacking) arrive on the returned stream.
 * @param {string} file
 * @param {string} name entry
 * @returns {import('node:stream').Readable}
 */
export function zipFileStream(file, name) {
  const { from, h } = entryPlace(file, name);
  const out = limit(h.usize);
  if (!h.csize) { out.end(); return out; }
  const source = fs.createReadStream(file, { start: from, end: from + h.csize - 1, highWaterMark: CHUNK });
  /** @param {Error} e */
  const fail = (e) => out.destroy(new Error(`${name}: nicht lesbar (${e.message})`));
  source.on('error', fail);
  if (h.method === DEFLATE) source.pipe(zlib.createInflateRaw().on('error', fail)).pipe(out);
  else source.pipe(out);
  out.on('close', () => source.destroy());
  return out;
}
