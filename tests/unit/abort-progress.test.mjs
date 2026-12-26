// A cancelled print counts the highest progress seen: the printer programs fall back to 0 (Klipper's cancel sets the file
// position to 0, OctoPrint clears completion, Creality and Bambu report 0, PrusaLink drops the job).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';
import { raise3dState } from '../../layerholm/lib/printers/adapters/raise3d.js';
import { waitUntil } from '../helpers.mjs';
import { app, PRINTER, CONFIG, settle, running, later } from './reported-job.helpers.mjs';

/** A running report, then the abort as the printer program words it. @param {string} kind @param {object[]} steps @returns {Promise<any>} world */
async function play(kind, steps) {
  const world = app(), arrive = world.start();
  for (const step of steps) arrive(await PRINTER[kind]({ ...running, ...step }));
  await settle();
  return world;
}
const AT_60 = { percent: 60, printed: 1200 };
const ABORTED = { state: 'FAILED', percent: 0, printed: 1200 };

for (const kind of ['moonraker', 'bambu', 'creality', 'prusalink']) {
  test(`${kind}: an abort that reports 0 or nothing keeps the progress reached`, async () => {
    const lost = kind === 'prusalink' ? { ...ABORTED, percent: null } : ABORTED;
    const world = await play(kind, [{}, AT_60, lost]);
    assert.deepEqual(world.jobs().map((j) => [j.state, j.percent]), [['FAILED', 60]]);
    assert.match(world.sent.at(-1).text, /abgebrochen bei 60 %/);
  });
}

/** Run a connection over these states of one printer (it goes back to "idle" after an abort) and hand every report to the app. @param {object[]} states */
async function polled(states) {
  const world = app(), arrive = world.start();
  let next = 0, seen = 0;
  /** The next state; the last one repeats. */
  const poll = async () => ({ ...states[Math.min(next++, states.length - 1)] });
  const poller = createPoller({ iface: 'raise3d', getConfig: () => CONFIG, configured: () => true, intervalMs: 1, poll,
    /** Hand the report to the app. */
    onReport: (raw) => { if (seen++ < states.length) arrive(raw); } });
  poller.start();
  await waitUntil(() => seen >= states.length);
  poller.stop();
  await settle();
  return world;
}
const IDLE_AFTER = { run: { running_status: 'idle' }, bed: null, temps: [] };
const JOB = { job_id: 4, file_name: 'Halter.gcode', printed_time: 600 };

for (const left of [null, { ...JOB, print_progress: 0 }]) {
  test(`raise3d: back to idle after the stop, ${left ? 'the job reports 0' : 'no job any more'}`, async () => {
    /** A running report of the Raise3D job at this progress. */
    const run = (print_progress) => raise3dState({ run: { running_status: 'running' }, bed: null, temps: [], job: { ...JOB, print_progress } });
    const world = await polled([run(30), run(60), raise3dState({ ...IDLE_AFTER, job: left }), raise3dState({ ...IDLE_AFTER, job: left })]);
    assert.deepEqual(world.jobs().map((j) => [j.state, j.percent]), [['FAILED', 60]]);
  });
}

test('octoprint: cancelling clears completion, the progress reached stays', async () => {
  const file = 'Halter.gcode';
  /** A running report of the OctoPrint job. */
  const running = (percent) => ({ state: 'RUNNING', percent, file, done: false });
  const world = await polled([running(30), running(60), running(null), { state: 'IDLE', percent: null, file: '' }]);
  assert.deepEqual(world.jobs().map((j) => [j.state, j.percent]), [['FAILED', 60]]);
});

test('a new print of the same file starts at 0 again', async () => {
  const world = await play('moonraker', [{}, AT_60, ABORTED, { state: 'IDLE', percent: 0, name: '' }, { percent: 0, printed: 5 }]);
  assert.deepEqual(world.jobs().map((j) => [j.state, j.percent]), [['FAILED', 60], ['RUNNING', 0]]);
});

test('a share left over from the print before does not count once the new print is early', async () => {
  const world = await play('bambu', [{ state: 'PREPARE', percent: 40, printed: 0, id: 5 }, { percent: 40, printed: 0, id: 5 },
    { percent: 1, printed: 60, id: 5 }, { state: 'FAILED', percent: 0, printed: 90, id: 5 }]);
  assert.equal(world.jobs()[0].percent, 1);
});

test('cancelled while the app was off: the progress it had seen counts', async () => {
  const world = await play('moonraker', [{}, AT_60]);
  await later(world, 'moonraker', { state: 'FAILED', percent: 0 });
  assert.equal(world.jobs()[0].percent, 60);
});

test('cancelled while the app was off and nothing seen: unknown, not 0 %', async () => {
  const world = await play('moonraker', [{ percent: 0 }]);
  await later(world, 'moonraker', { state: 'FAILED', percent: 0 });
  assert.equal(world.jobs()[0].percent, null);
  assert.match(world.sent.at(-1).text, /wie weit der Druck kam, weiß die App nicht/);
  assert.doesNotMatch(world.sent.at(-1).text, / 0 %/);
});
