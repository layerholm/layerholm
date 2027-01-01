// The spool card in Edge: four numbers, the three frequent actions in sight on the phone, „Verbrauch abziehen“ starts in its field
// and books, the chart picks a booking by tap and by arrow keys and leads to its print, the period is remembered, the rarely
// used parts are folded on the phone and open on the PC, a spool without booking says so, 500 bookings stay quick.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
await setFeatures(call, { empty_forecast: true });
/** Date n days ago. @param {number} n @returns {string} */
const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('sv');
/** New spool. @param {string} color @param {object} [fields] @returns {Promise<any>} */
const spool = async (color, fields = {}) => (await call('POST', 'spools', { manufacturer: 'Testhaus', material: 'PETG', color, weight_g: 1000, price: 20,
  location: 'Regal A', ...fields }));
const main = await spool('Rot');
const prints = [];
for (const [ago, g] of [[100, 60], [50, 70], [20, 80], [2, 40]]) {
  prints.push(await call('POST', 'prints', { name: `Teil ${ago}`, date: day(ago), items: [{ spool_id: main.id, grams: g }] }));
}
const empty = await spool('Ohne Buchung');
const many = await spool('Viele', { weight_g: 5000 });
for (let n = 0; n < 500; n += 1) await call('POST', 'prints', { name: `Serie ${n}`, date: day(Math.floor((499 - n) / 5)), items: [{ spool_id: many.id, grams: 2 }] });

/** Open the card of a spool and wait for its chart. @param {any} page @param {number} id @returns {Promise<void>} */
async function openCard(page, id) {
  await page.open(`#spool?id=${id}`, "!!document.querySelector('#modal[open] #card-chart :is(svg, .hist-none)')");
  await page.settled();
}
/** Text of the first element. @param {any} page @param {string} selector @returns {Promise<string>} */
const text = (page, selector) => page.inPage(`document.querySelector('${selector}')?.textContent.replace(/\\s+/g, ' ').trim() || ''`);
/** Does the element lie on the screen without scrolling? @param {any} page @param {string} selector @returns {Promise<boolean>} */
const inSight = (page, selector) => page.inPage(`(() => { const r = document.querySelector('${selector}').getBoundingClientRect();
  return r.top >= 0 && r.bottom <= innerHeight; })()`);
/** Which folded parts are open. @param {any} page @returns {Promise<string>} */
const opened = (page) => page.inPage("[...document.querySelectorAll('#modal .card-sec')].map((d) => d.open ? 1 : 0).join('')");

/** Numbers, actions and folded parts at one width. @param {any} page @param {any} edge @param {number} width */
async function layout(page, edge, width) {
  await screenSize(edge, width, width < 700 ? 667 : 800);
  await openCard(page, main.id);
  await page.check(`${width} px`, 'Rollenkarte', width);
  const tiles = await page.inPage("[...document.querySelectorAll('#modal .card-kpis .stat')].map((e) => Math.round(e.getBoundingClientRect().top))");
  ok(tiles.length === 4 && new Set(tiles).size === (width < 700 ? 2 : 1), `${width}: four numbers, ${width < 700 ? '2 × 2' : 'one row'} (${tiles})`);
  const heads = await page.inPage(`[...document.querySelectorAll('#modal .card-kpis .stat')].map((e) => { const l = e.firstElementChild;
    return [Math.round(l.getBoundingClientRect().top - e.getBoundingClientRect().top), l.textContent.trim()]; })`);
  ok(new Set(heads.map((h) => h[0])).size === 1, `${width}: all labels start at the same height (${heads.map((h) => h[0])})`);
  const action = await text(page, '#modal [data-card=empty]');
  ok(heads.every((h) => h[1] !== action), `${width}: no number carries the name of a button (${action})`);
  ok((await text(page, '#card-used')) === '250 g' && /€/.test(await text(page, '#card-worth')), `${width}: used and residual value (${await text(page, '#card-used')})`);
  ok(/g$/.test(await text(page, '#card-week')) && !/zu wenig/.test(await text(page, '#card-eta')), `${width}: per week and empty (${await text(page, '#card-eta')})`);
  for (const act of ['rest', 'deduct', 'empty', 'place']) ok(await inSight(page, `#modal [data-card=${act}]`), `${width}: „${act}“ without scrolling`);
  ok(await opened(page) === (width < 700 ? '0000' : '1100'), `${width}: folded parts (${await opened(page)})`);
  await page.shot(`spool-card-${width}`);
}

/** „Verbrauch abziehen“ opens the weight window in the consumption field and books the grams. @param {any} page @param {any} edge */
async function subtract(page, edge) {
  await screenSize(edge, 375, 667);
  const s = await spool('Abziehen');
  await openCard(page, s.id);
  await page.inPage("document.querySelector('#modal [data-card=deduct]').click()");
  ok(await page.waitFor("document.activeElement?.name === 'used'"), 'the window starts in „Verbrauch abziehen“');
  await page.inPage(`document.activeElement.value = '30'; document.querySelector('#modal button[type=submit]').click()`);
  ok(await page.waitFor(`state.spools.find((x) => x.id === ${s.id}).remaining_g === 970`), '30 g subtracted');
  await openCard(page, s.id);
  ok((await text(page, '#card-used')) === '30 g', `the card counts them (${await text(page, '#card-used')})`);
  await page.inPage("document.querySelector('#modal [data-card=rest]').click()");
  ok(await page.waitFor("!!document.querySelector('#modal input[name=gross]')"), '„Wiegen“ opens the weight window');
}

/** Tap, arrows and the way to the print; the period. @param {any} page @param {any} edge @param {number} width */
async function chart(page, edge, width) {
  await screenSize(edge, width, width < 700 ? 667 : 800);
  await openCard(page, main.id);
  const points = () => page.inPage("document.querySelectorAll('#card-chart .ch-dot:not(.hist-sel)').length");
  ok(await points() === 4 && await page.inPage("!!document.querySelector('#card-chart .hist-fc')"), `${width}: one point per booking and the dashed forecast`);
  await page.inPage(`(() => { const svg = document.querySelector('.hist-svg'), r = svg.getBoundingClientRect();
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * 0.02, clientY: r.top + r.height / 2 })); })()`);
  ok(/: 940 g \(−60 g\), Druck: Teil 100/.test(await text(page, '.hist-read')), `${width}: tap names date, grams and reason (${await text(page, '.hist-read')})`);
  await page.inPage("document.querySelector('.hist-svg').focus()");
  /** Press a key on the chart. @param {string} key @returns {Promise<any>} */
  const press = (key) => page.inPage(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`);
  await press('ArrowRight');
  ok(/Teil 50/.test(await text(page, '.hist-read')), `${width}: arrow walks to the next booking`);
  await press('End');
  ok(/Teil 2\b/.test(await text(page, '.hist-read')) && /Teil 2\b/.test(await page.inPage("document.querySelector('.hist-svg').getAttribute('aria-valuetext')")),
    `${width}: End: newest, also read aloud`);
  ok(/Restgewicht über die Zeit, 4 Buchungen/.test(await page.inPage("document.querySelector('.hist-svg').getAttribute('aria-label')")), `${width}: the chart says what it shows`);
  await periodAndPrint(page, width, press, points);
}

/**
 * The period is remembered, and Enter on a booking leads to its print.
 * @param {any} page
 * @param {number} width
 * @param {(key: string) => Promise<any>} press
 * @param {() => Promise<number>} points
 */
async function periodAndPrint(page, width, press, points) {
  await page.inPage("document.querySelector('[data-hist=\"30\"]').click()");
  ok(await points() === 2 && await page.inPage("document.activeElement.dataset.hist === '30'"), `${width}: 30 days show two bookings (${await points()})`);
  await openCard(page, main.id);
  ok(await points() === 2 && await page.inPage("document.querySelector('[data-hist=\"30\"]').classList.contains('on')"), `${width}: the period is remembered`);
  await page.inPage("document.querySelector('[data-hist=\"0\"]').click(); document.querySelector('.hist-svg').focus()");
  await press('End');
  await press('Enter');
  ok(await page.waitFor(`!document.querySelector('#modal[open] .hist-svg') && /Teil 2\\b/.test(document.querySelector('#modal[open]')?.textContent || '')`),
    `${width}: Enter leads to the print`);
}

/** A spool without booking, and one with 500. @param {any} page @param {any} edge */
async function edges(page, edge) {
  await screenSize(edge, 375, 667);
  await openCard(page, empty.id);
  ok(/Noch keine Buchung/.test(await text(page, '#card-chart')) && (await text(page, '#card-used')) === '0 g', 'no booking: said, nothing invented');
  ok((await text(page, '#card-week')) === 'noch zu wenig Daten' && (await text(page, '#card-eta')) === 'noch zu wenig Daten', 'too little data is said');
  await page.check('375 px', 'Rolle ohne Buchung', 375);
  await page.shot('spool-card-empty');
  await openCard(page, many.id);
  ok(await page.inPage("document.querySelectorAll('#card-chart .ch-dot').length") === 1, '500 bookings: a line, only the picked point');
  await page.inPage("document.querySelector('.hist-svg').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))");
  ok(/Serie 0\b/.test(await text(page, '.hist-read')), 'every one of the 500 can be picked');
  await page.check('375 px', 'Rolle mit 500 Buchungen', 375);
}

/** „Nur ansehen“: place as text, the chart and its periods stay, the writing buttons go. @param {any} page */
async function viewer(page) {
  await openCard(page, main.id);
  await page.inPage(`(me.role = 'view', document.querySelector('#modal').close(), cardShow(state.spools.find((s) => s.id === ${main.id})))`);
  ok(await page.waitFor("!!document.querySelector('#modal[open] #card-chart svg')"), 'viewer: card open');
  await page.settled();
  /** Is the button there to be seen? @param {string} selector @returns {Promise<boolean>} */
  const seen = (selector) => page.inPage(`!!document.querySelector('#modal ${selector}')?.checkVisibility()`);
  ok(/Regal A/.test(await text(page, '#modal .card-head')) && !await seen('[data-card=place]'), 'viewer: place as text');
  ok(await seen('[data-hist="30"]') && await seen('[data-card=usage]'), 'viewer: periods of the chart and the usage stay');
  ok(!await seen('[data-card=rest]') && !await seen('[data-card=deduct]') && !await seen('[data-card=empty]'), 'viewer: no writing button');
}

await edgeSession('edge-spool-card-', S, call, async (page, edge) => {
  for (const width of [375, 1280]) await layout(page, edge, width);
  await subtract(page, edge);
  for (const width of [375, 1280]) await chart(page, edge, width);
  await edges(page, edge);
  await viewer(page);
});
