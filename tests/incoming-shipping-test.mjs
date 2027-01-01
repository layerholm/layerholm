// Shipping of an order booked from "incoming" in parts: every delivery pays its share, split like in one booking, the rest stays with the
// order. Extra shipping of one delivery, back to "incoming" and again, shipping as its own expense, a second device, drafts of before.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { incomingCalls } from './incoming-calls.mjs';

const S = await startServer();
const call = client(S.H);
const { entry, order: plain, book, spool } = incomingCalls(call);
/** New incoming entry with shipping. @param {string} shop @param {any[]} items @param {Record<string, any>} [more] @returns {Promise<any>} */
const order = (shop, items, more = {}) => plain(shop, items, { shipping: '4,90', distribute_shipping: true, ...more });
/** The order of the finding: 3 rolls for 50 € together and 2 glue sticks. @param {string} material @returns {any[]} */
const mixed = (material) => [spool(material, { qty: 3, price: '50,00', price_mode: 'total' }),
  { kind: 'expense', description: `Kleber ${material}`, qty: 2, price: '3,33' }];
/** One spool of the order, its price as the list splits it. @param {any} x @param {string} price @returns {any[]} */
const oneSpool = (x, price) => [{ ...x.draft.items[0], qty: 1, price }];
/** Prices of the spools of a material. @param {string} material @returns {Promise<number[]>} */
const prices = async (material) => (await call('GET', 'spools')).body.filter((s) => s.material === material).map((s) => s.price).sort();
/** Sum of spools and glue of a material in cents. @param {string} material @returns {Promise<number>} */
async function cents(material) {
  const glue = (await call('GET', 'expenses')).body.filter((e) => e.description.startsWith(`Kleber ${material}`));
  return Math.round([...await prices(material), ...glue.map((e) => e.price)].reduce((s, p) => s + p, 0) * 100);
}
/** Booked receipts of a shop, oldest first. @param {string} shop @returns {Promise<any[]>} */
const receipts = async (shop) => (await call('GET', 'purchases')).body.filter((p) => p.shop === shop).sort((a, b) => a.id - b.id);

/** The first delivery pays 1.44 of 4.90, the next two the rest; all together as in one booking. */
async function share() {
  const x = await order('Anteil', mixed('ANTEIL'));
  const r = await book(x, { items: oneSpool(x, '16,67') });
  let left = await entry('Anteil');
  ok(r.status === 201 && (await prices('ANTEIL')).join() === '18.11', `first roll with its share: ${await prices('ANTEIL')}`);
  ok((await receipts('Anteil'))[0].shipping === 1.44 && left.draft.shipping === '3,46' && left.total === 43.45, `rest keeps 3.46 (${left.draft.shipping}, ${left.total})`);
  await book(left, { items: oneSpool(left, '16,67') });
  left = await entry('Anteil');
  await book(left);
  const paid = (await receipts('Anteil')).map((p) => p.shipping);
  ok(paid.join() === '1.44,1.44,2.02' && !(await entry('Anteil')), `three deliveries: ${paid}`);
  ok((await prices('ANTEIL')).join() === '18.1,18.11,18.11' && await cents('ANTEIL') === 6156, `every cent once: ${await prices('ANTEIL')}, ${await cents('ANTEIL')}`);
}

/** Without prices every piece gets the same, exact to the cent. */
async function unpriced() {
  const x = await order('Ohne Preis', [spool('OHNE', { qty: 3, price: '' })], { shipping: '1' });
  await book(x, { items: oneSpool(x, '') });
  const left = await entry('Ohne Preis');
  ok(left.draft.shipping === '0,66', `two thirds stay (${left.draft.shipping})`);
  await book(left, { items: oneSpool(left, '') });
  await book(await entry('Ohne Preis'));
  ok((await prices('OHNE')).join() === '0.33,0.33,0.34', `evenly: ${await prices('OHNE')}`);
}

/** Extra shipping counts for this booking only; an unreadable amount is refused. */
async function extra() {
  const x = await order('Extra', mixed('EXTRA'));
  const bad = await book(x, { items: oneSpool(x, '16,67'), extra_shipping: 'abc' });
  ok(bad.status === 400 && /Zusätzlicher Versand/.test(bad.body.error), `unreadable is refused (${bad.status} ${bad.body.error})`);
  await book(x, { items: oneSpool(x, '16,67'), extra_shipping: '5,90' });
  const left = await entry('Extra');
  ok((await receipts('Extra'))[0].shipping === 7.34 && (await prices('EXTRA')).join() === '24.01', `share plus extra: ${await prices('EXTRA')}`);
  ok(left.draft.shipping === '3,46' && !('extra_shipping' in left.draft), `the order keeps only its own shipping (${left.draft.shipping})`);
}

/** A part goes back to "incoming" and is booked again: the sum stays, with shipping in the prices and as its own expense. */
async function backAgain() {
  for (const [shop, distribute] of [['Zurück verteilt', true], ['Zurück Ausgabe', false]]) {
    const material = shop.toUpperCase();
    const x = await order(shop, mixed(material), { order_no: shop, distribute_shipping: distribute });
    const first = (await book(x, { items: oneSpool(x, '16,67') })).body;
    ok((await entry(shop)).draft.shipping === '3,46', `${shop}: 3.46 stay`);
    const moved = await call('POST', `purchases/${first.purchase_id}/inflow`, {});
    const merged = await entry(shop);
    ok(moved.status === 200 && merged.draft.shipping === (distribute ? '3,46' : '4,9'), `${shop}: shipping back on the order (${merged.draft.shipping})`);
    await book(merged);
    const own = (await receipts(shop)).filter((p) => !p.shipping_distributed).reduce((s, p) => s + p.shipping, 0);
    ok(await cents(material) + Math.round(own * 100) === 6156, `${shop}: sum stays (${await cents(material)} + ${own})`);
  }
}

/** Two of four spools go back with 2 € shipping each inside: booked again they take none of the 4 € the order still has. */
async function noSecondShare() {
  await setFeatures(call, { yearly_list: true });
  for (const [shop, stepwise] of [['Anteil Alles', false], ['Anteil Teile', true]]) {
    const material = shop.toUpperCase();
    const x = await order(shop, [spool(material, { qty: 4 })], { shipping: '8', order_no: shop, distribute_shipping: true });
    const first = (await book(x, { items: [{ ...x.draft.items[0], qty: 2 }] })).body;
    await call('POST', `purchases/${first.purchase_id}/inflow`, {});
    const merged = await entry(shop);
    if (stepwise) {
      await book(merged, { items: merged.draft.items.filter((i) => i.price === '22') });
      ok((await prices(material)).join() === '22,22' && (await entry(shop)).draft.shipping === '4,00', `${shop}: returned ones alone stay at 22`);
      await book(await entry(shop));
    } else await book(merged);
    const total = (await receipts(shop)).reduce((n, p) => n + Math.round(p.total * 100), 0);
    const annual = (await call.plain('GET', 'sales/year.csv')).text.split(/\r?\n/).filter((l) => l.includes(material))
      .reduce((n, l) => n + Math.abs(Math.round(Number(/;"?(-?\d+,\d\d)/.exec(l)?.[1].replace(',', '.')) * 100)), 0);
    ok((await prices(material)).join() === '22,22,22,22' && await cents(material) === 8800 && total === 8800 && annual === 8800,
      `${shop}: 22 € per spool; stock, receipts and annual list 88 €: ${await prices(material)} ${total} ${annual}`);
  }
}

/** Shipping not distributed: each receipt holds its share as expense, the prices stay. */
async function ownExpense() {
  const x = await order('Ausgabe', mixed('AUSGABE'), { distribute_shipping: false });
  await book(x, { items: oneSpool(x, '16,67') });
  await book(await entry('Ausgabe'));
  const list = await receipts('Ausgabe');
  ok(list.map((p) => `${p.shipping}:${p.shipping_distributed}`).join() === '1.44:0,3.46:0', `two expenses: ${list.map((p) => p.shipping)}`);
  ok((await prices('AUSGABE')).join() === '16.66,16.67,16.67', `prices without shipping: ${await prices('AUSGABE')}`);
}

/** A receipt loaded before another part was booked takes its share of what is open now, not of the old amount. */
async function secondDevice() {
  const x = await order('Zwei Geräte', mixed('ZWEIG'));
  await book(x, { items: oneSpool(x, '16,67') });
  // the second device: the same loaded entry, with its own note
  await book(x, { items: oneSpool(x, '16,67'), notes: 'PC' });
  const left = await entry('Zwei Geräte');
  ok((await receipts('Zwei Geräte')).map((p) => p.shipping).join() === '1.44,1.44' && left.draft.shipping === '2,02', `open shipping (${left.draft.shipping})`);
}

/** Entries as they lie in the database from before: no line ids, no new fields; and the rest of a part booked by the old version. */
async function oldDrafts() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  const add = db.prepare("INSERT INTO incoming (date, shop, total, draft) VALUES ('2026-12-01', ?, 0, ?)");
  add.run('Alt', JSON.stringify({ shop: 'Alt', shipping: '4,90', distribute_shipping: true, items: [spool('ALT', { qty: 2 })] }));
  add.run('Alt Rest', JSON.stringify({ shop: 'Alt Rest', shipping: '', shipping_done: true, distribute_shipping: true, items: [spool('ALTREST', { qty: 2 })] }));
  db.close();
  const x = await entry('Alt');
  await book(x, { items: [{ ...x.draft.items[0], qty: 1 }] });
  ok((await prices('ALT')).join() === '22.45' && (await entry('Alt')).draft.shipping === '2,45', `old entry is split: ${await prices('ALT')}`);
  const rest = await entry('Alt Rest');
  await book(rest, { items: [{ ...rest.draft.items[0], qty: 1 }] });
  const after = await entry('Alt Rest');
  ok((await prices('ALTREST')).join() === '20' && after.draft.shipping === '', `paid by the old version: nothing twice (${await prices('ALTREST')})`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'chef-shipping-1234' });
  for (const part of [share, unpriced, extra, backAgain, noSecondShare, ownExpense, secondDevice, oldDrafts]) await part();
} catch (err) {
  ok(false, `Fehler: ${err.stack}`);
} finally {
  await S.stop();
}
