// What somebody changes in the app while a printer waits for its turn in a batch start (lib/printing/batch-start.js): a new warning, a
// lock, a defect, a right taken away. The waiting printer is then not started. Fake Moonraker printers on 127.0.0.1, no real printer.
// Run: node tests/batch-start-changes-test.mjs
import { ok, client } from './helpers.mjs';
import { startGuardWorld, starts } from './batch-start-guard.mjs';

const { A, B, pB, s, call, password, jump, heldBack, outcome, refusedAfter, stop } = await startGuardWorld();

try {
  // ---- a new warning, a lock, a defect ----
  await refusedAfter('new warning', () => call('POST', 'printer/note', { id: pB.id, text: 'Düse tropft' }), /Neue Warnung: .*Düse tropft/);
  await call('POST', 'printer/note', { id: pB.id, done: true, seen: 'Düse tropft' });
  await refusedAfter('lock', () => call('POST', 'printer/lock', { id: pB.id, reason: 'Riemen lose' }), /Riemen lose|gesperrt/i);
  await call('DELETE', `printer/lock?id=${pB.id}`);
  let repair;
  // the reason names the printer itself: nothing is put in front of it
  await refusedAfter('defect', async () => { repair = (await call('POST', 'repairs', { device_kind: 'printer', device_id: pB.id, title: 'Lüfter' })).body; },
    /^Der Drucker ist als defekt gemeldet$/);
  await call('PUT', `repairs/${repair.id}`, { status: 'ok' });

  // ---- the right to start is taken away during the run ----
  await call('POST', 'users', { name: 'helper', password, role: 'admin' });
  const helper = (await call('GET', 'users')).body.users.find((u) => u.name === 'helper');
  const other = client(s.H);
  await other('POST', 'auth/login', { name: 'helper', password });
  const before = await heldBack('right taken away', other);
  ok((await call('PUT', `users/${helper.id}`, { role: 'view' })).status === 200, 'now "view only"');
  A.target = 0;
  jump(2);
  const row = await outcome();
  ok(row.state === 'stopped' && /helper darf keine Drucke mehr starten/.test(row.note) && starts(B) === before, `stopped (${row.state}: ${row.note})`);
} finally {
  await stop();
}
console.log('batch-start-changes: passed');
