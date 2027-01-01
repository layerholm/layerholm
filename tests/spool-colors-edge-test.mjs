// Filament with several colours in Edge: the form adds up to two further colours and removes them again, the saved roll shows them as a
// split dot in the stock list, on the roll card and as bands in the AMS picture, light and dark, at 375 and 1280 px.
// Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { mouseClick } from './edge-mouse.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await setFeatures(call, { color_search: true });
const unit = await call('POST', 'ams_units', { name: 'AMS Test', type: 'AMS 2 Pro', slots: 4 });
/** New roll in a slot. @param {object} fields @returns {Promise<any>} */
const spool = (fields) => call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PLA', weight_g: 1000, price: 20, ...fields });
const plain = await spool({ color: 'Weiß', color_hex: '#ffffff', status: 'opened', remaining_g: 800 });
/** Put a roll into a slot of the unit. @param {number} id @param {number} slot */
const load = (id, slot) => call('POST', 'ams/load', { unit_id: unit.id, slot, spool_id: id });
await load(plain.id, 2);

/** How many further colour rows the window shows, and whether the button is there. */
const ROWS = "[document.querySelectorAll('#modal [data-morerow]').length, document.querySelector('#modal [data-moreadd]').hidden].join()";
/** Type into a field like a user. @param {any} page @param {string} selector @param {string} value */
const type = (page, selector, value) => page.inPage(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(value)};
  for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, { bubbles: true })); })()`);

/** The window of a new roll with its first colour typed in. @param {any} page @param {any} edge */
async function newSpoolWindow(page, edge) {
  await screenSize(edge, 1280, 900);
  await page.open('#stock', "!!document.querySelector('#add-single')");
  await page.settled();
  await mouseClick(page, edge, '#add-single', 'Einzelne Rolle');
  await page.waitFor("!!document.querySelector('#modal[open] [name=material]')");
  for (const [name, value] of [['manufacturer', 'Testhaus'], ['material', 'PLA'], ['color', 'Blau-Rot-Gelb']]) await type(page, `#modal [name=${name}]`, value);
  await mouseClick(page, edge, '#form-more > summary', 'Mehr Angaben');
  await type(page, '#modal [name=color_hex]', '#1040c0');
}

/** Type a code into the further colour with this number. @param {any} page @param {number} at @param {string} code */
const moreCode = (page, at, code) => page.inPage(`(() => { const e = document.querySelectorAll('#modal [data-moretext]')[${at}]; e.value = '${code}';
  e.dispatchEvent(new Event('input', { bubbles: true })); })()`);

/** Add two further colours, remove one, add another, save. @param {any} page @param {any} edge */
async function add(page, edge) {
  await newSpoolWindow(page, edge);
  ok(await page.inPage(ROWS) === '0,false', 'a roll with one colour shows only the button');
  await mouseClick(page, edge, '#modal [data-moreadd]', 'Weitere Farbe');
  await mouseClick(page, edge, '#modal [data-moreadd]', 'Weitere Farbe');
  ok(await page.inPage(ROWS) === '2,true', `two rows at most, then the button goes (${await page.inPage(ROWS)})`);
  await moreCode(page, 0, '#d02020');
  await moreCode(page, 1, '#f0d000');
  await mouseClick(page, edge, '#modal [data-moredel]', 'Farbe entfernen');
  ok(await page.inPage(ROWS) === '1,false', 'one removed, the button is back');
  await mouseClick(page, edge, '#modal [data-moreadd]', 'Weitere Farbe');
  await moreCode(page, 1, '#20a040');
  await mouseClick(page, edge, '#modal button[type="submit"]', 'Speichern');
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'window closed');
  const made = (await call('GET', 'spools')).find((s) => s.color === 'Blau-Rot-Gelb');
  ok(made?.more_colors === '#f0d000,#20a040', `saved without the removed one (${made?.more_colors})`);
  await load(made.id, 1);
  return made.id;
}

/** Number of dots that are painted in fields. */
const SPLIT = "[...document.querySelectorAll('.dot, .card-sw, .sw')].filter((e) => e.checkVisibility() && getComputedStyle(e).backgroundImage.includes('conic-gradient')).length";

/** Where the roll shows: list, card, AMS, edit window. @param {any} page @param {any} edge @param {number} id @param {{ tag: string, width: number }} screen */
async function shown(page, edge, id, { tag, width }) {
  const file = tag.replace(/ /g, '-');
  await page.open('#stock', "!!document.querySelector('#stock-list .dot')");
  await page.settled();
  ok(await page.inPage(SPLIT) >= 1, `${tag}: split dot in the stock list (${await page.inPage(SPLIT)})`);
  await page.check(tag, 'Lager', width);
  await page.shot(`${file}-stock`);
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal[open] .card-kpis')");
  await page.settled();
  ok(await page.inPage(SPLIT) >= 1, `${tag}: split colour on the roll card`);
  await page.check(tag, 'Rollenkarte', width);
  await page.shot(`${file}-card`);
  await page.open('#ams', "!!document.querySelector('[data-av=static]')"); // without a live printer the slots are under „Liste“
  await page.inPage("document.querySelector('[data-av=static]').click()");
  ok(await page.waitFor("!!document.querySelector('.slot-svg')"), `${tag}: slots listed`);
  await page.settled();
  ok(await page.inPage("!!document.querySelector('.slot-svg linearGradient') && !!document.querySelector('.slot-svg circle[fill^=\"url(#slot\"]')"),
    `${tag}: bands in the AMS picture`);
  await page.check(tag, 'AMS', width);
  await page.shot(`${file}-ams`);
}

/** The edit window carries the colours; removing all stores one colour. @param {any} page @param {any} edge @param {number} id */
async function remove(page, edge, id) {
  await screenSize(edge, 375, 800);
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal[open] .card-kpis')");
  await page.settled();
  await page.inPage(`formEditRecord('spools', state.spools.find((s) => s.id === ${id}), () => {})`);
  await page.waitFor("!!document.querySelector('#modal[open] [data-moretext]')");
  await page.inPage("document.querySelector('#form-more')?.setAttribute('open', ''), document.querySelector('.more-colors').scrollIntoView({ block: 'center' })");
  ok(await page.inPage(ROWS) === '2,true', 'the edit window shows both further colours');
  await page.check('375 px', 'Bearbeiten', 375);
  await page.shot('375-edit');
  await mouseClick(page, edge, '#modal [data-moredel]', 'Farbe entfernen');
  await mouseClick(page, edge, '#modal [data-moredel]', 'Farbe entfernen');
  await mouseClick(page, edge, '#modal button[type="submit"]', 'Speichern');
  ok(await page.waitFor("!document.querySelector('#modal[open]')"), 'window closed');
  ok((await call('GET', 'spools')).find((s) => s.id === id).more_colors === null, 'one colour again');
}

/** A line of „Ware einbuchen“ offers the same fields and books them. @param {any} page @param {any} edge @param {number} width */
async function receipt(page, edge, width) {
  await screenSize(edge, width, 900);
  await page.open('#goods-receipt', "!!document.querySelector('#lines [data-moreadd]')");
  await page.settled();
  await mouseClick(page, edge, '#lines [data-moreadd]', 'Weitere Farbe in der Zeile');
  await moreCodeIn(page, '#lines', '#c04080');
  ok((await page.inPage("goodsReceiptDraft.items[0].more_colors")) === '#c04080', `${width}: the line keeps the further colour`);
  await page.check(`${width} px`, 'Ware einbuchen', width);
  await page.inPage("document.querySelector('#lines .more-colors').scrollIntoView({ block: 'center' })");
  await page.shot(`${width}-receipt`);
}

/** Type a code into the first further colour below an element. @param {any} page @param {string} below @param {string} code */
const moreCodeIn = (page, below, code) => type(page, `${below} [data-moretext]`, code);

/** The spools of the live pictures (printer and AMS) without a printer: drawn into the page, each with a gradient it can paint. @param {any} page */
async function drawings(page) {
  await page.open('#stock', "typeof lvSpoolGfx === 'function' && typeof drawingCfsSpool === 'function'");
  await page.inPage(`(() => { const two = '#1040c0,#f0d000,#20a040';
    document.body.innerHTML = '<svg id="draw" viewBox="0 0 420 120" width="840" height="240">' + gfxAmsSpool('t', 60, 60, 40, two, 80, false, 0)
      + lvSpoolGfx(170, 60, 40, two, 80, false, false) + gfxLiteSpoolFace({ x: 270, c: 60, r: 40 }, { t: {}, pct: 80, col: '#1040c0', paint: two })
      + drawingCfsSpool(370, 60, two) + '</svg>'; })()`);
  const painted = await page.inPage(`[...document.querySelectorAll('#draw [fill^="url(#"]')].filter((e) => /-sc-/.test(e.getAttribute('fill'))
    && document.getElementById(e.getAttribute('fill').slice(5, -1))).length`);
  ok(painted >= 4, `each drawing paints with its gradient (${painted})`);
  await page.shot('drawings');
}

await edgeSession('edge-spool-colors-', S, call, async (page, edge) => {
  const id = await add(page, edge);
  await eachScreen(edge, (screen) => shown(page, edge, id, screen));
  await remove(page, edge, id);
  await receipt(page, edge, 375);
  await receipt(page, edge, 1280);
  await drawings(page);
});
