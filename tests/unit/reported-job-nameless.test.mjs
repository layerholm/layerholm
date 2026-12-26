// A round in which the printer names no file (its job details could not be read) must not become a print of its own: it would
// close the running job as unseen and send a second end message. A job created in such a round takes the name that follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, PRINTER } from './reported-job.helpers.mjs';

/** A Raise3D report; name '' = the job details were not readable. */
async function report(state, percent, name) {
  const raw = await PRINTER.raise3d({ state, percent, printed: percent * 36, id: null, name: name || 'x' });
  if (!name) Object.assign(raw.print, { subtask_name: '', gcode_file: '' });
  return raw;
}
/** Feed the reports to the app; give the jobs afterwards. */
async function run(rounds) {
  const world = app(), arrive = world.start();
  for (const [state, percent, name] of rounds) arrive(await report(state, percent, name));
  await new Promise((done) => setTimeout(done, 50));
  return { jobs: world.jobs(), prints: world.prints(), sent: world.sent };
}

test('a nameless round in the middle of a print stays with its job', async () => {
  const { jobs, sent } = await run([['RUNNING', 1, 'part'], ['RUNNING', 30, ''], ['PAUSE', 30, ''], ['RUNNING', 60, 'part'], ['FINISH', 100, 'part']]);
  assert.deepEqual(jobs.map((j) => [j.name, j.state, j.end_unseen]), [['part', 'FINISH', 0]]);
  assert.equal(sent.filter((m) => /^(✅|❌|❓)/.test(m.title)).length, 1, JSON.stringify(sent.map((m) => m.title)));
});

test('a print whose first round names no file takes the name that follows', async () => {
  const { jobs, prints } = await run([['RUNNING', 1, ''], ['RUNNING', 20, 'part'], ['FINISH', 100, 'part']]);
  assert.deepEqual(jobs.map((j) => [j.name, j.state]), [['part', 'FINISH']]);
  assert.ok(prints.length <= 1);
});

test('a nameless end of the followed print finishes its job', async () => {
  const { jobs } = await run([['RUNNING', 1, 'part'], ['RUNNING', 90, 'part'], ['FINISH', 100, '']]);
  assert.deepEqual(jobs.map((j) => [j.name, j.state]), [['part', 'FINISH']]);
});
