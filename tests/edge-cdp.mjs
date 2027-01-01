// Edge headless over the DevTools protocol (127.0.0.1 only) for the UI checks: start with an own profile, connect, evaluate JavaScript, quit.
// Used by header-line-test.mjs and feat3-edge-test.mjs. Without Edge, EDGE is empty and the test reports "SKIPPED".
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { treeKill } from '../tools/process-tree.mjs';
import { tempDir, edgeWatch } from '../tools/temp-run.mjs';
import { createEdgeCommands } from './edge-guard.mjs';
import { ok, waitUntil } from './helpers.mjs';

/** Path to Edge or undefined */
export const EDGE = [process.env.EDGE_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe']
  .find((p) => p && fs.existsSync(p));

/**
 * Wait briefly.
 * @param {number} ms
 * @returns {Promise<void>}
 */
export function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Start Edge headless (own profile), return the address of the page in the DevTools protocol.
 * @param {string} [prefix] start of the name of the profile folder
 * @returns {Promise<{ childProc: import('node:child_process').ChildProcess, profileDir: string, socketUrl: string }>}
 */
export async function edgeStart(prefix = 'edge-head-') {
  // edgeStop finds Edge's helper processes by this name: another name would leave them running and the profile locked
  if (!/^edge-[A-Za-z0-9-]*$/.test(prefix)) throw new Error(`Edge profile name must start with „edge-“ and hold only letters, digits and hyphens: ${prefix}`);
  const profile = tempDir(prefix);
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', 'about:blank'];
  const proc = spawn(EDGE, args, { stdio: 'ignore' });
  edgeWatch(profile); // ends this Edge when the test is killed hard
  const file = path.join(profile, 'DevToolsActivePort');
  await waitUntil(() => fs.existsSync(file), 60000, 100);
  const [port] = fs.readFileSync(file, 'utf8').split('\n');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(CONNECT_MS) })).json();
  return { childProc: proc, profileDir: profile, socketUrl: list.find((t) => t.type === 'page').webSocketDebuggerUrl };
}

/** Value of an evaluation. Says what the page threw: the check that follows turns red without naming the cause. @param {any} answer @returns {any} */
function pageAnswer({ exceptionDetails: details, result }) {
  if (details) console.log(`      page threw: ${String(details.exception?.description || details.text).split('\n')[0]}`);
  return result.value;
}

/** Addresses of the pages whose Edge a test has stopped itself @type {Set<string|undefined>} */
const stopped = new Set();
const CONNECT_MS = 60000;

/** The open WebSocket of the page. @param {string} address @returns {Promise<WebSocket>} */
async function edgeSocket(address) {
  const ws = new WebSocket(address);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`Edge: no DevTools connection within ${CONNECT_MS / 1000} s`)), CONNECT_MS);
    ws.addEventListener('open', () => { clearTimeout(timer); done(undefined); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); fail(new Error('Edge: the DevTools connection was refused')); }, { once: true });
  });
  return ws;
}

/**
 * Connect to the page: send commands and evaluate JavaScript.
 * @param {string} address WebSocket address of the page
 * @returns {Promise<{ dispatch: (m: string, p?: object) => Promise<any>, evalInPage: (a: string) => Promise<any>, closeEdge: () => void }>}
 */
export async function edgeConnect(address) {
  const ws = await edgeSocket(address);
  const commands = createEdgeCommands((data) => ws.send(data), () => ws.readyState === WebSocket.OPEN);
  let closing = false;
  ws.addEventListener('close', () => { if (!closing && !stopped.has(address)) commands.lost('Edge closed the DevTools connection (crashed or ended from outside)'); });
  ws.addEventListener('message', (m) => commands.message(JSON.parse(m.data)));
  /**
   * Evaluate JavaScript in the page.
   * @param {string} printout
   * @returns {Promise<any>}
   */
  async function evaluate(printout) {
    return pageAnswer(await commands.send('Runtime.evaluate', { expression: printout, awaitPromise: true, returnByValue: true }));
  }
  /** Close the connection on purpose. */
  const closeEdge = () => { closing = true; ws.close(); };
  return { dispatch: commands.send, evalInPage: evaluate, closeEdge };
}

/**
 * End every msedge.exe whose command line names this test profile folder (Edge helpers can leave the process tree). Never throws.
 * @param {string} profileDir Profile folder of the test (edge-… under the temp folder)
 * @returns {void}
 */
function endEdgeByProfile(profileDir) {
  const name = path.basename(profileDir).replace(/[^A-Za-z0-9-]/g, '');
  if (!name.startsWith('edge-')) return;
  const script = "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -like '*" + name
    + "*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  try { spawnSync('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore', windowsHide: true, timeout: 60000 }); } catch { /* best effort */ }
}

/**
 * Quit Edge and delete its profile (Edge is only released after quitting, its child processes a little later: wait for the end, delete with retries).
 * @param {{ childProc: import('node:child_process').ChildProcess, profileDir: string, socketUrl?: string }} start result of edgeStart
 * @returns {Promise<void>}
 */
export async function edgeStop(start) {
  stopped.add(start.socketUrl); // its connection drops now: wanted
  const ended = new Promise((done) => { if (start.childProc.exitCode !== null) done(null); else start.childProc.once('exit', done); });
  // the whole tree: Edge keeps its helper processes (and with them the profile) alive when only the main process ends
  treeKill(start.childProc); // not by number: Windows may have given the number of an ended Edge to another test, which would end without a word
  await ended;
  if (process.platform === 'win32') endEdgeByProfile(start.profileDir);
  fs.rmSync(start.profileDir, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 });
}

/** In every new document: no windows that open by themselves on a timer after the start ("Gerät wählen", "Was ist neu", "Update verfügbar"). On a loaded machine they came between
 * a click and the window the test waits for; the app then rightly waits until they are closed. */
const NO_START_WINDOWS = `document.addEventListener('DOMContentLoaded', () => {
  if (typeof deviceMaybeAsk === 'function') deviceMaybeAsk = () => {};
  if (typeof statusMaybeWhatsNew === 'function') statusMaybeWhatsNew = async () => {};
  if (typeof updStart === 'function') updStart = () => {};
});`;

/** Runs before the page scripts (and on demand): counts the running fetches and notes the time of the last change of the page. */
const ACTIVITY = `(() => { if (window.__activity) return; const a = window.__activity = { busy: 0, changed: Date.now() }, f = window.fetch;
  window.fetch = function (...args) { a.busy += 1; return f.apply(this, args).finally(() => { a.busy -= 1; a.changed = Date.now(); }); };
  new MutationObserver(() => { a.changed = Date.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); })()`;

/**
 * Wait until the page has finished what it was doing: no fetch is running and nothing on the page has changed for a short while. This is the sign
 * for "the click has been handled" where no single element shows it (a check that nothing happens, several parts that render one after another).
 * A request that is running counts for as long as it takes, so a busy machine only makes the wait longer. A timer that has not fired yet
 * (debounce) does not show: wait for its result instead. A page that keeps changing is left after 15 s.
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {number} [quiet] how long nothing may have changed
 * @returns {Promise<boolean>} true = the page is quiet
 */
export async function settled(edge, quiet = 250) {
  await edge.evalInPage(ACTIVITY);
  await edge.evalInPage('window.__activity.changed = Date.now()');
  return waitUntil(() => edge.evalInPage(`Boolean(window.__activity) && window.__activity.busy === 0 && Date.now() - window.__activity.changed >= ${quiet}`), 15000, 50);
}

/**
 * Start Edge, connect and switch on page and network.
 * @param {string} prefix start of the name of the profile folder
 * @returns {Promise<{ start: Awaited<ReturnType<typeof edgeStart>>, edge: Awaited<ReturnType<typeof edgeConnect>> }>}
 */
export async function edgeBegin(prefix) {
  const start = await edgeStart(prefix);
  const edge = await edgeConnect(start.socketUrl);
  await edge.dispatch('Page.enable');
  // never into the Downloads folder of the person at this computer; this one goes with the profile
  await edge.dispatch('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: path.join(start.profileDir, 'downloads') });
  await edge.dispatch('Inspector.enable'); // tells when the page crashes
  await edge.dispatch('Network.enable');
  await edge.dispatch('ServiceWorker.enable'); // the report of a hang names its state
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: NO_START_WINDOWS });
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ACTIVITY });
  // the browser remembers 250 requests, the app alone loads almost as many files: tests that look for one would miss it
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(5000)' });
  return { start, edge };
}

/**
 * Set the login cookie of a test client in Edge.
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {string} pair "name=value"
 * @param {string} url address the cookie applies to
 * @returns {Promise<void>}
 */
export async function edgeCookie(edge, pair, url) {
  const [name, ...value] = pair.split('=');
  await edge.dispatch('Network.setCookie', { name, value: value.join('='), url });
}

/** Browser scripts of the app. */
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm', 'public');
/** Installed before any page script: records errors into window.__errors so a later evaluate can read them. */
export const ERROR_CATCHER = `window.__errors = [];
addEventListener('error', (e) => window.__errors.push('error: ' + (e.message || e.type) + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno));
addEventListener('unhandledrejection', (e) => window.__errors.push('rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
const __ce = console.error.bind(console);
console.error = (...a) => { window.__errors.push('console.error: ' + a.map((x) => (x && x.stack) || String(x)).join(' ')); __ce(...a); };`;

/**
 * Route names one browser script registers (assignments to ROUTES and keys of ROUTES object literals).
 * @param {string} src source of one browser script
 * @returns {string[]}
 */
function routesIn(src) {
  const names = [...src.matchAll(/\bROUTES(?:\.([a-z0-9_]+)|\['([a-z0-9_-]+)'\])\s*=(?!=)/g)].map((m) => m[1] || m[2]);
  for (const m of src.matchAll(/(?:const ROUTES = |Object\.assign\(ROUTES, )\{([\s\S]*?)\n?\}\)?;/g)) {
    const flat = ',' + m[1].replace(/\/\/[^\n]*/g, '').replace(/\([^()]*(\([^()]*\)[^()]*)*\)/g, '()');
    names.push(...[...flat.matchAll(/(?:^|[,{]\s*)'?([a-z][a-z0-9_-]*)'?\s*:/g)].map((k) => k[1]));
  }
  return names;
}
/** All hash routes of the app. @returns {string[]} */
export const allRoutes = () => [...new Set(fs.readdirSync(PUBLIC).filter((n) => n.endsWith('.js'))
  .flatMap((n) => routesIn(fs.readFileSync(path.join(PUBLIC, n), 'utf8'))))].sort();

/**
 * Horizontal overflow of the open page against the emulated width. With setDeviceMetricsOverride and mobile: true the layout viewport grows with the
 * content at 375 px, so innerWidth and a comparison with it follow the overflow and never see it. The set width is the only fixed value.
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {number} width emulated width in px
 * @returns {Promise<string>} empty if the page fits, else the width of the content and the outermost elements that stick out furthest
 */
export async function overflowOn(edge, width) {
  return edge.evalInPage(`(() => {
    const width = ${width}, wide = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    if (wide <= width) return '';
    const out = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect();
      return r.width > 0 && r.right > width + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[hidden]'); });
    const top = out.filter((e) => !out.includes(e.parentElement))
      .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right).slice(0, 3).map((e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '')
      + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : '') + ' (rechts ' + Math.round(e.getBoundingClientRect().right) + ')');
    return wide + ' px breit, ragt hinaus: ' + top.join(', ');
  })()`);
}

/**
 * Run a check in light and dark mode at 375 and 1280 px (DevTools emulation; the widths are the only fixed values).
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {(screen: { tag: string, width: number, dark: boolean }) => Promise<void>} run check for one combination
 * @returns {Promise<void>}
 */
export async function eachScreen(edge, run) {
  for (const dark of [false, true]) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    for (const width of [375, 1280]) {
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      await run({ tag: `${width} px ${dark ? 'dark' : 'light'}`, width, dark });
    }
  }
}

/** Leave the page: the next address only counts once the page before is gone (it may ask first). @param {{ dispatch: Function, evalInPage: Function }} edge */
export async function edgeLeave(edge) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await waitUntil(() => edge.evalInPage("location.href === 'about:blank' && document.readyState === 'complete'"), 60000, 50);
}

/**
 * Open a page and wait until an expression holds in it.
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {string} url
 * @param {string} ready JavaScript expression that is true when the page is ready
 * @returns {Promise<boolean>} false = not ready after 60 s
 */
export async function edgeOpen(edge, url, ready) {
  await edgeLeave(edge);
  await edge.dispatch('Page.navigate', { url });
  const there = await waitUntil(() => edge.evalInPage(`!!(function () { try { return ${ready}; } catch (e) { return false; } })()`), 60000, 250);
  if (!there) ok(false, `${url} wird nicht bereit: ${ready}`);
  return there;
}

/**
 * Write a PNG of the whole page into a folder (no folder = no picture).
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {string} folder target folder or ''
 * @param {string} name file name without ending
 * @returns {Promise<void>}
 */
export async function edgeShot(edge, folder, name) {
  if (!folder) return;
  fs.mkdirSync(folder, { recursive: true });
  const png = await edge.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(folder, `${name}.png`), png.data, 'base64');
}

/**
 * Report: no browser errors, no overflow, no "undefined" in the visible text.
 * @param {Awaited<ReturnType<typeof edgeConnect>>} edge connection
 * @param {(cond: boolean, text: string) => void} ok test reporter (tests/helpers.mjs)
 * @param {string} label what is checked, e.g. "375 px hell: Warteschlange"
 * @param {number} width emulated width in px
 * @returns {Promise<void>}
 */
export async function edgeClean(edge, ok, label, width) {
  const errors = JSON.parse(await edge.evalInPage('JSON.stringify(window.__errors || ["catcher missing"])'));
  const wide = await overflowOn(edge, width), text = await edge.evalInPage('document.body.innerText');
  ok(!errors.length, `${label}: keine Fehler im Browser ${errors.slice(0, 2).join(' | ').slice(0, 300)}`);
  ok(!wide, `${label}: kein Überlauf gegen ${width} px ${wide}`);
  ok(!/undefined|NaN|\[object/.test(text), `${label}: kein „undefined“, „NaN“ oder „[object“ im Text`);
}
