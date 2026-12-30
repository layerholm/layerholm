// Nozzles and their printer in Edge: the list by designation and by printer, the stock of a printer under Settings, the choice when
// swapping, and the large AMS in the unit window (3H only on an H3C, 3P only on a P3C); 375 and 1280 px, light and dark
// (pictures with EDGE_SHOTS=<folder>). No printer, no network.
// Run: node tests/nozzle-printer-edge-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, requireEdge } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';

requireEdge();
const S = await startServer({ env: { BAMBU_PLAIN: '9' } });
const call = client(S.H);
await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
await setFeatures(call, { hotends: true });
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
db.exec('DELETE FROM ams_units');
const p1 = db.prepare('SELECT id FROM printers ORDER BY id').get().id;
db.prepare("UPDATE printers SET model = 'H3C', name = 'Halle', active = 1 WHERE id = ?").run(p1);
/** Create a record. @param {string} table @param {Record<string, any>} rec @returns {Promise<any>} */
const create = async (table, rec) => (await call('POST', table, rec)).body;
/** Create a nozzle. @param {Record<string, any>} h @returns {Promise<number>} */
const nozzle = async (h) => (await create('hotends', { name: 'Bambu Lab Hotend', size: 0.4, nozzle_type: 'Hardened Steel', ...h })).id;
const built = await nozzle({ status: 'installed', printer_id: p1, tool_slot: 0 });
const free = await nozzle({ status: 'stock' });
const own = [await nozzle({ status: 'stock', size: 0.6, printer_id: p1 }), await nozzle({ status: 'stock', size: 0.6, printer_id: p1 })];
/** Wait for a state of the database. @param {() => boolean} fn @returns {Promise<boolean>} */
const until = (fn) => waitUntil(async () => fn(), 15000, 100);

/** Page and browser of the run, set once at the start. @type {any} */
let page, edge;
/** Printers two and three of the run. @type {number} */
let p2, unknown;
/** Text of all elements as shown, in order. @param {string} sel @returns {Promise<string[]>} */
const texts = async (sel) => JSON.parse(await page.inPage(`JSON.stringify([...document.querySelectorAll('${sel}')].map((e) => e.innerText.trim()))`));
/** A real mouse click. @param {string} sel @returns {Promise<void>} */
const click = async (sel) => { await clickOn(edge, sel); await page.settled(); };
/** Choose a value in a field of the window. @param {string} name @param {string|number} value @returns {Promise<any>} */
const choose = (name, value) => page.inPage(`{ const s = document.querySelector('#modal [name="${name}"]');
  s.dispatchEvent(new Event('pointerdown', { bubbles: true })); s.value = '${value}'; s.dispatchEvent(new Event('change', { bubbles: true })); }`);
/** Open the nozzle list. @returns {Promise<void>} */
const openList = async () => {
  await page.open('#nozzles', `${APP_STARTED} && document.querySelector('#nozzles-list .group-head')`);
  await page.settled();
};
/** Open Settings with every fold unfolded. @returns {Promise<void>} */
const openSettings = async () => {
  await page.open('#settings', `${APP_STARTED} && document.querySelector('[data-uadd="${p1}"]')`);
  await page.inPage("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
  await page.settled();
};
/** Types offered in the open unit window that are large ones. @returns {Promise<string>} */
const largeTypes = async () => (await texts('#modal [name="type"] option')).filter((t) => /3H|3P/.test(t)).join(',');
/** Open the unit window of a printer for a new unit. @param {number} id @returns {Promise<void>} */
const openNewUnit = async (id) => {
  await page.inPage(`document.querySelector('[data-uadd="${id}"]').click()`);
  await page.waitFor("document.querySelector('#modal[open] [name=type]')");
  await page.settled();
};
/** Close the window. */
const close = () => page.inPage('formModal.close()');

/** One printer only: no switch, no names added. @returns {Promise<void>} */
async function onePrinter() {
  await openList();
  ok(!(await texts('[data-dby]')).length, 'one printer: no switch');
  p2 = (await create('printers', { name: 'Büro' })).id;
  unknown = (await create('printers', { name: 'Frei' })).id;
  db.prepare("UPDATE printers SET model = 'P3C' WHERE id = ?").run(p2);
  db.prepare("UPDATE printers SET model = '' WHERE id = ?").run(unknown);
  await nozzle({ status: 'installed', printer_id: p2, tool_slot: 0 });
}

/** By designation: who has them, also collapsed; by printer: one section each, remembered. @returns {Promise<void>} */
async function lists() {
  await openList();
  const subs = await texts('#nozzles-list .group-head .sub');
  ok(subs.some((s) => s.includes('2 verbaut: Halle, Büro')), `collapsed group names the printers (${subs.join(' | ')})`);
  await click('[data-dby="printer"]');
  const want = ['Halle', 'Büro', 'Im Lager, keinem Drucker zugeordnet'];
  const titles = await texts('#nozzles-list .section-title');
  ok(titles.map((t) => t.toLowerCase()).join('|') === want.join('|').toLowerCase(), `by printer (${titles.join(' | ')})`);
  await openList();
  ok((await texts('#nozzles-list .section-title')).length === 3 && await page.inPage("document.querySelector('[data-dby=printer]').classList.contains('on')"),
    'the choice is remembered on this device');
  await click('#nozzles-list .group-head');
  ok(await page.inPage("!!document.querySelector('#nozzles-list .items .item')"), 'a group opens in the view by printer');
  await click('[data-dby="name"]');
}

/** Settings: the stock of the printer, counted. Swap: its own nozzles first. A stored nozzle keeps its printer. @returns {Promise<void>} */
async function stockOfPrinter() {
  await openSettings();
  const stock = await texts('[data-hstock]');
  ok(stock.length === 1 && stock[0].includes('0,6 mm') && stock[0].includes('2 Stück'), `stock of this printer only (${stock.join(' | ')})`);
  await page.inPage(`document.querySelector('[data-hswap="${built}"]').click()`);
  await page.waitFor("document.querySelector('#modal[open] input[name=with]')");
  const order = JSON.parse(await page.inPage("JSON.stringify([...document.querySelectorAll('#modal input[name=with]')].map((r) => Number(r.value)))"));
  ok(order[0] === own[0] && order.includes(free), `nozzles of this printer come first (${order})`);
  await click(`#modal input[name="with"][value="${own[0]}"]`);
  await click('#modal button[type="submit"]');
  /** The nozzle taken out. */
  const row = () => db.prepare('SELECT status, printer_id FROM hotends WHERE id = ?').get(built);
  ok(await until(() => row().status === 'stock') && row().printer_id === p1, `taken out, still assigned (${row().status} ${row().printer_id})`);
}

/** The unit window offers the large AMS that fits, once per printer, and fills in its slots. @returns {Promise<void>} */
async function unitChoice() {
  await openSettings();
  for (const [id, types] of /** @type {[number, string][]} */ ([[p1, 'AMS 3H'], [p2, 'AMS 3P'], [unknown, 'AMS 3H,AMS 3P']])) {
    await openNewUnit(id);
    ok(await largeTypes() === types, `printer ${id}: ${await largeTypes()} instead of ${types}`);
    await close();
  }
  await openNewUnit(p1);
  await choose('type', 'AMS 3H');
  ok(await page.inPage("document.querySelector('#modal [name=slots]').value") === '9', 'AMS 3H: 9 slots filled in');
  await choose('printer_id', p2);
  ok(await largeTypes() === 'AMS 3P', 'another printer chosen: its large AMS');
  await choose('printer_id', p1);
  await choose('type', 'AMS 3H');
  await choose('name', 'Oben');
  await click('#modal button[type="submit"]');
  ok(await until(() => !!db.prepare("SELECT 1 FROM ams_units WHERE type = 'AMS 3H' AND slots = 9 AND printer_id = ?").get(p1)), 'created');
  await openSettings();
  await openNewUnit(p1);
  ok(await largeTypes() === '' && (await texts('#modal [name="type"] option')).includes('AMS HT'), 'one large AMS per printer; the others stay');
  await close();
}

/** A stored unit that does not fit stays, is marked, can be saved and changed; the server refuses new ones. @returns {Promise<void>} */
async function misfit() {
  const wrong = await call('POST', 'ams_units', { name: 'Falsch', type: 'AMS 3H', printer_id: p2 });
  ok(wrong.status === 400 && /AMS 3H passt nur zum H3C/.test(wrong.body.error), `refused: ${wrong.body.error}`);
  const id = Number(db.prepare("INSERT INTO ams_units (name, type, slots, printer_id) VALUES ('Alt', 'AMS 3H', 9, ?)").run(p2).lastInsertRowid);
  /** The unit that does not fit. */
  const row = () => db.prepare('SELECT name, type FROM ams_units WHERE id = ?').get(id);
  await openSettings();
  ok((await texts(`[data-jump="ams-${id}"] [data-misfit]`)).length === 1, 'marked in the list');
  await click(`[data-uedit="${id}"]`);
  await page.waitFor("document.querySelector('#modal[open] [data-misfit]')");
  await choose('name', 'Alt umbenannt');
  await click('#modal button[type="submit"]');
  ok(await until(() => row().name === 'Alt umbenannt') && row().type === 'AMS 3H', `saved as it is (${row().name}, ${row().type})`);
  await openSettings();
  await click(`[data-uedit="${id}"]`);
  await page.waitFor("document.querySelector('#modal[open] [name=type]')");
  await choose('type', 'AMS 3P');
  ok(!(await texts('#modal [data-misfit]')).length, 'no note for the fitting type');
  await click('#modal button[type="submit"]');
  ok(await until(() => row().type === 'AMS 3P'), 'changed to the fitting one');
  db.prepare("UPDATE ams_units SET type = 'AMS 3H' WHERE id = ?").run(id);
}

/** A unit that does not fit: the notice on the pages AMS and printer leads to its entry, one button there deletes it. @param {number} h2d @returns {Promise<void>} */
async function noticeLeadsToDelete(h2d) {
  const id = Number(db.prepare("INSERT INTO ams_units (name, type, slots, printer_id) VALUES ('Geist', 'AMS 3P', 7, ?)").run(h2d).lastInsertRowid);
  const notice = `[data-misfit-notice="${id}"]`;
  for (const route of ['ams', 'printer']) {
    await page.open(`#${route}`, `${APP_STARTED} && document.querySelector('[data-ppick="${h2d}"]')`);
    await click(`[data-ppick="${h2d}"]`);
    await page.waitFor(`document.querySelector('${notice}')`);
    ok(/passt nicht zu deinem H2D/.test((await texts(notice))[0]), `${route}: the notice names the model`);
    await page.shot(`nozzle-printer-notice-${route}`);
  }
  await click(`[data-ppick="${p1}"]`);
  await page.waitFor(`!document.querySelector('${notice}')`);
  ok(!(await texts('[data-misfit-notice]')).length, 'no notice at the printer whose units fit');
  await click(`[data-ppick="${h2d}"]`);
  await click(`${notice} a`);
  await page.waitFor(`document.querySelector('[data-udel="${id}"]')`);
  await page.settled();
  // the page rolls there softly, over the long list of settings
  ok(await page.waitFor(`(() => { const r = document.querySelector('[data-udel="${id}"]')?.getBoundingClientRect();
    return !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; })()`), 'the link shows the entry with its button');
  await page.shot('nozzle-printer-notice-target');
  await page.inPage('window.confirm = () => true');
  await click(`[data-udel="${id}"]`);
  ok(await until(() => !db.prepare('SELECT 1 FROM ams_units WHERE id = ?').get(id)), 'deleted with this one button');
}

/** An old large AMS on an H2D: rename, sort, save as it is and delete all still work. @returns {Promise<void>} */
async function oldUnitOnH2d() {
  const h2d = (await create('printers', { name: 'Alt-H2D' })).id;
  db.prepare("UPDATE printers SET model = 'H2D' WHERE id = ?").run(h2d);
  await noticeLeadsToDelete(h2d);
  const id = Number(db.prepare("INSERT INTO ams_units (name, type, slots, printer_id) VALUES ('AMS 3P', 'AMS 3P', 7, ?)").run(h2d).lastInsertRowid);
  for (const body of [{ name: 'Alte Einheit' }, { sort: 5 }, { name: 'Alte Einheit', type: 'AMS 3P', slots: 7, printer_id: h2d }]) {
    const answer = await call('PUT', `ams_units/${id}`, body);
    ok(answer.status === 200, `old unit stays editable ${JSON.stringify(body)} (${answer.status} ${answer.body.error || ''})`);
  }
  ok((await call('DELETE', `ams_units/${id}`)).status === 200, 'old unit can be deleted');
  await call('PUT', `printers/${h2d}`, { active: 0 });
}

/** The new views on one screen size. @param {{ tag: string, width: number, dark: boolean }} screen */
async function screenChecks({ tag, width, dark }) {
  /** Check and take the picture. @param {string} what @param {string} file @returns {Promise<void>} */
  const look = async (what, file) => {
    await page.settled();
    await page.check(tag, what, width);
    await page.shot(`nozzle-printer-${file}-${width}-${dark ? 'dark' : 'light'}`);
  };
  await openList();
  await look('Liste nach Bezeichnung', 'name');
  await click('[data-dby="printer"]');
  await look('Liste nach Drucker', 'printer');
  await click('[data-dby="name"]');
  await openSettings();
  await page.inPage("document.querySelector('[data-hstock]').scrollIntoView({ block: 'center' })");
  await look('Lager des Druckers', 'stock');
  await page.inPage("document.querySelector('[data-misfit]').scrollIntoView({ block: 'center' })");
  await look('Einheit passt nicht', 'misfit');
  await page.inPage("document.querySelector('[data-misfit]').closest('.item').querySelector('[data-uedit]').click()");
  await page.waitFor("document.querySelector('#modal[open] [data-misfit]')");
  await look('Fenster der Einheit', 'unit');
  await close();
}

/** All checks in order; each one builds on the data the one before left. @returns {Promise<void>} */
async function checks() {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const step of [onePrinter, lists, stockOfPrinter, unitChoice, misfit]) await step();
  await eachScreen(edge, screenChecks);
  await oldUnitOnH2d();
}

// the database is closed before the server folder is removed, also after a failed check
await edgeSession('edge-nozzle-printer-', S, call, (p, e) => {
  [page, edge] = [p, e];
  return checks().finally(() => db.close());
});
