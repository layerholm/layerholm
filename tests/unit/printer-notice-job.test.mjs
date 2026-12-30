// A printer message belongs to the print of the printer that sent it (tester report: messages of the P1S stood under "Dieser Druck"
// of the H2D and were missing at the P1S). Entries an older version put into the wrong print are not shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, PRINTER, running, settle } from './reported-job.helpers.mjs';

/** A print of printer 1 runs. @returns {Promise<{ a: ReturnType<typeof app>, orders: any }>} */
async function printing() {
  const a = app(), report = a.start();
  report(await PRINTER.bambu({ ...running, id: 11, name: 'Halter' }));
  await settle();
  return { a, orders: report.orders };
}
/** Titles in the timeline of the only job. @param {ReturnType<typeof app>} a @param {any} orders @returns {string[]} */
const titles = (a, orders) => orders.jobEvents(a.jobs()[0].id).map((e) => e.title);

for (const key of ['hms:2:0701_2300_0003_0001', 'quiet:2:2026-12-29:23', 'pause:2:1']) {
  test(`${key.split(':')[0]} message of another printer: not in the print of this one`, async () => {
    const { a, orders } = await printing();
    orders.eventFromNotify('hms', key, { title: 'Meldung vom anderen' });
    assert.ok(!titles(a, orders).includes('Meldung vom anderen'));
  });
}

test('a message of the printer itself stands in its print', async () => {
  const { a, orders } = await printing();
  orders.eventFromNotify('hms', 'hms:1:0701_2300_0003_0001', { title: 'Meldung' });
  assert.ok(titles(a, orders).includes('Meldung'));
});

test('an alarm stands in the running print, a dryer or detector message does not', async () => {
  const { a, orders } = await printing();
  orders.eventFromNotify('safety', 'dryer:off:1', { title: 'Trockner' });
  orders.eventFromNotify('safety', 'smoke:outage:1', { title: 'Melder ausgefallen' });
  orders.eventFromNotify('safety', 'smoke:alarm:1', { title: 'Alarm' });
  orders.eventFromNotify('safety', 'smoke:1', { title: 'Abschalten fehlgeschlagen' });
  assert.deepEqual(titles(a, orders).filter((t) => /Trockner|Melder|Alarm|Abschalten/.test(t)), ['Alarm', 'Abschalten fehlgeschlagen']);
});

test('an alarm does not stand in a print that is over', async () => {
  const { a, orders } = await printing();
  a.db.prepare("UPDATE printer_jobs SET ended_at = ?").run(new Date().toISOString());
  orders.eventFromNotify('safety', 'smoke:alarm:2', { title: 'Alarm' });
  assert.ok(!titles(a, orders).includes('Alarm'));
});

test('stored entries that name another printer are not shown; own and unnamed ones stay', async () => {
  const { a, orders } = await printing();
  a.db.prepare('DELETE FROM printers').run();
  a.db.prepare("INSERT INTO printers (id, name) VALUES (1, 'H2D'), (2, 'P1S')").run();
  const job = a.jobs()[0].id;
  for (const title of ['⚠ Drucker meldet · P1S', '⏸ Druck pausiert: Teil · P1S', '⚠ Drucker meldet · H2D', '⚠ Drucker meldet', '⚠ Halter · P1S']) {
    a.db.prepare("INSERT INTO job_events (job_id, ts, kind, title) VALUES (?, '2026-12-29T10:00:00Z', 'warn', ?)").run(job, title);
  }
  assert.deepEqual(titles(a, orders).filter((t) => t.startsWith('⚠') || t.startsWith('⏸')), ['⚠ Drucker meldet · H2D', '⚠ Drucker meldet', '⚠ Halter · P1S']);
});
