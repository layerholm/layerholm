// p18f, open question: what stays of the sample data after a restore. An invoice a person issued stays like every invoice, with its payment, project and
// customer, also when the project is a sample project: the sample data issue none. Project and customer keep the mark they have today, and a mark of
// the backup never points to an invoice or to a row that today is a real one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { databaseOf } from './fresh-install.mjs';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

let S = await startServer();
const call = client(S.H, { strictMode: true });
/** Rows of a statement on the database of the app (the data folder stays the same across a restart). */
const db = databaseOf(S);
/** Rows of a table. */
const count = (table) => db(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
let copies = 0;
/** A new backup under its own name (a later one of the same day would replace the file). */
async function backup() {
  const made = (await call('POST', 'backups', {}))[0].name, kept = `layerholm-2020-01-0${++copies}.tar`;
  fs.renameSync(path.join(S.data, 'backups', made), path.join(S.data, 'backups', kept));
  return kept;
}
const password = crypto.randomBytes(9).toString('hex');
/** Sign in with the admin account. */
const login = () => call('POST', 'auth/login', { name: 'chef', password });
/** Restore a backup, then sign in again (a restore signs everyone out). */
async function restore(name) {
  const answer = await call('POST', `backups/${encodeURIComponent(name)}/restore`, {});
  await login();
  return answer;
}
/** Invoice for the project with this name, with a payment. */
async function bill(name) {
  const project = (await call('GET', 'projects')).find((p) => p.name === name);
  const invoice = await call('POST', `invoices/project/${project.id}`, {});
  await call('POST', `invoices/${invoice.id}/payment`, { amount: 1 });
  return invoice.no;
}
/** Invoice numbers in the database. */
const numbers = () => db('SELECT no FROM invoices ORDER BY id').map((r) => r.no);
/** A project of the workshop with its invoice. */
async function ownInvoice(name) {
  await setFeatures(call, { customers: true, invoicing: true });
  await call('PUT', 'settings', { biz_name: 'Ich', biz_street: 'Weg 1', biz_zip: '11111', biz_city: 'Ort', biz_taxno: '1/2/3', biz_small: '1' });
  const customer = await call('POST', 'customers', { name: `${name} Kunde` });
  const project = await call('POST', 'projects', { name });
  await call('PUT', `projects/${project.id}`, { name, customer_id: customer.id, price_agreed: 10 });
  return (await call('POST', `invoices/project/${project.id}`, {})).no;
}
/** Projects and customers whose name says "Beispiel". */
const samples = () => count("projects WHERE name LIKE '%Beispiel%'") + count("customers WHERE name LIKE '%Beispiel%'");
/** The marks of a table. */
const marked = (table) => db(`SELECT rid FROM demo_rows WHERE tbl = '${table}' ORDER BY rid`).map((r) => r.rid);
/** The id of the project with this name. */
const projectId = (name) => db('SELECT id FROM projects WHERE name = ?', name)[0]?.id;
/** Does the document with this number say that it is a sample? */
const saysSample = (no) => JSON.parse(db('SELECT data FROM invoices WHERE no = ?', no)[0].data).sample === true;
/** Change the database inside a stored backup file of the .db form. */
function oldBackup(name, sql) {
  const file = path.join(S.data, 'backups', name);
  const source = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  source.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  source.close();
  const old = new DatabaseSync(file);
  old.exec(sql);
  old.close();
}

/** Backup from before the sample data: the invoices issued since then stay, the one for a sample project with its mark. */
async function before() {
  const name = await backup();
  await call('POST', 'demo/seed', { mixed: true });
  const seeded = numbers(); // the three invoices of the sample data, one of them paid
  const own = await ownInvoice('Echt');
  const answer = await restore(name);
  ok(seeded.length === 3 && JSON.stringify(numbers()) === JSON.stringify([...seeded, own]) && count('payments') === 1, `before: the invoices and the payment stay (${numbers()})`);
  ok(samples() === 5 && count('spools') === 0, `before: only the sample projects and customers of the invoices stay (${samples()})`);
  ok(seeded.every(saysSample) && !saysSample(own), 'before: the sample invoices still say so, the own one does not');
  ok(marked('projects').includes(projectId('Vereinsschilder (Beispiel)')) && marked('projects').length === 3 && marked('customers').length === 2,
    `before: they keep their mark (${marked('projects')})`);
  ok(!answer.test_notice, `before: nothing was dropped (${answer.test_notice})`);
  await restore(name);
  ok(numbers().length === 4 && marked('projects').length === 3 && marked('customers').length === 2, 'a second restore changes nothing');
  S = await S.restartServer();
  ok(numbers().length === 4 && marked('projects').length === 3, 'and a restart neither');
  await call('POST', 'demo/remove', {});
  ok(JSON.stringify(numbers()) === JSON.stringify([own]) && samples() === 0, `"remove sample data" takes them as before (${numbers()})`);
}

/** A backup that marks an invoice and a project that are real today (another installation, a damaged list). */
async function wrongMarks() {
  const own = await ownInvoice('Nur echt');
  const invoice = db('SELECT id, project_id FROM invoices WHERE no = ?', own)[0];
  oldBackup('layerholm-2020-02-01.db', `CREATE TABLE IF NOT EXISTS demo_rows (tbl TEXT, rid INTEGER, PRIMARY KEY (tbl, rid));
    INSERT OR IGNORE INTO demo_rows VALUES ('invoices', ${invoice.id}), ('projects', ${invoice.project_id}), ('payments', 1)`);
  await restore('layerholm-2020-02-01.db');
  ok(marked('invoices').length === 0 && marked('payments').length === 0, 'no mark points to an invoice or payment');
  ok(!marked('projects').includes(invoice.project_id), 'the invoiced real project does not take the mark of the backup');
  ok(numbers().includes(own), 'and its invoice is there');
}

/** A sample entry from the trash keeps its mark, after a restore and after "remove sample data"; a real one never gets a left-over mark. */
async function fromTrash() {
  const name = await backup();
  await call('POST', 'demo/seed', { mixed: true });
  const [first, second] = marked('spools');
  await call('DELETE', `spools/${first}`);
  await restore(name);
  ok(!marked('spools').includes(first), 'the backup from before has no mark');
  /** The trash entry of the spool with this id. */
  const entry = async (id) => (await call('GET', 'trash')).find((t) => db('SELECT data FROM trash WHERE id = ?', t.id)[0].data.includes(`"spools":[{"id":${id},`));
  await call('POST', `trash/${(await entry(first)).id}/restore`);
  ok(marked('spools').join() === String(first), `the sample spool comes back marked (${marked('spools')})`);
  await call('POST', 'demo/remove', {});
  ok(count(`spools WHERE id = ${first}`) === 0, 'and "remove sample data" finds it');
  await call('POST', 'demo/seed', { mixed: true });
  const third = marked('spools')[1];
  await call('DELETE', `spools/${third}`);
  await call('POST', 'demo/remove', {});
  await call('POST', `trash/${(await entry(third)).id}/restore`);
  ok(marked('spools').join() === String(third) && second !== third, `also after "remove sample data" (${marked('spools')})`);
  const real = (await call('POST', 'spools', { manufacturer: 'Own', material: 'PLA' })).id;
  await call('DELETE', `spools/${real}`);
  db("INSERT OR IGNORE INTO demo_rows (tbl, rid) VALUES ('spools', ?)", real);
  await call('POST', `trash/${(await entry(real)).id}/restore`);
  ok(!marked('spools').includes(real), 'a real spool does not inherit a left-over mark');
}

/** A backup without the tables of the marks: no mark of today may point at its rows. */
async function withoutMarks() {
  await call('POST', 'spools', { manufacturer: 'Own', material: 'PLA' });
  db("INSERT OR IGNORE INTO demo_rows (tbl, rid) SELECT 'spools', id FROM spools");
  oldBackup('layerholm-2020-02-02.db', 'DROP TABLE demo_rows; DROP TABLE demo_meta');
  await restore('layerholm-2020-02-02.db');
  ok(count('demo_rows') === 0 && !(await call('GET', 'demo')).active, `old backup without the tables: no marks left (${count('demo_rows')})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password });
  await before();
  await wrongMarks();
  await fromTrash();
  await withoutMarks();
} catch (e) { ok(false, e.stack); } finally { await S.stop(); }
