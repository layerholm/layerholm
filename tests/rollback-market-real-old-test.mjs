// Way back from markets to v2026.12.29 (the REAL previous version, extracted with git archive): the old app knows no markets and hands over,
// bills, changes and deletes packed reservations like any other. Back on this version the market goes on, and no sale vanishes or counts twice.
// Run: node tests/rollback-market-real-old-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, invoiceSetup } from './helpers.mjs';
import { previousSetup, appRun } from './legacy/old-commit.mjs';

const { oldApp, data, dbFile } = previousSetup('e80b91f42', 'lh-market-');
const login = { name: 'chef', password: 'Konto-Passwort-fuer-den-Markt' };
/** @type {string[]} */
const seen = [];
/** @param {string} label @param {string|undefined} dir @param {(call: any) => Promise<any>} work @param {string} [entry] */
const run = (label, dir, work, entry) => appRun({ label, dir, folder: data, login, seen, work, entry });
const today = new Date().toLocaleDateString('sv-SE');
/** Colour = one variant and one market each. */
const NAMES = ['handed', 'fewer', 'deleted', 'billed', 'split'];
/** @type {Record<string, number>} */
const variant = {}, box = {};
let product = 0, customer = 0;

/** @param {string} sql */
function sqlRun(sql) {
  const db = new DatabaseSync(dbFile);
  try { return db.prepare(sql).all(); } finally { db.close(); }
}
/** @param {any} call @param {number} id */
const market = async (call, id) => (await call('GET', 'products/markets')).body.markets.find((m) => m.id === id);
/** "stored/reserved/sold" of a variant. @param {any} call @param {number} id */
async function numbers(call, id) {
  const v = (await call('GET', 'products')).body.products.flatMap((p) => p.variants).find((x) => x.id === id);
  return `${v.stored}/${v.reserved}/${v.sold}`;
}
/** @param {any} call @param {string} name @param {Record<string, number>[]} items */
const pack = async (call, name, items) => (await call('POST', 'products/markets', { name, date: today, items })).body.id;
/** The reservation a market holds of a variant. @param {any} call @param {number} id */
const reservation = async (call, id) => (await call('GET', `products/${product}/moves`)).body.moves.find((m) => m.variant_id === id && m.kind === 'reserved');
/** @param {any} call @param {number} id @param {Record<string, number>} [rest] counted rest per variant, default: all */
async function close(call, id, rest = {}) {
  const m = await market(call, id);
  return call('POST', `products/markets/${id}/close`, { rev: m.rev, rows: m.items.map((i) => ({ item_id: i.id, rest: rest[i.variant_id] ?? i.qty })) });
}
/** Save the box with the given lines. @param {any} call @param {number} id @param {Record<string, number>[]} items */
const repack = async (call, id, items) => call('PUT', `products/markets/${id}`, { rev: (await market(call, id)).rev, name: 'Markt', date: today, items });

await run('the new app', undefined, async (call) => {
  await invoiceSetup(call);
  await call('PUT', 'settings', { usage_type: 'selling' });
  await setFeatures(call, { product_stock: true, market_sales: true });
  customer = (await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' })).body.id;
  product = (await call('POST', 'products', { name: 'Dose', variants: [...NAMES, 'kept'].map((name) => ({ name })) })).body.id;
  for (const p of (await call('GET', 'products')).body.products) for (const v of p.variants) variant[v.name] = v.id;
  for (const id of Object.values(variant)) await call('POST', `products/${product}/moves`, { variant_id: id, kind: 'opening', qty: 10 });
  box.handed = await pack(call, 'Übergeben', [{ variant_id: variant.handed, qty: 8, price: 3 }, { variant_id: variant.kept, qty: 5, price: 3 }]);
  for (const name of NAMES.slice(1)) box[name] = await pack(call, name, [{ variant_id: variant[name], qty: 4, price: 3 }]);
  ok(Object.values(box).every((id) => id > 0), 'five boxes packed');
}, 'auth/setup');

await run('the previous app (v2026.12.29)', oldApp, async (call) => {
  /** Reservation of a variant. @param {string} name */
  const id = async (name) => (await reservation(call, variant[name])).id;
  ok((await call('POST', `products/moves/${await id('handed')}/handover`)).status === 200, 'hands one of two reservations of a box over');
  ok((await call('PUT', `products/moves/${await id('fewer')}`, { qty: 2 })).status === 200, 'changes the number of a reservation');
  ok((await call('DELETE', `products/moves/${await id('deleted')}`)).status === 200, 'deletes a reservation');
  for (const [name, qty] of [['billed', 4], ['split', 3]]) {
    const project = (await call('POST', 'projects', { name })).body.id;
    await call('PUT', `projects/${project}`, { name, customer_id: customer, price_agreed: 30, stage: 'delivered' });
    ok((await call('PUT', `products/moves/${await id(name)}`, { project_id: project })).status === 200, `${name}: reservation moved to a project`);
    const invoice = (await call('POST', `invoices/project/${project}`, {})).body;
    const taken = await call('POST', `products/invoice/${project}`, { invoice_no: invoice.no, rows: [{ variant_id: variant[name], qty }] });
    ok(taken.status === 200, `${name}: the invoice takes ${qty} (${taken.status})`);
  }
});

/** The box of which one of two parts was handed over. @param {any} call */
async function partlyHanded(call) {
  ok(await numbers(call, variant.handed) === '2/0/8', `the sale of the old app stands: ${await numbers(call, variant.handed)}`);
  const refused = await close(call, box.handed);
  ok(refused.status === 409 && /0 statt 8 Stück/.test(refused.body.error), `the box says what is missing: ${JSON.stringify(refused.body)}`);
  ok((await repack(call, box.handed, [{ variant_id: variant.kept, qty: 5, price: 3 }])).status === 200, 'the box is saved without the sold part');
  ok((await close(call, box.handed, { [variant.kept]: 3 })).status === 200, 'and closes');
  ok((await call('POST', `products/markets/${box.handed}/undo`)).status === 200, 'the closing is taken back');
  ok(await numbers(call, variant.handed) === '2/0/8', `taking it back keeps the sale of the old app: ${await numbers(call, variant.handed)}`);
  ok(await numbers(call, variant.kept) === '10/5/0', `the other part is packed again: ${await numbers(call, variant.kept)}`);

}

/**
 * A box of which the old app took the reservation: refused, saved with what is left, closed with one sold, taken back.
 * @param {any} call
 * @param {[string, RegExp, number, string]} change name, message, pieces still in the box, numbers after closing
 */
async function refusedThenClosed(call, [name, message, still, after]) {
  const no = await close(call, box[name]);
  ok(no.status === 409 && message.test(no.body.error), `${name}: closing is refused (${no.body.error ?? no.status})`);
  ok((await repack(call, box[name], [{ variant_id: variant[name], qty: still, price: 3 }])).status === 200, `${name}: saved with ${still}`);
  ok((await close(call, box[name], { [variant[name]]: still - 1 })).status === 200, `${name}: closes`);
  ok(await numbers(call, variant[name]) === after, `${name}: each sale counts once: ${await numbers(call, variant[name])}`);
  ok((await call('POST', `products/markets/${box[name]}/undo`)).status === 200, `${name}: taken back`);
}

await run('the new app again', undefined, async (call) => {
  await partlyHanded(call);
  /** @type {[string, RegExp, number, string][]} name, message, pieces still in the box, numbers after saving and closing with 1 sold */
  const cases = [['fewer', /2 statt 4/, 2, '9/0/1'], ['deleted', /0 statt 4/, 4, '9/0/1'], ['billed', /0 statt 4/, 4, '5/0/5'], ['split', /0 statt 4/, 1, '6/1/4']];
  for (const change of cases) await refusedThenClosed(call, change);
  ok(await numbers(call, variant.billed) === '6/4/4', `the billed pieces stay sold: ${await numbers(call, variant.billed)}`);
  ok(await numbers(call, variant.split) === '7/2/3', `so do those of the split reservation: ${await numbers(call, variant.split)}`);

  // Data where it happened before the trigger existed: the old app's statement on a database without it
  sqlRun('DROP TRIGGER IF EXISTS product_moves_market_left');
  /** The old app's hand over, as its statement. @param {string} name */
  const sell = (name) => sqlRun(`UPDATE product_moves SET kind = 'sold' WHERE kind = 'reserved' AND variant_id = ${variant[name]}`);
  box.stillOpen = await pack(call, 'still open', [{ variant_id: variant.fewer, qty: 1, price: 3 }]);
  sell('fewer');
  box.shut = await pack(call, 'shut', [{ variant_id: variant.deleted, qty: 2, price: 3 }]);
  sell('deleted');
  await repack(call, box.shut, [{ variant_id: variant.deleted, qty: 3, price: 3 }]);
  ok((await close(call, box.shut, { [variant.deleted]: 2 })).status === 200, 'a box saved again after the handover closes');
});

await run('the new app, data from before the trigger', undefined, async (call) => {
  /** Sales of a variant that still hang on a market. @param {string} name */
  const hung = (name) => sqlRun(`SELECT COUNT(*) AS n FROM product_moves WHERE variant_id = ${variant[name]} AND kind = 'sold' AND market_id IS NOT NULL`)[0].n;
  ok(hung('fewer') === 0, 'open market: the handed-over sale leaves it at the start');
  ok(hung('deleted') === 1, 'closed market: only the sale of the closing stays with it');
  ok((await call('POST', `products/markets/${box.shut}/undo`)).status === 200, 'taken back');
  ok(await numbers(call, variant.deleted) === '4/3/6', `the sale from before survives: ${await numbers(call, variant.deleted)}`);

  // a restored backup brings such a row back
  sqlRun('DROP TRIGGER IF EXISTS product_moves_market_left');
  sqlRun(`UPDATE product_moves SET kind = 'sold' WHERE kind = 'reserved' AND market_id = ${box.shut}`);
  const name = (await call('POST', 'backups', {})).body[0].name;
  ok((await call('POST', `backups/${encodeURIComponent(name)}/restore`, {})).status === 200, 'restore');
  ok(sqlRun("SELECT COUNT(*) AS n FROM product_moves WHERE market_id IS NOT NULL AND kind = 'sold'")[0].n === 0, 'restored data is set right too');
});
