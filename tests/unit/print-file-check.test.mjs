// Does a fetched print file fit the running print (lib/printing/print-file-check.js), and which one spool did a print come from?
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { judge, readFacts, createFileChecks, CHECK_WAIT_MS } from '../../layerholm/lib/printing/print-file-check.js';
import { onlySpool, reportedSpool } from '../../layerholm/lib/printing/tray-usage.js';
import { zipFiles } from '../../layerholm/lib/util/zip.js';
import { tempDir } from '../../tools/temp-run.mjs';

const curve = [[0, 60], [10, 50], [50, 31], [50, 30], [90, 5], [100, 0]];
const plate = [{ index: 1, seconds: 3600, layers: 200, curve }];
/** A message of a running print. */
const at = (percent, rest, more = {}) => ({ gcode_state: 'RUNNING', mc_percent: percent, mc_remaining_time: rest, spd_lvl: 2, ...more });

test('remaining time against the M73 lines: more than 5 min and more than 15 %', () => {
  assert.equal(judge(plate, at(0, 60)), 'fits');
  assert.equal(judge(plate, at(0, 68)), 'fits', '8 min of 60 are within 15 %');
  assert.equal(judge(plate, at(0, 70)), 'contradicts');
  assert.equal(judge(plate, at(90, 10)), 'fits', 'twice as long, but only 5 min');
  assert.equal(judge(plate, at(30, 40)), 'fits', 'between two lines');
  assert.equal(judge(plate, at(50, 31)), 'fits');
});
test('the layers decide only where the time does not', () => {
  assert.equal(judge(plate, at(10, 51, { total_layer_num: 90 })), 'fits', 'the time fits well');
  assert.equal(judge(plate, at(90, 10, { total_layer_num: 90 })), 'contradicts', 'a short rest says little');
  assert.equal(judge(plate, at(90, 10, { total_layer_num: 200 })), 'fits');
  assert.equal(judge(plate, at(90, 10, { total_layer_num: 0 })), 'open', 'the printer has not named its layers yet');
});
test('without M73 lines the prediction counts', () => {
  const bare = [{ ...plate[0], curve: [] }];
  assert.equal(judge(bare, at(50, 30)), 'fits');
  assert.equal(judge(bare, at(50, 60)), 'contradicts');
});
test('values left over from the print before are no proof', () => {
  for (const print of [at(0, 0), at(100, 0, { total_layer_num: 90 }), at(100, 40), { ...at(45, 0, { total_layer_num: 90 }), gcode_state: 'PREPARE' }]) {
    assert.equal(judge(plate, print), 'open', JSON.stringify(print));
  }
  assert.equal(judge(plate, undefined), 'open', 'the printer does not report this print');
});
test('other speed: only the layers count; a printer that says nothing: as ever', () => {
  assert.equal(judge(plate, at(10, 90, { spd_lvl: 1 })), 'fits');
  assert.equal(judge(plate, at(10, 50, { spd_lvl: 1, total_layer_num: 90 })), 'contradicts');
  assert.equal(judge(plate, { gcode_state: 'RUNNING', mc_percent: 10, total_layer_num: 200 }), 'fits');
  assert.equal(judge(plate, { gcode_state: 'RUNNING', mc_percent: 0 }), 'fits');
  assert.equal(judge([], at(10, 999)), 'fits', 'a file that says nothing');
});
test('several plates: one fitting plate is enough', () => {
  assert.equal(judge([{ index: 1, seconds: 600, layers: 0, curve: [] }, ...plate], at(0, 60)), 'fits');
});

test('facts of a file: prediction, M73 lines, layers, only the named plate', async () => {
  const slice = [1, 2].map((i) => `<plate><metadata key="index" value="${i}"/><metadata key="prediction" value="${i * 600}"/></plate>`).join('');
  const file = path.join(tempDir('facts-'), 'a.gcode.3mf');
  fs.writeFileSync(file, zipFiles([['Metadata/slice_info.config', `<config>${slice}</config>`],
    ['Metadata/plate_2.gcode', '; total layer number: 77\nM73 P0 R20\nM73 P1 R19\nM73 P1 R18\nM73 P1 R17\n']]));
  assert.deepEqual(await readFacts(file, 2), [{ index: 2, seconds: 1200, layers: 77, curve: [[0, 20], [1, 19], [1, 17]] }]);
  assert.equal((await readFacts(file, null)).length, 2);
  fs.writeFileSync(file, fs.readFileSync(file).subarray(0, -30));
  assert.equal(await readFacts(file, null), null, 'a file still being sent has no ZIP directory yet');
});

/** The checks on an in-memory database, with one waiting file. */
function world() {
  const db = new DatabaseSync(':memory:'), done = [];
  db.exec('CREATE TABLE alert_state (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE printer_jobs (id INTEGER, file_name TEXT, file_error TEXT)');
  /** Note what the checks ask for. @param {string} what */
  const note = (what) => () => done.push(what);
  /** Without a real transaction. @param {Function} fn */
  const transaction = (fn) => fn();
  const checks = createFileChecks({ db, transaction, book: note('book'), markBook: note('mark'), deleteFile: note('delete'), fetchNext: note('next') });
  checks.hold(1, { file: 'a', id: '/cache/a|1|2', plates: plate, inTime: true });
  return { db, done, checks, job: { id: 1, file_name: 'a' } };
}
test('a contradiction below 1 % needs two messages in a row', () => {
  const { done, checks, job } = world();
  checks.settle(job, at(0, 20), { message: true });
  checks.settle(job, at(0, 0), { message: true }); // interrupted
  checks.settle(job, at(0, 20), { message: true });
  assert.deepEqual(done, []);
  checks.settle(job, at(0, 20), { message: true });
  assert.deepEqual(done, ['delete', 'next']);
  assert.deepEqual(checks.rejected(1), ['/cache/a|1|2']);
});
test('from 1 % one contradiction is enough', () => {
  const { done, checks, job } = world();
  checks.settle(job, at(1, 20), { message: true });
  assert.deepEqual(done, ['delete', 'next']);
});
test('no answer: a printer still preparing is waited for, one that prints is booked after a few minutes', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const { done, checks, job } = world();
  checks.settle(job, at(0, 0), { message: true });
  assert.deepEqual(done, []);
  assert.equal(checks.waiting(job), true);
  t.mock.timers.setTime(1000 + CHECK_WAIT_MS * 3);
  for (const print of [at(0, 0), { ...at(1, 0), gcode_state: 'PREPARE' }, at(100, 0), undefined]) checks.settle(job, print, { message: true });
  assert.deepEqual(done, [], 'a long calibration does not let the old file through');
  checks.settle(job, at(1, 0), { message: true });
  assert.deepEqual(done, ['mark', 'book']);
  assert.equal(checks.waiting(job), false);
});

test('the empty external holder for a moment at the start does not hide the one spool', () => {
  const blip = '[[0,"1:254:1",null],[0,"at",null,"1:254:1","6:1"],[0,"0:129:1",7],[0,"at",null,"0:129:1","5:1"]]';
  assert.equal(onlySpool(blip), 7);
  assert.equal(reportedSpool({ tray_log: blip }), 7);
  assert.equal(onlySpool('[[0,"0:0:2",null],[0,"0:0:1",7]]'), null, 'an unknown AMS slot stays unknown');
  assert.equal(onlySpool('[[0,"1:254:1",null],[20,"0:129:1",7]]'), null, 'printed from the holder for a fifth of the print');
  assert.equal(onlySpool('[[0,"0:129:1",7],[60,"1:254:1",null]]'), null);
  assert.equal(reportedSpool({ tray_log: '[[0,"chosen",null,[0,9]],[0,"0:0:1",7]]' }), 9, 'the slot chosen when sending counts');
  assert.equal(reportedSpool({ tray_log: '[[0,"0:0:1",7],[50,"0:0:2",9]]' }), null);
});
