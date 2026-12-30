// F7: browser-side names in English (properties and variables in layerholm/public and gateway/public) in Edge (headless, DevTools protocol, 127.0.0.1 only)
// at 375 and 1280 px, light and dark, with all features on. Checks the pages whose local names changed (wishes, accessories, goods receipt
// with slot suggestion, settings lists, storage, guests, material advice) for content, browser errors and overflow against the set width;
// in the dark scheme additionally every hash route. With F7_SHOTS=<folder> the test writes one PNG per case there.
// Stored data stays readable: the accessories filter under its old keys is taken over once.
// Without Edge: reported as skipped.
// Usage: node tests/f7-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil, setFeatures, ok, skip } from './helpers.mjs';
import { allRoutes, EDGE, edgeBegin, edgeCookie, edgeStop, eachScreen, ERROR_CATCHER, overflowOn, settled } from './edge-cdp.mjs';
import { guestInvite } from './gateway-helpers.mjs';
import { setupConnected, startWithApp } from './gateway-helpers.mjs';
import { OLD_ACCESSORY_FILTER, OLD_ACCESSORY_KEYS } from './legacy/german-data.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const SHOTS = process.env.F7_SHOTS || '';
/** Check only these areas (comma, only for finding errors); empty = all. */
const ONLY = (process.env.F7_ONLY || '').split(',').filter(Boolean);
/** Should this area run? @param {string} part Area @returns {boolean} */
const runs = (part) => !ONLY.length || ONLY.includes(part);
const h = await startWithApp('lh-f7edge-');
const { call } = h;
let edge, start;
/** Run JavaScript in the open page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Open a page and wait until an expression holds. @param {string} url @param {string} ready @returns {Promise<boolean>} */
async function open(url, ready) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url });
  const probe = `(() => { try { return !!(${ready}); } catch { return false; } })()`;
  const stands = await waitUntil(() => inPage(probe), 30000, 200);
  await settled(edge);
  return stands;
}
/** Overflow against the set width. @param {number} width @returns {Promise<string>} */
const overflowWidth = (width) => overflowOn(edge, width);
/** Browser errors of this page. @returns {Promise<string[]>} */
const pageErrors = async () => JSON.parse(await inPage('JSON.stringify(window.__errors || ["catcher missing"])'));
/** Image of the whole page if F7_SHOTS is set. @param {string} name @returns {Promise<void>} */
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await edge.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}
/**
 * Check a page: without browser errors, without overflow, without "undefined".
 * @param {string} tag Width and scheme
 * @param {string} what Page
 * @param {number} width set width
 * @returns {Promise<string>} Text of the page
 */
async function check(tag, what, width) {
  const errs = await pageErrors(), over = await overflowWidth(width), text = await inPage('document.body.innerText');
  ok(!errs.length, `${tag}: ${what}: keine Fehler im Browser${errs.length ? ' (' + errs.slice(0, 2).join(' | ').slice(0, 300) + ')' : ''}`);
  ok(!over, `${tag}: ${what}: kein Überlauf gegen ${width} px${over ? ' (' + over + ')' : ''}`);
  ok(!/undefined|NaN|\[object/.test(text), `${tag}: ${what}: kein „undefined“, „NaN“ oder „[object“ im Text`);
  return text;
}
/** Accessories: filter from storage under old and new keys. @param {string} tag @param {number} width @returns {Promise<void>} */
async function accessoriesPage(tag, width) {
  const variants = [['alte Schlüssel', OLD_ACCESSORY_FILTER],
    ['neue Schlüssel place/all', { q: '', cat: '', place: 'Schublade', all: true }]];
  for (const [label, stored] of variants) {
    await open(`${h.app.H}/#accessories`, "document.querySelector('#accessories-q')");
    await inPage(`localStorage.setItem('accessoriesUi', ${JSON.stringify(JSON.stringify(stored))})`);
    ok(await open(`${h.app.H}/#accessories`, "document.querySelector('#accessories-location')&&document.querySelector('#accessories-all')"), `${tag}: Zubehör (${label}): steht`);
    ok(await inPage("document.querySelector('#accessories-all').checked === true"), `${tag}: Zubehör (${label}): „auch aufgebrauchte“ ist angehakt`);
    ok(await inPage("document.querySelector('#accessories-location').value === 'Schublade'"), `${tag}: Zubehör (${label}): Lagerort „Schublade“ ist gewählt`);
    await inPage("(() => { const b = document.querySelector('#accessories-all'); b.checked = false; b.dispatchEvent(new Event('change', { bubbles: true })); })()");
    const saved = JSON.parse(await inPage("localStorage.getItem('accessoriesUi')"));
    ok(saved.all === false && saved.place === 'Schublade' && OLD_ACCESSORY_KEYS.every((key) => !(key in saved)),
      `${tag}: Zubehör (${label}): gespeichert wird mit den neuen Schlüsseln (${JSON.stringify(saved)})`);
  }
  await check(tag, 'Zubehör', width);
  await shot(`zubehoer-${tag.replace(/ /g, '-')}`);
  await inPage("localStorage.removeItem('accessoriesUi')");
}
/** Goods receipt with five rolls into a slot for four: warning and "Passender Platz". @param {string} tag @param {number} width @returns {Promise<void>} */
async function receiptPage(tag, width) {
  ok(await open(`${h.app.H}/#goods-receipt`, "document.querySelector('#book')"), `${tag}: Wareneingang: Seite steht`);
  await inPage(`(() => { const d = goodsReceiptDraft.items[0]; Object.assign(d, { material: 'PLA', manufacturer: 'Sunlu', color: 'Rot', qty: 5, location: 'Regal' });
    goodsReceiptSaveDraft(); renderGoodsReceipt(); })()`);
  await settled(edge);
  const text = await check(tag, 'Wareneingang', width);
  ok(/Passender Platz/.test(text) && /frei/.test(text), `${tag}: Wareneingang: Platzvorschlag mit freien Plätzen steht da`);
  ok(/nur noch Platz für 3, die Position hat 5 Rollen/.test(text) && /Auf freie Plätze verteilen/.test(text),
    `${tag}: Wareneingang: Warnung „5 Rollen, Platz für 3“ mit Knopf zum Verteilen`);
  await shot(`eingang-${tag.replace(/ /g, '-')}`);
  ok(await inPage("!!document.querySelector('[data-locdistribute]')"), `${tag}: Wareneingang: Knopf zum Verteilen trägt data-locdistribute`);
  await inPage("document.querySelector('[data-locdistribute]').click()");
  await settled(edge);
  ok(await inPage("goodsReceiptDraft.items.every((x) => x.location === 'Kiste')"), `${tag}: Wareneingang: Verteilen legt die Rollen in „Kiste“ (Platz für 5)`);
  await inPage("localStorage.removeItem('receiptDraft')");
}
/** Settings lists (scale, profiles, backups, deletion log of the gateway). @param {string} tag @param {number} width @returns {Promise<void>} */
async function settingsLists(tag, width) {
  const lists = [['scale', /Messungen der Waage/], ['profile', /Filamentprofile aus dem Slicer/], ['backup', /Sicherungen/],
    ['deletion-log', /Löschprotokoll des Gast-Zugangs/]];
  for (const [key, title] of lists) {
    ok(await open(`${h.app.H}/#settings-list?l=${key}`, "document.querySelector('#el-box')"), `${tag}: Liste ${key}: Seite steht`);
    const text = await check(tag, `Liste ${key}`, width);
    ok(title.test(text) && /Einstellungen|Zurück/.test(text), `${tag}: Liste ${key}: Titel und Weg zurück stehen da`);
  }
  await shot(`liste-sicherung-${tag.replace(/ /g, '-')}`);
}
/** Settings: stock (locations with accessories location) and storage (confirmation on deletion). @param {string} tag @param {number} width @returns {Promise<void>} */
async function settingsStock(tag, width) {
  ok(await open(`${h.app.H}/#settings?g=stock&f=loc-list`, "document.querySelector('#loc-list')"), `${tag}: Einstellungen Lager: Seite steht`);
  const text = await check(tag, 'Einstellungen Lager', width);
  ok(/Schublade/.test(text) && /Kleinteil/.test(text), `${tag}: Einstellungen Lager: Zubehör-Ort mit Zahl der Kleinteile steht da`);
  await shot(`einstellungen-lager-${tag.replace(/ /g, '-')}`);
  ok(await open(`${h.app.H}/#settings?g=storage`, "document.querySelector('.stor-kind')"), `${tag}: Speicher: Seite steht`);
  const confirmText = await inPage(`storageConfirm('Fotos', { n: 3, bytes: 2048, linked: [{ id: 'a.jpg', texts: ['Druck 4', 'Projekt X'] }] })`);
  ok(/3 Datei\(en\) aus „Fotos“/.test(confirmText) && /Achtung, 1 davon/.test(confirmText) && /a\.jpg: Druck 4; Projekt X/.test(confirmText),
    `${tag}: Speicher: Rückfrage nennt Verknüpfungen (${confirmText.slice(0, 60).replace(/\n/g, ' ')})`);
  const keys = await inPage("Object.keys(storageSelection(document.createElement('div'))).join(',')");
  ok(keys === 'all,check,chosen,bytes', `${tag}: Speicher: Auswahl liefert all, check, chosen, bytes (${keys})`);
  await storageButtons(tag);
  await check(tag, 'Speicher', width);
}
/** Cleanup list: „Angezeigte wählen“ and „Keine“ are only active when a click would change something. @param {string} tag @returns {Promise<void>} */
async function storageButtons(tag) {
  const states = await inPage(`(() => { const out = [];
    for (const entries of [[{ id: 'kept', size: 1, mtime: 0, attached_to: [], protected: 'bleibt' }], [{ id: 'old', size: 1, mtime: 0, attached_to: [] }]]) {
      const list = document.createElement('div');
      list.innerHTML = '<input class="stor-age"><button class="stor-alle"></button><button class="stor-none"></button>'
        + entries.map((e) => storageRowHtml('backups', e)).join('') + '<span class="stor-total"></span><button class="stor-delete"></button>';
      storageListWire(list, 'backups', 'Sicherungen', entries, () => {});
      const read = () => ['.stor-alle', '.stor-none'].map((s) => (list.querySelector(s).disabled ? 0 : 1)).join('');
      out.push(read());
      list.querySelector('.stor-alle').click();
      out.push(read());
    }
    return out.join(' '); })()`);
  ok(states === '00 00 10 01', `${tag}: Speicher: ohne wählbare Datei sind beide Knöpfe aus, sonst nur der passende (${states})`);
}
/** Guests, invitation text and material advice. @param {string} tag @param {number} width @returns {Promise<void>} */
async function guestPages(tag, width) {
  ok(await open(`${h.app.H}/#guests`, "document.querySelector('#guest-admin-access')"), `${tag}: Gäste: Seite steht`);
  const invite = await inPage("inviteText({ name: 'Anna', url: 'https://g.example/e/abc', days: 7, login: 'https://g.example/guest' })");
  ok(/Der Link gilt 7 Tage und nur einmal/.test(invite) && /Später meldest du dich hier an: https:\/\/g\.example\/guest/.test(invite),
    `${tag}: Gäste: Einladungstext nennt Tage und Anmeldeadresse`);
  const noDays = await inPage("inviteText({ name: 'Anna', url: 'https://g.example/e/abc' })");
  ok(/Der Link gilt nur einmal/.test(noDays) && !/Später/.test(noDays), `${tag}: Gäste: ohne Tage und Anmeldeadresse keine Zusätze`);
  await check(tag, 'Gäste', width);
  await shot(`gaeste-${tag.replace(/ /g, '-')}`);
  ok(await open(`${h.app.H}/#guests?t=material`, "document.querySelector('[data-catalog-point]')"), `${tag}: Materialberatung: Punktefelder stehen da`);
  await inPage(`(() => { const f = document.querySelector('[data-catalog-point]'); f.value = '2'; f.dispatchEvent(new Event('input', { bubbles: true }));
    const x = document.querySelector('[data-catalog-exclude]'); if (x) { x.checked = true; x.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
  ok(await inPage('catalogState.data && catalogState.data.limits && catalogState.catalog !== null'), `${tag}: Materialberatung: Zustand trägt data und catalog`);
  await check(tag, 'Materialberatung', width);
  await shot(`material-${tag.replace(/ /g, '-')}`);
}
/** Wish list with the state wishPage. @param {string} tag @param {number} width @param {number} wishId @returns {Promise<void>} */
async function wishPageCheck(tag, width, wishId) {
  ok(await open(`${h.app.H}/#wishes`, `document.querySelector('#wish-card-${wishId}')`), `${tag}: Wünsche: Karte steht`);
  const state = await inPage('JSON.stringify(Object.keys(wishPage).sort())');
  const expected = ['errors', 'hint', 'items', 'listening', 'pending', 'readPending', 'running', 'timer'];
  ok(state === JSON.stringify(expected), `${tag}: Wünsche: Zustand der Seite mit englischen Namen (${state})`);
  const text = await check(tag, 'Wünsche', width);
  ok(/Blumenvase/.test(text), `${tag}: Wünsche: der Wunsch „Blumenvase“ steht da`);
  await shot(`wuensche-${tag.replace(/ /g, '-')}`);
}
/** Every hash route without errors and overflow. @param {string} tag @param {number} width @returns {Promise<void>} */
async function sweep(tag, width) {
  const bad = [];
  for (const r of ['', ...allRoutes()]) {
    await open(`${h.app.H}/${r ? '#' + r : ''}`, 'document.readyState === "complete"');
    const errs = await pageErrors(), over = await overflowWidth(width);
    if (errs.length || over) bad.push(`#${r || '(start)'}: ${[...errs.slice(0, 2), over && 'Überlauf ' + over].filter(Boolean).join(' | ').slice(0, 300)}`);
  }
  ok(bad.length === 0, `${tag}: alle Seiten ohne Fehler und Überlauf${bad.length ? '\n  ' + bad.join('\n  ') : ''}`);
}
try {
  await setupConnected(h, setFeatures);
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  const regal = (await call('POST', 'locations', { name: 'Regal', capacity: 4 })).body;
  await call('POST', 'locations', { name: 'Kiste', capacity: 10 });
  const drawer = await call('POST', 'locations', { name: 'Schublade', parent_id: regal.id, only_accessories: true });
  ok(drawer.status === 201, `Ausgangslage: Orte „Regal“ und „Schublade“ (${drawer.status})`);
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', color_hex: '#ff0000', weight_g: 1000, price: 20, location: 'Regal' });
  const acc = await call('POST', 'accessories', { description: 'Düsenreiniger', category: 'Zubehör', price: 6, date: '2026-12-01', pack_qty: 10, location: 'Schublade' });
  ok(acc.status === 201 || acc.status === 200, `Ausgangslage: ein Zubehör-Posten (${acc.status})`);
  const anna = await guestInvite(call, h.guest, 'Anna');
  await h.guest('POST', '/api/wishes', { title: 'Blumenvase', material: 'PETG', colors: [{ name: 'Grün', hex: '#00aa00' }], quantity: 2 }, anna.cookie);
  await h.waitUntil(async () => !!(await h.appWish('Blumenvase')));
  const wish = await h.appWish('Blumenvase');
  ok(!!wish, 'Ausgangslage: alle Funktionen an, ein Gast mit Wunsch');

  ({ start, edge } = await edgeBegin('edge-f7-'));
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, call.jar.a, h.app.H);
  await eachScreen(edge, async ({ tag, width, dark }) => {
    if (runs('wishes')) await wishPageCheck(tag, width, wish.id);
    if (runs('accessories')) await accessoriesPage(tag, width);
    if (runs('receipt')) await receiptPage(tag, width);
    if (runs('lists')) await settingsLists(tag, width);
    if (runs('stock')) await settingsStock(tag, width);
    if (runs('guests')) await guestPages(tag, width);
    if (dark && runs('sweep')) await sweep(tag, width);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
