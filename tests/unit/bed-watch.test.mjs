// The mark behind "bed is free" (lib/printing/bed-watch.js): what counts as "something ran" also without a job the app booked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBedWatch } from '../../layerholm/lib/printing/bed-watch.js';

/** A watch over one printer whose newest job and connection the test sets. */
function world() {
  const now = { job: 4, since: 100 };
  const core = /** @type {any} */ ({ db: { prepare: () => ({ get: () => ({ m: now.job }) }) }, bambuLive: () => ({ since_mono: now.since }) });
  const watch = createBedWatch(core);
  /** One report of printer 1. @param {string} state @param {string} [file] */
  const report = (state, file = '') => watch.note({ print: { gcode_state: state, gcode_file: file, task_id: file } }, 1);
  report('IDLE');
  return { now, watch, report, mark: watch.mark(1) };
}

test('idle reports leave the mark as it is', () => {
  const w = world();
  w.report('IDLE');
  w.watch.note({}, 1);
  assert.equal(w.watch.changed(1, w.mark), '');
});

test('a print without a booked job counts', () => {
  for (const state of ['PREPARE', 'RUNNING', 'PAUSE', 'SLICING']) {
    const w = world();
    w.report(state, 'a');
    w.report('IDLE');
    assert.match(w.watch.changed(1, w.mark), /lief inzwischen ein anderer Druck/, state);
  }
});

test('a print that ran between two messages counts by its end', () => {
  const w = world();
  w.report('FINISH', 'a');
  const after = w.watch.mark(1);
  w.report('FINISH', 'a');
  assert.equal(w.watch.changed(1, after), '', 'the same end again');
  w.report('FINISH', 'b');
  assert.match(w.watch.changed(1, after), /anderer Druck/);
});

test('a new job number, a new connection and a missing mark each end the confirmation', () => {
  const job = world();
  job.now.job = 5;
  assert.match(job.watch.changed(1, job.mark), /anderer Druck/);
  const away = world();
  away.now.since = 200;
  assert.match(away.watch.changed(1, away.mark), /nicht verbunden\. Prüfe das Druckbett/);
  assert.match(away.watch.changed(1, 'undefined'), /anderer Druck/);
});
