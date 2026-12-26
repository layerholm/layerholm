// No normal word is torn apart: every page of the app and a sample of opened dialogs in Edge (headless, 127.0.0.1 only) at 375 and 1280 px with the
// example data. A word of up to 26 characters that stands on two lines is a layout fault: the box is too narrow or breaks inside words
// (overflow-wrap: anywhere, word-break). Long values are covered by tests/long-values-edge-test.mjs. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { allRoutes, overflowOn, settled } from './edge-cdp.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

requireEdge();
const S = await startServer({});
const call = client(S.H);

/** In the page: unfold everything, then list the words that stand on two lines, each with the boxes around it. */
const TORN = `(() => {
  document.querySelectorAll('details').forEach((d) => { d.open = true; });
  const root = document.querySelector('#modal[open]') || document.body, found = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const el = node.parentElement;
    if (!el || !el.checkVisibility() || el.closest('script,style,code,pre,textarea')) continue;
    for (const m of node.data.matchAll(/[A-Za-zÄÖÜäöüß0-9.,„“:€%()]+/g)) {
      if (m[0].length < 2 || m[0].length > 26) continue;
      const range = document.createRange();
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top));
      if (tops.length < 2 || Math.max(...tops) - Math.min(...tops) <= 6) continue;
      const chain = [];
      for (let e = el; e && chain.length < 4; e = e.parentElement) {
        const id = e.id ? '#' + e.id : '', classes = e.className ? '.' + String(e.className).trim().split(/\\s+/).join('.') : '';
        chain.push(e.tagName.toLowerCase() + id + classes + ' ' + Math.round(e.getBoundingClientRect().width));
      }
      found.push(m[0] + ' (' + chain.join(' in ') + ')');
    }
  }
  return JSON.stringify([...new Set(found)]);
})()`;

/** Pages whose first "+" button opens a form. */
const FORMS = ['stock', 'small-parts', 'hotends', 'plates', 'empty-spools', 'customers', 'projects', 'costs', 'purchase', 'printer'];
const GROUPS = ['account', 'look', 'printers', 'power', 'stock', 'purchase', 'costs', 'notify', 'ai', 'backup', 'libset', 'interface', 'features'];
const READY = "document.readyState === 'complete' && !!document.querySelector('#view')?.children.length";

/**
 * Torn words and overflow of what is open now.
 * @param {any} edge
 * @param {number} width
 * @param {string} what
 * @param {string[]} bad collects the findings
 * @returns {Promise<void>}
 */
async function measure(edge, width, what, bad) {
  for (const word of JSON.parse(await edge.evalInPage(TORN))) bad.push(`${what}: ${word}`);
  const wide = await overflowOn(edge, width);
  if (wide) bad.push(`${what}: ${wide}`);
}

/** Open a route and wait until it is drawn. @param {any} page @param {string} route @returns {Promise<void>} */
async function show(page, route) {
  await page.open(`#${route}`, READY);
  await page.waitFor("!document.querySelector('.loading, .spinner')");
}

/** The roll card and the forms behind the "+" buttons. @param {any} page @param {any} edge @param {number} width @param {number} spool @returns {Promise<void>} */
async function dialogs(page, edge, width, spool) {
  const bad = [];
  let opened = 0;
  await page.open(`#spool?id=${spool}`, "!!document.querySelector('#modal[open] [data-card]')");
  await measure(edge, width, 'Rollenkarte', bad);
  await page.shot(`words-card-${width}`);
  for (const route of FORMS) {
    await show(page, route);
    await edge.evalInPage("[...document.querySelectorAll('#view button, header button')].find((b) => /^\\s*[+＋]/.test(b.textContent))?.click()");
    await settled(edge); // a window that the button opens is there when the page is quiet
    if (!await edge.evalInPage("!!document.querySelector('#modal[open]')")) continue;
    opened += 1;
    await measure(edge, width, `Fenster auf #${route}`, bad);
    await page.shot(`words-form-${route}-${width}`);
  }
  ok(opened >= 6, `${width} px: ${opened} Formulare geöffnet`);
  ok(!bad.length, `${width} px: Rollenkarte und Formulare ohne zerrissene Wörter und Überlauf${bad.length ? `\n  ${bad.join('\n  ')}` : ''}`);
}

/** Every page at one width. @param {any} page @param {any} edge @param {string[]} routes @param {number} width @returns {Promise<void>} */
async function sweep(page, edge, routes, width) {
  const bad = [];
  for (const route of routes) {
    await show(page, route);
    await measure(edge, width, `#${route}`, bad);
    await page.shot(`words-${route.replace(/[^a-z0-9-]/gi, '_') || 'home'}-${width}`);
  }
  ok(!bad.length, `${width} px: ${routes.length} Seiten ohne zerrissene Wörter und Überlauf${bad.length ? `\n  ${bad.join('\n  ')}` : ''}`);
}

/** The measurement has to see a torn word: with the former rule "break anywhere" it must report some. @param {any} page @param {any} edge @returns {Promise<void>} */
async function counterCheck(page, edge) {
  await show(page, 'settings');
  await edge.evalInPage("document.querySelectorAll('main *').forEach((e) => e.style.setProperty('overflow-wrap', 'anywhere'))");
  const torn = JSON.parse(await edge.evalInPage(TORN));
  ok(torn.length > 0, `Gegenprobe: mit „overflow-wrap: anywhere“ findet die Messung zerrissene Wörter (${torn.length})`);
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
  await call('POST', 'demo/seed', { mixed: true });
  const spool = (await call('GET', 'spools')).body[0].id;
  const routes = ['', ...allRoutes(), ...GROUPS.map((g) => `settings?g=${g}`)];
  await edgeSession('edge-words-', S, call, async (page, edge) => {
    for (const width of [375, 1280]) {
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      await sweep(page, edge, routes, width);
      await dialogs(page, edge, width, spool);
      if (width === 375) await counterCheck(page, edge);
    }
  });
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stop();
}
