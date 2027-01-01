// „Erledigt“ on a maintenance task: a day still to come is refused (it would silence the reminder), and the date field ends today.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { source } from './browser-source.mjs';

let server, call, task;
/** The task as the page gets it. @returns {Promise<any>} */
const listed = async () => (await call('GET', 'maintenance')).body.flatMap((/** @type {any} */ x) => x.tasks).find((/** @type {any} */ t) => t.id === task);
before(async () => {
  server = await startServer();
  call = client(server.H);
  await call('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
  await setFeatures(call, { maintenance: true });
  const printer = (await call('POST', 'printers', { name: 'H2C' })).body.id;
  task = (await call('POST', 'maintenance', { printer_id: printer, title: 'Riemen gespannt', every_days: 30 })).body.id;
});
after(() => server.stop());

test('a day after today is refused with a German sentence, today and earlier are taken', async () => {
  const today = (await listed()).today;
  const next = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
  const refused = await call('POST', `maintenance/${task}/done`, { date: next });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /liegt in der Zukunft/);
  assert.equal((await listed()).done_id, null, 'nothing was entered');
  assert.equal((await call('POST', `maintenance/${task}/done`, { date: today })).status, 200);
  assert.equal((await call('POST', `maintenance/${task}/done`, { date: '2025-01-02' })).status, 200);
});

test('the date field ends at today of the app', () => {
  // source guard: the date field is drawn from this value only, without it the browser would take tomorrow
  assert.match(source('maintenance.js'), /type="date" name="date" value="\$\{t\.today\}"\$\{dateAttrs\(t\.today\)\}/);
});
