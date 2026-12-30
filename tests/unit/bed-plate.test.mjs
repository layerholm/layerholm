// The question about the build plate before a start: what the file asks for against the plate entered as "in the printer".
// The plate texts come from the templates of the app (public/plates.js), so a changed template is checked here too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { bedKind, bedQuestion, plateKinds } from '../../layerholm/lib/printing/bed-plate.js';
import { startNotes } from '../../layerholm/lib/printing/start-notes.js';
import { zipBuild } from '../zip-build.mjs';
import { tempDir } from '../helpers.mjs';

const source = fs.readFileSync(new URL('../../layerholm/public/plates.js', import.meta.url), 'utf8');
const cut = source.slice(source.indexOf('const PLATE_BAMBU_SIZES'), source.indexOf('/** Template chosen'));
const TEMPLATES = vm.runInNewContext(`${cut}; PLATE_TEMPLATES`).flatMap((g) => g.plates);

/** What each template of the app covers */
const EXPECTED = {
  'Bambu Textured PEI Plate': ['textured'], 'Bambu Smooth PEI Plate': ['smooth'], 'Bambu Dual-Texture PEI Plate': ['smooth', 'textured'],
  'Bambu Cool Plate SuperTack': ['supertack'], 'Bambu Engineering Plate': ['engineering'], 'Bambu Cool Plate (ältere Platte)': ['cool'],
  'Bambu High Temperature Plate (ältere Platte)': ['smooth'], 'BIQU Panda CryoGrip Pro Glacier': ['cool'], 'BIQU Panda CryoGrip Pro Frostbite': ['cool'],
  'Prinplate Extreme 1 mm': [], 'Juupine Geco PLA-Druckplatte': [],
};

test('every plate template of the app is understood', () => {
  assert.equal(TEMPLATES.length, Object.keys(EXPECTED).length, 'a new template needs an expectation here');
  for (const t of TEMPLATES) assert.deepEqual(plateKinds(t).sort(), [...EXPECTED[t.name]].sort(), t.name);
});

test('both spellings of a slicer value name the same plate', () => {
  for (const [a, b] of [['textured_plate', 'Textured PEI Plate'], ['hot_plate', 'High Temp Plate'], ['cool_plate', 'Cool Plate'],
    ['eng_plate', 'Engineering Plate'], ['supertack_plate', 'Supertack Plate'], ['textured_cool_plate', 'Textured Cool Plate']]) {
    assert.ok(bedKind(a).key, a);
    assert.deepEqual(bedKind(a), bedKind(b), a);
  }
});

test('question only when the file says something and the entered plate does not cover it', () => {
  const textured = TEMPLATES[0], smooth = TEMPLATES[1], dual = TEMPLATES[2];
  assert.equal(bedQuestion('', textured), null);
  assert.equal(bedQuestion(undefined, null), null);
  assert.equal(bedQuestion('textured_plate', textured), null);
  assert.equal(bedQuestion('hot_plate', dual), null);
  assert.deepEqual(bedQuestion('textured_plate', null), { question: 'Die Datei ist für die Textured PEI Plate gemacht. Liegt die drauf?', entered: '' });
  assert.equal(bedQuestion('textured_plate', smooth).entered, 'Als „im Drucker“ eingetragen ist: Bambu Smooth PEI Plate.');
  assert.equal(bedQuestion('cool_plate', TEMPLATES[3]).entered.includes('SuperTack'), true, 'SuperTack is not the Cool Plate');
  assert.match(bedQuestion('<Own> Plate', textured).question, /für die Own Plate gemacht/, 'unknown value: ask with the value, no markup');
});

/** A core stand-in with one queue entry and the given plates */
function world(plates, features = {}) {
  const dir = tempDir('lh-bed-');
  const slice = '<config><plate><metadata key="index" value="1"/><filament id="1" type="PLA" color="#FF0000" used_g="4"/></plate></config>';
  fs.writeFileSync(path.join(dir, 'a.gcode.3mf'), zipBuild([['Metadata/slice_info.config', slice], ['Metadata/plate_1.json', '{"bed_type":"textured_plate"}']]));
  const asked = [];
  /** A statement that remembers what was asked. @param {string} sql */
  const prepare = (sql) => ({
    /** The plate of a printer. @param {number} pid */
    get: (pid) => { asked.push(sql, pid); return plates[pid]; },
  });
  const core = { QUEUE_DIR: dir, queueShown: String, getRow: Object.bind(null, { id: 1, file: 'a.gcode.3mf', plate: 1 }),
    /** Is the function on? @param {string} k */
    functionAn: (k) => features[k] !== false, db: { prepare } };
  return { asked, core };
}

/** Address of the request for a printer. @param {number} pid */
const at = (pid) => new URL(`http://app/api/planned/1/notes?printer_id=${pid}`);

test('the notes read the plate type from the file and the plate of this printer', () => {
  const { core, asked } = world({ 7: { name: 'Bambu Smooth PEI Plate', type: 'PEI, glatt' } });
  assert.match(startNotes(core, 1, at(7)).bed.entered, /Smooth PEI/);
  assert.match(asked[0], /is_default = 1 AND retired = 0/);
  assert.match(startNotes(core, 1, at(8)).bed.question, /Textured PEI Plate/);
});

test('switched off: no question; plates switched off: the question stays without an entered plate', () => {
  const plates = { 7: { name: 'Bambu Textured PEI Plate' } };
  assert.equal(startNotes(world(plates, { plate_question: false }).core, 1, at(7)).bed, null);
  assert.equal(startNotes(world(plates).core, 1, at(7)).bed, null);
  assert.equal(startNotes(world(plates, { plates: false }).core, 1, at(7)).bed.entered, '');
});
