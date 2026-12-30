// Random money flows through the real server routes: offer, invoice, payments, overpayment, reversal, refund, credit note, cancellation,
// dunning, tax set-ups, test mode, days passing over month and year end. After every step the rules of tests/money-flows-model.mjs are
// recomputed independently; at the end ledger, CSV, annual list, XML, CII and PDF must name the same amounts.
// Repeatable: every run prints its seed. Long run: LAYERHOLM_FLOW_SEED=<n> LAYERHOLM_FLOW_COUNT=<sequences> node tests/money-flows-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ok, skip, startServer, client, tempDir, TESTS } from './helpers.mjs';
import { cents, euros, euroText, netOfGross, randomFrom, stateOf, paidOnDoc, taxOfKeptMoney, sumOf } from './money-flows-model.mjs';

const SEED = Number(process.env.LAYERHOLM_FLOW_SEED) || 24122026;
const COUNT = Number(process.env.LAYERHOLM_FLOW_COUNT) || 270;
const PER_WORLD = 45;
const DAY = 86400000;
const START = '2027-10-20';
const PDF_TOOL = !spawnSync('pdftotext', ['-v'], { timeout: 30_000 }).error;
/** Customers of a world: kind, country and VAT ID decide dunning fees and tax modes. */
const CUSTOMERS = [
  { key: 'private', body: { name: 'Erika Beispiel', customer_type: 'private' } },
  { key: 'company', body: { name: 'Muster GmbH', customer_type: 'company', vat_id: 'DE123456788' } },
  { key: 'club', body: { name: 'Bastelverein', customer_type: 'club' } },
  { key: 'authority', body: { name: 'Stadtamt', customer_type: 'authority' } },
  { key: 'eu', body: { name: 'Wien Handel', customer_type: 'company', country: 'AT', vat_id: 'ATU12345678' } },
  { key: 'export', body: { name: 'Bern Werk', customer_type: 'company', country: 'CH' } },
];
const KINDS_WITH_FLAT_RATE = ['company', 'authority', 'eu', 'export'];

let problems = 0;
/** Failed rule: the first few are printed with seed and step, then only counted. @param {any} w @param {string} text */
function fail(w, text) {
  problems++;
  if (problems <= 25) ok(false, `seed ${w.seed}, sequence ${w.sequence}, step ${w.step} (${w.action}): ${text}`);
}
/** Compare two values. @param {any} w @param {unknown} got @param {unknown} want @param {string} what */
function eq(w, got, want, what) {
  if (got !== want) fail(w, `${what}: app ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
}
/** Compare amounts in cents with a tolerance. @param {any} w @param {number} got @param {number} want @param {string} what @param {number} [slack] */
function near(w, got, want, what, slack = 0) {
  if (!(Math.abs(got - want) <= slack + 1e-6)) fail(w, `${what}: app ${got / 100} €, expected ${want / 100} € (±${slack} Cent)`);
}

// ---------- World: a server with its own clock ----------
/** Berlin date of the fake time. @param {any} w @returns {string} */
const today = (w) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(w.now));
/** Set the clock of the server. @param {any} w @param {string} day YYYY-MM-DD @param {string} time HH:MM UTC */
function setClock(w, day, time) {
  w.now = Date.parse(`${day}T${time}:00Z`);
  fs.writeFileSync(w.clockFile, String(w.now - Date.now()));
}
/** Days later. @param {string} day @param {number} n @returns {string} */
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Call the API and expect a status; returns the body. @param {any} w @param {string} m @param {string} url @param {any} [body] @param {number} [status] */
async function api(w, m, url, body, status) {
  let r = await w.call(m, url, body);
  // the clock jumps further than a sign-in lasts
  if (r.status === 401 && (await w.call('POST', 'auth/login', w.account)).status === 200) r = await w.call(m, url, body);
  const want = status ?? (m === 'POST' && /reminder$|project\/\d+$|payment$|cancel$|credit-note$/.test(url) && !/payment\/\d+$/.test(url) ? 201 : 200);
  if (r.status !== want && !(status === undefined && r.status < 300)) {
    fail(w, `${m} ${url} ${JSON.stringify(body)}: status ${r.status} ${JSON.stringify(r.body)}, expected ${want}`);
  }
  return r.body;
}

/** Settings, features and customers of a new world. @param {any} w @returns {Promise<void>} */
async function setUp(w) {
  w.account = { name: 'test', password: crypto.randomBytes(9).toString('hex') };
  await w.call('POST', 'auth/setup', w.account);
  const st = await api(w, 'GET', 'settings');
  const features = { ...((st.ui || {}).features || {}), invoicing: true, customers: true, board: true, yearly_list: true, dunning: true, sales_channels: true };
  await api(w, 'PUT', 'settings', { ui: { ...(st.ui || {}), features }, quote_vat_pct: 19, biz_name: 'Muster 3D', biz_owner: 'Max Muster', biz_street: 'Werkstattweg 1',
    biz_zip: '12345', biz_city: 'Musterstadt', biz_taxno: '12/345/67890', biz_vatid: 'DE999999999', biz_email: 'rechnung@example.org', biz_phone: '01234 5678',
    biz_iban: 'DE89 3704 0044 0532 0130 00', biz_bic: 'COBADEFFXXX', biz_pay_days: 14, dun_fees: [0, 2.5, 3], sales_channels: [{ name: 'Marktplatz', pct: 6.5, fixed: 0.2 }] });
}
/** Customers of the world (in the test mode test customers, so they are created again after it). @param {any} w */
async function customers(w) {
  w.customers = {};
  for (const c of CUSTOMERS) {
    const body = { street: 'Weg 2', zip: '54321', city: 'Ort', email: `${c.key}@example.com`, ...c.body };
    w.customers[c.key] = (await api(w, 'POST', 'customers', body)).id;
  }
}

/** New server with a fresh database and clock. @param {number} seed @returns {Promise<any>} */
async function world(seed) {
  const clockFile = path.join(tempDir('lh-flow-'), 'offset');
  const preload = `--import=${pathToFileURL(path.join(TESTS, 'scale-clock-preload.mjs')).href}`;
  const s = await startServer({ args: [preload], env: { LAYERHOLM_TEST_CLOCK_FILE: clockFile } });
  const w = { s, seed, rng: randomFrom(seed), clockFile, call: client(s.H), ledgers: [], sequence: 0, step: 0, action: 'setup', now: 0 };
  setClock(w, START, '12:00');
  await setUp(w);
  return w;
}

// ---------- Random choices ----------
/** Whole number from min to max. @param {any} w @param {number} min @param {number} max @returns {number} */
const between = (w, min, max) => min + Math.floor(w.rng() * (max - min + 1));
/** One of the list. @param {any} w @param {any[]} list */
const pick = (w, list) => list[Math.floor(w.rng() * list.length)];
/** True with this probability. @param {any} w @param {number} p @returns {boolean} */
const chance = (w, p) => w.rng() < p;
/** Price in cents: small, up to 250 € (small invoice) or large; never below 30 € so that fees fit. @param {any} w @returns {number} */
const price = (w) => pick(w, [between(w, 3000, 9999), between(w, 10000, 25000), between(w, 25001, 900000), 11900, 25000, 100000]);

// ---------- Documents ----------
/** The frozen part of a document (without what moves with later bookings; `seen` is the mark over those figures). @param {any} doc @returns {string} */
const frozen = (doc) => {
  const { state, payments, related, cancelled_by, credited, seen, ...rest } = doc;
  return JSON.stringify(rest);
};
/** Net + tax = total, lines add up, tax fits the rate. @param {any} w @param {any} doc @param {number} rate @param {number} slack cents */
function checkAmounts(w, doc, rate, slack) {
  near(w, cents(doc.net) + cents(doc.tax), cents(doc.total), `${doc.no}: net + tax = total`);
  near(w, sumOf(doc.lines.map((l) => ({ v: cents(l.net) })), 'v'), cents(doc.net), `${doc.no}: sum of line nets`);
  if (doc.lines[0].total !== undefined) near(w, sumOf(doc.lines.map((l) => ({ v: cents(l.total) })), 'v'), cents(doc.total), `${doc.no}: sum of line totals`);
  near(w, cents(doc.tax), cents(doc.total) - netOfGross(cents(doc.total), rate), `${doc.no}: tax of ${rate} %`, slack);
}
/** Remember a new document: number, amounts, XML. @param {any} w @param {any} doc @returns {Promise<any>} model document */
async function record(w, doc) {
  const full = await api(w, 'GET', `invoices/${doc.id}`);
  w.docs.set(doc.id, { snapshot: frozen(full), no: doc.no });
  return { id: doc.id, no: doc.no, type: doc.type, total: cents(doc.total), net: cents(doc.net), tax: cents(doc.tax), date: doc.date,
    prepaid: !!full.paid_on, part: cents(full.prepaid || 0) };
}

/** Tax set-up of one sequence: small business, tax-free abroad or a rate. @param {any} w @returns {Promise<any>} */
async function taxSetUp(w) {
  const small = chance(w, 0.15);
  await api(w, 'PUT', 'settings', { biz_small: small ? '1' : '' });
  const customer = pick(w, CUSTOMERS).key;
  const abroad = !small && (customer === 'eu' || customer === 'export');
  const rate = small || abroad ? 0 : pick(w, [19, 19, 7, 5.5, 16]);
  return { small, customer, rate, abroad };
}
/** Project with price, pieces and sometimes packaging and channel. @param {any} w @param {any} tax @returns {Promise<any>} */
async function newProject(w, tax) {
  const total = price(w), qty = pick(w, [1, 1, 3, 7, between(w, 2, 40)]);
  const name = `Teil ${w.sequence} ${pick(w, ['Halter', 'Gehäuse', 'Zahnrad'])}`;
  const p = await api(w, 'POST', 'projects', { name });
  const extras = chance(w, 0.3) ? { quote_packaging: euros(between(w, 100, 600)), quote_channel: chance(w, 0.5) ? 'Marktplatz' : '' } : {};
  const early = chance(w, 0.1);
  await api(w, 'PUT', `projects/${p.id}`, { name, customer_id: w.customers[tax.customer], price_agreed: euros(total), quote_qty: qty, ...extras,
    ...(early ? { paid: true } : {}) });
  return { id: p.id, total, name, early };
}
/** Offer of the project: the agreed price, tax of this set-up, lines adding up. @param {any} w @param {any} tax @param {any} project */
async function checkOffer(w, tax, project) {
  const offer = await api(w, 'POST', `invoices/quote/${project.id}`, tax.rate ? { vat: tax.rate } : {}, 200);
  near(w, cents(offer.total), project.total, 'offer total = agreed price');
  checkAmounts(w, offer, tax.rate, 0);
}
/** Issue the invoice and start its ledger. @param {any} w @param {any} tax @param {any} project @returns {Promise<any>} */
async function issue(w, tax, project) {
  const doc = await api(w, 'POST', `invoices/project/${project.id}`, tax.rate ? { vat: tax.rate, service_date: today(w) } : {});
  near(w, cents(doc.total), project.total, `${doc.no}: invoice total = agreed price`);
  eq(w, doc.date, today(w), `${doc.no}: date`);
  eq(w, doc.due_date, addDays(today(w), 14), `${doc.no}: due date`);
  eq(w, doc.tax_mode, tax.small ? 'E' : tax.abroad ? (tax.customer === 'eu' ? 'K' : 'G') : 'S', `${doc.no}: tax mode`);
  checkAmounts(w, doc, tax.rate, 0);
  const inv = { ...await record(w, doc), due: doc.due_date };
  const kept = w.ledgers.filter((l) => l.project === project.id && l.cancelled && l.keepFees);
  const retained = kept.reduce((sum, l) => sum + sumOf(l.dunnings, 'fee'), 0);
  const l = { inv, rate: tax.rate, corrections: [], cancelled: false, keepFees: false, pays: [], dunnings: [], retained, kind: tax.customer,
    test: w.test, project: project.id };
  if (project.early) await earlyPayment(w, l);
  await takeOver(w, l);
  w.ledgers.push(l);
  return l;
}
/** A project marked paid before the invoice: the app books the payment itself. @param {any} w @param {any} l */
async function earlyPayment(w, l) {
  const [p] = (await api(w, 'GET', `invoices/${l.inv.id}`)).payments;
  if (!p) { fail(w, `${l.inv.no}: no payment for the project marked paid`); return; }
  l.pays.push({ id: p.id, date: p.date, amount: cents(p.amount), doc: l.inv.id, reversedOf: null, at: 0 });
}

/** Money kept on cancelled invoices of the project moves to the new one: refunded there and paid here, dated today. @param {any} w @param {any} l */
async function takeOver(w, l) {
  const moves = [];
  let rest = l.inv.total;
  for (const old of w.ledgers.filter((x) => x.project === l.project && x.cancelled)) {
    const s = stateOf(old, today(w)), kept = s.paid - s.refunded - (old.keepFees ? sumOf(old.dunnings, 'fee') : 0);
    const amount = Math.min(kept, rest);
    if (amount <= 0) continue;
    rest -= amount;
    moves.push({ old, amount, back: old.corrections.find((c) => c.type === 'cancellation') });
  }
  const moved = sumOf(moves, 'amount');
  if (!l.inv.prepaid) eq(w, l.inv.part, moved, `${l.inv.no}: money named as received`);
  if (!moves.length) return;
  const booked = (await api(w, 'GET', `invoices/${l.inv.id}`)).payments;
  eq(w, booked.map((p) => cents(p.amount)).join(), moves.map((m) => m.amount).join(), `${l.inv.no}: money taken over`);
  moves.forEach((m, i) => {
    const entry = { date: today(w), amount: m.amount, reversedOf: null, at: 0 };
    l.pays.push({ ...entry, id: booked[i]?.id ?? 0, doc: l.inv.id });
    m.old.pays.push({ ...entry, id: 0, doc: m.back.id });
  });
}

// ---------- Actions ----------
/** Was the same payment booked a moment ago (double click guard, 10 s)? @param {any} l @param {number} doc @param {number} amount @param {string} date */
const justBooked = (l, doc, amount, date) => l.pays.some((p) => p.doc === doc && p.amount === amount && p.date === date && p.reversedOf === null
  && !l.pays.some((r) => r.reversedOf === p.id) && Date.now() - p.at < 9000);
/** Book a payment; the model says whether the app must take it. @param {any} w @param {any} l @param {number} doc @param {number} amount @param {number} limit */
async function book(w, l, doc, amount, limit) {
  const date = chance(w, 0.6) ? today(w) : addDays(today(w), -between(w, 0, 20));
  const status = amount <= 0 || amount > limit ? 400 : justBooked(l, doc, amount, date) ? 409 : 201;
  const rows = await api(w, 'POST', `invoices/${doc}/payment`, { amount: euros(amount), date }, status);
  if (status !== 201 || !Array.isArray(rows)) return;
  l.pays.push({ id: Math.max(...rows.map((r) => r.id)), date, amount, doc, reversedOf: null, at: Date.now() });
}
/** Payment on the invoice: part, exact claim, too much or a random amount. @param {any} w @param {any} l */
async function pay(w, l) {
  const s = stateOf(l, today(w)), claim = s.open + s.feesOpen;
  const amount = pick(w, [claim, claim, Math.ceil(claim / 3), claim + 1, between(w, 1, Math.max(1, claim)), s.open]);
  await book(w, l, l.inv.id, amount, claim);
}
/** Money back on a correction document. @param {any} w @param {any} l */
async function refund(w, l) {
  if (!l.corrections.length) return pay(w, l);
  const doc = pick(w, l.corrections), s = stateOf(l, today(w));
  const full = doc.type === 'cancellation';
  const limit = full ? s.refundDue : Math.max(0, Math.min(s.refundDue, doc.total - paidOnDoc(l, doc.id)));
  const amount = pick(w, [limit, limit, limit + 1, Math.ceil(limit / 2), s.refundDue]);
  await book(w, l, doc.id, amount, limit);
}
/** Take a payment back by a counter entry. @param {any} w @param {any} l */
async function reverse(w, l) {
  const open = l.pays.filter((p) => p.amount > 0 && p.reversedOf === null && p.at !== 0 && !l.pays.some((r) => r.reversedOf === p.id));
  if (!open.length) return pay(w, l);
  const p = pick(w, open), s = stateOf(l, today(w));
  const chosen = chance(w, 0.3) ? today(w) : undefined;
  const tooEarly = chosen !== undefined && chosen < p.date;
  const blocked = p.doc === l.inv.id && s.paid - p.amount < s.refunded;
  const status = blocked ? 409 : tooEarly ? 400 : 200;
  const rows = await api(w, 'POST', `invoices/payment/${p.id}`, { reason: 'Irrtum', ...(chosen ? { date: chosen } : {}) }, status);
  if (status !== 200 || !Array.isArray(rows)) return;
  l.pays.push({ id: Math.max(...rows.map((r) => r.id)), date: chosen || p.date, amount: -p.amount, doc: p.doc, reversedOf: p.id, at: Date.now() });
}
/** Credit note: a part, everything or too much. @param {any} w @param {any} l */
async function creditNote(w, l) {
  const rest = l.inv.total - sumOf(l.corrections, 'total');
  const amount = pick(w, [between(w, 1, Math.max(1, rest - 1)), Math.ceil(rest / 10), 100, rest, rest + 1]);
  const status = l.cancelled ? 409 : amount > 0 && amount < rest ? 201 : 400;
  const doc = await api(w, 'POST', `invoices/${l.inv.id}/credit-note`, { amount: euros(amount), reason: `Nachlass ${w.step}` }, status);
  if (status !== 201 || !doc.id) return;
  near(w, cents(doc.total), amount, `${doc.no}: credit note total`);
  checkAmounts(w, doc, l.rate, 0);
  l.corrections.push(await record(w, doc));
}
/** Cancellation: the rest after the credit notes; net and tax may differ by 1 to 2 cents from the difference. @param {any} w @param {any} l */
async function cancel(w, l) {
  const keep = chance(w, 0.4), status = l.cancelled ? 409 : 201;
  const doc = await api(w, 'POST', `invoices/${l.inv.id}/cancel`, { reason: 'Test', keep_fees: keep }, status);
  if (status !== 201 || !doc.id) return;
  const credits = l.corrections;
  near(w, cents(doc.total), l.inv.total - sumOf(credits, 'total'), `${doc.no}: cancels the rest`);
  near(w, cents(doc.net), l.inv.net - sumOf(credits, 'net'), `${doc.no}: net of the rest`, credits.length ? 2 : 0);
  near(w, cents(doc.tax), l.inv.tax - sumOf(credits, 'tax'), `${doc.no}: tax of the rest`, credits.length ? 2 : 0);
  checkAmounts(w, doc, l.rate, 2);
  l.corrections.push(await record(w, doc));
  Object.assign(l, { cancelled: true, keepFees: keep });
}
/** Highest dunning fee the rules allow on this level. @param {any} l @param {number} level @returns {number} */
function feeLimit(l, level) {
  if (level === 1) return 0;
  const earlier = sumOf(l.dunnings.filter((d) => d.level < level), 'fee') + l.retained;
  if (KINDS_WITH_FLAT_RATE.includes(l.kind)) return earlier > 0 ? 0 : 4000;
  return Math.max(0, 500 - earlier);
}
/** Next dunning level with a fee up to (or above) the limit. @param {any} w @param {any} l */
async function dun(w, l) {
  const level = l.dunnings.length + 1, s = stateOf(l, today(w));
  const max = level <= 3 ? feeLimit(l, level) : 0;
  const fee = pick(w, [max, max, Math.floor(max / 2), max + 1, 0]);
  const allowed = !l.cancelled && s.open > 0 && (l.test || l.inv.due < today(w)) && level <= 3 && fee <= max;
  const row = await api(w, 'POST', `invoices/${l.inv.id}/reminder`, { fee: euros(fee), ...(level <= 3 ? { level } : {}) }, allowed ? 201 : 400);
  if (!allowed || !row.id) return;
  near(w, cents(row.open_amount), s.open, 'open amount on the reminder');
  eq(w, row.date, today(w), 'date of the reminder');
  l.dunnings.push({ level, fee, date: row.date, id: row.id, open: s.open });
}
/** Days pass, sometimes to the turn of the year shortly after midnight German time. @param {any} w */
async function passTime(w) {
  const now = today(w), eve = `${now.slice(0, 4)}-12-31`;
  if (now >= '2029-01-01') return;
  if (chance(w, 0.12) && now < eve) return setClock(w, eve, pick(w, ['22:30', '23:30']));
  setClock(w, addDays(now, pick(w, [1, 2, 7, 13, 14, 15, 16, 30, 45])), pick(w, ['12:00', '12:00', '23:30', '22:30']));
}

const ACTIONS = [pay, pay, pay, pay, refund, refund, reverse, creditNote, creditNote, cancel, dun, dun, passTime, passTime];

// ---------- Rules after every step ----------
/** Status of the invoice and of its corrections as the app shows them. @param {any} w @param {any} l */
async function checkState(w, l) {
  const got = await api(w, 'GET', `invoices/${l.inv.id}`), s = stateOf(l, today(w)), a = got.state;
  eq(w, a.status, s.status, `${l.inv.no}: status`);
  const amounts = { open: s.open, paid: s.paid, due: s.due, refunded: s.refunded, refund_due: s.refundDue, fees: s.fees, fees_open: s.feesOpen };
  for (const [field, want] of Object.entries(amounts)) {
    near(w, cents(a[field]), want, `${l.inv.no}: ${field}`);
  }
  near(w, cents(got.credited), sumOf(l.corrections.filter((c) => c.type === 'credit_note'), 'total'), `${l.inv.no}: credited`);
  eq(w, frozen(got), w.docs.get(l.inv.id).snapshot, `${l.inv.no}: issued document unchanged`);
  for (const c of l.corrections) await checkCorrection(w, l, c, s);
}
/** A correction document: unchanged, and what can still be refunded on it. @param {any} w @param {any} l @param {any} c @param {any} s */
async function checkCorrection(w, l, c, s) {
  const got = await api(w, 'GET', `invoices/${c.id}`);
  eq(w, frozen(got), w.docs.get(c.id).snapshot, `${c.no}: issued document unchanged`);
  const limit = c.type === 'cancellation' ? s.refundDue : Math.max(0, Math.min(s.refundDue, c.total - paidOnDoc(l, c.id)));
  near(w, cents(got.state.refund_due), limit, `${c.no}: still refundable`);
}
/** "paid" on the project follows the current invoice. @param {any} w @param {any} project */
async function checkProject(w, project) {
  const mine = w.ledgers.filter((l) => l.project === project.id);
  const current = mine[mine.length - 1];
  const row = (await api(w, 'GET', 'projects')).find((p) => p.id === project.id);
  const s = stateOf(current, today(w));
  if (!current.cancelled && current.pays.length) eq(w, !!row.paid, s.status === 'paid' || s.status === 'refund_due', `${current.inv.no}: project marked paid`);
  eq(w, row.invoice_no, current.cancelled ? null : current.inv.no, 'invoice number on the project');
}

// ---------- One sequence ----------
/** One project from offer to whatever happens to its invoices. @param {any} w */
async function sequence(w) {
  Object.assign(w, { sequence: w.sequence + 1, step: 0, action: 'issue' });
  const tax = await taxSetUp(w), project = await newProject(w, tax);
  await checkOffer(w, tax, project);
  let l = await issue(w, tax, project);
  await checkState(w, l);
  const steps = between(w, 5, 14);
  for (w.step = 1; w.step <= steps; w.step++) {
    const action = pick(w, ACTIONS);
    w.action = action.name;
    await action(w, l);
    await checkState(w, l);
    if (l.cancelled && chance(w, 0.2)) l = await reissue(w, tax, project);
  }
  await checkProject(w, project);
  await checkFiles(w, project);
}
/** After a cancellation a new invoice for the same project. @param {any} w @param {any} tax @param {any} project */
async function reissue(w, tax, project) {
  w.action = 'reissue';
  const l = await issue(w, tax, { ...project, early: false });
  await checkState(w, l);
  return l;
}

// ---------- The same amounts everywhere ----------
/** Value of the first element with this name in an XML text, in cents. @param {string} xml @param {string} tag @returns {number} */
const xmlCents = (xml, tag) => cents(new RegExp(`<${tag}(?: [^>]*)?>([^<]+)<`).exec(xml)?.[1] ?? NaN);
/** XML (XRechnung) and CII (ZUGFeRD) name the amounts of the document. @param {any} w @param {any} doc */
async function checkXml(w, doc) {
  const ubl = await api(w, 'GET', `invoices/${doc.id}/xml`);
  if (doc.prepaid) near(w, xmlCents(ubl, 'cbc:PrepaidAmount'), doc.total, `${doc.no}: XRechnung PrepaidAmount`);
  const due = doc.prepaid ? 0 : doc.total - (doc.part || 0);
  for (const [tag, want] of [['cbc:PayableAmount', due], ['cbc:TaxAmount', doc.tax], ['cbc:TaxExclusiveAmount', doc.net], ['cbc:TaxInclusiveAmount', doc.total]]) {
    near(w, xmlCents(ubl, tag), want, `${doc.no}: XRechnung ${tag}`);
  }
  const cii = await api(w, 'GET', `invoices/${doc.id}/cii`);
  for (const [tag, want] of [['ram:GrandTotalAmount', doc.total], ['ram:TaxTotalAmount', doc.tax], ['ram:TaxBasisTotalAmount', doc.net]]) {
    near(w, xmlCents(cii, tag), want, `${doc.no}: ZUGFeRD ${tag}`);
  }
}
/** Text of a PDF answer. @param {any} w @param {string} url @returns {Promise<string>} */
async function pdfText(w, url) {
  const r = await w.call('GET', url);
  const file = path.join(path.dirname(w.clockFile), 'doc.pdf');
  fs.writeFileSync(file, r.buf);
  return spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8', timeout: 30_000 }).stdout;
}
/** 1.234,50 as receipts write it. @param {number} c @returns {string} */
const thousands = (c) => euroText(c).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** The PDF of a document and of its last reminder name the totals. @param {any} w @param {any} l */
async function checkPdf(w, l) {
  const doc = pick(w, [l.inv, ...l.corrections]);
  const text = await pdfText(w, `invoices/${doc.id}/pdf`);
  if (!text.includes(thousands(doc.total))) fail(w, `${doc.no}: PDF does not name ${thousands(doc.total)}`);
  const last = l.dunnings[l.dunnings.length - 1];
  if (!last) return;
  const total = last.open + sumOf(l.dunnings.filter((d) => d.level <= last.level), 'fee');
  if (!(await pdfText(w, `invoices/reminder/${last.id}/pdf`)).includes(thousands(total))) fail(w, `${l.inv.no}: reminder PDF does not name ${thousands(total)}`);
}
/** XML, CII and sometimes PDF of the documents of one project. @param {any} w @param {any} project */
async function checkFiles(w, project) {
  w.action = 'files';
  for (const l of w.ledgers.filter((x) => x.project === project.id)) {
    for (const doc of [l.inv, ...l.corrections]) await checkXml(w, doc);
    if (PDF_TOOL && chance(w, 0.2)) await checkPdf(w, l);
  }
}

// ---------- End of a world: ledger, CSV, annual list, numbers ----------
/** Rows of the app CSV (semicolon; quoted fields without semicolons in these data). @param {string} text @returns {string[][]} */
const csvRows = (text) => text.replace(/^﻿/, '').split('\r\n').map((line) => line.split(';'));
/** Ledger of the app against the model: rows, sums. @param {any} w @param {any[]} all ledgers */
async function checkLedger(w, all) {
  const book = await api(w, 'GET', 'invoices/ledger'), now = today(w);
  const rows = new Map(book.list.map((r) => [r.id, r]));
  eq(w, rows.size, all.reduce((n, l) => n + 1 + l.corrections.length, 0), 'ledger: number of documents');
  const states = all.map((l) => ({ l, s: stateOf(l, now) }));
  for (const { l, s } of states) {
    eq(w, rows.get(l.inv.id)?.status, s.status, `ledger ${l.inv.no}: status`);
    near(w, cents(rows.get(l.inv.id)?.open), s.open, `ledger ${l.inv.no}: open`);
    near(w, cents(rows.get(l.inv.id)?.paid), s.paid, `ledger ${l.inv.no}: paid`);
  }
  /** Total over all invoices. @param {(x: any) => number} fn @returns {number} */
  const sum = (fn) => states.reduce((total, x) => total + fn(x), 0);
  near(w, cents(book.sums.invoiced), sum(({ l }) => l.inv.total), 'ledger sum invoiced');
  near(w, cents(book.sums.credits), sum(({ l }) => sumOf(l.corrections, 'total')), 'ledger sum of corrections');
  near(w, cents(book.sums.paid), sum(({ s }) => s.paid - s.refunded), 'ledger sum paid');
  near(w, cents(book.sums.open), sum(({ s }) => s.open), 'ledger sum open');
  near(w, cents(book.sums.overdue), sum(({ s }) => (s.status === 'overdue' ? s.open : 0)), 'ledger sum overdue');
}
/** The columns of the CSV add up to the same as the ledger. @param {any} w @param {any[]} all */
async function checkCsv(w, all) {
  const rows = csvRows(await api(w, 'GET', 'invoices/ledger.csv')).slice(1);
  /** Sum of one column in cents. @param {number} i @returns {number} */
  const column = (i) => rows.reduce((total, r) => total + cents(Number(String(r[i]).replace(',', '.'))), 0);
  const now = today(w), net = (/** @type {any} */ l) => (l.cancelled ? 0 : l.inv.total - sumOf(l.corrections, 'total'));
  near(w, column(7), all.reduce((t, l) => t + net(l), 0), 'CSV: sum of amounts');
  near(w, column(8), all.reduce((t, l) => t + stateOf(l, now).paid - stateOf(l, now).refunded, 0), 'CSV: sum of paid');
  near(w, column(9), all.reduce((t, l) => t + stateOf(l, now).open, 0), 'CSV: sum of open');
}
/** Orders without a valid invoice: the agreed price less the money kept on their cancelled invoices, undone once money came in on one. @param {any} w @param {any[]} all */
async function looseOrders(w, all) {
  const now = today(w), rows = await api(w, 'GET', 'projects');
  /** Money a cancelled invoice keeps, without the dunning fee. @param {any} l */
  const kept = (l) => Math.max(0, stateOf(l, now).paid - stateOf(l, now).refunded - (l.keepFees ? sumOf(l.dunnings, 'fee') : 0));
  /** Nothing is owed any more: money came in on a cancelled invoice. @param {number} id */
  const undone = (id) => all.some((l) => l.project === id && paidOnDoc(l, l.inv.id) > 0);
  return rows.filter((p) => !all.some((l) => l.project === p.id && !l.cancelled)).map((p) => ({ customer: p.customer_id, paid: !!p.paid,
    owed: !p.paid && !undone(p.id),
    year: String(p.paid_at || '').slice(0, 4),
    v: Math.max(0, cents(p.price_agreed || 0) - all.filter((l) => l.project === p.id).reduce((t, l) => t + kept(l), 0)) })).filter((p) => p.v > 0);
}
/** Sums per customer. @param {any} w @param {any[]} all */
async function checkCustomers(w, all) {
  const list = await api(w, 'GET', 'sales/customers'), now = today(w), loose = await looseOrders(w, all);
  for (const [key, id] of Object.entries(w.customers)) {
    const mine = all.filter((l) => l.kind === key), row = list.find((c) => c.id === id);
    const own = loose.filter((p) => p.customer === id);
    near(w, cents(row.revenue), mine.reduce((t, l) => t + stateOf(l, now).paid - stateOf(l, now).refunded, sumOf(own.filter((p) => p.paid), 'v')),
      `customer ${key}: revenue`);
    near(w, cents(row.open), mine.reduce((t, l) => t + stateOf(l, now).open, sumOf(own.filter((p) => p.owed), 'v')), `customer ${key}: open`);
  }
}
/** Income rows of the annual lists of all years. @param {any} w @returns {Promise<Array<{ year: string, amount: number, tax: number, text: string }>>} */
async function incomeRows(w) {
  const out = [];
  // "paid on" comes from the database clock, which is the real one here: start there when it is before the world
  for (let year = Math.min(2027, new Date().getFullYear()); year <= Number(today(w).slice(0, 4)); year++) {
    const text = await api(w, 'GET', `sales/year.csv?year=${year}`);
    for (const r of csvRows(text).filter((x) => String(x[1]).startsWith('Einnahme'))) {
      out.push({ year: String(year), amount: cents(Number(r[4].replace(',', '.'))), tax: cents(Number(r[5].replace(',', '.'))), kind: r[2], text: r[3] });
    }
    if (!w.test && /TEST-/.test(text)) fail(w, `annual list ${year} names a test document`);
  }
  return out;
}
/** Money per year = payments dated in it; the VAT of each invoice over all years = VAT of the money that stays. @param {any} w @param {any[]} all */
async function checkYearList(w, all) {
  const rows = await incomeRows(w);
  const signed = all.flatMap((l) => l.pays.map((p) => ({ year: p.date.slice(0, 4), v: p.doc === l.inv.id ? p.amount : -p.amount })));
  signed.push(...(await looseOrders(w, all)).filter((p) => p.paid));
  for (const year of new Set([...signed.map((p) => p.year), ...rows.map((r) => r.year)])) {
    near(w, sumOf(rows.filter((r) => r.year === year), 'amount'), sumOf(signed.filter((p) => p.year === year), 'v'), `annual list ${year}: money`);
  }
  for (const l of all) {
    const numbers = [l.inv.no, ...l.corrections.map((c) => c.no)];
    const tax = sumOf(rows.filter((r) => numbers.some((n) => new RegExp(`(Rechnung|Gutschrift|Stornorechnung) ${n}\\b`).test(r.text))), 'tax');
    near(w, tax, Math.round(taxOfKeptMoney(l)), `annual list: VAT of all money of ${l.inv.no}`, 2);
  }
}
/** Numbers: per year from 001 without gap or duplicate; test documents have their own range. @param {any} w @param {any[]} all */
function checkNumbers(w, all) {
  const groups = new Map();
  for (const doc of all.flatMap((l) => [l.inv, ...l.corrections])) {
    const m = /^(TEST-)?(\d{4})-(\d{3,})$/.exec(doc.no);
    eq(w, !!m?.[1], w.test, `${doc.no}: test mark in the number`);
    eq(w, m?.[2], doc.date.slice(0, 4), `${doc.no}: year of the number`);
    groups.set(m?.[2], [...(groups.get(m?.[2]) || []), Number(m?.[3])]);
  }
  for (const [year, list] of groups) eq(w, list.sort((a, b) => a - b).join(), list.map((_, i) => i + 1).join(), `numbers of ${year} without gap`);
}
/** Everything that must hold over all documents of a phase. @param {any} w */
async function checkPhase(w) {
  Object.assign(w, { step: 0, action: w.test ? 'end of test mode' : 'end of world' });
  const all = w.ledgers;
  if (!w.test) await checkLedger(w, all);
  if (!w.test) await checkCsv(w, all);
  if (!w.test) await checkCustomers(w, all);
  if (!w.test) await checkYearList(w, all);
  else eq(w, (await incomeRows(w)).filter((r) => r.kind !== 'Projekt').length, 0, 'annual list during the test: income rows of documents');
  checkNumbers(w, all);
}

/** Some sequences; `test` = in the test mode, which is finished again afterwards. @param {any} w @param {number} n @param {boolean} test */
async function phase(w, n, test) {
  Object.assign(w, { test, ledgers: [], docs: new Map() });
  if (test) await api(w, 'POST', 'invoices/test-mode', { action: 'start' }, 200);
  await customers(w);
  for (let i = 0; i < n; i++) await sequence(w);
  await checkPhase(w);
  if (!test) return;
  await api(w, 'POST', 'invoices/test-mode', { action: 'finish', confirm: true }, 200);
  eq(w, (await api(w, 'GET', 'invoices/ledger')).list.length, 0, 'ledger after the test mode');
}

/** One world with a test phase and a real phase; its own seed makes it repeatable alone. @param {number} seed @param {number} n */
async function runWorld(seed, n) {
  const w = await world(seed);
  const before = problems, t0 = performance.now();
  try {
    const tested = Math.min(5, n - 1);
    await phase(w, tested, true);
    await phase(w, n - tested, false);
  } catch (e) { fail(w, `${e.message} ${e.stack?.split('\n')[1] || ''}`); } finally { await w.s.stop(); }
  ok(problems === before, `world with seed ${seed}: ${n} sequences, ${problems - before} broken rules, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

if (!PDF_TOOL) skip('pdftotext fehlt (apt install poppler-utils) – Beträge in den PDFs ausgelassen');
for (let done = 0, i = 0; done < COUNT; done += PER_WORLD, i++) await runWorld(SEED + i, Math.min(PER_WORLD, COUNT - done));
console.log(`seed ${SEED}, ${COUNT} sequences, ${problems} broken rules`);
