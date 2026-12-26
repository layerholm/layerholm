// ZIP build for tests (Deflate, without a library) – shared by the unit tests (profiles, ZIP bombs, audit-run limits).
import zlib from 'node:zlib';

/**
 * Build a ZIP from [name, content]; identical contents (the same Buffer object) are only packed once (bombs with many identical entries).
 * @param {Array<[string, Buffer|string]>} files
 * @returns {Buffer}
 */
export function zipBuild(files) {
  const packCache = new Map(), parts = [], central = [];
  let off = 0;
  for (const [name, content] of files) {
    if (!packCache.has(content)) { const raw = Buffer.from(content); packCache.set(content, { raw, def: zlib.deflateRawSync(raw), crc: zlib.crc32(raw) }); }
    const { raw, def, crc } = packCache.get(content), nb = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(def.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(def.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nb, def); central.push(c, nb); off += 30 + nb.length + def.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
