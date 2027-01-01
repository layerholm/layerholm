// Offer by link in the browser: the workshop releases from the project window, the customer accepts on the status page; working steps in the
// calculation; „Gewinn“ in „Drucker im Vergleich“. All data made up. Run: EDGE_SHOTS=<folder> node tests/offer-accept-edge-test.mjs
import './offline.mjs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, setFeatures, invoiceSetup } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { edgeClean } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer();
await invoiceSetup(call);
await setFeatures(call, { guest_link: true, invoicing: true, quotation: true, offer_accept: true, work_steps: true, printer_compare: true });
const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
const printer = (await call('GET', 'printers'))[0] || await call('POST', 'printers', { name: 'Eins' });

/** A project with an agreed price. @param {string} name @returns {Promise<any>} */
async function makeProject(name) {
  const p = await call('POST', 'projects', { name, customer_id: customer.id });
  await call('PUT', `projects/${p.id}`, { name, customer_id: customer.id, price_agreed: 119 });
  return p;
}
const project = await makeProject('Halterung für das Regal im Flur');
const paid = await makeProject('Bezahltes Schild');
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
db.prepare('INSERT INTO prints (name, date, printer_id, project_id, cost_total, cost_markup, grams, duration_s, success) VALUES (?, ?, ?, ?, 9, 0, 40, 3600, 1)')
  .run('Schild', '2027-01-05', printer.id, paid.id);
db.prepare('UPDATE projects SET paid = 1 WHERE id = ?').run(paid.id);
db.close();

const WINDOW = `document.querySelector('#pj-offer .btn-row') && document.querySelector('#pj-work-add')`;
const SCREENS = [['375-hell', 375, 'light'], ['1280-hell', 1280, 'light'], ['375-dunkel', 375, 'dark'], ['1280-dunkel', 1280, 'dark']];

/** Run a check for every width and colour scheme. @param {any} edge @param {(tag: string, width: number) => Promise<void>} run */
async function screens(edge, run) {
  for (const [tag, width, scheme] of SCREENS) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await screenSize(edge, width, 900);
    await run(tag, width);
  }
}

/** Two working steps: the field „Eigene Arbeit (h)“ gives way; releasing saves the window first. @param {any} page */
async function stepsAndRelease(page) {
  await page.open(`#projects?id=${project.id}`, WINDOW);
  await page.inPage('window.confirm = () => true');
  for (const [name, minutes, qty] of [['Lackieren', '20', '4'], ['Schleifen', '10', '1']]) {
    await page.inPage(`(() => { document.querySelector('#pj-work-add').click(); const row = [...document.querySelectorAll('.work-step')].pop();
      for (const [k, v] of Object.entries({ name: '${name}', minutes: '${minutes}', qty: '${qty}' })) {
        const field = row.querySelector('[data-work="' + k + '"]'); field.value = v; field.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
  }
  await page.inPage(`document.querySelector('#pj-work-shown').click()`);
  ok(await page.inPage(`document.querySelector('[name="quote_labor_h"]').closest('label').hidden`), 'with steps the single field is hidden');
  ok((await page.inPage(`document.querySelector('#pj-work-sum').textContent`)).includes('90'), 'the sum says 90 minutes');
  await page.inPage(`document.querySelector('#pj-offer-release').click()`);
  await page.waitFor(`document.querySelector('#pj-offer')?.innerText.includes('Fassung 1')`);
  await page.settled();
  const steps = (await call('GET', `sales/steps/${project.id}`)).steps;
  ok(steps.length === 2 && steps[0].shown, 'the steps are saved with the release');
}

/** Pictures of the project window and the status page. @param {any} page @param {any} edge @param {string} token */
async function pictures(page, edge, token) {
  await screens(edge, async (tag, width) => {
    await page.open(`#projects?id=${project.id}`, WINDOW);
    await edgeClean(edge, ok, `${tag}: project window`, width);
    await page.inPage(`document.querySelector('#pj-offer').scrollIntoView({ block: 'end' })`);
    await page.shot(`offer-window-${tag}`);
    await page.inPage(`document.querySelector('#pj-work').scrollIntoView({ block: 'start' })`);
    await page.shot(`steps-${tag}`);
    await page.open(`a/${token}`, `document.querySelector('[data-answer="yes"]')`);
    await edgeClean(edge, ok, `${tag}: status page`, width);
    await page.shot(`offer-page-${tag}`);
    await page.inPage(`document.querySelector('[data-answer="yes"]').click()`);
    await edgeClean(edge, ok, `${tag}: status page, question`, width);
    await page.shot(`offer-ask-${tag}`);
  });
}

/** The customer accepts by clicking. @param {any} page @param {string} token */
async function accept(page, token) {
  await page.open(`a/${token}`, `document.querySelector('[data-answer="yes"]')`);
  await page.inPage(`document.querySelector('[data-answer="yes"]').click()`);
  await page.inPage(`document.querySelector('[data-send]').click()`);
  ok((await page.inPage(`document.querySelector('#answer-error').textContent`)).includes('Namen'), 'without a name nothing is sent');
  await page.inPage(`(document.querySelector('#answer-name').value = 'Anna Alt', document.querySelector('[data-send]').click())`);
  await page.waitFor(`document.body.innerText.includes('Angenommen: Fassung 1')`);
  ok((await call('GET', `sales/offer/${project.id}`)).offer.answer_name === 'Anna Alt', 'the click on the status page accepts');
}

/** What both sides see afterwards, and the profit column. @param {any} page @param {any} edge @param {string} token */
async function afterwards(page, edge, token) {
  await screens(edge, async (tag, width) => {
    await page.open(`a/${token}`, `document.body.innerText.includes('Angenommen')`);
    await edgeClean(edge, ok, `${tag}: accepted`, width);
    await page.shot(`offer-accepted-${tag}`);
    await page.open('#waiting', `document.body.innerText.includes('wurde angenommen')`);
    await edgeClean(edge, ok, `${tag}: waiting list`, width);
    await page.shot(`offer-waiting-${tag}`);
    await page.open('#print-statistics?t=statistics', `document.querySelector('#view table')`);
    await page.shot(`printer-profit-${tag}`);
  });
}

await edgeSession('edge-offer-', S, call, async (page, edge) => {
  await screenSize(edge, 1280, 900);
  await stepsAndRelease(page);
  const view = await call('GET', `sales/offer/${project.id}`);
  ok(view.offer?.state === 'open' && !!view.token, 'the window releases version 1');
  await pictures(page, edge, view.token);
  await accept(page, view.token);
  await afterwards(page, edge, view.token);
});
