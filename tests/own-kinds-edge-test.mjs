// Own kinds under „Nur für“ in the browser: „+ Eigene Art …“, rename and delete in the storage location window, the field in the spool window,
// the filter and the bulk change of the stock. 375 and 1280 px, light and dark (EDGE_SHOTS). Without Edge: SKIPPED.
import './offline.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, ownerServer, screenSize, APP_STARTED } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
/** @type {any} page helpers and connection of the running session */
let page, edge;
const CLOSED = `!document.querySelector('#modal').open`;
const INPUT = `document.querySelector('#own-kind-name')`;
/** What is on the screen as a PNG when EDGE_SHOTS is set (the window lies over a long page, a whole-page picture would hide it). */
async function shot(name) {
  const dir = process.env.EDGE_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, `${name}.png`), png.data, 'base64');
}
/** The ticks of the own kinds: "name:ticked". */
const TICKS = `[...document.querySelectorAll('#modal .own-kind')].map((e) => e.querySelector('label').textContent.trim() + ':' + e.querySelector('input').checked).join()`;

/** Click an element. @param {string} selector @returns {Promise<any>} */
const click = (selector) => page.inPage(`document.querySelector(${JSON.stringify(selector)}).click()`);
/** Type a name into the row. @param {string} value @returns {Promise<any>} */
const type = (value) => page.inPage(`${INPUT}.value = ${JSON.stringify(value)}`);
/** The names on the server. @returns {Promise<string>} */
const kinds = async () => (await call('GET', 'own_kinds')).map((k) => k.name).join('|');
/** The stored list of the place. @param {number} id @returns {Promise<string>} */
const listOf = async (id) => (await call('GET', `locations/${id}`)).custom_kinds || '';
/** Set width and colour scheme. @param {number} width @param {string} theme @returns {Promise<void>} */
async function screen(width, theme) {
  await screenSize(edge, width, width < 700 ? 800 : 900);
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
}
/** Window of the place „Box“ with the answers of confirm remembered. @param {number} id */
async function placeWindow(id) {
  ok(await page.open('#settings?g=stock&f=loc-list', `${APP_STARTED} && !!document.querySelector('[data-ren="${id}"]')`), 'Lagerorte offen');
  await page.inPage(`document.querySelectorAll('details').forEach((d) => { d.open = true; }); window.confirm = (m) => { window.asked = m; return true; }`);
  await click(`[data-ren="${id}"]`);
  ok(await page.waitFor(`!!document.querySelector('#modal #own-kind-box')`), 'Fenster des Orts');
}

/** „+ Eigene Art …“: Enter creates and ticks, the window stays; a second name the same is refused. @param {number} id */
async function create(id) {
  await placeWindow(id);
  ok(await page.inPage(`!document.querySelector('.own-kind') && document.querySelector('#own-kind-row').hidden`), 'noch keine eigene Art, Zeile zu');
  await click('#own-kind-box [data-kind-edit="0"]');
  await type('Reste');
  await page.inPage(`${INPUT}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  ok(await page.waitFor(`document.querySelectorAll('.own-kind').length === 1`), 'Haken erscheint');
  ok(await page.inPage(`document.querySelector('#modal').open && ${TICKS} === 'Reste:true'`), `neu und angehakt, Fenster offen: ${await page.inPage(TICKS)}`);
  await click('#own-kind-box [data-kind-edit="0"]');
  await type('RESTE');
  await click('#own-kind-save');
  ok(await page.waitFor(`/gibt es schon/.test(document.querySelector('#own-kind-error').textContent)`), 'derselbe Name: Fehler in der Zeile');
  await click('#own-kind-cancel');
  await click('#modal form [type="submit"]');
  ok(await page.waitFor(CLOSED) && await listOf(id) === '1', `gespeichert: ${await listOf(id)}`);
}

/** The pencil: counts, rename keeps the tick, delete asks and removes. @param {number} id */
async function renameAndDelete(id) {
  await placeWindow(id);
  await click('[data-kind-edit="1"]');
  ok(await page.waitFor(`document.querySelector('#own-kind-count').textContent === 'Angehakt bei 1 Lagerort, gewählt bei 1 Rolle.'`),
    `Zahl der Orte und Rollen: ${await page.inPage(`document.querySelector('#own-kind-count').textContent`)}`);
  await type('Für Freunde <b>x</b>');
  await click('#own-kind-save');
  ok(await page.waitFor(`/Freunde/.test(document.querySelector('.own-kind')?.textContent || '')`), 'neuer Name steht am Haken');
  ok(await page.inPage(`!document.querySelector('.own-kind b') && ${TICKS}.endsWith(':true')`), 'Name bleibt Text, Haken bleibt');
  for (const [width, theme] of [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    await screen(width, theme);
    await click('[data-kind-edit="1"]');
    await page.inPage(`document.querySelector('#own-kind-box').scrollIntoView({ block: 'center' })`);
    await page.check(`${width} px ${theme}`, 'Fenster des Orts', width);
    await shot(`own-kinds-place-${width}-${theme}`);
  }
  await screen(1280, 'light');
  await click('#own-kind-delete');
  ok(await page.waitFor(`!document.querySelector('.own-kind')`), 'Haken weg');
  ok(await page.inPage(`/Angehakt bei 1 Lagerort, gewählt bei 1 Rolle/.test(window.asked)`), 'vorher gefragt, mit Zahlen');
  ok(await kinds() === '' && await listOf(id) === '', 'Server: Art gelöscht, Ort ohne Haken');
  await click('#modal [data-close]');
}

/** Stock: without a kind no field, filter or button; with one: spool window, filter, bulk change. */
async function stock() {
  ok(await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#add-single')`), 'Lager');
  await click('#add-single');
  ok(await page.inPage(`!document.querySelector('#f-kind') && !document.querySelector('#modal [name="custom_kind"]')`), 'ohne eigene Art weder Filter noch Feld');
  await click('#modal [data-close]');
  const kind = await call('POST', 'own_kinds', { name: 'Reserve' });
  await page.inPage('location.reload()').catch(() => { /* the reload ends the running script */ });
  ok(await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#f-kind')`), 'Filter da');
  await click('#add-single');
  ok(await page.inPage(`[...document.querySelector('#modal [name="custom_kind"]').options].map((o) => o.textContent).join() === 'keine Art,Reserve'`), 'Feld beim Anlegen');
  await click('#modal [data-close]');
  await bulk(kind);
  await filter(kind);
  await backFromAms(kind);
}

/** The dialog „Wohin kommt die Rolle?“ of the AMS suggests the place of the spool's kind. @param {{ id: number }} kind */
async function backFromAms(kind) {
  await call('POST', 'locations', { name: 'Reservefach', custom_kinds: String(kind.id) });
  await page.inPage('location.reload()').catch(() => { /* as above */ });
  const loaded = `state.locations.some((l) => l.name === 'Reservefach') && state.spools.some((s) => s.custom_kind === ${kind.id})`;
  ok(await page.open('#stock', `${APP_STARTED} && ${loaded}`), 'neues Fach geladen');
  const html = await page.inPage(`amsAskOldHtml(state.spools.find((s) => s.custom_kind === ${kind.id}), false, false)`);
  ok(/data-[a-z-]+="Reservefach"/.test(html), 'Rolle mit der Art: ihr Fach steht im Vorschlag');
}

/** Bulk change: both spools get the kind. @param {{ id: number }} kind */
async function bulk(kind) {
  await click('#b-sel');
  await click('#sel-bar [data-sa="all"]');
  for (const [width, theme] of [[375, 'dark'], [1280, 'light']]) {
    await screen(width, theme);
    await page.check(`${width} px ${theme}`, 'Auswahlleiste', width);
    await shot(`own-kinds-bulk-${width}-${theme}`);
  }
  await click('#sel-bar [data-sa="kind"]');
  await page.inPage(`document.querySelector('#modal [name="kind"]').value = '${kind.id}'; document.querySelector('#modal form').requestSubmit()`);
  ok(await page.waitFor(CLOSED), 'Mehrfach-Änderung gespeichert');
  ok(await page.waitFor(`state.spools.every((s) => s.custom_kind === ${kind.id})`), 'beide Rollen haben die Art');
}

/** Filter: only spools of the kind, and „alle Filter löschen“ takes it back. @param {{ id: number }} kind */
async function filter(kind) {
  const [first] = await call('GET', 'spools');
  await call('PUT', `spools/${first.id}`, { custom_kind: '' });
  await page.inPage('location.reload()').catch(() => { /* as above */ });
  ok(await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#f-kind')`), 'Lager neu');
  await page.inPage(`(() => { const s = document.querySelector('#f-kind'); s.value = '${kind.id}'; s.dispatchEvent(new Event('change')); })()`);
  ok(await page.waitFor(`listFilteredSpools('').length === 1 && document.querySelectorAll('#stock-list [data-lpcard]').length < 2`), 'Filter zeigt eine Rolle');
  // the buttons of the filter row are drawn with the page, as for the other filters
  await page.inPage('renderStock()');
  ok(await page.waitFor(`!!document.querySelector('#f-reset') && document.querySelector('#f-kind').value === '${kind.id}'`), 'Filter bleibt, Löschknopf da');
  for (const [width, theme] of [[375, 'light'], [1280, 'dark']]) {
    await screen(width, theme);
    await page.check(`${width} px ${theme}`, 'Lager mit Filter', width);
    await shot(`own-kinds-filter-${width}-${theme}`);
  }
  await click('#f-reset');
  ok(await page.waitFor(`listFilteredSpools('').length === 2 && document.querySelector('#f-kind').value === ''`), 'alle Filter gelöscht');
}

/** All steps in one session. @param {any} helpers page helpers @param {any} connection Edge */
async function steps(helpers, connection) {
  [page, edge] = [helpers, connection];
  await setFeatures(call, { storage_rules: true, bulk_actions: true });
  const box = await call('POST', 'locations', { name: 'Box' });
  for (const maker of ['Erste', 'Zweite']) await call('POST', 'spools', { manufacturer: maker, material: 'PLA', location: 'Box' });
  await screen(1280, 'light');
  await create(box.id);
  const [first] = await call('GET', 'spools');
  await call('PUT', `spools/${first.id}`, { custom_kind: 1 });
  await renameAndDelete(box.id);
  await stock();
  await goodsReceipt();
}

/** Goods receipt: the kind of a line goes onto the booked spool. */
async function goodsReceipt() {
  const [kind] = await call('GET', 'own_kinds');
  ok(await page.open('#goods-receipt', `${APP_STARTED} && !!document.querySelector('#lines select[data-k="custom_kind"]')`), 'Wareneingang mit Feld');
  await page.inPage(`(() => { const set = (s, v, e) => { const el = document.querySelector('#lines ' + s); el.value = v; el.dispatchEvent(new Event(e, { bubbles: true })); };
    set('[data-k="manufacturer"]', 'Dritte', 'input'); set('[data-k="material"]', 'PETG', 'input'); set('[data-k="custom_kind"]', '${kind.id}', 'change'); })()`);
  ok(await page.waitFor(`document.querySelector('#lines [data-k="custom_kind"]').value === '${kind.id}'`), 'Wahl bleibt nach dem Neuzeichnen');
  for (const [width, theme] of [[375, 'light'], [375, 'dark'], [1280, 'light'], [1280, 'dark']]) {
    await screen(width, theme);
    await page.inPage(`document.querySelector('#lines [data-k="custom_kind"]').scrollIntoView({ block: 'center' })`);
    await page.check(`${width} px ${theme}`, 'Wareneingang mit eigener Art', width);
    await shot(`own-kinds-receipt-${width}-${theme}`);
  }
  await click('#book');
  ok(await page.waitFor(`goodsReceiptDraft.items.length === 1 && !goodsReceiptDraft.items[0].material`), 'booked');
  const made = (await call('GET', 'spools')).find((s) => s.manufacturer === 'Dritte');
  ok(made?.custom_kind === kind.id, `Rolle hat die Art: ${made?.custom_kind}`);
}

await edgeSession('edge-own-kinds-', S, call, steps);
