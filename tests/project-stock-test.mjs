// Costs of finished pieces in a project: every place that sums the costs of a project shows them, totals of expenses stay as they are,
// reserved pieces are planned until handed over, taking a booking back takes its cost back. Numbers worked out by hand.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';

const S = await startServer(), api = client(S.H);
/** Body of a GET. @param {string} url @returns {Promise<any>} */
const get = async (url) => (await api('GET', url)).body;
/** The project as its window reads it. @param {number} id @returns {Promise<any>} */
const project = async (id) => (await get(`projectsummary?id=${id}`))[0];
/** Cost on the card of the board. @param {number} id */
const card = async (id) => (await get('sales/board')).projects.find((c) => c.id === id).cost;
/** Cost among the most expensive projects. @param {number} id */
const top = async (id) => (await get('insights')).top_projects.find((p) => p.id === id)?.cost;
/** Everything that was spent: the cost list and the cost of all prints. */
const totals = async () => JSON.stringify([await get('costs'), (await get('insights')).months, (await get('insights')).by_printer]);

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { product_stock: true, wishes: true, customers: true });
  await api('PUT', 'settings', { default_margin_pct: 50 });
  const customer = (await api('POST', 'customers', { name: 'Muster' })).body.id;
  const wish = (await api('POST', 'wishes', { title: 'Haken' })).body.id;
  await api('POST', `wishes/${wish}/project`);
  /** The print wish as the list shows it. */
  const wished = async () => (await get('wishes')).items.find((w) => w.id === wish);
  const paid = (await wished()).project_id;
  await api('PUT', `projects/${paid}`, { customer_id: customer });
  const own = (await api('POST', 'projects', { name: 'Eigene Sachen' })).body.id;
  const product = (await api('POST', 'products', { name: 'Haken' })).body.id;
  const variant = (await get('products')).products[0].variants[0].id;
  /** Book pieces. @param {Record<string, any>} over */
  const book = async (over) => (await api('POST', `products/${product}/moves`, { variant_id: variant, date: '2026-12-01', ...over })).body.id;
  await book({ kind: 'opening', qty: 10, unit_cost: 2 });
  const before = await totals();
  ok((await project(paid)).cost === 0, 'no pieces taken: no cost');

  // 3 handed over at 2.00 = 6.00, 2 reserved = 4.00 planned
  const sold = await book({ kind: 'sold', qty: 3, project_id: paid });
  const reserved = await book({ kind: 'reserved', qty: 2, project_id: paid });
  let p = await project(paid);
  ok(p.cost === 6 && p.stock_cost === 6 && p.stock_planned === 4, `window: ${p.cost} / ${p.stock_cost} / ${p.stock_planned}`);
  ok(p.price_suggestion === 15, `customer: (6 + 4) with 50 % margin = 15: ${p.price_suggestion}`);
  const row = (await get('projectsummary?limit=50')).items.find((x) => x.id === paid);
  ok(row.cost === 6 && row.stock_planned === 4, `list: ${row.cost}`);
  ok(await card(paid) === 6, `sales board: ${await card(paid)}`);
  ok(await top(paid) === 6, `most expensive projects, without any print: ${await top(paid)}`);
  const quote = await get(`projectquote/${paid}`);
  ok(quote.stock.cost === 6 && quote.stock.planned === 4 && quote.printed.cost === 0, `calculation: ${JSON.stringify(quote.stock)}`);
  ok((await wished()).costs?.amount === 6, 'costs of the print wish');
  const window1 = await get(`products/project/${paid}`);
  ok(window1.stock.cost === 6 && window1.stock.pieces === 3 && window1.stock.planned_pieces === 2, 'section "Aus dem Bestand"');
  ok(await totals() === before, 'expenses, months and printers unchanged');

  // a private project: no margin
  await book({ kind: 'sold', qty: 1, project_id: own });
  p = await project(own);
  ok(p.cost === 2 && p.price_suggestion === 2, `private: ${p.cost} / ${p.price_suggestion}`);

  // handed over: planned becomes booked. A later opening stock at another price changes nothing
  await api('POST', `products/moves/${reserved}/handover`);
  p = await project(paid);
  ok(p.cost === 10 && p.stock_planned === 0, `after handover: ${p.cost}`);
  await book({ kind: 'opening', qty: 4, unit_cost: 9, date: '2026-12-02' });
  ok((await project(paid)).cost === 10, 'a later price leaves the old bookings alone');
  await api('DELETE', `products/moves/${sold}`);
  ok((await project(paid)).cost === 4 && await card(paid) === 4 && await top(paid) === 4, 'taken back: 10 - 6 = 4');

  await setFeatures(api, { product_stock: false });
  ok((await project(paid)).cost === 0, 'feature off: no stock costs');
} finally {
  await S.stop();
}
