// The window names the agreed price (run 13, f13o): project list, calculation of the project window and the copied quote text.
// An unreadable number in the calculation is named there instead of being counted as 0, and „Was kostet das?“ says how to type a time.
// Clicked in headless Edge (127.0.0.1 only; without Edge: skipped). Run: node tests/agreed-price-edge-test.mjs
import { ok, setFeatures, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
const OUT = "document.querySelector('#pj-quote-out')";

/** Put a text into a field of the open window as typing does. @param {any} page @param {string} name @param {string} text */
const fill = (page, name, text) => page.inPage(`(() => { const el = document.querySelector('#modal [name="${name}"]'); el.value = ${JSON.stringify(text)};
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);

/** The list, the calculation and the copied text of one project. @param {any} page @param {number} id @param {number} width */
async function projectChecks(page, id, width) {
  ok(await page.open('#projects', "document.body.innerText.includes('Vase')"), 'project list open');
  ok(await page.waitFor("/119,00[^\\n]*\\n?\\s*Kosten/.test(document.body.innerText)"), 'list row names the agreed price');
  await page.check('projects', 'list', width);
  await page.inPage(`projectOpen(${id})`);
  ok(await page.waitFor(`${OUT} && ${OUT}.innerText.includes('Vereinbart')`), 'calculation says that a price is agreed');
  await page.inPage(`navigator.clipboard.writeText = async (t) => { window.__copied = t; }; document.querySelector('#pj-quote-copy').click()`);
  ok(await page.waitFor("window.__copied"), 'quote text copied');
  const copied = String(await page.inPage('window.__copied')).replace(/\s/g, ' ');
  ok(/Preis: 119,00 €/.test(copied), `quote text names the agreed price (${copied.split('\n')[1]})`);
  await page.inPage(`${OUT}.closest('details')?.setAttribute('open', ''); ${OUT}.scrollIntoView()`);
  await page.shot(`agreed-${width}`);
  await page.check('project', 'agreed price', width);
  await fill(page, 'price_agreed', '');
  ok(await page.waitFor(`!${OUT}.innerText.includes('Vereinbart')`), 'without an agreed price the calculation stands alone');
  await fill(page, 'quote_rate', '12x');
  ok(await page.waitFor(`/Stundensatz: „12x“ passt nicht/.test(${OUT}.innerText)`), 'an unreadable hourly rate is named');
  await page.shot(`unreadable-${width}`);
  await page.check('project', 'unreadable number', width);
  await fill(page, 'quote_rate', '');
  await fill(page, 'price_agreed', '119'); // as stored: leaving the page asks nothing
  await page.inPage("document.querySelector('#modal').close()");
}

/** A price that was only typed so far: the quote button stores it first, the quote names it. @param {any} page @param {number} id */
async function typedPrice(page, id) {
  await page.inPage(`window.__offer = null; window.invoicePrintReceipt = (d) => { window.__offer = d; }; projectOpen(${id})`);
  ok(await page.waitFor("document.querySelector('#pd-offer')"), 'project window with the quote button');
  await fill(page, 'price_agreed', '150');
  await page.inPage("document.querySelector('#pd-offer').click()");
  ok(await page.waitFor('window.__offer'), 'quote made');
  const gross = await page.inPage("window.__offer.total");
  const stored = (await call('GET', 'projects')).find((/** @type {any} */ p) => p.id === id).price_agreed;
  ok(gross === 150 && stored === 150, `typed price is stored and stands in the quote (${gross}, stored ${stored})`);
  await page.inPage("document.querySelector('#modal').close()");
  await call('PUT', `projects/${id}`, { name: 'Vase', price_agreed: 119 });
}

/** „Was kostet das?“ with a time that cannot be read. @param {any} page @param {number} width */
async function timeCheck(page, width) {
  ok(await page.open('#projects', `${APP_STARTED} && typeof whatCostsDialog === 'function'`), 'page ready');
  await page.inPage('whatCostsDialog({ grams: 100 })');
  ok(await page.waitFor("document.querySelector('#modal [name=\"what_costs_time\"]')"), 'dialog open');
  await fill(page, 'what_costs_time', 'zwei Stunden');
  ok(await page.waitFor("/Gib die Zeit so ein/.test(document.querySelector('#what-costs-result').innerText)"), 'the dialog says how to type the time');
  await page.shot(`time-${width}`);
  await fill(page, 'what_costs_time', '2:30');
  ok(await page.waitFor("/100 g und 2:30 h/.test(document.querySelector('#what-costs-result').innerText)"), 'the result names weight and time it counted');
  await page.check('what costs', 'result', width);
}

try {
  await call('POST', 'auth/setup', { name: 'chef', password: 'agreed-price-0815' });
  await setFeatures(call, { what_costs: true, calculator: true, projects: true, customers: true, board: true, invoicing: true });
  await call('PUT', 'settings', { usage_type: 'selling', quote_vat_pct: 19, biz_name: 'Sample 3D', biz_street: 'Road 1', biz_zip: '12345', biz_city: 'Town', biz_taxno: '1/2/3' });
  const p = await call('POST', 'projects', { name: 'Vase' });
  await call('PUT', `projects/${p.id}`, { name: 'Vase', price_agreed: 119 });
  const spool = await call('POST', 'spools', { manufacturer: 'T', material: 'PLA', weight_g: 1000, price: 25 });
  await call('POST', 'prints', { name: 'Vase', project_id: p.id, items: [{ spool_id: spool.id, grams: 100 }] });
  await edgeSession('edge-agreed-', S, call, async (page, edge) => {
    for (const [width, theme] of [[375, 'light'], [1280, 'dark']]) {
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
      await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await projectChecks(page, p.id, width);
      await typedPrice(page, p.id);
      await timeCheck(page, width);
    }
  });
} catch (err) {
  ok(false, `Error: ${err.message}`);
  await S.stop();
}
