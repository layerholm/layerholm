// Long names and narrow screens: names break between words, buttons keep their line, rows leave room for the text, dialog heads stay low,
// the side bar shows that it goes on. Real app, headless Edge at 375 and 1280 px, light and dark. EDGE_SHOTS=<folder> writes pictures. Without Edge: skipped.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { APP_STARTED, edgeSession, requireEdge, screenSize } from './edge-page.mjs';
import { eachScreen, overflowOn } from './edge-cdp.mjs';
import { PRODUCT, PRINTER, PROJECT, longNamesServer, cutWords } from './long-names-data.mjs';

requireEdge();
const { S, call, project } = await longNamesServer();

/** Open a route and wait until the element is there. @param {any} page @param {string} route @param {string} ready */
const open = async (page, route, ready) => {
  ok(await page.open(`#${route}`, `${APP_STARTED} && !!document.querySelector(${JSON.stringify(ready)})`), `${route} opens`);
  await page.settled();
};
/** Height in lines of an element's text; an icon in front of it is no line. @param {string} selector @returns {string} */
const lines = (selector) => `(() => { const e = document.querySelector(${JSON.stringify(selector)}), r = document.createRange(), tops = new Set();
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { if (!n.data.trim() || n.parentElement.closest('svg')) continue;
    r.selectNodeContents(n); for (const x of r.getClientRects()) tops.add(Math.round(x.top)); }
  return tops.size; })()`;

/** Finished parts: the long product name. @param {any} page @param {string} tag @param {number} width @param {string} file */
async function products(page, tag, width, file) {
  await open(page, 'products', '[data-prodid]');
  const cut = await page.inPage(cutWords('.prod-head b'));
  ok(!cut.length, `${tag}: product names break between words (${cut})`);
  const column = await page.inPage(`Math.round([...document.querySelectorAll('.prod-head .grow')].find((e) => e.textContent.includes('Ersatzteil')).offsetWidth)`);
  ok(column >= 200, `${tag}: the name has a column of its own width (${column}px)`);
  await page.shot(`long-products-${file}`);
}

/** In the page: printer chips whose dot is not left of the text, or that turned into an ellipse. @param {number} width @returns {string} */
const brokenChips = (width) => `[...document.querySelectorAll('.pr-pick .chip')].filter((c) => {
  const dot = c.querySelector('.pr-state').getBoundingClientRect(), box = c.getBoundingClientRect(), state = c.querySelector('small').getBoundingClientRect();
  const all = document.createRange(); all.selectNodeContents(c);
  const left = Math.min(...[...all.getClientRects()].filter((r) => r.width > 12).map((r) => r.left));
  return dot.right > left + 1 || dot.top > box.bottom - 8 || box.width > ${width} || state.right > box.right + 1
    || parseFloat(getComputedStyle(c).borderTopLeftRadius) > 24 && box.height > 60;
}).map((c) => c.textContent)`;
/** Printer choice: the dot stands left of name and state. @param {any} page @param {any} edge @param {string} tag @param {number} width @param {string} file */
async function printerPick(page, edge, tag, width, file) {
  for (const route of ['printer', 'ams']) for (const style of ['', 'contrast', 'compact', 'workshop']) {
    await open(page, route, '.pr-pick .chip.on');
    await page.inPage(style ? `(document.documentElement.dataset.style = '${style}', 1)` : '(delete document.documentElement.dataset.style, 1)');
    const bad = await page.inPage(brokenChips(width));
    ok(!bad.length, `${tag} ${route} ${style}: dot left of the name, no ellipse (${bad})`);
    ok(!(await overflowOn(edge, width)), `${tag} ${route} ${style}: no overflow`);
    if (route === 'printer') await page.shot(`long-printer-${style || 'default'}-${file}`);
  }
  await page.inPage('(delete document.documentElement.dataset.style, 1)');
}

/** Guest tabs: one row. @param {any} page @param {string} tag @param {string} file */
async function guestTabs(page, tag, file) {
  await open(page, 'stock', '#stock-list .card');
  await page.inPage(`(() => { const real = window.api; window.api = (m, p, b) => (p === 'gateway/status' ? Promise.resolve({ enabled: true, configured: true }) : real(m, p, b));
    state.settings.ui.features.guest_gateway_catalog = true; location.hash = '#guests'; return 1; })()`);
  await page.waitFor("!!document.querySelector('.guest-admin-tabs')");
  await page.settled();
  for (const style of ['', 'contrast', 'workshop']) {
    await page.inPage(style ? `(document.documentElement.dataset.style = '${style}', 1)` : '(delete document.documentElement.dataset.style, 1)');
    const tops = await page.inPage(`[...document.querySelectorAll('.guest-admin-tabs button')].map((b) => Math.round(b.getBoundingClientRect().top))`);
    const cut = await page.inPage(`[...document.querySelectorAll('.guest-admin-tabs button')]
      .filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent + ' ' + b.scrollWidth + '/' + b.clientWidth).join()`);
    ok(tops.length === 3 && new Set(tops).size === 1 && !cut, `${tag} ${style}: three tabs in one row, none cut (${tops}, ${cut})`);
  }
  await page.inPage('(delete document.documentElement.dataset.style, 1)');
  await page.shot(`long-guests-${file}`);
}

/** Record a print by hand: the button in the heading stays on one line. @param {any} page @param {string} tag @param {string} file */
async function printForm(page, tag, file) {
  await open(page, 'printer?t=record', '#pf-manual');
  await page.inPage("document.querySelector('#pf-manual').click()");
  await page.waitFor("!!document.querySelector('#pf-padd')");
  await page.settled();
  for (const id of ['#pf-padd', '#pf-add']) ok(await page.inPage(lines(id)) === 1, `${tag}: ${id} on one line`);
  const cut = await page.inPage(cutWords('.section-title'));
  ok(!cut.length && await page.inPage(lines('.section-title:has(#pf-padd) > span')) <= 2, `${tag}: the heading beside it is calm (${cut})`);
  await page.shot(`long-printform-${file}`);
}

/** Stock: an opened spool row leaves room for its text. @param {any} page @param {string} tag @param {number} width @param {string} file */
async function spoolRows(page, tag, width, file) {
  await open(page, 'stock', '#stock-list .group-head');
  await page.inPage("[...document.querySelectorAll('#stock-list .group-head[aria-expanded=false]')].slice(0, 3).forEach((b) => b.click()), 1");
  await page.waitFor("!!document.querySelector('.spool-open')");
  for (const style of ['', 'contrast', 'compact', 'workshop']) {
    await page.inPage(style ? `(document.documentElement.dataset.style = '${style}', 1)` : '(delete document.documentElement.dataset.style, 1)');
    const narrow = await page.inPage(`Math.min(...[...document.querySelectorAll('.spool-open')].map((e) => Math.round(e.offsetWidth)))`);
    ok(narrow >= (width < 700 ? 260 : 200), `${tag} ${style}: the spool text has room (${narrow}px)`);
    if (!style) await page.shot(`long-spools-${file}`);
  }
  await page.inPage('(delete document.documentElement.dataset.style, 1)');
}

/** Dialog heads: a gap before the close button, a long title takes two lines at most. @param {any} page @param {string} tag @param {string} file */
async function dialogHeads(page, tag, file) {
  await open(page, 'stock', '#add-single');
  await page.inPage('authWizardStep(1)');
  await page.settled();
  const gap = `(() => { const h = document.querySelector('#modal .m-head h2'), x = document.querySelector('#modal .m-head [data-close]') || h.nextElementSibling;
    const r = document.createRange(); r.selectNodeContents(h); return x.getBoundingClientRect().left - Math.max(...[...r.getClientRects()].map((c) => c.right)); })()`;
  ok(await page.inPage(gap) >= 10, `${tag}: wizard title keeps away from the close button (${await page.inPage(gap)})`);
  await page.shot(`long-wizard-${file}`);
  await open(page, `projects?id=${project}`, '[data-pj]');
  await page.inPage(`document.querySelector('[data-pj="${project}"]').click()`);
  await page.waitFor("!!document.querySelector('#modal[open] .m-head h2')");
  await page.settled();
  const head = await page.inPage(`(() => { const h = document.querySelector('#modal .m-head h2'); return { tall: h.offsetHeight / parseFloat(getComputedStyle(h).lineHeight),
    title: h.title, name: document.querySelector('#modal [name=name]')?.value }; })()`);
  ok(head.tall <= 2.3 && await page.inPage(gap) >= 10, `${tag}: project title two lines at most (${head.tall.toFixed(1)})`);
  ok(head.title.includes(PROJECT) && head.name === PROJECT, `${tag}: the whole name stays readable`);
  await page.shot(`long-project-${file}`);
}

/** Status: a long button goes below its row instead of squeezing the text. @param {any} page @param {string} tag @param {number} width */
async function statusRows(page, tag, width) {
  await open(page, 'status', '.st-row .grow');
  const button = '<button type="button" class="btn sm">Signaturen aktualisieren</button>';
  await page.inPage(`(document.querySelector('.st-row .grow').parentElement.insertAdjacentHTML('beforeend', '${button}'), 1)`);
  const room = await page.inPage("Math.round(document.querySelector('.st-row .grow').offsetWidth)");
  ok(room >= (width < 700 ? 170 : 300), `${tag}: status text beside a long button keeps its room (${room}px)`);
}

/** PC side bar: what is cut off at the lower edge fades out, the last entry is clear at the end. @param {any} page @param {any} edge */
async function sideBar(page, edge) {
  for (const style of ['', 'compact']) {
    await screenSize(edge, 1280, 900);
    await open(page, 'stock', '#side-more a');
    await page.inPage(style ? `(document.documentElement.dataset.style = '${style}', 1)` : '(delete document.documentElement.dataset.style, 1)');
    const box = await page.inPage(`(() => { const e = document.querySelector('#side-more'), s = getComputedStyle(e); e.scrollTop = e.scrollHeight;
      const last = [...e.querySelectorAll('a, button')].filter((a) => a.offsetParent).pop().getBoundingClientRect();
      return { scrolls: e.scrollHeight > e.clientHeight, mask: s.maskImage, fade: e.getBoundingClientRect().bottom - last.bottom }; })()`);
    ok(box.scrolls && box.mask.includes('gradient') && box.fade >= 24, `${style} side bar: fades at the edge, the end stays clear (${JSON.stringify(box)})`);
    await page.inPage("(document.querySelector('#side-more').scrollTop = 0, 1)");
    await page.shot(`long-sidebar-${style || 'default'}`);
  }
}

await edgeSession('edge-long-names-', S, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width, dark }) => {
    const file = `${width}-${dark ? 'dark' : 'light'}`;
    await products(page, tag, width, file);
    await printerPick(page, edge, tag, width, file);
    await guestTabs(page, tag, file);
    await printForm(page, tag, file);
    await spoolRows(page, tag, width, file);
    await dialogHeads(page, tag, file);
    await statusRows(page, tag, width);
  });
  await sideBar(page, edge);
});
