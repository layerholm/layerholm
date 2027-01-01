// Regressions from review runs

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readText } from '../../layerholm/lib/billing/receipt-reader/rules.js';
import { readEInvoice } from '../../layerholm/lib/billing/receipt-reader/e-invoice.js';
import { meshOf } from '../../layerholm/lib/library/model-meshes.js';
import { tagsFrom, attrFrom, blocksFrom, withoutBlocks, withoutTags } from '../../layerholm/lib/util/html-reader.js';
import { readRemainingLength, MQTT_MAX_PACKAGE } from '../../layerholm/lib/printers/mqtt-packets.js';
import { httpClient } from '../../layerholm/lib/printers/adapters/common.js';
import { gcodeThumb } from '../../layerholm/lib/printing/gcode-meta.js';
import { DatabaseSync } from 'node:sqlite';
import { noteWithoutNames } from '../../layerholm/lib/printing/print-wishes.js';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipBuild } from '../zip-build.mjs';
import { profileFileRead } from '../../layerholm/lib/profiles/profile-reader.js';
import { parse3mf } from '../../layerholm/lib/util/zip3mf.js';
import { tempDir } from '../../tools/temp-run.mjs';
import vm from 'node:vm';
import { dryingNotEntered } from '../../layerholm/lib/inventory/ams-occupancy.js';

// ---------- run5 high ----------
// Regression tests for review run 5 (30 Nov 2026), high findings A2-01 to A2-04 and A2-08: crafted inputs must not stall the
// app. Each case must stay well under one second (before: seconds to hours).

/** Run time in ms. @param {() => unknown} fn */
const ms = (fn) => { const s = performance.now(); fn(); return performance.now() - s; };
const FAST_MS = 500;

test('A2-01: receipt with 200,000 spaces and e-invoice with unclosed comments', () => {
  let r;
  assert.ok(ms(() => { r = readText(`Rechnung Nr. 4711\n${' '.repeat(200000)}x\nGesamt 12,34 EUR`); }) < FAST_MS);
  assert.equal(r.total, 12.34, 'Summenzeile hinter der langen Zeile wird weiter gefunden');
  const xml = `<?xml version="1.0"?><rsm:CrossIndustryInvoice>${'<!--'.repeat(200000)}</rsm:CrossIndustryInvoice>`;
  assert.ok(ms(() => { try { readEInvoice(Buffer.from(xml)); } catch { /* invalid is fine, just not slow */ } }) < FAST_MS);
});

test('A2-02: 3MF text with many unclosed <mesh> and OBJ with a huge face', () => {
  const obj = Buffer.from(`v 0 0 0\nv 1 0 0\nv 0 1 0\nf${' 1'.repeat(2_000_000)}\n`);
  let tris;
  assert.ok(ms(() => { tris = meshOf(obj, 'obj'); }) < FAST_MS);
  assert.ok(tris.length / 9 <= 64, 'höchstens 64 Ecken je Fläche');
  const ok = meshOf(Buffer.from('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'), 'obj');
  assert.equal(ok.length, 9, 'normale OBJ unverändert');
});

test('A2-03: tag search linear, real pages correct', () => {
  const n = 40000;
  assert.ok(ms(() => tagsFrom('<meta property="og:title" '.repeat(n), 'meta')) < FAST_MS);
  assert.ok(ms(() => withoutBlocks('<script>'.repeat(n * 3), ['script'])) < FAST_MS);
  assert.ok(ms(() => withoutTags('<a'.repeat(n * 10))) < FAST_MS);
  assert.ok(ms(() => blocksFrom('<h1>'.repeat(n * 3), 'h1')) < FAST_MS);
  const page = '<head><META Property="og:title" content="PLA Rot"><metadata x="1"></head><body><script>var a="<p>";</script><h1 class="t">Spule</h1></body>';
  const meta = tagsFrom(page, 'meta');
  assert.equal(meta.length, 1, '<metadata> zählt nicht als <meta>');
  assert.equal(attrFrom(meta[0], 'content'), 'PLA Rot');
  assert.equal(blocksFrom(page, 'h1')[0].content, 'Spule');
  assert.equal(withoutTags(withoutBlocks(page, ['script'])).replace(/\s+/g, ' ').trim(), 'Spule');
});

test('A2-04: MQTT length field limited', () => {
  assert.deepEqual(readRemainingLength(Buffer.from([0x30, 0x80, 0x01])), { len: 128, start: 3 });
  assert.equal(readRemainingLength(Buffer.from([0x30, 0x80])), null, 'unvollständig: warten');
  assert.throws(() => readRemainingLength(Buffer.from([0x30, 0xff, 0xff, 0xff, 0x7f])), /zu groß/);
  assert.throws(() => readRemainingLength(Buffer.from([0x30, 0x80, 0x80, 0x80, 0x80, 0x01])), /Längenfeld/);
  assert.ok(MQTT_MAX_PACKAGE >= 1024 * 1024, 'echte Statusmeldungen (einige 100 KB) passen');
});

test('A2-07: G-code thumbnail – many starts without an end are fast, real image still found', () => {
  assert.ok(ms(() => gcodeThumb('; thumbnail begin 1x1 1\n'.repeat(20000))) < FAST_MS);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(600, 1)]);
  const b64 = png.toString('base64').match(/.{1,78}/g).map((z) => `; ${z}`).join('\n');
  const gcode = `; thumbnail begin 300x300 ${b64.length}\n${b64}\n; thumbnail end\nG1 X0\n`;
  assert.deepEqual(gcodeThumb(gcode), png);
});

test('A2-08: printer response over 16 MB is aborted', async () => {
  const srv = http.createServer((req, res) => {
    res.on('error', () => {});
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url === '/small') { res.end('{"ok":1}'); return; }
    const c = Buffer.alloc(1048576, 'a');
    let i = 0;
    const more = () => { while (i < 40) { i++; if (!res.write(c)) { res.once('drain', more); return; } } res.end(); };
    more();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  try {
    const h = httpClient(() => `http://127.0.0.1:${port}`, () => ({}));
    assert.deepEqual(await h.request('/small'), { ok: 1 });
    await assert.rejects(h.request('/gross', { timeout: 30000 }), /zu groß/);
  } finally { srv.close(); }
});

test('K5-2: /wuensche does not name guests (decision by the owner: no names in Telegram)', async () => {
  const { createBotWorkshopCommands } = await import('../../layerholm/lib/bot/bot-workshop.js');
  const bot = createBotWorkshopCommands({ data: { wishes: () => [{ title: 'Vase', user_name: 'gerda', status: 'new', qty: 2, material: 'PLA', color: 'Türkis' }] } });
  const text = bot.cmdWishes();
  assert.match(text, /Vase/);
  assert.doesNotMatch(text, /gerda/);
});

// ---------- run6 decisions ----------
// Decisions of the owner on check run 6 (Nov 30, 2026, "Yes, as proposed"): (3) no names in Telegram – also not in
// /warteschlange (K6-9) and in dunning/lending reminders (K5-10).

test('3/K6-9: ältere Merkposten „🙋 Titel (für Gast)“ verlieren den Namen, andere Einträge bleiben', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE wishes (id INTEGER PRIMARY KEY, title TEXT);
    CREATE TABLE planned_prints (id INTEGER PRIMARY KEY, name TEXT, wish_id INTEGER);
    INSERT INTO wishes VALUES (1, 'Vase'), (2, 'Halter (für Regal)');
    INSERT INTO planned_prints VALUES (1, '🙋 Vase (für hans)', 1), (2, 'Deckel (für Oma)', NULL), (3, '🙋 Halter (für Regal)', 2)`);
  noteWithoutNames(/** @type {any} */ (db));
  assert.deepEqual(db.prepare('SELECT name FROM planned_prints ORDER BY id').all().map((r) => r.name),
    ['🙋 Vase', 'Deckel (für Oma)', '🙋 Halter (für Regal)'], 'nur der angehängte Gastname fällt weg; eigene Einträge und Titel bleiben');
});

// source guard: forbidden pattern. The stock search must not bring its own "similar" limit; that the browser gets the server's limit is checked by running it
test('8/F5-5: „ähnlich“ ist beim Gast-Wunsch dieselbe Grenze wie in Lager-Farbsuche und Farbpalette', async () => {
  const fs = await import('node:fs');
  const { COLOR_SIMILAR_DISTANCE: COLOR_SIMILAR_GAP, colorDistancePerceived: colorGap, rgbOut: rgbOut } = await import('../../layerholm/lib/inventory/filament-db.js');
  const { colorRulesScript: colorRulesScript } = await import('../../layerholm/lib/inventory/color-rules.js');
  const stock = fs.readFileSync(new URL('../../layerholm/public/stock-tools.js', import.meta.url), 'utf8');
  // since J7-6: the browser no longer has a limit of its own, it gets the server's via /gen/rules.js
  assert.ok(/COLOR_SIMILAR_DISTANCE/.test(stock) && !/=\s*110\b/.test(stock), 'Lager-Farbsuche nutzt die gemeinsame Grenze');
  assert.ok(colorRulesScript().includes(`const COLOR_SIMILAR_DISTANCE = ${COLOR_SIMILAR_GAP};`), 'Browser bekommt dieselbe Grenze');
  // examples from the finding: "similar" in stock, "not in stock" for the wish earlier
  for (const [a, b] of [['#000000', '#1a1a1a'], ['#ff0000', '#e4002b']]) assert.ok(colorGap(rgbOut(a), rgbOut(b)) < COLOR_SIMILAR_GAP, `${a} ↔ ${b}`);
});

test('8/F5-5: Formel „redmean“ mit festen Werten – Server und Browser (/gen/rules.js) rechnen gleich (Prüflauf 7, J7-2)', async () => {
  const vm = await import('node:vm');
  const color = await import('../../layerholm/lib/inventory/color-rules.js');
  // [a, b, expected]: white↔black maximal, green counts with 4 (twice as strong as in the RGB distance), red/blue depending on the red share
  const cases = [[[0, 0, 0], [255, 255, 255], 764.834], [[0, 0, 0], [0, 60, 0], 120], [[0, 0, 0], [60, 0, 0], 87.303],
    [[0, 0, 0], [0, 0, 60], 103.855], [[0, 0, 0], [26, 26, 26], 77.983], [[255, 0, 0], [228, 0, 43], 77.079]];
  const context = vm.createContext({ Math, String, Number, parseInt });
  vm.runInContext(color.colorRulesScript(), context);
  for (const [a, b, expected] of cases) {
    assert.ok(Math.abs(color.colorDistancePerceived(a, b) - expected) < 0.001, `Server ${a} ↔ ${b}: ${color.colorDistancePerceived(a, b)} statt ${expected}`);
    const browser = vm.runInContext(`colorDistancePerceived(${JSON.stringify(a)}, ${JSON.stringify(b)})`, context);
    assert.ok(Math.abs(browser - expected) < 0.001, `Browser ${a} ↔ ${b}: ${browser}`);
  }
});

// source guard: forbidden pattern. No browser file may carry a second colour distance formula; the formula itself is run in the test above
test('8/F5-5: Farbsuche, Lager-Treffer und Palette im Browser nutzen den empfundenen Abstand, keinen eigenen', async () => {
  const fs = await import('node:fs');
  for (const file of ['stock-tools.js', 'stock-filters.js', 'colors.js']) {
    const text = fs.readFileSync(new URL(`../../layerholm/public/${file}`, import.meta.url), 'utf8');
    assert.ok(/d: colorDistancePerceived\((target|ziel), colorRgb\(/.test(text), `${file}: Treffer nach colorDistancePerceived`);
    assert.ok(!/Math\.(hypot|sqrt)\(/.test(text) && !/function colorDistancePerceived/.test(text), `${file}: keine eigene Abstandsformel`);
  }
});

// ---------- run6 limits ----------
// Regression tests for review run 6 (30 Nov 2026), memory limits: A2-19 (nested profile packages share one total),
// A2-20 (sliced 3MF reads only the plate_N.json of the sliced plates), BT6-6 (OBJ without JS arrays – result still correct).
// A2-21 (Creality WebSocket) is in ws-frame.test.mjs.

const MB = 1024 * 1024;
const MESHES_URL = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'lib', 'library', 'model-meshes.js')).href;
/** JS heap of the child process: Float32 lists live outside it, the old version (JS arrays, full text, line list) needs many times as much */
const HEAP_MB = 64;

/**
 * How many bytes does a function unpack via zlib.inflateRawSync (lib/util/zip3mf.js extractEntry)? Counts via the shared
 * zlib object – so it shows up when entries are read that do not change the result (review run 7, J7-2).
 * @template T
 * @param {() => T} fn
 * @returns {{ result: T, unpackedBytes: number }}
 */
function withUnpackCounter(fn) {
  const orig = zlib.inflateRawSync;
  let unpacked = 0;
  zlib.inflateRawSync = /** @type {any} */ ((/** @type {any} */ data, /** @type {any} */ opts) => {
    const r = orig(data, opts); unpacked += r.length; return r;
  });
  try { return { result: fn(), unpackedBytes: unpacked }; } finally { zlib.inflateRawSync = orig; }
}

test('A2-19: 30 inner packages with 15 profiles of 2 MB each – total across all levels, at most 32 MB read', () => {
  const head = '{"type":"filament","name":"Gross NAME","from":"User","inherits":"Bambu PLA Basic @BBL X1C","filament_type":["PLA"],"note":"';
  const profile = Array.from({ length: 15 }, (_, k) => [`p${k}.json`, head.replace('NAME', String(k)) + ' '.repeat(2 * MB - head.length - 10) + '"}']);
  const inside = zipBuild(/** @type {any} */ (profile));
  const outside = zipBuild(Array.from({ length: 30 }, (_, i) => [`innen${i}.zip`, inside]));
  const s = performance.now();
  const r = profileFileRead(outside, 'x.zip');
  assert.ok(performance.now() - s < 1500, 'fast');
  assert.ok(r.profile.length <= 16, `höchstens 32 MB an Profilen (${r.profile.length} statt vorher 450)`);
});

test('A2-20: only the plate_N.json of the sliced plates – decoys are not read, the real one is', () => {
  const slice = '<config><plate><metadata key="index" value="2"/><metadata key="prediction" value="60"/></plate></config>';
  // 40 decoys of 900 KB each BEFORE the real plate: over 32 MB together – with a plain total the real plate would be skipped
  const decoy = Buffer.from(`{"bed_type":"Lockvogel","x":"${' '.repeat(900 * 1024)}"}`);
  const decoys = Array.from({ length: 40 }, (_, i) => [`Metadata/plate_${i + 3}.json`, decoy]);
  const file = zipBuild(/** @type {any} */ ([['Metadata/slice_info.config', slice], ...decoys, ['Metadata/plate_2.json', '{"bed_type":"Textured PEI Plate"}'],
    ['Metadata/project_settings.config', '{"curr_bed_type":"Cool Plate"}']]));
  const { result: { plates }, unpackedBytes: unpacked } = withUnpackCounter(() => parse3mf(file, 'part.gcode.3mf'));
  assert.ok(unpacked < MB, `Lockvögel nicht entpackt (${(unpacked / MB).toFixed(1)} MB entpackt)`);
  assert.equal(plates.length, 1);
  assert.equal(plates[0].index, 2);
  assert.equal(plates[0].bed_type, 'Textured PEI Plate', 'Platten-JSON der geslicten Platte gelesen');
});

test('A2-20: plate JSON of the sliced plates at most 32 MB together – 12 plates of 3 MB each are not all unpacked', () => {
  const blocks = Array.from({ length: 12 }, (_, i) => `<plate><metadata key="index" value="${i + 1}"/></plate>`).join('');
  // Random text (compresses only about 2:1) so that the per-entry bomb check does not trigger first
  const large = Buffer.from(`{"bed_type":"Gross","x":"${crypto.randomBytes(1.5 * MB).toString('hex')}"}`);
  const sheets = Array.from({ length: 12 }, (_, i) => [`Metadata/plate_${i + 1}.json`, large]);
  const file = zipBuild(/** @type {any} */ ([['Metadata/slice_info.config', `<config>${blocks}</config>`], ...sheets]));
  const { result: { plates }, unpackedBytes: unpacked } = withUnpackCounter(() => parse3mf(file, 'many.gcode.3mf'));
  assert.equal(plates.length, 12, 'alle Platten erkannt');
  assert.ok(unpacked <= 32 * MB + MB, `höchstens 32 MB Platten-JSON entpackt (${(unpacked / MB).toFixed(1)} MB)`);
  assert.equal(plates[0].bed_type, 'Gross', 'die ersten Platten-JSON innerhalb der Grenze gelesen');
});

test('BT6-6: OBJ – quads, negative indices, tabs, CRLF, vn/vt skipped, unknown points as 0', () => {
  const obj = 'o teil\r\nv 0 0 0\r\nv 1 0 0\r\nv\t1 1 0\r\nv 0 1 0\r\nvn 0 0 1\r\nvt 0 0\r\nf 1/1/1 2/1/1 3/1/1 4/1/1\r\nf -1 -2 -3\r\nf 1 2 99\r\n';
  const t = Array.from(meshOf(Buffer.from(obj), 'obj'));
  assert.deepEqual(t, [0, 0, 0, 1, 0, 0, 1, 1, 0, /**/ 0, 0, 0, 1, 1, 0, 0, 1, 0, /**/ 0, 1, 0, 1, 1, 0, 1, 0, 0, /**/ 0, 0, 0, 1, 0, 0, 0, 0, 0]);
});

test('BT6-6: OBJ with 1 million faces – at most 1 million triangles, without a line list in memory', () => {
  const parts = ['v 0 0 0\nv 1 0 0\nv 0 1 0\n'];
  const line = 'f 1 2 3\n';
  parts.push(line.repeat(1_200_000));
  const buf = Buffer.from(parts.join(''));
  const s = performance.now();
  const t = meshOf(buf, 'obj');
  assert.ok(performance.now() - s < 5000);
  assert.equal(t.length, 9 * 1_000_000);
});

test('BT6-6: OBJ memory – 1.5 million points and 1 million faces with only 64 MB JS heap (Float32 lists, lines read from the buffer)', () => {
  const file = path.join(tempDir('obj-'), 'gross.obj');
  fs.writeFileSync(file, 'v 1.5 2.5 3.5\n'.repeat(1_500_000) + 'f 1 2 3\n'.repeat(1_000_000));
  const script = `import fs from 'node:fs'; const { meshOf } = await import(${JSON.stringify(MESHES_URL)});
    console.log(meshOf(fs.readFileSync(process.argv[1]), 'obj').length);`;
  const r = spawnSync(process.execPath, [`--max-old-space-size=${HEAP_MB}`, '--input-type=module', '-e', script, file], { encoding: 'utf8', timeout: 300000 });
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  assert.equal(r.status, 0, `Kindprozess mit ${HEAP_MB} MB Heap: ${String(r.stderr).slice(-300)}`);
  assert.equal(r.stdout.trim(), String(9 * 1_000_000));
});

test('BT6-6: OBJ at most 2 million vertices – a reference to point 2,000,001 yields 0 0 0', () => {
  const buf = Buffer.from('v 1 1 1\n'.repeat(2_000_001) + 'f 2000001 2000000 1\n');
  const t = Array.from(meshOf(buf, 'obj'));
  assert.deepEqual(t, [0, 0, 0, 1, 1, 1, 1, 1, 1]);
});

test('A8b-02: ASCII STL via the limited Float32 list – same triangles, a partial triangle is dropped', async () => {
  const { meshOf } = await import('../../layerholm/lib/library/model-meshes.js');
  const f = (x) => `facet normal 0 0 1\nouter loop\nvertex ${x} 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\n`;
  const m = meshOf(Buffer.from(`solid t\n${f(0)}${f(2)}outer loop\nvertex 9 9 9\nendsolid t\n`), 'stl');
  assert.ok(m instanceof Float32Array);
  assert.deepEqual([...m], [0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 1, 0, 0, 0, 1, 0]);
});

// ---------- run10 gaps ----------
// Lap 10, gaps from the control test (f10-10, f10-11): storage location rule "PLA" and the message after AMS drying. Call: node --test tests/unit/

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm', 'public');
const ctx = vm.createContext({});
// load only the function (the whole file needs many browser globals)
const source = fs.readFileSync(path.join(PUBLIC, 'locations.js'), 'utf8').match(/function locationsMaterialFits\([\s\S]*?\n\}\n/);
// source guard: false hit. The cut-out function is run in vm below; this only reports that it was not found
assert.ok(source, 'locationsMaterialFits gefunden');
vm.runInContext(source[0], ctx, { filename: 'locations.js' });
/** Does the material fit the rule of a storage location? @param {string} material @param {string} rule @returns {boolean} */
const fits = (material, rule) => vm.runInContext(`locationsMaterialFits(${JSON.stringify(material)}, ${JSON.stringify(rule)})`, ctx);

test('Lagerort-Regel „PLA“: PLA+, PLA-CF, PLA Matte und PLA_Silk passen (f10-10)', () => {
  for (const m of ['PLA', 'pla', 'PLA+', 'PLA-CF', 'PLA Matte', 'PLA_Silk', 'PLA Basic']) assert.equal(fits(m, 'PLA'), true, m);
  assert.equal(fits('PETG-CF', 'PETG'), true);
  assert.equal(fits('PA-GF', 'PA'), true);
});

test('Lagerort-Regel: andere Sorten und Verwandte passen nicht', () => {
  for (const m of ['PETG', 'PLAX', 'TPU', '']) assert.equal(fits(m, 'PLA'), false, m);
  assert.equal(fits('PET-G', 'PET'), false, 'PET-G ist PETG, nicht PET');
  assert.equal(fits('PETG', 'PET'), false);
});

test('Meldung nach dem Trocknen: Rolle ohne Start im Fach nennt den Grund, nicht „nur 95 von 100 Min.“ (f10-11)', () => {
  const later = dryingNotEntered(false, 95, 100);
  assert.match(later, /nicht im Fach/);
  assert.doesNotMatch(later, /95 von 100/);
  const tooShort = dryingNotEntered(true, 60, 100);
  assert.match(tooShort, /60 von 100 Min\./);
  assert.match(tooShort, /90 %/);
});
