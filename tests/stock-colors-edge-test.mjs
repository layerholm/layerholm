// Stock with many spools: the list sorted along the colour gradient, the note on a colour that is only guessed from the name, and the own kind on the
// shopping list. 375 and 1280 px, light and dark.
import './offline.mjs';
import { ok, setFeatures } from './helpers.mjs';
import { startPrinterFarm } from './helpers-workshop.mjs';
import { APP_STARTED, requireEdge, edgeSession, screenShot } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const w = await startPrinterFarm('big'), call = w.call;
await setFeatures(call, { storage_rules: true });
/** Create a record and return it. @param {string} route @param {Record<string, any>} body */
const made = async (route, body) => (await call('POST', route, body)).body;
const guessed = await made('spools', { manufacturer: 'Aaa', material: 'PLA', color: 'Rot', weight_g: 1000 });
const known = await made('spools', { manufacturer: 'Aaa', material: 'PLA', color: 'Blau', color_hex: '#1d4ed8', weight_g: 1000 });
const kind = await made('own_kinds', { name: 'Für Kunden' });

/** The colour names of the big farm in the order of the gradient. */
const FLOW = ['Rot', 'Orange', 'Braun', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Violett', 'Pink', 'Weiß', 'Silber', 'Grau', 'Schwarz'];
/** Colour names of the groups per section, as shown. */
const SECTIONS = `(() => { const out = []; for (const el of document.querySelector('#stock-list').children) {
  if (el.matches('.section-title')) out.push([]); else if (el.matches('.group')) out.at(-1)?.push(el.querySelector('.name').textContent.trim()); }
  return out.filter((s) => s.length > 3); })()`;
/** @param {string[]} names */
const ordered = (names) => names.every((n, i) => !i || FLOW.indexOf(names[i - 1]) <= FLOW.indexOf(n));
const GUESS = 'Farbe aus dem Namen geschätzt';

/** Choose the gradient order, then reload. @param {any} page */
async function sorting(page) {
  await page.open('#stock', `document.querySelector('#f-sort')`);
  const before = await page.inPage(SECTIONS);
  ok(before.some((s) => !ordered(s)), 'by name the colours are not in the order of the gradient');
  await page.inPage(`(() => { const e = document.querySelector('#f-sort'); e.value = 'flow'; e.dispatchEvent(new Event('change')); })()`);
  await page.settled();
  const after = await page.inPage(SECTIONS);
  ok(after.length > 2 && after.every(ordered), `sorted along the gradient: ${after[0]?.join(', ')}`);
  await page.open('#stock', `document.querySelector('#stock-list .group')`);
  ok((await page.inPage(SECTIONS)).every(ordered) && await page.inPage(`document.querySelector('#f-sort').value`) === 'flow', 'the choice stays after a reload');
}

/** The text of the spool window. @param {any} page @param {number} id */
async function card(page, id) {
  await page.open('#stock', `${APP_STARTED} && state.spools.length > 600`);
  await page.inPage(`cardShow(state.spools.find((s) => s.id === ${id}))`);
  await page.waitFor(`document.querySelector('#modal .card-kv')`);
  return page.inPage(`document.querySelector('#modal').innerText`);
}

/** The note in the window, and none with the switch off. @param {any} page */
async function guess(page) {
  ok((await card(page, guessed.id)).includes(GUESS), 'colour from the name only: the window says so');
  ok(!(await card(page, known.id)).includes(GUESS), 'colour code set: no note');
  await setFeatures(call, { tidy_hints: false });
  ok(!(await card(page, guessed.id)).includes(GUESS), 'tidy hints off: no note');
  await setFeatures(call, { tidy_hints: true });
}

/** A new entry with an own kind shows it in the list. @param {any} page */
async function shopping(page) {
  await page.open('#purchase', `document.querySelector('#view .btn') && ${APP_STARTED}`);
  await page.inPage(`entryEdit({ kind: 'spool', qty: 1, wish: 0 })`);
  await page.waitFor(`document.querySelector('#modal select[name=custom_kind]')`);
  await page.inPage(`(() => { const m = document.querySelector('#modal'); m.querySelector('[name=material]').value = 'PLA';
    m.querySelector('[name=color]').value = 'Rot'; m.querySelector('[name=custom_kind]').value = '${kind.id}';
    m.querySelector('form').requestSubmit(); })()`);
  ok(await page.waitFor(`document.querySelector('#view').innerText.includes('Für Kunden')`), 'the shopping list names the kind of the entry');
}

await edgeSession('edge-stock-colors-', { H: w.s.H, stop: w.stop, log: w.s.log }, call, async (page, edge) => {
  await sorting(page);
  await guess(page);
  await shopping(page);
  await eachScreen(edge, async ({ tag, width }) => {
    const file = tag.replaceAll(' ', '-');
    await page.open('#stock', `document.querySelector('#stock-list .group')`);
    await page.check(tag, 'stock list', width);
    await screenShot(edge, `stock-flow-${file}`);
    await card(page, guessed.id);
    await page.check(tag, 'spool window', width);
    await screenShot(edge, `guess-card-${file}`);
    await page.open('#purchase', `document.querySelector('#view').innerText.includes('Für Kunden')`);
    await page.check(tag, 'shopping list', width);
    await page.shot(`shopping-kind-${file}`);
  });
});
