// A printer a person creates or saves is in the lists, whatever its name. Only the record "Drucker" older versions made by themselves stays out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, printersAsBefore } from '../helpers.mjs';

/** A server without a printer and its signed-in client. */
async function start() {
  const S = await startServer({ keepData: true, noPrinter: true }), call = client(S.H);
  await call('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
  /** Names of the printers lists show. */
  const shown = async () => (await call('GET', 'printer/list')).body.filter((/** @type {any} */ p) => !p.empty).map((/** @type {any} */ p) => p.name);
  return { S, call, shown };
}
test('a new printer called "Drucker" is listed', async () => {
  const { S, call, shown } = await start();
  try {
    await call('POST', 'printers', { name: 'Drucker' });
    assert.deepEqual(await shown(), ['Drucker']);
  } finally { await S.stop(); }
});

test('the old record stays out until it is saved, by either way of saving', async () => {
  const { S, call, shown } = await start();
  try {
    const { id } = (await call('POST', 'printers', { name: 'Drucker' })).body;
    for (const [path, body] of /** @type {[string, object][]} */ ([[`printers/${id}`, { name: 'Drucker' }], ['printer/config', { id, iface: 'bambu' }]])) {
      await printersAsBefore(S.data);
      assert.deepEqual(await shown(), [], 'as an older version left it');
      assert.ok((await call('PUT', path, body)).status < 300);
      assert.deepEqual(await shown(), ['Drucker'], path);
    }
  } finally { await S.stop(); }
});

test('a printer an older version knew a price, note or date of is listed', async () => {
  const { S, call, shown } = await start();
  try {
    const { id } = (await call('POST', 'printers', { name: 'Drucker' })).body;
    for (const [set, back] of /** @type {[object, object][]} */ ([[{ price: 400 }, { price: 0 }], [{ notes: 'Keller' }, { notes: '' }],
      [{ purchase_date: '2026-05-01' }, { purchase_date: '' }], [{ lifetime_hours: 8000 }, { lifetime_hours: 5000 }], [{ power_w: 300 }, { power_w: 150 }]])) {
      await call('PUT', `printers/${id}`, set);
      await printersAsBefore(S.data);
      assert.deepEqual(await shown(), ['Drucker'], JSON.stringify(set));
      await call('PUT', `printers/${id}`, back);
      await printersAsBefore(S.data);
      assert.deepEqual(await shown(), [], JSON.stringify(back));
    }
  } finally { await S.stop(); }
});

test('saving the connection without any printer counts as added', async () => {
  const { S, call, shown } = await start();
  try {
    assert.ok((await call('PUT', 'printer/config', { iface: 'bambu' })).status < 300);
    assert.deepEqual(await shown(), ['Drucker']);
  } finally { await S.stop(); }
});

test('an imported printer counts as added', async () => {
  const { S, call, shown } = await start();
  try {
    const file = (await call('POST', 'import/file?name=p.csv&kind=printers', 'Name\nDrucker\n', 'a', 'text/csv')).body;
    const done = await call('POST', 'import/run', { token: file.token, mapping: file.mapping });
    assert.ok(done.status < 300, done.text);
    assert.deepEqual(await shown(), ['Drucker']);
  } finally { await S.stop(); }
});
