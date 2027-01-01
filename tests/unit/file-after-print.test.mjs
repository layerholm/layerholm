// The print file could not be fetched while the printer was printing (USB stick missing, printer busy): once the print has ended the app
// tries again at once, instead of waiting for the pause or giving up because the attempts of the print are used up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, settle, PRINTER, running } from './reported-job.helpers.mjs';

test('the file is fetched after the print if it failed before', async () => {
  const world = app();
  let asked = 0;
  /** The printer has the file only from the second question on. */
  const fetchFile = async () => { asked += 1; if (asked === 1) throw new Error('no file'); return 'part.gcode.3mf'; };
  const report = world.start(1, undefined, { fetchFile });
  report(await PRINTER.bambu({ ...running, id: 7 }));
  await settle();
  report(await PRINTER.bambu({ ...running, id: 7, percent: 60 }));
  await settle();
  assert.equal(asked, 1, 'no second question within the pause while it prints');
  report(await PRINTER.bambu({ ...running, id: 7, state: 'FINISH', percent: 100 }));
  await settle();
  assert.equal(asked, 2, 'asked again at the end');
  assert.equal(world.jobs()[0].file_name, 'part.gcode.3mf');
});
