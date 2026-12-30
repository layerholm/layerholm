// The question „Soll ich dir die App kurz zeigen?“ (public/tour.js): only after a setup made in this browser, never while the wizard runs,
// asked once, not on the screens that only show, not for other accounts. The first account is made with the real form.
// EDGE_SHOTS=<folder> writes pictures of what is on the screen.
import { client, ok, startServer } from './helpers.mjs';
import { edgeCookie } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, requireEdge, screenShot, screenSize } from './edge-page.mjs';

const PASSWORD = 'tour-password-1234';
const ASK = "document.querySelector('#tour-ask')";
const SHOWN = `!${ASK}.hidden && ${ASK}.innerText.includes('Soll ich dir die App kurz zeigen?')`;
const HIDDEN = `${ASK}.hidden`;
const TITLE = "(document.querySelector('#modal[open] .m-head') || {}).innerText || ''";
/** The cancel button of the wizard („Assistent beenden“). */
const SKIP = "[...document.querySelectorAll('#modal[open] [data-close]')].find((b) => b.classList.contains('btn')).click()";
const NEXT = "document.querySelector('#modal[open] button[type=submit]').click()";
/** Code that taps one of the three answers. */
const answer = (word) => `${ASK}.querySelector('[data-ask="${word}"]').click(); true`;

/** Make the first account with the form, as a person does; the wizard opens. */
async function firstAccount(page) {
  await page.open('#stock', "!!document.querySelector('#auth-form')");
  await page.inPage(`(() => { const f = document.querySelector('#auth-form'); f.name.value = 'chef'; f.password.value = f.password2.value = '${PASSWORD}';
    f.requestSubmit(); return true; })()`);
  return page.waitFor(`(${TITLE}).includes('(1/5)')`);
}

/** As if the setup had just ended on this device, then load a page. */
async function fresh(page, route = '#stock') {
  await page.open('#wall', APP_STARTED); // a load in between: the next one starts anew. This page never asks, so it cannot use up the question
  await page.inPage("localStorage.setItem('tourOffer', 'true'); true");
  await page.open(route, APP_STARTED);
  await page.inPage('new Promise((r) => setTimeout(r, 600))'); // „no question“ has nothing to wait for: give a wrong one time to show
}

/** The wizard skipped: the question, with its three answers, and only once. */
async function afterWizard(page, edge) {
  ok(await firstAccount(page), 'the first account opens the wizard');
  ok(await page.inPage(HIDDEN), 'no question while the wizard runs');
  await page.inPage(SKIP);
  ok(await page.waitFor(SHOWN), 'the question comes when the wizard is skipped');
  ok(await page.inPage(`!document.querySelector('.tour-bubble') && !document.querySelector('dialog[open]')`), 'nothing starts by itself, no window opens');
  ok(await page.inPage(`[...${ASK}.querySelectorAll('button')].map((b) => b.textContent).join() === 'Ja,Später,Nein'`), 'answers: Ja, Später, Nein');
  for (const [width, scheme] of [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    await screenSize(edge, width, 760);
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await page.check(`${width} px ${scheme}`, 'the question', width);
    await screenShot(edge, `ask-${width}-${scheme}`);
  }
  await screenSize(edge, 375, 760);
}

/** „Später“: gone for the day, back once on another day. */
async function askedLater(page) {
  await page.inPage("location.hash = '#more'; true");
  ok(await page.waitFor(`location.hash === '#more' && ${SHOWN}`), 'it stays until it is answered');
  await page.inPage(answer('later'));
  ok(await page.inPage(HIDDEN) && await page.inPage("document.querySelector('#toast').textContent.includes('unter Hilfe')"), '„Später“: gone, says where the tour is');
  await page.open('#stock', APP_STARTED);
  ok(await page.inPage(HIDDEN), 'and it does not come back on the same day');
  await page.inPage("localStorage.setItem('tourOffer', '\"2026-01-02\"'); true");
  await page.open('#more', APP_STARTED);
  ok(await page.waitFor(SHOWN), 'on another day it comes back once');
  await page.inPage(answer('later'));
  ok(await page.inPage("localStorage.getItem('tourOffer') === null"), '„Später“ again: it does not come any more');
}

/** The answers yes and no, and a reload without one. */
async function answers(page) {
  await fresh(page);
  ok(await page.waitFor(SHOWN), 'asked again for this test');
  await page.inPage(answer('no'));
  ok(await page.inPage(`${HIDDEN} && !document.querySelector('.tour-bubble')`), '„Nein“: gone, no tour');
  await fresh(page);
  await page.open('#stock', APP_STARTED);
  ok(await page.inPage(HIDDEN), 'seen once, not asked again, even without an answer');
  await fresh(page);
  await page.waitFor(SHOWN);
  await page.inPage(answer('yes'));
  ok(await page.waitFor("document.querySelector('.tour-bubble #tour-count')?.textContent.startsWith('Schritt 1 von ')"), '„Ja“ starts at step 1');
  ok(await page.inPage(HIDDEN), 'and the question is gone');
}

/** The screens that only show, and the narrow window. */
async function quiet(page) {
  for (const route of ['#wall', '#tablet', '#companion']) {
    await fresh(page, route);
    ok(await page.inPage(HIDDEN), `no question on ${route}`);
    ok(await page.inPage("localStorage.getItem('tourOffer') === 'true'"), `${route}: it is still to come`);
  }
  await page.open('#stock', APP_STARTED);
  ok(await page.waitFor(SHOWN), 'it comes on the next normal page');
  await page.inPage("window.name = 'layerholm-companion'; true");
  await fresh(page);
  ok(await page.inPage(HIDDEN), 'no question in the narrow window next to the slicer');
  await page.inPage("window.name = ''; true");
}

/** „Later“ of the wizard is not the end of the setup; its line „Nicht mehr zeigen“ is. */
async function putAside(page) {
  await page.inPage("localStorage.removeItem('tourOffer'); sessionStorage.setItem('setupWizard', '1'); true");
  await page.open('#stock', APP_STARTED);
  await page.waitFor(`(${TITLE}).includes('/5)')`);
  await page.inPage("document.querySelector('#modal').requestClose(); true");
  ok(await page.waitFor("!document.querySelector('#setup-banner').hidden"), 'the wizard is put aside');
  ok(await page.inPage(HIDDEN), 'no question for a wizard put aside');
  await page.inPage("document.querySelector('#setup-dismiss').click(); true");
  ok(await page.waitFor(SHOWN), '„Nicht mehr zeigen“ ends the setup: now the question');
  await page.inPage(answer('no'));
}

/** To the last step of the wizard and „Los geht’s“. */
async function wholeWizard(page) {
  await page.inPage("sessionStorage.setItem('setupWizard', '1'); sessionStorage.setItem('setupWizardAt', JSON.stringify({ step: 5 })); true");
  await page.open('#stock', APP_STARTED);
  await page.waitFor(`(${TITLE}).includes('(5/5)')`);
  ok(await page.inPage(HIDDEN), 'no question at step 5');
  await page.inPage(NEXT);
  ok(await page.waitFor(SHOWN), 'the question comes after „Los geht’s“');
  await page.inPage(answer('no'));
}

/** An installation that was not set up on this device, and another account on the device that was. */
async function others(page, edge, app) {
  await page.inPage("localStorage.removeItem('freshSetup'); localStorage.removeItem('tourOffer'); sessionStorage.setItem('setupWizard', '1'); true");
  await page.open('#stock', APP_STARTED);
  await page.waitFor(`(${TITLE}).includes('/5)')`);
  await page.inPage(SKIP);
  await page.inPage('new Promise((r) => setTimeout(r, 800))'); // a wrong question gets time to show
  ok(await page.inPage(HIDDEN), 'without a setup on this device: no question');
  const admin = client(app.H), worker = client(app.H);
  await admin('POST', 'auth/login', { name: 'chef', password: PASSWORD });
  await admin('POST', 'demo/seed', { mixed: true });
  await admin('PUT', 'settings', { liability_confirmed: true });
  await page.inPage("localStorage.setItem('freshSetup', 'true'); sessionStorage.setItem('setupWizard', '1'); true");
  await page.open('#stock', APP_STARTED);
  await page.inPage('new Promise((r) => setTimeout(r, 1500))'); // the wizard reads the rolls first; a wrong question gets time to show
  ok(await page.inPage(`${HIDDEN} && localStorage.getItem('tourOffer') === null`), 'with rolls already there the wizard ends without the question');
  await admin('POST', 'users', { name: 'helper', password: PASSWORD, role: 'workshop' });
  await worker('POST', 'auth/login', { name: 'helper', password: PASSWORD });
  await edgeCookie(edge, worker.jar.a, app.H);
  await fresh(page);
  ok(await page.inPage(HIDDEN), 'a workshop account is not asked');
}

requireEdge();
const app = await startServer({});
const nobody = client(app.H);
nobody.jar.a = 'none=1'; // no account yet: the browser starts signed out
await edgeSession('edge-tour-ask-', app, nobody, async (page, edge) => {
  await screenSize(edge, 375, 760);
  await afterWizard(page, edge);
  await askedLater(page);
  await answers(page);
  await quiet(page);
  await putAside(page);
  await wholeWizard(page);
  await others(page, edge, app);
});
