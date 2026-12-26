// ZIP writer (deflate, UTF-8 file names) without a third-party library: 3MF files of the shelf holders, data export,
// cleaned models from uploads.
import zlib from 'node:zlib';
import { promisify } from 'node:util';

const ZIP_LOCAL_HEADER_SIG = 0x04034b50;
const ZIP_CENTRAL_HEADER_SIG = 0x02014b50;
const ZIP_END_SIG = 0x06054b50;
const ZIP_VERSION = 20;
const ZIP_FLAG_UTF8 = 0x0800;
const ZIP_METHOD_DEFLATE = 8;
const ZIP_LOCAL_HEADER_SIZE = 30;
const ZIP_CENTRAL_HEADER_SIZE = 46;
const ZIP_END_SIZE = 22;

/** Lookup table for CRC-32 (polynomial 0xEDB88320, as in ZIP) – precomputed per byte value */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/**
 * CRC-32 (as in ZIP).
 * @param {Buffer} buf data
 * @returns {number}
 */
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/**
 * Packs files as a ZIP (deflate, UTF-8 file names).
 * @param {Array<[string, string|Buffer]>} files [name, content]
 * @returns {Buffer}
 */
export function zipFiles(files) { return zip(files); }

/**
 * Information about a ZIP entry.
 * @typedef {{ crc: number, compressedSize: number, size: number, nameLength: number }} ZipEntryInfo
 */

/** Local header of a ZIP entry. @param {ZipEntryInfo} entry @returns {Buffer} */
function zipLocalHeader({ crc, compressedSize, size, nameLength }) {
  const header = Buffer.alloc(ZIP_LOCAL_HEADER_SIZE);
  header.writeUInt32LE(ZIP_LOCAL_HEADER_SIG, 0); header.writeUInt16LE(ZIP_VERSION, 4);
  header.writeUInt16LE(ZIP_FLAG_UTF8, 6); header.writeUInt16LE(ZIP_METHOD_DEFLATE, 8);
  header.writeUInt32LE(crc, 14); header.writeUInt32LE(compressedSize, 18);
  header.writeUInt32LE(size, 22); header.writeUInt16LE(nameLength, 26);
  return header;
}
/**
 * Entry in the central directory.
 * @param {ZipEntryInfo} entry
 * @param {number} offset position of the local header
 * @returns {Buffer}
 */
function zipCentralHeader({ crc, compressedSize, size, nameLength }, offset) {
  const header = Buffer.alloc(ZIP_CENTRAL_HEADER_SIZE);
  header.writeUInt32LE(ZIP_CENTRAL_HEADER_SIG, 0); header.writeUInt16LE(ZIP_VERSION, 4); header.writeUInt16LE(ZIP_VERSION, 6);
  header.writeUInt16LE(ZIP_FLAG_UTF8, 8); header.writeUInt16LE(ZIP_METHOD_DEFLATE, 10);
  header.writeUInt32LE(crc, 16); header.writeUInt32LE(compressedSize, 20); header.writeUInt32LE(size, 24);
  header.writeUInt16LE(nameLength, 28); header.writeUInt32LE(offset, 42);
  return header;
}
/** End-of-central-directory entry. @param {number} fileCount @param {number} centralSize @param {number} centralOffset @returns {Buffer} */
function zipEndRecord(fileCount, centralSize, centralOffset) {
  const end = Buffer.alloc(ZIP_END_SIZE);
  end.writeUInt32LE(ZIP_END_SIG, 0); end.writeUInt16LE(fileCount, 8); end.writeUInt16LE(fileCount, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(centralOffset, 16);
  return end;
}
/**
 * An already packed ZIP entry.
 * @typedef {{ name: string, data: Buffer, compressed: Buffer, crc: number }} ZipPacked
 */

/** Assemble a ZIP archive from already packed entries (only write headers and concatenate). @param {ZipPacked[]} packed @returns {Buffer} */
function zipAssemble(packed) {
  const parts = [], central = [];
  let offset = 0;
  for (const { name, data, compressed, crc } of packed) {
    const nameBytes = Buffer.from(name, 'utf8');
    const entry = { crc, compressedSize: compressed.length, size: data.length, nameLength: nameBytes.length };
    parts.push(zipLocalHeader(entry), nameBytes, compressed);
    central.push(zipCentralHeader(entry, offset), nameBytes);
    offset += ZIP_LOCAL_HEADER_SIZE + nameBytes.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(central);
  return Buffer.concat([...parts, centralDirectory, zipEndRecord(packed.length, centralDirectory.length, offset)]);
}

/** Content of an entry as a Buffer. @param {string|Buffer} content @returns {Buffer} */
const zipData = (content) => (Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'));
/** Compression level of the created ZIP files */
const ZIP_LEVEL = 6;

/** Assemble a ZIP archive (deflate, UTF-8 file names). @param {Array<[string, string|Buffer]>} files @returns {Buffer} */
function zip(files) {
  return zipAssemble(files.map(([name, content]) => {
    const data = zipData(content);
    return { name, data, compressed: zlib.deflateRawSync(data, { level: ZIP_LEVEL }), crc: crc32(data) };
  }));
}

/** zlib.deflateRaw as a promise: packs in the Node thread pool, so the server stays reachable */
const deflateRawAsync = promisify(zlib.deflateRaw);

/**
 * Packs files as a ZIP without stalling the server – for large, foreign files (cleaned 3MF from uploads).
 * The checksum comes from zlib.crc32 (native), not from the loop in JavaScript.
 * @param {Array<[string, string|Buffer]>} files [name, content]
 * @returns {Promise<Buffer>}
 */
export async function zipFilesAsync(files) {
  const packed = [];
  for (const [name, content] of files) {
    const data = zipData(content);
    packed.push({ name, data, compressed: await deflateRawAsync(data, { level: ZIP_LEVEL }), crc: zlib.crc32(data) });
  }
  return zipAssemble(packed);
}
