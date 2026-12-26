// A job that ended too early and runs again (the printer still showed the print before): open again and renamed in one step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { app, settle, PRINTER } from './reported-job.helpers.mjs';

const first = { state: 'RUNNING', percent: 30, printed: 600, id: 7, name: 'Halter' };

test('reopening a job: a process that ends before the new name is stored leaves the job as it was', async () => {
  const a = app(), report = a.start();
  report(await PRINTER.bambu({ ...first, state: 'FINISH', percent: 100 }));
  await settle();
  assert.ok(a.jobs()[0].ended_at, 'the printer still shows the print before, under the new number');
  a.db.exec("CREATE TRIGGER cut BEFORE UPDATE OF name ON printer_jobs BEGIN SELECT RAISE(ABORT, 'process ends here'); END");
  const again = await PRINTER.bambu({ ...first, percent: 2, printed: 60, name: 'Vase' });
  assert.throws(() => report(again), /process ends here/);
  assert.ok(a.jobs()[0].ended_at, 'still ended: the next report reopens and renames it');
});
