// Table of all cases: a backup from before the test, during the test or after "Richtig starten" is restored while the installation stands
// before, during or after the test, with and without a real invoice, and during a second test. A backup from the test must never change real
// numbers, payments or order states, and there is never a half state (an order with a test number whose invoice is gone).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, tempDir } from './helpers.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

const password = crypto.randomBytes(9).toString('hex');
const YEAR = new Date().getFullYear();

/** Run a server on the data folder, call `work`, stop it again (the folder stays). */
async function session(data, work, login = true) {
  const s = await startServer({ data, keepData: true });
  const call = client(s.H);
  const must = mustCall(call);
  try {
    if (login) await must('POST', 'auth/login', { name: 'chef', password });
    return await work({ s, call, must });
  } catch (e) {
    console.log(s.log().slice(-1500));
    throw e;
  } finally { await s.stop(); }
}
/** Copy of a data folder: one independent state of the installation. */
function copyOf(data) {
  const dir = tempDir('case-');
  fs.cpSync(data, dir, { recursive: true });
  return dir;
}
/** The state that the cases compare. */
function snapshot(data) {
  const db = new DatabaseSync(path.join(data, 'layerholm.db'), { readOnly: true });
  try {
    /** Rows as plain objects. @param {string} q @returns {any[]} */
    const all = (q) => db.prepare(q).all().map((r) => ({ ...r }));
    return {
      projects: all('SELECT id, name, stage, price_agreed, paid, paid_at, invoice_no, invoice_date, customer_id FROM projects ORDER BY id'),
      invoices: all('SELECT no, project_id, is_test FROM invoices ORDER BY id'),
      customers: all('SELECT customer_no, name, is_test FROM customers ORDER BY id'),
      payments: all('SELECT invoice_id, amount FROM payments ORDER BY id'),
      dunnings: all('SELECT invoice_id, level FROM dunnings ORDER BY id'),
      ranges: all("SELECT key, value FROM settings WHERE key = 'customer_seq' OR key GLOB 'invoice_seq_*' ORDER BY key"),
      history: all('SELECT COUNT(*) AS n FROM test_project_state')[0].n,
      mode: all("SELECT value FROM settings WHERE key = 'invoice_test'")[0]?.value === 'true',
    };
  } finally { db.close(); }
}
const json = JSON.stringify;
/** The order with this name in a snapshot. */
const byName = (snap, name) => snap.projects.find((p) => p.name === name);
/** Yearly list without the hint line of the test mode. */
const yearList = async (call) => (await call('GET', `sales/year.csv?year=${YEAR}`)).text.split('\n').filter((l) => !l.includes('Testmodus')).join('\n');

// ---------- timeline: states "before", "during", "live", "real", "second" and the backups of the first three ----------
const main = tempDir('timeline-');
const states = {}, backups = {}, lists = {};
const kept = tempDir('kept-'); // the backup of one day has one name: every state keeps its own copy
/** Save a backup and the state that belongs to it. */
async function backupAndState(name, { must, call }) {
  backups[name] = (await must('POST', 'backups', {}))[0].name;
  fs.copyFileSync(path.join(main, 'backups', backups[name]), path.join(kept, name));
  lists[name] = await yearList(call);
}
let ids = {};
await session(main, async ({ must, call }) => {
  await setUpSeller(must, password);
  const k = await must('POST', 'customers', { name: 'Bestand', ...ADDRESS });
  for (const [name, extra] of [['unpaid', {}], ['cash', { paid: true, stage: 'delivered' }], ['invoiced', { paid: true, stage: 'delivered' }]]) {
    const p = await must('POST', 'projects', { name });
    await must('PUT', `projects/${p.id}`, { name, customer_id: k.id, price_agreed: 40, ...extra });
    ids[name] = p.id;
  }
  await backupAndState('before', { must, call });
}, false);
states.before = copyOf(main);
/** Test documents on "unpaid" and "cash"; "invoiced" stays out of the test. */
async function playTest(must, projects) {
  await must('POST', 'invoices/test-mode', { action: 'start' });
  await must('POST', 'customers', { name: 'Probekunde', ...ADDRESS });
  for (const name of projects) {
    const inv = await must('POST', `invoices/project/${ids[name]}`, {});
    if (name === 'unpaid') await must('POST', `invoices/${inv.id}/payment`, { amount: 40 }); // "cash" is paid already
  }
}
await session(main, async ({ must, call }) => {
  await playTest(must, ['unpaid', 'cash']);
  await backupAndState('during', { must, call });
});
states.during = copyOf(main);
await session(main, async ({ must, call }) => {
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  await backupAndState('live', { must, call });
});
states.live = copyOf(main);
await session(main, async ({ must }) => {
  const inv = await must('POST', `invoices/project/${ids.unpaid}`, {});
  await must('POST', `invoices/${inv.id}/payment`, { amount: 40 });
});
states.real = copyOf(main);
states.fresh = copyOf(states.live); // the test was just switched on, there is no test invoice yet
await session(states.fresh, ({ must }) => must('POST', 'invoices/test-mode', { action: 'start' }));
states.second = copyOf(states.live); // a second test with an invoice on "unpaid" only: "cash" has no test invoice this time
await session(states.second, ({ must }) => playTest(must, ['unpaid']));

const clean = snapshot(states.before);
ok(byName(clean, 'cash').paid === 1 && byName(clean, 'cash').paid_at && byName(clean, 'unpaid').paid === 0, 'start: "cash" paid in cash, "unpaid" not');

/** The same through a package upload (move, encrypted or older snapshot): the backup of the test into the installation with real invoices. */
async function uploadCase() {
  const data = copyOf(states.real), was = snapshot(data);
  await session(data, async ({ must, call }) => {
    const up = await call('POST', 'migration/import', fs.readFileSync(path.join(kept, 'during')), 'a', 'application/octet-stream');
    const said = up.body.test_notice || up.body.error || '-';
    ok(up.status === 200 && !!up.body.test_notice, `[upload of the test backup, today real] the app says what it did (${up.status} ${said})`);
    await must('POST', 'auth/login', { name: 'chef', password });
    const is = snapshot(data);
    ok(!is.mode && is.history === 0 && !is.customers.some((c) => c.is_test) && json(byName(is, 'unpaid')) === json(byName(was, 'unpaid'))
      && byName(is, 'cash').paid === 1 && json(is.invoices) === json(was.invoices), '[upload of the test backup, today real] the same result as a restore from the list');
  });
}
/** What each case must look like after restoring the backup `from` while the installation stands at `now`. */
function expected(now, from, was) {
  const goesOn = ['during', 'second', 'fresh'].includes(now);
  const real = new Set(was.invoices.filter((i) => !i.is_test).map((i) => i.project_id));
  return {
    goesOn,
    // projects with a current invoice stay as they are now, all others look like before the test
    projects: (name) => (real.has(ids[name]) || (goesOn && was.invoices.some((i) => i.project_id === ids[name])) ? byName(was, name) : byName(clean, name)),
    notice: !goesOn && from === 'during',
  };
}

/** Test mode, notice and everything that must stay after the restore. */
function checkState(label, is, was, want, result) {
  ok(is.mode === want.goesOn, `${label} test mode ${want.goesOn ? 'goes on' : 'off'}`);
  const testNos = new Set(is.invoices.filter((i) => i.is_test).map((i) => i.no));
  ok(is.projects.every((p) => !String(p.invoice_no).startsWith('TEST-') || testNos.has(p.invoice_no)), `${label} no order points to a test invoice that is gone`);
  ok(!!result.test_notice === want.notice, `${label} the app ${want.notice ? 'says' : 'does not say'} what it did (${result.test_notice || '-'})`);
  ok(json(is.invoices) === json(was.invoices) && json(is.payments) === json(was.payments) && json(is.dunnings) === json(was.dunnings),
    `${label} invoices, payments and reminders stay`);
  ok(is.ranges.every((r) => Number(r.value) >= Number(was.ranges.find((w) => w.key === r.key)?.value || 0))
    && was.ranges.every((w) => is.ranges.some((r) => r.key === w.key)), `${label} number ranges never fall`);
  ok(is.customers.some((c) => c.name === 'Bestand') && (want.goesOn || !is.customers.some((c) => c.is_test)), `${label} customers: no test customer left over`);
  ok(want.goesOn || (is.history === 0 && !is.projects.some((p) => String(p.invoice_no).startsWith('TEST-'))), `${label} no test trace left`);
}
/** The three orders as they should be. */
function checkOrders(label, is, want) {
  for (const name of ['unpaid', 'cash', 'invoiced']) {
    const { customer_id: a, ...got } = byName(is, name), { customer_id: b, ...should } = want.projects(name);
    ok(json(got) === json(should), `${label} order "${name}": ${json(got)} / expected ${json(should)}`);
    ok(a === b, `${label} order "${name}" keeps its customer`);
  }
}
/** Going live after a running test must not take anything from the real orders either. */
async function checkGoLive(label, data, must) {
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  const after = snapshot(data);
  ok(['cash', 'invoiced'].every((n) => byName(after, n).paid === 1 && byName(after, n).paid_at === byName(clean, n).paid_at) && byName(after, 'unpaid').paid === 0,
    `${label} "Richtig starten" afterwards: cash payments are still there`);
}
/** One case: restore and compare. */
async function restoreCase(now, from) {
  const label = `[backup ${from}, today ${now}]`;
  const data = copyOf(states[now]);
  fs.mkdirSync(path.join(data, 'backups'), { recursive: true });
  fs.copyFileSync(path.join(kept, from), path.join(data, 'backups', backups[from]));
  const was = snapshot(data), want = expected(now, from, was);
  await session(data, async ({ must, call }) => {
    const result = await must('POST', `backups/${backups[from]}/restore`, {});
    await must('POST', 'auth/login', { name: 'chef', password });
    const is = snapshot(data);
    checkState(label, is, was, want, result);
    checkOrders(label, is, want);
    if (want.goesOn) await checkGoLive(label, data, must);
    else ok(await yearList(call) === (now === 'real' ? await yearListOf(states.real) : lists.before), `${label} yearly list unchanged`);
  });
}
const realLists = new Map();
/** Yearly list of a state without restoring anything. */
async function yearListOf(data) {
  if (!realLists.has(data)) realLists.set(data, await session(copyOf(data), ({ call }) => yearList(call)));
  return realLists.get(data);
}

try {
  for (const now of ['before', 'during', 'live', 'real', 'fresh', 'second']) {
    for (const from of ['before', 'during', 'live']) await restoreCase(now, from);
  }
  await uploadCase();
} catch (e) {
  ok(false, `${e.stack || e}`);
}
process.exit(process.exitCode || 0);
