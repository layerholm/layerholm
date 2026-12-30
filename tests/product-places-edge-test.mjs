// Storage locations of finished products in the browser: kinds in the window of a place, filter and „Zählen“ in the list, „Umlagern“ and the
// place of a booking and of a print, both widths in light and dark. LAYERHOLM_SHOTS=<folder> writes a picture of every screen.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, setFeatures, waitUntil } from './helpers.mjs';
import { edgeStop, edgeCookie, edgeOpen, edgeShot, edgeClean, eachScreen, settled, ERROR_CATCHER } from './edge-cdp.mjs';
import { pageStart, open } from './product-edge-page.mjs';

const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const { S, api, start, edge, run, click, until, save } = await pageStart('edge-places-');
/** Set a field of the window and fire "change". @param {string} name @param {unknown} value */
const fill = (name, value) => run(`(() => { const e = document.querySelector('#modal [name="${name}"]'); e.value = ${JSON.stringify(String(value))};
  e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** Places of the only variant as "name:qty" and the rest. */
async function where() {
  const v = (await api('GET', 'products')).body.products[0].variants[0];
  return [...v.places.map((p) => `${p.name}:${p.qty}`), `-:${v.unplaced}`].join(' ');
}
/** One picture: the settings page is far too long, there only what is on screen. @param {string} file @param {boolean} onlyVisible */
async function shoot(file, onlyVisible) {
  if (!SHOTS || !onlyVisible) return edgeShot(edge, SHOTS, file);
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, `${file}.png`), png.data, 'base64');
}
/** Pictures and checks in all four screens. @param {string} name @param {string} [keep] selector to scroll to @param {boolean} [onlyVisible] */
async function screens(name, keep = '', onlyVisible = false) {
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `${tag}: ${name}`, width);
    if (keep) await run(`document.querySelector(${JSON.stringify(keep)}).scrollIntoView({ block: 'center' })`);
    await shoot(`${name}-${tag.replace(/ /g, '-')}`, onlyVisible);
  });
}
/** The list of the storage locations. */
async function openList() {
  await edgeOpen(edge, `${S.H}/#settings?g=stock&f=loc-list`, 'document.querySelector("#loc-list .item")');
  await run("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
}
/** Names of the rows. */
const rowNames = () => run("[...document.querySelectorAll('#loc-list .item:not(.loc-tools) .grow b')].map((b) => b.textContent.replace('› ', '')).join()");

/** „Umlagern“ and the place of a booking on the page of the finished parts. */
async function moveAndBook() {
  await edgeOpen(edge, `${S.H}/#products`, 'document.querySelector("[data-prodmove]")');
  ok(await until('document.body.innerText.includes("Wo: Fertigregal 10 · ohne Ort 2")'), 'the page shows where the pieces lie');
  ok(await until('/Wert im Lager: 15,00\\s€/.test(document.querySelector("#prod-value").innerText)'), '10 pieces at 1.50: value 15.00');
  ok(await until('document.querySelector("#prod-value").innerText.includes("2 Stück haben unbekannte Kosten")'), 'two pieces without a price are named');
  await screens('page', '[data-prodid]');
  await click('[data-prodmove]');
  ok(await until(`${open} && document.querySelector('#modal [name=to_id]')`), '"Umlagern" opens the window');
  await screens('move');
  const kallax = await run("[...document.querySelectorAll('#modal [name=to_id] option')].find((o) => o.textContent === 'Kallax').value");
  await fill('to_id', kallax);
  await fill('qty', 3);
  await save();
  ok(await where() === 'Fertigregal:7 Kallax:3 -:2', `moved: ${await where()}`);
  await click('[data-prodbook]');
  await until(`${open} && document.querySelector('#modal [name=location_id]')`);
  await fill('kind', 'sold');
  await fill('qty', 2);
  await fill('location_id', kallax);
  await screens('book');
  await save();
  ok(await waitUntil(async () => (await where()) === 'Fertigregal:7 Kallax:1 -:2', 10000), `taken from Kallax: ${await where()}`);
}

/** Place of a new print in „Für den Vorrat“. */
async function printWithPlace() {
  await edgeOpen(edge, `${S.H}/#prints`, 'document.readyState === "complete" && typeof pfPrintForm === "function"');
  await settled(edge, 500);
  await run("window.confirm = () => true; pfPrintForm('manual', null)");
  ok(await until('document.querySelector("#pf-stock [data-proda=place]")'), 'new print: the place can be chosen');
  await run(`(() => { const s = document.querySelector('#pf-stock select'); s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true }));
    const p = document.querySelector('#pf-stock [data-proda=place]'); p.selectedIndex = [...p.options].findIndex((o) => o.textContent === 'Fertigregal');
    document.querySelector('#pf-stock [data-proda=qty]').value = '4'; document.querySelector('#pf-name').value = 'Dosen'; })()`);
  await click('[data-res="good"]');
  await screens('print', '#pf-stock');
  await click('#pf-save');
  ok(await waitUntil(async () => (await where()) === 'Fertigregal:11 Kallax:1 -:2', 15000), `print to the place: ${await where()}`);
}

/** Filter, numbers and „Zählen“ in the list. */
async function listAndCount() {
  await openList();
  ok(await until('document.querySelector("#loc-list").textContent.includes("11 Stück fertige Teile")'), 'the list names the pieces per place');
  await screens('list', '#loc-list', true);
  await click('[data-lkind="products"]');
  ok(await rowNames() === 'Fertigregal,Kallax', `filter finished parts: ${await rowNames()}`);
  await click('[data-lkind="filament"]');
  ok(await rowNames() === 'Kallax,Regal', `filter filament: ${await rowNames()}`);
  await click('[data-lkind=""]');
  ok(await rowNames() === 'Fertigregal,Kallax,Regal', `filter all: ${await rowNames()}`);
  await click('[data-lcount]');
  ok(await until(`${open} && document.querySelector('#modal [data-prodlcount]')`), '"Zählen" opens the list');
  await screens('count', '', true);
  await run("document.querySelector('#modal [data-prodlcount]').value = '9'");
  await save();
  ok(await waitUntil(async () => (await where()) === 'Fertigregal:9 Kallax:1 -:2', 10000), `counted: ${await where()}`);
}

/** The window of a place: the kinds, the fields that fit, the question when something lies there. @param {number} shelfId */
async function kinds(shelfId) {
  await openList();
  await click(`[data-ren="${shelfId}"]`);
  ok(await until(`${open} && document.querySelector('#loc-kind')`), 'window of the place');
  ok(await run("[...document.querySelectorAll('#loc-kind option')].map((o) => o.value).join() === '0,1,p,b'"), 'four kinds');
  const shown = "getComputedStyle(document.querySelector('#modal [name=capacity]').closest('label')).display !== 'none'";
  ok(await run(shown), 'filament: the maximum of rolls is shown');
  await fill('only_accessories', 'p');
  ok(!await run(shown), 'product store: the fields of rolls are hidden');
  ok(!await run("document.querySelector('#modal').innerText.includes('Trockenfach')"), 'and so is the example about rolls');
  await screens('place', '#loc-kind', true);
  /** The kind of the shelf as stored. */
  const stored = async () => (await api('GET', 'locations')).body.find((l) => l.id === shelfId).product_store;
  await run('window.confirm = (text) => { window.__asked = text; return false; }');
  await click('#modal button[type=submit]');
  ok(await until('(window.__asked || "").includes("1 Rolle")'), `the question names what lies there: ${await run('window.__asked')}`);
  ok(await stored() !== 1, 'declined: the kind stays');
  await run('window.confirm = () => true');
  await click('#modal button[type=submit]');
  ok(await waitUntil(async () => (await stored()) === 1, 10000), 'agreed: product store');
}

try {
  await api('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(api, { product_stock: true });
  const shelf = (await api('POST', 'locations', { name: 'Regal' })).body.id;
  const store = (await api('POST', 'locations', { name: 'Fertigregal', product_store: 1 })).body.id;
  await api('POST', 'locations', { name: 'Kallax', product_store: 2 });
  await api('POST', 'spools', { material: 'PLA', manufacturer: 'Probe', color: 'Rot', weight_g: 1000, location: 'Regal' });
  const product = (await api('POST', 'products', { name: 'Aufbewahrungsdose mit sehr langem Namen für das Regal' })).body.id;
  const variant = (await api('GET', 'products')).body.products[0].variants[0].id;
  await api('POST', `products/${product}/moves`, { variant_id: variant, kind: 'opening', qty: 10, location_id: store, unit_cost: 1.5 });
  await api('POST', `products/${product}/moves`, { variant_id: variant, kind: 'opening', qty: 2 });
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await edgeCookie(edge, api.jar.a.split('; ')[0], S.H);
  await moveAndBook();
  await printWithPlace();
  await listAndCount();
  await kinds(shelf);
} finally {
  await edgeStop(start);
  await S.stop();
}
