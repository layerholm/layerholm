// What a page says without being asked: an unused colour filter is not red, night mode stays red with readable pills, both filter rows end at
// one edge, the explanation for requests stands once. Real app, headless Edge at 375 and 1280 px, light and dark. EDGE_SHOTS=<folder>. Without Edge: skipped.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { APP_STARTED, edgeSession, requireEdge, screenSize } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { longNamesServer, pixelsOf, boxOf } from './long-names-data.mjs';

requireEdge();
const { S, call } = await longNamesServer();
await setFeatures(call, { overview: true, waiting_list: true, repairs: true, customers: true, sales_board: true, sealed: true, costs: true });

/** Open a route and wait until the element is there. @param {any} page @param {string} route @param {string} ready */
const open = async (page, route, ready) => {
  ok(await page.open(`#${route}`, `${APP_STARTED} && !!document.querySelector(${JSON.stringify(ready)})`), `${route} opens`);
  await page.settled();
};
/** Share of clearly red pixels, and how many colour families there are. @param {number[][]} pixels */
function colours(pixels) {
  const vivid = pixels.filter(([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 80);
  const families = new Set(vivid.map(([r, g, b]) => (r >= g && r >= b ? (g > 140 ? 'y' : 'r') : g >= b ? 'g' : 'b')));
  return { red: pixels.filter(([r, g, b]) => r > 150 && g < 90 && b < 90).length / pixels.length, families: families.size };
}

/** The colour field of a page: without a choice several colours, with a choice that colour. @param {any} page @param {any} edge */
async function colourField(page, edge, tag, width, route, id) {
  await open(page, route, id);
  if (width < 700) { await page.inPage("document.querySelector('.filt-btn')?.click(), 1"); await page.settled(); }
  await page.inPage(OPEN_MORE);
  await page.inPage(`document.querySelector('${id}').scrollIntoView({ block: 'center' }), 1`);
  const idle = colours(await pixelsOf(edge, await page.inPage(boxOf(id))));
  ok(idle.red < 0.45 && idle.families >= 3, `${tag} ${route}: no choice does not look red (${idle.red.toFixed(2)}, ${idle.families})`);
  await page.shot(`quiet-colour-${route}-${tag.replaceAll(' ', '-')}`);
  await page.inPage(`(() => { const p = document.querySelector('${id}'); p.value = '#2040c0'; p.dispatchEvent(new Event('change')); return 1; })()`);
  await page.settled();
  const chosen = colours(await pixelsOf(edge, await page.inPage(boxOf(id))));
  ok(chosen.families === 1, `${tag} ${route}: a chosen colour shows as itself (${chosen.families})`);
  await page.inPage(`(document.querySelector('${id}-off')?.click(), 1)`);
  await page.settled();
}

/** The color field of the stock page stands behind „Mehr Filter“. */
const OPEN_MORE = "(() => { const more = document.querySelector('#f-more'); if (more) more.open = true; return 1; })()";

/** Every row of the stock filters reaches the same right edge. @param {any} page @param {number} width */
async function filterRows(page, width) {
  await screenSize(page.edge, width, 900);
  await open(page, 'stock', '#f-col');
  await page.inPage(OPEN_MORE);
  const ends = await page.inPage(`(() => { const rows = new Map(); for (const e of document.querySelectorAll('.stock-find > *, .f-more-box > *')) { if (!e.offsetParent) continue;
    const r = e.getBoundingClientRect(), key = Math.round(r.top / 20); rows.set(key, Math.max(rows.get(key) || 0, Math.round(r.right))); } return [...rows.values()]; })()`);
  ok(Math.max(...ends) - Math.min(...ends) <= 2, `${width} px: filter rows end at one edge (${ends})`);
  await page.shot(`quiet-filters-${width}`);
}

/** In the page: where emojis are drawn, visible ones only. */
const EMOJIS = `(() => { const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { if (n.parentElement.closest('option, script, style') || !n.parentElement.checkVisibility()) continue;
    for (const m of n.data.matchAll(/\\p{Emoji_Presentation}|\\p{Extended_Pictographic}\\uFE0F|[\\u{1F300}-\\u{1FAFF}]/gu)) {
      const range = document.createRange(); range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const r = range.getBoundingClientRect();
      if (r.width > 4 && r.left >= 0 && r.right <= innerWidth) out.push({ sign: m[0], x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }); } }
  return out; })()`;
/** A pixel that is clearly green or blue. @param {number[]} pixel */
const foreign = ([r, g, b]) => g > r + 25 || b > r + 25;

/** Those of the found signs that show green or blue. @param {any} edge @param {any[]} found @returns {Promise<string[]>} */
async function colouredSigns(edge, found) {
  const out = [];
  for (const at of found) if ((await pixelsOf(edge, at)).some(foreign)) out.push(at.sign);
  return out;
}
/** Night mode: no emoji with green or blue in it, dots keep their colour. @param {any} page @param {any} edge @param {string} file */
async function nightSigns(page, edge, file) {
  const coloured = [];
  let seen = 0;
  for (const [route, ready] of [['stock', '#stock-list .card'], ['settings', '#view .card'], ['sales', '#view > *'], ['glance', '[data-tile]'],
    ['waiting', '.waiting-group'], ['printer', '.pr-pick'], ['more', '#view > *'], ['purchase', '#view > *'], ['wishes', '#w-list .item']]) {
    await open(page, route, ready);
    await page.inPage("(document.documentElement.dataset.style = 'night', 1)");
    // headings and buttons have drawn icons, so a page may show no emoji of its own: two coloured ones are put in to be looked at
    await page.inPage("(document.querySelector('#view').insertAdjacentHTML('afterbegin', '<p>🟢 🌍</p>'), 1)");
    await page.settled();
    const found = (await page.inPage(EMOJIS)).slice(0, 4);
    seen += found.length;
    coloured.push(...(await colouredSigns(edge, found)).map((sign) => `${route} ${sign}`));
    await page.shot(`quiet-night-${route}-${file}`);
  }
  ok(seen >= 18 && !coloured.length, `${file}: emojis stay red (${seen} seen; ${coloured.join(', ')})`);
  await open(page, 'stock', '#stock-list .dot');
  /** The filter on the first spool dot. */
  const dot = () => page.inPage("getComputedStyle(document.querySelector('#stock-list .dot')).filter");
  const before = await dot();
  await page.inPage("(document.documentElement.dataset.style = 'night', 1)");
  ok(!(await dot()).includes('sepia') && before === 'none', `${file}: spool dots are not tinted (${await dot()})`);
}

/** Contrast of two sRGB colours (WCAG). @param {number[]} a @param {number[]} b */
function contrast(a, b) {
  /** Relative luminance. */
  const lum = (c) => c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Night mode: the pills of the sales board are readable and red. @param {any} page @param {any} edge @param {string} file */
async function nightPills(page, edge, file) {
  await open(page, 'sales', '#view > *');
  await page.inPage(`(document.documentElement.dataset.style = 'night', document.querySelector('#view').insertAdjacentHTML('afterbegin', '<div class="card board-card card-pad">'
    + ['ok', 'open', 'due'].map((k) => '<p><span class="salesboard-pill ' + k + '" id="pill-' + k + '">15,00 € offen</span></p>').join('') + '</div>'), 1)`);
  for (const kind of ['ok', 'open', 'due']) {
    const pixels = await pixelsOf(edge, await page.inPage(boxOf(`#pill-${kind}`))), count = new Map();
    for (const p of pixels) count.set(String(p), (count.get(String(p)) || 0) + 1);
    const ground = [...count].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
    const text = await page.inPage(`getComputedStyle(document.querySelector('#pill-${kind}')).color.match(/[\\d.]+/g).slice(0, 3).map(Number)`);
    ok(contrast(text, ground) >= 4.5 && !foreign(ground), `${file}: pill ${kind} ${contrast(text, ground).toFixed(2)}:1 on ${ground}`);
  }
}

/** Requests: the explanation stands once, above the cards. @param {any} page @param {string} tag @param {string} file */
async function explanation(page, tag, file) {
  await open(page, 'wishes', '#w-list .item');
  const found = await page.inPage(`(() => { const all = [...document.querySelectorAll('#view *')].filter((e) => !e.children.length && e.textContent === 'Als Projekt annehmen'
    && !e.closest('button')); return { n: all.length, above: !!all[0] && !all[0].closest('[id^=wish-card-]') }; })()`);
  ok(found.n === 1 && found.above, `${tag}: explanation once (${JSON.stringify(found)})`);
  await page.shot(`quiet-wishes-${file}`);
}

await edgeSession('edge-quiet-', S, call, async (page, edge) => {
  await eachScreen(edge, async ({ tag, width, dark }) => {
    const file = `${width}-${dark ? 'dark' : 'light'}`;
    await colourField(page, edge, tag, width, 'stock', '#f-col');
    await colourField(page, edge, tag, width, 'colors', '#fp-col');
    await explanation(page, tag, file);
    await nightSigns(page, edge, file);
    await nightPills(page, edge, file);
    await page.inPage('(delete document.documentElement.dataset.style, 1)');
  });
  for (const width of [800, 1280, 1920]) await filterRows({ ...page, edge }, width);
});
