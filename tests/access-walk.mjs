// Walks every page of the app and the guest page, and reports what a keyboard or a screen reader cannot use:
// things that react to a click but cannot be reached or pressed with the keyboard, and controls without a spoken name.
// Used by the four tests/access-names*-edge-test.mjs. A hook sees every page, so that a run by hand can take screenshots of them.
import { ok, setFeatures } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge, waitInPage, shotOf } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop, ERROR_CATCHER, settled } from './edge-cdp.mjs';
import { seed } from './every-button.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

/** Pages that only forward to another page or need an id. */
const NO_PAGE = ['lid', 'compartment', 'spool', 'queue', 'print-tools'];
/** Width of the phone screen. */
export const PHONE = 375;
/** How long the page must not change to count as drawn. */
export const QUIET_MS = 200;
/** Installed before the page scripts: remembers which elements listen for a click and answers every question of the app with „no“. */
export const WATCH_CLICKS = `window.__clicks = new WeakSet();
const __add = EventTarget.prototype.addEventListener;
EventTarget.prototype.addEventListener = function (type, ...rest) { if (type === 'click' && this instanceof Element) window.__clicks.add(this);
  return __add.call(this, type, ...rest); };
window.confirm = () => false; window.prompt = () => null; window.alert = () => {}; window.print = () => {}; window.open = () => null;`;

/** Page script: the elements under document.body that react to a click but are no control and cannot take the focus. */
export const UNPRESSABLE = `(() => {
  const CONTROL = 'button, a[href], input, select, textarea, summary, label, dialog, [contenteditable=true]';
  const out = [], pointer = (e) => !!e && getComputedStyle(e).cursor === 'pointer';
  for (const el of document.body.querySelectorAll('*')) {
    const starts = pointer(el) && !pointer(el.parentElement), listens = window.__clicks.has(el) || !!el.onclick;
    if (!(starts || listens) || !el.checkVisibility({ visibilityProperty: true }) || el.closest(CONTROL + ', [tabindex]:not([tabindex="-1"])')) continue;
    // a chart shows the value of a tapped bar; all values also stand in the table „Als Tabelle“ below it. An empty box only hands clicks on
    if (el.closest('.ch-mark, .ch-hit') || (!starts && !el.textContent.trim()) || el.querySelector('input:disabled')) continue;
    // a box that only hands the clicks on to its controls is no control itself
    if (!starts && el.querySelector(CONTROL + ', [tabindex]')) continue;
    out.push(el.outerHTML.replace(/\\s+/g, ' ').slice(0, 160));
  }
  return out;
})()`;

/** Roles that need a name of their own. */
const NAMED = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'switch', 'spinbutton', 'slider',
  'tab', 'menuitem', 'ColorWell', 'DisclosureTriangle']);

/**
 * Controls the browser reads out without any word: no name, or only signs such as „−“, „＋“, „🛒“. An emoji to choose is its own name.
 * @param {any} edge
 * @returns {Promise<string[]>}
 */
export async function unnamed(edge) {
  const { nodes } = await edge.dispatch('Accessibility.getFullAXTree');
  const out = [];
  for (const node of nodes) {
    if (node.ignored || !NAMED.has(node.role?.value) || /[\p{L}\p{N}]/u.test(node.name?.value || '') || !node.backendDOMNodeId) continue;
    const { object } = await edge.dispatch('DOM.resolveNode', { backendNodeId: node.backendDOMNodeId });
    const answer = await edge.dispatch('Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true,
      functionDeclaration: 'function () { return this.outerHTML && !this.closest("[data-emo]") ? this.outerHTML.replace(/\\s+/g, " ").slice(0, 160) : ""; }' });
    if (answer.result.value) out.push(answer.result.value);
  }
  return out;
}

/** Keep a finding, once per kind of element. @param {Map<string, string>} found @param {string} where @param {string} kind @param {string} html @returns {void} */
function note(found, where, kind, html) {
  const key = `${kind}: ${html.replace(/\d+/g, '#').slice(0, 90)}`;
  if (found.has(key)) return;
  found.set(key, `${where}: ${kind}: ${html}`);
  if (process.env.ACCESS_LIVE) console.log(`      ${found.get(key)}`);
}

/** Scans what is on the screen and notes new findings with the first place. @param {Walk} walk @param {string} where @returns {Promise<void>} */
async function look(walk, where) {
  const { edge, found, hook } = walk;
  for (const html of (await edge.evalInPage(UNPRESSABLE)) || []) note(found, where, 'not reachable', html);
  for (const html of await unnamed(edge)) note(found, where, 'no name', html);
  walk.places += 1;
  if (hook) await hook(walk, where);
}

/** Open a page from the start and unfold everything. @param {Walk} walk @param {string} route @returns {Promise<void>} */
async function openRoute(walk, route) {
  await walk.edge.dispatch('Page.navigate', { url: 'about:blank' });
  await walk.edge.dispatch('Page.navigate', { url: `${walk.base}/#${route}` });
  await waitInPage(walk.edge, "document.querySelector('#view')?.innerText.trim().length > 0");
  await settled(walk.edge, QUIET_MS);
  await walk.edge.evalInPage("document.querySelectorAll('#view details').forEach((d) => { d.open = true; })");
  await settled(walk.edge, QUIET_MS);
}

/** Pages of the app and the groups of the settings. @param {Walk} walk @returns {Promise<string[]>} */
export async function routeList(walk) {
  await openRoute(walk, 'stock');
  const routes = await walk.edge.evalInPage('Object.keys(ROUTES)');
  await openRoute(walk, 'settings');
  const groups = await walk.edge.evalInPage(`[...document.querySelectorAll('a[href^="#settings?g="]')].map((a) => a.getAttribute('href').slice(1))`);
  return [...routes.filter((r) => !NO_PAGE.includes(r)), 'printer?t=queue', ...new Set(groups)];
}

/**
 * @typedef {{ edge: any, base: string, found: Map<string, string>, places: number, width: number,
 *   hook?: (walk: any, where: string) => Promise<void> }} Walk
 */

/** Look at every page. @param {Walk} walk @param {string[]} routes @returns {Promise<void>} */
export async function walkPages(walk, routes) {
  for (const route of routes) {
    await openRoute(walk, route);
    await look(walk, `#${route}`);
  }
}

/** Switches that would lock the run out or only serve tests. */
const FEATURES_OFF = /test|offline|lock|2fa/;
/** Screen of this width and colour scheme. @param {Walk} walk @param {number} width @param {boolean} [dark] @returns {Promise<void>} */
async function screen(walk, width, dark = false) {
  walk.width = width;
  await walk.edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await walk.edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
}

/** With EDGE_SHOTS set: a picture of each page on a phone in dark and on a PC in light. @param {Walk} walk @param {string} where */
async function pictures(walk, where) {
  if (!process.env.EDGE_SHOTS) return;
  const width = walk.width, name = where.replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 80);
  for (const [w, dark] of [[375, true], [1280, false]]) {
    await screen(walk, Number(w), Boolean(dark));
    await settled(walk.edge, QUIET_MS);
    // a page too long for one picture is left out, not a reason to end the walk
    await shotOf(walk.edge, `${name}-${w}`).catch((e) => console.log(`      no picture ${name}-${w}: ${e.message}`));
  }
  await screen(walk, width);
}

/** Every second page at one width, with the first half on the phone the guest page too. @returns {Promise<void>} */
async function everything(walk, h, width, half) {
  await screen(walk, 1280);
  const all = process.env.ACCESS_ROUTES ? process.env.ACCESS_ROUTES.split(',') : await routeList(walk);
  await screen(walk, width);
  await walkPages(walk, all.filter((_, i) => i % 2 === half));
  if (width === PHONE && half === 0) await guestPage(walk, h);
}

/** The guest page on a phone. @param {Walk} walk @param {any} h @returns {Promise<void>} */
async function guestPage(walk, h) {
  await walk.edge.dispatch('Page.navigate', { url: `${h.gateway.G}/guest` });
  ok(await waitInPage(walk.edge, "document.readyState === 'complete' && !!document.querySelector('button')"), 'guest page is ready');
  await look(walk, 'guest page');
}

/** Log in and watch for click listeners before the first page. @param {any} edge @param {any} h @returns {Promise<void>} */
async function prepare(edge, h) {
  for (const source of [ERROR_CATCHER, WATCH_CLICKS]) await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source });
  await edgeCookie(edge, h.call.jar.a, h.app.H);
}

/**
 * Start app, gateway, sample data and Edge, walk and report.
 * @param {number} width of the screen
 * @param {0|1} half which half of the pages
 * @returns {Promise<void>}
 */
export async function accessRun(width, half) {
  requireEdge();
  const printer = await startFakeMoonraker('access');
  const h = await startWithApp('lh-access-');
  let edge, start;
  try {
    await seed(h, printer);
    const on = Object.fromEntries(FEATURES.filter((f) => !FEATURES_OFF.test(f.key)).map((f) => [f.key, true]));
    ok((await setFeatures(h.call, on)).status === 200, 'every feature is on');
    ({ edge, start } = await edgeBegin('edge-access-'));
    await prepare(edge, h);
    /** @type {Walk} */
    const walk = { edge, base: h.app.H, found: new Map(), places: 0, width: 1280, hook: pictures };
    await everything(walk, h, width, half);
    ok(process.env.ACCESS_ROUTES || walk.places > 25, `${walk.places} pages looked at`);
    ok(walk.found.size === 0, `everything can be reached and has a name\n  ${[...walk.found.values()].join('\n  ')}`);
  } catch (err) {
    ok(false, `error: ${err.stack || err.message}`);
  } finally {
    if (edge) edge.closeEdge();
    if (start) await edgeStop(start);
    await h.stopServers();
    printer.srv.close();
  }
}
