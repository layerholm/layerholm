// An interface that asks the printer twice per round must not invent a print: a print that begins (OctoPrint) or changes
// (PrusaLink) between the two answers would otherwise get no name or the name of the print before, and so a second job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOctoPrint } from '../../layerholm/lib/printers/adapters/octoprint.js';
import { createPrusaLink } from '../../layerholm/lib/printers/adapters/prusalink.js';

const CONFIG = { enabled: true, ip: '192.0.2.7', code: 'key', login: '' };
/** A console that says nothing. */
const silent = Object.fromEntries(['log', 'warn', 'error'].map((level) => [level, () => null]));

/** Fetch answers by path from a function, for as long as the test runs. */
function stub(t, answer) {
  t.mock.method(globalThis, 'fetch', async (url) => {
    const body = answer(new URL(String(url)).pathname);
    return body === undefined ? new Response('', { status: 500 }) : Response.json(body);
  });
}
/** Next state of a connection after `after` (its time of the last message). */
async function nextRaw(connection, after = null) {
  for (const end = performance.now() + 9000; connection.live().last_msg_at === after && performance.now() < end;) await new Promise((done) => setTimeout(done, 10));
  return connection.raw();
}

test('OctoPrint: a print that starts between the two reads has its file name', async (t) => {
  let reads = 0;
  stub(t, (path) => {
    const printing = reads++ > 0; // the print begins after the first answer of the round
    if (path === '/api/job') return { state: printing ? 'Printing' : 'Operational', job: { file: printing ? { name: 'part.gcode', path: 'part.gcode' } : {} }, progress: {} };
    return { state: { flags: { printing } }, temperature: {} };
  });
  const connection = createOctoPrint({ getConfig: () => CONFIG, log: silent });
  t.after(() => connection.stop());
  connection.start();
  const print = (await nextRaw(connection)).print;
  assert.ok(print.gcode_state === 'IDLE' || print.subtask_name === 'part', `${print.gcode_state} „${print.subtask_name}“`);
});

test('PrusaLink: a new job whose details cannot be read does not keep the name of the job before', async (t) => {
  let id = 1;
  stub(t, (path) => {
    if (path === '/api/v1/job') return id === 1 ? { id, file: { display_name: 'first.gcode' } } : undefined;
    return { printer: { state: 'PRINTING' }, job: { id, progress: 5, time_printing: 10 } };
  });
  const connection = createPrusaLink({ getConfig: () => CONFIG, log: silent });
  t.after(() => connection.stop());
  connection.start();
  assert.equal((await nextRaw(connection)).print.subtask_name, 'first');
  const before = connection.live().last_msg_at;
  id = 2;
  const print = (await nextRaw(connection, before)).print;
  assert.notEqual(print.subtask_name, 'first');
});

test('PrusaLink: the details of the next job do not name the job the status still reports', async (t) => {
  stub(t, (path) => {
    if (path === '/api/v1/job') return { id: 2, file: { display_name: 'second.gcode' } }; // the next print began after the status
    return { printer: { state: 'PRINTING' }, job: { id: 1, progress: 99, time_printing: 3600 } };
  });
  const connection = createPrusaLink({ getConfig: () => CONFIG, log: silent });
  t.after(() => connection.stop());
  connection.start();
  const print = (await nextRaw(connection)).print;
  assert.notEqual(print.subtask_name, 'second', `job ${print.task_id}`);
});
