// Real windows in Edge: buttons that write on one tap, while device B changed the same thing through the API. Device A is asked or
// told before anything is written over or booked twice, and is not asked when nothing changed. Without Edge: skipped.
import { edgeSession, ownerServer, requireEdge } from './edge-page.mjs';
import { ok, setFeatures } from './helpers.mjs';

requireEdge();
const { S: server, call } = await ownerServer();
await setFeatures(call, { ams: true, queue: true, projects: true, board: true, calendar: true, hotends: true, customers: true });
const TODAY = new Date().toLocaleDateString('sv-SE');

/** A spool as the server holds it. @param {number} id @returns {Promise<any>} */
const held = async (id) => call('GET', `spools/${id}`);
/** A new opened spool. @param {string} color @param {object} [more] @returns {Promise<any>} */
const spool = async (color, more = {}) => {
  const made = await call('POST', 'spools', { manufacturer: 'Werk', material: 'PLA', color, status: 'opened', remaining_g: 800 });
  return Object.keys(more).length ? call('PUT', `spools/${made.id}`, more) : made;
};
/** Show the page afresh. @param {any} page @param {string} route @param {string} ready */
async function show(page, route, ready) {
  await page.open(route, ready);
  await page.settled();
}
/**
 * Tap, answer every question with `yes`, and give back the questions and the notice.
 * @param {any} page
 * @param {string} code what the tap runs
 * @param {boolean} [yes]
 * @returns {Promise<{ asked: string, said: string }>}
 */
async function tap(page, code, yes = false) {
  await page.inPage(`(window.asked = [], window.confirm = (t) => (window.asked.push(t), ${yes}), document.querySelector("#toast").textContent = "", ${code}, true)`);
  await page.waitFor('window.asked.length > 0 || !!document.querySelector("#toast").textContent');
  await page.settled();
  return page.inPage('({ asked: window.asked.join(" | "), said: document.querySelector("#toast").textContent })');
}
const CHANGED = /inzwischen/;
const STOCK = 'typeof spoolAction === "function" && state.spools.length > 0 && !!document.querySelector("#stock-list")';

/** "Verbraucht" on a list that is older than the remainder another device stored. @param {any} page */
async function usedUp(page) {
  const [a, b] = [await spool('Rot'), await spool('Blau')];
  await show(page, '#stock', STOCK);
  await call('PUT', `spools/${a.id}`, { remaining_g: 500 });
  const no = await tap(page, `spoolAction(${a.id}, "empty")`);
  ok(CHANGED.test(no.asked) && /500 g/.test(no.asked), `used up: asks and names the change: ${no.asked}`);
  ok((await held(a.id)).status === 'opened', 'used up: "no" writes nothing');
  const same = await tap(page, `spoolAction(${b.id}, "empty")`);
  ok(!CHANGED.test(same.asked) && (await held(b.id)).status === 'empty', `used up: unchanged spool, no question: ${same.asked}`);
}

/** "Heute getrocknet" when another device entered it already. @param {any} page */
async function dried(page) {
  const s = await spool('Gelb');
  await show(page, '#stock', STOCK);
  await call('PUT', `spools/${s.id}`, { dried_at: TODAY });
  const got = await tap(page, `spoolAction(${s.id}, "dry")`, true);
  ok(/schon erledigt/.test(got.said), `dried: told it is done already: ${got.said}`);
}

/** "Alle verbraucht" for several ticked spools, one of them moved elsewhere meanwhile. @param {any} page */
async function several(page) {
  const [a, b] = [await spool('Grau'), await spool('Weiß')];
  await show(page, '#stock', STOCK);
  await call('PUT', `spools/${a.id}`, { location: 'Regal 9' });
  const got = await tap(page, `stockSelEmpty(state.spools.filter((s) => [${a.id}, ${b.id}].includes(s.id)))`, true);
  ok(/Regal 9/.test(got.asked), `several: the change is named: ${got.asked}`);
}

/** "Zurück" on the lent list after another device took it back and lent it again. @param {any} page */
async function lent(page) {
  const s = await spool('Grün', { lent_to: 'Kim', lent_at: TODAY });
  await show(page, '#stock-tools?t=lent', `!!document.querySelector('[data-lpback="${s.id}"]')`);
  await call('PUT', `spools/${s.id}`, { lent_to: 'Alex' });
  const got = await tap(page, `document.querySelector('[data-lpback="${s.id}"]').click()`);
  ok(/Alex/.test(got.asked) && (await held(s.id)).lent_to === 'Alex', `lent: asks, "no" keeps the new loan: ${got.asked}`);
}

/** "Verbraucht" for the spool of a slot that another device has swapped meanwhile. @param {any} page */
async function slot(page) {
  const unit = await call('POST', 'ams_units', { name: 'AMS 1', type: 'AMS', slots: 4 });
  const [first, other] = [await spool('Schwarz'), await spool('Orange')];
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: first.id });
  await show(page, '#ams', 'typeof amsSlotMenu === "function" && state.spools.length > 0 && !!document.querySelector("#view .card")');
  await page.inPage(`(async () => { const u = (await api("GET", "ams"))[0]; await amsSlotMenu(u, u.slot_list[0]); document.querySelector('#modal [data-m="out"]').click(); })()`);
  await page.waitFor('!!document.querySelector("#modal[open] [data-old]")');
  await call('POST', 'ams/load', { unit_id: unit.id, slot: 1, spool_id: other.id, old_action: 'stock' });
  const got = await tap(page, 'document.querySelector("#modal [data-old]").click()');
  ok(CHANGED.test(got.said), `slot: says why: ${got.said}`);
  ok((await held(other.id)).status === 'opened' && (await held(first.id)).status === 'opened', 'slot: neither spool is used up');
}

/** "✓ Gedruckt" after another device ticked the same print. @param {any} page */
async function printed(page) {
  const gcode = '; estimated printing time (normal mode) = 1h 0m 0s\n; filament used [g] = 10\n; filament_type = PLA\nG28\n';
  await call('POST', 'planned/upload?name=holder.gcode&qty=3', gcode, 'a', 'application/octet-stream');
  const [it] = (await call('GET', 'planned')).items;
  await show(page, '#queue', '!!document.querySelector("[data-qdone]")');
  await call('PUT', `planned/${it.id}`, { tick: 1 });
  const got = await tap(page, 'document.querySelector("[data-qdone]").click()');
  const now = (await call('GET', 'planned')).items.find((x) => x.id === it.id);
  ok(CHANGED.test(got.asked) && now.qty === 2, `printed: asks, not counted twice (${now.qty}): ${got.asked}`);
}

/** A card moved on the board and in the calendar after another device moved it. @param {any} page */
async function order(page) {
  const p = await call('POST', 'projects', { name: 'Auftrag' });
  await call('PUT', `projects/${p.id}`, { stage: 'request', due_date: TODAY });
  await show(page, '#orders', 'typeof salesBoardMoveTo === "function"');
  await call('PUT', `projects/${p.id}`, { stage: 'printing', due_date: '2027-03-01' });
  const board = await tap(page, `salesBoardMoveTo({ id: ${p.id}, name: "Auftrag", stage: "request" }, "finished", { finished: "Fertig", printing: "In Druck" })`);
  ok(/In Druck/.test(board.asked) && (await call('GET', `projects/${p.id}`)).stage === 'printing', `board: asks, "no" keeps the column: ${board.asked}`);
  const day = await tap(page, `calendarMoveTo({ id: ${p.id}, name: "Auftrag", date: "${TODAY}" }, "2027-04-01")`);
  ok(CHANGED.test(day.asked) && (await call('GET', `projects/${p.id}`)).due_date === '2027-03-01', `calendar: asks, "no" keeps the date: ${day.asked}`);
}

/** The state of a hotend chosen in a list that is older than another device's change. @param {any} page */
async function hotend(page) {
  const h = await call('POST', 'hotends', { name: 'Düse', size: 0.4, status: 'stock' });
  await show(page, '#nozzles', 'typeof nozzlesSetStatus === "function" && state.hotends.length > 0');
  await call('PUT', `hotends/${h.id}`, { status: 'defective' });
  const got = await tap(page, `nozzlesSetStatus(state.hotends.find((x) => x.id === ${h.id}), "retired")`);
  ok(/Defekt/.test(got.asked) && (await call('GET', 'hotends')).find((x) => x.id === h.id).status === 'defective', `hotend: asks: ${got.asked}`);
}

/** Save the open window with these fields; gives back the questions and the notice. @param {any} page @param {object} fields @param {boolean} [yes] */
const saveWindow = (page, fields, yes) => tap(page, `(${JSON.stringify(Object.entries(fields))}.forEach(([n, v]) => {
  const f = document.querySelector("#modal input[name=" + n + "]"); f.value = v; f.dispatchEvent(new Event("input", { bubbles: true })); }), document.querySelector("#modal form, form#modal, #modal").requestSubmit
  ? document.querySelector("#modal form, form#modal, #modal").requestSubmit() : document.querySelector("#modal [type=submit]").click())`, yes);
/** "Verbrauch abziehen" while the printer or another device books on the same spool. @param {any} page */
async function consumption(page) {
  const [a, b, c] = [await spool('Lila'), await spool('Türkis'), await spool('Beige')];
  /** Open the window of a spool. @param {number} id */
  const open = async (id) => { await page.inPage(`(spoolAction(${id}, "rest"), true)`); await page.waitFor('!!document.querySelector("#modal[open] input[name=used]")'); };
  await show(page, '#stock', STOCK);
  await open(a.id);
  await call('PUT', `spools/${a.id}`, { remaining_g: 111 });
  await saveWindow(page, { used: '50' });
  ok((await held(a.id)).remaining_g === 61, `consumption: taken off the remainder of now: ${(await held(a.id)).remaining_g}`);
  await show(page, '#stock', STOCK);
  await open(b.id);
  await call('PUT', `spools/${b.id}`, { status: 'empty' });
  const told = await saveWindow(page, { used: '50' }, true);
  ok(/verbraucht/.test(told.said) && (await held(b.id)).status === 'empty', `consumption: a used-up spool stays used up: ${told.said}`);
  const back = await saveWindow(page, { used: '', rest: '300' });
  ok(/verbraucht/.test(back.asked) && (await held(b.id)).status === 'empty', `remainder: asks before a used-up spool comes back: ${back.asked}`);
  await show(page, '#stock', STOCK);
  await open(c.id);
  const same = await saveWindow(page, { used: '50' });
  ok(!same.asked && (await held(c.id)).remaining_g === 750, `consumption: nothing changed, no question: ${(await held(c.id)).remaining_g}`);
}

/** "Hierher" in the stocktaking for a spool another device lent, used up or moved meanwhile. @param {any} page */
async function moveHere(page) {
  await call('POST', 'locations', { name: 'Regal 5' });
  const made = [];
  for (const color of ['Kupfer', 'Silber', 'Gold']) made.push(await spool(color));
  const [lentOut, used, same] = made;
  await show(page, '#stocktaking?loc=Regal%205', '!!document.querySelector("#i-extra")');
  await page.inPage('(document.querySelector("#i-extra").click(), true)');
  await page.waitFor(`!!document.querySelector('#ix-list [data-take="${same.id}"]')`);
  await call('PUT', `spools/${lentOut.id}`, { lent_to: 'Kim', lent_at: TODAY });
  await call('PUT', `spools/${used.id}`, { status: 'empty' });
  /** Tap "Hierher". @param {number} id */
  const take = (id) => tap(page, `document.querySelector('#ix-list [data-take="${id}"]').click()`);
  const no = await take(lentOut.id);
  ok(/Kim/.test(no.asked) && (await held(lentOut.id)).lent_to === 'Kim' && (await held(lentOut.id)).location !== 'Regal 5', `move here: asks, "no" keeps the loan: ${no.asked}`);
  const gone = await take(used.id);
  ok(CHANGED.test(gone.said) && (await held(used.id)).location !== 'Regal 5', `move here: a used-up spool is not moved: ${gone.said}`);
  const plain = await take(same.id);
  ok(!plain.asked && (await held(same.id)).location === 'Regal 5', `move here: nothing changed, no question: ${plain.asked}`);
}

/** "Rollen im Set" of the second shop, changed twice in the same window. @param {any} page */
async function packTwice(page) {
  const it = await call('POST', 'shopping', { kind: 'spool', manufacturer: 'Werk', material: 'PLA', color: 'Mint', qty: 1, url: 'https://a.example/x' });
  await call('POST', `shopping/${it.id}/links`, { links: [{ url: 'https://b.example/y', pack_qty: 2 }] });
  await show(page, '#shopping', 'typeof entryEdit === "function"');
  await page.inPage(`(async () => { entryEdit((await api("GET", "shopping")).find((x) => x.id === ${it.id})); })()`);
  await page.waitFor('!!document.querySelector("#modal [data-xpack]")');
  for (const qty of ['5', '6', '2']) {
    const got = await tap(page, `((f) => { f.value = "${qty}"; f.dispatchEvent(new Event("change")); })(document.querySelector("#modal [data-xpack]"))`);
    const links = (await call('GET', 'shopping')).find((x) => x.id === it.id).links;
    ok(!got.asked && links.some((l) => String(l.pack_qty) === qty), `pack size ${qty}: stored without a question: ${got.asked}`);
  }
}

await edgeSession('edge-one-tap-', server, call, async (page) => {
  for (const step of [usedUp, dried, several, lent, slot, printed, order, hotend, consumption, moveHere, packTwice]) {
    try { await step(page); } catch (e) { ok(false, `${step.name}: ${e.message}`); }
  }
});
process.exit(process.exitCode || 0);
