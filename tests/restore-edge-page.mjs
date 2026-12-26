// Shared set-up of the Edge tests of the restore buttons (move-settings-edge, restore-double-tap-edge): a server with one admin, one Edge
// window, JavaScript in the page, waiting for a condition there.
import { waitUntil, startServer, client, tempDir } from './helpers.mjs';
import { edgeBegin, edgeCookie, edgeStop } from './edge-cdp.mjs';

export const PASSWORD = 'Passwort fuer die Sicherung 1', ACCOUNT = 'Konto-Passwort-fuer-Test-9';

/** Start a server with the admin "chef". @param {string} prefix name of the temporary data folder */
export async function adminServer(prefix) {
  const s = await startServer({ data: tempDir(prefix) });
  const api = client(s.H);
  await api('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
  await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
  return { s, api };
}

/** Load an address afresh. @param {any} edge @param {string} address */
async function load(edge, address) {
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edge.dispatch('Page.navigate', { url: address });
}

/** Sign in as the admin with a new session and show a page of the server. @param {any} edge @param {string} url server address @param {string} hash */
async function signIn(edge, url, hash) {
  const who = client(url);
  await who('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
  await edgeCookie(edge, who.jar.a, url);
  await load(edge, `${url}/${hash}`);
}

/** The Edge window of a test: begin() before the steps, end() after them. @param {string} prefix name of the temporary profile */
export function edgePage(prefix) {
  /** @type {any} */ let edge;
  /** @type {any} */ let start;
  /** Run JavaScript in the page. @param {string} code @returns {Promise<any>} */
  const inPage = (code) => edge['evalInPage'](code);
  return {
    inPage,
    /** Wait for a condition in the page. @param {string} code @returns {Promise<boolean>} */
    see: (code) => waitUntil(() => inPage(code), 30000, 100),
    /** @returns {any} the window */
    window: () => edge,
    /** Open the window. */
    async begin() { ({ start, edge } = await edgeBegin(prefix)); },
    /** See signIn. @param {string} url @param {string} hash */
    signedIn: (url, hash) => signIn(edge, url, hash),
    /** See load. @param {string} address */
    open: (address) => load(edge, address),
    /** Close the window. */
    async end() {
      if (edge) edge['closeEdge']();
      if (start) await edgeStop(start);
    },
  };
}
