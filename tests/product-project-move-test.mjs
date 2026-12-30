// A print that fed the stock moves to another project (feature `product_stock`): the project that took the pieces carries their cost, as if the print
// had always belonged to the other project. The cost of the print itself moves with the print, and moving it back restores the old numbers.
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
const PW = crypto.randomBytes(9).toString('hex');
/** Run one statement on the database of the server. @param {string} sql @param {...any} args @returns {void} */
function sqlRun(sql, ...args) {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  try { db.prepare(sql).run(...args); } finally { db.close(); }
}
/** Stock costs of a project as its summary shows them. @param {number} id @returns {Promise<number>} */
const taken = async (id) => (await api('GET', `projectsummary?id=${id}`)).body[0].stock_cost || 0;
/** Money still in the stock of the variant. @returns {Promise<number>} */
const stored = async () => (await api('GET', 'products')).body.products[0].variants[0].value;
let recorded = 0;
/** A print of 4 pieces with a fixed cost. @param {number|null} project @param {number} cost @param {number} variant @returns {Promise<number>} */
async function print(project, cost, variant) {
  const id = (await api('POST', 'prints', { name: `Dose ${++recorded}`, date: '2026-12-01', result: 'good', items: [], project_id: project })).body.id;
  sqlRun('UPDATE prints SET cost_total = ? WHERE id = ?', cost, id);
  await api('PUT', `products/print/${id}`, { rows: [{ variant_id: variant, qty: 4 }] });
  return id;
}
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { product_stock: true });
  const a = (await api('POST', 'projects', { name: 'A' })).body.id, b = (await api('POST', 'projects', { name: 'B' })).body.id;
  const product = (await api('POST', 'products', { name: 'Haken' })).body.id;
  const variant = (await api('GET', 'products')).body.products[0].variants[0].id;
  const own = await print(a, 2.84, variant);
  await print(null, 2, variant);
  await api('POST', `products/${product}/moves`, { variant_id: variant, kind: 'sold', qty: 6, date: '2026-12-02', project_id: a });
  ok(await taken(a) === 1 && await stored() === 1, 'own pieces cost nothing again: 2 free pieces 1.00, 2 free pieces stay');

  ok((await api('PUT', `prints/${own}`, { project_id: b })).status === 200, 'move the print to B');
  ok(await taken(a) === 3.42, `A carries its pieces: 2.00 free and 1.42 of the print now at B, got ${await taken(a)}`);
  ok(await taken(b) === 0 && await stored() === 1.42, 'B took nothing, the 2 pieces left are the ones of its print');
  const moves = (await api('GET', `products/${product}/moves`)).body.moves;
  ok(Math.round(moves[0].cost_elsewhere * 100) === 142 && moves[0].cost_own === 0, 'the booking says that 1.42 stands with another print');

  await api('PUT', `prints/${own}`, { project_id: a });
  ok(await taken(a) === 1 && await stored() === 1, 'moved back: the old numbers');
  await api('PUT', `prints/${own}`, { project_id: null });
  ok(await taken(a) === 3.63 && await stored() === 1.21, 'print without a project: all pieces are free, A 3.63 and stock 1.21 make 4.84');

  // deleting the project of a print counts like taking the print out of it, restoring counts it back
  await api('PUT', `prints/${own}`, { project_id: b });
  const before = [await taken(a), await stored()];
  const gone = (await api('DELETE', `projects/${b}`)).body.trash_id;
  ok(await taken(a) === 3.63 && await stored() === 1.21, `B deleted: its print is free, got ${await taken(a)} and ${await stored()}`);
  await api('POST', `trash/${gone}/restore`);
  ok(await taken(a) === before[0] && await stored() === before[1], `B restored: the numbers from before, got ${await taken(a)} and ${await stored()}`);
} finally {
  S.stop();
}
