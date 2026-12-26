// Invoices stay current on restore, projects come from the backup (audit run 9, F9-01):
//   - Invoice issued AFTER the backup → project still knows it afterwards: price locked, no second invoice,
//     "bezahlt" (paid) follows the (current) payments
//   - Invoice BEFORE the backup, then cancelled → project no longer hangs on the cancelled one: price changeable,
//     new invoice possible
// Control check: without the reconciliation in lib/db/trash.js (invoiceFieldsSync) and the look into the invoice book in
// invoice-issue.js (assertInvoiceable) case 1 and case 2 turn red.
// Secrets (audit run 9, J9-01): every setting whose name looks like a secret (…_pass, …_key, …_token …),
// stays current – deleted stays deleted, changed stays changed (control check: with the old fixed list
// smtp_pass, ai_api_key, receipt_archive_pass, ha_mqtt_pass, fritz_pass came back). Likewise the targets for them (A9b-01: otherwise
// the current AI key would go to the address from the backup). Projects and customers with an invoice also stay current
// (F9b-01, owner decision; control check: without computedBack in lib/db/trash.js the price and address from the backup come back).
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, invoiceSetup, lineRead } from './helpers.mjs';

const s = await startServer();
const call = client(s.H, { strictMode: true });
/** Error text of a request or '' on success. @param {() => Promise<any>} fn @returns {Promise<string>} */
const error = async (fn) => { try { await fn(); return ''; } catch (e) { return String(e.message); } };
const PW = crypto.randomBytes(9).toString('hex');
/** Read one row with its own connection. @param {string} sql @param {...any} a @returns {any} */
const read = (sql, ...a) => lineRead(s.data, sql, ...a);

/**
 * Create a project with customer and price.
 * @param {number} customer customer ID
 * @param {string} name
 * @returns {Promise<any>} project
 */
async function project(customer, name) {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customer, price_agreed: 119 });
  return p;
}
/**
 * Restore the backup and log in again (restoring logs everyone out).
 * @param {string} name backup file
 * @returns {Promise<void>}
 */
async function restore(name) {
  const rs = await call.plain('POST', `backups/${encodeURIComponent(name)}/restore`, {});
  ok(rs.status === 200, `Sicherung ${name} zurückgespielt (${rs.status})`);
  await call('POST', 'auth/login', { name: 'chef', password: PW });
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await invoiceSetup(call);
  const c = await call('POST', 'customers', { name: 'Muster GmbH', street: 'Industriestr. 10', zip: '54321', city: 'Beispielstadt' });
  const a = await project(c.id, 'Halter');
  const b = await project(c.id, 'Deckel');
  const d = await project(c.id, 'Ohne Rechnung');
  const bOld = await call('POST', `invoices/project/${b.id}`, {});
  const SECRET = ['ai_api_key', 'smtp_pass', 'receipt_archive_pass', 'ha_mqtt_pass', 'fritz_pass', 'ha_token', 'offsite_pass'];
  /** Write to the settings with its own connection. @param {(db: DatabaseSync) => void} fn @returns {void} */
  const write = (fn) => { const w = new DatabaseSync(path.join(s.data, 'layerholm.db')); try { fn(w); } finally { w.close(); } };
  write((w) => { for (const k of SECRET) w.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, JSON.stringify(`alt-${k}`)); });
  write((w) => w.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('ai_api_url', JSON.stringify('http://alt.example')));
  const bk = (await call('POST', 'backups', {}))[0].name; // state: a without invoice, b with invoice, old secrets
  write((w) => {
    for (const k of SECRET.slice(1)) w.prepare('DELETE FROM settings WHERE key = ?').run(k);
    w.prepare('UPDATE settings SET value = ? WHERE key = ?').run(JSON.stringify('new'), 'ai_api_key');
    w.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('ai_api_url', JSON.stringify('https://neu.example'));
  });
  // F9b-01: project and customer with an invoice stay current, a project without an invoice comes from the backup
  await call('PUT', `projects/${a.id}`, { name: 'Halter', customer_id: c.id, price_agreed: 150 });
  await call('PUT', `customers/${c.id}`, { name: 'Muster GmbH', street: 'Neue Str. 1', zip: '12345', city: 'Neustadt' });
  await call('PUT', `projects/${d.id}`, { name: 'Ohne Rechnung neu', customer_id: c.id, price_agreed: 77 });
  // F9c-01: switch project b (invoice cancelled) to a new customer without its own invoice – the customer must stay
  const c2 = await call('POST', 'customers', { name: 'Neu AG', street: 'Weg 2', zip: '11111', city: 'Neuort' });
  const aRe = await call('POST', `invoices/project/${a.id}`, {});
  await call('POST', `invoices/${aRe.id}/payment`, { amount: aRe.total, method: 'Bar' });
  await call('POST', `invoices/${bOld.id}/cancel`, { reason: 'Preis falsch' });
  await call('PUT', `projects/${b.id}`, { name: 'Deckel', customer_id: c2.id, price_agreed: 119 });
  await restore(bk);
  const customerB = read('SELECT p.customer_id, k.name FROM projects p LEFT JOIN customers k ON k.id = p.customer_id WHERE p.id = ?', b.id);
  ok(customerB?.customer_id === c2.id && customerB?.name === 'Neu AG', `F9c-01: Kunde des behaltenen Projekts bleibt (${JSON.stringify(customerB)})`);

  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'), { readOnly: true });
  /** Invoice fields of a project. @param {number} id @returns {any} */
  const fields = (id) => db.prepare('SELECT invoice_no, paid FROM projects WHERE id = ?').get(id);
  ok(fields(a.id)?.invoice_no === aRe.no && fields(a.id)?.paid === 1,
    `Fall 1: Projekt kennt die später gestellte, bezahlte Rechnung (${JSON.stringify(fields(a.id))})`);
  ok(/409/.test(await error(() => call('POST', `invoices/project/${a.id}`, {}))), 'Fall 1: keine zweite Rechnung zum selben Projekt');
  ok(/409/.test(await error(() => call('PUT', `projects/${a.id}`, { name: 'Halter', customer_id: c.id, price_agreed: 999 }))),
    'Fall 1: Preis des berechneten Projekts bleibt gesperrt');
  ok(fields(b.id)?.invoice_no === null, `Fall 2: Projekt hängt nicht mehr an der stornierten Rechnung (${JSON.stringify(fields(b.id))})`);
  ok(!(await error(() => call('PUT', `projects/${b.id}`, { name: 'Deckel', customer_id: c.id, price_agreed: 100 }))),
    'Fall 2: Preis nach dem Storno wieder änderbar');
  const fresh = await call('POST', `invoices/project/${b.id}`, {});
  ok(fresh.no && fresh.no !== bOld.no, `Fall 2: neue Rechnung nach Storno möglich (${fresh.no})`);
  const again = SECRET.slice(1).filter((k) => db.prepare('SELECT 1 FROM settings WHERE key = ?').get(k));
  const ai = db.prepare("SELECT value FROM settings WHERE key = 'ai_api_key'").get()?.value;
  ok(!again.length && ai === JSON.stringify('new'), `Geheimnisse bleiben aktuell (wieder da: ${again.join(',') || 'keins'}; ai_api_key ${ai})`);
  const target = db.prepare("SELECT value FROM settings WHERE key = 'ai_api_url'").get()?.value;
  ok(target === JSON.stringify('https://neu.example'), `Ziel zum Geheimnis bleibt aktuell (A9b-01; ai_api_url ${target})`);
  const pa = db.prepare('SELECT price_agreed FROM projects WHERE id = ?').get(a.id)?.price_agreed;
  const customer = db.prepare('SELECT city FROM customers WHERE id = ?').get(c.id)?.city;
  const pd = db.prepare('SELECT name, price_agreed FROM projects WHERE id = ?').get(d.id);
  ok(pa === 150 && customer === 'Neustadt', `F9b-01: Projekt und Kunde mit Rechnung bleiben aktuell (Preis ${pa}, Ort ${customer})`);
  ok(pd?.name === 'Ohne Rechnung' && pd?.price_agreed === 119, `F9b-01: Projekt ohne Rechnung kommt aus der Sicherung (${JSON.stringify(pd)})`);
  db.close();
} catch (e) {
  ok(false, `Abbruch: ${e.stack}`);
} finally {
  await s.stop();
}
