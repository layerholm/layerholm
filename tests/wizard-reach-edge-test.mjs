// p19a M3, N1, N3, M1: the setup wizard stores who reaches the guest gateway and opens nothing to the internet without a yes; the
// card for the first spool appears on an open stock page; a second device that was too slow gets the sign-in; the question before
// sample data appears with a single own entry too.
import { client, ok, startServer } from './helpers.mjs';
import { edgeCookie } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, requireEdge } from './edge-page.mjs';

requireEdge();
const app = await startServer({});
const call = client(app.H);
const password = 'admin-password-1234';

/** Press the main button of the wizard. */
const NEXT = "document.querySelector('#modal[open] button[type=submit]').click()";
const TITLE = "((document.querySelector('#modal[open] .m-head') || {}).innerText || '')";
/** Page code of one answer. */
const RADIO = (value) => `document.querySelector('input[name="wz-gateway-reach"][value="${value}"]')`;

/** The second device: its form is filled while the first account is created elsewhere. */
async function tooSlow(page) {
  await page.open('#stock', "document.querySelector('#auth-form')");
  const typed = JSON.stringify([['name', 'late'], ['password', password], ['password2', password]]);
  await page.inPage(`for (const [name, value] of ${typed}) document.querySelector('#auth-form [name=' + name + ']').value = value`);
  await call('POST', 'auth/setup', { name: 'chef', password });
  await page.inPage("document.querySelector('#auth-form button[type=submit]').click()");
  const shown = await page.waitFor("document.querySelector('#auth-form') && !document.querySelector('#auth-form [name=password2]')");
  const note = await page.inPage("document.querySelector('#auth-err').textContent");
  ok(shown && /schon ein Konto/.test(note), `N3: the sign-in form takes over (${note})`);
}

/** Step 1 with the question about guests on screen. */
async function openStep1(page) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  await page.inPage("sessionStorage.setItem('setupWizard', '1'); sessionStorage.removeItem('setupWizardAt')");
  await page.open('#stock', `${APP_STARTED} && document.querySelector('input[name="wz-usage_type"]')`);
  await page.inPage(`[...document.querySelectorAll('input[name="wz-usage_type"]')].find((r) => !/personal|privat/.test(r.value)).click()`);
  await page.waitFor("!document.querySelector('#wz-gateway').hidden && state.settings.usage_type");
  await page.settled();
}

/** Outside asks first: no = nothing stored, yes = stored like on the guests page; the missing gateway is said and linked. */
async function reach(page) {
  await openStep1(page);
  await page.inPage(`${RADIO('outside')}.click()`);
  ok(await page.waitFor("!document.querySelector('#wz-gateway-missing').hidden"), 'M3: the wizard says that the gateway is missing');
  await page.inPage("window.asked = []; window.confirm = (text) => { window.asked.push(text); return false; }");
  await page.inPage(NEXT);
  await page.settled();
  /** The stored answer. */
  const stored = () => call('GET', 'gateway/access').then((a) => a.body.choice);
  ok((await page.inPage('window.asked.length')) === 1 && !(await stored()), `M3: a no stores nothing (${await stored()})`);
  ok((await page.inPage(`${TITLE}.includes('(1/5)') && ${RADIO('home')}.checked`)) === true, 'M3: after the no the wizard stays at step 1, home network chosen');
  await page.inPage(`${RADIO('outside')}.click(); window.confirm = () => true`);
  await page.inPage("document.querySelector('#wz-gateway-go').click()");
  await page.waitFor("location.hash === '#guests' && !document.querySelector('#modal[open]')");
  await page.settled();
  ok((await stored()) === 'two_factor', `M3: after the yes the guests page holds the choice (${await stored()})`);
  ok((await page.inPage("Boolean(document.querySelector('#setup-resume'))")) === true, 'M3: the wizard waits behind its line at the top');
}

/** Home network only, the preselected answer: stored, so the guests page does not ask again. */
async function home(page) {
  await call('PUT', 'gateway/access', { choice: 'off' });
  await openStep1(page);
  await page.inPage(`${RADIO('home')}.checked = true; ${RADIO('home')}.dispatchEvent(new Event('change'))`);
  await page.inPage(NEXT);
  await page.waitFor(`${TITLE}.includes('(2/5)')`);
  ok((await call('GET', 'gateway/access')).body.choice === 'off', 'M3: home network only is stored');
}

/** The last step without a printer: the stock page is open already and still gets the card for the first spool. */
async function shortcut(page) {
  await page.open('#stock', `${APP_STARTED} && document.querySelector('#add-single')`);
  await page.inPage('authWizardNext(AUTH_WIZARD_STEP_COUNT)');
  ok(await page.waitFor("document.querySelector('#view .shortcut')"), 'N1: the card for the first spool appears on the open stock page');
}

/** No own entry: loaded without a question. One or two: the question comes, and a no loads nothing. */
async function ownEntries(page) {
  for (const own of [0, 1, 2]) {
    if (own) await call('POST', 'spools', { manufacturer: 'Eigen', material: 'PLA', color: `Rot ${own}`, weight_g: 1000 });
    await page.open('#stock', `${APP_STARTED} && typeof demoSeedAsk === 'function'`);
    await page.inPage("window.asked = []; window.confirm = (text) => { window.asked.push(text); return false; }");
    const answer = await page.inPage("demoSeedAsk().then((r) => String(r && r.ok)).catch((e) => 'error ' + e.message)");
    const asked = await page.inPage('window.asked.length');
    ok(answer === (own ? 'null' : 'true') && asked === (own ? 1 : 0), `M1: own entries ${own}: ${asked} question(s), answer ${answer}`);
    if (!own) await call('POST', 'demo/remove', {});
  }
}

// signed in as nobody at first (a cookie without meaning); the account comes from `tooSlow`
await edgeSession('edge-reach-', app, { jar: { a: 'nobody=1' } }, async (page, edge) => {
  await tooSlow(page);
  await edgeCookie(edge, call.jar.a, app.H); // from here on as the first account
  await reach(page);
  await home(page);
  await shortcut(page);
  await ownEntries(page);
});
