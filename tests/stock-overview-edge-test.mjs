// The stock page at a glance: key figures (and none of the value for „Nur ansehen“, not from the server either), filter buttons that add up,
// „+n mehr“ with many materials, set filters taken away one by one, a filter remembered by an older version, the new orders, 300 spools.
import './offline.mjs';
import { ok, client } from './helpers.mjs';
import { APP_STARTED, edgeSession, ownerServer, requireEdge, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
const VIEWER_PASSWORD = 'Only-looking-7-times';
await call('POST', 'users', { name: 'looker', password: VIEWER_PASSWORD, role: 'view' });
await call('POST', 'users', { name: 'noprice', password: VIEWER_PASSWORD, role: 'view', areas: { prices: false } });

/** Spools through the CSV import: 50 materials, 8 places, every 9th without price, every 11th almost empty. @param {number} n */
async function seed(n) {
  const head = 'Hersteller;Material;Farbe;Rollengewicht g;Restgewicht g;Preis €;Kaufdatum;Lagerort;Status';
  const lines = Array.from({ length: n }, (_, i) => [`Maker ${i % 7}`, i < 200 ? 'PLA' : `Mat ${i % 49}`, `Color ${i % 13}`, 1000, i % 11 === 1 ? 60 : 500 + (i % 400),
    i % 9 === 2 ? '' : `${10 + (i % 20)},00`, `${String((i % 27) + 1).padStart(2, '0')}.0${(i % 9) + 1}.2026`, `Shelf ${i % 8}`, 'opened'].join(';'));
  const preview = (await call.plain('POST', 'import/file?name=s.csv&kind=spools', Buffer.from(`﻿${[head, ...lines].join('\r\n')}`), 'a', 'text/csv')).body;
  await call.plain('POST', 'import/run', { token: preview.token, mapping: preview.mapping, skipDuplicates: false });
}
await seed(300);
const spools = await call('GET', 'spools');
const rest = spools.filter((s) => s.status !== 'empty');
const value = Math.round(rest.reduce((sum, s) => sum + (s.price || 0) * s.remaining_g / 1000, 0));

/** The value goes where the price of a spool goes: „Nur ansehen“ sees it, an account without „Preise“ does not. */
async function server() {
  const sum = await call('GET', 'stock-summary');
  ok(Math.round(sum.value) === value && sum.unpriced === rest.filter((s) => !s.price).length, `value and unpriced from the server (${sum.value}, ${sum.unpriced})`);
  const viewer = client(S.H);
  await viewer.plain('POST', 'auth/login', { name: 'looker', password: VIEWER_PASSWORD });
  const seen = (await viewer.plain('GET', 'stock-summary')).body;
  ok(seen.value === sum.value && seen.low_ids.length === sum.low_ids.length, `„Nur ansehen“: the same value (${seen.value})`);
  await viewer.plain('POST', 'auth/login', { name: 'noprice', password: VIEWER_PASSWORD });
  const bare = (await viewer.plain('GET', 'stock-summary')).body;
  ok(!('value' in bare) && !('unpriced' in bare) && bare.low_ids.length === sum.low_ids.length, `without „Preise“: no amount (${Object.keys(bare)})`);
}

/** How many spools the list is narrowed to. @param {any} page */
const listed = (page) => page.inPage("listFilteredSpools('').length");
/** Click and wait until the page is quiet. @param {any} page @param {string} selector */
async function click(page, selector) {
  await page.inPage(`document.querySelector('${selector}').click()`);
  await page.settled();
}
/** Open the stock page with its figures. @param {any} page */
const openStock = (page) => page.open('#stock', `${APP_STARTED} && !!document.querySelector('.stock-kpi')`);

/** Figures and what a tap on them does. @param {any} page */
async function figures(page) {
  await openStock(page);
  const tiles = await page.inPage("[...document.querySelectorAll('.stock-kpi .stat b')].map((e) => e.textContent.replace(/\\s/g, ' '))");
  ok(tiles.length === 4 && tiles[0] === '300' && tiles[2].replace(/\D/g, '') === String(value), `four figures: ${tiles.join(' | ')}`);
  const low = rest.filter((s) => s.remaining_g <= 150).length;
  await click(page, '.stock-kpi [data-kpi=low]');
  ok(Number(tiles[3]) === low && await listed(page) === low, `„knapp oder leer“ lists exactly those (${tiles[3]}, ${low})`);
  await click(page, '.stock-kpi [data-kpi=low]');
  await click(page, '.stock-kpi-note [data-kpi=noprice]');
  ok(await listed(page) === rest.filter((s) => !s.price).length, 'the note leads to the spools without price');
  await click(page, '.stock-kpi [data-kpi=all]');
  ok(await listed(page) === 300, 'a tap on the count shows all again');
}

/** Buttons add up, „mehr“ opens the rest, a set filter goes away alone. @param {any} page */
async function buttons(page) {
  /** Spools of a material that are not empty. @param {string} m @returns {number} */
  const of = (m) => rest.filter((s) => s.material === m).length;
  await openStock(page);
  ok(await page.inPage("document.querySelectorAll('[data-sflt=mats]').length") === 6, 'six material buttons of many');
  await click(page, '[data-fmore=mats]');
  ok(await page.inPage("document.querySelectorAll('[data-sflt=mats]').length") === 50, '„mehr“ shows every material');
  ok(await page.inPage("document.activeElement.dataset.fmore") === 'mats', 'the focus stays on the switch');
  await click(page, '[data-sflt=mats][data-v="PLA"]');
  await click(page, '[data-sflt=mats][data-v="Mat 4"]');
  ok(await listed(page) === of('PLA') + of('Mat 4'), 'two materials add up');
  await click(page, '[data-sflt=locs][data-v="Shelf 1"]');
  ok(await listed(page) === rest.filter((s) => ['PLA', 'Mat 4'].includes(s.material) && s.location === 'Shelf 1').length, 'material and place together');
  await openStock(page);
  ok(await page.inPage("document.querySelectorAll('#f-active [data-fdel]').length") === 3, 'remembered and shown after a reload');
  await click(page, '#f-active [data-fdel=mats][data-v="PLA"]');
  ok(await listed(page) === rest.filter((s) => s.material === 'Mat 4' && s.location === 'Shelf 1').length, 'one filter taken away, the others stay');
  await click(page, '#f-reset');
  ok(await listed(page) === 300 && await page.inPage("!document.querySelector('#f-active').children.length"), 'all filters gone');
}

/** A filter stored by the version before is still the filter. @param {any} page */
async function remembered(page) {
  await page.inPage("localStorage.setItem('stockUi', JSON.stringify({ q: '', loc: 'Shelf 2', mat: 'PLA', status: 'opened', open: {} })), location.reload()");
  await openStock(page);
  ok(await listed(page) === rest.filter((s) => s.material === 'PLA' && s.location === 'Shelf 2').length, 'old stored filter still applies');
  await click(page, '#f-reset');
}

/** Choose an order; the spools of the line-up in the shown order. @param {any} page @param {string} order */
async function lineUp(page, order) {
  await page.inPage(`(() => { const s = document.querySelector('#f-sort'); s.value = '${order}'; s.dispatchEvent(new Event('change')); })()`);
  await page.settled();
  return page.inPage(`[...document.querySelectorAll('.stock-flat .spool-open')].map((e) => state.spools.find((s) => s.id === Number(e.dataset.id)))`);
}

/** The new orders, 100 at a time. @param {any} page */
async function orders(page) {
  await openStock(page);
  const byRest = await lineUp(page, 'rest');
  ok(byRest.length === 100 && byRest.every((s, i) => !i || byRest[i - 1].remaining_g <= s.remaining_g), 'little left first, 100 at a time');
  await click(page, '#stock-flat-more');
  ok(await page.inPage("document.querySelectorAll('.stock-flat .item').length") === 200, '100 more');
  const byDate = await lineUp(page, 'date');
  ok(byDate.every((s, i) => !i || byDate[i - 1].purchase_date <= s.purchase_date), 'oldest purchase first');
  const byPrice = await lineUp(page, 'price');
  ok(byPrice[0].price === 10 && byPrice.every((s, i) => !i || (byPrice[i - 1].price || Infinity) <= (s.price || Infinity)), 'price per kg, unknown last');
  const used = rest[5];
  await call('POST', 'prints', { name: 'Part', items: [{ spool_id: used.id, grams: 3 }] });
  await openStock(page);
  ok((await lineUp(page, 'used'))[0].id === used.id, 'last used first');
  await lineUp(page, '');
}

/** 300 spools: usable quickly, typing redraws without a stall. @param {any} page @param {any} edge */
async function speed(page, edge) {
  await screenSize(edge, 375, 812);
  const start = Date.now();
  await openStock(page);
  const ready = Date.now() - start;
  const typed = await page.inPage(`(() => { const f = document.querySelector('#f-q'); let worst = 0;
    for (const text of ['c', 'co', 'col', 'colo', 'color', 'color 1', '']) { const t = performance.now(); f.value = text; f.dispatchEvent(new Event('input'));
      document.body.offsetHeight; worst = Math.max(worst, performance.now() - t); } return Math.round(worst); })()`);
  console.log(`300 spools: ready after ${ready} ms, slowest keystroke ${typed} ms`);
  ok(ready < 5000 && typed < 200, `ready ${ready} ms, slowest keystroke ${typed} ms`);
  await page.check('375 px', 'stock with 300 spools', 375);
}

/** What a finger needs on the phone: the list starts high, the notes are one line, every target above it keeps 44 px. */
const HEAD = `(() => { const box = (e) => e.getBoundingClientRect(), one = (s) => box(document.querySelector(s));
  const hit = (e, dy) => { const r = box(e); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy) === e; };
  const targets = [...document.querySelectorAll('.stock-kpi button, .stock-add > .btn, .stock-kpi-note .linkbtn')];
  const small = targets.filter((e) => !hit(e, -21) || !hit(e, 21)).map((e) => e.textContent.trim().slice(0, 20));
  return { first: Math.round(one('#stock-list .group-head, #stock-list .item').top + scrollY), note: Math.round(one('.stock-kpi-note').height), small,
    rows: new Set([...document.querySelectorAll('.stock-add > .btn')].map((e) => Math.round(box(e).top))).size }; })()`;

/** 375 px: the first spool stands at least 100 px higher than with full tiles and „Werkzeuge“ on a line of its own (665 px then). */
async function height(page, edge) {
  await screenSize(edge, 375, 812);
  await openStock(page);
  await page.settled();
  const seen = await page.inPage(HEAD);
  ok(seen.first <= 575, `first spool at ${seen.first} px`);
  ok(seen.note < 45 && seen.rows === 1, `the note is one line (${seen.note} px), „Werkzeuge“ beside the two ways to add (${seen.rows} row)`);
  ok(!seen.small.length, `44 px to tap for each: ${seen.small.join(', ')}`);
  await page.shot('stock-head-375');
}

/** „Nur ansehen“ without „Preise“ in the page: no value, no price order, the filters work. @param {any} page @param {any} edge */
async function viewerPage(page, edge) {
  await screenSize(edge, 1280, 900);
  await page.inPage(`fetch('api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'noprice', password: '${VIEWER_PASSWORD}' }) }).then((r) => r.status)`);
  await openStock(page);
  ok(!/Restwert|ohne Preis ›/.test(await page.inPage("document.querySelector('#stock-head').innerText")), 'without „Preise“: no value, no note on prices');
  ok(!await page.inPage("!!document.querySelector('#f-sort option[value=price]')"), 'no order by price');
  await click(page, '[data-sflt=mats][data-v="PLA"]');
  ok(await listed(page) === rest.filter((s) => s.material === 'PLA').length, '„Nur ansehen“ can filter');
}

await edgeSession('edge-stock-overview-', S, call, async (page, edge) => {
  await server();
  for (const part of [figures, buttons, remembered, orders, speed, height, viewerPage]) {
    await part(page, edge).catch((err) => ok(false, `${part.name}: ${err.message}`));
  }
});
