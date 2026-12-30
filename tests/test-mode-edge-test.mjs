// Test mode in the browser (Edge headless): every new button and switch is clicked and its effect checked – the question after "I sell"
// (settings and setup wizard), the switch in the invoice settings, the notice on pages and windows, the mail window, going live.
// Layout at 375 and 1280 px, light and dark. With TEST_MODE_SHOTS=<folder> one PNG per case is written there.
import crypto from 'node:crypto';
import { ok, skip, startServer, client } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, wait, edgeOpen, edgeShot, eachScreen, overflowOn, ERROR_CATCHER } from './edge-cdp.mjs';
import { ADDRESS, mustCall, setUpSeller } from './test-mode-setup.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const SHOTS = process.env.TEST_MODE_SHOTS || '';
const s = await startServer();
const call = client(s.H);
const must = mustCall(call);
let edge, start;
/** Value of an expression in the page. @param {string} expr @returns {Promise<any>} */
const see = (expr) => edge.evalInPage(expr);
/** Wait until an expression holds (10 s). @param {string} expr @returns {Promise<boolean>} */
async function until(expr) {
  for (let n = 0; n < 50; n += 1) {
    if (await see(`!!(function () { try { return ${expr}; } catch { return false; } })()`)) return true;
    await wait(200); // step between two looks
  }
  return false;
}
/** Click the element as soon as it is there; false if it never appears. @param {string} selector @returns {Promise<boolean>} */
async function click(selector) {
  if (!(await until(`document.querySelector('${selector}')`))) return false;
  await see(`document.querySelector('${selector}').click()`);
  return true;
}
/** Visible text of an element. @param {string} selector @returns {Promise<string>} */
const textOf = (selector) => see(`(document.querySelector('${selector}') || {}).innerText || ''`);
/** Is the test on, as the server says? @returns {Promise<boolean>} */
const serverOn = async () => (await must('GET', 'invoices/test-mode')).on;
/** Open a page of the app. @param {string} hash @param {string} ready @returns {Promise<boolean>} */
const open = (hash, ready) => edgeOpen(edge, `${s.H}/#${hash}`, ready);
/** Pictures and width check of what is on screen in all four combinations. @param {string} name @returns {Promise<void>} */
async function screens(name) {
  await eachScreen(edge, async ({ tag, width, dark }) => {
    await wait(150); // the width settles after the switch
    const over = await overflowOn(edge, width);
    ok(!over, `${name} ${tag}: nothing sticks out ${over}`);
    await edgeShot(edge, SHOTS, `${name}-${width}-${dark ? 'dark' : 'light'}`);
  });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [] });
}
/** Expand the settings group and wait for an element in it. @param {string} group @param {string} selector @returns {Promise<boolean>} */
async function settingsGroup(group, selector) {
  await open('settings', `document.querySelector('[data-grp="${group}"]')`);
  await see(`document.querySelector('[data-grp="${group}"]').open = true`);
  return until(`document.querySelector('${selector}')`);
}
/** Choose "I sell" in the settings and confirm the liability notice if it comes. @returns {Promise<void>} */
async function chooseSelling() {
  await settingsGroup('others', 'input[name="usage_type"]');
  await see(`[...document.querySelectorAll('input[name="usage_type"]')].find((r) => legacyValue('usage', r.value) === 'selling').click()`);
  if (await until("document.querySelector('#liability-dlg, #test-mode-offer')") && await see("!!document.querySelector('#liability-dlg')")) {
    await click('#liability-dlg button[type=submit]');
  }
}
/** Back to "only for me" through the server. @returns {Promise<void>} */
const backToPersonal = () => must('PUT', 'settings', { usage_type: 'personal' });

try {
  await setUpSeller(must, crypto.randomBytes(9).toString('hex'));
  const real = await must('POST', 'customers', { name: 'Bestand GmbH', email: 'kunde@example.com', ...ADDRESS });
  const p = await must('POST', 'projects', { name: 'Halter' });
  await must('PUT', `projects/${p.id}`, { name: 'Halter', customer_id: real.id, price_agreed: 119 });
  await backToPersonal();
  ({ start, edge } = await edgeBegin('edge-testmode-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, call.jar.a, s.H);

  // ---- question after "I sell": "try first" is preselected; "Später" and "start for real" leave the test off ----
  await chooseSelling();
  ok(await until("document.querySelector('#test-mode-offer')"), 'after "I sell" the app asks: try first?');
  ok(await see("document.querySelector('#test-mode-offer input[value=test]').checked"), '"try first" is preselected');
  await screens('question');
  await click('#test-mode-offer .m-foot [data-close]');
  await wait(400); // nothing may reach the server in this time
  ok(!(await serverOn()), '"Später": test stays off');
  await backToPersonal();
  await chooseSelling();
  await click('#test-mode-offer input[value=live]');
  await click('#test-mode-offer button[type=submit]');
  await wait(400); // nothing may reach the server in this time
  ok(!(await serverOn()), '"start for real right away": test stays off');
  await backToPersonal();
  await chooseSelling();
  await click('#test-mode-offer button[type=submit]');
  ok(await until('testModeOn()') && await serverOn(), '"try first" + "Weiter": test is on');

  // ---- switch in the invoice settings ----
  ok(await settingsGroup('invoice', '#test-mode-switch'), 'switch in the invoice settings');
  ok(await see("document.querySelector('#test-mode-switch').checked"), 'switch shows: on');
  ok(/Testmodus/.test(await textOf('#test-banner')), 'notice above the settings');
  await screens('settings');
  await click('#test-mode-switch');
  ok(await until("document.querySelector('#test-mode-finish')"), 'switching off asks first');
  await click('#test-mode-finish [data-close]');
  ok(await until("!document.querySelector('#test-mode-finish') && document.querySelector('#test-mode-switch').checked") && await serverOn(),
    'cancel: switch stays on, test keeps running');

  // ---- test data, pages and windows ----
  await must('POST', 'customers', { name: 'Probekunde', email: 'probe@example.com', ...ADDRESS });
  const inv = await must('POST', `invoices/project/${p.id}`, {});
  await must('POST', `invoices/${inv.id}/reminder`, { level: 1 });
  for (const [hash, ready] of [['invoices', "document.querySelector('[data-receipt]')"], ['customers', "document.querySelector('[data-customerid]')"],
    ['dunnings', "document.querySelector('[data-dun]')"], ['board', "document.querySelector('#view').children.length"]]) {
    await open(hash, ready);
    ok(await until("!document.querySelector('#test-banner').hidden"), `notice on #${hash}`);
    if (hash !== 'board') ok(/Test/.test(await textOf('#view .pill.warn')) || hash === 'dunnings', `#${hash}: test entry marked`);
    await screens(`page-${hash}`);
  }
  await open('customers', "document.querySelector('[data-customerid]')");
  await click('[data-customerid]');
  ok(await until("document.querySelector('#modal[open] .test-note')"), 'notice in the customer window');
  await open('stock', "document.querySelector('#view').children.length");
  ok(await see("document.querySelector('#test-banner').hidden"), 'no notice on the spools page');
  await open('invoices', "document.querySelector('#ledger-new')");
  await click('#ledger-new');
  ok(await until("document.querySelector('#modal .test-note')"), 'notice in the window "new invoice"');
  await screens('window-new-invoice');
  await open('invoices', "document.querySelector('[data-receipt]')");
  await click('[data-receipt]');
  ok(await until("document.querySelector('#modal .test-note')"), 'notice in the receipt window');
  await click('#receiptdialog-mail');
  ok(await until("document.querySelector('#modal input[name=to]')"), 'mail window opens');
  ok(await see("document.querySelector('#modal input[name=to]').readOnly && document.querySelector('#modal input[name=to]').value === 'ich@example.org'"),
    'mail window: recipient is the own address and cannot be changed');
  ok(/nie an den Kunden/.test(await textOf('#modal')), 'mail window says so before sending');
  await screens('window-mail');
  await open('board', "document.querySelector('#view').children.length && typeof projectEdit === 'function'");
  await see(`api('GET', 'projects').then((list) => projectEdit(list.find((x) => x.id === ${p.id}), []))`);
  ok(await until("document.querySelector('#pj-sales .test-note')"), 'notice in the invoice part of the project window');
  await screens('window-project');

  // ---- going live, from the button of the notice ----
  await open('invoices', "document.querySelector('#test-banner [data-test-live]')");
  await click('#test-banner [data-test-live]');
  ok(await until("document.querySelector('#test-mode-finish')"), 'button of the notice opens the going-live window');
  const body = await textOf('#test-mode-finish .m-body');
  ok(/1 Testrechnung\b/.test(body) && /1 Mahnung/.test(body) && /1 Testkunde\b/.test(body) && /bleiben/.test(body), 'window names the numbers and what stays');
  await screens('window-going-live');
  await click('#test-mode-finish button[type=submit]');
  await wait(500); // nothing may be deleted in this time
  ok(await see("!!document.querySelector('#test-mode-finish')") && await serverOn(), 'without the tick nothing is deleted');
  await click('#test-mode-finish input[name=confirm]');
  await click('#test-mode-finish button[type=submit]');
  ok(await until("document.querySelector('#test-mode-done')"), 'afterwards the app says what was deleted');
  ok(/Gelöscht/.test(await textOf('#test-mode-done')) && !(await serverOn()), 'test is over');
  await screens('window-done');
  await click('#test-mode-done button[type=submit]');
  ok(await until("document.querySelector('#test-banner') && document.querySelector('#test-banner').hidden && !testModeOn()"), 'no notice after going live');
  const ledger = await must('GET', 'invoices/ledger');
  ok(!(ledger.rows || ledger.items || ledger).length, 'ledger empty');

  // ---- switch on again in the settings (still no real invoice) and go off through the switch ----
  await settingsGroup('invoice', '#test-mode-switch');
  await click('#test-mode-switch');
  ok(await until("document.querySelector('#test-mode-start')"), 'switching on explains first');
  await screens('window-start');
  await click('#test-mode-start .m-head [data-close]');
  ok(await until("!document.querySelector('#test-mode-start') && !document.querySelector('#test-mode-switch').checked") && !(await serverOn()),
    'closed: switch stays off');
  await click('#test-mode-switch');
  await click('#test-mode-start button[type=submit]');
  ok(await until('testModeOn()') && await serverOn(), '"Test starten": on');
  await click('#test-banner [data-test-live]');
  await click('#test-mode-finish input[name=confirm]');
  await click('#test-mode-finish button[type=submit]');
  await click('#test-mode-done button[type=submit]');

  // ---- setup wizard ----
  await backToPersonal();
  await open('stock', "document.querySelector('#view').children.length && typeof authWizardStep === 'function'");
  await see('authWizardStep(1)');
  await until("document.querySelector('input[name=\"wz-usage_type\"]')");
  await see(`[...document.querySelectorAll('input[name="wz-usage_type"]')].find((r) => legacyValue('usage', r.value) === 'selling').click()`);
  if (await until("document.querySelector('#liability-dlg, #test-mode-offer')") && await see("!!document.querySelector('#liability-dlg')")) {
    await click('#liability-dlg button[type=submit]');
  }
  ok(await until("document.querySelector('#test-mode-offer')"), 'setup wizard asks too');
  await click('#test-mode-offer button[type=submit]');
  ok(await until('testModeOn()') && await serverOn(), 'wizard: "try first" switches the test on');

  // ---- locked after the first real invoice ----
  await must('POST', 'invoices/test-mode', { action: 'finish', confirm: true });
  await must('POST', `invoices/project/${p.id}`, {});
  await settingsGroup('invoice', '#test-mode-switch');
  ok(await see("document.querySelector('#test-mode-switch').disabled") && /echte Rechnung/.test(await textOf('#test-mode-card')), 'locked with reason');
  await screens('settings-locked');
  ok((await see('window.__errors.join(" | ")')) === '', `no browser errors: ${await see('window.__errors.join(" | ")')}`);
} catch (e) {
  ok(false, `${e.stack || e}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await s.stop();
}
process.exit(process.exitCode || 0);
