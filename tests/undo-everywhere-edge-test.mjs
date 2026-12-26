// "Rückgängig" and "Zurückholen" with real clicks in Edge at 375 and 1280 px, light and dark (audit run 19, p19c): bulk actions, moving
// between shopping and wish list, stocktaking, and the notices that say what could not come back. Without Edge: skipped.
import { eachScreen } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok, setFeatures, waitUntil } from './helpers.mjs';

requireEdge();
const { S: server, call } = await ownerServer();
await setFeatures(call, { undo: true, wishlist: true, sealed: true });
for (const name of ['Keller', 'Regal']) await call('POST', 'locations', { name }); // the stocktaking moves only to a place that exists
/** The page helpers of this run. */
let page;
/** @param {string} code */
const run = (code) => page.inPage(`(() => { ${code}; return true; })()`);
/** @param {number} id */
const stored = async (id) => (await call('GET', 'spools')).find((x) => x.id === id);
/** @param {object} more */
const newSpool = (more) => call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', weight_g: 1000, status: 'opened', remaining_g: 400, ...more });
/** @returns {Promise<string>} */
const notice = () => page.inPage('document.querySelector("#toast").textContent');

/** Open a page of the app and answer its questions with yes. @param {string} hash @param {string} ready */
async function fresh(hash, ready) {
  await run('location.hash = "#home"').catch(() => { /* the very first page */ });
  await page.open(hash, `${APP_STARTED} && ${ready}`);
  await page.settled();
  await run('window.confirm = () => true; document.querySelectorAll("dialog[open]").forEach((d) => d.close())');
}
/** @param {string} selector @param {string} what */
async function click(selector, what) {
  ok(await page.waitFor(`document.querySelector('${selector}')`), `${what}: ${selector} ist da`);
  await run(`document.querySelector('${selector}').click()`);
}
/** Tap the button of the notice and wait for the answer. @param {string} what */
async function takeBack(what) {
  await click('#toast.show .toast-undo', what);
  ok(await page.waitFor('!document.querySelector("#toast .toast-undo") && document.querySelector("#toast").textContent'), `${what}: Antwort: ${await notice()}`);
}
/** The condition on the server holds. @param {() => Promise<boolean>} check @param {string} what */
const becomes = async (check, what) => ok(await waitUntil(check, 10000, 100), what);
/** Say what the screen shows and keep a picture. @param {string} tag @param {number} width @param {string} what */
async function look(tag, width, what) {
  await page.check(tag, what, width);
  await page.shot(`undo-${what.replace(/\W+/g, '-')}-${tag.replace(/\W+/g, '-')}`);
}

/** Selection in the stock: "dried today" and "used up", each taken back. */
async function bulk(tag, width) {
  const two = [await newSpool({ color: `Rot ${tag}` }), await newSpool({ color: `Gelb ${tag}` })];
  await fresh('#stock', `state.spools.some((s) => s.id === ${two[1].id})`);
  await run(`stockSelMode = true; ${two.map((s) => `stockSel.add(${s.id})`).join('; ')}; stockDrawSelBar()`);
  await click('#sel-bar [data-sa="dry"]', `${tag} Sammelaktion`);
  await becomes(async () => !!(await stored(two[1].id)).dried_at, `${tag}: beide als getrocknet markiert`);
  await takeBack(`${tag} Sammelaktion getrocknet`);
  await becomes(async () => !(await stored(two[0].id)).dried_at && !(await stored(two[1].id)).dried_at, `${tag}: Trocknen ist zurückgenommen`);
  await run(`stockSelMode = true; ${two.map((s) => `stockSel.add(${s.id})`).join('; ')}; stockDrawSelBar()`);
  await click('#sel-bar [data-sa="empty"]', `${tag} Sammelaktion`);
  await becomes(async () => (await stored(two[1].id)).status === 'empty', `${tag}: beide verbraucht`);
  await look(tag, width, 'Sammelaktion');
  await takeBack(`${tag} Sammelaktion verbraucht`);
  await becomes(async () => (await stored(two[0].id)).status === 'opened' && (await stored(two[1].id)).remaining_g === 400, `${tag}: beide wieder da`);
  await run('stockSelMode = false; stockSel.clear(); stockDrawSelBar()');
}

/** Shopping and wish list: move one entry and a whole project, each taken back. */
async function lists(tag, width) {
  const group = await call('POST', 'shop_groups', { name: `Umbau ${tag}` });
  const one = await call('POST', 'shopping', { kind: 'other', description: `Magnet ${tag}`, qty: 2 });
  const part = await call('POST', 'shopping', { kind: 'other', description: `Schraube ${tag}`, qty: 4, group_id: group.id });
  /** Is the entry on the wish list? @param {number} id */
  const wish = async (id) =>!!(await call('GET', 'shopping')).find((x) => x.id === id)?.wish;
  await fresh('#purchase',`!!document.querySelector('[data-smove="${one.id}"]')`);
  for (const [selector, id, what] of [[`[data-smove="${one.id}"]`, one.id, 'Teil'], [`[data-gmove="${group.id}"]`, part.id, 'Projekt']]) {
    await click(selector, `${tag} ${what} verschieben`);
    await becomes(() => wish(id), `${tag}: ${what} liegt auf dem Wunschzettel`);
    await look(tag, width, `Verschieben ${what}`);
    await takeBack(`${tag} ${what} verschieben`);
    await becomes(async () => !(await wish(id)), `${tag}: ${what} liegt wieder auf dem Einkaufszettel`);
  }
}

/** Stocktaking: sorted in, moved and written off; "Rückgängig" takes all of it back. */
async function stocktaking(tag, width) {
  const loose = await newSpool({ color: `Ocker ${tag}` }), moved = await newSpool({ color: `Cyan ${tag}`, location: 'Regal' }),
    gone = await newSpool({ color: `Lila ${tag}`, location: 'Regal' });
  await fresh('#stock', `state.spools.some((s) => s.id === ${gone.id})`);
  await run(`document.querySelector('#view').insertAdjacentHTML('beforeend', '<select data-place="${loose.id}"><option value="Keller">Keller</option></select>'
    + '<select data-miss="${moved.id}"><option value="loc:Keller">umlagern</option></select><select data-miss="${gone.id}"><option value="empty">weg</option></select>');
    const two = [${moved.id}, ${gone.id}].map((id) => state.spools.find((x) => x.id === id));
    invFinish({ isNone: () => true, inv: { loc: '__none' }, byId: new Map(), save() {}, atLoc: () => true }, two, [], two)`);
  await becomes(async () => (await stored(gone.id)).status === 'empty' && (await stored(loose.id)).location === 'Keller', `${tag}: Inventur gespeichert`);
  ok(await page.waitFor('/1 einsortiert · 1 ausgebucht/.test(document.querySelector("#toast").textContent)'), `${tag}: Meldung: ${await notice()}`);
  await look(tag, width, 'Inventur');
  await takeBack(`${tag} Inventur`);
  await becomes(async () => !(await stored(loose.id)).location && (await stored(moved.id)).location === 'Regal' && (await stored(gone.id)).status === 'opened',
    `${tag}: Einsortieren, Umlagern und Ausbuchen sind zurückgenommen`);
}

/** Into the slot since "Angebrochen", and a unit deleted since: the notice says why. */
async function notices(tag, width) {
  const unit = await call('POST', 'ams_units', { name: `AMS ${tag}`, type: 'ams', slots: 4 });
  const fresh1 = await newSpool({ color: `Oliv ${tag}`, status: 'new', remaining_g: null });
  await call('POST', `caps/${500 + fresh1.id}/assign`, { spool_id: fresh1.id }); // otherwise the app offers a cap before the slot
  await fresh('#stock', `state.spools.some((s) => s.id === ${fresh1.id})`);
  await run(`spoolAction(${fresh1.id}, "opened")`);
  await becomes(async () => (await stored(fresh1.id)).status === 'opened', `${tag}: angebrochen`);
  await click('#modal [data-pu]', `${tag} ins Fach`);
  await becomes(async () => !!(await stored(fresh1.id)).ams_unit_id, `${tag}: liegt im Fach`);
  await run(`undoSend([{ id: ${fresh1.id}, was: { status: "new" }, now: { status: "opened", mark: "0:0:0" } }])`);
  ok(await page.waitFor('/deshalb bleibt der Zustand/.test(document.querySelector("#toast").textContent)'), `${tag}: ${await notice()}`);
  await look(tag, width, 'Grund Fach');
  const used = await newSpool({ color: `Grau ${tag}`, location: 'Regal' });
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 2, spool_id: used.id });
  const out = await call('POST', 'ams/unload', { unit_id: unit.id, slot: 2, action: 'empty', _undo: true });
  await call('POST', 'ams/unload', { unit_id: unit.id, slot: 1, action: 'stock' });
  await call('DELETE', `ams_units/${unit.id}`);
  await fresh('#stock', 'state.spools.length > 0');
  await run(`undoSend(${JSON.stringify(out.undo)})`);
  ok(await page.waitFor('/gibt es nicht mehr/.test(document.querySelector("#toast").textContent)'), `${tag}: ${await notice()}`);
  await look(tag, width, 'Grund Einheit');
}

/** Bringing back from the trash page and from the notice says what could not come back as it was. */
async function trash(tag, width) {
  const a = await newSpool({ color: `Weiß ${tag}` }), b = await newSpool({ color: `Schwarz ${tag}` });
  const no = 20 + b.id;
  await call('POST', `caps/${no}/assign`, { spool_id: a.id });
  const gone = await call('DELETE', `spools/${a.id}`);
  await call('POST', `caps/${no}/assign`, { spool_id: b.id });
  await fresh('#trash', `!!document.querySelector('[data-trest="${gone.trash_id}"]')`);
  await click(`[data-trest="${gone.trash_id}"]`, `${tag} Papierkorb`);
  ok(await page.waitFor(`document.querySelector("#toast").textContent.includes("Zurückgeholt. Deckel ${no} steckt inzwischen")`), `${tag}: ${await notice()}`);
  await look(tag, width, 'Papierkorb');
  const again = await call('DELETE', `spools/${b.id}`);
  await call('POST', `caps/${no}/assign`, { spool_id: a.id });
  await run(`undoToast("Gelöscht", { trash_id: ${again.trash_id} })`);
  await click('#toast.show .toast-undo', `${tag} Meldung`);
  ok(await page.waitFor(`document.querySelector("#toast").textContent.includes("Wiederhergestellt. Deckel ${no}")`), `${tag}: ${await notice()}`);
  await look(tag, width, 'Meldung Deckel');
}

await edgeSession('edge-undo-everywhere-', server, call, async (helpers, edge) => {
  page = helpers;
  await eachScreen(edge, async ({ tag, width }) => { for (const part of [bulk, lists, stocktaking, notices, trash]) await part(tag, width); });
});
process.exit(process.exitCode || 0);
