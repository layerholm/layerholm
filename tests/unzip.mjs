// Contents of a ZIP answer, for tests that look for a text inside an export.
import zlib from 'node:zlib';

/** All file contents of a ZIP, unpacked (local file headers only). @param {Buffer} zip @returns {string} */
export function unzipped(zip) {
  let text = '';
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    const packed = zip.readUInt32LE(at + 18), start = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
    const data = zip.subarray(start, start + packed);
    text += (zip.readUInt16LE(at + 8) ? zlib.inflateRawSync(data) : data).toString('utf8');
    at = start + packed;
  }
  return text;
}
