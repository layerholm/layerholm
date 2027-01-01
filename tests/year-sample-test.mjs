// Audit run 19 (p19f 3): the annual list says when it holds sample data – from expenses, purchases and the payments of an invoice of a sample
// project; without such rows it says nothing.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const S = await startServer(), call = client(S.H);
const TODAY = localDay(), YEAR = Number(TODAY.slice(0, 4)); // the app's day: between midnight and 1 or 2 o'clock the UTC day is the one before
/** The annual list as text. @returns {Promise<string>} */
const list = async () => String((await call('GET', `sales/year.csv?year=${YEAR}`)).text);
/** The note about sample data in the list. */
const NOTE = /Diese Liste enthält Beispieldaten/;
/** Mark a row as the sample data does. @param {string} table @param {number} id */
function mark(table, id) {
  const file = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  file.exec('CREATE TABLE IF NOT EXISTS demo_rows (tbl TEXT NOT NULL, rid INTEGER NOT NULL, PRIMARY KEY (tbl, rid))');
  file.prepare('INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES (?, ?)').run(table, id);
  file.close();
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { board: true, customers: true, invoicing: true, yearly_list: true });
  const own = (await call('POST', 'expenses', { date: TODAY, category: 'Sonstiges', description: 'Klebeband', price: 4 })).body;
  const first = await list();
  ok(first.includes('Klebeband') && !NOTE.test(first), 'own rows only: no note');
  const sample = (await call('POST', 'expenses', { date: TODAY, category: 'Sonstiges', description: 'Muster', price: 5 })).body;
  mark('expenses', sample.id);
  ok(NOTE.test(await list()), 'a sample expense: the list says so');
  await call('DELETE', `expenses/${sample.id}`);
  ok(!NOTE.test(await list()), `without it: no note (${own.id})`);
  await call('PUT', 'settings', { biz_name: 'Muster 3D', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '12/345/67890', biz_small: '1' });
  const project = (await call('POST', 'projects', { name: 'Schild', price_agreed: 20 })).body;
  const customer = (await call('POST', 'customers', { name: 'K', street: 'Weg 2', zip: '54321', city: 'Ort' })).body;
  await call('PUT', `projects/${project.id}`, { customer_id: customer.id, price_agreed: 20 });
  mark('projects', project.id);
  const invoice = (await call('POST', `invoices/project/${project.id}`, { service_date: TODAY })).body;
  const paid = await call('POST', `invoices/${invoice.id}/payment`, { amount: invoice.total, date: TODAY, method: 'bar' });
  const text = await list();
  ok(paid.status < 300 && NOTE.test(text),`a payment for an invoice of a sample project: the list says so (${paid.status})`);
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
