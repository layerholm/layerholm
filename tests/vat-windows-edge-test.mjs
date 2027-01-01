// Prices without VAT in the windows beside the spool (Edge, 375 and 1280 px, light and dark): accessory, small part, shopping list, spool used up,
// printer, the bulk change of old prices and the question for a small business. Each is typed and saved like a user does.
import './offline.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, runParts, screenSize, userActions } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** The choice "without VAT" in an open window or form. @param {string} root @returns {string} */
const pickNet = (root) => `(() => { const s = document.querySelector('${root} [data-vat=mode]'); s.value = 'net';`
  + " s.dispatchEvent(new Event('change', { bubbles: true })); })()";
/** Saved as typed: 10 without VAT, 11.90 paid? @param {any} row @param {string} what */
const both = (row, what) => ok(row?.price === 11.9 && row?.price_net === 10 && row?.vat_mode === 'net',
  `${what}: both amounts saved (${row?.price}, ${row?.price_net}, ${row?.vat_mode})`);
const OPEN = "!!document.querySelector('#modal[open] .vat-box')", CLOSED = "!document.querySelector('#modal[open]')";

const spool = await call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PETG', color: 'Rot', weight_g: 1000, price: 20 });
const printer = await call('POST', 'printers', { name: 'Testdrucker', price: 500 });
await setFeatures(call, { purchase_vat: true });

/** Page helpers and the Edge connection of the running session (set below). @type {any} */
let page, edge;
const { run, click, type } = userActions(() => page);
/** The open window at both widths and in both colour schemes. @param {string} name */
const look = async (name) => {
  for (const [width, scheme] of /** @type {Array<[number, string]>} */ ([[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']])) {
    await screenSize(edge, width, width < 700 ? 800 : 900);
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await page.settled();
    await page.check(`${width} ${scheme}`, name, width);
    await page.shot(`vatwin-${name}-${width}-${scheme}`);
  }
};
/** Type 10 without VAT into the open window, look at it, save it. @param {string} name @param {Record<string, string>} fields */
const fill = async (name, fields) => {
  await page.waitFor(OPEN);
  for (const [key, value] of Object.entries(fields)) await type(`#modal [name=${key}]`, value);
  await type('#modal [name=price]', '10');
  await run(pickNet('#modal'));
  const other = await page.inPage("document.querySelector('#modal .vat-other').textContent");
  ok(/11,90/.test(other), `${name}: the window says the paid amount (${other})`);
  await look(name);
  await click('#modal [type=submit]');
  await page.waitFor(CLOSED);
};
/** A new accessory is an expense. */
async function accessory() {
  await page.open('#accessories', "!!document.querySelector('#accessories-add')");
  await click('#accessories-add');
  await fill('accessory', { description: 'Testnadeln' });
  both((await call('GET', 'expenses')).find((e) => e.description === 'Testnadeln'), 'accessory');
}
/** A small part, opened again it shows what was typed; a change of the name keeps the amounts. */
async function smallPart() {
  /** The part as stored. */
  const stored = async () => (await call('GET', 'parts')).items.find((p) => /^Testmutter/.test(p.name));
  await page.open('#small-parts', "!!document.querySelector('#pt-add')");
  await click('#pt-add');
  await fill('small part', { name: 'Testmutter' });
  both(await stored(), 'small part');
  await page.waitFor("!!document.querySelector('[data-ptedit]')");
  await click('[data-ptedit]');
  await page.waitFor(OPEN);
  ok(await page.inPage("document.querySelector('#modal [name=price]').value") === '10', 'small part: opened again it shows the typed amount');
  await type('#modal [name=name]', 'Testmutter M3');
  await click('#modal [type=submit]');
  await page.waitFor(CLOSED);
  const again = await stored();
  ok(again?.name === 'Testmutter M3', 'small part: the name is changed');
  both(again, 'small part after a change of the name');
}
/** The own price of an entry on the shopping list. */
async function shopping() {
  await page.open('#shopping', "typeof entryEdit === 'function' && !!document.querySelector('#view > *')");
  await run("entryEdit({ kind: 'other' })");
  await fill('shopping list', { description: 'Testkleber' });
  both((await call('GET', 'shopping')).find((e) => e.description === 'Testkleber'), 'shopping list');
}
/** The question after a spool is used up. */
async function usedUp() {
  await page.open('#spools', "typeof remainingAskReorder === 'function' && !!document.querySelector('#view > *')");
  await run(`remainingAskReorder(${JSON.stringify(spool)})`);
  await fill('spool used up', {});
  both((await call('GET', 'shopping')).find((e) => e.manufacturer === 'Testhaus'), 'spool used up');
}
/** Purchase price on a printer card. */
async function printerCard() {
  const card = `[data-prn="${printer.id}"]`;
  await page.open(`#settings?g=printer&printer=${printer.id}`, `!!document.querySelector('${card} .vat-box')`);
  await run(`document.querySelectorAll('${card} details').forEach((d) => { d.open = true; })`);
  await type(`${card} [name=model]`, 'P1S');
  await type(`${card} [name=price]`, '10');
  await run(pickNet(card));
  await run(`document.querySelector('${card} .vat-box').scrollIntoView({ block: 'center' })`);
  await look('printer');
  await click(`${card} [type=submit]`);
  /** The printer as stored. */
  const stored = async () => (await call('GET', 'printers')).find((p) => p.id === printer.id);
  await waitUntil(async () => (await stored()).price !== 500);
  both(await stored(), 'printer');
}
/** Preview, change and undo for prices that say nothing. */
async function bulk() {
  await page.open('#settings?g=purchase&f=buy-form', "!!document.querySelector('#vat-bulk-preview')");
  await type('#vat-bulk-mode', 'net');
  await click('#vat-bulk-preview');
  await page.waitFor("!!document.querySelector('#vat-bulk-apply')");
  await run("document.querySelector('#vat-bulk-apply').scrollIntoView({ block: 'center' })");
  await look('bulk change');
  /** The price of the old spool. */
  const price = async () => (await call('GET', 'spools')).find((s) => s.id === spool.id).price;
  ok(await price() === 20, 'bulk change: the preview changes nothing');
  await click('#vat-bulk-apply');
  await page.waitFor("!!document.querySelector('#vat-bulk-undo')");
  ok(await price() === 23.8, `bulk change: the old price is taken as without VAT (${await price()})`);
  await click('#vat-bulk-undo');
  await page.waitFor("!document.querySelector('#vat-bulk-undo')");
  ok(await price() === 20, 'bulk change: taken back');
}
/** Whoever ticks "small business" is asked before switching on; "no" leaves it off. */
async function smallBusiness() {
  await call('PUT', 'settings', { biz_small: 1 });
  await setFeatures(call, { purchase_vat: false });
  await page.open('#settings?g=features', "!!document.querySelector('[data-feat=purchase_vat]')");
  await page.inPage('(window.asked = [], window.confirm = (t) => (window.asked.push(t), false), true)');
  await click('[data-feat=purchase_vat]');
  ok(/Kleinunternehmer/.test(await page.inPage('window.asked[0] || ""')), 'small business: the app asks first');
  ok(!(await call('GET', 'settings')).ui?.features?.purchase_vat, 'small business: "no" leaves it off');
  await page.inPage('(window.confirm = () => true)');
  await click('[data-feat=purchase_vat]');
  await page.waitFor("feat('purchase_vat')");
  ok(!!(await call('GET', 'settings')).ui?.features?.purchase_vat, 'small business: "yes" switches it on');
}

await edgeSession('edge-vat-win-', S, call, async (pageNow, edgeNow) => {
  [page, edge] = [pageNow, edgeNow];
  await runParts([accessory, smallPart, shopping, printerCard, bulk, usedUp, smallBusiness]);
});
