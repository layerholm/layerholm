// german-all: allow legacy names (this test sends the old German query fields and status words of the invoice, reminder and receipt archive routes on purpose)
// Billing answers carry the new names (invoice status words, count, customers, revenue, flat_fee, suggestion, reason, customer_kind, type). The old query
// fields ('stufe', 'jahr', 'kunde') and old words ('offen', 'bezahlt', 'eigen', 'hand') that only our own browser sent are no longer translated.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir } from './helpers.mjs';

const server = await startServer();
const call = client(server.H);
/**
 * Call that must succeed (otherwise an exception with status and message).
 * @param {string} method
 * @param {string} route
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
const must = async (method, route, body) => {
  const r = await call(method, route, body);
  if (r.status >= 400) throw new Error(`${method} ${route}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
};
/** Field names of an object (none for a missing value). @param {any} value @returns {string[]} */
const keys = (value) => Object.keys(value || {});
try {
  await must('POST', 'auth/setup', { name: 'test', password: crypto.randomBytes(9).toString('hex') });
  const settings = await must('GET', 'settings');
  const features = { ...((settings.ui || {}).features || {}), invoicing: true, customers: true, dunning: true, receipt_archive: true };
  const ui = { ...(settings.ui || {}), features };
  await must('PUT', 'settings', { ui, quote_vat_pct: 19, biz_name: 'Sample 3D', biz_owner: 'Max Sample', biz_street: 'Workshop Road 1', biz_zip: '12345',
    biz_city: 'Sampletown', biz_taxno: '12/345/67890', biz_email: 'invoice@example.org', biz_phone: '01234 5678', biz_pay_days: 14 });
  const customer = await must('POST', 'customers', { name: 'Alias Customer', street: 'Road 2', zip: '54321', city: 'Northtown', email: 'alias@example.org' });
  const other = await must('POST', 'customers', { name: 'Other Customer', street: 'Road 3', zip: '54321', city: 'Northtown', email: 'other@example.org' });
  const project = await must('POST', 'projects', { name: 'Shelf labels' });
  await must('PUT', `projects/${project.id}`, { name: 'Shelf labels', customer_id: customer.id, price_agreed: 119 });
  const invoice = await must('POST', `invoices/project/${project.id}`, { service_date: '2026-11-20' });
  const year = new Date().getFullYear();

  // ---- invoice status words in answers ----
  const shown = await must('GET', `invoices/${invoice.id}`);
  ok(shown.state.status === 'open', `invoice state word is open (${shown.state.status})`);
  const book = await must('GET', `invoices/ledger?year=${year}`);
  const bookOk = book.list.length === 1 && book.list[0].status === 'open' && book.counts.open === 1 && !('offen' in book.counts);
  ok(bookOk, `ledger: status open, counts.open (${JSON.stringify(book.counts)})`);
  const openCount = await must('GET', 'invoices/open');
  ok(openCount.count === 1 && !('anzahl' in openCount), `invoices/open answers count (${JSON.stringify(openCount)})`);

  // ---- old status words and query fields are no longer translated ----
  /** Number of ledger rows for a query. @param {string} query @returns {Promise<number>} */
  const rows = async (query) => (await must('GET', `invoices/ledger?${query}`)).list.length;
  ok(await rows('status=open') === 1 && await rows('status=offen') === 0, 'ledger filter: open hits, the old word filters everything out');
  ok(await rows('status=paid') === 0, 'ledger filter: nothing paid yet');
  ok(await rows(`customer=${customer.id}`) === 1 && await rows(`customer=${other.id}`) === 0, 'ledger: the customer filter works');
  ok(await rows(`kunde=${other.id}`) === 1, 'ledger: the old field kunde is ignored');
  const byNew = await must('GET', `invoices/selection?customer=${customer.id}`);
  const byOld = await must('GET', `invoices/selection?kunde=${other.id}`);
  ok(byNew.projects.length === 1 && byOld.projects.length === 1, 'selection: customer works, the old kunde is ignored');
  const searched = await must('GET', `invoices/selection?q=${encodeURIComponent('alias')}`);
  ok(searched.customers.length === 1 && searched.customers[0].id === customer.id && !('kunden' in searched), 'selection answers customers (not kunden)');

  // ---- reminders: answer fields and old query fields ----
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db.prepare("UPDATE invoices SET due_date = date('now', '-20 days') WHERE id = ?").run(invoice.id);
  db.close();
  const due = await must('GET', 'invoices/reminder-list');
  const item = due.items.find((x) => x.id === invoice.id);
  const rule = item && item.fee_rules[1];
  const itemOk = item && item.customer_kind === 'private' && !('kundenart' in item) && rule.max === 5 && typeof rule.suggestion === 'number';
  const shownRules = JSON.stringify(item && item.fee_rules);
  ok(itemOk && typeof rule.reason === 'string' && !('vorschlag' in rule) && !('grund' in rule), `reminder list: customer_kind and suggestion/reason (${shownRules})`);
  ok(typeof due.config.flat_fee === 'number' && !('pauschale' in due.config), `reminder settings carry flat_fee (${JSON.stringify(due.config)})`);
  await must('POST', `invoices/${invoice.id}/reminder`, {});
  /** Number of reminders for a query. @param {string} query @returns {Promise<number>} */
  const reminders = async (query) => (await must('GET', `invoices/reminders?${query}`)).length;
  const first = (await must('GET', 'invoices/reminders'))[0];
  ok(first.status === 'open', `reminder state word is open (${first.status})`);
  ok(await reminders('level=1') === 1 && await reminders('level=2') === 0 && await reminders('stufe=2') === 1, 'reminder filter: level works, stufe is ignored');
  const yearHits = [await reminders(`year=${year}`), await reminders('year=2001'), await reminders('jahr=2001')];
  ok(yearHits.join() === '1,0,1', 'reminder filter: year works, jahr is ignored');
  const wordHits = [await reminders('status=open'), await reminders('status=offen'), await reminders('status=done')];
  ok(wordHits.join() === '1,0,0', 'reminder filter: state words, the old one finds nothing');

  // ---- payment: status words paid and old 'bezahlt' in the filters ----
  await must('POST', `invoices/${invoice.id}/payment`, { amount: 119, date: `${year}-01-01` });
  ok((await must('GET', `invoices/${invoice.id}`)).state.status === 'paid', 'paid invoice has the state word paid');
  const paidHits = [await rows('status=paid'), await rows('status=bezahlt'), await rows('status=open')];
  ok(paidHits.join() === '1,0,0', 'ledger filter after payment: paid finds it, the old word does not');
  ok(await reminders('status=paid') === 1 && await reminders('status=open') === 0, 'reminder filter after payment');

  // ---- customer sums ----
  const customers = await must('GET', 'sales/customers');
  const mine = customers.find((c) => c.id === customer.id);
  ok(mine.revenue === 119 && mine.open === 0 && !('umsatz' in mine) && !('offen' in mine), `customer overview: revenue and open (${mine.revenue}/${mine.open})`);

  // ---- receipt archive: only the new words are accepted ----
  const target = tempDir('lh-alias-archive-');
  const newPlans = { receipts: { mode: 'weekly', time: '02:30', day: 1 }, customers: { mode: 'daily', time: '03:30', day: 0, keep: 2 } };
  const again = await must('PUT', 'receipt-archive', { destination: 'own', target, ...newPlans });
  ok(again.destination === 'own' && again.receipts.mode === 'weekly' && again.customers.mode === 'daily', 'receipt archive: new words accepted');
  const oldMode = await call('PUT', 'receipt-archive', { destination: 'own', target, receipts: { mode: 'hand', time: '02:30', day: 0 }, customers: again.customers });
  ok(oldMode.status === 400, `an old mode word is rejected, not guessed (${oldMode.status})`);
  fs.rmSync(target, { recursive: true, force: true });

  // ---- purchase receipts: device type ----
  const db2 = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db2.prepare("UPDATE printers SET model = 'Alias Model' WHERE id = 1").run();
  db2.close();
  const devices = await must('GET', 'purchase-receipts');
  const device = (devices.items || []).find((d) => d.kind === 'printer' && d.id === 1);
  ok(device && device.type === 'Alias Model' && !('typ' in device), `purchase receipts: device carries type (${JSON.stringify(keys(device))})`);
} finally {
  await server.stop();
}
