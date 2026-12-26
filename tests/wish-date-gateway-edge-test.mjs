// Wish date of the guest (feature "wish_dates"), app against a real gateway, the form clicked in headless Edge (127.0.0.1 only; without Edge: skipped).
// The guest sees the voluntary date field only while the workshop has the feature on; the date reaches the app, the guest's details and, on acceptance, the calendar.
// Both sides refuse a date in the past or more than a year ahead. Counter-check: with the feature off there is no field.
import { setFeatures, ok } from './helpers.mjs';
import { guestInvite, startWithApp } from './gateway-helpers.mjs';
import { requireEdge, pageHelpers, waitInPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

requireEdge();
const h = await startWithApp('lh-gateway-date-');
const { call, app, gateway, guest } = h;
/** Day `days` from today as YYYY-MM-DD (local time, like the browser). @param {number} days @returns {string} */
const day = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString('sv'); };
/** Options of the guest form. @param {string} cookie @returns {Promise<any>} */
const options = async (cookie) => (await guest('GET', '/api/wishes/options', undefined, cookie)).data;
/** Click the button with this text. @param {any} page @param {string} text @returns {Promise<unknown>} */
const click = (page, text) => page.inPage(`[...document.querySelectorAll('button')].find((b) => b.textContent === '${text}').click()`);

/** Fill the form up to step 3. @param {any} page @param {string} title */
async function toStep3(page, title) {
  await click(page, 'Neuer Wunsch');
  await page.waitFor("document.querySelector('#guest-title')");
  await page.inPage(`document.querySelector('#guest-title').value = '${title}'`);
  await click(page, 'Weiter');
  await page.waitFor("document.querySelector('#guest-quantity')");
  await click(page, 'Weiter');
  return page.waitFor("document.querySelector('#guest-purpose')");
}

/** Picture and standard checks at both widths, light and dark. @param {any} page @param {any} edge @param {string} name */
async function looked(page, edge, name) {
  await eachScreen(edge, async ({ tag, width }) => {
    await page.shot(`guest-${name}-${tag.replaceAll(' ', '-')}`);
    await page.check(tag, name, width);
  });
}

/** Step 3 with the date field: a past date is refused. @param {any} page @param {any} edge */
async function step3(page, edge) {
  ok(await page.open(`${gateway.G}/`, "[...document.querySelectorAll('button')].some((b) => b.textContent === 'Neuer Wunsch')"), 'guest page open');
  ok(await toStep3(page, 'Lampe') && await page.inPage("!!document.querySelector('#guest-date')"), 'step 3 has the date field');
  await page.inPage(`document.querySelector('#guest-date').value = '${day(-3)}'`);
  await click(page, 'Weiter');
  const refused = "document.body.innerText.includes('Wähle ein Datum von heute bis in einem Jahr.') && !!document.querySelector('#guest-date')";
  ok(await page.inPage(refused), 'a past date is refused in the form');
  await page.inPage(`document.querySelector('#guest-date').value = '${day(14)}'`);
  await looked(page, edge, 'step3');
}

/** The whole way through the form with a date. @param {any} page @param {any} edge */
async function form(page, edge) {
  await step3(page, edge);
  await click(page, 'Weiter');
  const shown = day(14).split('-').reverse().join('.');
  const summary = `document.querySelector('dl.details').innerText.includes('${shown}')`;
  ok(await page.waitFor("document.querySelector('#guest-note')") && await page.inPage(summary), 'summary shows the date');
  await click(page, 'Wunsch absenden');
  ok(await page.waitFor("document.querySelector('#guest-details')"), 'sent');
  const inDetails = `[...document.querySelectorAll('#guest-details dt')].some((dt) => dt.textContent === 'Wunschtermin'
    && dt.nextElementSibling.textContent === '${shown}')`;
  ok(await page.inPage(inDetails), 'the details show the date');
  await looked(page, edge, 'details');
}

/** The date in the app: at the wish, checked on acceptance, then in the calendar. */
async function inTheApp() {
  ok(await h.waitUntil(async () => (await h.appWish('Lampe'))?.wanted_by === day(14)), 'the app has the wish date');
  const w = await h.appWish('Lampe');
  const project = await call('POST', `wishes/${w.id}/project`);
  ok(project.status === 201, 'accepted as a project');
  const set = await call('POST', `wishes/${w.id}/appointment`, { done_by: day(14) });
  const calendar = (await call('GET', `sales/calendar?from=${day(0)}&to=${day(30)}`)).body;
  ok(set.status === 200 && calendar.items.some((i) => i.date === day(14)), `the date is in the calendar (${set.status})`);
}

/** Without the field in the browser: the gateway checks the date itself. @param {string} cookie */
async function gatewayChecks(cookie) {
  /** Send a wish with this date. @param {string} wanted @returns {Promise<number>} */
  const send = async (wanted) => (await guest('POST', '/api/wishes', { title: 'Haken', quantity: 1, colors: [], wanted_by: wanted }, cookie)).status;
  ok(await send(day(-3)) === 400, 'gateway: past date 400');
  ok(await send(day(400)) === 400, 'gateway: more than a year ahead 400');
  ok(await send('2027-02-30') === 400, 'gateway: no real date 400');
  ok(await send(day(365)) === 200, 'gateway: in a year is fine');
}

/** The switch "several colors per wish" reaches the gateway: its form and its check. @param {string} cookie */
async function multicolor(cookie) {
  /** Send a wish in two colors. @returns {Promise<number>} */
  const send = async () => (await guest('POST', '/api/wishes', { title: 'Zweifarbig', quantity: 1, colors: [{ name: 'Rot' }, { name: 'Blau' }] }, cookie)).status;
  await setFeatures(call, { wish_multicolor: false });
  ok(await h.waitUntil(async () => (await options(cookie)).limits.colors === 1), 'several colors off: the form allows one');
  ok(await send() === 400, 'several colors off: the gateway refuses two');
  await setFeatures(call, { wish_multicolor: true });
  ok(await h.waitUntil(async () => (await options(cookie)).limits.colors === 4), 'several colors on: up to four');
  ok(await send() === 200, 'several colors on: the gateway takes two');
}

let edge, start;
try {
  if (!gateway.running || !app.isReady) throw new Error(`Start fehlgeschlagen: Pforte ${gateway.log()} App ${app.log()}`);
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await setFeatures(call, { guest_gateway: true, wishes: true, queue: true, delivery_date: true, board: true, calendar: true, wish_dates: false });
  ok(await h.waitUntil(async () => (await call('GET', 'gateway/status')).body.connected === true), 'connected');
  const anna = await guestInvite(call, guest, 'Anna');
  ok(!(await options(anna.cookie)).dates_on, 'feature off: the form offers no date');
  await setFeatures(call, { wish_dates: true });
  ok(await h.waitUntil(async () => (await options(anna.cookie)).dates_on === true), 'feature on: the gateway hears of it');
  ({ start, edge } = await edgeBegin('edge-wishdate-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, anna.cookie, gateway.G);
  await form(pageHelpers(edge, gateway.G), edge);
  await inTheApp();
  await gatewayChecks(anna.cookie);
  await multicolor(anna.cookie);
  await setFeatures(call, { wish_dates: false });
  ok(await h.waitUntil(async () => !(await options(anna.cookie)).dates_on), 'switched off again: no date');
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url: `${gateway.G}/` });
  await waitInPage(edge, "[...document.querySelectorAll('button')].some((b) => b.textContent === 'Neuer Wunsch')");
  const page = pageHelpers(edge, gateway.G);
  await page.inPage('sessionStorage.clear()');
  ok(await toStep3(page, 'Ohne') && await page.inPage("!document.querySelector('#guest-date')"), 'feature off: no field in step 3');
} catch (err) {
  ok(false, `Error: ${err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
