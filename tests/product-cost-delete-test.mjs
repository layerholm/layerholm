// A print is deleted after its project took pieces of it out of the stock (feature `product_stock`): the booking is calculated again, as when the
// print moves. The stock knows nothing about these pieces any more, so their cost is unknown and not 0. Restoring brings the old figures back.
// Run: node tests/product-cost-delete-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
/** Run one statement on the database of the server. @param {string} sql @param {...any} args @returns {any[]} */
function sqlRun(sql, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { return db.prepare(sql).all(...args); } finally { db.close(); }
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { product_stock: true });
  const a = (await api('POST', 'projects', { name: 'A' })).body.id;
  const product = (await api('POST', 'products', { name: 'Haken' })).body.id;
  const variant = (await api('GET', 'products')).body.products[0].variants[0].id;
  const print = (await api('POST', 'prints', { name: 'Dose', date: '2026-12-01', result: 'good', items: [], project_id: a })).body.id;
  sqlRun('UPDATE prints SET cost_total = 4 WHERE id = ?', print);
  await api('PUT', `products/print/${print}`, { rows: [{ variant_id: variant, qty: 4 }] });
  await api('POST', `products/${product}/moves`, { variant_id: variant, kind: 'sold', qty: 4, date: '2026-12-02', project_id: a });
  /** The booking as stored. */
  const booking = () => sqlRun('SELECT unit_cost, cost_unknown, cost_own, cost_elsewhere FROM product_moves')[0];
  /** The project as listed. */
  const summary = async () => (await api('GET', `projectsummary?id=${a}`)).body[0];
  const before = JSON.stringify(booking()), shown = await summary();
  const gone = await api('DELETE', `prints/${print}`);
  const after = booking();
  ok(after.unit_cost === null && after.cost_unknown === 4 && !after.cost_own, `gelöscht: 4 Stück mit unbekannten Kosten ${JSON.stringify(after)}`);
  const row = (await api('GET', 'projectsummary?limit=10')).body.items.find((x) => x.id === a);
  ok(row.stock_unknown === 4, `die Liste weiß auch, dass die Kosten fehlen ${row.stock_unknown}`);
  await api('POST', `trash/${gone.body.trash_id}/restore`);
  ok(JSON.stringify(booking()) === before && JSON.stringify(await summary()) === JSON.stringify(shown), `wiederhergestellt ${JSON.stringify(booking())}`);
  // undo of a data import deletes its prints: the bookings are calculated again, as for a deleted print
  const b = (await api('POST', 'projects', { name: 'B' })).body.id;
  const imported = (await api('POST', 'prints', { name: 'Importiert', date: '2026-12-01', result: 'good', items: [], project_id: b })).body.id;
  sqlRun('UPDATE prints SET cost_total = 4 WHERE id = ?', imported);
  const other = (await api('POST', 'products', { name: 'Clip' })).body.id;
  const clip = (await api('GET', 'products')).body.products.find((p) => p.id === other).variants[0].id;
  await api('PUT', `products/print/${imported}`, { rows: [{ variant_id: clip, qty: 4 }] });
  // before a request that writes: the server keeps the settings in memory until its next own write
  sqlRun('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'last_import', JSON.stringify({ ids: [imported], kind: 'prints', at: new Date().toISOString() }));
  await api('POST', `products/${other}/moves`, { variant_id: clip, kind: 'sold', qty: 4, date: '2026-12-02', project_id: b });
  ok((await api('POST', 'import/undo')).body.removed === 1, 'Import zurückgenommen');
  const carried = sqlRun('SELECT unit_cost, cost_own FROM product_moves WHERE variant_id = ? AND kind = ?', clip, 'sold')[0];
  ok(carried.unit_cost === 1 && !carried.cost_own, `ohne den Druck zählt das Projekt die Stücke selbst ${JSON.stringify(carried)}`);
} finally {
  await S.stop();
}
