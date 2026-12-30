// Maintenance with costs stands in every list of expenses: cost overview, cost CSV and annual list. Before, only the costs per printer had it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setFeatures } from '../helpers.mjs';

let server, call, printer;
before(async () => {
  server = await startServer();
  call = client(server.H);
  await call('POST', 'auth/setup', { name: 'boss', password: 'Test-pass-4711x' });
  await setFeatures(call, { maintenance: true, costs: true, yearly_list: true });
  printer = (await call('POST', 'printers', { name: 'H2C' })).body.id;
  for (const [title, date, cost] of [['Riemen gespannt', '2026-03-04', '12,34'], ['Gereinigt', '2026-03-05', ''], ['Lager getauscht', '2025-11-02', '56,78']]) {
    const task = await call('POST', 'maintenance', { printer_id: printer, title, every_days: 30 });
    assert.ok(task.status < 300, JSON.stringify(task.body));
    const done = await call('POST', `maintenance/${task.body.id}/done`, { date, cost, note: 'Notiz' });
    assert.ok(done.status < 300, JSON.stringify(done.body));
  }
});
after(() => server.stop());

/** Text of a download. @param {string} route @returns {Promise<string>} */
const text = async (route) => String((await call('GET', route)).text);

test('cost overview: maintenance with costs, and none without', async () => {
  const rows = (await call('GET', 'costs')).body.filter((/** @type {any} */ r) => r.kind === 'maint');
  assert.deepEqual(rows.map((/** @type {any} */ r) => [r.date, r.category, r.description, r.amount, r.printer_id]),
    [['2026-03-04', 'Wartung', 'Riemen gespannt', 12.34, printer], ['2025-11-02', 'Wartung', 'Lager getauscht', 56.78, printer]]);
});

test('cost CSV names date, category, title and amount', async () => {
  const csv = await text('export/costs.csv');
  assert.match(csv, /2026-03-04;Wartung;Riemen gespannt;;12,34/);
  assert.doesNotMatch(csv, /Gereinigt/);
});

test('annual list counts it as an expense of its year', async () => {
  const list = await text('sales/year.csv?year=2026');
  const line = list.split(/\r?\n/).find((l) => l.includes('Riemen gespannt'));
  assert.match(String(line), /Ausgabe;Wartung;Riemen gespannt;-12,34/);
  assert.doesNotMatch(list, /Lager getauscht|Gereinigt/);
  assert.match(await text('sales/year.csv?year=2025'), /Lager getauscht;-56,78/);
});

test('costs per printer still count it once', async () => {
  const row = (await call('GET', 'insights')).body.by_printer.printers.find((/** @type {any} */ p) => p.id === printer);
  assert.equal(row.extras, 69.12);
});
