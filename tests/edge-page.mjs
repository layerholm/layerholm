// Small helpers for the Edge tests of one page (open a hash route, wait for a condition, screenshot, standard checks).
// Used with tests/edge-cdp.mjs. EDGE_SHOTS=<folder> (or DASH_SHOTS) makes every shot() write a PNG there.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ok, skip, waitUntil, startServer, client } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeLeave, edgeStop, ERROR_CATCHER, overflowOn, settled } from './edge-cdp.mjs';

/** @typedef {Awaited<ReturnType<typeof import('./edge-cdp.mjs').edgeConnect>>} EdgeConnection */

/**
 * Wait until a JS expression is true in the page (60 s at most).
 * @param {EdgeConnection} edge connection
 * @param {string} ready expression
 * @returns {Promise<boolean>} true = it became true
 */
export async function waitInPage(edge, ready) {
  return waitUntil(() => edge.evalInPage(`!!(function () { try { return ${ready}; } catch (e) { return false; } })()`), 60000, 250);
}

/**
 * Screenshot of the whole page when EDGE_SHOTS is set.
 * @param {EdgeConnection} edge connection
 * @param {string} name file name without extension
 * @returns {Promise<void>}
 */
export async function shotOf(edge, name) {
  const dir = process.env.EDGE_SHOTS || process.env.DASH_SHOTS || '';
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), png.data, 'base64');
}

/**
 * A picture of what is on the screen only (shotOf takes the whole page), when EDGE_SHOTS is set.
 * @param {EdgeConnection} edge connection
 * @param {string} name file name without extension
 * @returns {Promise<void>}
 */
export async function screenShot(edge, name) {
  const dir = process.env.EDGE_SHOTS || '';
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(dir, `${name}.png`), png.data, 'base64');
}

/**
 * No browser errors, no horizontal overflow, no "undefined" or "NaN" in the text.
 * @param {EdgeConnection} edge connection
 * @param {string} tag screen label
 * @param {string} what what is shown
 * @param {number} width emulated width
 * @returns {Promise<void>}
 */
export async function checkPage(edge, tag, what, width) {
  const errors = JSON.parse(await edge.evalInPage('JSON.stringify(window.__errors || ["catcher missing"])'));
  const wide = await overflowOn(edge, width), text = await edge.evalInPage('document.body.innerText');
  ok(!errors.length, `${tag}: ${what}: keine Fehler im Browser ${errors.slice(0, 2).join(' | ').slice(0, 300)}`);
  ok(!wide, `${tag}: ${what}: kein Überlauf gegen ${width} px ${wide}`);
  ok(!/undefined|NaN|\[object/.test(text), `${tag}: ${what}: kein „undefined“, „NaN“ oder „[object“ im Text`);
}

/**
 * For the ready expression of a signed-in page: the app has finished starting and has its settings. That a script is there says
 * nothing about that; a test that calls a function of the app before it gets the defaults (and under load it does).
 */
export const APP_STARTED = "typeof state === 'object' && Object.keys(state.settings).length > 0";

/**
 * Page helpers bound to one Edge connection and one test server.
 * @param {EdgeConnection} edge connection
 * @param {string} base server address
 * @returns {{ inPage: (code: string) => Promise<any>, open: (route: string, ready: string) => Promise<boolean>,
 *   shot: (name: string) => Promise<void>, check: (tag: string, what: string, width: number) => Promise<void>, waitFor: (ready: string) => Promise<boolean>,
 *   settled: () => Promise<boolean> }} helpers
 */
export function pageHelpers(edge, base) {
  /** Open a route (or a full address) and wait for the expression; one that never holds is a failed check, or the test waits a minute without a word. */
  const open = async (route, ready) => {
    await edgeLeave(edge);
    await edge.dispatch('Page.navigate', { url: /^https?:/.test(route) ? route : `${base}/${route}` });
    // the page's scripts run one after another: "ready" may already hold while the file a test calls next is not loaded yet (slow machine)
    const there = await waitInPage(edge, "performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd > 0") && await waitInPage(edge, ready);
    if (!there) ok(false, `${route} wird nicht bereit: ${ready}`);
    return there;
  };
  return { inPage: (code) => edge.evalInPage(code), open, shot: (name) => shotOf(edge, name), check: (tag, what, width) => checkPage(edge, tag, what, width),
    waitFor: (ready) => waitInPage(edge, ready), settled: () => settled(edge) };
}

/**
 * What a user does, followed by waiting until the page is quiet: run page code, click, type into a field (input and change).
 * @param {() => ReturnType<typeof pageHelpers>} page asked late: tests set their page inside edgeSession
 */
export function userActions(page) {
  /** Run code in the page. @param {string} code @returns {Promise<any>} */
  const run = async (code) => {
    const value = await page().inPage(code);
    await page().settled();
    return value;
  };
  /** Click the first element of a selector. @param {string} selector @returns {Promise<any>} */
  const click = (selector) => run(`document.querySelector('${selector}').click()`);
  /** Type into a field like a user. @param {string} selector @param {string} value @returns {Promise<any>} */
  const type = (selector, value) => run(`(() => { const e = document.querySelector('${selector}'); e.value = ${JSON.stringify(value)};
    for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, { bubbles: true })); })()`);
  return { run, click, type };
}

/** Run the parts of a test one after another; a part that throws is a failed check and the next one still runs. @param {Array<() => Promise<any>>} parts */
export async function runParts(parts) {
  for (const part of parts) {
    try { await part(); } catch (e) { ok(false, `${part.name}: ${e.message}`); }
  }
}

/**
 * End the test script with "skipped" when there is no Edge on this machine (call before starting a server).
 * @returns {void}
 */
export function requireEdge() {
  if (!EDGE) { skip('Edge nicht gefunden (EDGE_PFAD setzen)'); process.exit(0); }
}

/** Server log lines shown after a failed check */
const LOG_LINES = 20;

/**
 * Run a body in headless Edge (signed in as the first account of `call`), always close Edge and stop the server.
 * @param {string} prefix temp folder prefix of the Edge profile
 * @param {{ H: string, stop: () => Promise<void>, log?: () => string }} server test server (stopped at the end)
 * @param {{ jar: Record<string, string> }} call API client (its cookie signs in the browser)
 * @param {(page: ReturnType<typeof pageHelpers>, edge: EdgeConnection) => Promise<void>} body the checks
 * @returns {Promise<void>}
 */
export async function edgeSession(prefix, server, call, body) {
  let edge, start;
  try {
    ({ start, edge } = await edgeBegin(prefix));
    await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
    await edgeCookie(edge, call.jar.a, server.H);
    await body(pageHelpers(edge, server.H), edge);
  } catch (err) {
    ok(false, `Fehler: ${err.message}`);
  } finally {
    if (edge) edge.closeEdge();
    if (start) await edgeStop(start);
    // a red run shows what the server logged: "Interner Fehler" in the browser says nothing about the cause
    const errors = process.exitCode && server.log ? server.log().split('\n').filter((l) => /error|fehler/i.test(l)).slice(-LOG_LINES) : [];
    for (const line of errors) console.log(`FEHLER server log: ${line}`);
    await server.stop();
  }
}

/** A started server with its owner signed up, as the window tests need it. @param {Parameters<typeof startServer>[0]} [opts] */
export async function ownerServer(opts) {
  const S = await startServer(opts), call = client(S.H, { strictMode: true });
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  return { S, call };
}
/** Run in the page before opening "Ausgaben & Verbrauch": every folded part of it is open, so its content is visible. */
export const OPEN_ANALYSIS = "sessionStorage.setItem('foldKept', JSON.stringify(['prints','usage','reach','spend','printers','bought','warranty']"
  + ".map((f) => 'analysis-' + f)))";
/** Give the page a screen of this size, a narrow one as a phone. @param {EdgeConnection} edge @param {number} width @param {number} height */
export const screenSize = (edge, width, height) => edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
/** Answer every question with "no" and remember it. @param {any} page @returns {Promise<() => Promise<string>>} reads the first question */
export async function declineQuestions(page) {
  await page.inPage('(window.asked = [], window.confirm = (t) => (window.asked.push(t), false), true)');
  return () => page.inPage('window.asked[0] || ""');
}
