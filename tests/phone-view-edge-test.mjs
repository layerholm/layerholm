// What a phone shows first (375 x 812): the tab row below the title is one swiped row, the first spool and the first print come without scrolling,
// filters and help are folded, the setup step fits, and the spool card offers place, weight and delete. A wide screen keeps its layout.
// Real app with sample data, headless Edge. Without Edge: skipped.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { APP_STARTED, edgeSession, ownerServer, requireEdge, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
await call('POST', 'demo/seed', { mixed: true });
await setFeatures(call, { library: true, queue: true, small_parts: true, accessories: true });

/** Screen sizes. */
const PHONE = [375, 812], DESK = [1280, 900];
/** Is this element on the screen and above the bar at the bottom? @param {string} selector @returns {string} */
const inSight = (selector) => `(() => { const e = document.querySelector('${selector}'), bar = document.querySelector('.tabbar').getBoundingClientRect();
  if (!e || !e.checkVisibility()) return false;
  const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= (bar.top > innerHeight / 2 ? bar.top : innerHeight); })()`;
/** The tab row: how many lines, does it scroll, is the chosen tab in it completely, the lowest button. */
const ROW = `(() => { const seg = document.querySelector('#subnav .seg'), box = seg.getBoundingClientRect(), tabs = [...seg.children];
  const on = seg.querySelector('.on').getBoundingClientRect();
  return { lines: new Set(tabs.map((b) => Math.round(b.getBoundingClientRect().top))).size, scrolls: seg.scrollWidth > seg.clientWidth + 4,
    seen: on.left >= box.left - 1 && on.right <= box.right + 1, low: Math.min(...tabs.map((b) => b.getBoundingClientRect().height)),
    fade: getComputedStyle(seg).maskImage !== 'none' }; })()`;
/** A key on the tab that has the focus. @param {string} key */
const press = (key) => `(document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true })),
  document.activeElement.dataset.sn)`;

/** One swiped row on the phone, keys walk along it; on a PC all tabs share one line. @param {any} page @param {any} edge */
async function tabRow(page, edge) {
  await screenSize(edge, ...PHONE);
  await page.open('#accessories', "!!document.querySelector('#accessories-list') && !!document.querySelector('#subnav .on')");
  await page.settled();
  const phone = await page.inPage(ROW);
  ok(phone.lines === 1 && phone.scrolls && phone.seen && phone.fade && phone.low >= 44, `phone: one swiped row, chosen tab in sight (${JSON.stringify(phone)})`);
  await page.inPage("document.querySelector('#subnav .on').focus()");
  ok(await page.inPage(press('ArrowLeft')) === 'empty-spools' && await page.inPage(press('Home')) === 'stock', 'arrow keys and Home walk along the tabs');
  await page.inPage('document.activeElement.click()');
  ok(await page.waitFor("location.hash === '#stock' && document.activeElement.dataset.sn === 'stock'"), 'after opening by key the focus stays on the row');
  await screenSize(edge, ...DESK);
  await page.open('#stock', "!!document.querySelector('#subnav .on')");
  const desk = await page.inPage(ROW);
  ok(desk.lines === 1 && !desk.scrolls, `PC: all tabs in one line (${JSON.stringify(desk)})`);
}

/** Stock page: first spool without scrolling, every number there, the filters behind one button. @param {any} page @param {any} edge */
async function stockFirst(page, edge) {
  await screenSize(edge, ...PHONE);
  await page.open('#stock', "!!document.querySelector('#stock-list .item, #stock-list .card')");
  await page.settled();
  ok(await page.inPage(inSight('#stock-list .card')), 'the first spool is on the first screen');
  await page.shot('phone-stock');
  const numbers = await page.inPage("[...document.querySelectorAll('.stats-row .stat b')].filter((e) => e.checkVisibility()).length");
  ok(numbers >= 3 && await page.inPage(inSight('#n-seal')), `numbers and hints stay (${numbers} numbers)`);
  ok(!await page.inPage("document.querySelector('#f-mat').checkVisibility()") && await page.inPage(inSight('#f-q')), 'filters folded, search stays');
  /** What the button tells a screen reader. */
  const expanded = () => page.inPage("document.querySelector('.filt-btn').getAttribute('aria-expanded')");
  ok(await expanded() === 'false', 'closed: the button says so to a screen reader');
  await page.inPage("document.querySelector('.filt-btn').click()");
  ok(await expanded() === 'true', 'open: the button says so to a screen reader');
  await page.inPage(`(() => { const s = document.querySelector('#f-mat'); s.value = s.options[1].value; s.dispatchEvent(new Event('change')); })()`);
  await page.inPage("document.querySelector('.filt-btn').click()");
  ok((await page.inPage("document.querySelector('.filt-btn.on').textContent")).trim() === 'Filter 1', 'closed: the button shows one set filter');
  ok(await expanded() === 'false', 'closed again: the button says so');
  await page.inPage("jumpExpand(document.querySelector('#f-mat'))");
  ok(await page.inPage("document.querySelector('#f-mat').checkVisibility()"), 'a jump to a folded filter opens the filters');
  await page.inPage("(Object.assign(stockUi, { mat: '' }), store.set('stockUi', stockUi))");
  await screenSize(edge, ...DESK);
  ok(await page.inPage("!document.querySelector('.filt-btn').checkVisibility() && document.querySelector('#f-mat').checkVisibility()"), 'PC: every filter, no button');
}

/** History: search and the first print in sight, the other filters folded and counted. @param {any} page @param {any} edge */
async function historyFirst(page, edge) {
  await screenSize(edge, ...PHONE);
  await page.open('#printer?t=history', "!!document.querySelector('#d-list .item')");
  await page.settled();
  ok(await page.inPage(inSight('#d-mat')) && await page.inPage(inSight('#d-list .item')), 'search and first print on the first screen');
  await page.shot('phone-history');
  ok(!await page.inPage("document.querySelector('#d-pj').checkVisibility()"), 'the other filters are folded');
  await page.inPage("document.querySelector('.filt-btn').click()");
  await page.inPage("document.querySelector('[data-df=bad]').click()");
  ok(await page.waitFor("document.querySelector('[data-df=bad].on') && document.querySelector('[data-df=bad]').checkVisibility()"), 'the filters stay open after a choice');
  await page.inPage("document.querySelector('.filt-btn').click()");
  ok((await page.inPage("document.querySelector('.filt-btn.on')?.textContent || ''")).trim() === 'Filter 1', 'closed: one set filter shows');
  await page.inPage("(Object.assign(printsUi, { f: 'all' }), printsSaveUi())");
}

/** Help below a list is folded and opens when somebody is led there. @param {any} page */
async function howto(page) {
  for (const [route, words] of [['#printer?t=queue', 'Kann los'], ['#accessories', 'Stückpreis'], ['#library', 'Die Dateien liegen'], ['#small-parts', 'Mindestmenge kommt']]) {
    await page.open(route, "!!document.querySelector('#view details.howto')");
    ok(await page.inPage(`!document.querySelector('.howto').open && document.querySelector('.howto p').textContent.includes('${words}')`), `${route}: help folded`);
  }
  await page.inPage("jumpShow(document.querySelector('.howto p'))");
  ok(await page.inPage("document.querySelector('.howto').open"), 'a jump into the help opens it');
}

/** A long folder path shows its end, left aligned, and all of it when opened. @param {any} page */
async function folderPath(page) {
  await page.open('#library', "!!document.querySelector('.lib-more')");
  const path = 'C:\\\\ProgramData\\\\Layerholm\\\\daten\\\\Bibliothek';
  await page.inPage(`document.querySelector('.lib-more > div').innerHTML = foldPathHtml('${path}'), document.querySelector('.lib-more').open = true`);
  ok(await page.inPage("document.querySelector('.path-fold summary').textContent === '…\\\\daten\\\\Bibliothek'"), 'short form shows the last two folders');
  ok(await page.inPage(`document.querySelector('.path-fold > code').textContent === '${path}'`), 'the whole path is there when opened');
  ok(await page.inPage("getComputedStyle(document.querySelector('.path-fold')).textAlign === 'left'"), 'left aligned in the centred drop area');
}

/** Wizard step 4 without scrolling, shop window without double brackets. @param {any} page @param {any} edge */
async function windows(page, edge) {
  await screenSize(edge, ...PHONE);
  await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#add-single')`);
  await page.inPage('authWizardStep(4)');
  await page.settled();
  const over = await page.inPage(`[...document.querySelectorAll('#modal, #modal *')].filter((e) => e.scrollHeight > e.clientHeight + 1
    && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight)`);
  ok(!over.length && await page.inPage(inSightWindow('#modal button[type=submit]')), `step 4 of the wizard fits (${over})`);
  await page.shot('phone-wizard-4');
  await page.open('#purchase', `${APP_STARTED} && !!document.querySelector('#view .btn')`);
  await page.inPage("entryEdit({ kind: 'spool' })");
  const names = await page.inPage("[...document.querySelectorAll('#modal .field-name')].map((e) => e.textContent).join('|')");
  ok(names.includes('Rollen im Set (Link 1)|') && !/\)\s*\(|\)\)/.test(names), `no double brackets (${names})`);
  ok(await page.inPage("document.querySelector('#modal [name=pack_qty] + small').textContent === '1 bedeutet: einzelne Rolle.'"), 'explanation below the field');
}
/** Inside the window on the screen. @param {string} selector @returns {string} */
const inSightWindow = (selector) => `document.querySelector('${selector}').getBoundingClientRect().bottom <= innerHeight`;

/** The spool card: place and weight at the top, delete asks first and is not there for „Nur ansehen“. @param {any} page @param {any} edge */
async function spoolCard(page, edge) {
  await screenSize(edge, ...PHONE);
  const spool = (await call('GET', 'spools')).find((s) => s.status === 'new' && !s.ams_unit_id);
  /** The spool as the server has it. */
  const stored = async () => (await call('GET', 'spools')).find((s) => s.id === spool.id);
  await page.open(`#spool?id=${spool.id}`, "!!document.querySelector('#modal [data-card=place]')");
  await page.settled();
  ok(await page.inPage(inSightWindow('#modal [data-card=place]')) && await page.inPage(inSightWindow('#modal [data-card=rest]')), 'place and weight without scrolling');
  await page.shot('phone-spool-card');
  await page.inPage("window.confirm = () => false; document.querySelector('#modal [data-card=delete]').click()");
  await page.settled();
  ok(await stored() && await page.inPage("!!document.querySelector('#modal[open] [data-card=delete]')"), 'no: the spool and its card stay');
  await page.inPage("document.querySelector('#modal [data-card=place]').click()");
  await page.waitFor("!!document.querySelector('#modal select[name=location]')");
  await page.inPage("(document.querySelector('#modal [name=location]').value = '', document.querySelector('#modal button[type=submit]').click())");
  ok(await page.waitFor("!document.querySelector('#modal[open]')") && !(await stored()).location, `the location is stored (${(await stored()).location})`);
  await page.open(`#spool?id=${spool.id}`, "!!document.querySelector('#modal [data-card=delete]')");
  await page.inPage("window.confirm = () => true; document.querySelector('#modal [data-card=delete]').click()");
  ok(await page.waitFor("!document.querySelector('#modal[open]')") && !await stored(), 'yes: the spool is in the trash');
  ok(!await page.inPage("(me.role = 'view', cardButtonsHtml(state.spools[0]).includes('data-card=\"delete\"'))"), '„Nur ansehen“: no delete');
}

/** Every part for itself: a part that breaks off does not hide the next one. */
await edgeSession('edge-phone-view-', S, call, async (page, edge) => {
  for (const part of [tabRow, stockFirst, historyFirst, howto, folderPath, windows, spoolCard]) {
    await part(page, edge).catch((err) => ok(false, `${part.name}: ${err.message}`));
  }
});
