// A notice with a button stays usable above a window that the same action opened (p16a-1): real mouse clicks and keys on „Rückgängig“ while
// „Rolle verbraucht“ or the cap window is open, the time does not run while the window is open, and undo closes the window. A window that the
// person opens afterwards by hand does not hold the notice. 375 and 1280 px, light and dark. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { spotOf, mouseClick } from './edge-mouse.mjs';

requireEdge();
const NOTICE_MS = 12000, PAST_MS = NOTICE_MS + 1500;
const server = await startServer(), call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { empty_spools: true, undo: true, spool_caps: true });
await call('POST', 'ams_units', { name: 'AMS Werkstatt', type: 'AMS 2 Pro', slots: 4 }); // „Anbrechen“ then offers a slot in a window
let page, cdp;

/** Run code in the page. @param {string} code @returns {Promise<any>} */
const run = (code) => page.inPage(code);
/** Wait some time on purpose: the check is that something does not happen. @param {number} ms @returns {Promise<void>} */
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
/** A new opened spool. @param {object} [fields] @returns {Promise<any>} */
const newSpool = async (fields) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20,
  status: 'opened', remaining_g: 400, ...fields })).body;
/** Status of a spool on the server. @param {number} id @returns {Promise<string>} */
const statusOf = async (id) => (await call('GET', `spools/${id}`)).body.status;
/** Where a finger would hit. @param {string} selector @returns {Promise<number[]|null>} */
const spot = (selector) => spotOf(page, selector);
/** Click with the mouse. @param {string} selector @param {string} what @returns {Promise<void>} */
const click = (selector, what) => mouseClick(page, cdp, selector, what);
/** A key as the keyboard sends it. @param {string} key @param {number} code @param {string} [text] @returns {Promise<void>} */
async function press(key, code, text) {
  await cdp.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, text });
  await cdp.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
  await page.settled();
}
/** Is the notice with its button there? @returns {Promise<boolean>} */
const noticeShown = () => run('document.querySelector("#toast").classList.contains("has-btn")');
/** Title of the open window. @returns {Promise<string>} */
const windowTitle = () => run('document.querySelector("#modal[open] h2")?.textContent || ""');
/**
 * Wait for the window that follows the spool card (the card itself is an open window too) and for the notice with its button.
 * @returns {Promise<boolean>}
 */
const followUp = () => page.waitFor('document.querySelector("#modal[open] h2") && !document.querySelector("#modal[open] [data-card]")'
  + ' && document.querySelector("#toast").classList.contains("has-btn")');
/** Spool card with the button "Verbraucht" or "Anbrechen" of one spool, then click it. @param {any} spool @param {string} act */
async function tapCard(spool, act, tag) {
  await page.open(`#spool?id=${spool.id}`, `${APP_STARTED} && document.querySelector('#modal [data-card="${act}"]')`);
  await click(`#modal [data-card="${act}"]`, tag);
}

/** „Verbraucht“: the window opens above the notice, „Rückgängig“ works there, after waiting longer than the notice lasts. */
async function usedUp(tag, waitFirst) {
  const spool = await newSpool({ color: `Rot ${tag}` });
  await tapCard(spool, 'empty', tag);
  ok(await followUp(), `${tag}: Fenster offen (${await windowTitle()})`);
  ok(await windowTitle() === 'Rolle verbraucht' && await noticeShown(), `${tag}: Fenster „Rolle verbraucht“ und Meldung mit Knopf`);
  if (waitFirst) { await pause(PAST_MS); ok(await noticeShown(), `${tag}: Meldung läuft nicht ab, solange das Fenster offen ist`); }
  await page.shot(`used-up-${tag.replaceAll(' ', '-')}`);
  await page.check(tag, 'Fenster mit Meldung', Number.parseInt(tag, 10));
  ok(await spot('#modal .m-foot [data-close]') && await spot('#modal .m-foot button[type=submit]'), `${tag}: die Meldung verdeckt keinen Knopf des Fensters`);
  await click('#toast .toast-undo', tag);
  ok(await waitUntil(async () => await statusOf(spool.id) === 'opened', 10000, 100), `${tag}: Rolle wieder angebrochen (${await statusOf(spool.id)})`);
  ok(await page.waitFor('!document.querySelector("#modal[open]")'), `${tag}: das Fenster zur Rolle ist zu`);
}
/** Keyboard and screen reader: the button is not inert, takes the focus and Enter. */
async function byKeyboard(tag) {
  const spool = await newSpool({ color: `Grau ${tag}` });
  await tapCard(spool, 'empty', tag);
  await followUp();
  await run('document.querySelector("#toast .toast-undo").focus()');
  ok(await run('document.activeElement === document.querySelector("#toast .toast-undo")'), `${tag}: Knopf nimmt den Fokus (nicht gesperrt)`);
  ok(await run('!!document.querySelector("#toast").closest("dialog[open]")'), `${tag}: Meldung gehört zum offenen Fenster`);
  await press('Enter', 13, '\r');
  ok(await waitUntil(async () => await statusOf(spool.id) === 'opened', 10000, 100), `${tag}: Enter macht rückgängig (${await statusOf(spool.id)})`);
}
/** Closing the window by hand: the notice stays and runs out from then on. */
async function closedByHand(tag) {
  const spool = await newSpool({ color: `Blau ${tag}` });
  await tapCard(spool, 'empty', tag);
  await followUp();
  await pause(PAST_MS);
  await click('#modal .m-foot [data-close]', tag);
  ok(await noticeShown(), `${tag}: nach „Nein danke“ ist der Knopf noch da`);
  ok(await waitUntil(async () => !await noticeShown(), 3 * PAST_MS, 200), `${tag}: danach läuft die Meldung ab`);
  ok(await statusOf(spool.id) === 'empty', `${tag}: Rolle bleibt verbraucht`);
}
/** „Anbrechen“ asks for a cap: undo closes it and no further window of the chain follows. */
async function openedChain(tag) {
  const spool = await newSpool({ color: `Grün ${tag}`, status: 'new', remaining_g: null });
  await tapCard(spool, 'opened', tag);
  ok(await followUp(), `${tag}: Folgefenster (${await windowTitle()})`);
  await click('#toast .toast-undo', tag);
  ok(await waitUntil(async () => await statusOf(spool.id) === 'new', 10000, 100), `${tag}: Rolle wieder neu (${await statusOf(spool.id)})`);
  await pause(1500); // nothing may open: there is no condition to wait for
  ok(!await run('!!document.querySelector("dialog[open]")'), `${tag}: danach öffnet sich kein weiteres Fenster (${await windowTitle()})`);
}
/** A window the person opens later by a click of their own does not hold the notice. */
async function ownWindow(tag) {
  await page.open('#stock', APP_STARTED);
  await run('actionToast("Probe", "Rückgängig", () => {})');
  await click('h1, .topbar', tag);
  await run('formOpenModal({ title: "Selbst geöffnet", body: "<p>x</p>", onSubmit() {} })');
  ok(await waitUntil(async () => !await noticeShown(), 3 * PAST_MS, 200), `${tag}: Meldung läuft trotz später geöffnetem Fenster ab`);
}
/** A new badge is announced by itself: it neither takes the place of „Rückgängig“ nor covers a window, and it comes once both are gone. */
async function badgeWaits(tag) {
  await page.open('#stock', APP_STARTED);
  await run('actionToast("Probe", "Rückgängig", () => {})');
  await run('toastWhenFree("Neues Abzeichen: Probe", "Ansehen", () => {}, () => { window.badgeShown = true; })');
  await pause(PAST_MS - NOTICE_MS);
  ok(await run('document.querySelector("#toast .toast-undo").textContent') === 'Rückgängig', `${tag}: „Rückgängig“ bleibt, ein neues Abzeichen wartet`);
  await run('formOpenModal({ title: "Selbst geöffnet", body: "<p>x</p>", onSubmit() {} })');
  await run('document.querySelector("#toast").classList.remove("show", "has-btn")');
  await pause(PAST_MS - NOTICE_MS);
  ok(!await run('!!window.badgeShown'), `${tag}: über einem offenen Fenster erscheint kein Abzeichen`);
  await run('document.querySelector("dialog[open]").close()');
  ok(await page.waitFor('window.badgeShown && document.querySelector("#toast").textContent.includes("Neues Abzeichen")'), `${tag}: danach erscheint das Abzeichen`);
  await run('formOpenModal({ title: "Noch eins", body: "<p>x</p>", onSubmit() {} })');
  ok(await waitUntil(async () => !await noticeShown(), 3 * PAST_MS, 200), `${tag}: das Abzeichen läuft ab, auch wenn gleich darauf ein Fenster aufgeht`);
}

await edgeSession('edge-notice-', server, call, async (p, edge) => {
  page = p; cdp = edge;
  await eachScreen(edge, async ({ tag, width, dark }) => {
    await usedUp(tag, width === 375 && !dark);
    await openedChain(tag);
    if (width === 375 && !dark) { await byKeyboard(tag); await closedByHand(tag); await ownWindow(tag); await badgeWaits(tag); }
  });
});
