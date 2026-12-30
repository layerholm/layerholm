// The question about finished pieces for an invoice: what is offered, what an answer books, what a cancellation gives back, nothing in the test
// mode, and the invoice itself stays as it was. Numbers worked out by hand.
import fs from 'node:fs';
import { ok, invoiceSetup, setFeatures, sharedServer } from './helpers.mjs';

const { peer } = await sharedServer();
const call = peer({ strictMode: true }), raw = peer();
await call('POST', 'auth/setup', { name: 'chef', password: 'product-invoice-password' });
await invoiceSetup(call);
await raw('POST', 'auth/login', { name: 'chef', password: 'product-invoice-password' });
await setFeatures(raw, { product_stock: true });
const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
const product = (await call('POST', 'products', { name: 'Haken' })).id;
const variantId = (await call('GET', 'products')).products[0].variants[0].id;
/** Stored, reserved and handed over pieces. @returns {Promise<string>} */
const numbers = async () => {
  const v = (await call('GET', 'products')).products[0].variants[0];
  return `${v.stored}/${v.reserved}/${v.sold}`;
};
/** A project for the customer. @param {string} name @returns {Promise<number>} */
const project = async (name) => {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customer.id, price_agreed: 30, stage: 'delivered' });
  return p.id;
};
/** Book pieces. @param {Record<string, any>} over */
const book = (over) => call('POST', `products/${product}/moves`, { variant_id: variantId, ...over });
/** What the question shows. @param {number} id */
const offers = async (id) => (await call('GET', `products/invoice/${id}`)).offers;
/** Answer the question. @param {number} id @param {string} no @param {number} qty */
const answer = (id, no, qty) => raw('POST', `products/invoice/${id}`, { invoice_no: no, rows: [{ variant_id: variantId, qty }] });
/** The frozen document without its payment state. @param {number} id */
const document = async (id) => JSON.stringify({ ...(await call('GET', `invoices/${id}`)), state: null });

// test mode first: it only works before the first real invoice
await call('POST', 'invoices/test-mode', { action: 'start' });
const d = await project('Probe');
await book({ kind: 'opening', qty: 2, unit_cost: 2 });
await book({ kind: 'reserved', qty: 1, project_id: d });
const trial = await call('POST', `invoices/project/${d}`, {});
ok((await offers(d)).length === 0, 'test mode: nothing is offered');
ok((await answer(d, trial.no, 1)).status === 409 && await numbers() === '2/1/0', `test mode: nothing is booked: ${await numbers()}`);
await call('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
for (const m of (await call('GET', `products/${product}/moves`)).moves) await call('DELETE', `products/moves/${m.id}`);

await book({ kind: 'opening', qty: 10, unit_cost: 2 });
const a = await project('Regal');
ok((await offers(a)).length === 0, 'nothing taken, nothing printed for it: no question');
await book({ kind: 'reserved', qty: 3, project_id: a });
const invoice = await call('POST', `invoices/project/${a}`, {});
const before = await document(invoice.id);
const [offer] = await offers(a);
ok(offer.qty === 3 && offer.reserved === 3 && offer.max === 10, `reserved 3, up to 10: ${JSON.stringify(offer)}`);
ok((await answer(a, invoice.no, 11)).status === 400 && (await answer(a, 'RE-0000', 1)).status === 404, 'too many pieces and a foreign number are refused');
ok((await answer(a, invoice.no, 5)).status === 200, 'answer: take 5');
ok(await numbers() === '5/0/5', `3 handed over and 2 more: ${await numbers()}`);
ok((await call('GET', `projectsummary?id=${a}`))[0].stock_cost === 10, '5 pieces at 2.00 in the project');
ok((await answer(a, invoice.no, 1)).status === 409 && (await offers(a)).length === 0, 'not offered or booked a second time');
ok(await document(invoice.id) === before, 'the invoice is unchanged');
await raw('POST', 'users', { name: 'looker', password: 'product-invoice-password', role: 'view' });
await raw('POST', 'auth/login', { name: 'looker', password: 'product-invoice-password' }, 'v');
const seen = await raw('GET', `products/${product}/moves`, undefined, 'v');
ok(seen.status === 200 && seen.body.moves.length > 1 && !/invoice_no|from_reservation|RE-/.test(JSON.stringify(seen.body)), 'view only: bookings without the invoice');

ok((await call('GET', `products/returns/${invoice.id}`)).pieces === 0, 'a valid invoice gives nothing back');
await call('POST', `invoices/${invoice.id}/cancel`, { reason: 'Falsch' });
const back = await call('GET', `products/returns/${invoice.id}`);
ok(back.pieces === 5 && await numbers() === '5/0/5', `asked: 5 pieces; cancelling alone moves nothing: ${back.pieces}`);
await call('POST', `products/returns/${invoice.id}`, {});
ok(await numbers() === '10/3/0' && (await call('GET', `projectsummary?id=${a}`))[0].cost === 0, `back, the reservation is one again: ${await numbers()}`);
const again = (await call('GET', `products/${product}/moves`)).moves;
ok(again.length === 2 && again.find((m) => m.kind === 'reserved' && m.project_id === a && m.invoice_no === null && m.unit_cost === null),
  `3 reserved as before the invoice, the 2 extra pieces free: ${JSON.stringify(again.map((m) => [m.kind, m.qty]))}`);
for (const m of again.filter((x) => x.kind === 'reserved')) await call('DELETE', `products/moves/${m.id}`);

// only a part of a reservation; a print of the project is offered as well
const b = await project('Kiste');
await book({ kind: 'reserved', qty: 4, project_id: b });
const second = await call('POST', `invoices/project/${b}`, {});
await answer(b, second.no, 1);
ok(await numbers() === '9/3/1', `1 of 4 handed over, 3 stay reserved: ${await numbers()}`);
const c = await project('Dose');
const print = await call('POST', 'prints', { name: 'Haken', project_id: c, result: 'good', items: [] });
await call('PUT', `products/print/${print.id}`, { rows: [{ variant_id: variantId, qty: 2 }] });
const [own] = await offers(c);
ok(own.qty === 2 && own.reserved === 0 && own.max === 8, `2 printed for this project (free 11 - 3 reserved = 8): ${JSON.stringify(own)}`);
const third = await call('POST', `invoices/project/${c}`, {});
ok((await answer(c, third.no, 0)).body.taken === 0 && await numbers() === '11/3/1', `answer "0": nothing changes: ${await numbers()}`);


// a product of parts: whole tables are offered (4 legs and 1 top), never the pieces of the parts
const table = (await call('POST', 'products', { name: 'Tisch', parts: [{ name: 'Bein', per_product: 4 }, { name: 'Platte', per_product: 1 }] })).id;
const made = (await call('GET', 'products')).products.find((p) => p.id === table);
const [leg, top] = made.parts, tableVariant = made.variants[0].id;
await call('POST', `products/${table}/moves`, { variant_id: tableVariant, kind: 'opening', qty: 10 });
const oneTable = [{ variant_id: tableVariant, product_part_id: leg.id, qty: 4 }, { variant_id: tableVariant, product_part_id: top.id, qty: 1 }];
/** A project with one print of the file, assigned to these rows. @param {string} name @param {Record<string, any>[]} rows */
const printed = async (name, rows) => {
  const id = await project(name);
  const p = await call('POST', 'prints', { name: 'Tisch', file_name: 'table.3mf', project_id: id, result: 'good', items: [] });
  if (rows.length) await call('PUT', `products/print/${p.id}`, { rows });
  return { id, print: p.id };
};
const whole = await printed('Ein Tisch', oneTable);
const [tableOffer] = await offers(whole.id);
ok(tableOffer.qty === 1 && tableOffer.max === 11, `4 legs and 1 top are one table: ${JSON.stringify(tableOffer)}`);
const sameFile = await printed('Gleiche Datei', []);
const [copy] = await offers(sameFile.id);
ok(copy.qty === 1, `one print of the same file is one table as well: ${JSON.stringify(copy)}`);

// a reservation handed over in part keeps its storage location for the handed over piece
const shelf = (await call('POST', 'locations', { name: 'Regal fertig', product_store: 1 })).id;
const f = await project('Ort');
/** Bookings of the table for this project. */
const tableMoves = async () => (await call('GET', `products/${table}/moves`)).moves.filter((m) => m.project_id === f);
await call('POST', `products/${table}/moves`, { variant_id: tableVariant, kind: 'reserved', qty: 4, project_id: f, location_id: shelf });
const sixth = await call('POST', `invoices/project/${f}`, {});
await raw('POST', `products/invoice/${f}`, { invoice_no: sixth.no, rows: [{ variant_id: tableVariant, qty: 1 }] });
const split = await tableMoves();
ok(split.length === 2 && split.every((m) => m.location_id === shelf),
  `both parts of the reservation keep the place: ${JSON.stringify(split.map((m) => [m.kind, m.qty, m.location_id]))}`);

// reserved 6, the invoice takes 5, cancelled and put back: 6 are reserved again, nobody else can take them
const g = await project('Sechs');
await book({ kind: 'reserved', qty: 6, project_id: g });
const seventh = await call('POST', `invoices/project/${g}`, {});
await answer(g, seventh.no, 5);
await call('POST', `invoices/${seventh.id}/cancel`, { reason: 'Falsch' });
ok((await call('GET', `products/returns/${seventh.id}`)).reserved === 5, 'the question knows that 5 were reserved');
await call('POST', `products/returns/${seventh.id}`, {});
const held = (await call('GET', `products/${product}/moves`)).moves.filter((m) => m.project_id === g);
ok(held.every((m) => m.kind === 'reserved') && held.reduce((sum, m) => sum + m.qty, 0) === 6, `6 reserved again: ${JSON.stringify(held.map((m) => [m.kind, m.qty]))}`);

// a deleted project frees its reserved pieces; restored from the trash it has them again
const h = await project('Weg');
await book({ kind: 'reserved', qty: 2, project_id: h });
/** Free pieces of the product. */
const free = async () => (await call('GET', 'products')).products.find((p) => p.id === product).variants[0].free;
const beforeDelete = await free();
const source = fs.readFileSync(new URL('../layerholm/public/projects.js', import.meta.url), 'utf8');
const from = source.indexOf('async function projectHeldHint'), hintCode = source.slice(from, source.indexOf('\n}', from) + 2);
const hint = new Function('feat', 'api', `${hintCode}; return projectHeldHint;`)(() => true, (method, url) => call(method, url));
ok((await hint(h)).includes('Reserviert: 2 Stück.'), `the question names the reserved pieces: ${await hint(h)}`);
const gone = await call('DELETE', `projects/${h}`);
ok(await free() === beforeDelete + 2, `deleted: the pieces are free again: ${await free()}`);
const back1 = await call('POST', `trash/${gone.trash_id}/restore`, {});
ok(await free() === beforeDelete && back1.notes.length === 0, `restored: reserved again: ${await free()} ${JSON.stringify(back1.notes)}`);
const gone2 = await call('DELETE', `projects/${h}`);
await book({ kind: 'sold', qty: await free() });
const back2 = await call('POST', `trash/${gone2.trash_id}/restore`, {});
ok(back2.notes.some((n) => n.includes('Fehlbestand bei „Haken“')), `not enough left: the app says so: ${JSON.stringify(back2.notes)}`);
