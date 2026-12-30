// A pause message waits up to 20 s for an error code. It names what the printer showed when it paused, and without a code it is not
// sent any more once the print goes on or is over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrinterReports } from '../../layerholm/lib/printers/printer-messages.js';
import { waitUntil } from '../helpers.mjs';

/** The message evaluation of one printer whose live state the test sets. @returns {any} */
function world() {
  /** Stands in for the parts that play no part here. */
  const none = () => {};
  const sent = [], states = new Map(), live = { print: { state: 'RUNNING', percent: 10, layer: 2, total_layers: 9, file: 'Halter.gcode' } };
  const deps = { getRow: () => null, notify: (type, key, msg) => sent.push(msg), clearNotify: none, notifyConfig: () => ({ cool_c: 40 }),
    ACTIVE: new Set(['RUNNING', 'PAUSE']), bambuLive: () => live, summarize: () => ({}), mainPrinterId: () => 1, prTag: () => '',
    pauseReasonPolls: 3, pauseReasonPollMs: 5 };
  const shared = { printerState: (pid) => states.get(pid) || states.set(pid, { lastSum: 0, hmsSeen: new Set(), idleSince: 0 }).get(pid),
    resetIdle: none, localDay: () => '2026-12-25', snapshotEnabled: () => false, featOn: () => false, photo: async () => null };
  const reports = createPrinterReports(deps, shared, { hmsInfo: () => ({ text: 'Spule leer', known: true }), amsSync: none, amsSerialSync: none, rfidSync: none,
    amsOccupancySync: none });
  /** The printer reports this state. @param {string} state @param {object} [more] */
  const report = (state, more = {}) => {
    Object.assign(live.print, { state }, more);
    reports.onReport({ print: { gcode_state: state, stg_cur: more.stage ?? 0, print_error: more.error ?? 0 } }, 1);
  };
  return { sent, report, reports, live };
}
/** The wait for the reason is over by then. @returns {Promise<void>} */
const waited = () => new Promise((resolve) => setTimeout(resolve, 100)); // fixed: checks that nothing is sent after the polls of 5 ms

test('the pause message names progress, layer and stage of the moment of the pause', async () => {
  const a = world();
  a.report('RUNNING');
  a.report('PAUSE', { percent: 40, layer: 4, stage: 16 });
  a.report('PAUSE', { percent: 100, layer: 9, stage: 0 });
  await waitUntil(() => a.sent.length === 1);
  assert.match(a.sent[0].text, /Bei 40 %, Schicht 4\/9\.\n⚠ Von Hand pausiert/);
});

for (const after of ['RUNNING', 'FINISH']) {
  test(`without an error code: nothing is sent once the print is ${after}`, async () => {
    const a = world();
    a.report('RUNNING');
    a.report('PAUSE', { percent: 99, stage: 16 });
    a.report(after, { percent: 100, stage: 0 });
    await waited();
    assert.equal(a.sent.length, 0);
    a.report('PAUSE', { percent: 50, stage: 16 }); // nothing was sent, so the next pause is not held back
    await waitUntil(() => a.sent.length === 1);
  });
}

test('what the printer does not say is left out: no "(Phase ?)" and no "/?" behind the layer', async () => {
  const a = world();
  a.reports.onReport({ print: { gcode_state: 'RUNNING' } }, 1);
  Object.assign(a.live.print, { state: 'PAUSE', percent: 40, layer: 4, total_layers: null });
  a.reports.onReport({ print: { gcode_state: 'PAUSE' } }, 1);
  await waitUntil(() => a.sent.length === 1);
  assert.match(a.sent[0].text, /Bei 40 %, Schicht 4\.\nDer Drucker hat keinen Grund mitgeschickt\. /);
  assert.doesNotMatch(a.sent[0].text, /\?|Phase/);
});
