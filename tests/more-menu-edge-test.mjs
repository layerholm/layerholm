// „Mehr“ and the left menu on a PC (public/more.js, icons.js, device.js): own line icons in every style, the start overview under „Heute“,
// the four fixed buttons at the end of the left menu, a header that stays on a wide screen only, hits while typing in the search, and a
// question of a printer that waits for the tour and the setup wizard. EDGE_SHOTS=<folder> writes pictures. Without Edge: SKIPPED.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { settled } from './edge-cdp.mjs';
import { APP_STARTED, edgeSession, screenShot, screenSize } from './edge-page.mjs';

const STYLES = ['layerholm', 'standard', 'glass', 'win', 'workshop', 'compact', 'contrast', 'paper', 'night', 'material', 'mac'];
const MORE_READY = `${APP_STARTED} && !!document.querySelector('#view .menu-grid')`;
/** Set style and light or dark the way the settings page does. @param {string} style @param {string} theme */
const look = (style, theme) => `displayUiPref.style = '${style}'; displayUiPref.theme = '${theme}'; displayApplyUiPref(); true`;
/** Choose the device view. @param {string} name */
const device = (name) => `deviceSet('${name}'); true`;

/** Every menu entry has its own drawing: no emoji, no sign, and the line takes its colour from the style (currentColor). */
const ICONS = `(() => { const spots = [...document.querySelectorAll('#view .mt-i, .tabbar .side-i')].filter((s) => s.checkVisibility());
  const bad = spots.filter((s) => { const svg = s.querySelector('svg.line-ic'); return !svg || s.textContent.trim() || getComputedStyle(svg).stroke !== getComputedStyle(svg).color
    || getComputedStyle(svg).fill !== 'none'
    || svg.getBoundingClientRect().width < 14; }).map((s) => s.parentElement.textContent.trim());
  return { count: spots.length, bad }; })()`;
/** Two different entries of „Mehr“ must not look the same. */
const TWINS = `(() => { const seen = new Map(), twins = [];
  for (const a of document.querySelectorAll('#view a.menu-tile')) { const d = a.querySelector('.mt-i').innerHTML;
    if (seen.has(d)) twins.push(seen.get(d) + ' = ' + a.getAttribute('href')); seen.set(d, a.getAttribute('href')); }
  return twins; })()`;

/** Every style, light and dark. @param {any} page @param {any} edge */
async function icons(page, edge) {
  await screenSize(edge, 1280, 800);
  await page.open('#more', MORE_READY);
  await page.inPage(device('pc'));
  await page.inPage("document.querySelectorAll('details.menu-rare, details.side-rare').forEach((d) => { d.open = true; }); true");
  for (const style of STYLES) {
    for (const theme of ['light', 'dark']) {
      await page.inPage(look(style, theme));
      await settled(edge);
      const at = await page.inPage(ICONS);
      ok(at.count > 30 && !at.bad.length, `${style} ${theme}: ${at.count} icons, all own drawings in the colour of the style ${at.bad.join()}`);
      await screenShot(edge, `pc-${style}-${theme}`);
      await page.shot(`pc-full-${style}-${theme}`);
    }
  }
  ok(!(await page.inPage(TWINS)).length, `no two tiles share a drawing: ${(await page.inPage(TWINS)).join()}`);
}

/** The group „Heute“ and the order of the left menu. @param {any} page @param {any} edge */
async function order(page, edge) {
  await screenSize(edge, 1280, 800);
  await page.open('#more', MORE_READY);
  await page.inPage(`${look('layerholm', 'light')}; ${device('pc')}`);
  const today = await page.inPage(`(() => { const t = [...document.querySelectorAll('#view .menu-group-title')].find((h) => h.textContent === 'Heute');
    return [...t.nextElementSibling.children].map((a) => a.getAttribute('href')).join(); })()`);
  ok(today === '#waiting,#glance', `„Heute“: ${today}`);
  const side = await page.inPage(`(() => { const links = [...document.querySelectorAll('.tabbar a, .tabbar .side-group')].filter((a) => a.checkVisibility());
    /** Where an entry stands. */
    const y = (s) => document.querySelector(s).getBoundingClientRect();
    const four = [...document.querySelectorAll('#side-top a')];
    return { first: links[1].textContent.trim(), four: four.map((a) => a.getAttribute('href')).join(), below: y('#side-top').top >= y('#side-more').bottom - 1,
      seen: four.every((a) => { const r = a.getBoundingClientRect();
        return r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a') === a; }),
      scrolled: document.querySelector('.tabbar').scrollTop }; })()`);
  ok(side.first === 'Lager', `the left menu starts with the stock: ${side.first}`);
  ok(side.four === '#settings,#status,#help,#report' && side.below, `the four buttons stand at the end: ${side.four}`);
  ok(side.seen && side.scrolled === 0, 'and are in view without scrolling, so is „Status & Updates“');
}

/** One style: the header after scrolling, and where the focus lands. @param {any} page @param {any} edge @param {string} name @param {string} style */
async function headerIn(page, edge, name, style) {
  await page.inPage(look(style, 'light'));
  await page.inPage('window.scrollTo(0, 500); true');
  const at = await page.inPage("Math.round(document.querySelector('.topbar').getBoundingClientRect().top)");
  ok(name === 'phone' ? at < -100 : at === 0, `${name} ${style}: header ${name === 'phone' ? 'scrolls away' : 'stays'} (top ${at})`);
  if (name === 'phone') return;
  // the keyboard going upwards must not leave the focused entry below the header
  await page.inPage('document.activeElement.blur(); window.scrollTo(0, document.body.scrollHeight); true');
  await page.inPage(`document.querySelector('#view a.menu-tile[href="#labels"]').focus(); true`);
  const clear = await page.inPage(`document.activeElement.getBoundingClientRect().top - document.querySelector('.topbar').getBoundingClientRect().bottom`);
  ok(clear >= 0, `${name} ${style}: focus lands below the header (${Math.round(clear)} px)`);
  if (style === 'layerholm' || style === 'glass') await screenShot(edge, `${name}-${style}-scrolled`);
}

/** The header on PC, tablet and phone in every style. @param {any} page @param {any} edge */
async function header(page, edge) {
  for (const [name, width, height] of [['pc', 1280, 700], ['tablet', 800, 900], ['phone', 375, 740]]) {
    await screenSize(edge, width, height);
    await page.open('#more', MORE_READY);
    await page.inPage(device(name));
    for (const style of STYLES) await headerIn(page, edge, name, style);
  }
}

/** Type into the search of „Mehr“. @param {string} q */
const type = (q) => `(() => { const i = document.querySelector('#more-q input'); i.focus(); i.value = ${JSON.stringify(q)};
  i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`;

/** Hits while typing. @param {any} page @param {any} edge */
async function search(page, edge) {
  for (const [name, width, height] of [['phone', 375, 740], ['pc', 1280, 800]]) {
    for (const theme of ['light', 'dark']) {
      await screenSize(edge, width, height);
      await page.open('#more', MORE_READY);
      await page.inPage(`${look('layerholm', theme)}; ${device(name)}`);
      await page.inPage(type('Papierkorb'));
      ok(await page.waitFor("/^\\d+ Treffer$/.test(document.querySelector('#more-count').textContent)"), `${name}: hits without pressing anything`);
      ok(await page.inPage(`!!document.querySelector('#more-hits a[href="#trash"]') && document.querySelector('#more-menu').hidden`),
        `${name}: the hits stand instead of the tiles`);
      ok(await page.inPage("document.activeElement.name === 'q' && location.hash === '#more'"), `${name}: the keyboard stays in the field`);
      ok(await page.inPage("document.querySelector('#more-count').getAttribute('role') === 'status'"), 'the number is read out');
      await page.check(`${name} ${theme}`, 'search', width);
      await screenShot(edge, `search-${name}-${theme}`);
      await page.inPage(type('qqqqzz'));
      ok(await page.waitFor("document.querySelector('#more-count').textContent === 'Keine Treffer'"), `${name}: says when there is nothing`);
      await page.inPage(type('P'));
      ok(await page.waitFor("!document.querySelector('#more-menu').hidden && !document.querySelector('#more-hits').children.length"),
        `${name}: one letter brings the tiles back`);
      await screenShot(edge, `more-${name}-${theme}`);
      await page.shot(`more-full-${name}-${theme}`);
    }
  }
}

/** A printer that reports a spool without a chip; every other request goes to the server. */
const QUESTION = `window.__api = window.__api || api; api = async (m, path, body) => (path === 'printer/ams-open' && m === 'GET'
  ? [{ key: 'k' + Math.random(), kind: 'new', type: 'PLA', name: 'PLA', color: '#ff0000', where: 'AMS 1 Fach 2', candidates: [] }] : window.__api(m, path, body)); true`;
const OPEN = "!!document.querySelector('#modal[open]') && /erkannt/.test(document.querySelector('#modal').textContent)";

/** A question of a printer waits. @param {any} page @param {any} edge */
async function question(page, edge) {
  await screenSize(edge, 375, 740);
  for (const [what, begin, end] of [['tour', 'tourStart()', 'tourEnd()'], ['setup wizard', "sessionStorage.setItem('setupWizard', '1')", 'authWizardForget()']]) {
    await page.open('#stock', `${APP_STARTED} && !!document.querySelector('#add-single')`);
    await page.inPage(QUESTION);
    await page.inPage(`${begin}; amsOpenCheck(() => {}).then(() => true)`);
    ok(!await page.inPage(OPEN), `the question does not come into the ${what}`);
    await page.inPage(`${end}; true`);
    ok(await page.waitFor(OPEN), `it comes after the ${what}`);
  }
}

const { app, call } = await freshEdgeApp();
await call('POST', 'demo/seed', { mixed: true });
await call('PUT', 'settings', { liability_confirmed: true });
await edgeSession('edge-more-', app, call, async (page, edge) => {
  await order(page, edge);
  await search(page, edge);
  await question(page, edge);
  await header(page, edge);
  await icons(page, edge);
});
