// Every way that sets a spool to used up offers „Rückgängig“ (p16a-5): weighing the remainder, the offer after the scale, the question after
// saving a print, the stocktaking write-off, taking a spool out of an AMS slot, swapping it and the edit window. The undo is clicked with the
// mouse and brings the spool back, into its slot if it came from one. 375 and 1280 px. Without Edge: skipped.
import crypto from 'node:crypto';
import { ok, startServer, client, waitUntil, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { mouseClick } from './edge-mouse.mjs';

requireEdge();
const server = await startServer(), call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { undo: true, stocktaking: true });
const unit = (await call('POST', 'ams_units', { name: 'AMS Werkstatt', type: 'AMS 2 Pro', slots: 4 })).body;
let page, cdp;

/** Run code in the page. @param {string} code @returns {Promise<any>} */
const run = (code) => page.inPage(code);
/** A new opened spool. @param {object} [fields] @returns {Promise<any>} */
const newSpool = async (fields) => (await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000, price: 20,
  status: 'opened', remaining_g: 400, ...fields })).body;
/** The spool as the server has it. @param {number} id @returns {Promise<any>} */
const stored = async (id) => (await call('GET', `spools/${id}`)).body;
/** Put a spool into a slot. @param {any} spool @param {number} slot */
const load = (spool, slot) => call('POST', 'ams/load', { unit_id: unit.id, slot, spool_id: spool.id, old_action: 'stock' });
/** Click with the mouse. @param {string} selector @param {string} what @returns {Promise<void>} */
const click = (selector, what) => mouseClick(page, cdp, selector, what);
/** The spool is used up, „Rückgängig“ brings it back as it was. @param {any} spool @param {string} way @param {number} [slot] */
async function takenBack(spool, way, slot) {
  ok(await waitUntil(async () => (await stored(spool.id)).status === 'empty', 10000, 100), `${way}: Rolle verbraucht`);
  ok(await page.waitFor('document.querySelector("#toast.show .toast-undo")?.textContent === "Rückgängig"'), `${way}: Meldung mit „Rückgängig“`);
  await click('#toast .toast-undo', way);
  ok(await waitUntil(async () => (await stored(spool.id)).status === 'opened' && (!slot || (await stored(spool.id)).ams_slot === slot), 10000, 100),
    `${way}: wieder angebrochen${slot ? ` in Fach ${slot}` : ''} (${JSON.stringify([(await stored(spool.id)).status, (await stored(spool.id)).ams_slot])})`);
}
/** Open a page of the app with the confirm questions answered with yes. @param {string} hash */
async function fresh(hash) {
  await run('location.hash = "#home"').catch(() => { /* the very first page: there is nothing to leave yet */ });
  await page.open(hash, `${APP_STARTED} && state.spools.length > 0`);
  await page.settled(); // the page draws itself again once its data is there
  await run('window.confirm = () => true; document.querySelectorAll("dialog[open]").forEach((d) => d.close())');
  if (hash === '#ams') await click('[data-av="static"]', 'Liste der Fächer');
}
/** The spool of the app's own list. @param {any} spool @returns {string} code for the page */
const inApp = (spool) => `state.spools.find((x) => x.id === ${spool.id})`;

/** Weighing window with remainder 0, the offer after the scale and the question after a saved print. */
async function byWeight(tag) {
  let spool = await newSpool({ color: `Rot ${tag}` });
  await fresh('#stock');
  await run(`remainingEdit(${inApp(spool)})`);
  await run('document.querySelector("#modal input[name=rest]").value = "0"');
  await click('#modal .m-foot button[type=submit]', `${tag} Restgewicht`);
  await takenBack(spool, `${tag} Restgewicht 0`);
  spool = await newSpool({ color: `Gelb ${tag}` });
  await fresh('#stock');
  await run(`remainingOfferEmpty(${spool.id}, 0)`);
  await takenBack(spool, `${tag} Waage`);
  spool = await newSpool({ color: `Pink ${tag}` });
  await fresh('#stock');
  await run(`pfAskEmptiedSpools([{ id: ${spool.id}, label: "Sunlu PLA Pink" }], []); 0`);
  await takenBack(spool, `${tag} nach Druck`);
}
/** Stocktaking: the missing spool is written off. */
async function byStocktaking(tag) {
  const spool = await newSpool({ color: `Ocker ${tag}` });
  await fresh('#stock');
  await run(`(() => { document.querySelector('#view').insertAdjacentHTML('beforeend', '<select data-miss="${spool.id}"><option value="empty">weg</option></select>');
    const s = ${inApp(spool)}; invFinish({ isNone: () => true, inv: { loc: '__none' }, byId: new Map(), save() {}, atLoc: () => true }, [s], [], [s]); })()`);
  await takenBack(spool, `${tag} Inventur`);
  const back = await stored(spool.id);
  ok(!back.missing_at && !back.notes, `${tag} Inventur: Vermerk und Fehlbestand sind weg (${back.notes})`);
}
/** Out of the slot and swapped: both bring the spool back into its slot. */
async function fromSlot(tag) {
  const spool = await newSpool({ color: `Cyan ${tag}` }), next = await newSpool({ color: `Lila ${tag}` });
  await load(spool, 1);
  await fresh('#ams');
  await click(`.slot[data-u="${unit.id}"][data-s="1"]`, tag);
  await click('#modal [data-m="out"]', tag);
  await click('#modal [data-old="empty"]', tag);
  await takenBack(spool, `${tag} Herausnehmen`, 1);
  await fresh('#ams');
  await click(`.slot[data-u="${unit.id}"][data-s="1"]`, tag);
  await click('#modal [data-m="swap"]', tag);
  await click(`#modal [data-pick="${next.id}"]`, tag);
  await click('#modal [data-old="empty"]', tag);
  await takenBack(spool, `${tag} Wechseln`, 1);
  ok(!(await stored(next.id)).ams_unit_id, `${tag} Wechseln: die neue Rolle liegt wieder im Lager`);
  await call('POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'stock' });
}
/** Status "used up" chosen in the edit window. */
async function byEditWindow(tag) {
  const spool = await newSpool({ color: `Oliv ${tag}` });
  await fresh('#stock');
  await run(`formEditRecord("spools", ${inApp(spool)}, stockRefresh)`);
  await page.settled();
  // a touch first: values set before anybody touched the window do not count as typed
  await run(`const s = document.querySelector("#modal select[name=status]"); s.dispatchEvent(new Event("pointerdown", { bubbles: true })); s.value = "empty"`);
  await click('#modal .m-foot button[type=submit]', `${tag} Bearbeiten`);
  await takenBack(spool, `${tag} Bearbeiten`);
}

await edgeSession('edge-used-up-', server, call, async (p, edge) => {
  page = p; cdp = edge;
  await eachScreen(edge, async ({ tag, width, dark }) => {
    if (dark) return;
    const ways = width < 1000 ? [byWeight, byStocktaking, fromSlot, byEditWindow] : [byStocktaking, fromSlot];
    for (const way of ways) await way(tag);
  });
});
