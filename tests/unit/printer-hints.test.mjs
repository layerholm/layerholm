// Due maintenance on a printer (tile and before a start): the calculation of lib/core/maintenance.js, switchable, blocks nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';

test('tile, dashboard and notes before a start name the due tasks; switched off they do not', async () => {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
    await setFeatures(call, { queue: true, maintenance: true, overview: true });
    const printer = await call('POST', 'printers', { name: 'Eins' });
    const added = await call('POST', 'planned/upload?name=a.gcode', '; estimated printing time (normal mode) = 1h\nG28\n', 'a', 'application/octet-stream');
    /** Notes before a start on this printer. */
    const notes = () => call('GET', `planned/${added.ids[0]}/notes?printer_id=${printer.id}`);
    /** Tile of this printer. */
    const tile =async () => (await call('GET', 'printer/list')).find((/** @type {{ id: number }} */ p) => p.id === printer.id);
    const task = await call('POST', 'maintenance', { printer_id: printer.id, title: 'Riemen prüfen', every_days: 90 });
    assert.deepEqual((await tile()).overdue, [], 'a new task is not due');
    assert.deepEqual((await notes()).overdue, []);
    await call('POST', `maintenance/${task.id}/done`, { date: '2020-01-01' });
    assert.deepEqual((await tile()).overdue, ['Riemen prüfen']);
    assert.deepEqual((await notes()).overdue, ['Riemen prüfen']);
    assert.deepEqual((await call('GET', 'glance')).tiles.printers.items.find((/** @type {{ id: number }} */ p) => p.id === printer.id).overdue, ['Riemen prüfen']);
    await setFeatures(call, { maintenance_hint: false });
    assert.deepEqual([(await tile()).overdue, (await notes()).overdue], [[], []]);
    await setFeatures(call, { maintenance_hint: true, maintenance: false });
    assert.deepEqual([(await tile()).overdue, (await notes()).overdue], [[], []], 'maintenance itself off: no hint either');
  } finally { await S.stop(); }
});
