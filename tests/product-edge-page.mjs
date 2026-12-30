// What the two browser tests of the finished parts share: clicking, waiting and the window in the page.
import { startServer, client, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin } from './edge-cdp.mjs';

/** A server of its own and one Edge page. Without Edge the test reports "SKIPPED". @param {string} prefix name of the profile folder */
export async function pageStart(prefix) {
  if (!EDGE) { console.log('SKIPPED: Edge is missing'); process.exit(0); }
  const S = await startServer(), api = client(S.H);
  const { start, edge } = await edgeBegin(prefix);
  return { S, api, start, edge, ...pageTools(edge) };
}

/** The window on screen. */
export const open = 'document.querySelector("#modal").open';

/**
 * Tools for one Edge page.
 * @param {{ evalInPage: (code: string) => Promise<any> }} edge connection
 */
export function pageTools(edge) {
  /** Evaluate in the page. @param {string} code */
  const run = (code) => edge.evalInPage(code);
  /** Click an element of the page. @param {string} selector */
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  /** Wait until an expression is true in the page. @param {string} code */
  const until = (code) => waitUntil(() => run(`!!(function () { try { return ${code}; } catch (e) { return false; } })()`), 15000, 100);
  /** Submit the window and wait until it is closed. */
  const save = async () => { await click('#modal button[type=submit]'); await until(`!${open}`); };
  return { run, click, until, save };
}
