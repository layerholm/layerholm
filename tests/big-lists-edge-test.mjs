// Large stock of data on a phone (audit bt13): the settings must not build the ~1200 emoji buttons before the section is open, and long lists
// (costs, print wishes, shopping list) show their first rows at once and add the rest in later tasks. The test counts the rows added per task,
// not seconds, so a slow machine does not change the result. Every row added later still reacts to a click, a redraw further down keeps the
// position. The model library draws 100 cards and adds more on request; search looks at all models. Counter-check: with the old drawing all
// rows arrive in one task, the emoji buttons exist after loading the settings and the library draws every card.
// Run: node tests/big-lists-edge-test.mjs
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { DB_NAME } from '../layerholm/lib/db/database-name.js';

requireEdge();
const ROWS = 400, FIRST_MOST = 40, PIECE_MOST = 200, MODELS = 250;
/** Rows of the expenses shown at first and with each tap (PAGES_PAGE_SIZE) */
const PORTION = 100;
const s = await startServer();
const call = client(s.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'Password-for-the-test-9' });
await setFeatures(call, { wishes: true, library: true });

/** Fill the lists directly in the database. @returns {void} */
function seed() {
  const db = new DatabaseSync(path.join(s.data, DB_NAME));
  const now = new Date().toISOString();
  db.exec('BEGIN');
  const expense = db.prepare('INSERT INTO expenses (date, category, description, price) VALUES (?, ?, ?, ?)');
  const wish = db.prepare('INSERT INTO wishes (user_name, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)');
  const item = db.prepare('INSERT INTO shopping (kind, description, qty, created_at) VALUES (?, ?, 1, ?)');
  for (let i = 1; i <= ROWS; i++) {
    expense.run('2026-03-01', 'Zubehör', `Expense ${i}`, 2.5);
    wish.run('Guest', `Wish ${i}`, i % 2 ? 'new' : 'done', now, now);
    item.run('other', `Part ${String(i).padStart(4, '0')}`, now);
  }
  const model = db.prepare("INSERT INTO models (name, file, kind) VALUES (?, ?, 'step')");
  for (let i = 1; i <= MODELS; i++) model.run(`Model ${String(i).padStart(4, '0')}`, `${i}.step`);
  db.exec('COMMIT');
  db.close();
}
seed();

/** Records the number of list rows added in each task (each row once, also when its parent is added in the same task). */
const COUNT_ROWS = `window.__pieces = []; new MutationObserver((records) => {
  const rows = new Set();
  for (const r of records) for (const el of r.addedNodes) if (el.nodeType === 1) {
    if (el.matches('.item')) rows.add(el);
    el.querySelectorAll('.item').forEach((x) => rows.add(x));
  }
  if (rows.size) window.__pieces.push(rows.size);
}).observe(document, { subtree: true, childList: true });`;

/** @typedef {ReturnType<typeof import('./edge-page.mjs').pageHelpers>} Page */

/**
 * Open a long list and wait until all rows are there.
 * @param {Page} page
 * @param {string} route
 * @param {string} rows selector of the rows
 * @param {number} count expected rows
 * @returns {Promise<number[]>} rows added per task
 */
async function openList(page, route, rows, count) {
  const ready = await page.open(route, `document.querySelectorAll('${rows}').length === ${count}`);
  ok(ready, `${route}: all ${count} rows arrive`);
  await page.settled();
  return page.inPage('window.__pieces.filter((n) => n > 1)');
}

/** The expenses come in portions: tap „Weitere Posten laden“ until all are there. @param {Page} page @returns {Promise<void>} */
async function openCosts(page) {
  await openList(page, '#costs', '#exp-list .item', PORTION);
  for (let shown = PORTION * 2; shown <= ROWS; shown += PORTION) {
    await page.inPage(`document.querySelector('#k-more').click()`);
    ok(await page.waitFor(`document.querySelectorAll('#exp-list .item').length === ${shown}`), `#costs: ${shown} rows after the next portion`);
  }
  ok(await page.inPage(`!document.querySelector('#k-more')`), '#costs: no button once all rows are shown');
}

/** Each long list: first rows at once, the rest in pieces. @param {Page} page @returns {Promise<void>} */
async function checkPieces(page) {
  for (const [route, rows, count] of [['#costs', '#exp-list .item', PORTION], ['#wishes', '#w-list .wish-card', ROWS], ['#purchase', '.shop-item', ROWS]]) {
    const pieces = await openList(page, route, rows, count);
    ok(pieces[0] <= (count === PORTION ? PORTION : FIRST_MOST), `${route}: the first task adds only the first rows (${pieces[0]})`);
    ok(Math.max(...pieces) <= PIECE_MOST, `${route}: no task adds more than ${PIECE_MOST} rows (${Math.max(...pieces)})`);
    ok(await page.inPage(`document.querySelectorAll('template[data-rows]').length === 0`), `${route}: no mark left over`);
    await page.check('375 px', route, 375);
  }

}

/** Every row added later reacts to a click. @param {Page} page @returns {Promise<void>} */
async function checkClicks(page) {
  await openCosts(page);
  await page.inPage(`[...document.querySelectorAll('#exp-list .item')].at(-1).click()`);
  ok(await page.waitFor(`document.querySelector('dialog[open] [name="description"]')`), '#costs: the last row opens its entry');
  await openList(page, '#wishes', '#w-list .wish-card', ROWS);
  const before = await page.inPage(`document.querySelectorAll('#w-open .wish-card').length`);
  await page.inPage(`window.confirm = () => true; [...document.querySelectorAll('#w-open [data-wdel]')].at(-1).click()`);
  ok(await page.waitFor(`document.querySelectorAll('#w-open .wish-card').length === ${before - 1}`), '#wishes: delete on the last card works');
  await openList(page, '#purchase', '.shop-item', ROWS);
  await page.inPage(`[...document.querySelectorAll('.shop-item [data-sedit]')].at(-1).click()`);
  ok(await page.waitFor(`document.querySelector('dialog[open] [name="description"]')?.value === 'Part 0400'`), '#purchase: edit on the last entry works');

}

/** Drawn again further down: the position stays, so the rows come in one go. @param {Page} page @returns {Promise<void>} */
async function checkRedraw(page) {
  await openList(page, '#purchase', '.shop-item', ROWS);
  await page.inPage(`window.scrollTo(0, document.documentElement.scrollHeight / 2); window.__y = window.scrollY; window.__pieces.length = 0; renderPurchase()`);
  ok(await page.waitFor(`window.__pieces.some((n) => n >= ${ROWS})`), '#purchase: a redraw further down draws everything at once');
  await page.settled();
  ok(await page.inPage(`Math.abs(window.scrollY - window.__y) < 100`), '#purchase: the scroll position stays');

  await openCosts(page);
  await page.inPage(`window.scrollTo(0, document.documentElement.scrollHeight / 2); window.__y = window.scrollY; renderCosts()`);
  await page.settled();
  ok(await page.inPage(`Math.abs(window.scrollY - window.__y) < 100`), '#costs: the scroll position stays on a redraw');

}

/** A redraw from the page itself (search field, print wishes reloaded) keeps the position too. @param {Page} page @returns {Promise<void>} */
async function checkRedrawFromPage(page) {
  await openCosts(page);
  await page.inPage(`window.scrollTo(0, document.documentElement.scrollHeight / 2); window.__y = window.scrollY;
    document.querySelector('#k-q').dispatchEvent(new Event('input'))`);
  await page.settled();
  ok(await page.inPage(`Math.abs(window.scrollY - window.__y) < 100`), '#costs: the scroll position stays after the search field');
  await openList(page, '#wishes', '#w-list .wish-card', ROWS - 1);
  await page.inPage(`window.scrollTo(0, document.documentElement.scrollHeight / 3); window.__y = window.scrollY; renderWishes()`);
  await page.settled();
  ok(await page.inPage(`Math.abs(window.scrollY - window.__y) < 100`), '#wishes: the scroll position stays on a redraw');

}

/** Model library: the cards come in pages, the search looks at all of them. @param {Page} page @returns {Promise<void>} */
async function checkLibrary(page) {
  const cards = `document.querySelectorAll('#lib-grid [data-lib]').length`;
  const button = `document.querySelector('#lib-loadmore')`;
  ok(await page.open('#library', `${cards} > 0`), '#library: opens');
  await page.settled();
  ok(await page.inPage(`${cards} === 100`), `#library: only the first 100 cards are drawn (${await page.inPage(cards)})`);
  await page.check('375 px', '#library', 375);
  ok(await page.inPage(`!${button}.hidden && ${button}.textContent.includes('100 von ${MODELS}')`), '#library: the button says how many are shown');
  await page.inPage(`${button}.click()`);
  ok(await page.waitFor(`${cards} === 200`), '#library: “load more” adds the next cards');
  await page.inPage(`${button}.click()`);
  ok(await page.waitFor(`${cards} === ${MODELS} && ${button}.hidden`), '#library: all cards, the button is gone');
  await page.inPage(`[...document.querySelectorAll('#lib-grid [data-lib]')].at(-1).click()`);
  ok(await page.waitFor(`document.querySelector('dialog[open]')`), '#library: a card added later opens its model');
  await page.inPage(`document.querySelector('dialog[open]').close()`);
  await page.inPage(`const q = document.querySelector('#lib-q'); q.value = 'Model 0001'; q.dispatchEvent(new Event('input'))`);
  ok(await page.waitFor(`${cards} === 1 && ${button}.hidden`), '#library: the search finds the oldest model, far behind the first page');
  await page.inPage(`const s = document.querySelector('#lib-q'); s.value = ''; s.dispatchEvent(new Event('input'))`);
  ok(await page.waitFor(`${cards} === 100`), '#library: a new search starts with the first page again');
}

/** Emoji picker: nothing before the section is open, all of it afterwards. @param {Page} page @returns {Promise<void>} */
async function checkEmojiGrid(page) {
  await page.open('#settings', `document.querySelector('#emo-grid')`);
  await page.settled();
  ok(await page.inPage(`document.querySelectorAll('[data-emo]').length === 0`), '#settings: no emoji buttons while the section is closed');
  ok(await page.inPage(`document.querySelector('#emo-grid').textContent.includes('🐱')`), '#settings: the search still finds the characters');
  await page.inPage(`const g = document.querySelector('.set-grp[data-grp="display"]'); g.open = true; g.querySelectorAll('details').forEach((d) => { d.open = true; })`);
  ok(await page.waitFor(`document.querySelectorAll('#emo-grid [data-emo]').length > 1000`), '#settings: opening the section fills the grid');
  await page.inPage(`document.querySelector('[data-emojump="3"]').click()`);
  ok(await page.waitFor(`document.querySelector('#emo-grid').scrollTop > 100`), '#settings: a category button scrolls the grid');
  await page.inPage(`document.querySelectorAll('#emo-grid [data-emo]')[50].click()`);
  ok(await page.waitFor(`document.querySelector('#emo-cur').textContent === document.querySelectorAll('#emo-grid [data-emo]')[50].dataset.emo
    && document.querySelectorAll('#emo-grid [data-emo].on').length === 1`), '#settings: choosing an emoji works');
  ok(await page.waitFor(`state.settings.ui.emoji === document.querySelector('#emo-cur').textContent`), '#settings: the choice is saved');
  await page.check('375 px', 'settings display', 375);
}

await edgeSession('edge-biglists-', s, call, async (page, edge) => {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: COUNT_ROWS });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  for (const check of [checkPieces, checkClicks, checkRedraw, checkRedrawFromPage, checkEmojiGrid, checkLibrary]) await check(page);
});
