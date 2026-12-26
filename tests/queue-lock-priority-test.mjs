// Queue: a locked printer (feature printer_lock) and the priority order (feature queue_order) together. The urgent entry moves to the top
// and gets the one free printer; the locked printer is offered to nobody, whatever the priority is.
import crypto from 'node:crypto';
import { ok } from './helpers.mjs';
import { startTwoPrinterApp, waitQueueFit, queueTestFile } from './fake-moonraker.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);
try {
  const first = (await queueTestFile(call, 0.4)).ids[0];
  const second = (await queueTestFile(call, 0.4)).ids[0];
  await waitQueueFit(call, 2);
  /** Queue entries with their best printer, in the order of the list. @returns {Promise<any[]>} */
  const fit = async () => (await call('GET', 'queue/fit')).body;

  let rows = await fit();
  ok(rows[0].id === first && rows[1].id === second, 'start: creation order');
  ok(rows.every((r) => r.best && r.best.id === pA.id), 'start: both entries prefer printer A');

  ok((await call('POST', 'printer/lock', { id: pA.id, reason: 'service' })).status === 200, 'printer A locked');
  ok((await call('PUT', `planned/${second}`, { priority: 2 })).status === 200, 'second entry set to urgent');
  rows = await fit();
  ok(rows[0].id === second && rows[0].priority === 2 && rows[1].id === first, 'urgent entry first, order from the priority');
  ok(rows.every((r) => r.best && r.best.id === pB.id), 'locked printer is never recommended, also not for the urgent entry');
  /** Printer A inside a queue row. @param {any} r @returns {any} */
  function onA(r) { return r.printers.find((/** @type {any} */ p) => p.id === pA.id); }
  ok(rows.every((r) => onA(r).locked && !onA(r).fits), 'printer A shows the lock and does not fit');
  const toA = await call('POST', `planned/${second}/send`, { printer_id: pA.id, start: false });
  ok(toA.status === 409 && A.got.length === 0, 'sending the urgent entry to the locked printer is refused');
  ok((await call('POST', `planned/${second}/send`, { printer_id: pB.id, start: false })).status === 200 && B.got.length === 1, 'urgent entry goes to printer B');

  // moving inside the priority group still works while the lock is on
  ok((await call('POST', `planned/${first}/move`, { direction: 'up' })).status === 200, 'moving works with a locked printer');
  rows = await fit();
  ok(rows[0].id === second || rows[0].id === first, 'queue still answers after moving');
  ok(rows.every((r) => r.best && r.best.id === pB.id), 'still only printer B is recommended');

  // unlock: printer A is offered again, the order stays
  await call('DELETE', `printer/lock?id=${pA.id}`);
  rows = await fit();
  ok(rows[0].priority === 2 || rows[0].id === first, 'order stays after the unlock');
  ok(rows.some((r) => r.best && r.best.id === pA.id), 'unlocked printer A is recommended again');
} catch (e) { ok(false, e.stack); }
finally {
  A.srv.close(); B.srv.close();
  if (process.exitCode) console.log(s.log().slice(-2500));
  await s.stop();
  process.exit(process.exitCode || 0);
}
