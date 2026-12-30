// The printer had the wrong spool active: it reports spool 2, the print is booked on spool 1. The booking asks and, if the person
// says so, spool 2 gets the grams back. Real interface, capture and usage log over one database file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strayUseOf } from '../../layerholm/lib/printing/prints-capture.js';
import { startApp } from './spoolman-job-use.helpers.mjs';

/** The job's booking on spool 1, optionally taking reports back. @param {ReturnType<typeof startApp>} app @param {number[]} [back] */
const book = (app, back) => app.core().savePrint({ name: 'Vase', job_id: 1, items: [{ spool_id: 1, grams: 300 }], ...(back ? { return_reported: back } : {}) });
/** What the preview offers to take back. @param {ReturnType<typeof startApp>} app */
const offered = (app) => strayUseOf(app.core(), { job_id: 1, items: [{ spool_id: 1, grams: 300 }] }).map((r) => [r.spool_id, r.grams]);
/** Grams the usage log counts for spool 2. @param {ReturnType<typeof startApp>} app */
const counted = (app) => -Number(app.db().prepare('SELECT COALESCE(SUM(delta_g), 0) AS g FROM usage_log WHERE spool_id = 2').get().g) || 0;

test('a report on a spool the print does not name is offered and returned on request', async () => {
  const app = startApp();
  await app.report(120, 2);
  await app.report(180, 2);
  assert.deepEqual(offered(app), [[2, 300]]);
  book(app, [2]);
  assert.deepEqual([app.remaining(1), app.remaining(2), counted(app)], [700, 1000, 0]);
  app.close();
});

test('without that answer the report stays as it is', async () => {
  const app = startApp();
  await app.report(300, 2);
  book(app);
  assert.deepEqual([app.remaining(1), app.remaining(2), counted(app)], [700, 700, 300]);
  app.close();
});

test('nothing is offered for the spool of the print or for one weighed since', async () => {
  const app = startApp();
  await app.report(50, 1);
  assert.deepEqual(offered(app), []);
  await app.report(100, 2);
  app.core().logUsage(2, '2026-12-26', -50, 850, 'scale');
  assert.deepEqual(offered(app), []);
  book(app, [2]);
  assert.equal(app.remaining(2), 900, 'a weighed spool is not touched');
  app.close();
});
