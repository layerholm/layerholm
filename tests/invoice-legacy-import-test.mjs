// Upgrade from a state that kept the invoice only in the project: each becomes a document with number, amount and due date, a project marked
// as paid gets its payment once, a second start changes nothing, and the numbers count as issued.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client } from './helpers.mjs';

let app = await startServer({ keepData: true });
let call = client(app.H);
/** Run on the stopped or running database. @param {(db: DatabaseSync) => any} fn */
const db = (fn) => { const d = new DatabaseSync(path.join(app.data, 'layerholm.db')); try { return fn(d); } finally { d.close(); } };
/** Invoices and payments as short text. */
const book = () => db((d) => ({
  invoices: d.prepare('SELECT no, type, project_id, total, date, due_date FROM invoices ORDER BY id').all().map((r) => Object.values(r).join('|')),
  payments: d.prepare('SELECT p.amount, p.date, p.method, i.no FROM payments p JOIN invoices i ON i.id = p.invoice_id ORDER BY p.id').all().map((r) => Object.values(r).join('|')),
}));

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'Test-Passwort-1' });
  const ids = [];
  for (const name of ['Paid One', 'Open One', 'ohne Rechnung', 'bezahlt ohne Preis']) ids.push((await call('POST', 'projects', { name })).body.id);
  const [paid, open, plain, free] = ids;
  await app.stop();
  db((d) => {
    d.exec('DROP TABLE payments; DROP TABLE invoices');
    const set = d.prepare('UPDATE projects SET invoice_no = ?, invoice_date = ?, price_agreed = ?, paid = ?, invoice_data = ? WHERE id = ?');
    set.run('R-2025-001', '2025-03-04', 119, 1, JSON.stringify({ due_date: '2025-03-18' }), paid);
    set.run('R-2025-002', '2025-04-05', 50.5, 0, null, open);
    set.run('R-2025-003', '2025-05-06', null, 1, null, free);
    d.exec('UPDATE projects SET paid_at = NULL'); // a database of that age knows no "paid on" (the trigger of the new one just set it)
  });
  app = await app.restartServer();
  call = client(app.H);
  const after = book();
  ok(after.invoices.join() === [`R-2025-001|invoice|${paid}|119|2025-03-04|2025-03-18`, `R-2025-002|invoice|${open}|50.5|2025-04-05|`,
    `R-2025-003|invoice|${free}|0|2025-05-06|`].join(), `documents taken over (${after.invoices.join(' / ')})`);
  ok(after.payments.join() === '119|2025-03-04|Sonstiges|R-2025-001', `only the paid project with a price gets a payment (${after.payments.join(' / ')})`);
  ok(db((d) => d.prepare('SELECT COUNT(*) AS n FROM projects WHERE id = ? AND invoice_no IS NULL').get(plain).n) === 1, 'the project without invoice is untouched');
  ok(db((d) => d.prepare("SELECT COUNT(*) AS n FROM invoice_numbers_issued WHERE no LIKE 'R-2025-00%'").get().n) === 3, 'the numbers count as issued');

  app = await app.restartServer();
  const again = book();
  ok(JSON.stringify(again) === JSON.stringify(after), 'a second start changes nothing');
} catch (e) {
  ok(false, `stopped: ${e.stack}`);
} finally {
  await app.stop();
  const fs = await import('node:fs');
  fs.rmSync(app.data, { recursive: true, force: true });
}
