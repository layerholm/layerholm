// Printer lock (feature printer_lock): a locked printer is never offered by the queue and never gets a file, the reason and the
// name of the person show in the printer list and the queue, roles, feature off, old backup without the columns.
import path from 'node:path';
import crypto from 'node:crypto';
import { dropColumns } from './legacy/drop-columns.mjs';
import { loginTestAccounts } from './roles-fixture.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { startTwoPrinterApp, waitQueueFit, queueTestFile } from './fake-moonraker.mjs';

const PW = crypto.randomBytes(9).toString('hex');
const { A, B, s, call, pA, pB } = await startTwoPrinterApp(PW);
const fakes = [A, B];
try {
  const up = await queueTestFile(call, 0.4);
  let fit = await waitQueueFit(call, 2);
  const item = up.ids[0];
  ok(fit[0].printers.every((p) => p.locked === null), 'before the lock no printer is locked');
  ok(fit[0].best && fit[0].best.id === pA.id, 'before the lock the queue recommends printer A');
  ok(fit[0].plan.length === 1 && fit[0].plan[0].printer_id === pA.id, 'before the lock the schedule puts the print on printer A');

  // roles: view-only may not lock, workshop may
  await loginTestAccounts(call, PW);
  ok((await call('POST', 'printer/lock', { id: pA.id, reason: 'x' }, 'v')).status === 403, 'view-only: lock refused (403)');
  ok((await call('GET', 'printer/list', undefined, 'v')).status === 200, 'view-only may read the list');
  ok((await call('POST', 'printer/lock', { id: pA.id, reason: '   ' }, 'w')).status === 400, 'empty reason refused (400)');
  ok((await call('POST', 'printer/lock', { id: pA.id, reason: 'x'.repeat(121) }, 'w')).status === 400, 'reason over 120 characters refused (400)');
  ok((await call('POST', 'printer/lock', { id: 99999, reason: 'gone' }, 'w')).status === 404, 'unknown printer: 404');
  const locked = await call('POST', 'printer/lock', { id: pA.id, reason: 'Düse verstopft' }, 'w');
  ok(locked.status === 200 && locked.body.reason === 'Düse verstopft' && locked.body.by === 'workshopper', `workshop locks, name is stored (${JSON.stringify(locked.body)})`);

  // shown in the list, queue and nowhere offered
  const list = (await call('GET', 'printer/list')).body;
  const la = list.find((p) => p.id === pA.id), lb = list.find((p) => p.id === pB.id);
  ok(la.locked && la.locked.reason === 'Düse verstopft' && la.locked.by === 'workshopper' && lb.locked === null, 'printer list shows reason and name');
  fit = (await call('GET', 'queue/fit')).body[0];
  const fa = fit.printers.find((p) => p.id === pA.id);
  ok(fa.fits === false && fa.locked && fa.locked.by === 'workshopper' && fit.best && fit.best.id === pB.id, 'queue: locked printer does not fit and is not recommended');
  ok(fit.plan.length === 1 && fit.plan[0].printer_id === pB.id, 'queue: the schedule uses printer B, not the locked one');
  const refused = await call('POST', `planned/${item}/send`, { printer_id: pA.id, start: false });
  const text = String(refused.body.error);
  ok(refused.status === 409 && /gesperrt: Düse verstopft \(von workshopper\)/.test(text) && A.got.length === 0, `send to the locked printer refused (${refused.status} ${text})`);
  const fine = await call('POST', `planned/${item}/send`, { printer_id: pB.id, start: false });
  ok(fine.status === 200 && B.got.length === 1, 'the other printer still receives the file');
  // the lock of one printer does not hit the other, API keys cannot lock
  ok((await call('GET', 'printers')).body.find((p) => p.id === pB.id).lock_reason == null, 'other printer has no lock in the table');

  // change the reason, unlock
  ok((await call('POST', 'printer/lock', { id: pA.id, reason: 'Wartung' }, 'a')).body.by === 'chef', 'reason can be changed, the name follows');
  ok((await call('DELETE', `printer/lock?id=${pA.id}`, undefined, 'v')).status === 403, 'view-only cannot unlock');
  ok((await call('DELETE', `printer/lock?id=${pA.id}`, undefined, 'w')).status === 200, 'workshop unlocks');
  ok((await call('GET', 'printer/list')).body.find((p) => p.id === pA.id).locked === null, 'unlocked');
  ok((await call('POST', `planned/${item}/send`, { printer_id: pA.id, start: false })).status === 200 && A.got.length === 1, 'after unlock the file goes through');

  // feature off: no lock is shown, the route answers 403, an old lock does not block
  await call('POST', 'printer/lock', { id: pA.id, reason: 'stays' });
  await setFeatures(call, { printer_lock: false });
  ok((await call('POST', 'printer/lock', { id: pB.id, reason: 'x' })).status === 403, 'feature off: lock route 403');
  ok((await call('GET', 'printer/list')).body.every((p) => p.locked === null), 'feature off: list shows no lock');
  ok((await call('POST', `planned/${item}/send`, { printer_id: pA.id, start: false })).status === 200, 'feature off: a stored lock does not block');
  await setFeatures(call, { printer_lock: true });
  ok((await call('POST', `planned/${item}/send`, { printer_id: pA.id, start: false })).status === 409, 'feature on again: the stored lock counts again');

  // old backup without the columns: start adds them again, lock works
  await s.stop();
  dropColumns(path.join(s.data, 'layerholm.db'), 'printers', ['lock_reason', 'locked_by', 'locked_at']);
  const again = await startServer({ data: s.data, keepData: false });
  try {
    const c2 = client(again.H);
    await c2('POST', 'auth/login', { name: 'chef', password: PW });
    const list2 = (await c2('GET', 'printer/list')).body;
    ok(list2.length === 3 && list2.every((p) => p.locked === null), 'old database without the columns starts, no printer is locked');
    ok((await c2('POST', 'printer/lock', { id: pA.id, reason: 'again' })).status === 200, 'lock works after the columns came back');
  } finally { await again.stop(); }
  ok(!/TypeError|ReferenceError|SyntaxError/.test(s.log()), 'no program errors in the log');
} catch (e) { ok(false, `${e.stack}`); }
finally {
  fakes.forEach((f) => f.srv.close());
  if (process.exitCode) console.log(s.log().slice(-2500));
  await s.stop();
  process.exit(process.exitCode || 0);
}
