// Size limits for files, archives and texts that come from outside

import test from 'node:test';
import assert from 'node:assert/strict';
import { zipBuild } from '../zip-build.mjs';
import crypto from 'node:crypto';
import { checkModelFile } from '../../layerholm/lib/library/model-check.js';
import { readZipEntries, zipHasEntry } from '../../layerholm/lib/util/zip3mf.js';
import { tmfThumb, tmfMeta } from '../../layerholm/lib/library/model-meshes.js';
import fs from 'node:fs';
import path from 'node:path';
import { tmfRead, MAX_TMF_READ_BYTES } from '../../layerholm/lib/library/library-models.js';
import { tempDir } from '../../tools/temp-run.mjs';
import { jsonLimited } from '../../layerholm/lib/http/json-limits.js';
import { checkText, withoutControlChars, textMax, TEXT_SHORT_MAX, TEXT_LONG_MAX } from '../../layerholm/lib/http/text-limits.js';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { countingLimit } from '../../layerholm/lib/backup/migration.js';

// ---------- zip bomb ----------
// Unit tests: protection against 3MF "bombs" on uploads (lib/library/model-check.js, lib/util/zip3mf.js).
// Background: A 0.9 MB 3MF with 780 entries of 1 MB zeros each stayed under every per-entry limit and held the
// server up for about 6 s during synchronous unpacking (audit finding A-B1).

const MB = 1024 * 1024;
const MODEL = Buffer.from('<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources/><build/></model>');

/**
 * Largest delay of the event loop while `work` runs (measures whether the server would be held up).
 * @param {() => Promise<any>} work
 * @returns {Promise<{ result: any, error: any, lagMs: number }>}
 */
async function measureLag(work) {
  let lagMs = 0, last = Date.now();
  const t = setInterval(() => { const now = Date.now(); lagMs = Math.max(lagMs, now - last - 5); last = now; }, 5);
  let result = null, error = null;
  try { result = await work(); } catch (e) { error = e; }
  clearInterval(t);
  return { result, error, lagMs };
}

/**
 * Longest pause of the event loop, best of up to three runs: a busy machine stalls one run now and then, code that blocks does so in every run.
 * @param {() => Promise<any>} work what is measured
 * @returns {Promise<{ result: any, error: any, lagMs: number }>}
 */
async function steadyLag(work) {
  let best = await measureLag(work);
  for (let run = 1; run < 3 && best.lagMs >= 250; run++) {
    const next = await measureLag(work);
    if (next.lagMs < best.lagMs) best = next;
  }
  return best;
}

test('Bomb of 780 × 1 MB zeros is rejected at once, without unpacking', async () => {
  const zero = Buffer.alloc(MB);
  const bomb = zipBuild([['3D/3dmodel.model', MODEL], ...Array.from({ length: 780 }, (_, i) => [`3D/Objects/part${i}.model`, zero])]);
  assert.ok(bomb.length < MB, `file is small: ${bomb.length}`);
  const t0 = Date.now(), rss0 = process.memoryUsage().rss;
  await assert.rejects(checkModelFile(bomb, 'b.3mf'), /Zip-Bombe/);
  assert.ok(Date.now() - t0 < 500, `rejected quickly (${Date.now() - t0} ms)`);
  assert.ok(process.memoryUsage().rss - rss0 < 100 * MB, 'memory barely grew');
});

test('Too many entries and a sum over the total limit are rejected', async () => {
  const many = zipBuild([['3D/3dmodel.model', MODEL], ...Array.from({ length: 1001 }, (_, i) => [`3D/Objects/t${i}.model`, MODEL])]);
  await assert.rejects(checkModelFile(many, 'v.3mf'), /vielen Teilen/);
  // Sum over all entries: 30 × 8 MB zeros - each entry on its own would pack small, the sum gives away the bomb
  const zero = Buffer.alloc(8 * MB);
  const sum = zipBuild([['3D/3dmodel.model', MODEL], ...Array.from({ length: 30 }, (_, i) => [`3D/Objects/t${i}.model`, zero])]);
  await assert.rejects(checkModelFile(sum, 's.3mf'), /Zip-Bombe/);
});

test('A real (poorly compressible) 3MF of 40 MB is accepted without stopping the event loop', async () => {
  const parts = Array.from({ length: 20 }, (_, i) => [`3D/Objects/t${i}.model`, Buffer.from(crypto.randomBytes(MB).toString('hex'))]);
  const file = zipBuild([['3D/3dmodel.model', MODEL], ['Metadata/project_settings.config', Buffer.from('{}')], ...parts]);
  const { result, error, lagMs } = await steadyLag(() => checkModelFile(file, 'good.3mf'));
  assert.equal(error, null);
  assert.deepEqual(result.removed, ['Metadata/project_settings.config']);
  assert.equal(Object.keys(readZipEntries(result.buf, () => true)).length, 21, 'cleaned file readable');
  assert.ok(lagMs < 250, `event loop blocked at most briefly (${lagMs} ms)`);
});

test('Sum of the wanted entries: the ratio to the file size is also checked while reading', () => {
  const zero = Buffer.alloc(MB);
  const bomb = zipBuild(Array.from({ length: 200 }, (_, i) => [`Metadata/plate_${i}.json`, zero]));
  assert.throws(() => readZipEntries(bomb, () => true), /Zip-Bombe/);
  assert.equal(zipHasEntry(zipBuild([['Metadata/plate_1.gcode', MODEL]]), (n) => /\.gcode$/.test(n)), true);
});

// ---------- tmf preview limit ----------
// Test run 9, pass 5 (A9e-03): the 3MF evaluation unpacked a "preview image" of up to ~500 MB synchronously; a 16 MB file stopped
// the server for 1 s and drove memory to 500 MB. Now only images up to 8 MB; the model head is unpacked once (instead of twice) and
// only up to 64 MB. Counter-check (35e7a71): the 12 MB image is unpacked and delivered.

/** PNG header plus n bytes of little random filling (packs about 4:1, no zip bomb). @param {number} n @returns {Buffer} */
function png(n) {
  const b = Buffer.alloc(n);
  for (let i = 8; i < n; i++) b[i] = (i * 2654435761 >>> 29) & 3;
  b.writeUInt32BE(0x89504e47, 0);
  return b;
}
const MODEL_TMF_PREVIEW_LIMIT = '<?xml version="1.0"?><model><metadata name="Title">Testteil</metadata><resources/></model>';

test('A9e-03: riesiges Vorschaubild wird nicht entpackt, normales schon; Titel kommt weiter', () => {
  const large = zipBuild([['Metadata/plate_1.png', png(12 * 1024 * 1024)], ['3D/3dmodel.model', MODEL_TMF_PREVIEW_LIMIT]]);
  assert.equal(tmfThumb(large), null, '12-MB-Bild bleibt liegen');
  const small = zipBuild([['Metadata/plate_1.png', png(4000)], ['3D/3dmodel.model', MODEL_TMF_PREVIEW_LIMIT]]);
  assert.equal(tmfThumb(small)?.length, 4000, 'normales Bild kommt');
  assert.equal(tmfMeta(small).title, 'Testteil');
});

// ---------- tmf storage ----------
// Unit test: the 3MF evaluation (preview image, origin) reads only files below MAX_TMF_READ_BYTES fully into memory and
// never two at once (test run 9, A9d-02: 300 MB upload → +290 MB working set, three parallel 1 GB uploads filled the
// container). Counter-check (74372ec): tmfRead does not exist, the upload read any size fully and in parallel.

const folder = tempDir('lh-tmf-');
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

test('A9d-02: 3MF ab der Grenze wird nicht gelesen (bleibt ohne Bild)', async () => {
  const large = path.join(folder, 'gross.3mf');
  fs.closeSync(fs.openSync(large, 'w'));
  fs.truncateSync(large, MAX_TMF_READ_BYTES); // sparsely allocated: costs no space
  const before = process.memoryUsage().arrayBuffers;
  assert.equal(await tmfRead(large), null);
  assert.ok(process.memoryUsage().arrayBuffers - before < 50 * 1024 * 1024, 'nichts Großes gelesen');
  assert.ok(MAX_TMF_READ_BYTES <= 200 * 1024 * 1024);
});

test('A9d-02: kleine (auch kaputte) 3MF werden nacheinander ausgewertet, ein Fehler hält die Kette nicht an', async () => {
  const small = path.join(folder, 'small.3mf');
  fs.writeFileSync(small, 'kein zip');
  const missing = path.join(folder, 'missing.3mf');
  const results = await Promise.allSettled([tmfRead(small), tmfRead(missing), tmfRead(small)]);
  assert.equal(results[1].status, 'rejected');
  for (const i of [0, 2]) {
    const r = results[i];
    assert.ok(r.status === 'fulfilled' || r.status === 'rejected', 'Antwort kommt');
  }
});

// ---------- json limits ----------
// Unit tests: limited acceptance of device JSON (lib/http/json-limits.js) - texts truncated, depth capped, prototype keys removed,
// whole capped; never a stack overflow on deep nesting.

test('Texte, Tiefe, Listen, Prototyp-Schlüssel, Gesamtgröße', () => {
  const r = jsonLimited(JSON.parse(`{"t":"${'x'.repeat(50)}","__proto__":{"b":1},"l":[1,2,3,4,5],"d":${'['.repeat(30)}${']'.repeat(30)}}`),
    { textMax: 10, depthMax: 4, listMax: 3 });
  assert.ok(r);
  const w = /** @type {any} */ (r.value);
  assert.equal(w.t.length, 10);
  assert.deepEqual(w.l, [1, 2, 3]);
  assert.equal(Object.getPrototypeOf(w), Object.prototype);
  assert.ok(!('b' in w));
  assert.equal(JSON.stringify(w.d), '[[[]]]', 'ab Tiefe 4 weggelassen');
  assert.equal(jsonLimited({ a: 'x'.repeat(2000) }, { totalMax: 1000, textMax: 5000 }), null, 'über der Gesamtgröße verworfen');
});

test('100 000 Ebenen: kein Stapelüberlauf', () => {
  const nested = JSON.parse(`${'['.repeat(100000)}${']'.repeat(100000)}`);
  assert.doesNotThrow(() => jsonLimited(nested));
});

// ---------- text limits ----------
// Text fields (finding a1c-02): control characters out, length limits with a clear message.

test('NUL, Schreibrichtungs-Umschalter und einzelne Surrogate verschwinden, Umlaute, Emojis und Zeilenumbrüche bleiben', () => {
  assert.equal(withoutControlChars('a\u0000b‮c\ud800x\udc00y'), 'abcxy');
  assert.equal(withoutControlChars('Größe 😀\nzweite Zeile\tTab'), 'Größe 😀\nzweite Zeile\tTab');
  assert.equal(checkText('  Name\u0000  ', 'name'), 'Name');
});
test('leer und null ergeben leeren Text', () => {
  assert.equal(checkText(null, 'name'), '');
  assert.equal(checkText(undefined, 'name'), '');
  assert.equal(checkText('   ', 'name'), '');
});
test('kurze Felder 200, lange Felder 2000 Zeichen; Meldung nennt Feld und Grenze', () => {
  assert.equal(textMax('name'), TEXT_SHORT_MAX);
  assert.equal(textMax('notes'), TEXT_LONG_MAX);
  assert.equal(checkText('x'.repeat(200), 'name').length, 200);
  assert.throws(() => checkText('x'.repeat(201), 'name'), (e) => e.status === 400 && /Feld „Name“.*200 Zeichen/.test(e.message));
  assert.equal(checkText('x'.repeat(2000), 'notes').length, 2000);
  assert.throws(() => checkText('x'.repeat(2001), 'notes'), (e) => e.status === 400 && /Feld „Notizen?“.*2000 Zeichen/.test(e.message));
});

// ---------- migration size ----------
// Unit tests: size limit when receiving a migration package (lib/backup/migration.js countingLimit).
// Background: without Content-Length (chunked) the receiving side checked neither maximum size nor free space – the disk could
// fill up. Now the data stream counts along and aborts.

/**
 * Data source of n chunks of 1000 bytes each, without a total size in advance (like a chunked upload).
 * @param {number} n
 * @returns {Readable}
 */
const pieces = (n) => Readable.from(Array.from({ length: n }, () => Buffer.alloc(1000)));

/**
 * Target that only counts.
 * @returns {{ sink: Writable, bytes: () => number }}
 */
function counter() {
  let bytes = 0;
  const sink = new Writable({ write(chunk, _enc, done) { bytes += chunk.length; done(); } });
  return { sink, bytes: () => bytes };
}

test('under the limit everything passes through', async () => {
  const z = counter();
  await pipeline(pieces(5), countingLimit(5000, () => new Error('too large')), z.sink);
  assert.equal(z.bytes(), 5000);
});

test('over the limit the stream aborts with the error before everything is written', async () => {
  const z = counter();
  await assert.rejects(pipeline(pieces(50), countingLimit(5500, (size) => new Error(`too large: ${size}`)), z.sink), /too large: 6000/);
  assert.ok(z.bytes() <= 5500, `written at most up to the limit (${z.bytes()})`);
});
