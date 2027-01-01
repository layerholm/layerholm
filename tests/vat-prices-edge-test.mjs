// Prices with or without VAT in Edge (375 and 1280 px, light and dark): the settings, the spool window, a goods receipt line. The other
// amount follows what is typed, the saved spool holds both, and with the switch off no field shows.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, userActions } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** New spool without a word about VAT. */
const spool = (await call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PETG', color: 'Rot', weight_g: 1000, price: 20 }));

/** Is the VAT choice anywhere on the screen? @param {any} page @returns {Promise<number>} */
const boxes = (page) => page.inPage("document.querySelectorAll('.vat-box').length");

/** The VAT choice of the first goods receipt line: the price is typed without VAT. */
const PICK_NET = "(() => { const s = document.querySelector('#lines [data-k=vat_mode]'); s.value = 'net';"
  + " s.dispatchEvent(new Event('change', { bubbles: true })); })()";
/** Text of an element. @param {any} page @param {string} selector @returns {Promise<string>} */
const text = (page, selector) => page.inPage(`document.querySelector('${selector}').textContent`);

/** A goods receipt line typed without VAT says both amounts. @param {any} page @param {string} tag */
async function receipt(page, tag) {
  const { run, type } = userActions(() => page);
  await page.open('#goods-receipt', "!!document.querySelector('#lines .vat-box')");
  await type('#lines [data-k=price]', '10');
  await run(PICK_NET);
  const other = await text(page, '#lines .vat-other');
  ok(/11,90/.test(other), `${tag}: goods receipt line says the paid amount (${other})`);
  ok(/bezahlt\s11,90/.test(await text(page, '[data-linesum]')), `${tag}: the line sum names what is paid`);
  ok(await page.inPage("document.querySelector('[data-h=shipping]').closest('[data-vat-scope]').querySelector('.vat-other').textContent") === '',
    `${tag}: no amount beside an empty shipping`);
}

/**
 * Settings, goods receipt and spool window at one width and colour scheme.
 * @param {any} page
 * @param {any} edge
 * @param {number} width
 * @param {string} scheme
 */
async function look(page, edge, width, scheme) {
  const { run } = userActions(() => page), tag = `${width} ${scheme}`;
  await screenSize(edge, width, width < 700 ? 800 : 900);
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  await page.open('#settings?g=purchase&f=buy-form', "!!document.querySelector('#buy-form [name=price_vat_basis]') && !!document.querySelector('#vat-bulk *')");
  await page.settled();
  await run("document.querySelector('#buy-form [name=price_vat_basis]').scrollIntoView({ block: 'center' })");
  await page.check(tag, 'settings', width);
  await page.shot(`vat-settings-${width}-${scheme}`);
  await receipt(page, tag);
  await page.check(tag, 'goods receipt', width);
  await page.shot(`vat-receipt-${width}-${scheme}`);
  await page.open(`#spool?id=${spool.id}`, "!!document.querySelector('#modal[open]')");
  await run(`formEditRecord('spools', ${JSON.stringify(spool)}, () => {})`);
  await page.waitFor("!!document.querySelector('#modal[open] .vat-box')");
  await run("document.querySelector('#modal .vat-box').scrollIntoView({ block: 'center' })");
  await page.settled();
  await page.check(tag, 'spool window', width);
  await page.shot(`vat-spool-${width}-${scheme}`);
  await run('document.querySelector("#modal").close()');
}

/** A receipt typed without VAT is booked with both amounts. @param {any} page @param {any} edge */
async function book(page, edge) {
  const { run, click, type } = userActions(() => page);
  await screenSize(edge, 375, 800);
  await page.open('#goods-receipt', "!!document.querySelector('#lines .vat-box')");
  await run("store.set('receiptDraft', null)");
  await page.open('#goods-receipt', "!!document.querySelector('#lines .vat-box')");
  await type('#lines [data-k=manufacturer]', 'Demo');
  await type('#lines [data-k=material]', 'PLA');
  await type('#lines [data-k=price]', '10');
  await run(PICK_NET);
  await click('#book');
  await page.waitFor("!document.querySelector('#lines [data-k=manufacturer]')?.value");
  const booked = (await call('GET', 'spools')).find((s) => s.manufacturer === 'Demo');
  ok(booked && booked.price === 11.9 && booked.price_net === 10 && booked.vat_mode === 'net',
    `booked as typed (${booked?.price}, ${booked?.price_net}, ${booked?.vat_mode})`);
}

await edgeSession('edge-vat-', S, call, async (page, edge) => {
  await screenSize(edge, 1280, 800);
  await page.open('#goods-receipt', "!!document.querySelector('#lines [data-k=price]')");
  ok(await boxes(page) === 0, 'switch off: the goods receipt shows no choice');
  await setFeatures(call, { purchase_vat: true });
  for (const [width, scheme] of [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']]) await look(page, edge, width, scheme);
  await book(page, edge);
});
