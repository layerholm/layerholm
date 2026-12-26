// A pause message waits for its reason and the camera image. If the next print has begun by then, the message still belongs to the paused one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, PRINTER, running, settle } from './reported-job.helpers.mjs';

const MINUTE_MS = 60 * 1000;

for (const nextRuns of [false, true]) {
  test(`pause message ${nextRuns ? 'after the next print began' : 'during the paused print'}: in the timeline of the paused print`, async () => {
    const a = app(), report = a.start();
    report(await PRINTER.bambu({ ...running, id: 11, name: 'Halter' }));
    await settle();
    a.db.prepare('UPDATE printer_jobs SET started_at = ?').run(new Date(Date.now() - 10 * MINUTE_MS).toISOString());
    const pausedAt = Date.now() - MINUTE_MS;
    if (nextRuns) {
      report(await PRINTER.bambu({ ...running, id: 11, name: 'Halter', state: 'FAILED' }));
      report(await PRINTER.bambu({ ...running, id: 12, name: 'Deckel', percent: 0, printed: 0 }));
      await settle();
    }
    report.orders.eventFromNotify('hms', `pause:1:${pausedAt}`, { title: 'Druck pausiert' });
    const where = a.db.prepare("SELECT j.name FROM job_events e JOIN printer_jobs j ON j.id = e.job_id WHERE e.key LIKE 'n:hms:pause:%'").all();
    assert.deepEqual(where.map((row) => row.name), ['Halter']);
    assert.equal(a.jobs().length, nextRuns ? 2 : 1);
  });
}
