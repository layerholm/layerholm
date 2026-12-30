// The question about finished pieces in the browser: after „Rechnung stellen“ and after „Stornorechnung erstellen“, with „Ja“ and „Nein“, silent with
// the switch off, and a failing stock keeps the invoice. LAYERHOLM_SHOTS=<folder> writes a picture of every screen.
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil, invoiceSetup } from './helpers.mjs';
import { edgeStop, edgeCookie, edgeOpen, edgeShot, edgeClean, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';
import { pageStart, open } from './product-edge-page.mjs';

const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const { S, api, start, edge, run, click, until, save } = await pageStart('edge-bill-stock-');
/** Call and hand out the body. @param {string} method @param {string} path @param {unknown} [body] */
const call = async (method, path, body) => (await api(method, path, body)).body;
/** Stored, reserved and handed over pieces. */
const numbers = async () => {
  const v = (await call('GET', 'products')).products[0].variants[0];
  return `${v.stored}/${v.reserved}/${v.sold}`;
};
/** The text of the window holds this. @param {string} text */
const shows = (text) => until(`${open} && document.querySelector('#modal').textContent.includes(${JSON.stringify(text)})`);
/** Pictures and checks in all four screens. @param {string} name */
const screens = (name) => eachScreen(edge, async ({ tag, width }) => {
  await edgeClean(edge, ok, `${tag}: ${name}`, width);
  await edgeShot(edge, SHOTS, `${name}-${tag.replace(/ /g, '-')}`);
});

/** A project for a customer with reserved pieces. @param {string} name @param {number} customer @param {Record<string, any>} booking */
async function reserved(name, customer, booking) {
  const { id } = await call('POST', 'projects', { name });
  await call('PUT', `projects/${id}`, { name, customer_id: customer, price_agreed: 30, stage: 'delivered' });
  await call('POST', `products/${booking.product}/moves`, { variant_id: booking.variant, kind: 'reserved', qty: booking.qty, project_id: id });
  return id;
}

/** Issue the invoice of a project through its window. @param {number} id */
async function issue(id) {
  await edgeOpen(edge, `${S.H}/#projects`, 'document.querySelector("#view").children.length > 0 && !!state.settings?.ui && typeof projectEdit === "function"');
  await run(`window.open = () => null; window.confirm = () => true; api('GET', 'projectsummary?id=${id}').then((r) => projectEdit(r[0], []))`);
  await until('document.querySelector("#pd-issue")');
  await click('#pd-issue');
  await shows('Rechnung stellen:');
  await click('#modal button[type=submit]');
}

/** Cancel the invoice of a project through the window of the document. @param {number} id project */
async function cancel(id) {
  const [doc] = await call('GET', `invoices/project/${id}`);
  await edgeOpen(edge, `${S.H}/#invoices`, 'typeof invoiceReceiptDialog === "function" && !!state.settings?.ui');
  await run(`window.open = () => null; window.confirm = () => true; invoiceReceiptDialog(${doc.id})`);
  await until('document.querySelector("#receiptdialog-cancel")');
  await click('#receiptdialog-cancel');
  await until('document.querySelector("#modal [name=reason]")');
  await run("document.querySelector('#modal [name=reason]').value = 'Falsch'");
  await click('#modal button[type=submit]');
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await invoiceSetup(call);
  await setFeatures(api, { product_stock: true });
  const customer = (await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' })).id;
  const product = (await call('POST', 'products', { name: 'Aufbewahrungsdose mit sehr langem Namen für das Regal' })).id;
  const variant = (await call('GET', 'products')).products[0].variants[0].id;
  await call('POST', `products/${product}/moves`, { variant_id: variant, kind: 'opening', qty: 10, unit_cost: 2 });
  const booking = { product, variant, qty: 3 };
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);

  const shelf = await reserved('Regal', customer, booking);
  await issue(shelf);
  ok(await shows('3 Stück aus dem Bestand nehmen?'), 'after the invoice: the question');
  ok(await numbers() === '10/3/0', `nothing booked before the answer: ${await numbers()}`);
  await screens('ask');
  await save();
  ok(await numbers() === '7/0/3', `"Ja": handed over: ${await numbers()}`);
  await cancel(shelf);
  ok(await shows('3 Stück zurück in den Bestand?'), 'after the cancellation: the question');
  await screens('back');
  await save();
  ok(await numbers() === '10/3/0', `"Ja, zurück": reserved again: ${await numbers()}`);

  const box = await reserved('Kiste', customer, booking);
  await issue(box);
  ok(await shows('3 Stück aus dem Bestand nehmen?'), 'second project: the question');
  await click('#modal .m-foot [data-close]');
  ok(await until(`!${open}`) && await numbers() === '10/6/0', `"Nein": nothing changes: ${await numbers()}`);

  await setFeatures(api, { product_stock: true, invoice_stock: false });
  const silent = await reserved('Dose', customer, booking);
  await issue(silent);
  ok(await waitUntil(async () => (await call('GET', `invoices/project/${silent}`)).length === 1, 10000), 'switch off: the invoice is issued');
  await new Promise((r) => setTimeout(r, 1500)); // nothing may appear, so there is no condition to wait for
  ok(!await run(`${open} && document.querySelector('#modal').textContent.includes('aus dem Bestand nehmen')`), 'switch off: no question');

  // as after a new installation: the question is on, the finished pieces it asks about are off
  await setFeatures(api, { product_stock: false, invoice_stock: true });
  const plain = Number((await call('POST', 'projects', { name: 'Ohne Bestand' })).id);
  await call('PUT', `projects/${plain}`, { name: 'Ohne Bestand', customer_id: customer, price_agreed: 30, stage: 'delivered' });
  await issue(plain);
  ok(await waitUntil(async () => (await call('GET', `invoices/project/${plain}`)).length === 1, 10000), 'finished pieces off: the invoice is issued');
  await new Promise((r) => setTimeout(r, 1500)); // nothing may appear, so there is no condition to wait for
  ok(!await run('document.body.textContent.includes("Die App konnte den Bestand nicht abfragen")'), 'finished pieces off: no note after the invoice');
  await cancel(plain);
  ok(await waitUntil(async () => (await call('GET', `invoices/project/${plain}`)).length === 2, 10000), 'finished pieces off: the invoice is cancelled');
  await new Promise((r) => setTimeout(r, 1500)); // nothing may appear, so there is no condition to wait for
  ok(!await run('document.body.textContent.includes("Die App konnte den Bestand nicht abfragen")'), 'finished pieces off: no note after the cancellation');

  await setFeatures(api, { product_stock: true, invoice_stock: true });
  const broken = await reserved('Halter', customer, booking);
  await edge.dispatch('Network.enable');
  await edge.dispatch('Network.setBlockedURLs', { urls: ['*api/products/invoice/*'] });
  await issue(broken);
  ok(await until('document.body.textContent.includes("Die Rechnung ist gestellt. Die App konnte den Bestand nicht abfragen")'), 'failing stock: a note');
  ok((await call('GET', `invoices/project/${broken}`)).length === 1, 'failing stock: the invoice is there');
} finally {
  await edgeStop(start);
  await S.stop();
}
