// The drawing of completely empty main pages in headless Edge: one quiet drawing (hidden from screen readers) above the sentence, one main button where the
// page has a first step of its own; nothing of it for a search without a hit. With EDGE_SHOTS=<folder> PNGs at 375 and 1280, light and dark.
import './offline.mjs';
import { ok } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, shotOf, runParts } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await call('PUT', 'settings', { ui: { usage: 'selling', features: { board: true, projects: true, queue: true, library: true, product_stock: true, print_archive: true } } });
/** Route, short name, words of the sentence. */
const PAGES = [['stock', 'stock', 'Lager ist noch leer'], ['printer', 'printer', 'Noch kein Drucker'], ['printer?t=queue', 'queue', 'Nichts geplant'],
  ['projects', 'projects', 'Noch keine Projekte'], ['printer?t=history', 'history', 'Noch keine Drucke'], ['purchase', 'purchase', 'ist leer'],
  ['library', 'library', 'Noch keine Modelle'], ['products', 'products', 'Noch keine Produkte'], ['archive', 'archive', 'Druckdateien zum Nachdrucken']];
const SEEN = `(() => { const box = [...document.querySelectorAll('#view .start-empty')].find((b) => b.checkVisibility());
  if (!box) return null;
  const art = box.querySelector('svg.il-stack');
  return { words: box.innerText, hidden: art?.getAttribute('aria-hidden'), size: Math.round(art.getBoundingClientRect().width),
    drawings: document.querySelectorAll('#view .il-stack').length }; })()`;

/** One page at one screen. @param {any} page @param {string} tag @param {string[]} entry */
async function empty(page, tag, [route, name, words]) {
  await page.open(`#${route}`, "document.querySelector('#view .start-empty')");
  await page.settled();
  const seen = await page.inPage(SEEN);
  ok(seen?.words.includes(words) && seen.hidden === 'true' && seen.size === 112 && seen.drawings === 1, `${tag} ${name}: drawing and sentence (${JSON.stringify(seen)})`);
  await shotOf(page.edge, `empty-${name}-${tag.replaceAll(' ', '')}`);
}

/** A search without a hit and a filled page show no drawing. @param {any} page */
async function notThere(page) {
  await page.open('#projects', "document.querySelector('#pj-q')");
  await page.inPage(`(() => { const q = document.querySelector('#pj-q'); q.value = 'zzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  ok(await page.waitFor("/Kein Projekt passt/.test(document.querySelector('#pj-list').innerText)") && !await page.inPage("document.querySelector('#view .il-stack')"),
    'a search without a hit: no drawing');
  await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: 'Rot', weight_g: 1000 });
  await page.open('#stock', "document.querySelector('#view .card')");
  await page.settled();
  ok(!await page.inPage("document.querySelector('#view .il-stack')"), 'a filled stock: no drawing');
}

await edgeSession('edge-empty-', S, call, async (page, edge) => {
  page.edge = edge;
  const only = process.argv[2];
  const chosen = PAGES.filter((p) => !only || only.split(',').includes(p[1]));
  await runParts([...chosen.map((entry) => () => eachScreen(edge, ({ tag }) => empty(page, tag, entry))), () => notThere(page)]);
});
