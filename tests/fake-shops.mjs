// Stand-in web for tests of the shop search: `node --import=<this file> server.js`. The file named in LAYERHOLM_FAKE_SHOPS holds the
// invented web and is read on every request: { search: { status, body, fail, byQuery: { "query": body } },
// pages: { "host/path": a page of shop-stub.mjs } }.
// DNS answers with a public address, so nothing leaves the machine and no real shop is asked.
import dns from 'node:dns/promises';
import https from 'node:https';
import fs from 'node:fs';
import { requestStub } from './shop-stub.mjs';

/** The invented web as it is now. @returns {{ search: any, pages: Record<string, any> }} */
const web = () => JSON.parse(fs.readFileSync(String(process.env.LAYERHOLM_FAKE_SHOPS), 'utf8'));
/** Every name is a public address. @returns {Promise<any>} */
dns.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
/** A shop answers from the file. */
https.request = /** @type {any} */ (requestStub((url) => web().pages[`${url.host}${url.pathname}`]));
const realFetch = globalThis.fetch;
/** The web search answers from the file, everything else as usual. @param {any} address @param {any} [options] @returns {Promise<Response>} */
globalThis.fetch = async (address, options) => {
  if (!String(address).startsWith('https://html.duckduckgo.com/')) return realFetch(address, options);
  const { search } = web();
  if (search.fail) throw new TypeError('fetch failed');
  const query = new URL(String(address)).searchParams.get('q') || '';
  const own = Object.entries(search.byQuery || {}).find(([part]) => query === part);
  return new Response(own ? String(own[1]) : search.body || '', { status: search.status || 200 });
};
