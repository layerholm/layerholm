// Layer preview, the reading side: what each slicer writes, the ways a file can express a move, broken and hostile files, limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGcodeReader, kindOfName, KIND } from '../../layerholm/lib/printing/layer-gcode.js';
import { readLayers, LAYER_LIMITS } from '../../layerholm/lib/printing/layer-job.js';
import { layerBytes, createLayerCache, POINTS_SHOWN } from '../../layerholm/lib/printing/layer-preview.js';
import { zipFileEntries, zipFileStream } from '../../layerholm/lib/util/zip-file.js';
import { zipBuild } from '../zip-build.mjs';
import { tempDir } from '../helpers.mjs';
import { bambu, orca, prusa, cura, sliced3mf, square } from '../layer-files.mjs';

const dir = tempDir('lh-layers-');
let files = 0;

/** Read G-code with the pure reader. @param {string} text @param {number} [chunk] bytes per push */
function parse(text, chunk = 1 << 20) {
  const layers = [], outside = [];
  let layer = null;
  /** The layer at this height, new or seen before. @param {number} z */
  const enter = (z) => { layer = layers.find((l) => l.z === z) || layers[layers.push({ z, lines: [] }) - 1]; };
  /** Forget all, as the store does. */
  const forget = () => { layers.length = 0; outside.length = 0; layer = null; };
  const reader = createGcodeReader({
    line: (kind, tool, x0, y0, x1, y1) => (layer ? layer.lines : outside).push({ kind, tool, x0, y0, x1, y1 }),
    layer: enter,
    restart: forget,
  });
  const bytes = Buffer.from(text, 'latin1');
  for (let at = 0; at < bytes.length; at += chunk) reader.push(bytes.subarray(at, at + chunk));
  return { ...reader.end(), layers, printed: (n) => layers[n].lines.filter((l) => l.kind !== KIND.travel) };
}

/** Write a file and read it like the server does (in the worker). @param {string|Buffer} content */
async function job(content, entry = null, limits = LAYER_LIMITS) {
  const file = path.join(dir, `f${++files}`), out = `${file}.bin`;
  fs.writeFileSync(file, content);
  return { ...(await readLayers({ file, entry, out }, limits)), out };
}

test('Bambu Studio: layers, kinds, filaments, flush counts as tower, start code left out', () => {
  const got = parse(bambu(3));
  assert.deepEqual(got.layers.map((l) => l.z), [0.2, 0.4, 0.6]);
  assert.deepEqual(got.colors, ['#FF0000', '#00FF00']);
  assert.deepEqual(got.bed, [0, 0, 256, 256]);
  assert.equal(got.types, true);
  const kinds = got.printed(0).map((l) => [l.kind, l.tool]);
  assert.deepEqual(kinds, [[1, 0], [1, 0], [1, 0], [1, 0], [2, 0], [KIND.tower, 1], [KIND.tower, 1], [KIND.support, 1]]);
  assert.ok(got.layers.every((l) => l.lines.every((s) => s.y1 !== 1)), 'the priming line before the first layer is not shown');
  assert.equal(got.printed(1)[0].tool, 0, 'T255 and T1000 are commands of the printer, no filament');
});

test('pieces of any size give the same result', () => {
  assert.deepEqual(parse(bambu(2), 7).layers, parse(bambu(2)).layers);
});

test('OrcaSlicer: heights from ;Z:, arcs stay on their circle, settings at the end', () => {
  const got = parse(orca());
  assert.deepEqual(got.layers.map((l) => l.z), [0.3, 0.5]);
  const [first, second] = [got.printed(0).filter((l) => l.kind === KIND.solid), got.printed(0).filter((l) => l.kind === KIND.rim)];
  assert.ok(first.length > 8 && second.length > 8, 'a half circle is many short pieces');
  for (const l of [...first, ...second]) assert.ok(Math.abs(Math.hypot(l.x1 - 100, l.y1 - 100) - 10) < 0.01);
  assert.ok(first.every((l) => l.y1 <= 100.01), 'G2 from the right goes below the centre (clockwise)');
  assert.ok(second.every((l) => l.y1 <= 100.01), 'G3 from the left goes below the centre too (counter-clockwise)');
  assert.equal(got.printed(1)[0].kind, KIND.infill);
  assert.deepEqual(got.colors, ['#112233']);
});

test('arcs by radius and full circles', () => {
  const got = parse('M83\n;LAYER_CHANGE\n;Z:0.2\nG0 X10 Y0\nG3 X-10 Y0 R10 E1\n;LAYER_CHANGE\n;Z:0.4\nG0 X10 Y0\nG2 I-10 J0 E1\n');
  assert.ok(got.printed(0).every((l) => l.y1 >= -0.01 && Math.abs(Math.hypot(l.x1, l.y1) - 10) < 0.01), 'upper half circle');
  assert.ok(Math.min(...got.printed(1).map((l) => l.x1)) < -9.9 && Math.min(...got.printed(1).map((l) => l.y1)) < -9.9, 'full circle');
});

test('PrusaSlicer: absolute extrusion, G92 E0, Z-hop is no layer, retraction is no line', () => {
  const got = parse(prusa());
  assert.deepEqual(got.layers.map((l) => l.z), [0.2]);
  assert.deepEqual(got.printed(0).map((l) => [l.kind, l.x1, l.y1]), [[1, 30, 10], [1, 30, 30], [KIND.tower, 40, 30], [KIND.support, 50, 30]]);
  assert.deepEqual(got.bed, [0, 0, 250, 210]);
  assert.deepEqual(got.colors, ['', ''], 'empty colours of Prusa stay empty');
});

test('Cura: the height of a layer comes from its moves', () => {
  const got = parse(cura());
  assert.deepEqual(got.layers.map((l) => l.z), [0.27, 0.47]);
  assert.deepEqual(got.printed(0).map((l) => l.kind), [KIND.wall, KIND.solid, KIND.infill, KIND.support, KIND.tower]);
});

test('without comments: layers by height, lines without kind; Z-hop does not count', () => {
  const got = parse(`M83\nG1 Z0.2\n${square(0, 0)}\nG1 Z1\nG0 X50 Y50\nG1 Z0.2\n${square(30, 0)}\nG1 Z0.4\n${square(0, 0)}\n`);
  assert.equal(got.types, false);
  assert.deepEqual(got.layers.map((l) => [l.z, l.lines.filter((s) => s.kind === KIND.none).length]), [[0.2, 8], [0.4, 4]]);
});

test('object by object: the same height is one layer', () => {
  const got = parse(`M83\nG1 Z0.2\n${square(0, 0)}\nG1 Z0.4\n${square(0, 0)}\nG1 Z10\nG0 X100 Y0\nG1 Z0.2\n${square(100, 0)}\nG1 Z0.4\n${square(100, 0)}\n`);
  assert.deepEqual(got.layers.map((l) => l.z), [0.2, 0.4]);
});

test('vase mode: a rising spiral gives one layer per turn or so, not one per move', () => {
  const moves = Array.from({ length: 400 }, (_, n) =>
    `G1 X${(100 + 20 * Math.cos(n / 8)).toFixed(3)} Y${(100 + 20 * Math.sin(n / 8)).toFixed(3)} Z${(0.2 + n * 0.005).toFixed(3)} E.1`);
  const got = parse(`M83\nG1 Z0.2\nG1 X120 Y100\n${moves.join('\n')}\n`);
  assert.ok(got.layers.length >= 9 && got.layers.length <= 11, `${got.layers.length} layers for 2 mm`);
});

test('relative moves and inches', () => {
  assert.deepEqual(parse('G91\n;LAYER:0\nG1 Z0.2\nG1 X10 Y10 E1\nG1 X10 E1\n').printed(0).map((l) => [l.x1, l.y1]), [[10, 10], [20, 10]]);
  assert.deepEqual(parse('G20\nM83\n;LAYER:0\nG1 X1 Y1 Z0.01\nG1 X2 E1\n').printed(0).at(-1).x1, 50.8);
});

test('nonsense: NaN, huge numbers, endless lines, lower case, unknown words', () => {
  const long = `; ${'x'.repeat(3_000_000)}\n${'G1 '.repeat(1_000_000)}\n`;
  const got = parse(`M83\n;LAYER:0\ng1 x10 y10 z0.2\nG1 XNaN Y1e999 E1\nG1 X99999999 Y20 E1\n${long}G999 X1\n__proto__\nconstructor X1\nG1 X30 Y20 E1\n`, 65536);
  assert.ok(got.printed(0).every((l) => [l.x0, l.y0, l.x1, l.y1].every((v) => Number.isFinite(v) && Math.abs(v) <= 1600)));
  assert.deepEqual([got.printed(0).at(-1).x1, got.printed(0).at(-1).y1], [30, 20]);
});

test('the worker: layers in a file, one layer read back', async () => {
  const meta = await job(bambu(3));
  assert.deepEqual(meta.layers.map((l) => l.z), [0.2, 0.4, 0.6]);
  assert.deepEqual(meta.box, [40, 40, 120, 120]);
  const bytes = layerBytes(meta.out, meta.layers[1].parts);
  assert.equal(bytes.readUInt8(0), KIND.travel);
  let points = 0;
  for (let at = 0; at < bytes.length; at += 4 + bytes.readUInt16LE(at + 2) * 4) points += bytes.readUInt16LE(at + 2);
  assert.equal(points, meta.layers[1].points);
});

test('the worker: one plate out of a 3MF', async () => {
  const zip = sliced3mf([bambu(2), cura()]);
  assert.deepEqual((await job(zip, 'Metadata/plate_2.gcode')).layers.map((l) => l.z), [0.27, 0.47]);
  assert.deepEqual((await job(zip, 'Metadata/plate_1.gcode')).layers.map((l) => l.z), [0.2, 0.4]);
});

test('limits: size, points, layers, time and memory end with a clear sentence and no half file', async () => {
  /** Reading with a tightened limit fails with these words. @param {string} content @param {object} change @param {RegExp} words */
  const limit = async (content, change, words) => {
    const out = path.join(dir, `f${files + 1}.bin`);
    await assert.rejects(job(content, null, { ...LAYER_LIMITS, ...change }), (e) => e.tooLarge === true && words.test(e.message));
    await new Promise((done) => fs.stat(out, done));
    assert.equal(fs.existsSync(out), false, 'no half file');
  };
  await limit(bambu(50), { bytes: 1000 }, /zu groß \(mehr als 0 MB G-Code\)/);
  await limit(bambu(50), { points: 100 }, /zu viele Bahnen/);
  await limit(bambu(50), { layers: 10 }, /zu viele Schichten/);
  await limit(bambu(50), { ms: 1 }, /dauert länger/);
});

test('a zip bomb and a lying directory are refused', async () => {
  const bomb = path.join(dir, 'bomb.3mf');
  fs.writeFileSync(bomb, zipBuild([['Metadata/plate_1.gcode', Buffer.alloc(50 * 1024 * 1024)]]));
  assert.throws(() => zipFileStream(bomb, 'Metadata/plate_1.gcode'), /Zip-Bombe/);
  const lie = zipBuild([['Metadata/plate_1.gcode', 'G1 X1\n'.repeat(1000)]]);
  lie.writeUInt32LE(10, lie.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24); // the directory states 10 bytes unpacked
  await assert.rejects(job(lie, 'Metadata/plate_1.gcode'), /größer als angegeben/);
});

test('broken files: cut off, no ZIP at all, damaged data', async () => {
  const good = sliced3mf([bambu(20)]);
  for (const [name, content] of [['cut', good.subarray(0, good.length - 40)], ['text', Buffer.from('not a zip')], ['empty', Buffer.alloc(0)]]) {
    fs.writeFileSync(path.join(dir, name), content);
    assert.throws(() => zipFileEntries(path.join(dir, name)), /Keine gültige 3MF/, name);
  }
  const damaged = Buffer.from(good);
  damaged.fill(0xff, damaged.indexOf('plate_1.gcode') + 20, damaged.indexOf('plate_1.gcode') + 200);
  await assert.rejects(job(damaged, 'Metadata/plate_1.gcode'), /nicht lesbar|größer/);
  const meta = await job(bambu(2).slice(0, -137));
  assert.equal(meta.layers.length, 2, 'a cut G-code shows what is there');
});

test('a very large layer is cut to whole pieces', async () => {
  const lines = Array.from({ length: POINTS_SHOWN + 5000 }, (_, n) => `G1 X${n % 200} Y${(n % 7) + 1} E1`);
  const meta = await job(`M83\n;LAYER:0\nG1 Z0.2\n${lines.join('\n')}\n`);
  const bytes = layerBytes(meta.out, meta.layers[0].parts);
  let points = 0, at = 0;
  for (; at < bytes.length; at += 4 + bytes.readUInt16LE(at + 2) * 4) points += bytes.readUInt16LE(at + 2);
  assert.ok(points <= POINTS_SHOWN && points > POINTS_SHOWN - 2100 && at === bytes.length, `${points} points`);
});

test('the cache: one read for two askers, one file at a time, a queue of three, only limits are remembered', async () => {
  let running = 0, most = 0;
  const calls = [];
  const cache = createLayerCache(path.join(dir, 'cache'), async ({ file }) => {
    calls.push(file);
    most = Math.max(most, ++running);
    await new Promise((done) => setImmediate(done));
    running--;
    if (file === 'big') throw Object.assign(new Error('zu groß'), { tooLarge: true });
    if (file === 'flaky') throw new Error('disk');
    return { layers: [], bytes: 1 };
  });
  /** Ask the cache for a file. @param {string} name */
  const ask = (name) => cache.get(name, { file: name, entry: null });
  const all = await Promise.allSettled([ask('a'), ask('a'), ask('b'), ask('c'), ask('d')]);
  assert.deepEqual(all.map((r) => r.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
  assert.equal(all[4].status === 'rejected' && all[4].reason.busy, true);
  assert.deepEqual([calls, most], [['a', 'b', 'c'], 1]);
  for (const name of ['big', 'big', 'flaky', 'flaky', 'a']) await ask(name).catch(() => {}); // only the calls count here
  assert.deepEqual(calls.slice(3), ['big', 'flaky', 'flaky'], 'a too large file and a kept one are not read again');
});

test('names of the slicers', () => {
  const want = { 'Inner wall': 1, 'Overhang wall': 1, Perimeter: 1, 'Sparse infill': 2, 'Internal infill': 2, 'Bridge infill': 3, 'Top solid infill': 3,
    'Top surface': 3, 'Support transition': 4, 'Support material interface': 4, 'Prime tower': 5, 'Wipe tower': 5, 'Skirt/Brim': 6, Custom: 7 };
  for (const [name, kind] of Object.entries(want)) assert.equal(kindOfName(name), kind, name);
});
