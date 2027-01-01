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
/** The summary of a project. @param {number} id @returns {Promise<any>} */
const summary = async (id) => (await api('GET', `projectsummary?id=${id}`)).body[0];
/** Cents of: cost of both projects, what the first is told stands elsewhere (booked and reserved), stock value. */
async function figures(first, second, variant) {
  const a = await summary(first), b = await summary(second), products = (await api('GET', 'products')).body.products;
  const value = products.flatMap((p) => p.variants).find((v) => v.id === variant).value;
  return [a.cost, a.stock_planned || 0, b.cost, a.stock_elsewhere || 0, value].map((x) => Math.round(x * 100)).join(' ');
}
/** One project prints 10 pieces for 10.00 and takes all of them in this way; a second one is there to move the print to. */
async function tookAll(name, kind) {
  const first = (await api('POST', 'projects', { name: `${name} 1` })).body.id, second = (await api('POST', 'projects', { name: `${name} 2` })).body.id;
  const product = (await api('POST', 'products', { name })).body.id;
  const variant = (await api('GET', 'products')).body.products.find((p) => p.id === product).variants[0].id;
  const id = await print(first, 10, variant, 10);
  await api('POST', `products/${product}/moves`, { variant_id: variant, kind, qty: 10, date: '2026-12-02', project_id: first });
  return { first, second, variant, id };
}
let recorded = 0;
/**
 * A print with a fixed cost.
 * @param {number|null} project
 * @param {number} cost
 * @param {number} variant
 * @param {number} [qty]
 * @returns {Promise<number>}
 */
async function print(project, cost, variant, qty = 4) {
  const id = (await api('POST', 'prints', { name: `Dose ${++recorded}`, date: '2026-12-01', result: 'good', items: [], project_id: project })).body.id;
  sqlRun('UPDATE prints SET cost_total = ? WHERE id = ?', cost, id);
  await api('PUT', `products/print/${id}`, { rows: [{ variant_id: variant, qty }] });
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

  // one project printed and took every piece, then the print moves (run gl2, G5): the first project must not fall to 0
  // taken: the first project keeps paying for its pieces. Reserved ones are still in stock: they move from "nothing extra" to "planned".
  for (const [name, kind, mine, moved] of [['Clip', 'sold', '1000 0 0 0 0', '1000 0 1000 1000 0'], ['Ring', 'reserved', '1000 0 0 0 1000', '0 1000 1000 1000 1000']]) {
    const t = await tookAll(name, kind), now = () => figures(t.first, t.second, t.variant);
    ok(await now() === mine, `${kind}, before the move: ${await now()}`);
    await api('PUT', `prints/${t.id}`, { project_id: t.second });
    ok(await now() === moved, `${kind}, moved: the first project still has 10.00 for its pieces, ${await now()}`);
    await api('PUT', `prints/${t.id}`, { project_id: t.first });
    ok(await now() === mine, `${kind}, moved back: ${await now()}`);
  }
} finally {
  S.stop();
}
