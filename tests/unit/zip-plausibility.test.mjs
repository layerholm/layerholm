// Every ZIP reader of the app (lib/util/zip3mf.js) refuses a directory whose statements cannot be true: stored entry with two
// different sizes, a method other than stored/deflate, shared data, data beyond the end of the file. All archives are a few hundred
// bytes, built here. Counter-check: with the old zip3mf.js the "refused" tests are red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { zipList, readZipEntries, readZipEntriesAsync, zipHasEntry, zipUnpackedSize } from '../../layerholm/lib/util/zip3mf.js';
import { zipFiles } from '../../layerholm/lib/util/zip.js';
import { checkModelFile } from '../../layerholm/lib/library/model-check.js';

const MAX32 = 0xffffffff;
/** Selects every entry. */
const ALL = () => true;
const MODEL = '<model><resources/><build/></model>';

/** Little-endian fields as one Buffer: [[bytes, value], …]. */
function fields(list) {
  const out = Buffer.alloc(list.reduce((n, [size]) => n + size, 0));
  let at = 0;
  for (const [size, value] of list) {
    if (size === 8) out.writeBigUInt64LE(BigInt(value), at); else out.writeUIntLE(value, at, size);
    at += size;
  }
  return out;
}

/** Local header, name, data and (for a data descriptor) the trailer of one entry. */
function localPart(e, packed, { descriptor }) {
  const name = Buffer.from(e.name);
  const head = fields([[4, 0x04034b50], [2, 20], [2, descriptor ? 8 : 0], [2, e.method], [4, 0], [4, 0],
    [4, descriptor ? 0 : packed.length], [4, descriptor ? 0 : e.data.length], [2, name.length], [2, 0]]);
  const trailer = descriptor ? fields([[4, 0x08074b50], [4, 0], [4, packed.length], [4, e.data.length]]) : Buffer.alloc(0);
  return Buffer.concat([head, name, packed, trailer]);
}

/** Central directory record; `claim` overrides what the directory states. */
function centralPart(e, packed, offset, { zip64 }) {
  const name = Buffer.from(e.name);
  const said = { usize: e.data.length, csize: packed.length, local: offset, ...e.claim };
  const extra = zip64 ? fields([[2, 1], [2, 24], [8, said.usize], [8, said.csize], [8, said.local]]) : Buffer.alloc(0);
  /** With ZIP64 the header holds the marker, the extra field the value. */
  const big = (value) => (zip64 ? MAX32 : value);
  return Buffer.concat([fields([[4, 0x02014b50], [2, 45], [2, 45], [2, 0], [2, e.method], [4, 0], [4, 0], [4, big(said.csize)],
    [4, big(said.usize)], [2, name.length], [2, extra.length], [2, 0], [2, 0], [2, 0], [4, 0], [4, big(said.local)]]), name, extra]);
}

/** End records; ZIP64 adds its own directory end and the locator. */
function endPart(count, size, start, { zip64 }) {
  const end = fields([[4, 0x06054b50], [2, 0], [2, 0], [2, zip64 ? 0xffff : count], [2, zip64 ? 0xffff : count], [4, size],
    [4, zip64 ? MAX32 : start], [2, 0]]);
  if (!zip64) return end;
  const end64 = fields([[4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, size], [8, start]]);
  return Buffer.concat([end64, fields([[4, 0x07064b50], [4, 0], [8, start + size], [4, 1]]), end]);
}

/** Archive from entries { name, data, method, claim? }. */
function archive(entries, options = {}) {
  const locals = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const packed = e.method === 8 ? zlib.deflateRawSync(e.data) : e.data;
    const local = localPart(e, packed, options);
    locals.push(local);
    central.push(centralPart(e, packed, offset, options));
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  return Buffer.concat([...locals, directory, endPart(entries.length, directory.length, offset, options)]);
}

const model = { name: '3D/3dmodel.model', data: Buffer.from(MODEL), method: 8 };
const picture = { name: 'Metadata/plate_1.png', data: Buffer.alloc(300, 7), method: 0 };

/** Every way into the reader has to refuse the archive. */
async function refused(buf, pattern) {
  for (const read of [() => zipList(buf), () => readZipEntries(buf, ALL), () => zipHasEntry(buf, ALL), () => zipUnpackedSize(buf, ALL)]) {
    assert.throws(read, pattern);
  }
  await assert.rejects(() => readZipEntriesAsync(buf, ALL), pattern);
  await assert.rejects(() => checkModelFile(buf, 'a.3mf'), pattern);
}

test('refused: stored entry whose two sizes differ', async () => {
  await refused(archive([model, { ...picture, claim: { usize: 1 } }]), /Größenangaben widersprechen sich/);
  await refused(archive([model, { ...picture, claim: { csize: 10 } }]), /Größenangaben widersprechen sich/);
});

test('refused: packing method other than stored and deflate', async () => {
  await refused(archive([model, { ...picture, method: 12 }]), /die Layerholm nicht liest/);
});

test('refused: two entries on the same data, or one running into the next', async () => {
  await refused(archive([model, picture, { ...picture, name: 'Metadata/plate_2.png', claim: { local: localPart(model,
    zlib.deflateRawSync(model.data), {}).length } }]), /teilt sich Daten/);
  await refused(archive([{ ...picture, claim: { csize: 320, usize: 320 } }, model]), /teilt sich Daten/);
});

test('refused: data or local header beyond the end of the file', async () => {
  await refused(archive([model, { ...picture, claim: { csize: 5000, usize: 5000 } }]), /über das Dateiende/);
  await refused(archive([model, { ...picture, claim: { local: 100_000 } }]), /über das Dateiende/);
});

test('accepted: stored and deflate, data descriptor, ZIP64, and what the app writes itself', async () => {
  for (const options of [{}, { descriptor: true }, { zip64: true }, { descriptor: true, zip64: true }]) {
    const files = readZipEntries(archive([model, picture], options), ALL, true);
    assert.equal(String(files[model.name]), MODEL, JSON.stringify(options));
    assert.deepEqual(files[picture.name], picture.data);
  }
  const cleaned = await checkModelFile(archive([model, picture], { descriptor: true }), 'a.3mf');
  const again = await checkModelFile(cleaned.buf, 'a.3mf'); // writer (zip.js) and reader together
  assert.deepEqual(Object.keys(readZipEntries(again.buf, ALL)).sort(), [model.name, picture.name]);
  assert.equal(zipList(zipFiles([['a/', ''], ['a/b.txt', 'x'], ['empty.txt', '']])).length, 3);
});
