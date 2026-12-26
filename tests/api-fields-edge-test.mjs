// The pages of the app and of the guest gateway read only fields that somebody produces: every answer is watched while the pages load (a wrapper
// records which fields the page asks for and whether they are there). A field that no answer carried must at least be named somewhere in the server
// code; if not, the reader and the producer have drifted apart (renamed field).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './offline.mjs';
import { ok, invoiceSetup, setFeatures } from './helpers.mjs';
import { startWithApp, setupConnected, guestInvite } from './gateway-helpers.mjs';
import { requireEdge, waitInPage } from './edge-page.mjs';
import { edgeBegin, edgeCookie, edgeStop } from './edge-cdp.mjs';
import { walkSource } from '../tools/source-walk.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'layerholm');

/**
 * Runs in the page before its scripts: every parsed answer records, per address and path, whether a field asked for was there. It also notes in
 * `__quiet` since when no request is open.
 */
function trackPage() {
  const seen = /** @type {any} */ (window).__seen = {}, fetched = new Map();
  const PLAIN = new Set(['then', 'toJSON', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']);
  /** Numbers in a path are all the same field. @param {string} k */
  const step = (k) => (/^\d/.test(k) ? '#' : k);
  /** Note one access. @param {any} target @param {string} k @param {string} at */
  const record = (target, k, at) => {
    if (PLAIN.has(k) || (Array.isArray(target) && (k === 'length' || k in Array.prototype || /^\d+$/.test(k)))) return;
    const entry = seen[`${at}.${step(k)}`] || (seen[`${at}.${step(k)}`] = { there: false, field: k });
    if (k in target) entry.there = true;
  };
  /** Watch a parsed value. @param {any} value @param {string} at @returns {any} */
  const wrap = (value, at) => (!value || typeof value !== 'object' ? value : new Proxy(value, { get(target, k) {
    if (typeof k === 'symbol') return target[k];
    record(target, k, at);
    const inner = target[k];
    return inner && typeof inner === 'object' ? wrap(inner, at + (Array.isArray(target) ? '[]' : `.${step(k)}`)) : inner;
  } }));
  watchAnswers(wrap, fetched);
}

/** The ways an answer is read: json(), or text() with JSON.parse (the guest pages). @param {(v: any, at: string) => any} wrap @param {Map<string, string>} fetched */
function watchAnswers(wrap, fetched) {
  const raw = Response.prototype.json, rawText = Response.prototype.text, rawParse = JSON.parse;
  /** Address of an answer without its numbers. @param {Response} r */
  const where = (r) => new URL(r.url).pathname.replace(/\/\d+/g, '/#');
  /** As usual, watched. @this {Response} */
  Response.prototype.json = async function () { return wrap(await raw.call(this), where(this)); };
  /** As usual, kept to recognize it in JSON.parse. @this {Response} */
  Response.prototype.text = async function () { const t = await rawText.call(this); fetched.set(t, where(this)); return t; };
  JSON.parse = (t, r) => (fetched.has(t) ? wrap(rawParse(t, r), fetched.get(t)) : rawParse(t, r));
  // a watched value cannot be cloned as it is
  const clone = window.structuredClone;
  window.structuredClone = (x) => (x && typeof x === 'object' ? rawParse(JSON.stringify(x)) : clone(x));
}

/** Runs in the page: `__quiet` is the moment since which no request has been open. */
function watchQuiet() {
  const w = /** @type {any} */ (window), ask = window.fetch.bind(window);
  w.__quiet = Date.now();
  let open = 0;
  /** The app's requests, counted. @param {Parameters<typeof fetch>} a */
  window.fetch = async (...a) => {
    open += 1; w.__quiet = Infinity;
    try { return await ask(...a); } finally { open -= 1; if (!open) w.__quiet = Date.now(); }
  };
}

/** Fields a page stores itself and gets back unchanged: the server never names them. */
const PAGE_OWN = /^\/api\/(settings\.ui\.|comfort\/charttypes\.types\.)|\.(wish_suggestion|invoice_next)$/; // the last two are set by the edit window
/** Told to the page only once the secret is set, under a name built from it (`<name>_set`, lib/core/settings.js). */
const UNSET_SECRETS = new Set(['fritz_pass_set', 'ha_token_set']);
/** Every word of the server code: app, shared and gateway. */
const produced = new Set(['lib', 'shared', 'gateway/lib', 'server.js', 'gateway/server.js'].flatMap((p) => {
  const full = path.join(ROOT, p);
  return fs.statSync(full).isDirectory() ? walkSource(full).filter((f) => f.endsWith('.js')) : [full];
}).flatMap((f) => fs.readFileSync(f, 'utf8').match(/[A-Za-z_]\w*/g) || []));

/** Routes of the app that are visited. */
const APP_PAGES = ['stock', 'small-parts', 'nozzles', 'plates', 'empty-spools', 'accessories', 'ams', 'printer', 'printer?t=history', 'purchase', 'inflow',
  'goods-receipt', 'order-mail', 'library', 'wishes', 'guests', 'archive', 'colors', 'calibration', 'profile', 'analysis', 'print-statistics', 'costs',
  'power', 'year-review', 'monthreview', 'badges', 'projects', 'calculator', 'calculation', 'board', 'calendar', 'maintenance', 'repairs', 'invoices',
  'dunnings', 'customers', 'stocktaking', 'humidity', 'status', 'log', 'help', 'pdfs', 'more', 'settings'];

/**
 * Open each address, unfold everything, open the first row of a list, and collect what the page asked for.
 * @param {any} edge
 * @param {string[]} urls
 * @returns {Promise<Map<string, { there: boolean, field: string }>>}
 */
async function visit(edge, urls) {
  const all = new Map();
  const quiet = 'window.__quiet !== undefined && Date.now() - window.__quiet > 400';
  for (const url of urls) {
    await edge.dispatch('Page.navigate', { url: 'about:blank' });
    await edge.dispatch('Page.navigate', { url });
    await waitInPage(edge, `document.body.innerText.trim().length > 20 && ${quiet}`);
    await edge.evalInPage("document.querySelectorAll('details').forEach((d) => { d.open = true; }); window.__quiet = Date.now()");
    await waitInPage(edge, quiet);
    await edge.evalInPage("document.querySelector('#view .item, #view .card[data-id], #view tbody tr, .wish')?.click(); window.__quiet = Date.now()");
    await waitInPage(edge, quiet);
    for (const [key, e] of Object.entries(JSON.parse(await edge.evalInPage('JSON.stringify(window.__seen || {})')))) {
      const old = all.get(key);
      all.set(key, { there: e.there || !!old?.there, field: e.field });
    }
  }
  return all;
}

/** Sample data with a document and a guest with a wish. @param {any} h @returns {Promise<string>} session cookie of the guest */
async function seed(h) {
  const { call, guest } = h;
  await setupConnected(h, setFeatures);
  await call('POST', 'demo/seed', { mixed: true });
  await invoiceSetup(call);
  const customer = await call('POST', 'customers', { name: 'Anna Alt', street: 'A 1', zip: '11111', city: 'Ort' });
  const project = await call('POST', 'projects', { name: 'Ring' });
  await call('PUT', `projects/${project.body.id}`, { name: 'Ring', customer_id: customer.body.id, price_agreed: 100, stage: 'delivered' });
  await call('POST', `invoices/project/${project.body.id}`, {});
  const invited = await guestInvite(call, guest, 'Gast Eins');
  await guest('POST', '/api/wishes', { title: 'Vase', material: 'PLA', colors: [{ name: 'Rot', hex: '#ff0000' }], quantity: 1 }, invited.cookie);
  ok(await h.waitUntil(async () => !!(await h.appWish('Vase'))), 'der Wunsch des Gasts ist in der App');
  return invited.cookie;
}

/** Report the fields nobody produces. @param {string} name @param {Map<string, { there: boolean, field: string }>} seen @param {number} least expected number of fields */
function judge(name, seen, least) {
  /** A plain field name that neither an answer carried nor the server names. @param {[string, { there: boolean, field: string }]} entry */
  const nobody = ([key, e]) => !e.there && !PAGE_OWN.test(key) && /^[A-Za-z_]\w*$/.test(e.field) && !produced.has(e.field) && !UNSET_SECRETS.has(e.field);
  const drifted = [...seen].filter(nobody).map(([key]) => key);
  const named = drifted.length ? `: ${drifted.join(', ')}` : '';
  ok(seen.size > least && !drifted.length, `${name}: ${seen.size} gelesene Felder, jedes kommt aus einer Antwort oder dem Servercode${named}`);
}

requireEdge();
const h = await startWithApp('lh-fields-');
let edge, start;
try {
  const cookie = await seed(h);
  ({ start, edge } = await edgeBegin('edge-fields-'));
  const source = `${trackPage}\n${watchAnswers}\n${watchQuiet}\ntrackPage(); watchQuiet();`;
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source });
  await edgeCookie(edge, h.call.jar.a, h.app.H);
  judge('App', await visit(edge, APP_PAGES.map((r) => `${h.app.H}/#${r}`)), 500);
  await edgeCookie(edge, cookie, h.gateway.G);
  judge('Gast-Pforte', await visit(edge, [`${h.gateway.G}/`, `${h.gateway.G}/#new`]), 20);
} catch (err) {
  ok(false, `error: ${/** @type {Error} */ (err).stack}`);
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await h.stopServers();
}
