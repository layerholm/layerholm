// "Weigh with scale" in the browser (Edge headless, DevTools protocol, 127.0.0.1 only), 375 and 1280 px, light and dark:
// AMS menu of a roll › window with the instruction › the scale (model of its firmware, without chip) sends › result › "Als Rest speichern" sets the remaining weight.
// Each screen is one click path of its own. With EDGE_SHOTS=<folder> a PNG per step. No real scale. Run: node tests/scale-rest-edge-test.mjs
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { createScale, firmwareLogic, runScales } from './scale-firmware-model.mjs';

requireEdge();
const server = await startServer();
const call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { scale: true, nfc: true });
await call('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true }); // the "before you sell" notice would cover the page
const key = (await call('GET', 'scale/config')).body.key;
/** Request of the scale with the device key. @param {string} route @param {object} body @returns {Promise<{ status: number, body: any }>} */
async function post(route, body) {
  const r = await fetch(`${server.B}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scale-key': key }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const spool = (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PETG', color: 'Signalorange mit langem Farbnamen', weight_g: 1000, status: 'opened',
  remaining_g: 800, tare_g: 200 })).body;
const unit = (await call('POST', 'ams_units', { name: 'AMS Werkstatt', type: 'AMS 2 Pro', slots: 4 })).body;
ok((await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: spool.id })).status === 200, 'Rolle liegt im Fach 1');
const scale = createScale({ logic: firmwareLogic(), post });
await runScales([scale], 1000, () => {}); // the empty scale asks once and is set up

/** Click the first element matching the expression. @param {any} page @param {string} expression @returns {Promise<boolean>} */
const click = (page, expression) => page.inPage(`(() => { const e = ${expression}; if (!e) return false; e.click(); return true; })()`);

/** What the page, its requests and the server show; printed when the AMS page does not come up (seen once under load, cause unknown). */
const STATE = `JSON.stringify({ url: location.href, ready: document.readyState, text: document.body?.innerText.slice(0, 300), errors: window.__errors,
  runningFetches: window.__activity?.busy, requests: performance.getEntriesByType('resource').slice(-15).map((e) => [e.name, e.responseStatus, Math.round(e.duration)]) })`;
/** ok() that records the state on a failure. @param {any} page @param {boolean} passed @param {string} what @returns {Promise<void>} */
async function okState(page, passed, what) {
  ok(passed, what);
  if (passed) return;
  console.log(`      state: ${await page.inPage(STATE).catch((e) => e.message)}`);
  console.log(`      server log: ${server.log().split('\n').slice(-20).join(' | ')}`);
}
/** The whole path for one screen size. @param {any} page @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function path(page, { tag, width }) {
  await call('PUT', `spools/${spool.id}`, { remaining_g: 800 });
  await openWindow(page, tag);
  await weighAndSave(page, { tag, width });
}
/** AMS list › menu of the roll › "Mit Waage wiegen". @param {any} page @param {string} tag @returns {Promise<void>} */
async function openWindow(page, tag) {
  await okState(page, await page.open('#ams', `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Liste")`), `${tag}: AMS-Seite geladen`);
  await click(page, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Alles klar')`); // "what is new" after the first start
  await click(page, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Liste')`);
  ok(await page.waitFor('document.querySelector("button.slot")'), `${tag}: Liste der Fächer`);
  await click(page, `document.querySelector('button.slot[data-u="${unit.id}"][data-s="1"]')`);
  ok(await page.waitFor('[...document.querySelectorAll("#modal [data-m]")].some((b) => b.dataset.m === "weigh")'), `${tag}: Menü der Rolle mit „Mit Waage wiegen“`);
  await click(page, `document.querySelector('#modal [data-m=weigh]')`);
  ok(await page.waitFor('document.querySelector("#sr-status")?.innerText.includes("Lege die Rolle")'), `${tag}: Fenster wartet`);
}
/** Instruction in the window, result of the scale, save. @param {any} page @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function weighAndSave(page, { tag, width }) {
  const text = await page.inPage('document.querySelector("#sr-status").innerText');
  ok(/noch [12]:\d\d/.test(text) && text.includes('nicht abwarten') && text.includes('Rolle wählen') && text.includes('2.8'), `${tag}: Fenster sagt, was zu tun ist`);
  ok(await page.inPage('document.querySelector("#modal button[type=submit]").disabled'), `${tag}: Speichern noch gesperrt`);
  await page.check(tag, 'Fenster beim Warten', width);
  await page.shot(`wait-${tag.replaceAll(' ', '-')}`);
  scale.place(850);
  await runScales([scale], 12000, () => {});
  ok(await page.waitFor('document.querySelector("#sr-status").innerText.includes("Gewogen mit Spule")'), `${tag}: Ergebnis erscheint von selbst`);
  await page.check(tag, 'Fenster mit Ergebnis', width);
  await page.shot(`result-${tag.replaceAll(' ', '-')}`);
  ok((await call('GET', `spools/${spool.id}`)).body.remaining_g === 800, `${tag}: vor dem Klick nichts gespeichert`);
  await click(page, `document.querySelector('#modal button[type=submit]')`);
  // afterwards the app may open its own "choose device" window, so look for the weigh window
  ok(await page.waitFor('!document.querySelector("#modal[open] #sr-status")'), `${tag}: Wiege-Fenster zu`);
  const rest = (await call('GET', `spools/${spool.id}`)).body.remaining_g;
  ok(rest === 650, `${tag}: „Als Rest speichern“ setzt den Rest der Rolle auf 650 g (${rest})`);
  scale.lift();
  await runScales([scale], 1000, () => {});
}

await edgeSession('edge-scale-rest-', server, call, (page, edge) => eachScreen(edge, (screen) => path(page, screen)));
