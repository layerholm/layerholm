// The shipped build plate gets its printer with the first one; plates without a printer are assigned only while there is one printer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client } from '../helpers.mjs';

test('the first printer gets the shipped plate, the second one does not take it over; with two nothing is guessed', async () => {
  const S = await startServer({ noPrinter: true }), call = client(S.H);
  try {
    await call('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
    /** The printer of every plate. */
    const owners = async () => (await call('GET', 'plates')).body.map((/** @type {any} */ p) => p.printer_id);
    assert.deepEqual(await owners(), [null]);
    const first = (await call('POST', 'printers', { name: 'Eins' })).body.id;
    assert.deepEqual(await owners(), [first]);
    const plate = (await call('GET', 'plates')).body[0];
    await call('PUT', `plates/${plate.id}`, { printer_id: null }); // data of an older version: a plate without a printer
    await call('POST', 'printers', { name: 'Zwei' });
    assert.deepEqual(await owners(), [first], 'added as the second one: it was the only printer before');
    await call('PUT', `plates/${plate.id}`, { printer_id: first });
    await call('POST', 'printers', { name: 'Drei' });
    assert.deepEqual(await owners(), [first]);
  } finally { await S.stop(); }
});
