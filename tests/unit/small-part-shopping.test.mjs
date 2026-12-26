// A small part on the shopping list: the producers (part, queue) and the readers (goods receipt, list, trash, back to incoming) work together.
// Run: node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setupSchema } from '../../layerholm/lib/db/schema.js';
import { partListConvert } from '../../layerholm/lib/inventory/small-part-list.js';
import { startServer, client, setFeatures } from '../helpers.mjs';
import { testGcode } from '../fake-moonraker.mjs';

const PASSWORD = 'small-part-test-1';

/** A running server with the small parts switched on. @param {(call: any) => Promise<void>} run */
async function withApp(run) {
  const S = await startServer();
  try {
    const call = client(S.H, { strictMode: true });
    await call('POST', 'auth/setup', { name: 'chef', password: PASSWORD });
    await setFeatures(call, { small_parts: true, planned: true, accessories: true });
    await run(call);
  } finally { await S.stop(); }
}

/** Stock of a part. */
const stock = async (call, id) => (await call('GET', 'parts')).items.find((p) => p.id === id).stock;
/** Entries of the test part on the list. */
const list = async (call) => (await call('GET', 'shopping')).filter((i) => i.description === 'M3 Mutter');
/** The lines "Alles in den Wareneingang übernehmen" makes from the list. */
/** Receipt lines that buy the entries. */
const linesOf = (entries) => entries.map((e) => ({ kind: 'expense', description: e.description, category: 'Zubehör', qty: e.qty, price: 0.1, shopping_id: e.id }));
/** A new part. */
const newPart = (call, over) => call('POST', 'parts', { name: 'M3 Mutter', stock: 0, min: 5, ...over });
/** Bought small parts. */
const expensesOf = async (call) => (await call('GET', 'parts')).bought;

test('shopping entry of a part is "other", tapping twice does not double it, booking adds to the stock', () => withApp(async (call) => {
  const part = await newPart(call);
  await call('POST', `parts/${part.id}/shop`);
  await call('POST', `parts/${part.id}/shop`);
  const entries = await list(call);
  assert.deepEqual(entries.map((e) => [e.kind, e.qty]), [['other', 10]]);
  const booked = await call('POST', 'receipt', { shop: 'S', items: linesOf(entries) });
  assert.equal(booked.shopping_done, 1);
  assert.equal((await list(call)).length, 0, 'the entry is ticked off');
  assert.equal(await stock(call, part.id), 10);
  const [expense] = await expensesOf(call);
  assert.deepEqual([expense.part_id, expense.description], [part.id, 'M3 Mutter (10 Stück)']);

  const removed = await call('DELETE', `purchases/${booked.purchase_id}`);
  assert.equal(await stock(call, part.id), 0, 'undo takes the stock back together with the expense');
  await call('POST', `trash/${removed.trash_id}/restore`);
  assert.equal(await stock(call, part.id), 10, 'and the trash brings both back');
  await backToInflowAndDelete(call, part, booked, expense);
}));

/** Part of the booking back to incoming and in again, then the expense deleted and restored. */
async function backToInflowAndDelete(call, part, booked, expense) {
  const incoming = await call('POST', `purchases/${booked.purchase_id}/inflow`, { sel: { expenses: { [expense.id]: 4 } } });
  assert.equal(await stock(call, part.id), 6);
  const line = JSON.parse(incoming.draft).items.find((i) => i.kind === 'expense');
  assert.equal(line.part_id, part.id, 'the line keeps the part');
  await call('POST', 'receipt', { shop: 'S', items: [line] });
  assert.equal(await stock(call, part.id), 10);

  const gone = await call('DELETE', `expenses/${expense.id}`);
  assert.equal(await stock(call, part.id), 4, 'deleting the expense takes its remaining pieces out');
  await call('POST', `trash/${gone.trash_id}/restore`);
  assert.equal(await stock(call, part.id), 10);
}

test('two parts with the same name: the purchase is offered for assignment, no stock is booked', () => withApp(async (call) => {
  const first = await newPart(call);
  await newPart(call);
  await call('POST', `parts/${first.id}/shop`);
  await call('POST', 'receipt', { items: linesOf(await list(call)) });
  const [expense] = await expensesOf(call);
  assert.equal(expense.part_id, null);
  assert.equal(await stock(call, first.id), 0);
}));

test('a line booked by hand with the name on the list counts too, another category stays', () => withApp(async (call) => {
  const part = await newPart(call);
  await call('POST', `parts/${part.id}/shop`);
  await call('POST', 'receipt', { items: [{ kind: 'expense', description: 'm3 mutter', category: 'Zubehör', qty: 2, price: 0.1 }] });
  assert.equal(await stock(call, part.id), 2);
  await call('POST', 'receipt', { items: [{ kind: 'expense', description: 'M3 Mutter', category: 'Werkzeug', qty: 2, price: 0.1 }] });
  assert.equal(await stock(call, part.id), 2);
}));

test('the queue puts the same kind of entry on the list, and the receipt understands it', () => withApp(async (call) => {
  const part = await newPart(call, { min: null });
  const planned = await call('POST', 'planned/upload?name=box.gcode', testGcode(0.4), 'a', 'application/octet-stream');
  await call('PUT', `planned/${planned.ids[0]}/parts`, { items: [{ part_id: part.id, qty: 3 }] });
  await call('POST', 'planned/parts-shop');
  await call('POST', 'planned/parts-shop');
  const entries = await list(call);
  assert.deepEqual(entries.map((e) => [e.kind, e.qty]), [['other', 3]]);
  await call('POST', 'receipt', { items: linesOf(entries) });
  assert.equal(await stock(call, part.id), 3);
}));

test('old "item" entries become "other" and equal ones are merged without losing anything', () => {
  const db = new DatabaseSync(':memory:');
  setupSchema(db);
  const add = db.prepare('INSERT INTO shopping (kind, description, qty, url, price, notes) VALUES (?, ?, ?, ?, ?, ?)');
  add.run('other', 'M3 Mutter', 2, 'https://a.example', null, null);
  add.run('item', 'm3 mutter', 10, 'https://b.example', 0.04, 'Kleinteil (Stk)');
  add.run('item', 'Magnet', 4, null, 0.2, 'Kleinteil (Stk)');
  partListConvert(db);
  partListConvert(db);
  const rows = db.prepare('SELECT kind, description, qty, url, url2, price, notes FROM shopping ORDER BY id').all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { kind: 'other', description: 'M3 Mutter', qty: 12, url: 'https://a.example', url2: 'https://b.example', price: 0.04, notes: 'Kleinteil (Stk)' },
    { kind: 'other', description: 'Magnet', qty: 4, url: null, url2: null, price: 0.2, notes: 'Kleinteil (Stk)' }]);
});

test('an expense goes into stock once: a second booking (other device) gets 409, the stock stays; a deleted part frees it', () => withApp(async (call) => {
  const expense = await call('POST', 'expenses', { date: '2026-12-03', category: 'Kleinteile', description: 'Magnete 6x3', price: 9 });
  const { part_id: id } = await call('POST', 'parts/from-expense', { expense_id: expense.id, qty: 100 });
  for (const body of [{ qty: 100 }, { qty: 50, part_id: id }]) {
    await assert.rejects(call('POST', 'parts/from-expense', { expense_id: expense.id, ...body }), /: 409 .*Dieser Posten liegt schon im Lager, beim Kleinteil „Magnete 6x3“/);
  }
  assert.equal(await stock(call, id), 100);
  assert.equal((await call('GET', 'parts')).items.length, 1);
  await call('DELETE', `parts/${id}`);
  const again = await call('POST', 'parts/from-expense', { expense_id: expense.id, qty: 100 });
  assert.equal(await stock(call, again.part_id), 100);
}));
