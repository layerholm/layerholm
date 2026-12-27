// „Drucker ausschalten“ on the printer page (function power_button), in Edge at 375 and 1280 px, light and dark, with real clicks:
// off by default, admins only, asks first, a no sends nothing, refuses while the printer prints or is hot, asks back when the printer is
// silent, switches off and on again, follows an outlet that is switched elsewhere. The socket and the printer are stand-ins.
import crypto from 'node:crypto';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';
import { edgeCookie } from './edge-cdp.mjs';
import { startFakeTasmota } from './fake-tasmota.mjs';
import { startFakeMoonraker, addFakePrinter, statePolls } from './fake-moonraker.mjs';

requireEdge();
const { S, call } = await ownerServer();
const moon = await startFakeMoonraker('one');
const outlet = await startFakeTasmota();
const LIVE = '#printer?t=live';
const BUTTON = '#ppow-box [data-ppow]';
/** Is the button for this direction there? @param {'on'|'off'} what */
const has = (what) => `!!document.querySelector('#ppow-box [data-ppow="${what}"]')`;
let page, edge;

/** Answer the questions of the page in this order and remember them; toasts stay readable. @param {boolean[]} answers */
const answer = (answers) => page.inPage(`(() => { window.__asked = []; window.__yes = ${JSON.stringify(answers)};
  window.confirm = (t) => { window.__asked.push(t); return window.__yes.shift() ?? false; }; return true; })()`);
/** The questions the page asked since answer(). */
const asked = () => page.inPage('window.__asked');
/** Commands that reached the server. */
const switched = async () => (await call('GET', 'printer/live')).power.on;

/** Off and on with questions. @param {string} tag @param {number} width */
async function checkSwitching(tag, width) {
  outlet.plug.on = true;
  ok(await waitUntil(async () => await switched() === true, 40000), `${tag}: the app sees the outlet on`);
  ok(await page.open(LIVE, has('off')), `${tag}: Knopf „Drucker ausschalten“ steht`);
  await page.check(tag, 'Drucker-Seite mit Knopf', width);
  for (const value of ['light', 'dark']) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
    await page.shot(`printer-power-${width}-${value}`);
  }
  await answer([false]);
  await clickOn(edge, BUTTON);
  ok(await page.waitFor('window.__asked.length === 1'), `${tag}: fragt vorher`);
  ok(/ausschalten\?/.test((await asked())[0]) && /Lüfter/.test((await asked())[0]), `${tag}: die Frage nennt Drucker und Lüfter`);
  await page.settled();
  ok(outlet.plug.on, `${tag}: Nein lässt die Dose an`);

  await answer([true, true]);
  await clickOn(edge, BUTTON);
  ok(await waitUntil(async () => !outlet.plug.on, 15000), `${tag}: Ja schaltet die Dose aus`);
  ok(await page.waitFor(has('on')), `${tag}: danach steht „Drucker einschalten“`);
  await answer([true]);
  await clickOn(edge, BUTTON);
  ok(await waitUntil(async () => outlet.plug.on, 15000), `${tag}: „Drucker einschalten“ schaltet ein`);
  ok(await page.waitFor(has('off')), `${tag}: danach steht wieder „Drucker ausschalten“`);
}

/** The page follows an outlet that somebody switches at the device. @param {string} tag */
async function checkFollows(tag) {
  outlet.plug.on = false;
  ok(await page.waitFor(has('on')), `${tag}: die Seite folgt der Dose ohne Neuladen`);
  await answer([true]);
  await clickOn(edge, BUTTON);
  ok(await waitUntil(async () => outlet.plug.on, 15000), `${tag}: der nachgezeichnete Knopf schaltet`);
}

/** A printer that prints or is hot stays on, and the page says why. @param {number} id */
async function checkRefusal(id) {
  for (const [what, set, seen, reason] of /** @type {[string, () => void, (live: any) => boolean, string][]} */ ([
    ['running print', () => { moon.progress = 0.4; }, (live) => live.print?.state === 'RUNNING', 'Drucker druckt'],
    ['hot nozzle', () => { moon.progress = null; moon.nozzle = 240; },
      (live) => live.print?.state !== 'RUNNING' && live.nozzles?.[0]?.temp?.cur === 240, 'abkühlen']])) {
    set();
    // first wait for the live view: a switch command sent before that would work
    ok(await waitUntil(async () => seen(await call('GET', 'printer/live')), 40000), `${what}: die App sieht es`);
    ok((await call.plain('POST', 'printer/power', { on: false, id })).body.error?.includes(reason), `${what}: der Server lehnt ab`);
    ok(await page.waitFor(has('off')), `${what}: Knopf „Drucker ausschalten“ steht`);
    await answer([true]);
    await clickOn(edge, BUTTON);
    ok(await page.waitFor(`document.body.innerText.includes(${JSON.stringify(reason)})`), `${what}: die Seite nennt den Grund`);
    ok(outlet.plug.on && (await asked()).length === 1, `${what}: die Dose bleibt an, keine Rückfrage zum Übergehen`);
  }
  moon.nozzle = 0;
  await statePolls(moon); // the last value the app knows counts: without this the printer stays "hot" once it is gone
}

/** A printer that no longer answers: the app asks a second time, only that yes switches off. @param {number} id */
async function checkSilent(id) {
  moon.srv.closeAllConnections();
  moon.srv.close();
  /** Has the app noticed? Asked over the live view: a switch command would work as long as it has not. */
  const noticed = async () => (await call('GET', 'printer/live')).status !== 'connected';
  ok(await waitUntil(noticed, 60000), 'Drucker antwortet nicht: die App merkt es');
  ok((await call.plain('POST', 'printer/power', { on: false, id })).body.confirm === true && outlet.plug.on, 'Drucker antwortet nicht: der Server fragt zurück');
  await answer([true, false]);
  await clickOn(edge, BUTTON);
  ok(await page.waitFor('window.__asked.length === 2'), 'Drucker antwortet nicht: zweite Frage');
  ok(/Trotzdem ausschalten\?/.test((await asked())[1]), 'die zweite Frage sagt, dass der Zustand unklar ist');
  await page.settled();
  ok(outlet.plug.on, 'Nein auf die zweite Frage lässt die Dose an');
  await answer([true, true]);
  await clickOn(edge, BUTTON);
  ok(await waitUntil(async () => !outlet.plug.on, 15000), 'zweimal Ja schaltet aus');
}

/** Workshop and view-only accounts: no button, and the server refuses. @param {number} id */
async function checkOthers(id) {
  outlet.plug.on = true;
  for (const userRole of ['workshop', 'view']) {
    const password = crypto.randomBytes(9).toString('hex');
    await call('POST', 'users', { name: `konto-${userRole}`, password, role: userRole });
    const answered = await fetch(`${S.H}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: `konto-${userRole}`, password }) });
    const cookie = String(answered.headers.get('set-cookie')).split(';')[0];
    const sent = await fetch(`${S.H}/api/printer/power`, { method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ on: false, id }) });
    ok(sent.status === 403 && outlet.plug.on, `${userRole}: der Server lehnt ab (${sent.status})`);
    await edgeCookie(edge, cookie, S.H);
    ok(await page.open(LIVE, `me?.role === '${userRole}' && !!document.querySelector('#ams-live-box .card, #ams-live-box > *')`), `${userRole}: Drucker-Seite offen`);
    await page.settled();
    ok(await page.inPage("!document.querySelector('#ppow-box')"), `${userRole}: kein Knopf`);
  }
  await edgeCookie(edge, call.jar.a, S.H);
}

/** An outlet without an answer: a sentence instead of the button. */
async function checkDeadOutlet() {
  outlet.plug.dead = true;
  // the last value of an outlet counts for 60 s (OUTLET_FRESH_MS in lib/power/power.js)
  await waitUntil(async () => !(await call('GET', 'printer/live')).power.ok, 90000, 500);
  ok(await page.open(LIVE, "document.querySelector('#ppow-box')?.innerText.includes('antwortet gerade nicht')"), 'Steckdose antwortet nicht: die Seite sagt es');
  ok(await page.inPage(`!document.querySelector('${BUTTON}')`), 'Steckdose antwortet nicht: kein Knopf');
}

try {
  const refused = await call.plain('POST', 'printer/power', { on: false, id: 1 });
  ok(refused.status === 403, `Funktion ab Werk aus: Server lehnt ab (${refused.status})`);
  await setFeatures(call, { power_meter: true });
  const printer = await addFakePrinter(call, 'Eins', moon);
  await call('PUT', 'power/config', { strips: outlet.address, map: { [`${outlet.address}#0`]: `printer:${printer.id}` } });
  await edgeSession('edge-ppow-', S, call, async (p, e) => {
    page = p;
    edge = e;
    ok(await page.open(LIVE, "!!document.querySelector('#ams-live-box')"), 'Drucker-Seite offen');
    await page.settled();
    ok(await page.inPage("!document.querySelector('#ppow-box')"), 'Funktion aus: kein Knopf');
    await setFeatures(call, { power_button: true });
    await page.inPage(`localStorage.setItem('curPrinter', ${JSON.stringify(String(printer.id))})`);
    for (const width of [375, 1280]) {
      await screenSize(edge, width, 900);
      await checkSwitching(`${width} px`, width);
      await checkFollows(`${width} px`);
    }
    await checkRefusal(printer.id);
    await checkSilent(printer.id);
    await checkOthers(printer.id);
    await checkDeadOutlet();
    const events = JSON.stringify(await call('GET', 'log?limit=200'));
    ok(events.includes('Zustand des Druckers war unklar'), 'das Protokoll nennt das Ausschalten bei unklarem Zustand');
    ok(/Eins: Die Steckdose ist ausgeschaltet/.test(events) && /Eins: Die Steckdose ist eingeschaltet/.test(events), 'das Protokoll nennt beide Schaltungen');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
outlet.srv.close();
moon.srv.close();
