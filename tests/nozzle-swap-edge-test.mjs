// "Düse wechseln" in Edge with real mouse clicks, then the stock is checked: window from the list and from Settings › Printer, sorting,
// undo, double tap, a change from another device, the question for a taken slot (edit window, status choice), "Verbaut" without a place,
// a doubled slot, view-only; 375 and 1280 px, light and dark (pictures with EDGE_SHOTS=<folder>). No printer, no network.
// Run: node tests/nozzle-swap-edge-test.mjs
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { eachScreen, edgeCookie } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, requireEdge } from './edge-page.mjs';
import { clickOn } from './edge-click.mjs';

requireEdge();
const PW = crypto.randomBytes(9).toString('hex');
const S = await startServer({ env: { BAMBU_PLAIN: '9' } });
const call = client(S.H);
await call('POST', 'auth/setup', { name: 'chef', password: PW });
await call('POST', 'users', { name: 'gucker', password: PW, role: 'view' });
await call('POST', 'auth/login', { name: 'gucker', password: PW }, 'v');
await setFeatures(call, { hotends: true, repairs: true });
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
const p1 = db.prepare('SELECT id FROM printers ORDER BY id').get().id;
db.prepare("UPDATE printers SET model = 'H2C', name = 'Shop H2C', active = 1 WHERE id = ?").run(p1);
await call('POST', 'locations', { name: 'Düsenschublade', kind: 'accessory' });
await call('POST', 'locations', { name: 'Regal 2', kind: 'accessory' });
/** Create a nozzle. @param {Record<string, any>} h @returns {Promise<number>} */
const nozzle = async (h) => (await call('POST', 'hotends', { name: 'Bambu Lab Hotend', size: 0.4, nozzle_type: 'Hardened Steel', flow: 'Standard Flow', ...h })).body.id;
const old = await nozzle({ status: 'installed', printer_id: p1, tool_slot: 0, location: 'Düsenschublade', serial: 'ERFUNDENALT0001' });
const other = await nozzle({ status: 'stock', name: 'E3D ObXidian Düse mit sehr langem Namen', size: 0.6, location: 'Regal 2' });
const sameSize = await nozzle({ status: 'stock', name: 'E3D ObXidian Düse mit sehr langem Namen', size: 0.4, location: 'Regal 2' });
const twins = [await nozzle({ status: 'stock', size: 0.6, location: 'Regal 2' }), await nozzle({ status: 'stock', size: 0.6, location: 'Regal 2' })];
const named = await nozzle({ status: 'stock', size: 0.2, serial: 'ERFUNDENNEU0002' });
/** One nozzle of the stock. @param {number} id @returns {Record<string, any>} */
const row = (id) => db.prepare('SELECT * FROM hotends WHERE id = ?').get(id);
/** Where nozzle `id` is, in short. @param {number} id @returns {string} */
const where = (id) => { const h = row(id); return `${h.status} ${h.printer_id ?? '-'} ${h.tool_slot ?? '-'}`; };
/** Wait for a state of the database. @param {() => boolean} fn @returns {Promise<boolean>} */
const until = (fn) => waitUntil(async () => fn(), 15000, 100);

/** Page and browser of the run, set once at the start. @type {any} */
let page, edge;
/** Show the hotend list with all groups open. @returns {Promise<void>} */
const open = async () => {
  await page.open('#nozzles', `${APP_STARTED} && document.querySelector('#nozzles-list .group-head')`);
  await page.inPage("nozzlesUi.open = {}; for (const b of document.querySelectorAll('.group-head')) b.click()");
  await page.settled();
};
/** Is the element there? @param {string} sel @returns {Promise<boolean>} */
const shown = (sel) => page.inPage(`!!document.querySelector(${JSON.stringify(sel)})`);
/** Text of an element as shown. @param {string} sel @returns {Promise<string>} */
const textOf = (sel) => page.inPage(`document.querySelector(${JSON.stringify(sel)}).innerText`);
/** Wait for the window. @returns {Promise<boolean>} */
const modal = () => page.waitFor("document.querySelector('#modal[open]')");
/** Wait until the window is gone. @returns {Promise<boolean>} */
const closed = () => page.waitFor("!document.querySelector('#modal[open]')");
/** Wait for the question about a taken slot. @returns {Promise<boolean>} */
const asked = () => page.waitFor("document.querySelector('#nozzle-occupied[open]')");
/** A real mouse click. @param {string} sel @returns {Promise<void>} */
const click = async (sel) => { await clickOn(edge, sel); await page.settled(); };
/** Choose a value in a field, after the first touch of the window. @param {string} sel @param {string} value @returns {Promise<void>} */
const choose = (sel, value) => page.inPage(`{ const s = document.querySelector(${JSON.stringify(sel)});
  s.dispatchEvent(new Event('pointerdown', { bubbles: true })); s.value = '${value}'; s.dispatchEvent(new Event('change', { bubbles: true })); }`);
/** Open the window of the nozzle and pick the new one. @param {number} from @param {number} [to] @returns {Promise<void>} */
const openSwap = async (from, to) => {
  await click(`[data-hswap="${from}"]`);
  await modal();
  if (to) await click(`#modal input[name="with"][value="${to}"]`);
};
/** Show Settings with the list of this nozzle unfolded. @param {number} id @returns {Promise<void>} */
const openSettings = async (id) => {
  await page.open('#settings', `${APP_STARTED} && document.querySelector('[data-hswap="${id}"]')`);
  await page.inPage(`for (let e = document.querySelector('[data-hswap="${id}"]'); e; e = e.parentElement) if (e.tagName === 'DETAILS') e.open = true;
    document.querySelector('[data-hswap="${id}"]').scrollIntoView({ block: 'center' })`);
  await page.settled();
};

/** Window from the list: order, choice, one click, stock afterwards. @returns {Promise<void>} */
async function windowChecks() {
  await open();
  await openSwap(old);
  ok(await shown('#modal[open]'), 'Knopf „Wechseln“ öffnet das Fenster');
  const order = JSON.parse(await page.inPage(`JSON.stringify([...document.querySelectorAll('#modal input[name="with"]')].map((r) => Number(r.value)))`));
  ok(JSON.stringify(order) === JSON.stringify([named, twins[0], sameSize, other]), `Reihenfolge: gleiche Bezeichnung, gleicher Durchmesser, Rest (${order})`);
  const text = await textOf('#modal .m-body');
  ok(['Shop H2C · links', '2 Stück', 'Andere Bezeichnung', 'SN ERFUNDENNEU0002'].every((t) => text.includes(t)), 'Platz, Stückzahl, Hinweis, Seriennummer');
  ok(await page.inPage(`document.querySelector('#modal [name="old_to"]:checked').value === 'stock'
    && document.querySelector('#modal [name="location"]').value === 'Düsenschublade'`), '„Ins Lager“ und der eingetragene Lagerort sind vorgewählt');
}

/** Change, then "Rückgängig" in the message. @returns {Promise<void>} */
async function changeAndUndo() {
  await click(`#modal input[name="with"][value="${twins[0]}"]`);
  await choose('#modal [name="location"]', 'Regal 2');
  await click('#modal button[type="submit"]');
  const changed = await until(() => where(twins[0]) === `installed ${p1} 0` && where(old) === `stock ${p1} -` && row(old).location === 'Regal 2');
  ok(changed, `gewechselt (${where(twins[0])}, ${where(old)})`);
  ok(await closed() && await shown('.toast-undo'), 'Fenster zu, Meldung mit „Rückgängig“');
  await click('.toast-undo');
  const back = await until(() => where(old) === `installed ${p1} 0` && where(twins[0]) === 'stock - -' && row(old).location === 'Düsenschublade');
  ok(back, 'Rückgängig stellt den Stand davor her');
}

/** A running print is named, the change stays possible; the live state is answered by the test. @returns {Promise<void>} */
async function runningPrint() {
  await open();
  await page.inPage(`{ const real = window.fetch; window.fetch = (url, o) => String(url).includes('printer/live')
    ? Promise.resolve(new Response('{"print":{"state":"RUNNING"}}', { headers: { 'Content-Type': 'application/json' } })) : real(url, o); }`);
  await openSwap(old);
  ok(/läuft laut App gerade ein Druck/.test(await textOf('#modal .m-body'))
    && await page.inPage("!document.querySelector('#modal button[type=submit]').disabled"), 'laufender Druck wird gesagt, nicht gesperrt');
  // a new document drops the stubbed fetch
  await page.inPage('formModal.close(); window.oldDocument = true; location.reload()');
  await page.waitFor(`!window.oldDocument && ${APP_STARTED}`);
}

/** A double tap changes once. @returns {Promise<void>} */
async function doubleTap() {
  await open();
  await openSwap(old, twins[0]);
  /** Changes written to the log so far. */
  const changes = () => Number(db.prepare("SELECT COUNT(*) AS n FROM app_log WHERE text LIKE '%herausgenommen%'").get().n);
  const before = changes();
  await page.inPage("{ const b = document.querySelector('#modal button[type=submit]'); b.click(); b.click(); }");
  await until(() => where(twins[0]) === `installed ${p1} 0`);
  await page.settled();
  ok(changes() === before + 1 && where(old) === `stock ${p1} -`, `Doppeltipp wechselt einmal (${changes() - before})`);
}

/** Another device changed something while the window was open. @returns {Promise<void>} */
async function otherDevice() {
  await open();
  await openSwap(twins[0], old);
  await call('PUT', `hotends/${old}`, { status: 'defective' });
  await click('#modal button[type="submit"]');
  ok(await closed() && where(twins[0]) === `installed ${p1} 0` && where(old).startsWith('defective'), 'inzwischen geändert: nichts passiert, Fenster zu');
  ok(/nicht mehr im Lager/.test(await textOf('#toast')), 'mit Meldung in Klartext');
}

/** Old one defective, with the repair offer. @returns {Promise<void>} */
async function defectiveRepair() {
  await open();
  await openSwap(twins[0], twins[1]);
  await click('#modal input[name="old_to"][value="defective"]');
  ok(await page.inPage("document.querySelector('#modal [data-swaplocation]').hidden && !document.querySelector('#modal [data-swaprepair]').hidden"),
    'Defekt: kein Lagerort, Reparatur angeboten');
  await click('#modal input[name="repair"]');
  await click('#modal button[type="submit"]');
  ok(await until(() => where(twins[0]).startsWith('defective') && where(twins[1]) === `installed ${p1} 0`), 'Defekt gewechselt');
  ok(await page.waitFor("document.querySelector('#modal[open] [name=title]') && /Hotend/.test(document.querySelector('#modal [name=title]').value)"),
    'Reparatur-Fenster vorbefüllt');
  await page.inPage('formModal.close()');
}

/** Set the stock nozzle to "Verbaut, links" in its edit window and save. @param {number} id @returns {Promise<void>} */
async function editOntoSlot(id) {
  await click(`[data-hedit="${id}"]`);
  await modal();
  await choose('#modal [name="status"]', 'installed');
  await choose('#modal [name="tool_slot"]', '0');
  if (await shown('#modal [name="printer_id"]')) await choose('#modal [name="printer_id"]', String(p1));
  await click('#modal button[type="submit"]');
}

/** Edit window onto a taken slot: cancel, then answer. @returns {Promise<void>} */
async function takenByEdit() {
  await open();
  await editOntoSlot(sameSize);
  ok(await asked(), 'belegter Platz: Frage');
  ok(/Dort sitzt laut App schon „Bambu Lab Hotend · 0,6 mm“\. Wohin damit\?/.test(await textOf('#nozzle-occupied')), 'mit Namen der sitzenden Düse');
  await click('#nozzle-occupied button[value=""]');
  ok(!await shown('#nozzle-occupied') && await shown('#modal[open]') && where(sameSize) === 'stock - -', 'Abbrechen: nichts gespeichert, Fenster bleibt');
  await click('#modal button[type="submit"]');
  await asked();
  await click('#nozzle-occupied button[value="stock"]');
  ok(await until(() => where(sameSize) === 'installed - 0' && where(twins[1]) === `stock ${p1} -`),
    `nach der Antwort gespeichert (${where(sameSize)}, ${where(twins[1])})`);
}

/** Status choice "Verbaut" without a place: asks for printer and slot, then about the taken slot. @returns {Promise<void>} */
async function takenByStatus() {
  const select = `.hstatus[data-id="${twins[1]}"]`;
  await open();
  await choose(select, 'installed');
  ok(await modal() && await shown('#modal [name="tool_slot"]'), '„Verbaut“ ohne Platz fragt nach dem Platz');
  await click('#modal [data-close]');
  ok(await until(() => where(twins[1]) === `stock ${p1} -`) && await page.waitFor(`document.querySelector('${select}').value === 'stock'`),
    'Abbrechen setzt die Auswahl zurück');
  await choose(select, 'installed');
  await modal();
  await choose('#modal [name="tool_slot"]', '0');
  await click('#modal button[type="submit"]');
  ok(await asked(), 'danach die Frage zum belegten Platz');
  await click('#nozzle-occupied button[value="discarded"]');
  ok(await until(() => where(twins[1]) === `installed ${p1} 0` && where(sameSize).startsWith('retired')), 'gesetzt, die andere ausgemustert');
}

/** A new nozzle as "Verbaut" on the taken slot: the same question, then it is created. @returns {Promise<void>} */
async function takenByCreate() {
  /** Nozzles in the database. */
  const count = () => Number(db.prepare('SELECT COUNT(*) AS n FROM hotends').get().n);
  const before = count();
  await open();
  await click('#add-hotend-single');
  await modal();
  await choose('#modal [name="name"]', 'Fresh one');
  await choose('#modal [name="status"]', 'installed');
  await choose('#modal [name="tool_slot"]', '0');
  await click('#modal button[type="submit"]');
  ok(await asked() && count() === before, 'Neuanlage auf belegtem Platz: erst die Frage, noch nichts angelegt');
  await click('#nozzle-occupied button[value="stock"]');
  ok(await until(() => count() === before + 1) && where(twins[1]) === `stock ${p1} -`, `nach der Antwort angelegt (${where(twins[1])})`);
  db.prepare("DELETE FROM hotends WHERE name = 'Fresh one'").run();
  db.prepare("UPDATE hotends SET status = 'installed', printer_id = ?, tool_slot = 0 WHERE id = ?").run(p1, twins[1]);
}

/** A doubled slot is named and solved in the list. @returns {Promise<void>} */
async function doubledSlot() {
  db.prepare("UPDATE hotends SET status = 'installed', printer_id = ?, tool_slot = 0, retired_at = NULL WHERE id = ?").run(p1, sameSize);
  await open();
  ok(/laut App sind dort mehrere Düsen \(2\)/.test(await textOf('#nozzles-ask')), 'Doppelbelegung steht über der Liste');
  await click(`[data-hfree="${sameSize}"][data-answer="stock"]`);
  ok(await until(() => where(sameSize) === `stock ${p1} -`) && await page.waitFor("!/sind dort mehrere/.test(document.querySelector('#nozzles-ask').innerText)"),
    'gelöst, Hinweis weg');
}

/** Settings › Printer with an empty stock: create a new nozzle from the window and come back. @returns {Promise<void>} */
async function emptyStockCreate() {
  db.prepare("UPDATE hotends SET status = 'defective', tool_slot = NULL WHERE status = 'stock'").run();
  await openSettings(twins[1]);
  await openSwap(twins[1]);
  ok(await shown('#modal [data-swapnew]'), 'Lager leer: Hinweis mit „Neue Düse anlegen“');
  await click('#modal [data-swapnew]');
  ok(await page.waitFor("/Neu: Hotend/.test((document.querySelector('#modal[open] h2') || {}).textContent)"), 'öffnet das Anlegen');
  await click('#modal button[type="submit"]');
  ok(await page.waitFor("/Düse wechseln/.test((document.querySelector('#modal[open] h2') || {}).textContent) && document.querySelector('#modal input[name=with]')"),
    'und kommt zum Wechseln zurück');
  await page.inPage('formModal.close()');
}

/** Empty stock: the old one can still be taken out. @returns {Promise<void>} */
async function takeOut() {
  db.prepare("UPDATE hotends SET status = 'defective' WHERE status = 'stock'").run();
  await openSwap(twins[1]);
  await click('#modal button[type="submit"]');
  ok(await until(() => where(twins[1]) === `stock ${p1} -`), 'nur herausnehmen: Platz bleibt leer');
}

/** Nozzles for the pictures: two installed, two in stock, one doubled slot. @returns {Promise<{ a: number, b: number }>} */
async function pictureStock() {
  db.prepare('DELETE FROM hotends').run();
  const a = await nozzle({ status: 'installed', printer_id: p1, tool_slot: 0, serial: 'ERFUNDENALT0001', location: 'Düsenschublade' });
  const b = await nozzle({ status: 'installed', printer_id: p1, tool_slot: 1, changer: true, slot_compartment: 2 });
  await nozzle({ status: 'stock', size: 0.6, location: 'Regal 2', serial: 'ERFUNDENNEU0002' });
  await nozzle({ status: 'stock', name: 'E3D ObXidian Düse mit sehr langem Namen', location: 'Regal 2' });
  db.prepare("INSERT INTO hotends (name, size, status, printer_id, tool_slot) VALUES ('Second left', 0.2, 'installed', ?, 0)").run(p1);
  return { a, b };
}

/** List, window, question and settings on one screen size. @param {{ a: number, b: number }} ids @param {{ tag: string, width: number, dark: boolean }} screen */
async function screenChecks({ a, b }, { tag, width, dark }) {
  /** Check and take the picture. @param {string} what @param {string} file @returns {Promise<void>} */
  const look = async (what, file) => {
    await page.settled();
    await page.check(tag, what, width);
    await page.shot(`swap-${file}-${width}-${dark ? 'dark' : 'light'}`);
  };
  await open();
  await look('Liste', 'list');
  await page.inPage(`document.querySelector('[data-hswap="${b}"]').click()`);
  await modal();
  await look('Fenster „Düse wechseln“', 'window');
  await page.inPage("formModal.close(); void nozzlesAskOccupied([{ name: 'Bambu Lab Hotend', size: 0.4, serial: 'ERFUNDENALT0001' }])");
  await look('Frage zum belegten Platz', 'occupied');
  await openSettings(a);
  await look('Einstellungen', 'settings');
}

/** View only: no button, the doubled slot is still named. @returns {Promise<void>} */
async function viewOnly() {
  await edgeCookie(edge, call.jar.v, S.H);
  await open();
  ok(!await shown('[data-hswap]') && !await shown('[data-hfree]')
    && /sind dort mehrere Düsen \(2\)/.test(await textOf('#nozzles-ask')), 'Nur ansehen: keine Knöpfe, der Hinweis bleibt');
}

/** All checks in order; each one builds on the stock the one before left. @returns {Promise<void>} */
async function checks() {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const steps = [windowChecks, changeAndUndo, runningPrint, doubleTap, otherDevice, defectiveRepair, takenByEdit, takenByStatus, takenByCreate, doubledSlot,
    emptyStockCreate, takeOut];
  for (const step of steps) await step();
  const ids = await pictureStock();
  await eachScreen(edge, (screen) => screenChecks(ids, screen));
  await viewOnly();
}

// the database is closed before the server folder is removed, also after a failed check
await edgeSession('edge-swap-', S, call, (p, e) => {
  [page, edge] = [p, e];
  return checks().finally(() => db.close());
});
