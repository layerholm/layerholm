// At the start of a print a printer can still report the finished state of the print before, under the new job number. The tester saw a
// note that only the end came, followed by a note that it runs again, though the print simply ran. The timeline says that it started.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, PRINTER, running, settle } from './reported-job.helpers.mjs';

/** Titles in the timeline of the only job. @param {any} orders @param {ReturnType<typeof app>} a @returns {string[]} */
const titles = (orders, a) => orders.jobEvents(a.jobs()[0].id).map((e) => e.title);
/** An app that has heard the idle printer. @returns {Promise<{ a: ReturnType<typeof app>, report: any }>} */
async function listening() {
  const a = app(), report = a.start();
  report(await PRINTER.bambu({ ...running, state: 'IDLE', id: null, percent: 0 }));
  return { a, report };
}

test('a leftover "done" at the start: the timeline shows the start only', async () => {
  const { a, report } = await listening();
  report(await PRINTER.bambu({ ...running, id: 11, state: 'FINISH', percent: 100 }));
  report(await PRINTER.bambu({ ...running, id: 11, percent: 1, printed: 20 }));
  await settle();
  assert.deepEqual(titles(report.orders, a), ['🖨 Druck gestartet']);
});

test('only the end was reported and nothing follows: the note says what it means', async () => {
  const { a, report } = await listening();
  report(await PRINTER.bambu({ ...running, id: 11, state: 'FINISH', percent: 100 }));
  await settle();
  const [note] = report.orders.jobEvents(a.jobs()[0].id);
  assert.match(`${note.title}: ${note.text}`, /^Nur das Ende gemeldet: Der Drucker meldete das Ende, ohne/);
});

test('entries an older version stored this way are shown as the start', async () => {
  const { a, report } = await listening();
  report(await PRINTER.bambu({ ...running, id: 11 }));
  await settle();
  const job = a.jobs()[0].id;
  a.db.prepare('DELETE FROM job_events').run();
  for (const [kind, title] of [['unwatched', 'Nur das Ende gemeldet'], ['start', '🖨 Druck läuft wieder']]) {
    a.db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, '2026-12-29T16:49:00Z', ?, ?)").run(job, kind, title);
  }
  assert.deepEqual(titles(report.orders, a), ['🖨 Druck gestartet']);
});
