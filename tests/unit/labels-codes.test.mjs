// Labels: pixel font, QR codes, barcodes and printed lists

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto, { createHash } from 'node:crypto';
import { holderParts, holder3mf } from '../../layerholm/lib/inventory/slot-holder.js';
import { capParts } from '../../layerholm/lib/library/lid-geometry.js';
import { swatchParts } from '../../layerholm/lib/profiles/pattern-geometry.js';
import { model3mf } from '../../layerholm/lib/library/model-3mf.js';
import { previewSvg } from '../../layerholm/lib/labels/preview-svg.js';
import { analyze, clipParts, faceSvg, needs } from '../../layerholm/lib/inventory/own-clip.js';
import { BOX_TRIANGLES, FONT, FONT_ROWS, labelPixelRow, labelWidthPixels } from '../../layerholm/lib/labels/pixel-font.js';
import fs from 'node:fs';
import vm from 'node:vm';
import { qrLink, parseQrLink } from '../../layerholm/lib/util/qr-link.js';
import { qrMatrix, qrRowWithQuietZone } from '../../layerholm/lib/util/qr.js';
import zlib from 'node:zlib';
import { zipFiles, zipFilesAsync } from '../../layerholm/lib/util/zip.js';
import { DatabaseSync } from 'node:sqlite';
import { createCompartmentLabels } from '../../layerholm/lib/labels/compartment-labels.js';
import { MOUNTS } from '../../layerholm/lib/labels/compartment-label-inputs.js';
import { normCode, codeVariants, findBatchesNumber } from '../../layerholm/lib/util/barcode.js';

// ---------- pixel font ----------
// Unit tests: shared 5×7 pixel font (lib/labels/pixel-font.js) for compartment holders (lib/inventory/slot-holder.js), lids
// (lib/library/lid-geometry.js), color samples (lib/profiles/pattern-geometry.js) and own clips (lib/inventory/own-clip.js), including the 3MF output
// (lib/library/model-3mf.js) and the preview (lib/labels/preview-svg.js).
// The expected values (sha256) come from the state before the merge (f9eaa09): 3MF bytes, preview SVG and parts must
// stay byte-identical – also for characters that only one of the two sides knew (space, dot, slash,
// umlauts, lowercase letters).

const URL_F = 'HTTPS://LAYERHOLM.EXAMPLE/F/1-01';
const TEXTS = ['1-01', 'C-12', 'ab ä./ö', 'Ü-9 X/Y.', '', 'ZZZZZZZZZZZZ'];
const HOLDER = [
  { mount: 'strut' }, { mount: 'strut', struts: 2, placement: 'centered' }, { mount: 'strut', side: 'left', nfc: true },
  { mount: 'flat' }, { mount: 'flat', fix: 'magnet' }, { mount: 'clip', thick: 3, depth: 12 }, { mount: 'handle' }, { mount: 'rod' },
  { mount: 'strut', withoutCode: true },
];

/**
  * sha256 (hex, shortened to 16 characters) of a buffer or text.
 * @param {Buffer|string} x
 * @returns {string}
 */
const checksum = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 16);

/**
  * Cube with edge length k (mm) as a triangle list, two triangles per side, normals pointing outward.
 * @param {number} k
 * @returns {Float32Array}
 */
function cube(k) {
  const e = [[0, 0, 0], [k, 0, 0], [k, k, 0], [0, k, 0], [0, 0, k], [k, 0, k], [k, k, k], [0, k, k]];
  return Float32Array.from(BOX_TRIANGLES.flatMap((d) => d.flatMap((i) => e[i])));
}

/**
  * Expected values of all outputs that depend on the pixel font.
 * @returns {Record<string, string>}
 */
function measure() {
  /** @type {Record<string, string>} */
  const out = {};
  // Title as the default of the shared 3MF writer used to be (the expected values contain it)
  const title = { title: 'Fach-Halter' };
  TEXTS.forEach((text, i) => {
    const holder = HOLDER.map((h) => ({ url: URL_F, text, ...h }));
    out[`holder-${i}`] = checksum(holder3mf(holder));
    out[`preview-${i}`] = checksum(previewSvg(holderParts(holder[0])));
    out[`lid-${i}`] = checksum(model3mf([{ name: 'D', parts: capParts({ url: URL_F, text, nfc: i % 2 === 1 }) }], title));
    out[`pattern-${i}`] = checksum(model3mf([{ name: 'M', parts: swatchParts({ lines: [text, 'PLA', `${text} T7`], nfc: i % 2 === 0 }) }], title));
  });
  const model = analyze(cube(30));
  TEXTS.forEach((text, i) => {
    out[`clip-${i}`] = checksum(model3mf([{ name: 'C', parts: clipParts(model.tris, model.faces[0], { url: URL_F, text }) }], title));
    out[`clipsvg-${i}`] = checksum(faceSvg(model.tris, model.faces[0], { url: URL_F, text }));
    out[`needs-${i}`] = JSON.stringify(needs(URL_F, text));
  });
  return out;
}

/** Expected values from the state before the merge; the address-dependent ones (holder, lid, clip, clipsvg) were recalculated after the example address was renamed. */
const EXPECTED = {
  'holder-0': 'b32a58f69cf35b39', 'preview-0': '0cf3038f16050aa6', 'lid-0': '8731540979e6f2ce',
  // pattern-0/2/4 (with NFC) renewed: the recess is 26 × 26 mm now (swatch-recess.test.mjs)
  'pattern-0': '2ba2323ee7e6b870', 'holder-1': '94b4bbbf58a0ee83', 'preview-1': 'fffda4ba6a98bc45',
  'lid-1': '6228773a56f9b3ae', 'pattern-1': '8ba2e916f5b260c7', 'holder-2': '89eb58e1d5e8c0b8',
  'preview-2': '9f3bbee0230f64f0', 'lid-2': 'd3a6dfbbc0339693', 'pattern-2': 'c99834baeee5217a',
  'holder-3': '94b507ba7f73e4f9', 'preview-3': '8c2dfd918fa005c0', 'lid-3': 'bbff5b890d74bc17',
  'pattern-3': 'a70aa409706e29b1', 'holder-4': 'a1caccaa81c54a49', 'preview-4': '9226bbf1efd76d3c',
  'lid-4': '2577e1d4654ce2ea', 'pattern-4': 'ff48c56a188ba342', 'holder-5': '52d950dae30d0381',
  'preview-5': '2a270fc3820d2439', 'lid-5': '26cc674faf155e2a', 'pattern-5': '7af59243e6118123',
  'clip-0': 'fdfa841c24227aa2', 'clipsvg-0': '638e4556f4ad1fc1', 'needs-0': '{"modules":25,"qr":15.3,"withText":22.8}',
  'clip-1': '8c4244e1845cee8a', 'clipsvg-1': '47c3f13b6d041fd2', 'needs-1': '{"modules":25,"qr":15.3,"withText":22.8}',
  'clip-2': 'c5c8317e838287ca', 'clipsvg-2': 'd9ed289ed34874a4', 'needs-2': '{"modules":25,"qr":15.3,"withText":23.1}',
  'clip-3': '88bcb3b565de650c', 'clipsvg-3': 'f4dc65513910cfb9', 'needs-3': '{"modules":25,"qr":15.3,"withText":22.8}',
  'clip-4': '77521200748f5161', 'clipsvg-4': 'b3bd1ef4e6481732', 'needs-4': '{"modules":25,"qr":15.3,"withText":80.9}',
  'clip-5': '77521200748f5161', 'clipsvg-5': 'b3bd1ef4e6481732', 'needs-5': '{"modules":25,"qr":15.3,"withText":32.8}',
};

test('3MF, preview and space needs byte-identical to before the merge', () => {
  assert.deepEqual(measure(), EXPECTED);
});

test('font grid: every character 7 rows of 5 pixels, gap of one light column', () => {
  for (const [chars, lines] of Object.entries(FONT)) {
    assert.equal(lines.length, FONT_ROWS, chars);
    for (const z of lines) assert.match(z, /^[01]{5}$/, chars);
  }
  assert.equal(labelWidthPixels('1-01'), 23);
  assert.deepEqual(labelPixelRow('1-', 3).map(Number), [0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1]);
  assert.equal(checksum(Object.keys(FONT).map((c) => `${c}${FONT[c].join('')}`).join('|')), EXPECTED_GRID);
});

/** Expected value of the font grid (all characters) from the state before the merge. */
const EXPECTED_GRID = '9668035d3a8056b1';

// ---------- qr link ----------
// Shorter QR codes: short form …/R7 for printed codes, old form …/R/7 stays valid (server, browser scanner, USB scanner, NFC).

const PUBLIC = new URL('../../layerholm/public/', import.meta.url);
/** Source text of a UI file. @param {string} name @returns {string} */
const source = (name) => fs.readFileSync(new URL(name, PUBLIC), 'utf8');

test('qrLink: Kurzform bei Ziffer vorn, sonst die Form mit Schrägstrich', () => {
  assert.equal(qrLink('HTTP://H:3000', 'R', 7), 'HTTP://H:3000/R7');
  assert.equal(qrLink('HTTP://H:3000', 'F', '1-01'), 'HTTP://H:3000/F1-01');
  assert.equal(qrLink('HTTP://H:3000', 'F', 'E-12'), 'HTTP://H:3000/F/E-12');
  assert.equal(qrLink('HTTP://H:3000', 'S', 'abc'), 'HTTP://H:3000/S/abc');
});

test('parseQrLink: alte und neue Form ergeben dasselbe', () => {
  for (const [text, kind, value] of [['HTTP://H:3000/R/7', 'R', '7'], ['HTTP://H:3000/R7', 'R', '7'], ['/S12', 'S', '12'], ['/F/1-01', 'F', '1-01'],
    ['http://h/f1-01', 'F', '1-01'], ['HTTP://H/T/12?x=1', 'T', '12'], ['HTTP://H/D5#a', 'D', '5'], ['HTTP://H/F/E-12', 'F', 'E-12']]) {
    assert.deepEqual(parseQrLink(text), { kind, value }, text);
  }
});

test('parseQrLink: ein Hostname wie D1.local oder SERVER stört nicht, fremde Adressen sind kein Link', () => {
  assert.deepEqual(parseQrLink('HTTP://D1.LOCAL:3000/R7'), { kind: 'R', value: '7' });
  assert.equal(parseQrLink('HTTP://SERVER:3000/'), null);
  assert.equal(parseQrLink('HTTP://D1.LOCAL/'), null);
  assert.equal(parseQrLink('/style.css'), null);
  assert.equal(parseQrLink('/s1.png'), null);
  assert.equal(parseQrLink(''), null);
  assert.equal(parseQrLink(null), null);
});

test('Die Kurzform spart Platz: an der Grenze von Version 2 zu 3 ist der Code kleiner', () => {
  const base = `HTTP://${'A'.repeat(27)}`; // 'alt' (old): 39 characters (version 3), 'kurz' (short): 38 (version 2)
  const old = qrMatrix(`${base}/R/12`).length, short = qrMatrix(qrLink(base, 'R', 12)).length;
  assert.ok(short < old, `kurz ${short} Module, alt ${old} Module`);
});

/** Run a UI script in an environment that knows only the given names. @param {string} file @param {Record<string, any>} globals @returns {any} Environment */
function load(file, globals) {
  const ctx = vm.createContext({ ...globals });
  vm.runInContext(source(file), ctx);
  return ctx;
}

/** Browser environment without a page: only the names the scripts need on loading. @param {Record<string, any>} [extra] further names @returns {Record<string, any>} */
function browserStub(extra = {}) {
  return { document: { addEventListener: Function.prototype }, window: {}, navigator: {}, toast: Function.prototype, store: { get: () => ({}) }, parseQrLink, ...extra };
}

test('Browser: scan.js öffnet alte und neue Form gleich', () => {
  /** @type {string[]} */ const opened = [];
  const ctx = load('scan.js', browserStub({ location: Object.defineProperty({}, 'hash', { set: (v) => opened.push(v) }) }));
  for (const text of ['HTTP://H:3000/R/7', 'HTTP://H:3000/R7', 'HTTP://H:3000/F/1-01', 'HTTP://H:3000/F1-01', 'HTTP://D1.LOCAL/S12']) vm.runInContext('scanOpenScanned', ctx)(text);
  assert.deepEqual(opened, ['#lid?no=7', '#lid?no=7', '#compartment?code=1-01', '#compartment?code=1-01', '#spool?id=12']);
});

test('Browser: USB-Scanner und NFC erkennen beide Formen', async () => {
  /** @type {string[]} */ const opened = [];
  const usb = load('usb-scanner.js', browserStub({ location: { hash: '#stock' }, scanOpenScanned: (t) => opened.push(t), scanSortForCode: async () => null }));
  const links = ['HTTP://H:3000/R/7', 'HTTP://H:3000/R7', 'HTTP://H/F1-01'];
  for (const t of [...links, 'HTTP://D1.LOCAL/']) await vm.runInContext('usbscanHandle', usb)(t);
  assert.deepEqual(opened, links);
  const nfc = load('nfc.js', browserStub());
  for (const t of ['HTTP://H:3000/R/7', 'HTTP://H:3000/R7', '/F1-01']) assert.ok(vm.runInContext('nfcLooksLikeLink', nfc)(t), t);
});

test('Rollen-Etikett trägt die Kurzform (gleiche Module wie der kurze Link)', async () => {
  const { labelSvg } = await import('../../layerholm/lib/labels/spool-labels.js');
  const base = `HTTP://${'A'.repeat(27)}`;
  /** Dark modules in the label. @param {string} svg @returns {number} */
  const dark = (svg) => (svg.match(/<rect x="\d+" y="\d+" width="1" height="1"\/>/g) || []).length;
  /** Dark modules of the code for a link. @param {string} link @returns {number} */
  const modules = (link) => qrMatrix(link.toUpperCase()).flat().filter(Boolean).length;
  const svg = labelSvg({ id: 5, cap_no: 12, manufacturer: 'M', material: 'PLA', color: 'Rot' }, base);
  assert.equal(dark(svg), modules(`${base}/R12`));
  assert.notEqual(dark(svg), modules(`${base}/R/12`));
});

// ---------- qr zip ----------
// Unit tests: QR generator (lib/util/qr.js) and ZIP writer (lib/util/zip.js). The checksums were determined with the old code before the move out of
// lib/inventory/slot-holder.js (J8-04) - they prove that matrix and ZIP bytes stayed the same.

/**
 * SHA-256 as hex text.
 * @param {string|Buffer} data
 * @returns {string}
 */
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * QR matrix as text (one line per module row, 1 = dark).
 * @param {boolean[][]} m
 * @returns {string}
 */
const matrixText = (m) => m.map((line) => line.map((b) => (b ? 1 : 0)).join('')).join('\n');

/** [text, edge length, SHA-256 of the matrix] - versions 1 to 6, alphanumeric and bytes/UTF-8 */
const QR_CASES = [
  ['HELLO WORLD', 21, '83d76f36239756fc557dc381512baad05726203ad76d8f14820ec93a51bdd8ee'],
  ['1', 21, '9afd2ce6db9c44caebd7696124244c730dcc73c4bbd3ac94d451a3df24d0dcdb'],
  ['Grüße – Spule Ä', 25, '2e97b5bfdf35e4a0571e9a6f6eb55cea22342c51526e3a65c0ec8064c2f3a88c'],
  ['https://layerholm.local/s/12345', 29, '055b858ff749576536f953eaf4f5e99ccf6f998c884a85644c87ba3d3d7809ee'],
  ['https://beispiel.de/spule/abcdefghij-0123456789', 33, 'f364fd7812d5710345944d29e29c517eb8cbf2c35240bfc81f36ac78d8bf14ce'],
  ['otpauth://totp/Layerholm:admin?secret=JBSWY3DPEHPK3PXP&issuer=Layerholm', 37, '0c7ba8d83bc52504706bb13019a843387818a031f5e22ec12b1338cc78e935ec'],
  ['A'.repeat(100), 37, 'f44fae0425e600694c1a08859ec0092c48ce8a8bd4bf34d0fd4b303e2e78152a'],
  ['x'.repeat(100), 41, '898a791db8daf87950e6fd89cebf33096e6b40e0b49b39bdd015fdd3c07d3ec9'],
];

test('QR-Matrix byte-genau wie vor dem Umzug, Größe = Version · 4 + 17', () => {
  for (const [text, size, hash] of QR_CASES) {
    const m = qrMatrix(text);
    assert.equal(m.length, size, text);
    assert.ok(m.every((line) => line.length === size), text);
    assert.equal((size - 17) % 4, 0, text);
    assert.equal(sha256(matrixText(m)), hash, text);
  }
});

test('QR: Suchmuster in drei Ecken, zu langer Text wird abgelehnt', () => {
  const m = qrMatrix('HELLO WORLD'), n = m.length;
  for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    assert.ok(m[y][x] && m[y + 6][x + 6] && m[y + 3][x + 3] && !m[y + 1][x + 1], `Suchmuster bei ${x},${y}`);
  }
  assert.throws(() => qrMatrix('x'.repeat(200)), /zu lang/);
});

test('QR-Zeile mit Ruhezone: hell am Rand, innen die Matrix', () => {
  const m = qrMatrix('1'), rest = 2;
  assert.deepEqual(qrRowWithQuietZone(m, rest, 0), new Array(m.length + 2 * rest).fill(false));
  assert.deepEqual(qrRowWithQuietZone(m, rest, rest + 3), [false, false, ...m[3], false, false]);
});

/** Fixed ZIP input: text, name with umlaut and subfolder, binary data */
const ZIP_FILES = [
  ['a.txt', 'Hallo Welt'],
  ['ordner/ü.json', JSON.stringify({ x: 1, y: 'ä'.repeat(500) })],
  ['bin.dat', Buffer.from(Array.from({ length: 1000 }, (_, i) => (i * 7) & 255))],
];
const ZIP_HASH = '89638007091b6c67024fe983c51cbeb34c479b7bfa388fcf876a4ecfe0129f4c';
const ZIP_EMPTY_HASH = '8739c76e681f900923b900c9df0ef75cf421d39cabb54650c4b9ad19b6a76d85';
/** deflate output of the zlib with which the ZIP checksums were determined - a different zlib may pack differently */
const DEFLATE_REF_HASH = '832d43ee07dfce12109235302da81a14a3d8e9a6167a30d93275ddbe8d8ac802';
const sameZlib = sha256(zlib.deflateRawSync(Buffer.from('Layerholm '.repeat(50)), { level: 6 })) === DEFLATE_REF_HASH;

test('ZIP-Bytes wie vor dem Umzug (synchron und asynchron gleich)', { skip: !sameZlib && 'andere zlib-Version' }, async () => {
  assert.equal(sha256(zipFiles(ZIP_FILES)), ZIP_HASH);
  assert.equal(sha256(await zipFilesAsync(ZIP_FILES)), ZIP_HASH);
  assert.equal(sha256(zipFiles([])), ZIP_EMPTY_HASH);
});

/**
 * Reads the entries of a ZIP through the central directory and checks signatures and local headers along the way.
 * @param {Buffer} buf
 * @returns {Array<{ name: string, crc: number, data: Buffer }>}
 */
function zipRead(buf) {
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50, 'PK\\x05\\x06');
  const count = buf.readUInt16LE(end + 10);
  let pos = buf.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50, 'PK\\x01\\x02');
    const namesLength = buf.readUInt16LE(pos + 28), localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + namesLength).toString('utf8');
    entries.push({ name, crc: buf.readUInt32LE(pos + 16), data: localEntry(buf, localOffset, buf.readUInt32LE(pos + 20)) });
    pos += 46 + namesLength;
  }
  return entries;
}

/**
 * Unpacks an entry starting at its local header.
 * @param {Buffer} buf
 * @param {number} pos position of the local header
 * @param {number} packed packed size
 * @returns {Buffer}
 */
function localEntry(buf, pos, packed) {
  assert.equal(buf.readUInt32LE(pos), 0x04034b50, 'PK\\x03\\x04');
  const start = pos + 30 + buf.readUInt16LE(pos + 26);
  return zlib.inflateRawSync(buf.subarray(start, start + packed));
}

test('ZIP lesbar: Signaturen, Dateinamen (UTF-8), Inhalt und CRC wie node:zlib', async () => {
  for (const buf of [zipFiles(ZIP_FILES), await zipFilesAsync(ZIP_FILES)]) {
    const entries = zipRead(buf);
    assert.deepEqual(entries.map((e) => e.name), ZIP_FILES.map(([name]) => name));
    entries.forEach((e, i) => {
      const original = Buffer.from(ZIP_FILES[i][1]);
      assert.ok(e.data.equals(original), e.name);
      assert.equal(e.crc, zlib.crc32(original), e.name);
    });
  }
  assert.deepEqual(zipRead(zipFiles([])), []);
});

// ---------- qr cap modes ----------
// The cap label window has one panel per print mode: each panel (data-capbox) must carry the word of the mode button (data-capmode) that shows it,
// otherwise a click on a mode hides every panel.

const src = fs.readFileSync(new URL('../../layerholm/public/qr-print.js', import.meta.url), 'utf8');

// source guard: contract inside one file between the mode buttons and their panels, both written as template text
test('every mode panel of the cap window belongs to a mode button and every button has its panel', () => {
  const panels = [...src.matchAll(/data-capbox="(\w+)"/g)].map((m) => m[1]).sort();
  const modes = /** @type {string} */ (/\[\['new',[^\n]*?\['reprint',[^\n]*?\]\]/.exec(src)?.[0]);
  const buttons = [...modes.matchAll(/\['(\w+)',/g)].map((m) => m[1]).sort();
  assert.deepEqual(panels, buttons);
});

// ---------- printed labels rod ----------
// The list of printed labels has a key for every mount, also for the rod (before: the rod labels were stored but never listed).

/**
 * In-memory database with printed labels of every mount kind.
 * @returns {DatabaseSync}
 */
function labelDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE label_prints (mount TEXT NOT NULL, code TEXT NOT NULL, printed_at TEXT, PRIMARY KEY (mount, code))');
  db.exec('CREATE TABLE label_map (code TEXT PRIMARY KEY, location TEXT)');
  db.prepare('INSERT INTO label_prints (mount, code, printed_at) VALUES (?, ?, ?)').run('strut', '1-02', '2026-12-01');
  db.prepare('INSERT INTO label_prints (mount, code, printed_at) VALUES (?, ?, ?)').run('rod', '2-01', '2026-12-02');
  db.prepare('INSERT INTO label_prints (mount, code, printed_at) VALUES (?, ?, ?)').run('rod', '1-01', '2026-12-03');
  db.prepare('INSERT INTO label_prints (mount, code, printed_at) VALUES (?, ?, ?)').run('unknown', '9-09', '2026-12-04');
  db.prepare('INSERT INTO label_map (code, location) VALUES (?, ?)').run('1-01', 'Regal A');
  /** @type {any} */
  return db;
}

test('listPrintedLabels: strut and rod labels are listed under their own key, an unknown mount is skipped', () => {
  const db = labelDb();
  let answer = null;
  /**
   * Keep the answer of the handler.
   * @param {any} _res response
   * @param {number} _code status
   * @param {any} body answer
   * @returns {void}
   */
  function send(_res, _code, body) { answer = body; }
  const ctx = /** @type {any} */ ({ db, send });
  const labels = createCompartmentLabels(ctx, /** @type {any} */ ({}));
  assert.equal(labels.listPrintedLabels(/** @type {any} */ ({ res: {} })), true);
  assert.ok('rod' in answer, 'the key rod is there');
  assert.ok(MOUNTS.rod, 'rod is a known mount');
  assert.deepEqual(answer.rod.map((/** @type {any} */ x) => x.code), ['1-01', '2-01'], 'rod labels sorted by code');
  assert.equal(answer.rod[0].location, 'Regal A');
  assert.deepEqual(answer.strut.map((/** @type {any} */ x) => x.code), ['1-02']);
  assert.equal(JSON.stringify(answer).includes('9-09'), false, 'a row with an unknown mount is not listed');
  db.close();
});

// ---------- barcode ----------
// Unit test: barcodes and batch numbers (lib/util/barcode.js) - uniform notation (UPC-A/EAN-13, spaces, handheld scanner)
// and the number from the label ("C29/005" on Filament Unger) taken from recognised text.

test('normCode: EAN/UPC einheitlich als EAN-13, Text bleibt Text', () => {
  assert.equal(normCode('4006381333931'), '4006381333931');
  assert.equal(normCode(' 4006 3813 33931 '), '4006381333931', 'Leerzeichen weg');
  assert.equal(normCode('036000291452'), '0036000291452', 'UPC-A (12) bekommt die führende 0');
  assert.equal(normCode('04006381333931'), '4006381333931', 'GTIN-14 mit führender 0 → EAN-13');
  assert.equal(normCode('96385074'), '96385074', 'EAN-8 bleibt');
  assert.equal(normCode('03260604a'), '03260604A', 'Code 128 mit Buchstaben: groß, Ziffern bleiben');
  assert.equal(normCode(' c33/023 '), 'C33/023');
  assert.equal(normCode('C33 / 023'), 'C33/023', 'Leerraum um den Schrägstrich');
  assert.equal(normCode('4006381333931\r\n'), '4006381333931', 'Handscanner hängt Zeilenende an');
});

test('codeVariants: auch die ältere Schreibweise ohne führende 0 wird gesucht', () => {
  assert.deepEqual(codeVariants('0036000291452'), ['0036000291452', '036000291452']);
  assert.deepEqual(codeVariants('4006381333931'), ['4006381333931']);
  assert.deepEqual(codeVariants('C33/023'), ['C33/023']);
});

test('findBatchesNumber: Nummer aus erkanntem Etiketttext', () => {
  assert.equal(findBatchesNumber('Netto = 1Kg    D = 1.75mm\nC29/005\n'), 'C29/005');
  assert.equal(findBatchesNumber('FILAMENT UNGER\nC29 / 005'), 'C29/005', 'Leerzeichen um den Strich');
  assert.equal(findBatchesNumber('C33/O23'), 'C33/023', 'O statt 0');
  assert.equal(findBatchesNumber('C3l/0O5'), 'C31/005', 'l statt 1, O statt 0');
  assert.equal(findBatchesNumber('C33|023'), 'C33/023', 'senkrechter Strich statt Schrägstrich');
  assert.equal(findBatchesNumber('Nozzel temp. 195–235°C\nHeatbed temp. 55–65°C'), null, 'Temperaturen sind keine Nummer');
  assert.equal(findBatchesNumber('Abc29/005'), null, 'mitten im Wort zählt nicht');
  assert.equal(findBatchesNumber(''), null);
  assert.equal(findBatchesNumber(null), null);
});
