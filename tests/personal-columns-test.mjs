// Guard for personal data: every column of the tables below says whether the access request (Art. 15) shows it and what deleting the person does with
// it. A new column without a decision turns this red. The decisions are then checked against the app: every text column is filled with a marker.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, APP_URL } from './helpers.mjs';

const { createSales } = await import(`${APP_URL}/lib/billing/sales.js`);
const { guestInfo } = await import(`${APP_URL}/lib/guests/guest-info.js`);
const { infoWork } = await import(`${APP_URL}/lib/guests/customer-info.js`);
const { guestDataRemove } = await import(`${APP_URL}/lib/guests/guest-data.js`);
const { WISH_GATEWAY_COLUMNS } = await import(`${APP_URL}/lib/gateway/gateway-wishes.js`);
const { HttpError } = await import('./unit/http-fakes.mjs');

/** Decisions: the access request shows the column / deleting empties or replaces it. Every other text is the reason why not. */
const SHOWN = 'shown', GONE = 'gone';
/** Reasons that repeat. */
const KEY = 'internal number, names nobody', CALC = 'internal calculation of the workshop', STATE = 'internal state of the app';
const ROW = 'the whole row is deleted', OWN = 'own entry of the workshop, names nobody', RECEIPT = 'belongs to a receipt, retention duty';
const SECRET = 'secret, never handed out', PARCEL = 'no free text about the person';
/** The pairs as an object of columns. @param {Record<string, [string, ...string[]]>} rows @returns {Record<string, string[]>} */
const table = (rows) => rows;

/** customers: [access request, anonymizing] */
const CUSTOMERS = table({
  id: [KEY, KEY], name: [SHOWN, GONE], contact_person: [SHOWN, GONE], contact: [SHOWN, GONE], street: [SHOWN, GONE], zip: [SHOWN, GONE], city: [SHOWN, GONE],
  country: [SHOWN, GONE], address: [SHOWN, GONE], email: [SHOWN, GONE], phone: [SHOWN, GONE], vat_id: [SHOWN, GONE], buyer_ref: [SHOWN, GONE],
  notes: [SHOWN, GONE], created_at: [SHOWN, 'date of the entry'], customer_no: [SHOWN, 'number on the receipts, retention duty'],
  is_test: [STATE, STATE], vat_pct: [SHOWN, OWN], customer_type: ['shown as a German word', OWN],
});
/** projects: [access request customer, access request guest, anonymizing the customer, deleting the guest] */
const PROJECTS = table({
  id: [KEY, KEY, KEY, KEY], name: [SHOWN, SHOWN, GONE, GONE], notes: [SHOWN, CALC, GONE, GONE], person: [SHOWN, SHOWN, GONE, GONE],
  quote_for: [SHOWN, CALC, GONE, GONE], public_token: ['shown as yes or no (guest_link)', SECRET, GONE, GONE], stage: [SHOWN, SHOWN, STATE, STATE],
  created_at: [SHOWN, SHOWN, 'date of the order', 'date of the order'], due_date: [SHOWN, CALC, OWN, OWN], price_agreed: [SHOWN, CALC, OWN, OWN],
  paid: [SHOWN, CALC, RECEIPT, RECEIPT], invoice_no: [SHOWN, RECEIPT, RECEIPT, RECEIPT], handover: [SHOWN, CALC, PARCEL, PARCEL],
  closed: [STATE, CALC, STATE, STATE], stage_before_finish: [STATE, STATE, STATE, STATE], show_board: [STATE, STATE, STATE, STATE],
  customer_id: [KEY, KEY, KEY, KEY], margin_pct: [CALC, CALC, OWN, OWN], quote_qty: [CALC, CALC, OWN, OWN], quote_labor_h: [CALC, CALC, OWN, OWN],
  quote_rate: [CALC, CALC, OWN, OWN], quote_extra: [CALC, CALC, OWN, OWN], quote_vat: [CALC, CALC, OWN, OWN], quote_round: [CALC, CALC, OWN, OWN],
  quote_basis: [CALC, CALC, OWN, OWN], quote_channel: [CALC, CALC, OWN, OWN], quote_packaging: [CALC, CALC, OWN, OWN],
  invoice_date: ['on the receipt, listed under receipts', RECEIPT, RECEIPT, RECEIPT], invoice_data: ['on the receipt, listed under receipts', RECEIPT, RECEIPT, RECEIPT],
  paid_at: ['payments are listed with their receipts', RECEIPT, RECEIPT, RECEIPT],
  paid_channel: ['fee rates of the sales channel, kept at payment', CALC, OWN, OWN],
});
/** overhead_contributions: [access request customer, anonymizing and deleting] */
const CONTRIBUTIONS = table({
  id: [KEY, KEY], project_id: [KEY, KEY], date: [SHOWN, 'date of the booking'], amount: [SHOWN, 'money of the workshop, stays in the books'],
  person: [SHOWN, GONE], note: [SHOWN, GONE], created_at: ['date of the entry, the booking date is shown', 'date of the entry'],
});
/** users with role guest: [access request] (deleting the guest removes the row) */
const USERS = table({
  id: [KEY], name: [SHOWN], created_at: [SHOWN], last_login: [SHOWN], blocked_at: [SHOWN], extended_at: [SHOWN], permanent: [SHOWN], role: ['says guest, in the title'],
  pass: [SECRET], totp_secret: [SECRET], totp_pending: [SECRET], totp_last: [SECRET], recovery: [SECRET], password_strong: [STATE], rights: [STATE],
});
/** gateway_guests: [access request] */
const GATEWAY_GUESTS = table({
  user_id: [KEY], status: [SHOWN], expires_at: [SHOWN], permanent: [SHOWN], account_created_at: [SHOWN], invitation_until: [SHOWN], account_days: [SHOWN],
  account_id: [KEY], token_hash: [SECRET],
});
/** wishes: [access request] (deleting the guest removes the row) */
const WISHES = table({
  id: [KEY], user_id: [KEY], user_name: ['the account name, shown under account'], title: [SHOWN], link: [SHOWN], color: [SHOWN], color_hex: [SHOWN],
  material: [SHOWN], qty: [SHOWN], note: [SHOWN], purpose: [SHOWN], status: [SHOWN], answer: [SHOWN], guest_reply: [SHOWN], guest_reply_at: [SHOWN],
  created_at: [SHOWN], updated_at: [SHOWN], file_name: [SHOWN], file_size: [SHOWN], file_state: [SHOWN], file_note: [SHOWN], entered_by_workshop: [SHOWN],
  more_colors: [SHOWN], wanted_by: [SHOWN], appointment_day: [SHOWN], appointment_time: [SHOWN], appointment_by: [SHOWN], appointment_state: [SHOWN],
  pickup_hint: [SHOWN], ready_for_pickup: [SHOWN], reject_reason: [SHOWN], photo: ['shown as yes or no, the file sits on the wish'],
  finished_photo: ['shown as yes or no, the file sits on the wish'], finished_photo_sent: [STATE], project_id: [KEY], model_id: [KEY], planned_id: [KEY],
  link_id: [KEY], public_token: [SECRET], guest_hint: [STATE], seen: [STATE], model_from_wish: [STATE], file_kind: [STATE], guest_read_until: [STATE],
  workshop_read_until: [STATE], gateway_ref: [KEY], gateway_rev: [STATE], gateway_sent: [STATE], gateway_msg_until: [STATE], gateway_guest_msg_until: [STATE],
});
/** wish_parts and wish_messages: [access request] (deleting the guest removes the rows) */
const PARTS = table({
  id: [KEY], wish_id: [KEY], qty: [SHOWN], material: [SHOWN], color: [SHOWN], color_hex: [SHOWN], done_qty: [SHOWN], position: [STATE], reprint: [STATE], given_up: [STATE],
});
const MESSAGES = table({ id: [KEY], wish_id: [KEY], sender: [SHOWN], text: [SHOWN], created_at: [SHOWN], kind: [STATE], gateway_id: [KEY] });
const DECISIONS = { customers: CUSTOMERS, projects: PROJECTS, overhead_contributions: CONTRIBUTIONS, users: USERS, gateway_guests: GATEWAY_GUESTS, wishes: WISHES,
  wish_parts: PARTS, wish_messages: MESSAGES };
/** What to do for a new column, per table. */
const TODO = 'add the decision in tests/personal-columns-test.mjs; "shown" also needs the list of the access request (CUST_FIELDS in lib/billing/sales.js, '
  + 'the SELECT in dsgvoInfo, WISH_COLUMNS in lib/guests/guest-info.js, lib/guests/customer-info.js), "gone" also needs the deletion (customerAnonymizeDb, '
  + 'lib/guests/guest-workshop.js, lib/db/project-texts.js)';

const server = await startServer({ keepData: true });
await server.stop();
const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
db.exec('PRAGMA foreign_keys = OFF');
/** Columns of a table. @param {string} t @returns {Array<{ name: string, type: string }>} */
const columnsOf = (t) => /** @type {any[]} */ (db.prepare(`PRAGMA table_info(${t})`).all());
for (const [name, type] of WISH_GATEWAY_COLUMNS) if (!columnsOf('wishes').some((c) => c.name === name)) db.exec(`ALTER TABLE wishes ADD COLUMN ${name} ${type}`);

for (const [t, decided] of Object.entries(DECISIONS)) {
  const present = columnsOf(t).map((c) => c.name);
  const open = present.filter((c) => !decided[c]), stale = Object.keys(decided).filter((c) => !present.includes(c));
  ok(!open.length, `${t}: every column has a decision${open.length ? `. Missing: ${open.join(' ')}. Decide: ${TODO}` : ''}`);
  ok(!stale.length, `${t}: no decision for a column that does not exist${stale.length ? `: ${stale.join(' ')}` : ''}`);
}

const PERSON = 'Gisela Wacholder';
/** The marker in a text column. @param {string} t @param {string} c @returns {string} */
const mark = (t, c) => `${PERSON} m:${t}.${c}`;
/** Columns that the fixtures fill with a value the app understands instead of the marker. */
const PLAIN = { 'customers.name': PERSON, 'users.name': PERSON, 'projects.stage': 'printing' };
/** One row with every text column filled. @param {string} t @param {Record<string, unknown>} values @returns {number} */
function fill(t, values) {
  const row = {};
  for (const c of columnsOf(t)) if (/TEXT/i.test(c.type)) row[c.name] = mark(t, c.name);
  Object.assign(row, values);
  const keys = Object.keys(row);
  return Number(db.prepare(`INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k])).lastInsertRowid);
}
/** Text columns with this decision. @param {string} t @param {number} at @param {string} word @returns {string[]} */
const decidedAs = (t, at, word) => columnsOf(t).filter((c) => /TEXT/i.test(c.type) && DECISIONS[t][c.name]?.[at] === word).map((c) => c.name);
/** Text columns that are decided otherwise. @param {string} t @param {number} at @param {string} word @returns {string[]} */
const notDecidedAs = (t, at, word) => columnsOf(t).filter((c) => /TEXT/i.test(c.type) && DECISIONS[t][c.name] && DECISIONS[t][c.name][at] !== word).map((c) => c.name);
/** The access request holds the columns decided as shown and no other. @param {string} info JSON @param {string} t @param {number} at @param {string} who */
function checkShown(info, t, at, who) {
  const missing = decidedAs(t, at, SHOWN).filter((c) => !info.includes(PLAIN[`${t}.${c}`] ?? mark(t, c)));
  const extra = notDecidedAs(t, at, SHOWN).filter((c) => info.includes(mark(t, c)));
  ok(!missing.length, `${who}: ${t} columns decided as shown are in the access request${missing.length ? `. Missing: ${missing.join(' ')}` : ''}`);
  ok(!extra.length, `${who}: ${t} holds no column decided as not shown${extra.length ? `. Extra: ${extra.join(' ')}` : ''}`);
}
/** The values written before are gone, or stay, as decided. @param {string} t @param {number} at @param {number} id @param {Record<string, unknown>} before */
function checkGone(t, at, id, before, who) {
  const row = /** @type {any} */ (db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id));
  const left = decidedAs(t, at, GONE).filter((c) => before[c] != null && row[c] === before[c]);
  ok(!left.length, `${who}: ${t} columns decided as gone are empty or replaced${left.length ? `. Still there: ${left.join(' ')}` : ''}`);
  const lost = notDecidedAs(t, at, GONE).filter((c) => row[c] !== before[c]);
  ok(!lost.length, `${who}: ${t} keeps the other columns${lost.length ? `. Changed without a decision: ${lost.join(' ')}` : ''}`);
}
/** A row as it is now. @param {string} t @param {number} id @returns {any} */
const rowOf = (t, id) => db.prepare(`SELECT * FROM ${t} WHERE id = ?`).get(id);

// ---------- customer: access request and anonymizing through the route of the app ----------
const customer = fill('customers', { name: PERSON, customer_no: mark('customers', 'customer_no') });
const project = fill('projects', { customer_id: customer, stage: 'printing' });
const contribution = fill('overhead_contributions', { project_id: project, amount: 5 });
let answer = '';
/** Stands in for what the route does not need here. */
const NOTHING = () => {};
/** Runs the change at once: no transaction needed. @param {Function} fn */
const direct = (fn) => fn();
/** The confirmation the admin types. */
const confirmed = async () => ({ confirm: 'ANONYMISIEREN' });
/** No settings. */
const none = () => ({});
/** A fixed day. */
const day = () => '2026-12-01';
const sales = createSales(/** @type {any} */ ({ db, HttpError, getSettings: none, readBody: confirmed, send: NOTHING, transaction: direct, today: day }));
/** Keeps the answer of the download. @param {string} text */
const keep = (text) => { answer = text; };
const response = /** @type {any} */ ({ writeHead: NOTHING, end: keep });
const admin = /** @type {any} */ ({ me: { role: 'admin', name: 'boss' }, headers: {} });
/** The route sales/gdpr/<customer>. @param {string} method @returns {Promise<boolean>} */
const gdpr = (method) => sales.handle('gdpr', String(customer), method, new URL('http://x/'), admin, response);
await gdpr('GET');
checkShown(answer, 'customers', 0, 'customer');
ok(JSON.parse(answer).customer.customer_type === 'Privatkunde', 'customer: the kind of customer is a word');
checkShown(answer, 'projects', 0, 'customer');
checkShown(JSON.stringify(infoWork(db, [project])), 'overhead_contributions', 0, 'customer');
const before = { customers: rowOf('customers', customer), projects: rowOf('projects', project), contributions: rowOf('overhead_contributions', contribution) };
await gdpr('POST');
checkGone('customers', 1, customer, before.customers, 'anonymizing');
checkGone('projects', 2, project, before.projects, 'anonymizing');
checkGone('overhead_contributions', 1, contribution, before.contributions, 'anonymizing');

// ---------- guest: access request, then deleting ----------
const guest = fill('users', { name: PERSON, role: 'guest' });
db.prepare(`INSERT INTO gateway_guests (user_id, status, expires_at, permanent, account_created_at, invitation_until, account_days)
  VALUES (?, ?, 4102444800, 0, ?, 4102444800, 30)`)
  .run(guest, mark('gateway_guests', 'status'), mark('gateway_guests', 'account_created_at'));
const own = fill('projects', { name: mark('projects', 'name'), stage: 'printing' });
const wish = fill('wishes', { user_id: guest, project_id: own, user_name: PERSON, more_colors: JSON.stringify([{ color: mark('wishes', 'more_colors') }]), qty: 1 });
fill('wish_parts', { wish_id: wish, qty: 1, done_qty: 0 });
fill('wish_messages', { wish_id: wish });
const info = JSON.stringify(guestInfo(db, guest, ''));
for (const t of ['users', 'wishes', 'wish_parts', 'wish_messages']) checkShown(info, t, 0, 'guest');
checkShown(info, 'projects', 1, 'guest');
ok(info.includes(mark('gateway_guests', 'account_created_at')) && info.includes(mark('gateway_guests', 'status')), 'guest: the gateway account is in the access request');

// deleting: the workshop fields hold what the guest's wish brought there
const wishRow = rowOf('wishes', wish);
db.prepare('UPDATE projects SET name = ?, person = ?, quote_for = ?, notes = ? WHERE id = ?').run(wishRow.title, PERSON, PERSON, wishRow.note, own);
const paid = fill('overhead_contributions', { project_id: own, amount: 5, person: PERSON, note: wishRow.note });
const guestBefore = { projects: rowOf('projects', own), contributions: rowOf('overhead_contributions', paid) };
guestDataRemove(db, path.join(server.data), guest);
checkGone('projects', 3, own, guestBefore.projects, 'deleting the guest');
checkGone('overhead_contributions', 1, paid, guestBefore.contributions, 'deleting the guest');
for (const t of ['wishes', 'wish_parts', 'wish_messages']) ok(!db.prepare(`SELECT 1 FROM ${t}`).all().length, `deleting the guest: ${t} rows are gone (${ROW})`);
db.close();
fs.rmSync(server.data, { recursive: true, force: true });
