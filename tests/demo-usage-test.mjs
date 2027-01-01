// The sample data can be tried out: an invented printer that queue, timeline and next print work with, documents, stock, a wish, something in
// "waiting for you". What appears follows the usage type. The sample printer takes no command and gets no connection, the sample documents
// have their own number range, and removing the samples leaves the own data as it was, also what was linked to a sample meanwhile.
import { databaseOf } from './fresh-install.mjs';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { localDay } from './local-day.mjs';

const S = await startServer();
const call = client(S.H);
const db = databaseOf(S);
/** Body of a call that has to succeed. */
async function must(method, path, body) {
  const r = await call(method, path, body);
  if (r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
/** Tables whose rows are no data of the user: the log, the logins, what the app notes for itself. */
const OWN_BOOKKEEPING = /^(sqlite_|app_log$|sessions$|alert_state$|notify_queue$|job_events$|power_price_log$)/;
/** Every row of every table as text, per table. */
const dump = () => Object.fromEntries(db("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name)
  .filter((t) => !OWN_BOOKKEEPING.test(t)).map((t) => [t, db(`SELECT * FROM "${t}"`).map((r) => JSON.stringify(r)).sort()]));
/** Rows in one dump that the other lacks. */
const only = (a, b) => Object.fromEntries(Object.keys(a).map((t) => [t, a[t].filter((r) => !(b[t] || []).includes(r)).map((r) => JSON.parse(r))])
  .filter(([, rows]) => rows.length));
/** The invented printers. */
const samplePrinters = async () => (await must('GET', 'printers')).filter((p) => /\(Beispiel\)/.test(p.name));
/** Load for a usage type, look, remove. */
async function load(kind) {
  await must('PUT', 'settings', { usage_type: kind });
  await must('POST', 'demo/seed', { mixed: true });
}
/** Rows of a table. */
const count = (table) => db(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;

/** Each usage type gets what it uses, and removing takes it all. */
async function perUsageType() {
  for (const [kind, invoices, wishes] of [['personal', 0, 0], ['friends', 0, 3], ['selling', 3, 3]]) {
    await load(kind);
    ok(count('invoices') === invoices && count('wishes') === wishes, `${kind}: ${count('invoices')} invoices, ${count('wishes')} wishes`);
    ok(count('customers') === (invoices ? 2 : 0), `${kind}: customers only for who sells (${count('customers')})`);
    ok(count('dunnings') === (invoices ? 1 : 0) && count('payments') === (invoices ? 1 : 0), `${kind}: one reminder and one payment only for who sells`);
    ok(count('products') === 1 && count('ams_units') === 1 && count('planned_prints') === 2, `${kind}: stock, AMS and queue for everyone`);
    await must('POST', 'demo/remove', {});
    const left = ['invoices', 'planned_prints', 'ams_units', 'products', 'printer_jobs'].map((t) => `${t} ${count(t)}`).filter((t) => !t.endsWith(' 0'));
    if ((await samplePrinters()).length) left.push('sample printers');
    ok(!left.length, `${kind}: all gone again (${left})`);
  }
}

/** The sample printers work for queue, timeline and next print. */
async function tryOut() {
  await load('selling');
  const printers = await samplePrinters();
  ok(printers.length === 3 && printers.every((p) => !p.ip), 'three sample printers, none with an address');
  const fit = await must('GET', 'queue/fit');
  ok(JSON.stringify(fit).includes('(Beispiel)'), 'the queue matches its entries against the sample printers');
  const timeline = await must('GET', 'queue/timeline');
  ok(JSON.stringify(timeline).includes('Bambu X1C (Beispiel)'), 'the timeline shows a sample printer');
  const x1c = printers.find((p) => p.model === 'X1C').id;
  const next = await waitUntil(async () => (await must('GET', 'queue/next')).printers.find((e) => e.printer_id === x1c && e.suggestion), 5000, 100);
  ok(next, `next print: the finished sample printer gets a proposal ${JSON.stringify((await must('GET', 'queue/next')).printers).slice(0, 600)}`);
  ok(JSON.stringify(await must('GET', 'waiting')).includes('Bambu X1C (Beispiel)'), 'something waits for the user');
  const badges = await must('GET', 'badges');
  ok(badges.badges.every((b) => !b.earned), `sample data earns no badge (${badges.badges.filter((b) => b.earned).map((b) => b.id)})`);
  await refusals(printers);
  await must('POST', 'demo/remove', {});
}

/** Every command and every way to give a sample printer an address or an outlet. */
async function refusals(printers) {
  await setFeatures(call, { live_control: true, bambu_send: true, ams_slot_edit: true, printer_power: true });
  const x1c = printers[0].id, entry = db('SELECT id FROM planned_prints ORDER BY id')[0].id;
  for (const [what, r] of [
    ['pause', await call('POST', 'printer/control', { id: x1c, action: 'pause', confirm: true })],
    ['start from the queue', await call('POST', `planned/${entry}/send`, { printer_id: x1c })],
    ['set a slot', await call('POST', 'printer/ams-slot', { id: x1c, ams_id: 0, tray_id: 0, material: 'PLA', color: '#000000', confirm: true })],
    ['give it an address', await call('PUT', 'printer/config', { id: x1c, ip: '192.0.2.10' })],
    ['give it an outlet', await call('PUT', 'power/config', { strips: '192.0.2.11', map: { '192.0.2.11#0': `printer:${x1c}` } })],
  ]) ok(r.status >= 400 && /Beispiel/.test(r.body.error), `${what} is refused: ${r.status} ${r.body.error}`);
  ok(db('SELECT ip FROM printers WHERE id = ?', x1c)[0].ip === null || db('SELECT ip FROM printers WHERE id = ?', x1c)[0].ip === '', 'and no address is stored');
}

/** Links from own data to samples. */
async function linkSamples(own) {
  const [printer] = await samplePrinters();
  const spool = (await must('GET', 'spools')).find((s) => s.notes === 'Beispiel' && !s.ams_unit_id);
  const customer = (await must('GET', 'customers')).find((c) => /Musterverein/.test(c.name));
  const project = await must('POST', 'projects', { name: 'Meins' });
  await must('PUT', `projects/${project.id}`, { name: 'Meins', customer_id: customer.id });
  await must('POST', 'prints', { name: 'Mein Druck', date: localDay(), duration_s: 600,
    printer_id: printer.id, items: [{ spool_id: spool.id, grams: 5 }, { spool_id: own.id, grams: 7 }] });
  const unit = db('SELECT id FROM ams_units')[0].id;
  await must('POST', 'ams/unload', { unit_id: unit, slot: 1 });
  await must('POST', 'ams/load', { unit_id: unit, slot: 1, spool_id: own.id });
  return project;
}

/** Own data, samples, links between both, remove: only the links are gone. */
async function linked() {
  await setFeatures(call, { customers: true, invoicing: true, wishes: true, product_stock: true, board: true });
  const own = await must('POST', 'spools', { manufacturer: 'Eigen', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20 });
  const before = dump();
  await load('selling');
  const project = await linkSamples(own);
  await must('POST', 'demo/remove', {});
  const gone = only(before, dump()), added = only(dump(), before);
  ok(Object.keys(gone).every((t) => ['spools', 'settings'].includes(t)), `no own row is lost (${Object.keys(gone)})`);
  const mine = db('SELECT * FROM spools')[0];
  ok(count('spools') === 1 && mine.ams_unit_id === null && mine.ams_slot === null && mine.location === null && mine.remaining_g !== 0, 'the own roll is out of the sample unit');
  const print = db('SELECT * FROM prints')[0];
  ok(count('prints') === 1 && print.printer_id === null && count('projects') === 1 && db('SELECT customer_id FROM projects')[0].customer_id === null,
    'the own print and project stay, without the sample printer and customer');
  const extra = Object.keys(added).filter((t) => !['spools', 'settings', 'prints', 'print_items', 'projects', 'usage_log'].includes(t));
  ok(!extra.length, `nothing of the samples is left (${extra.map((t) => `${t}: ${JSON.stringify(added[t]).slice(0, 200)}`)})`);
  ok(!added.settings && count('invoice_numbers_issued') === 0, `no setting and no blocked number of the samples is left (${JSON.stringify(added.settings)})`);
  await firstReal(project);
}

/** After removing: the own numbers start at the beginning. */
async function firstReal(project) {
  const real = await must('POST', 'customers', { name: 'Echt' });
  await must('PUT', `projects/${project.id}`, { name: 'Meins', customer_id: real.id, price_agreed: 10 });
  await must('PUT', 'settings', { biz_name: 'Ich', biz_street: 'Weg 1', biz_zip: '11111', biz_city: 'Ort', biz_taxno: '1/2/3', biz_small: '1' });
  const invoice = await must('POST', `invoices/project/${project.id}`, {});
  ok(/^\d{4}-001$/.test(invoice.no) && real.customer_no === 'K0001', `the first real invoice is 001 and the first real customer K0001 (${invoice.no}, ${real.customer_no})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'demo-usage-1' });
  await perUsageType();
  await tryOut();
  await linked();
} catch (e) { ok(false, e.stack); } finally { if (process.exitCode) console.log(S.log().slice(-2000)); await S.stop(); process.exit(process.exitCode || 0); }
