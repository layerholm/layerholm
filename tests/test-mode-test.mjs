// Test mode for selling: a whole play-through (customer, quote, invoices, partial payment, cancellation, credit note, three reminders),
// then going live. Checked: nothing of the test counts as real, existing customers and orders end up as before, mail never reaches the
// customer, the first real invoice and customer get the first regular numbers, and the locks hold against direct API calls.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { APP_URL, ok, startServer, client, tempDir, fontsMissing } from './helpers.mjs';
import { ADDRESS as address, mustCall, setUpSeller } from './test-mode-setup.mjs';
import { localDay } from './local-day.mjs';

// ---- fake SMTP server ----
const mails = [];
/** One command or data line. @param {net.Socket} sock @param {any} st state @param {string} line @returns {void} */
function smtpLine(sock, st, line) {
  if (st.inData) {
    if (line === '.') { st.inData = false; mails.push(st.cur); st.cur = { to: [], data: '' }; sock.write('250 OK\r\n'); } else st.cur.data += `${line}\r\n`;
    return;
  }
  const u = line.toUpperCase();
  if (u.startsWith('EHLO')) sock.write('250 fake\r\n');
  else if (u.startsWith('RCPT TO')) { st.cur.to.push(line); sock.write('250 OK\r\n'); }
  else if (u === 'DATA') { st.inData = true; sock.write('354 go\r\n'); }
  else if (u === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
  else sock.write('250 OK\r\n');
}
const smtp = net.createServer((sock) => {
  let buf = '';
  const st = { inData: false, cur: { to: [], data: '' } };
  sock.write('220 fake\r\n');
  sock.on('error', () => {});
  sock.on('data', (d) => {
    buf += d.toString('latin1');
    for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) { const line = buf.slice(0, i); buf = buf.slice(i + 2); smtpLine(sock, st, line); }
  });
});
await new Promise(/** Listening. */ (r) => smtp.listen(0, '127.0.0.1', () => r(undefined)));

const s = await startServer();
const call = client(s.H);
const password = crypto.randomBytes(9).toString('hex');
const YEAR = String(new Date().getFullYear());
const must = mustCall(call);
/** Read the server's database. */
function sql(query, ...args) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  try { return db.prepare(query).all(...args); } finally { db.close(); }
}
/** Write into the server's database. */
function exec(query) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try { db.exec(query); } finally { db.close(); }
}
/** What must be the same after going live as before the test. */
const snapshot = () => JSON.stringify([
  sql('SELECT id, name, customer_no, email, is_test FROM customers ORDER BY id'),
  sql('SELECT id, name, customer_id, stage, closed, price_agreed, paid, paid_at, invoice_no, invoice_date FROM projects ORDER BY id'),
  sql("SELECT key, value FROM settings WHERE key LIKE 'invoice_seq%' OR key = 'customer_seq' ORDER BY key"),
]);
/** All test documents and the snapshot. */
const everything = () => JSON.stringify([snapshot(), sql('SELECT id, no, is_test FROM invoices'), sql('SELECT id FROM payments'), sql('SELECT id FROM dunnings')]);

try {
  await setUpSeller(must, password);
  await must('PUT', 'mail/config', { host: '127.0.0.1', port: smtp.address().port, secure: 'none', from: 'werkstatt@example.org' });
  await must('POST', 'users', { name: 'shop', password, role: 'workshop' });
  await must('POST', 'auth/login', { name: 'shop', password }, 'w');

  // ---- before the test: a real customer and orders ----
  const real = await must('POST', 'customers', { name: 'Bestand GmbH', email: 'kunde@example.com', ...address });
  /** A new order with these fields; returns its id. */
  const project = async (name, fields) => {
    const p = await must('POST', 'projects', { name });
    await must('PUT', `projects/${p.id}`, { name, ...fields });
    return p.id;
  };
  const p1 = await project('Halter', { customer_id: real.id, price_agreed: 119 });
  const p2 = await project('Schild', { customer_id: real.id, price_agreed: 50, paid: true, stage: 'delivered' });
  const p3 = await project('Figur', { price_agreed: 80, quote_for: 'Laufkundschaft' });
  const p4 = await project('Vase', { price_agreed: 30 });
  const before = snapshot();
  const yearBefore = (await call('GET', `sales/year.csv?year=${YEAR}`)).text;

  // ---- locks ----
  let state = await must('GET', 'invoices/test-mode');
  ok(!state.on && state.allowed && state.recipient === 'ich@example.org', 'test mode off and allowed before the first invoice');
  ok((await call('POST', 'invoices/test-mode', { action: 'start' }, 'w')).status === 403, 'non-admin cannot switch the test on');
  const key = (await must('POST', 'interface/keys', { name: 'k', rights: 'write' })).key;
  const viaKey = await fetch(`${s.B}invoices/test-mode`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'start' }) });
  ok(viaKey.status === 403, `API key cannot switch the test on (${viaKey.status})`);
  await call('PUT', 'settings', { invoice_test: true });
  ok((await must('GET', 'invoices/test-mode')).on === false, 'the settings route cannot switch the test on');

  // ---- play through ----
  state = await must('POST', 'invoices/test-mode', { action: 'start' });
  ok(state.on === true, 'admin switches the test on');
  ok((await call('POST', 'invoices/test-mode', { action: 'finish', confirm: true }, 'w')).status === 403, 'non-admin cannot go live');
  ok((await call('POST', 'invoices/test-mode', { action: 'finish' })).status === 400, 'going live needs the confirmation');
  const tc = await must('POST', 'customers', { name: 'Probekunde', email: 'probe@example.com', ...address });
  ok(tc.customer_no === 'TEST-K0001', `test customer number ${tc.customer_no}`);
  const quote = await must('POST', `invoices/quote/${p1}`, {});
  ok(quote.test === true, 'quote carries the test mark');
  const inv1 = await must('POST', `invoices/project/${p1}`, {});
  ok(inv1.no === `TEST-${YEAR}-001` && inv1.test === true, `invoice ${inv1.no} with test mark`);
  const file = await call('GET', `invoices/${inv1.id}/xml`);
  ok(/TEST, keine gültige Rechnung/.test(file.text) && /TEST_/.test(file.headers.get('content-disposition')), 'XRechnung says TEST, file name starts with TEST_');
  if (!(await fontsMissing('test PDF'))) {
    const pdf = await call('GET', `invoices/${inv1.id}/pdf?zugferd=1`);
    ok(pdf.status === 200 && /TEST_/.test(pdf.headers.get('content-disposition')), 'ZUGFeRD PDF of a test invoice is named TEST_');
  }
  await must('POST', `invoices/${inv1.id}/payment`, { amount: 50 });
  const credit = await must('POST', `invoices/${inv1.id}/credit-note`, { amount: 9, reason: 'Kratzer' });
  ok(credit.no === `TEST-${YEAR}-002`, `credit note ${credit.no}`);
  for (const level of [1, 2, 3]) await must('POST', `invoices/${inv1.id}/reminder`, { level });
  ok((await must('GET', `invoices/reminders/${inv1.id}`)).length === 3, 'three reminders for a test invoice that is not yet due');
  const list = await must('GET', 'invoices/reminder-list');
  ok(list.items.some((i) => i.id === inv1.id && i.test), 'reminder page lists the test invoice as test');
  await must('POST', `invoices/project/${p3}`, {});
  const inv2 = (await must('GET', `invoices/project/${p2}`)).length ? null : await must('POST', `invoices/project/${p2}`, {});
  await must('POST', `invoices/${inv2.id}/cancel`, { reason: 'Probe' });
  // a person ticks "paid" after the test cancellation: that stays
  await must('PUT', `projects/${p2}`, { name: 'Schild', paid: true });
  await must('PUT', `projects/${p4}`, { name: 'Vase', customer_id: tc.id });
  const inv3 = await must('POST', `invoices/project/${p4}`, {});
  await must('POST', `invoices/${inv3.id}/payment`, { amount: 30 });

  // ---- nothing of the test counts as real ----
  ok(sql("SELECT COUNT(*) AS n FROM invoice_numbers_issued")[0].n === 0 && !sql("SELECT 1 FROM settings WHERE key LIKE 'invoice_seq%'").length,
    'real number range untouched');
  const year = (await call('GET', `sales/year.csv?year=${YEAR}`)).text;
  /** Income total of a yearly list. */
  const sum = (csv) => /Summe Einnahmen;([^;]*)/.exec(csv.replace(/"/g, ''))[1];
  ok(sum(year) === sum(yearBefore) && !/TEST-/.test(year) && /Testmodus/.test(year), `yearly list without test income (${sum(year)})`);
  const report = await must('GET', `comfort/report?month=${localDay().slice(0, 7)}`);
  // only the order p2 (50 €, ticked "paid" before the test) is real money; no invoice of the test counts
  ok(report.data.income.v === 50 && report.data.income.n === 0, 'monthly report without test income');
  const csv = await call('GET', 'invoices/ledger.csv');
  ok(csv.text.split('\n').filter((l) => /TEST-/.test(l)).every((l) => /keine gültige Rechnung/.test(l)) && /TEST_/.test(csv.headers.get('content-disposition')),
    'ledger download marks every test row and the file name');
  const info = await call('GET', `sales/customers?id=${real.id}`);
  ok(info.status === 200, 'customer page still works');
  const disclosure = await call('GET', `sales/gdpr/${real.id}`);
  ok(disclosure.status === 200 && !/TEST-/.test(disclosure.text), 'data disclosure of a real customer without test documents');

  // ---- mail ----
  /** Send a receipt mail to the customer address. */
  const send = (who, extra) => call('POST', 'mail/receipt', { invoice_id: inv1.id, to: 'kunde@example.com', subject: `Rechnung ${inv1.no}`, text: 'Hallo',
    html: '<html><body>Beleg</body></html>', format: 'pdf', ...extra }, who);
  if (!(await fontsMissing('test mail'))) {
    for (const who of ['a', 'w']) {
      const n = mails.length, r = await send(who, {});
      ok(r.status === 200 && r.body.to === 'ich@example.org' && mails.length === n + 1 && /ich@example\.org/.test(mails[n].to.join()) && !/kunde@/.test(mails[n].to.join()),
        `test mail goes only to the own address (${who})`);
      ok(/Subject: (TEST|=\?UTF-8\?B\?VEVTV)/.test(mails[n].data), 'subject starts with TEST');
    }
    const n = mails.length;
    const dun = sql('SELECT id FROM dunnings LIMIT 1')[0].id;
    const r = await call('POST', 'mail/receipt', { dunning_id: dun, to: 'kunde@example.com' });
    ok(r.status === 200 && r.body.to === 'ich@example.org' && !/kunde@/.test(mails[n].to.join()), 'reminder mail goes only to the own address');
  }

  // ---- receipt archive: no test documents ----
  const { createInvoice } = await import(`${APP_URL}/lib/billing/invoice.js`);
  const { createReceiptArchive } = await import(`${APP_URL}/lib/billing/receipt-archive.js`);
  const nas = tempDir('lh-nas-');
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  /** Settings as the app reads them. */
  const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(String(r.value))]));
  /** Error with status, as the server throws it. */
  class HttpError extends Error {
    /** @param {number} status HTTP status @param {string} message text */
    constructor(status, message) { super(message); this.status = status; }
  }
  /** Today as the server writes dates. */
  const today = () => localDay();
  /** Nothing to do in this stub. */
  const nothing = async () => ({});
  const invoiceMod = createInvoice({ db, HttpError, send: nothing, readBody: nothing, getSettings, today, transaction: (fn) => fn(), dataDir: s.data });
  const archive = createReceiptArchive({ db, DATA_DIR: s.data, getSettings, notify: nothing, HttpError, featOn: () => true, today,
    offsite: { access: () => ({ target: nas, user: '', pass: '', domain: '' }) }, invoiceMod,
    dunning: { levelTitle: () => 'Mahnung', mailParts: () => ({ attachment: { content: Buffer.from('x') } }) } });
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('receipt_archive', ?)").run(JSON.stringify({ destination: 'nas',
    receipts: { mode: 'daily', time: '00:00', day: 0 }, customers: { mode: 'daily', time: '00:00', day: 0, keep: 3 } }));
  await archive.tick(new Date());
  db.prepare("DELETE FROM settings WHERE key = 'receipt_archive'").run();
  db.close();
  const stored = fs.readdirSync(nas, { recursive: true }).map(String).filter((n) => fs.statSync(path.join(nas, n)).isFile());
  const content = stored.map((n) => fs.readFileSync(path.join(nas, n), 'utf8')).join('\n');
  ok(stored.length >= 3 && !stored.some((n) => /TEST/.test(n)), `archive holds no test receipts (${stored.length} files of the customer data)`);
  ok(/Bestand GmbH/.test(content) && !/Probekunde|TEST-/.test(content), 'customer data in the archive without test customers and numbers');

  // ---- going live: failure in between changes nothing ----
  const full = everything();
  const backups = path.join(s.data, 'backups');
  fs.renameSync(backups, `${backups}.aside`);
  fs.writeFileSync(backups, 'not a folder');
  const noBackup = await call('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  ok(noBackup.status === 409 && /nichts gelöscht/.test(noBackup.body.error) && everything() === full, `without backup nothing happens (${noBackup.status})`);
  fs.rmSync(backups);
  fs.renameSync(`${backups}.aside`, backups);
  exec("CREATE TRIGGER stop_midway BEFORE DELETE ON customers BEGIN SELECT RAISE(ABORT, 'midway'); END");
  const broken = await call('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  ok(broken.status >= 400 && everything() === full && (await must('GET', 'invoices/test-mode')).on, `abort in the middle leaves everything as it was (${broken.status})`);
  exec('DROP TRIGGER stop_midway');

  // ---- go live ----
  state = await must('GET', 'invoices/test-mode');
  ok(state.counts.invoices === 4 && state.counts.corrections === 2 && state.counts.dunnings === 3 && state.counts.customers === 1 && state.counts.payments >= 3,
    `counts before going live: ${JSON.stringify(state.counts)}`);
  const n0 = fs.readdirSync(backups).filter((n) => n.endsWith('.db')).length;
  const done = await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  ok(!done.on && done.deleted.invoices === 4 && done.deleted.customers === 1, 'going live reports what was deleted');
  ok(fs.readdirSync(backups).filter((n) => n.endsWith('.db')).length > n0, 'a backup was saved first');
  ok(['invoices', 'payments', 'dunnings', 'invoice_numbers_issued', 'test_project_state'].every((t) => sql(`SELECT COUNT(*) AS n FROM ${t}`)[0].n === 0),
    'all test documents, payments and reminders are gone');
  const after = JSON.parse(snapshot()), was = JSON.parse(before);
  ok(JSON.stringify(after[0]) === JSON.stringify(was[0]) && JSON.stringify(after[2]) === JSON.stringify(was[2]), 'existing customers and counters as before');
  /** Row with this id. */
  const byId = (rows, id) => rows.find((r) => r.id === id);
  for (const [id, name] of [[p1, 'invoiced, partly paid'], [p3, 'invoiced'], [p4, 'test customer put on it']]) {
    ok(JSON.stringify(byId(after[1], id)) === JSON.stringify(byId(was[1], id)), `order ${name}: as before (${JSON.stringify(byId(after[1], id))})`);
  }
  ok(byId(after[1], p2).paid === 1 && !byId(after[1], p2).invoice_no, 'order where a person ticked "paid" keeps that');
  ok(!sql("SELECT 1 FROM trash WHERE data LIKE '%TEST-%'").length && !sql("SELECT 1 FROM settings WHERE key LIKE 'test\\_%' ESCAPE '\\' OR key = 'invoice_test'").length,
    'no test traces in trash and settings');

  // ---- first real documents ----
  const c2 = await must('POST', 'customers', { name: 'Erster echter', ...address });
  ok(c2.customer_no === 'K0002', `next regular customer number ${c2.customer_no}`);
  const first = await must('POST', `invoices/project/${p1}`, {});
  ok(first.no === `${YEAR}-001` && !first.test, `first real invoice ${first.no}`);
  state = await must('GET', 'invoices/test-mode');
  ok(!state.allowed && /echte Rechnung/.test(state.reason), 'no test after the first real invoice');
  ok((await call('POST', 'invoices/test-mode', { action: 'start' })).status === 409, 'direct call cannot switch the test on again');
  await must('POST', `invoices/${first.id}/cancel`, { reason: 'x' });
  ok((await call('POST', 'invoices/test-mode', { action: 'start' })).status === 409, 'also not after cancelling it');
} catch (e) {
  ok(false, `${e.stack || e}`);
} finally {
  smtp.close();
  if (process.exitCode) console.log(s.log().slice(-3000));
  await s.stop();
}
process.exit(process.exitCode || 0);
