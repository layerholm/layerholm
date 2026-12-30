// Flush and prime tower: the shares from the G-code, the reading of 3MF and G-code files, their spread over the positions of a print,
// values typed by hand, and the database rule that scales them when the grams of a position change. Invented files only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';
import { DatabaseSync } from 'node:sqlite';
import { zipBuild } from '../zip-build.mjs';
import { createWasteScanner, wasteCommentLine, sharesFromComment } from '../../layerholm/lib/printing/waste-gcode.js';
import { readWaste, eachLine } from '../../layerholm/lib/printing/waste-file.js';
import { handWaste, filamentsOf, positionWaste } from '../../layerholm/lib/printing/waste-items.js';
import { plateOfPrint } from '../../layerholm/lib/printing/waste.js';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { createSlimmer } from '../../layerholm/lib/printing/gcode-meta.js';

/** Two filaments: T0 prints 10 and flushes 30 (share 0.75), T1 builds 5 of 20 into the tower (share 0.25). */
const TWO = ['M83', 'T0', '; FEATURE: Outer wall', 'G1 X1 Y1 E10', '; FLUSH_START', 'G1 E30 F300', '; FLUSH_END', 'T1', '; WIPE_TOWER_START',
  'G1 X2 E5', '; WIPE_TOWER_END', 'G1 X2 E15'].join('\n');

/** The shares of a G-code text. @param {string} gcode */
const sharesOf = (gcode) => { const s = createWasteScanner(); gcode.split('\n').forEach((l) => s.line(l)); return s.shares(); };
const SHARES = { 1: { flush: 0.75, tower: 0 }, 2: { flush: 0, tower: 0.25 } };

test('G-code: flush and tower as shares per filament', () => {
  assert.deepEqual(sharesOf(TWO), SHARES);
});

test('G-code: absolute E with G92 and a retraction count like relative E', () => {
  const absolute = ['M82', 'G92 E0', 'G1 X1 E10', 'G1 E8', 'G1 E10', '; FEATURE: Prime tower', 'G1 X2 E15'].join('\n');
  assert.deepEqual(sharesOf(absolute), { '*': { flush: 0, tower: 0.3333 } });
});

test('G-code: one filament without markers is no waste, several filaments without markers are unknown', () => {
  assert.deepEqual(sharesOf('M83\nG1 X1 E10'), { '*': { flush: 0, tower: 0 } });
  assert.equal(sharesOf('M83\nT0\nG1 X1 E10\nT1\nG1 X1 E10'), null);
  assert.equal(sharesOf('; nothing extruded'), null);
});

test('slim file: the shares read while downloading travel in a comment line; a damaged line counts as unknown', () => {
  const scanner = createWasteScanner();
  const slim = createSlimmer(undefined, scanner.line);
  slim.push(TWO);
  const text = `${slim.end()}${wasteCommentLine(scanner.shares())}`;
  assert.deepEqual(sharesFromComment(text.split('\n').at(-1) || ''), SHARES);
  assert.equal(sharesFromComment('; layerholm_waste = {"1":{"flush":7,"tower":0}}'), null);
  assert.equal(sharesFromComment('; other comment'), undefined);
});

/** A sliced 3MF with two filaments of 40 and 20 g. */
const threeMf = () => zipBuild([['Metadata/slice_info.config', `<config><plate><metadata key="index" value="1"/>
  <filament id="1" type="PLA" color="#FFFFFF" used_g="40" used_m="13" used_for_object="true"/>
  <filament id="2" type="PLA" color="#000000" used_g="20" used_m="6" used_for_object="true"/></plate></config>`], ['Metadata/plate_1.gcode', TWO]]);

/** A file in an own temp folder. @param {string} name @param {string|Buffer} content */
function file(name, content) {
  const full = path.join(tempDir('lh-waste-'), name);
  fs.writeFileSync(full, content);
  return full;
}

test('3MF and slim G-code: filaments and shares; limits and unreadable files give unknown', async () => {
  const read = await readWaste(file('a.gcode.3mf', threeMf()), null);
  assert.deepEqual(read?.shares, SHARES);
  assert.deepEqual(read?.filaments.map((f) => [f.id, f.used_g]), [[1, 40], [2, 20]]);
  assert.equal(await readWaste(file('a.gcode.3mf', threeMf()), 1, { maxBytes: 10 }), null, 'size limit');
  assert.equal(await readWaste(file('a.gcode.3mf', threeMf()), 1, { stopped: () => true }), null, 'stopped');
  assert.equal(await readWaste(file('a.bgcode', 'x'), null), null);
  assert.equal(await readWaste(file('broken.3mf', 'not a zip'), null), null);
  const gcode = await readWaste(file('b.gcode', `; filament used [g] = 8\n; layerholm_waste = {"*":{"flush":0,"tower":0.5}}\n`), null);
  assert.deepEqual(gcode?.shares, { '*': { flush: 0, tower: 0.5 } });
});

test('a long stream lets other work run in between', async () => {
  let other = false;
  setImmediate(() => { other = true; });
  let seen = false;
  await eachLine((async function* () { yield Buffer.from('a\n'); yield Buffer.from('b\n'); })(), (line) => { if (line === 'b') seen = other; }, {});
  assert.equal(seen, true);
});

const FILE = { filaments: [{ id: 1, used_g: 40 }, { id: 2, used_g: 20 }], shares: SHARES };

test('per position: parts of the booked grams, never more; abort estimated; 0 g', () => {
  assert.deepEqual(positionWaste({ spool_id: 1, grams: 40 }, [1], FILE, false), { flush_g: 30, tower_g: 0, source: 'file' });
  assert.deepEqual(positionWaste({ spool_id: 2, grams: 20 }, [2], FILE, false), { flush_g: 0, tower_g: 5, source: 'file' });
  assert.deepEqual(positionWaste({ spool_id: 1, grams: 20 }, [1], FILE, true), { flush_g: 15, tower_g: 0, source: 'estimate' });
  assert.deepEqual(positionWaste({ spool_id: 1, grams: 0 }, [1], FILE, false), { flush_g: 0, tower_g: 0, source: 'estimate' });
  assert.deepEqual(positionWaste({ spool_id: 1, grams: 60 }, [1, 2], FILE, false), { flush_g: 30, tower_g: 5, source: 'file' }, 'one spool, both filaments');
  assert.equal(positionWaste({ spool_id: 1, grams: 40 }, [], FILE, false), null);
});

test('which filament a position is: hint, the only one, else by grams, else unknown', () => {
  assert.deepEqual(filamentsOf({ spool_id: 7, grams: 1 }, FILE.filaments, new Map([[7, [2]]]), 2), [2]);
  assert.deepEqual(filamentsOf({ spool_id: 7, grams: 40.2 }, FILE.filaments, new Map(), 2), [1]);
  assert.deepEqual(filamentsOf({ spool_id: 7, grams: 30 }, FILE.filaments, new Map(), 2), []);
  assert.deepEqual(filamentsOf({ spool_id: 7, grams: 30 }, [{ id: 3, used_g: 1 }], new Map(), 1), [3]);
});

test('by hand: at most the consumption of the position', () => {
  /** Error with a status, as the app throws it. */
  class HttpError extends Error {
    /** Status and text. @param {number} status @param {string} message */
    constructor(status, message) { super(message); this.status = status; }
  }
  assert.deepEqual(handWaste({}, 10, HttpError), {});
  assert.deepEqual(handWaste({ flush_g: '2,5' }, 10, HttpError), { flush_g: 2.5, tower_g: 0 });
  assert.deepEqual(handWaste({ flush_g: 6, tower_g: 4 }, 10, HttpError), { flush_g: 6, tower_g: 4 });
  assert.throws(() => handWaste({ flush_g: 6, tower_g: 4.1 }, 10, HttpError), /höchstens so viel wie der Verbrauch \(10 g\)/);
  assert.throws(() => handWaste({ flush_g: -1 }, 10, HttpError), { status: 400 });
});

test('database: changed grams of a position scale flush and tower, so they never exceed it', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  db.exec(`INSERT INTO prints (id, name, date) VALUES (1, 'x', '2026-12-01');
    INSERT INTO print_items (id, print_id, grams, cost, flush_g, tower_g, waste_source) VALUES (1, 1, 40, 2, 20, 4, 'file'), (2, 1, 40, 2, NULL, NULL, 'unknown')`);
  db.exec('UPDATE print_items SET grams = 10 WHERE id IN (1, 2)');
  assert.deepEqual({ ...db.prepare('SELECT flush_g, tower_g, waste_source FROM print_items WHERE id = 1').get() }, { flush_g: 5, tower_g: 1, waste_source: 'estimate' });
  assert.equal(db.prepare('SELECT flush_g FROM print_items WHERE id = 2').get()?.flush_g, null);
});

test('the plate to read comes from the print itself, also without a printer job', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  /** @param {string} name @param {number|null} plate @returns {number} */
  const print = (name, plate) => Number(db.prepare("INSERT INTO prints (name, date, file_plate) VALUES (?, '2026-12-29', ?)")
    .run(name, plate).lastInsertRowid);
  assert.equal(plateOfPrint(db, print('Box', 2)), 2);
  assert.equal(plateOfPrint(db, print('Box · Platte 3', null)), 3);
  assert.equal(plateOfPrint(db, print('Box', null)), null);
});
