// german-all: allow legacy names (this test sends the old German query fields and status words of the invoice, reminder and receipt archive routes on purpose)
// names-p5, billing: answers carry the new names (invoice status words, count, customers, revenue, flat_fee, suggestion, reason, customer_kind, type);
// requests still accept the old query fields ('stufe', 'jahr', 'kunde') and the old words ('offen', 'bezahlt', 'eigen', 'hand'). Each old name has a counter-check:
// the same request with an unknown word must NOT behave like the known one, so the test fails when an alias entry or a rename is missing.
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

  // ---- old status words in requests (ledger filter) ----
  /** Number of ledger rows for a query. @param {string} query @returns {Promise<number>} */
  const rows = async (query) => (await must('GET', `invoices/ledger?${query}`)).list.length;
  ok(await rows('status=open') === 1 && await rows('status=offen') === 1, 'ledger filter: new word and old word open give the same hit');
  ok(await rows('status=paid') === 0 && await rows('status=bezahlt') === 0, 'ledger filter: paid and old bezahlt find nothing yet');
  ok(await rows('status=nonsense') === 0, 'counter-check: an unknown word filters everything out (so the old word above was really mapped)');

  // ---- old query field 'kunde' (ledger, selection) ----
  ok(await rows(`customer=${customer.id}`) === 1 && await rows(`kunde=${customer.id}`) === 1, 'ledger: customer and old kunde give the same hit');
  ok(await rows(`customer=${other.id}`) === 0 && await rows(`kunde=${other.id}`) === 0, 'counter-check: another customer id finds nothing, also with the old field');
  const byNew = await must('GET', `invoices/selection?customer=${customer.id}`);
  const byOld = await must('GET', `invoices/selection?kunde=${customer.id}`);
  const byOther = await must('GET', `invoices/selection?kunde=${other.id}`);
  ok(byNew.projects.length === 1 && byOld.projects.length === 1 && byOther.projects.length === 0, 'selection: old kunde is read like customer');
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
  ok(await reminders('level=1') === 1 && await reminders('stufe=1') === 1, 'reminder filter: level and old stufe give the same hit');
  ok(await reminders('level=2') === 0 && await reminders('stufe=2') === 0, 'counter-check: level 2 finds nothing, also with the old field');
  const yearHits = [await reminders(`year=${year}`), await reminders(`jahr=${year}`), await reminders('year=2001'), await reminders('jahr=2001')];
  ok(yearHits.join() === '1,1,0,0', 'reminder filter: year and old jahr');
  const wordHits = [await reminders('status=open'), await reminders('status=offen'), await reminders('status=erledigt'), await reminders('status=done')];
  ok(wordHits.join() === '1,1,0,0', 'reminder filter: old and new state words');

  // ---- payment: status words paid and old 'bezahlt' in the filters ----
  await must('POST', `invoices/${invoice.id}/payment`, { amount: 119, date: `${year}-01-01` });
  ok((await must('GET', `invoices/${invoice.id}`)).state.status === 'paid', 'paid invoice has the state word paid');
  const paidHits = [await rows('status=paid'), await rows('status=bezahlt'), await rows('status=open'), await rows('status=offen')];
  ok(paidHits.join() === '1,1,0,0', 'ledger filter after payment: paid = old bezahlt, open = old offen');
  ok(await reminders('status=paid') === 1 && await reminders('status=bezahlt') === 1 && await reminders('status=open') === 0, 'reminder filter after payment: paid = old bezahlt');

  // ---- customer sums ----
  const customers = await must('GET', 'sales/customers');
  const mine = customers.find((c) => c.id === customer.id);
  ok(mine.revenue === 119 && mine.open === 0 && !('umsatz' in mine) && !('offen' in mine), `customer overview: revenue and open (${mine.revenue}/${mine.open})`);

  // ---- receipt archive: old words in requests, new words in answers ----
  const target = tempDir('lh-alias-archive-');
  const oldPlans = { receipts: { mode: 'hand', time: '02:30', day: 0 }, customers: { mode: 'hand', time: '03:30', day: 0, keep: 2 } };
  const saved = await must('PUT', 'receipt-archive', { destination: 'eigen', target, ...oldPlans });
  const savedOk = saved.destination === 'own' && saved.receipts.mode === 'manual' && saved.customers.mode === 'manual';
  ok(savedOk, `receipt archive: old words accepted, answer in new words (${saved.destination}/${saved.receipts.mode})`);
  const newPlans = { receipts: { mode: 'weekly', time: '02:30', day: 1 }, customers: { mode: 'daily', time: '03:30', day: 0, keep: 2 } };
  const again = await must('PUT', 'receipt-archive', { destination: 'own', target, ...newPlans });
  ok(again.destination === 'own' && again.receipts.mode === 'weekly' && again.customers.mode === 'daily', 'receipt archive: new words accepted');
  const nonsense = { mode: 'nonsense', time: '02:30', day: 0 };
  const bad = await call('PUT', 'receipt-archive', { destination: 'own', target, receipts: nonsense, customers: again.customers });
  ok(bad.status === 400, `counter-check: an unknown mode is still rejected (${bad.status})`);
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
