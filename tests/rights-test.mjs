// Areas per account through the running app: saving without seeing keeps what is stored, stored form for older versions, MCP, admin stays admin.
// Call: node tests/rights-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { LENT_OUT } from '../layerholm/lib/core/view-visibility.js';

const PW = crypto.randomBytes(9).toString('hex');
const s = await startServer();
const call = client(s.H);
/** One row of the database. */
const row = (sql, ...args) => { const db = new DatabaseSync(path.join(s.data, 'layerholm.db')); try { return db.prepare(sql).get(...args); } finally { db.close(); } };
/** Create an account and sign it in under its name. */
async function account(name, userRole, areas) {
  await call('POST', 'users', { name, password: PW, role: userRole, areas });
  await call('POST', 'auth/login', { name, password: PW }, name);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(call, { customers: true, lent: true, shopping: true });
  const customer = (await call('POST', 'customers', { name: 'Kunde' })).body;
  const spool = (await call('POST', 'spools', { manufacturer: 'Test', material: 'PLA', color: 'Rot', weight_g: 1000, price: 25, lent_to: 'Kim' })).body;
  const project = (await call('POST', 'projects', { name: 'Vase', customer_id: customer.id, price_agreed: 40, notes: 'secret', person: 'Kim' })).body;
  await account('blind', 'workshop', { prices: false, customers: false });

  const seen = (await call('GET', `spools/${spool.id}`, undefined, 'blind')).body;
  ok(!('price' in seen) && seen.lent_to === LENT_OUT, `no price, no name (${seen.price}, ${seen.lent_to})`);
  // the form of such an account sends back what it got, and empty fields for what it did not get
  const saved = await call('PUT', `spools/${spool.id}`, { ...seen, color: 'Gelb', price: '' }, 'blind');
  const after = row('SELECT color, price, lent_to FROM spools WHERE id = ?', spool.id);
  ok(saved.status === 200 && after.color === 'Gelb' && after.price === 25 && after.lent_to === 'Kim', `saving keeps price and name (${JSON.stringify(after)})`);
  const renamed = await call('PUT', `projects/${project.id}`, { name: 'Schale', price_agreed: '', customer_id: '', notes: '', person: '' }, 'blind');
  const kept = row('SELECT name, price_agreed, customer_id, notes, person FROM projects WHERE id = ?', project.id);
  ok(renamed.status === 200 && kept.name === 'Schale' && kept.price_agreed === 40 && kept.customer_id === customer.id && kept.notes === 'secret' && kept.person === 'Kim',
    `saving keeps what was not readable (${JSON.stringify(kept)})`);

  const stored = row("SELECT role, rights FROM users WHERE name = 'blind'");
  ok(stored.role === 'view' && JSON.parse(stored.rights).base === 'workshop', 'for older versions the account is "view only"');
  const list = (await call('GET', 'users')).body.users.find((u) => u.name === 'blind');
  ok(list.role === 'workshop' && list.areas.prices === false, 'the user list shows the chosen role and the areas');
  ok((await call('GET', 'auth/me', undefined, 'blind')).body.role === 'workshop', 'and so does the account itself');

  // admin: no areas, and the last admin stays
  await call('PUT', 'users/1', { role: 'admin', areas: { stock: false, prices: false } });
  ok(row('SELECT role, rights FROM users WHERE id = 1').rights === null && (await call('GET', 'users')).status === 200, 'an admin cannot be restricted');
  ok((await call('PUT', 'users/1', { role: 'view', areas: { stock: false } })).status === 400, 'the last admin keeps the role');

  // a change works at once, in the running session; a new role without areas drops them
  const id = list.id;
  await call('PUT', `users/${id}`, { role: 'workshop', areas: { stock: false } });
  ok((await call('PUT', `spools/${spool.id}`, { color: 'Blau' }, 'blind')).status === 403, 'removed: at once');
  await call('PUT', `users/${id}`, { role: 'view' });
  ok(row('SELECT rights FROM users WHERE id = ?', id).rights === null, 'a new role starts without areas');
  await call('PUT', `users/${id}`, { role: 'view', areas: { stock: true } });
  ok((await call('PUT', `spools/${spool.id}`, { color: 'Blau' }, 'blind')).status === 200, 'granted to view only: may');
  ok((await call('POST', 'customers', { name: 'x' }, 'blind')).status === 403, 'and only that');
  ok((await call('GET', `spools/${spool.id}`, undefined, 'blind')).body.lent_to === LENT_OUT, 'the grant opens no names');

  // taking back from the trash can touch every area
  const gone = (await call('POST', 'expenses', { date: '2026-12-01', category: 'Werkzeug', description: 'Zange', price: 5 })).body;
  await call('DELETE', `expenses/${gone.id}`);
  const entry = (await call('GET', 'trash')).body[0];
  await call('PUT', `users/${id}`, { role: 'workshop', areas: { buying: false } });
  ok((await call('POST', `trash/${entry.id}/restore`, {}, 'blind')).status === 403, 'no way around a removed area through the trash');
} finally {
  await s.stop();
}
