// A print the app only ever saw as failed: a progress of 100 % is the leftover of the print before. Neither the job nor the
// form of the app may take it for the full weight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { app, PRINTER } from './reported-job.helpers.mjs';
import { source, iconHtml } from './browser-source.mjs';

test('a job first seen as failed with 100 % has no progress', async () => {
  const world = app(), arrive = world.start();
  arrive(await PRINTER.bambu({ state: 'FAILED', percent: 100, printed: 0, id: 7, name: 'part' }));
  assert.deepEqual(world.jobs().map((j) => [j.state, j.percent]), [['FAILED', null]]);
  assert.equal(world.prints().length, 0);
});

test('the form proposes no filament for a failed job without a progress', () => {
  const ctx = vm.createContext({ iconHtml, today: () => '2026-12-24', localIsoDate: () => '2026-12-24', printerPlatesForPrinter: () => [], pfEmptyItem: () => ({}) });
  vm.runInContext(source('print-form.js'), ctx);
  const src = { job: { state: 'FAILED', percent: null, name: 'part', started_at: '2026-12-24T10:00:00Z' }, plate: { duration_s: 1800, filaments: [{ used_g: 5.34 }],
    hotend_ids: [] } };
  const made = vm.runInContext('pfCreateContext', ctx)('new', src, { spools: [], hotends: [], plates: [], projects: [] });
  assert.deepEqual([made.pf.result, made.pf.items[0].grams], ['failed', '']);
});

test('the button in the message books nothing for a failed job without a progress', async () => {
  const world = app(), arrive = world.start();
  arrive(await PRINTER.bambu({ state: 'FAILED', percent: 100, printed: 0, id: 7, name: 'part' }));
  assert.match(world.booking.bookJob(world.jobs()[0].id, 'failed'), /Wie weit der Druck kam, weiß die App nicht/);
  assert.equal(world.prints().length, 0);
});

test('the form names no progress the app does not know', () => {
  const ctx = vm.createContext({ iconHtml, localIsoDate: () => '2026-12-24', fmtDate: () => '24.12.2026', pagesTimeHhmm: () => '10:00', esc: String });
  vm.runInContext(source('print-form.js'), ctx);
  const html = vm.runInContext('pfJobInfoHtml', ctx)({ job: { state: 'FAILED', percent: null, started_at: '2026-12-24T10:00:00Z' }, p: {}, failedAt: 0 });
  assert.ok(!html.includes('0 %') && !html.includes('anteilig'), html);
  assert.match(html, /abgebrochen, trag die Gramm selbst ein/);
});
