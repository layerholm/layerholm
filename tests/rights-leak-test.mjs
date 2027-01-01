// An account without the area "prices" gets no amount in any answer: every amount in the database is changed, and every address it can read must
// answer the same before and after. So a sum or a computed price is found too, not only the stored number. Call: node tests/rights-leak-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { routeWords, routeHeads, inParallel } from './route-words.mjs';

const PW = crypto.randomBytes(9).toString('hex');
/** Columns and settings that hold money */
const MONEY = /(^|_)(price|cost|costs|amount|eur|margin|paid|fee|fees|shipping|total)(_|$)|^(net|gross)$/;
/** Yes/no columns with a money word in their name: changing them is no change of an amount */
const FLAGS = new Set(['shipping_distributed', 'paid']);
const PRICE_SETTINGS = ['power_price', 'quote_hourly_rate', 'default_margin_pct', 'consumables_default_per_h', 'failure_markup_pct', 'default_shipping'];
/** Parts of an answer that change on their own */
const MOVING = /\d{4}-\d\d-\d\dT[\d:.]+Z|"(uptime|uptime_s|now|free|free_bytes|size|bytes|last_seen|generated_at|age_s|ms|memory|rss)":\s*[\d.]+/g;

const s = await startServer();
const call = client(s.H);
/** Set every amount of one table. */
function setTable(db, table, value) {
  const amounts = db.prepare(`PRAGMA table_info(${table})`).all().filter((c) => MONEY.test(c.name) && !FLAGS.has(c.name) && /INT|REAL|NUM/i.test(c.type));
  for (const column of amounts) db.prepare(`UPDATE ${table} SET ${column.name} = ? WHERE ${column.name} IS NOT NULL`).run(value);
}
/** Set every amount in the database to this number. @param {number} value */
function setAmounts(value) {
  const db = new DatabaseSync(path.join(s.data, 'layerholm.db'));
  try {
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) setTable(db, name, value);
    for (const key of PRICE_SETTINGS) db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, JSON.stringify(value));
  } finally { db.close(); }
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { wishes: true, customers: true, invoicing: true, quotes: true, costs: true, shopping: true, lent: true, library: true, queue: true,
    repairs: true, maintenance: true, accessories: true, part_traceback: true, per_person: true, scale: true, nfc: true });
  await call('POST', 'users', { name: 'nomoney', password: PW, role: 'workshop', areas: { prices: false } });
  await call('POST', 'auth/login', { name: 'nomoney', password: PW }, 'n');
  const customer = (await call('POST', 'customers', { name: 'Kunde' })).body;
  const project = (await call('POST', 'projects', { name: 'Vase', customer_id: customer.id, price_agreed: 5, paid: 1 })).body;
  const spool = (await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, price: 5 })).body;
  const made = [
    await call('POST', 'prints', { name: 'Vase', date: '2026-12-01', grams: 10, duration_s: 3600, project_id: project.id, printer_id: 1, sale: 1,
      spools: [{ spool_id: spool.id, grams: 10 }] }),
    await call('POST', 'expenses', { date: '2026-12-01', category: 'Zubehör', description: 'Kleber', price: 5, printer_id: 1 }),
    await call('POST', 'hotends', { name: 'Hotend', size: 0.4, price: 5 }),
    await call('POST', 'plates', { name: 'Platte', price: 5 }),
    await call('POST', 'accessories', { description: 'Trockner', category: 'Werkzeug', date: '2026-12-01', price: 5 }),
    await call('POST', 'receipt', { date: '2026-12-01', shop: 'Laden', shipping: 5, items: [{ manufacturer: 'Test', material: 'PETG', color: 'Blau', weight_g: 1000, price: 5 }] }),
    await call('POST', 'shopping', { material: 'PLA', color: 'Rot', price: 5 }),
  ];
  const gone = (await call('POST', 'expenses', { date: '2026-12-01', category: 'Zubehör', description: 'Weg', price: 5 })).body;
  await call('DELETE', `expenses/${gone.id}`);
  ok(made.every((r) => r.status < 300), `set-up: ${made.map((r) => r.status).join(' ')}`);

  /** Status and stable part of one answer. */
  const read = async (p, who = 'n') => {
    const r = await call('GET', p, undefined, who);
    return { status: r.status, text: (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)).replace(MOVING, '') };
  };
  setAmounts(11);
  const ids = [1, 2, project.id, spool.id, customer.id];
  const words = routeWords(), seen = new Set(), addresses = [], open = new Set();
  /** Note one address that answers with something of its own. */
  const look = async (p) => {
    const r = await read(p).catch(() => null); // binary answers and dropped connections carry nothing to compare
    if (!r || r.status !== 200) return false;
    const same = `${p.split('/')[0]} ${r.text}`;
    if (!seen.has(same)) { seen.add(same); addresses.push(p); }
    return true;
  };
  const heads = routeHeads();
  await inParallel(heads, 16, look);
  await inParallel(heads.flatMap((f) => [...new Set(ids)].map((i) => `${f}/${i}`).concat(words.map((w) => `${f}/${w}`))), 16,
    async (p) => { if (await look(p)) open.add(p.split('/')[0]); });
  await inParallel([...open].flatMap((f) => [...new Set(ids)].flatMap((i) => words.map((w) => `${f}/${i}/${w}`))), 16, look);
  ok(addresses.length > 30, `the sweep reads the app (${addresses.length} different answers)`);

  const before = new Map(), adminBefore = new Map();
  await inParallel(addresses, 8, async (p) => { before.set(p, await read(p)); adminBefore.set(p, await read(p, 'a')); });
  setAmounts(77);
  const differ = [];
  let control = 0;
  await inParallel(addresses, 8, async (p) => {
    const now = await read(p), admin = await read(p, 'a');
    if (admin.text !== adminBefore.get(p).text) control++;
    if (now.text !== before.get(p).text) differ.push({ p, was: before.get(p).text, is: now.text });
  });
  ok(control > 5, `control: the admin sees the change (${control} addresses)`);
  /** The first place where two answers differ. */
  const place = ({ p, was, is }) => {
    let i = 0;
    while (was[i] === is[i] && i < was.length) i++;
    return `${p}: …${was.slice(Math.max(0, i - 60), i + 20)}… / ${is.slice(i, i + 12)}`;
  };
  ok(!differ.length, `no amount reaches an account without "prices" (${differ.length}: ${differ.slice(0, 30).map(place).join(' || ')})`);
} finally {
  await s.stop();
}
