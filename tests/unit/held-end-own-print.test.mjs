// After a print the last end stays until the next one. If the app saw print A run and only the end of print B (A's successor),
// the held end must carry B's job number, not A's: otherwise the app creates a second job for B.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPoller } from '../../layerholm/lib/printers/adapters/common.js';

/** The reports a connection gives for these states, one per poll. */
async function reports(t, states) {
  const got = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let round = 0;
  const poller = createPoller({ iface: 'moonraker', getConfig: () => ({ enabled: true }), configured: () => true,
    poll: async () => ({ ...states[Math.min(round++, states.length - 1)] }), onReport: (raw) => got.push(raw.print) });
  t.after(() => poller.stop());
  poller.start();
  for (let i = 0; i < states.length; i += 1) {
    for (let k = 0; k < 20; k += 1) await new Promise((done) => setImmediate(done));
    t.mock.timers.tick(60000);
  }
  return got;
}

for (const [name, id, started] of [['with its own number', 'k2', 2000], ['without a number', null, null]]) {
  test(`the end of another print ${name} does not keep the number of the print seen before`, async (t) => {
    const got = await reports(t, [{ state: 'RUNNING', file: 'a.gcode', job_id: 'k1', started_s: 1000, percent: 10 },
      { state: 'FINISH', file: 'b.gcode', job_id: id, started_s: started, percent: 100 }, { state: 'IDLE', file: '' }]);
    const held = got[2];
    assert.deepEqual([held.gcode_state, held.subtask_name], ['FINISH', 'b']);
    assert.equal(held.task_id, id ?? undefined);
    assert.equal(held.gcode_start_time, started === null ? undefined : String(started));
  });
}

test('the held end of the print seen running keeps its number', async (t) => {
  const got = await reports(t, [{ state: 'RUNNING', file: 'a.gcode', job_id: 'k1', started_s: 1000, percent: 99 }, { state: 'FINISH', file: 'a.gcode', percent: 100 },
    { state: 'IDLE', file: '' }]);
  assert.deepEqual([got[2].gcode_state, got[2].task_id], ['FINISH', 'k1']);
});
