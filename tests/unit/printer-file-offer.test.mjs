// "Datei holen" is offered only where the printer hands out the print file (files in lib/printers/printer-types.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, settle, PRINTER, running } from './reported-job.helpers.mjs';

/** The open job of a printer of this type, its file not fetched. @param {string} iface @param {string} state @returns {Promise<any>} */
async function openJob(iface, state) {
  const world = app();
  /** The printer has no file. */
  const fetchFile = async () => { throw new Error('no file'); };
  const report = world.start(1, undefined, { fetchFile, config: { iface, serial: 'S1' } });
  report(await PRINTER.moonraker({ ...running, id: 7 }));
  if (state === 'FINISH') report(await PRINTER.moonraker({ ...running, id: 7, state, percent: 100 }));
  await settle();
  return report.orders.listJobs()[0];
}

test('the button follows the printer type and whether the print still runs', async () => {
  const offers = { moonraker: [true, true], octoprint: [true, true], bambu: [true, true], prusalink: [true, false],
    creality: [false, false], raise3d: [false, false], elegoo: [false, false], flashforge: [false, false] };
  for (const [iface, want] of Object.entries(offers)) {
    const got = [(await openJob(iface, 'RUNNING')).can_fetch, (await openJob(iface, 'FINISH')).can_fetch];
    assert.deepEqual(got, want, iface);
  }
});
