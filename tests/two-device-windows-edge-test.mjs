// Real windows in Edge, device B acts through the API while device A has the window open: payment, credit note, cancellation,
// reminder, merging, spare part of a repair, incoming orders. Nothing is booked twice or overwritten unseen, and A is told why.
// Without Edge: skipped.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok, setFeatures } from './helpers.mjs';

requireEdge();
const { S: server, call } = await ownerServer();
await setFeatures(call, { customers: true, invoicing: true, dunning: true, repairs: true });
await call('PUT', 'settings', { biz_small: '1', biz_name: 'Werkstatt', biz_street: 'Weg 1', biz_zip: '12345', biz_city: 'Ort', biz_taxno: '12/345/67890' });
const customer = await call('POST', 'customers', { name: 'Kunde', street: 'Gasse 2', zip: '54321', city: 'Dorf' });

/** An invoice over 100 € on a project of its own. @param {string} name @returns {Promise<any>} */
async function invoice(name) {
  const p = await call('POST', 'projects', { name });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customer.id, price_agreed: 100, stage: 'delivered' });
  return call('POST', `invoices/project/${p.id}`, {});
}
/** The document as the server holds it. @param {number} id @returns {Promise<any>} */
const held = (id) => call('GET', `invoices/${id}`);
/** Press a button of the open window and give back what the app says. @param {any} page @param {string} [button] @returns {Promise<string>} */
async function press(page, button = '#modal [type="submit"]') {
  await page.inPage(`(document.querySelector("#toast").textContent = "", document.querySelector('${button}').click(), true)`);
  await page.waitFor('!!document.querySelector("#toast").textContent');
  await page.settled();
  return page.inPage('document.querySelector("#toast").textContent');
}
/** Type into fields of the open window. @param {any} page @param {Object<string, string|number>} values */
const type = (page, values) => page.inPage(`(Object.entries(${JSON.stringify(values)}).forEach(([n, v]) => {
  document.querySelector('#modal [name="' + n + '"]').value = v;
}), true)`);
/** Open the document window, and from it a further window if a button is named. @param {any} page @param {number} id @param {string} [button] */
async function openReceipt(page, id, button) {
  await page.inPage(`(document.querySelector("#modal").close(), invoiceReceiptDialog(${id}), true)`);
  await page.waitFor(`!!document.querySelector('#modal[open] ${button || '#receiptdialog-pay'}')`);
  if (button) await page.inPage(`(document.querySelector('${button}').click(), true)`);
  await page.settled();
}
const CHANGED = /inzwischen/i;

/** A payment and a refund typed while another device booked. @param {any} page */
async function payment(page) {
  const inv = await invoice('Zahlung');
  await openReceipt(page, inv.id);
  await call('POST', `invoices/${inv.id}/payment`, { amount: 30 });
  await type(page, { pay_amount: '40' });
  const said = await press(page, '#receiptdialog-pay');
  ok(CHANGED.test(said), `payment: says why: ${said}`);
  ok((await held(inv.id)).state.paid === 30, `payment: nothing booked on top (${(await held(inv.id)).state.paid})`);
  await page.waitFor('document.querySelector(\'#modal[open] [name="pay_amount"]\')?.value.startsWith("70")');
  const again = await press(page, '#receiptdialog-pay');
  ok((await held(inv.id)).state.paid === 100, `payment: with the current amount in view it books: ${again}`);
}

/** A credit note while another device made one. @param {any} page */
async function creditNote(page) {
  const inv = await invoice('Gutschrift');
  await openReceipt(page, inv.id, '#receiptdialog-credit');
  await call('POST', `invoices/${inv.id}/credit-note`, { amount: 10, reason: 'Kratzer' });
  await type(page, { amount: '10', reason: 'Kratzer am Deckel' });
  const said = await press(page);
  ok(CHANGED.test(said), `credit note: says why: ${said}`);
  ok((await held(inv.id)).credited === 10, `credit note: not credited twice (${(await held(inv.id)).credited})`);
}

/** A cancellation while another device took a payment or cancelled. @param {any} page */
async function cancellation(page) {
  const paid = await invoice('Storno nach Zahlung');
  await openReceipt(page, paid.id, '#receiptdialog-cancel');
  await call('POST', `invoices/${paid.id}/payment`, { amount: 30 });
  await type(page, { reason: 'Test A' });
  const said = await press(page);
  ok(CHANGED.test(said), `cancellation after a payment: says why: ${said}`);
  ok(!(await held(paid.id)).cancelled_by, 'cancellation after a payment: the window with the old figures cancels nothing');
  const twice = await invoice('Zweimal storniert');
  await openReceipt(page, twice.id, '#receiptdialog-cancel');
  await call('POST', `invoices/${twice.id}/cancel`, { reason: 'B' });
  await type(page, { reason: 'A' });
  const second = await press(page);
  ok(/storniert|inzwischen/.test(second), `second cancellation: says why: ${second}`);
  ok((await held(twice.id)).related.length === 1, 'second cancellation: one cancellation document');
}

/** A reminder while another device took a part payment. @param {any} page */
async function reminder(page) {
  const inv = await invoice('Mahnung');
  const db = new DatabaseSync(path.join(server.data, 'layerholm.db'));
  db.prepare("UPDATE invoices SET due_date = '2026-01-02' WHERE id = ?").run(inv.id);
  db.close();
  await openReceipt(page, inv.id, '#dun-create');
  await page.waitFor('!!document.querySelector(\'#modal[open] [name="level"]\')');
  await call('POST', `invoices/${inv.id}/payment`, { amount: 30 });
  const said = await press(page);
  ok(CHANGED.test(said), `reminder: says why: ${said}`);
  const sent = await call('GET', `invoices/reminders/${inv.id}`);
  ok(sent.length === 0, `reminder: no letter with figures nobody saw (${sent.length})`);
}

/** Merging accessories while another device merged the same entry. @param {any} page */
async function accessoryMerge(page) {
  const acc = [];
  for (const description of ['Nadel', 'Nadel', 'Nadel']) acc.push(await call('POST', 'accessories', { description, category: 'Zubehör', price: 3, date: '2026-12-01' }));
  await page.open('#accessories', 'typeof accItems === "object" && accItems.length >= 3');
  await page.inPage(`(accMergeDialog(accItems.find((x) => x.id === ${acc[0].id})), true)`);
  await call('POST', `accessories/${acc[0].id}/merge`, { into: acc[1].id });
  await type(page, { into: acc[2].id });
  const said = await press(page);
  const items = (await call('GET', 'accessories')).items;
  ok(CHANGED.test(said), `accessory merge: says why: ${said}`);
  ok(items.find((x) => x.id === acc[1].id).pack_total === 2 && items.find((x) => x.id === acc[2].id).pack_total === 1, 'accessory merge: stock counted once');
  // the same for the window that renames it: the new name must not land on the item it went into
  let refused = '';
  try { await call('PUT', `accessories/${acc[0].id}`, { description: 'Umbenannt' }); } catch (e) { refused = e.message; }
  ok(/ 409 /.test(refused) && !(await call('GET', 'accessories')).items.some((x) => x.description === 'Umbenannt'), `accessory rename: refused: ${refused}`);
}

/** Merging small parts while another device merged the same entry. @param {any} page */
async function partMerge(page) {
  const parts = [];
  for (const name of ['Magnet', 'Magnet B', 'Magnet C']) parts.push(await call('POST', 'parts', { name, stock: 5 }));
  await page.open('#small-parts', 'typeof partsMergeDialog === "function"');
  await page.inPage(`(document.querySelector("#modal").close(), partsMergeDialog(${JSON.stringify(parts[0])}), true)`);
  await page.waitFor('!!document.querySelector(\'#modal[open] [name="into"]\')');
  await call('POST', `parts/${parts[0].id}/merge`, { into: parts[1].id });
  await type(page, { into: parts[2].id });
  const partSaid = await press(page);
  const stocks = (await call('GET', 'parts')).items.map((x) => x.stock).sort((a, b) => a - b).join();
  ok(/nicht (mehr )?(gefunden|da|vorhanden)|gibt es nicht/i.test(partSaid), `part merge: says why: ${partSaid}`);
  ok(stocks === '5,10', `part merge: stock counted once (${stocks})`);
}

/** A spare part ordered while another device ordered one for the same repair. @param {any} page */
async function sparePart(page) {
  const repair = await call('POST', 'repairs', { device_kind: 'other', other_name: 'Trockner', title: 'Lüfter' });
  await page.open('#repairs', 'typeof repPartDialog === "function" && document.querySelector("#view").children.length > 0');
  await page.inPage(`(document.querySelector("#modal").close(), repPartDialog(${JSON.stringify(repair)}), true)`);
  await call('POST', `repairs/${repair.id}/part`, { description: 'Lüfter 40 mm' });
  await type(page, { description: 'Lüfter' });
  const said = await press(page);
  ok(CHANGED.test(said), `spare part: says why: ${said}`);
  ok((await call('GET', 'incoming')).length === 1, `spare part: ordered once (${(await call('GET', 'incoming')).length})`);
}

/** "Lieferung erwartet" of a deleted delivery, and "Zurück in den Zulauf" of pieces another device moved. @param {any} page */
async function incoming(page) {
  for (const x of await call('GET', 'incoming')) await call('DELETE', `incoming/${x.id}`);
  const line = { kind: 'expense', description: 'Klebestift', category: 'Verbrauchsmaterial', qty: 3, price: '2', price_mode: 'unit' };
  const entry = await call('POST', 'incoming', { draft: { date: '2026-12-01', shop: 'Shop A', items: [line] } });
  await page.open('#inflow', 'typeof inflowExpectedDialog === "function" && !!document.querySelector("[data-inflowexpected]")');
  await page.inPage('(document.querySelector("[data-inflowexpected]").click(), true)');
  await call('DELETE', `incoming/${entry.id}`);
  await type(page, { note: 'kommt morgen' });
  const said = await press(page);
  ok(!(await call('GET', 'incoming')).length, 'expected delivery: a deleted order does not come back');
  ok(/nicht|gelöscht|gebucht/.test(said) && !/Fehler/.test(said), `expected delivery: says why: ${said}`);
  const bought = await call('POST', 'receipt', { date: '2026-12-02', shop: 'Shop B', items: [line] });
  const purchase = (await call('GET', 'purchases')).find((p) => p.id === bought.purchase_id);
  await page.inPage(`(document.querySelector("#modal").close(), inflowPurchaseDialog(${JSON.stringify(purchase)}), true)`);
  await page.waitFor('!!document.querySelector("#modal[open] #inflow-pick-all")');
  await page.inPage('(document.querySelector("#inflow-pick-all").click(), true)');
  const expense = (await call('GET', `purchases/${purchase.id}/items`)).expenses[0];
  await call('POST', `purchases/${purchase.id}/inflow`, { sel: { expenses: { [expense.id]: 2 } } });
  const moved = await press(page);
  const open = (await call('GET', 'incoming')).flatMap((x) => x.draft.items).reduce((n, it) => n + Number(it.qty), 0);
  ok(CHANGED.test(moved), `back to incoming: says why: ${moved}`);
  ok(open === 2, `back to incoming: only what the other device moved is open (${open})`);
}

await edgeSession('edge-two-windows-', server, call, async (page) => {
  await page.open('#invoices', 'typeof invoiceReceiptDialog === "function" && typeof me === "object" && !!me');
  for (const step of [payment, creditNote, cancellation, reminder, accessoryMerge, partMerge, sparePart, incoming]) {
    try { await step(page); } catch (e) { ok(false, `${step.name}: ${e.message}`); }
  }
});
process.exit(process.exitCode || 0);
