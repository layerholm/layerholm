// What time and the printer itself change while a printer waits for its turn (lib/printing/batch-start.js, bed-watch.js): the heating ends
// or takes too long, a confirmation gets older than two hours, something runs on the printer or it loses the connection. Fake Moonraker
// printers on 127.0.0.1, no real printer. The changes made in the app: batch-start-changes-test.mjs.
// Run: node tests/batch-start-guard-test.mjs
import { ok, waitUntil } from './helpers.mjs';
import { rowOf } from './batch-start-calls.mjs';
import { startGuardWorld, starts } from './batch-start-guard.mjs';
import { printOnce, statePolls } from './fake-moonraker.mjs';

const { A, B, pA, pB, call, jump, body, ready, heldBack, outcome, refusedAfter, stop } = await startGuardWorld();

try {
  // ---- heat warning: wait, then start ----
  let before = await heldBack('heat');
  A.target = 0;
  jump(2);
  let row = await outcome();
  ok(row.state === 'started' && starts(B) === before + 1, `heat over: B starts (${row.state}: ${row.note})`);
  ok(await printOnce(B, 'complete', async () => false), 'B printed');

  // ---- heat warning: give up after half an hour ----
  before = await heldBack('give up');
  jump(31);
  row = await outcome();
  ok(row.state === 'refused' && /Zu lange gewartet/.test(row.note) && starts(B) === before, `gives up (${row.note})`);

  // ---- the confirmation is older than two hours ----
  before = await heldBack('two hours');
  jump(121);
  row = await outcome();
  ok(row.state === 'stopped' && /älter als zwei Stunden/.test(row.note) && starts(B) === before, `old confirmation (${row.state}: ${row.note})`);

  // ---- something ran on the printer, or it was gone ----
  const ran = /Auf dem Drucker lief inzwischen ein anderer Druck\. Prüfe das Druckbett/;
  await refusedAfter('print at the device', async () => { ok(await printOnce(B, 'complete', async () => false), 'short print on B'); await statePolls(B); }, ran);
  await refusedAfter('printer was off', async () => {
    B.srv.closeAllConnections();
    await new Promise((r) => { B.srv.close(r); });
    ok(await waitUntil(async () => (await call('GET', `printer/live?id=${pB.id}`)).body.status !== 'connected', 30000, 300), 'B is gone');
    await new Promise((r) => { B.srv.listen(B.port, '127.0.0.1', () => r(undefined)); });
    ok(await waitUntil(async () => (await call('GET', `printer/live?id=${pB.id}`)).body.status === 'connected', 60000, 300), 'B is back');
  }, /Der Drucker war inzwischen nicht verbunden\. Prüfe das Druckbett/);

  // ---- the same between opening the window and confirming: said at once ----
  const v = await ready();
  ok(await printOnce(B, 'complete', async () => false), 'a print on B while the window is open');
  await statePolls(B);
  before = starts(B);
  const answer = (await call('POST', 'queue/batch', { ...body(v), gap_s: 3600 })).body;
  ok(rowOf(answer.run, pB).state === 'refused' && ran.test(rowOf(answer.run, pB).note), `refused with the confirmation (${JSON.stringify(answer.run.rows)})`);
  ok(rowOf(answer.run, pA).state === 'waiting', 'the other one goes on');
  A.target = 0;
  await outcome();
  ok(starts(B) === before, 'nothing reached B');
} finally {
  await stop();
}
console.log('batch-start-guard: passed');
