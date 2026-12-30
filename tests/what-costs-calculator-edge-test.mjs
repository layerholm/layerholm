// The cost calculator offers „Was kostet das?“ (handbook, chapter 15): the button opens the dialog with name, weight and print time of
// the form, and the dialog shows a price. Clicked in headless Edge (127.0.0.1 only; without Edge: skipped).
// Control: before, there was no button; a button without a listener leaves the dialog closed.
import { ok, setFeatures, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });

/** Put a text into a field as typing does. @param {any} page @param {string} selector @param {string} text @returns {Promise<unknown>} */
const fill = (page, selector, text) => page.inPage(`(() => { const el = document.querySelector('${selector}'); el.value = '${text}';
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** Value of a field of the open dialog. @param {any} page @param {string} name @returns {Promise<string>} */
const field = (page, name) => page.inPage(`document.querySelector('#modal [name="${name}"]').value`);

/** Two materials and a print time, then the button. @param {any} page */
async function fromTheForm(page) {
  await fill(page, '#pf-name', 'Vase');
  await fill(page, '#pf-h', '1');
  await fill(page, '#pf-m', '30');
  await page.inPage("document.querySelector('#pf-add').click()");
  await page.inPage("(() => { const g = document.querySelectorAll('[data-k=grams]'); [['100', g[0]], ['25,5', g[1]]].forEach(([v, el]) => { el.value = v;"
    + " el.dispatchEvent(new Event('input', { bubbles: true })); }); })()");
  await page.inPage("(() => { const s = document.querySelector('[data-k=spool_id]'); s.value = [...s.options].find((o) => /PLA/.test(o.text)).value;"
    + " s.dispatchEvent(new Event('change', { bubbles: true })); })()");
  ok(await page.waitFor("/2,00/.test(document.querySelector('#pf-cost').innerText)"), 'the calculator takes the chosen spool: 100 g for 2,00 €');
  const total = await page.inPage("document.querySelector('#pf-cost .big').innerText");
  await page.inPage("document.querySelector('#pf-what-costs').click()");
  ok(await page.waitFor("document.querySelector('#modal').open && document.querySelector('#modal [name=\"what_costs_grams\"]')"), 'the button opens the dialog');
  const got = [await field(page, 'what_costs_name'), await field(page, 'what_costs_grams'), await field(page, 'what_costs_time')];
  ok(JSON.stringify(got) === JSON.stringify(['Vase', '125,5', '1:30']), `name, weight and time of the form: ${JSON.stringify(got)}`);
  ok(await page.waitFor("/€/.test(document.querySelector('#what-costs-result').innerText)"), 'the dialog shows a price');
  const exact = await page.inPage("[...document.querySelectorAll('#what-costs-result .item')].find((x) => /genau/.test(x.textContent)).querySelector('b').textContent");
  ok(exact === total, `dialog and calculator show the same sum: ${exact} / ${total}`);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'what-costs-0815' });
  await setFeatures(call, { what_costs: true, calculator: true });
  await call('POST', 'printers', { name: 'P1', power_w: 100, price: 500, lifetime_hours: 5000 });
  await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', weight_g: 1000, price: 20 });
  await call('POST', 'spools', { manufacturer: 'T', material: 'PETG', weight_g: 1000, price: 40 });
  await edgeSession('edge-costs-', S, call, async (page) => {
    ok(await page.open('#calculator', "document.querySelector('#pf-manual')"), 'calculator open');
    await page.inPage("document.querySelector('#pf-manual').click()");
    ok(await page.waitFor("document.querySelector('#pf-what-costs') && document.querySelector('[data-k=grams]')"), 'form open');
    await fromTheForm(page);
    await page.check('calculator', 'dialog', 1280);
  });
} catch (err) {
  ok(false, `Error: ${err.message}`);
  await S.stop();
}
