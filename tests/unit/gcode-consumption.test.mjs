// Filament use and print time from G-code, text and binary, checked against values calculated by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parseGcode, bgcodeToText, gcodeThumb, isBgcode } from '../../layerholm/lib/printing/gcode-meta.js';

/** First plate of a G-code text. @param {string} text @returns {any} */
const plate = (text) => parseGcode(text, 'part.gcode').plates[0];

test('Cura writes metres: grams follow from the length (1.75 mm, 1.24 g/cm³ unless given)', () => {
  // 1.23 m = 1230 mm; cross-section pi*0.875² = 2.405282 mm²; 2958.50 mm³ = 2.958497 cm³ * 1.24 = 3.6685 g
  const p = plate(';TIME:3725\n;Filament used: 1.23m\n');
  assert.equal(p.filaments[0].used_g, 3.67);
  assert.equal(p.filaments[0].used_m, 1.23);
  assert.equal(p.duration_s, 3725);
  assert.equal(p.name, 'part');
  // two extruders: 1000 mm = 2.98 g, 2000 mm = 5.97 g (2405.28 mm³ and 4810.56 mm³ * 1.24)
  const two = plate(';TIME:10\n;Filament used: 1m, 2m\n');
  assert.deepEqual(two.filaments.map((f) => [f.id, f.used_g]), [[1, 2.98], [2, 5.97]]);
  assert.equal(two.weight_g, 8.95);
});

test('diameter and density of the file count: 10 m of 2.85 mm at 1.04 g/cm³', () => {
  // pi*1.425² = 6.379397 mm²; *10000 mm = 63793.97 mm³ = 63.794 cm³ * 1.04 = 66.3457 g
  assert.equal(plate(';filament used [mm] = 10000\n;filament_diameter = 2.85\n;filament_density = 1.04\n').filaments[0].used_g, 66.35);
});

test('grams of the slicer win over the length; a total is used when there are no single values', () => {
  const p = plate('; filament used [mm] = 1000, 500\n; filament used [g] = 3.50, 0.00\n; filament_type = PETG;PLA\n; filament_colour = #ff0000FF;#00FF00\n');
  // second extruder: 0 g given, so its 500 mm count: 1202.64 mm³ * 1.24 = 1.49 g
  assert.deepEqual(p.filaments.map((f) => [f.used_g, f.type, f.color]), [[3.5, 'PETG', '#FF0000'], [1.49, 'PLA', '#00FF00']]);
  assert.equal(plate('; total filament used [g] = 12.34\n').weight_g, 12.34);
});

test('print time in words; a file without any slicer data is refused', () => {
  assert.equal(plate('; estimated printing time (normal mode) = 1d 2h 3m 4s\n').duration_s, 86400 + 7200 + 180 + 4);
  assert.throws(() => parseGcode('G1 X1 Y1\n', 'empty.gcode'), /Keine Slicer-Angaben/);
});

/** One block of a binary G-code. @param {number} type @param {number} comp @param {Buffer} params @param {Buffer} data @param {number} plain @returns {Buffer} */
function block(type, comp, params, data, plain) {
  const head = Buffer.alloc(comp ? 12 : 8);
  head.writeUInt16LE(type, 0); head.writeUInt16LE(comp, 2); head.writeUInt32LE(plain, 4);
  if (comp) head.writeUInt32LE(data.length, 8);
  return Buffer.concat([head, params, data]);
}
/** File from blocks; with checksum type 1 every block ends with four bytes of CRC. @param {Buffer[]} blocks @param {number} checksum @returns {Buffer} */
function bgcode(blocks, checksum) {
  const head = Buffer.alloc(10);
  head.write('GCDE', 0, 'latin1'); head.writeUInt32LE(1, 4); head.writeUInt16LE(checksum, 8);
  return Buffer.concat([head, ...blocks.flatMap((b) => (checksum === 1 ? [b, Buffer.alloc(4, 0xab)] : [b]))]);
}
const enc = Buffer.alloc(2); // encoding of a metadata block
/** Metadata block, plain or deflated. @param {string} text @param {boolean} [packed] @returns {Buffer} */
const meta = (text, packed = false) => {
  const raw = Buffer.from(text);
  return block(3, packed ? 1 : 0, enc, packed ? zlib.deflateSync(raw) : raw, raw.length);
};

test('binary G-code: metadata and thumbnail are read, the motion block ends the reading', () => {
  const params = Buffer.alloc(6); params.writeUInt16LE(0, 0); params.writeUInt16LE(16, 2); params.writeUInt16LE(12, 4);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(200, 7)]); // signature and filler are enough
  for (const checksum of [0, 1]) {
    const file = bgcode([block(5, 0, params, png, png.length), meta('filament used [mm]=1000\n'), meta('estimated printing time (normal mode)=1m 5s', true),
      block(1, 0, enc, Buffer.from('G1'), 2), meta('filament used [g]=999')], checksum);
    assert.ok(isBgcode(file));
    const text = bgcodeToText(file);
    const p = plate(text);
    assert.deepEqual([p.filaments[0].used_g, p.duration_s], [2.98, 65], `checksum type ${checksum}`);
    assert.equal(gcodeThumb(text).toString(), png.toString(), 'thumbnail survives the conversion');
  }
});

test('binary G-code: a cut or damaged file gives what is readable, never a crash', () => {
  const good = meta('filament used [mm]=1000');
  const cut = bgcode([good, meta('filament used [g]=50')], 0).subarray(0, -5);
  assert.equal(plate(bgcodeToText(cut)).filaments[0].used_g, 2.98, 'the block cut off at the end is left out');
  const broken = block(3, 1, enc, Buffer.from('no deflate data'), 100);
  assert.equal(plate(bgcodeToText(bgcode([broken, good], 0))).filaments[0].used_g, 2.98, 'a damaged block is skipped');
  assert.throws(() => bgcodeToText(Buffer.from('G1 X1')), /Kein binärer G-Code/);
  const bomb = meta(`filament used [g]=1\n${'x'.repeat(5 * 1024 * 1024)}`, true);
  assert.throws(() => parseGcode(bgcodeToText(bgcode([bomb], 0))), /Keine Slicer-Angaben/, 'more than 4 MiB unpacked is not read');
});
