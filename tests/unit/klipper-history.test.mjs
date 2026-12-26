// A print ends while the app is off: the app asks Moonraker's history. One entry with the same file and start counts,
// anything else stays open: not counted as succeeded, and the app asks (lib/printing/past-job.js, lib/db/open-print.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPast } from '../../layerholm/lib/printing/past-job.js';
import { openOutcomeSql } from '../../layerholm/lib/db/open-print.js';
import { booked, PRINTER, running, quiet, settle } from './reported-job.helpers.mjs';

const STARTED = '2026-12-20T10:00:00.000Z', START_S = Date.parse(STARTED) / 1000;
const job = { name: 'Bracket', started_at: STARTED };
/** A history entry: cancelled after 900 of 3000 mm, started 30 s after the job. */
const entry = (over) => ({ filename: 'sub/Bracket.gcode', start_time: START_S + 30, status: 'cancelled', filament_used: 900, metadata: { filament_total: 3000 }, ...over });

test('the entry of the same file and start: result and used share', () => {
  assert.deepEqual(matchPast([entry({})], job), { state: 'FAILED', percent: 30 });
  assert.deepEqual(matchPast([entry({ status: 'completed' })], job), { state: 'FINISH', percent: 100 });
  assert.deepEqual(matchPast([entry({ metadata: {} })], job), { state: 'FAILED', percent: null });
});

test('another file, another start, a second fitting entry, a lost link: nothing is taken', () => {
  for (const entries of [[], [entry({ filename: 'Hook.gcode' })], [entry({ start_time: START_S - 3600 })], [entry({}), entry({ status: 'completed' })],
    [entry({ status: 'klippy_disconnect' })], [entry({ status: 'in_progress' })]]) assert.equal(matchPast(entries, job), null);
});

/** Booked while printing, the app off for an hour, then the printer is idle; the history answers with entries(job). */
async function restarted(entries) {
  const a = await booked('moonraker', { ...running, name: 'Bracket' });
  a.age(1);
  const start = Date.parse(a.jobs()[0].started_at) / 1000;
  const report = a.start(1, undefined, { history: async () => entries(start) });
  const idle = await PRINTER.moonraker({ ...running, state: 'IDLE', percent: 0, name: 'Bracket' });
  quiet(report, idle);
  await settle();
  return a;
}

/** Prints that count as succeeded (the query of the list and the year review). @param {any} a */
const succeeded = (a) => a.db.prepare(`SELECT COUNT(*) AS n FROM prints p WHERE p.success = 1 AND NOT ${openOutcomeSql('p')}`).get().n;

test('cancelled while the app was off: cancelled at the share the history names, nothing is claimed as succeeded unseen', async () => {
  const a = await restarted((start) => [entry({ start_time: start })]);
  assert.deepEqual(a.jobs().map((j) => [j.state, j.percent]), [['FAILED', 30]]);
  assert.equal(a.prints()[0].review, 1);
});

test('finished while the app was off: the history says so, the print counts', async () => {
  const a = await restarted((start) => [entry({ start_time: start, status: 'completed' })]);
  assert.deepEqual(a.jobs().map((j) => [j.state, j.percent]), [['FINISH', 100]]);
  assert.equal(succeeded(a), 1);
});

for (const [name, entries] of [['no fitting entry', () => [entry({ start_time: 1 })]], ['no history', () => { throw new Error('404'); }]]) {
  test(`${name}: not seen, asked about, and not counted as succeeded until rated`, async () => {
    const a = await restarted(entries);
    assert.deepEqual(a.jobs().map((j) => j.state), ['UNKNOWN']);
    assert.equal(a.prints()[0].review, 1);
    assert.equal(succeeded(a), 0);
    a.db.exec('UPDATE prints SET review = 0');
    assert.equal(succeeded(a), 1);
  });
}
