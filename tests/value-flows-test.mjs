// Real answers against the value contracts (R47): the states are produced through the API (spools, hotends, projects, invoices, prints, status page,
// storage, log) and every word that comes back has to be known to the readers of the page. Usage: node tests/value-flows-test.mjs
import crypto from 'node:crypto';
import './offline.mjs';
import { ok, startServer, client, invoiceSetup, setFeatures } from './helpers.mjs';
import { CONTRACTS, unknownTo } from './unit/value-contracts.mjs';

const s = await startServer();
const call = client(s.H);

/**
 * Every word of the flow is known to every reader of the contract, and the flow really produced the words it was built for.
 * @param {string} name contract
 * @param {any[]} delivered words found in the answers
 * @param {string[]} wanted words the flow has to reach
 */
function judge(name, delivered, wanted) {
  const words = [...new Set(delivered.map(String))];
  ok(wanted.every((w) => words.includes(w)), `${name}: der Ablauf erreicht ${wanted.join(', ')} (bekommen: ${words.join(', ')})`);
  const { made, read = {} } = CONTRACTS[name]();
  // source guard: the words come from real API answers; what the producer can deliver is collected from its code
  ok(!unknownTo(words, made).length, `${name}: nur Wörter des Erzeugers ${unknownTo(words, made).join(', ')}`);
  // source guard: the words come from real API answers; the words each reader knows are collected from its code
  for (const [reader, known] of Object.entries(read)) ok(!unknownTo(words, known).length, `${name}: ${reader} kennt alle ${unknownTo(words, known).join(', ')}`);
}

/** @param {string} path @returns {Promise<any>} body of a GET that has to answer 200 */
async function get(path) {
  const r = await call('GET', path);
  ok(r.status === 200, `GET ${path} → ${r.status}`);
  return r.body;
}

/** Spools in the three states and one hotend per state. */
async function spoolsAndHotends() {
  const base = { manufacturer: 'Test', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_total: 1000 };
  await call('POST', 'spools', { ...base, status: 'new' });
  await call('POST', 'spools', { ...base, status: 'opened', remaining_g: 500 });
  const last = (await call('POST', 'spools', { ...base, status: 'opened', remaining_g: 20 })).body;
  await call('POST', 'prints', { name: 'last gram', duration_s: 60, items: [{ spool_id: last.id, grams: 20 }] });
  await call('PUT', `spools/${last.id}`, { ...base, status: 'empty' });
  judge('spool status', (await get('spools')).map((/** @type {any} */ x) => x.status), ['new', 'opened', 'empty']);
  for (const status of ['stock', 'installed', 'defective', 'retired']) await call('POST', 'hotends', { name: `Düse ${status}`, diameter: 0.4, status });
  judge('hotend status', (await get('hotends')).map((/** @type {any} */ x) => x.status), ['stock', 'defective', 'retired']);
}

/** One project per stage; returns the helper that makes another one. */
async function projects() {
  await invoiceSetup(call);
  const customer = (await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' })).body;
  const stages = ['request', 'quote', 'printing', 'finished', 'delivered'];
  /** @param {string} stage @param {string} name */
  const project = async (stage, name) => {
    const p = (await call('POST', 'projects', { name })).body;
    await call('PUT', `projects/${p.id}`, { name, customer_id: customer.id, price_agreed: 100, stage });
    return p.id;
  };
  for (const stage of stages) await project(stage, `Stand ${stage}`);
  judge('project stage', (await get('projects')).map((/** @type {any} */ x) => x.stage), stages);
  return project;
}

/** Invoices in every state a user can reach: open, partly paid, paid, cancelled, refund due. @param {(stage: string, name: string) => Promise<number>} project */
async function invoices(project) {
  /** @param {string} name */
  const invoice = async (name) => (await call('POST', `invoices/project/${await project('delivered', name)}`, {})).body;
  const open = await invoice('one'), part = await invoice('two'), paid = await invoice('three'), gone = await invoice('four'), back = await invoice('five');
  ok([open, part, paid, gone, back].every((i) => i.id), 'fünf Rechnungen angelegt');
  await call('POST', `invoices/${part.id}/payment`, { amount: 10 });
  await call('POST', `invoices/${paid.id}/payment`, { amount: paid.total });
  await call('POST', `invoices/${gone.id}/cancel`, { reason: 'Test' });
  await call('POST', `invoices/${back.id}/payment`, { amount: back.total });
  await call('POST', `invoices/${back.id}/cancel`, { reason: 'Test' });
  const book = await get('invoices/ledger');
  const rows = book.list;
  judge('document status of invoices', rows.map((/** @type {any} */ x) => x.status).filter((/** @type {string} */ w) => w !== 'correction'),
    ['open', 'partly_paid', 'paid', 'cancelled', 'refund_due']);
}

/** Words of the status page, the storage page and the log. */
async function statusStorageLog() {
  const status = await get('status');
  const rows = status.items || status.groups.flatMap((/** @type {any} */ g) => g.items);
  judge('row of the status page', rows.map((/** @type {any} */ x) => x.state), ['ok', 'off']);
  judge('storage level', [(await get('storage')).level], ['ok']);
  const log = await get('log');
  const entries = Array.isArray(log) ? log : log.items || log.rows || log.entries;
  judge('level of the log', entries.map((/** @type {any} */ x) => x.level), ['info']);
}

/** Every kind of notification can be switched off and on through the settings, one at a time; only the safety messages stay on. */
async function notificationSwitches() {
  const kinds = Object.keys((await get('notify/config')).type_labels);
  const wrong = [];
  for (const kind of kinds) {
    const saved = (await call('PUT', 'notify/config', { types: { [kind]: false } })).body.types;
    if (saved?.[kind] !== (kind === 'safety') || kinds.some((other) => other !== kind && saved[other] !== true)) wrong.push(kind);
    await call('PUT', 'notify/config', { types: { [kind]: true } }); // a kind that is not sent stays as it is
  }
  ok(kinds.length >= 20 && !wrong.length, `jede der ${kinds.length} Meldungsarten einzeln abschaltbar, Sicherheit bleibt an ${wrong.join(', ')}`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { customers: true, board: true, invoicing: true });
  await spoolsAndHotends();
  await invoices(await projects());
  await statusStorageLog();
  await notificationSwitches();
} catch (e) {
  ok(false, /** @type {Error} */ (e).stack || String(e));
} finally {
  await s.stop();
}
