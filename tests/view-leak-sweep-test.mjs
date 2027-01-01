// No guest or customer data for "Nur ansehen" and API read keys (audit run 13, s13a-1). Every guest and customer field carries a marker word;
// then every GET address the source knows (first part × second × third, with ids; the live view is one of them) and every MCP tool are read.
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, guestCreate } from './helpers.mjs';
import { routeWords, routeHeads, inParallel } from './route-words.mjs';

const MARK = 'zyxmarke';
const PW = crypto.randomBytes(9).toString('hex');

/** Write the marker into the columns of a row (column name in the value, so a find names its source). */
function mark(db, table, id, columns) {
  const present = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  for (const column of columns.filter((c) => present.includes(c))) {
    const value = column === 'link' ? `https://example.org/${MARK}-${table}-${column}` : `${MARK}-${table}-${column}`;
    db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).run(value, id);
  }
}

const s = await startServer();
const call = client(s.H);
try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true, api_keys: true, mcp: true, per_person: true, part_traceback: true, lent: true, library: true, queue: true,
    customers: true, invoicing: true, quotes: true, delivery_date: true, wish_dates: true, repairs: true, maintenance: true, scale: true, nfc: true });
  await call('POST', 'users', { name: 'reader', password: PW, role: 'view' });
  await call('POST', 'auth/login', { name: 'reader', password: PW }, 'v');
  // areas of an account (lib/auth/rights.js): no customers for the workshop, "view only" with the stock
  for (const [name, role, areas, who] of [['blind', 'workshop', { customers: false }, 'n'], ['stocker', 'view', { stock: true }, 't']]) {
    await call('POST', 'users', { name, password: PW, role, areas });
    await call('POST', 'auth/login', { name, password: PW }, who);
  }
  const key = (await call('POST', 'interface/keys', { name: 'dashboard', rights: 'read' })).body.key;

  // a guest with a wish that goes through queue, project and message
  const guest = guestCreate(s.data, `${MARK}-guestname`, [{ title: 'Vase', material: 'PLA', color: 'Rot', qty: 2, note: `${MARK}-note` }]);
  const wishId = guest.wishIds[0];
  let db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  mark(db, 'wishes', wishId, ['link', 'note', 'purpose', 'answer', 'reject_reason', 'guest_reply', 'file_name', 'file_note', 'photo', 'public_token', 'user_name',
    'edition_title', 'edition_link', 'edition_note', 'pickup_place', 'pickup_note', 'contact']);
  db.prepare("INSERT INTO wish_messages (wish_id, sender, text, created_at) VALUES (?, 'guest', ?, ?)").run(wishId, `${MARK}-message`, new Date().toISOString());
  db.close();
  await call('POST', `wishes/${wishId}/question`, { text: `${MARK}-question` });
  await call('POST', `wishes/${wishId}/plan`, {});
  await call('POST', `wishes/${wishId}/project`, {});

  // a customer with a project, a print and a lent spool
  const customer = (await call('POST', 'customers', { name: `${MARK}-customer` })).body;
  const project = (await call('POST', 'projects', { name: 'Gift', customer_id: customer.id })).body;
  const print = (await call('POST', 'prints', { name: 'Vase', date: '2026-12-01', grams: 10, duration_s: 600, project_id: project.id })).body;
  const spool = (await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, lent_to: `${MARK}-lent` })).body;
  const gone = (await call('POST', 'prints', { name: 'Weg', date: '2026-12-01', person: `${MARK}-gone`, grams: 1, duration_s: 60 })).body;
  await call('DELETE', `prints/${gone.id}`);
  db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  mark(db, 'customers', customer.id, ['contact', 'address', 'notes', 'contact_person', 'street', 'zip', 'city', 'email', 'phone', 'vat_id', 'buyer_ref', 'customer_no']);
  mark(db, 'projects', project.id, ['person', 'notes', 'public_token', 'invoice_no', 'invoice_data', 'quote_no', 'quote_note', 'quote_text']);
  mark(db, 'prints', print.id, ['person', 'notes']);
  db.close();
  ok(JSON.stringify((await call('GET', 'wishes')).body).includes(MARK), 'control: the admin reads the marked fields');

  /** GET as a signed-in account. @param {string} who tag of the cookie */
  const asAccount = (who) => async (/** @type {string} */ p) => {
    const r = await call('GET', p, undefined, who);
    return { status: r.status, text: typeof r.body === 'string' ? r.body : JSON.stringify(r.body) };
  };
  /** GET with the read key. @param {string} p */
  const asKey = async (p) => {
    const r = await fetch(`${s.H}/api/${p}`, { headers: { authorization: `Bearer ${key}` } });
    return { status: r.status, text: Buffer.from(await r.arrayBuffer()).toString('utf8') };
  };
  const readers = { 'Nur ansehen': asAccount('v'), 'API-Leseschlüssel': asKey, 'Werkstatt ohne Kunden': asAccount('n'),
    'Nur ansehen mit Lager': asAccount('t') };
  const words = routeWords();
  const ids = [...new Set([1, 2, wishId, customer.id, project.id, print.id, spool.id])];
  const marked = new RegExp(`${MARK}[\\w-]*`, 'gi');
  /** every address that answered a discovering reader with an answer of its own: the other readers read exactly these */
  const answered = [];
  /** answers already seen per first path part: thousands of addresses give the same one */
  const seen = new Set();
  /** first parts under which some second part reads something: only those get a third part */
  const open = new Set();
  for (const [who, read] of Object.entries(readers)) {
    const found = new Map();
    let count = 0;
    /** Read one address and note every marker in the answer. @param {string} p */
    const look = async (p) => {
      const r = await read(p).catch(() => null); // an address that does not answer at all cannot leak
      if (!r || r.status !== 200) return false;
      count++;
      const same = `${p.split('/')[0]} ${r.text}`;
      if (!seen.has(same)) { seen.add(same); answered.push(p); }
      for (const hit of r.text.match(marked) || []) if (!found.has(hit)) found.set(hit, p);
      return true;
    };
    if (who === 'Nur ansehen') {
      const heads = routeHeads();
      await inParallel(heads, 16, look);
      await inParallel(heads.flatMap((f) => [...ids.map((i) => `${f}/${i}`), ...words.map((w) => `${f}/${w}`)]), 16,
        async (p) => { if (await look(p)) open.add(p.split('/')[0]); });
      await inParallel([...open].flatMap((f) => ids.flatMap((i) => words.map((w) => `${f}/${i}/${w}`))), 16, look);
    } else await inParallel([...answered, ...routeHeads()], 16, look);
    ok(count > 30, `${who}: the sweep reads the app (${count} answers)`);
    ok(!found.size, `${who}: no guest or customer field in any answer (${[...found].map(([hit, p]) => `${p}: ${hit}`).slice(0, 25).join(' | ')})`);
  }
  for (const tool of ['stock_search', 'stock_overview', 'printer_status', 'print_queue', 'recent_prints', 'shopping_list']) {
    const r = await fetch(`${s.H}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: {} } }) });
    const text = await r.text();
    ok(r.status === 200 && !text.toLowerCase().includes(MARK), `MCP ${tool}: no guest or customer field (${r.status} ${text.slice(0, 120)})`);
  }
} finally {
  await s.stop();
}
