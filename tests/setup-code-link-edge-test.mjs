// A link with the set-up code behind "#" (Windows setup, install.sh): the first step fills it in and goes on to the account, the code leaves
// the address bar and the history at once; a wrong code, another text behind "#" and an existing account are handled.
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer } from './helpers.mjs';
import { edgeBegin, edgeCookie, edgeStop, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';
import { APP_STARTED, pageHelpers, requireEdge, runParts } from './edge-page.mjs';

requireEdge();
const app = await startServer({ env: { LAYERHOLM_SETUP_CODE: '1' } });
const code = fs.readFileSync(path.join(app.data, 'setup-code.txt'), 'utf8').trim();
const WRONG = 'AAAA-BBBB-CCCC';
const ACCOUNT = "document.querySelector('#auth-form input[name=password2]')";
const STEP = "document.querySelector('#auth-code-step')";
const FIELD = "document.querySelector('#auth-setup-code').value";
const ERROR = "document.querySelector('#auth-code-err').textContent";

const { start, edge } = await edgeBegin('edge-setup-link-');
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
const page = pageHelpers(edge, app.H);

/** No entry of the tab history (the address bar is one of them) carries the code. @param {string} what */
async function noCodeLeft(what) {
  const { entries } = await edge.dispatch('Page.getNavigationHistory');
  const urls = entries.map((e) => e.url).concat(await page.inPage('location.href'));
  ok(urls.every((u) => !u.includes('setup-code')), `${what}: the code is neither in the address nor in the history (${urls.filter((u) => u.includes('setup-code'))})`);
}

/** The right code: straight to the account, at both widths and themes. */
async function rightCode() {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open(`#setup-code=${code}`, ACCOUNT);
    ok(await page.inPage(`!${STEP}`), `${tag}: the link leads straight to the account form`);
    await noCodeLeft(tag);
    await page.check(tag, 'account form after the link', width);
    await page.shot(`link-account-${tag.replaceAll(' ', '-')}`);
  });
  ok(await page.inPage(`Object.keys(localStorage).concat(Object.keys(sessionStorage)).every((k) => !String(localStorage[k] ?? sessionStorage[k]).includes('${code}'))`),
    'the code is not stored');
  await page.inPage('history.back()');
  await page.settled();
  ok(!(await page.inPage('location.href')).includes('setup-code'), '"back" does not show the code');
}

/** A wrong code: the normal step with a message, and typing the right one works. */
async function wrongCode() {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.open(`#setup-code=${WRONG}`, `${STEP} && ${ERROR}`);
    ok((await page.inPage(ERROR)).includes('Code aus dem Link stimmt nicht'), `${tag}: the message names the link`);
    ok((await page.inPage(FIELD)) === '', `${tag}: the field is empty`);
    await noCodeLeft(tag);
    await page.check(tag, 'code step after a wrong link', width);
    await page.shot(`link-wrong-${tag.replaceAll(' ', '-')}`);
  });
  await page.inPage(`document.querySelector('#auth-setup-code').value = '${code}'; ${STEP}.requestSubmit()`);
  ok(await page.waitFor(ACCOUNT), 'typing the right code afterwards works');
}

/** Anything else behind the marker is dropped and never becomes part of the page. */
async function otherText() {
  await page.open('#setup-code=%3Cimg%20src=x%20onerror=window.hit=1%3E', STEP);
  await page.settled();
  ok((await page.inPage(FIELD)) === '' && (await page.inPage(ERROR)) === '', 'no form of a code: the normal step, nothing filled in');
  ok(await page.inPage('!window.hit && !document.querySelector("#auth-screen img[src=x]")'), 'the text is not put into the page');
  await noCodeLeft('other text');
}

/** The link pasted into the open tab changes only the part behind "#". */
async function pastedIntoOpenTab() {
  await page.open('', STEP);
  await page.inPage(`location.hash = 'setup-code=${code}'`);
  ok(await page.waitFor(ACCOUNT), 'pasted into the open first step: on to the account');
  await noCodeLeft('pasted');
}

/** With an account the link does nothing but vanish, signed out and signed in. */
async function accountExists() {
  const made = await fetch(`${app.H}/api/auth/setup`, { method: 'POST', headers: { origin: app.H, 'content-type': 'application/json', 'x-setup-code': code },
    body: JSON.stringify({ name: 'chef', password: 'admin-password-1234' }) });
  ok(made.status === 200, `account made (${made.status})`);
  await page.open(`#setup-code=${code}`, "document.querySelector('#auth-form')");
  ok(await page.inPage(`!${STEP} && !${ACCOUNT}`), 'signed out: the sign-in, no code step');
  await noCodeLeft('account exists');
  await edgeCookie(edge, made.headers.getSetCookie()[0].split(';')[0], app.H);
  await page.open(`#setup-code=${code}`, APP_STARTED);
  await page.settled();
  ok(await page.inPage("!document.querySelector('#auth-screen')"), 'signed in: the app starts');
  await noCodeLeft('signed in');
  const errors = JSON.parse(await page.inPage('JSON.stringify(window.__errors)'));
  ok(!errors.length, `no errors in the browser ${errors.slice(0, 2)}`);
}

try {
  await runParts([rightCode, wrongCode, otherText, pastedIntoOpenTab, accountExists]);
} finally {
  edge.closeEdge();
  await edgeStop(start);
  await app.stop();
}
