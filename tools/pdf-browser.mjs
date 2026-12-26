// A headless Chrome or Edge for the booklet PDFs (tools/build-booklets.mjs --pdf), driven through the DevTools protocol.
// The browser ends in every case: after the work, after an error, after Ctrl+C and after a hard kill of this process.
// Killing the started process alone is not enough: Edge hands over to a second process and the first one ends. So every process
// whose command line names our own profile folder is ended, and a detached watcher does the same when this process is killed hard.
import fs from 'node:fs';
import path from 'node:path';
import { abortInstall, treeKill, treeSpawn } from './process-tree.mjs';
import { edgeWatch, endEdgeNamed, runTempBegin, tempDir } from './temp-run.mjs';

const PORT_TRIES = 80, PORT_PAUSE_MS = 250;
const QUIT_WAIT_MS = 3000; // longest wait for the browser to quit
const CLOSE_PAUSE_MS = 800;

/** @param {number} ms */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait for the port file of a freshly started browser.
 * @param {string} profile
 * @returns {Promise<string>} address of its DevTools socket
 */
async function socketUrl(profile) {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < PORT_TRIES && !fs.existsSync(portFile); i++) await wait(PORT_PAUSE_MS);
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
  return `ws://127.0.0.1:${port}${wsPath}`;
}

/**
 * Connect to the browser of a profile folder.
 * @param {string} profile
 * @returns {Promise<{ cdp: (method: string, params?: object, sessionId?: string) => Promise<any>, ws: WebSocket }>}
 */
async function connect(profile) {
  const ws = new WebSocket(await socketUrl(profile));
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('no connection to the browser')); });
  let nr = 0;
  /** @type {Map<number, [(r: any) => void, (e: Error) => void]>} */
  const open = new Map();
  /** Hand an answer to the waiting call. @param {MessageEvent} ev */
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    const call = m.id && open.get(m.id);
    if (!call) return;
    open.delete(m.id);
    if (m.error) call[1](new Error(m.error.message)); else call[0](m.result);
  };
  ws.onclose = () => { for (const [, fail] of open.values()) fail(new Error('the browser closed the connection')); open.clear(); };
  /** Send a command and wait for the answer. @type {(method: string, params?: object, sessionId?: string) => Promise<any>} */
  const cdp = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    const id = ++nr;
    open.set(id, [ok, fail]);
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { cdp, ws };
}

/**
 * Start the browser with its own profile, run the work and end the browser, whatever happens.
 * @param {string} program path of Chrome or Edge
 * @param {(cdp: (method: string, params?: object, sessionId?: string) => Promise<any>) => Promise<void>} work
 * @param {(profile: string) => void} [started] called with the profile folder (tests)
 * @returns {Promise<void>}
 */
export async function withBrowser(program, work, started) {
  abortInstall();
  runTempBegin();
  const profile = tempDir('lh-pdf-');
  const name = `${path.basename(path.dirname(profile))}\\${path.basename(profile)}`;
  const args = ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'];
  const browser = treeSpawn(program, args, { stdio: 'ignore' });
  /** End the whole browser, also the processes that left the tree. */
  const end = () => { treeKill(browser); endEdgeNamed(name); };
  process.once('exit', end);
  edgeWatch(profile);
  started?.(profile);
  let link;
  try {
    link = await connect(profile);
    await work(link.cdp);
  } finally {
    // ask the browser to quit first: that also reaches a second process of Edge
    if (link) await Promise.race([link.cdp('Browser.close').catch(() => { /* already gone */ }), wait(QUIT_WAIT_MS)]);
    link?.ws.close();
    end();
    process.off('exit', end);
    await wait(CLOSE_PAUSE_MS);
  }
}
