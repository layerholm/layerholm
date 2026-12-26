// The look of the app as art director run 13 judged it, measured in headless Edge (DevTools protocol, 127.0.0.1 only) with demo data and every
// feature on, at 375 and 1280 px, light and dark: the sweep of ui-scan.mjs over every page and the windows people open most, plus checks of
// single points (default style before sign-in, firmware version of the scale, calendar buttons, one button where there is one choice).
// Entry: lookRun(part). The scripts ui-measure-l13-pages1…3-edge-test.mjs take a third of the pages each, ui-measure-l13-windows-edge-test.mjs the rest;
// together they check everything once and can run side by side. Without Edge: skipped. UI_ROUTES=a,b limits the pages.
import fs from 'node:fs';
import path from 'node:path';
import { ok, setFeatures, TESTS } from './helpers.mjs';
import { startWithApp, setupConnected } from './gateway-helpers.mjs';
import { requireEdge, pageHelpers, waitInPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, ERROR_CATCHER } from './edge-cdp.mjs';
import { uiScan, TAP_MIN_PX } from './ui-scan.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

/** Switches that would lock the run out or only serve tests */
const FEATURES_OFF = /test|offline|lock|2fa/;
/** Pages that only forward to another page or need an id */
const NO_PAGE = ['lid', 'compartment', 'spool', 'queue', 'print-tools'];
const WIDTHS = [375, 1280];
const APP_READY = "typeof ROUTES === 'object' && document.querySelector('#view').children.length > 0";
/** How many scripts share the pages */
const PAGE_PARTS = 3;
/** @type {any} */ let h;
/** @type {any} */ let call;
/** @type {any} */ let app;
/** @type {any} */ let edge;
/** @type {any} */ let page;

/** @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge.evalInPage(code);
/** Emulate a screen of this width and color scheme. @param {number} width @param {boolean} [dark] @returns {Promise<void>} */
const screen = async (width, dark = false) => {
  const scheme = { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' };
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [scheme] });
};
/** @param {string} route @param {string} [ready] @returns {Promise<void>} */
async function show(route, ready = APP_READY) {
  ok(await page.open(route, ready), `page ${route} is ready`);
  await page.settled();
}

/** Every feature on, demo data, and a maintenance that is due (the chosen printer chip then carries a warning). */
async function prepare() {
  await setupConnected(h, setFeatures);
  const all = Object.fromEntries(FEATURES.filter((f) => !FEATURES_OFF.test(f.key)).map((f) => [f.key, true]));
  ok((await setFeatures(call, all)).status === 200, 'every feature is on');
  ok((await call('POST', 'demo/seed', {})).status === 200, 'demo data loaded');
  const printers = (await call('GET', 'printers')).body;
  for (const printer of (Array.isArray(printers) ? printers : printers.printers).slice(0, 2)) {
    const task = await call('POST', 'maintenance', { printer_id: printer.id, title: 'Düse prüfen', every_days: 1 });
    ok((await call('POST', `maintenance/${task.body.id}/done`, { date: '2026-01-05' })).status === 200, `maintenance of ${printer.name} is due`);
  }
}

/** All pages of the app plus the groups of the settings. @returns {Promise<string[]>} */
async function routeList() {
  await screen(375);
  await show('#stock');
  const routes = (await inPage('Object.keys(ROUTES)')).filter((r) => !NO_PAGE.includes(r));
  await show('#settings', "!!document.querySelector('.set-grp')");
  const groups = await inPage(`[...document.querySelectorAll('a[href^="#settings?g="]')].map((a) => a.getAttribute('href').slice(1))`);
  return [...routes, 'printer?t=queue', ...new Set(groups)];
}

/** One entry per finding, with the first place it showed up. @param {Map<string, string>} seen @param {string} tag @returns {Promise<void>} */
async function collect(seen, tag) {
  for (const found of await uiScan(edge)) {
    const key = found.replace(/"[^"]*"/, '');
    if (!seen.has(key)) seen.set(key, `${tag}: ${found}`);
  }
}
/** Scan what is on the screen in both color schemes. @param {Map<string, string>} seen @param {string} tag @returns {Promise<void>} */
async function bothSchemes(seen, tag) {
  for (const dark of [false, true]) {
    await screen(await inPage('innerWidth'), dark);
    await page.settled();
    await collect(seen, `${tag} ${dark ? 'dark' : 'light'}`);
  }
}
/** Sweep one share of the pages at both widths. @param {number} part 1 to PAGE_PARTS @returns {Promise<void>} */
async function sweepPages(part) {
  const all = process.env.UI_ROUTES ? process.env.UI_ROUTES.split(',') : await routeList();
  const routes = all.filter((_, i) => i % PAGE_PARTS === part - 1); // every page belongs to exactly one part
  const seen = new Map();
  for (const route of routes) for (const width of WIDTHS) {
    await screen(width);
    await show(`#${route}`);
    await inPage(`document.querySelectorAll('#view details').forEach((d) => { d.open = true; });
      document.querySelectorAll('img[loading=lazy]').forEach((i) => { i.loading = 'eager'; })`);
    await page.settled();
    await bothSchemes(seen, `#${route} ${width}`);
  }
  const what = 'contrast, tap targets, icons, links, Markdown marks and cut texts';
  ok(seen.size === 0, `${routes.length} pages: ${what} are clean\n  ${[...seen.values()].join('\n  ')}`);
}

/** Windows: opening code (never returns the promise of the window, it only resolves on closing) and the number of buttons it must have */
const WINDOWS = [
  { name: 'roll card', route: 'stock', open: 'cardShow(state.spools[0])', one: true },
  { name: 'add roll', route: 'stock', open: "document.querySelector('#add-single').click()" },
  { name: 'what does it cost', route: 'projects', open: 'whatCostsDialog()' },
  { name: 'NFC hint', route: 'stock', open: 'nfcScanDialog()', one: true },
  { name: 'NFC waiting', route: 'stock', open: "nfcModal('NFC lesen', '<div class=\"empty\">Halte den Chip ans Handy.</div>')", one: true },
];
/** Sweep the windows and count the buttons of those with a single choice. @returns {Promise<void>} */
async function sweepWindows() {
  const seen = new Map();
  for (const win of WINDOWS) for (const width of WIDTHS) {
    await screen(width);
    await show('#settings');
    await show(`#${win.route}`);
    await inPage(`void (${win.open})`);
    await page.settled();
    ok(await inPage("!!document.querySelector('dialog[open]')"), `window „${win.name}“ is open`);
    if (win.one) {
      const buttons = await inPage(`[...document.querySelectorAll('dialog[open] .m-foot button')].filter((b) => b.getClientRects().length)
        .map((b) => b.textContent.trim())`);
      ok(buttons.length === 1, `window „${win.name}“ has one button (${buttons.join(', ')})`);
    }
    await bothSchemes(seen, `window ${win.name} ${width}`);
  }
  ok(seen.size === 0, `windows: clean\n  ${[...seen.values()].join('\n  ')}`);
}

/** Single points: calendar buttons stay together, the scale files carry the version of the firmware. @returns {Promise<void>} */
async function singlePoints() {
  await screen(375);
  await show('#calendar', "!!document.querySelector('[data-kn]')");
  const tops = await inPage("[...document.querySelectorAll('[data-kn]')].map((b) => Math.round(b.getBoundingClientRect().top))");
  ok(tops.length === 3 && new Set(tops).size === 1, `calendar: back, today and next stand in one row (${tops.join(', ')})`);
  const yaml = fs.readFileSync(path.join(TESTS, '..', 'scale', 'firmware', 'layerholm-scale.yaml'), 'utf8');
  const version = /^\s*version:\s*"(\d+\.\d+)/m.exec(yaml)[1];
  await show('#scale-kit', "!!document.querySelector('.sk-btns')");
  const text = await inPage("document.querySelector('#view').textContent");
  // source guard: the page is measured against the firmware file, the only place that states the version
  ok(text.includes(`layerholm-scale.yaml, Version ${version}`), `scale page names firmware ${version}, the version of the file`);
}

/** The teal of the app style layerholm, light and dark, as the browser reports it */
const TEAL = ['rgb(15, 92, 104)', 'rgb(98, 186, 196)'];
/** Guest and status pages wear the teal of the app; the counter of a part delivery is a finger wide. @returns {Promise<void>} */
async function outside() {
  await screen(375);
  await show('#stock');
  const counter = await inPage(`(() => { view.innerHTML = '<span class="inflow-qty"><button type="button" class="icon-btn">+</button></span>';
    const r = view.querySelector('.icon-btn').getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); })()`);
  ok(counter >= TAP_MIN_PX, `part delivery: the counter buttons are ${counter} px wide and high`);
  const accentOfPage = `(() => { const e = document.body.appendChild(document.createElement('i'));
    e.style.color = 'var(--accent)'; return getComputedStyle(e).color; })()`;
  for (const dark of [false, true]) {
    await screen(375, dark);
    for (const [url, color] of [[`${h.gateway.G}/guest`, "getComputedStyle(document.querySelector('button')).backgroundColor"],
      [`${app.H}/order.html`, accentOfPage]]) {
      await edge.dispatch('Page.navigate', { url });
      ok(await waitInPage(edge, "document.readyState === 'complete' && !!document.querySelector('body *')"), `page ${url.replace(/^.*\//, '/')} is ready`);
      const found = await inPage(color);
      ok(found === TEAL[dark ? 1 : 0], `${url.replace(/^.*\//, '/')} ${dark ? 'dark' : 'light'}: the teal of the app (${found})`);
    }
  }
}

/** A new device wears the default style on the sign-in page already; a chosen style stays. @returns {Promise<void>} */
async function beforeSignIn() {
  await screen(375);
  await edge.dispatch('Network.clearBrowserCookies', {});
  await inPage('localStorage.clear()');
  await edge.dispatch('Page.reload', {});
  const signIn = "!!document.querySelector('input[type=password]')";
  await show('#stock', signIn);
  /** Style on the root element. @returns {Promise<string>} */
  const style = () => inPage('document.documentElement.dataset.style || "standard"');
  ok(await style() === 'layerholm', `sign-in page on a new device: default style layerholm (${await style()})`);
  const seen = new Map();
  await bothSchemes(seen, 'sign-in');
  await inPage("localStorage.setItem('uiPref', JSON.stringify({ style: 'paper' }))");
  await edge.dispatch('Page.reload', {});
  await show('#stock', signIn);
  ok(await style() === 'paper', `a chosen style stays (${await style()})`);
  ok(seen.size === 0, `sign-in page: clean\n  ${[...seen.values()].join('\n  ')}`);
}

/** The checks beside the pages. @returns {Promise<void>} */
async function windowsAndPoints() {
  await sweepWindows();
  await singlePoints();
  await outside();
  await beforeSignIn();
}

/**
 * Start app, gateway and Edge and run one part of the checks.
 * @param {number|'windows'} part share of the pages (1 to PAGE_PARTS) or everything beside the pages
 * @returns {Promise<void>}
 */
export async function lookRun(part) {
  requireEdge();
  h = await startWithApp(`lh-ui13-${part}-`);
  ({ call, app } = h);
  try {
    await prepare();
    const begun = await edgeBegin(`edge-ui13-${part}-`);
    edge = begun.edge;
    await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
    await edgeCookie(edge, call.jar.a, app.H);
    page = pageHelpers(edge, app.H);
    try {
      await (part === 'windows' ? windowsAndPoints() : sweepPages(part));
    } catch (err) {
      ok(false, `error: ${err.stack || err.message}`);
    } finally {
      edge.closeEdge();
      await edgeStop(begun.start);
    }
  } finally {
    await h.stopServers();
  }
}
