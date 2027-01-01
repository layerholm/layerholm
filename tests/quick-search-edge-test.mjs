// Quick search and keyboard shortcuts in headless Edge with real key events: Ctrl+K and „/“ open the search, arrows, Enter and Esc work,
// the keyboard returns, „?“ lists the shortcuts, „g l“ opens the stock. A barcode scanner (keys in a burst) sets nothing off, a field keeps its
// keys, pages that are switched off stay away. With EDGE_SHOTS=<folder> PNGs.
import './offline.mjs';
import { ok, waitUntil } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenSize, shotOf, runParts } from './edge-page.mjs';

requireEdge();
const { S, call } = await ownerServer();
await call('PUT', 'settings', { ui: { usage: 'selling', features: { projects: true } } });
for (let i = 0; i < 8; i++) await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color: `Rot ${i}`, weight_g: 1000 });
await call('POST', 'projects', { name: 'Rotor Ersatzteil' });
const PAUSE = 250;
/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CODES = { Escape: 27, Enter: 13, ArrowDown: 40, ArrowUp: 38 };

/** One real key. @param {any} page @param {string} key @param {number} [modifiers] 2 = Ctrl */
async function press(page, key, modifiers = 0) {
  const text = modifiers ? undefined : key === 'Enter' ? '\r' : key.length === 1 ? key : undefined;
  const windowsVirtualKeyCode = CODES[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
  await page.edge.dispatch('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, text, modifiers, windowsVirtualKeyCode });
  await page.edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key, modifiers, windowsVirtualKeyCode });
}
/** A person typing: a pause before and after each key. @param {any} page @param {string[]} keys */
async function human(page, keys) {
  for (const key of keys) {
    await sleep(PAUSE);
    await press(page, key);
  }
  await sleep(PAUSE);
}
/** A barcode scanner: everything at once, closed with Enter. @param {any} page @param {string} code */
async function scan(page, code) {
  await sleep(PAUSE);
  for (const key of [...code, 'Enter']) await press(page, key);
  await sleep(PAUSE * 2);
}
/** Id of the open window, '' without one. @param {any} page */
const openWindow = (page) => page.inPage("document.querySelector('dialog[open]')?.id || ''");
/** Titles of the hits. @param {any} page */
const titles = (page) => page.inPage("[...document.querySelectorAll('#quick-list [role=option] b')].map((b) => b.textContent)");
/** Hits whose picture is missing: an unknown name would stand there as a word. @param {any} page */
const withoutIcon = (page) => page.inPage("[...document.querySelectorAll('#quick-list .quick-i')].filter((i) => !i.querySelector('svg')).map((i) => i.textContent)");
/** Headings of the list. @param {any} page */
const groups = (page) => page.inPage("[...document.querySelectorAll('#quick-list [role=group]')].map((g) => g.getAttribute('aria-label'))");
/** Put text into the search field as typing does, and wait for this hit. */
async function search(page, text, hit) {
  await page.inPage(`(() => { const q = document.querySelector('#quick-q'); q.value = ${JSON.stringify(text)};
    q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  return page.waitFor(`[...document.querySelectorAll('#quick-list [role=option] b')].some((b) => b.textContent.includes(${JSON.stringify(hit)}))`);
}

/** Scanner and fields. @param {any} page */
async function quiet(page) {
  await page.open('#printer', "document.querySelector('.printer-nav')");
  for (const code of ['gl4006381333931', '/dp/B08XYZ', '?lid=12', 'g', '4006381gl']) {
    if (code === 'g') continue;
    await scan(page, code);
    const after = [await openWindow(page), await page.inPage('location.hash')];
    await page.inPage("(document.querySelector('#modal[open]')?.close(), true)"); // the app itself takes an unknown barcode
    ok(!after[0].startsWith('quick') && after[1].startsWith('#printer'), `scanner „${code}“ sets nothing off ${after}`);
  }
  await page.open('#stock', "document.querySelector('#view input[type=search]')");
  await page.inPage("(document.querySelector('#view input[type=search]').focus(), true)");
  await human(page, ['/', '?', 'g', 'd']);
  ok(await openWindow(page) === '' && await page.inPage("location.hash === '#stock' && document.querySelector('#view input[type=search]').value === '/?gd'"),
    'in a field the keys write');
}

/** Ctrl+K, arrows, Enter, Esc, focus. @param {any} page */
async function searchWindow(page) {
  await page.open('#purchase', "document.querySelector('#view > *')");
  await page.inPage("(document.querySelector('.tabbar a[data-tab=stock]').focus(), true)");
  await press(page, 'k', 2);
  ok(await page.waitFor("document.activeElement?.id === 'quick-q'"), 'Ctrl+K opens the search with the keyboard in the field');
  ok(await page.waitFor("document.querySelector('#quick-list [role=option]')"), 'an empty search offers the pages');
  ok(String(await withoutIcon(page)) === '', `each page has its picture (${await withoutIcon(page)})`);
  await shotOf(page.edge, 'quick-empty');
  await press(page, 'Escape');
  ok(await page.waitFor("!document.querySelector('#quick-dlg')") && await page.inPage("document.activeElement?.dataset.tab === 'stock'"), 'Esc closes, the keyboard is back');
  await human(page, ['/']);
  ok(await openWindow(page) === 'quick-dlg', '„/“ opens it too');
  ok(await search(page, 'Rot', 'Rotor Ersatzteil'), 'a project is found');
  const [heads, names] = [await groups(page), await titles(page)];
  ok(heads.includes('Rollen') && names.includes('Alle 8 Rollen im Lager zeigen'), `spools are found, the rest leads to the stock (${heads})`);
  ok(String(await withoutIcon(page)) === '', `each hit has its picture (${await withoutIcon(page)})`);
  await shotOf(page.edge, 'quick-hits');
  await press(page, 'ArrowDown');
  await press(page, 'ArrowUp');
  await press(page, 'ArrowUp');
  ok(await page.inPage(`document.querySelector('#quick-q').getAttribute('aria-activedescendant')
    === [...document.querySelectorAll('#quick-list [role=option]')].at(-1).id`), 'arrows mark a hit and wrap around');
}

/** Enter opens what is marked. @param {any} page the search window is open */
async function openHits(page) {
  await search(page, 'Drucker', 'Drucker');
  await press(page, 'Enter');
  ok(await page.waitFor("!document.querySelector('#quick-dlg') && location.hash.startsWith('#printer')"), 'Enter opens the marked page');
  await press(page, 'k', 2);
  ok(await search(page, 'Rot 3', 'Sunlu PLA Rot'), 'one spool');
  const first = (await titles(page))[0];
  await press(page, 'Enter');
  ok(await page.waitFor(`document.querySelector('#modal[open]')?.textContent.includes(${JSON.stringify(first.split(' ').slice(2).join(' '))})`), 'Enter on a spool opens its card');
  await press(page, 'Escape');
}

/** Shortcuts, overview, pages that are off, the switch. @param {any} page */
async function shortcuts(page) {
  await page.open('#purchase', "document.querySelector('#view > *')");
  await human(page, ['g', 'l']);
  ok(await page.waitFor("location.hash === '#stock'"), '„g l“ opens the stock');
  await human(page, ['g', 'd']);
  ok(await page.waitFor("location.hash === '#printer'"), '„g d“ opens the printers');
  await human(page, ['?']);
  ok(await openWindow(page) === 'quick-keys', '„?“ lists the shortcuts');
  ok(await page.inPage("/Strg\\+K oder \\//.test(document.querySelector('#quick-keys').textContent) && /g dann p/.test(document.querySelector('#quick-keys').textContent)"),
    'with all of them');
  await shotOf(page.edge, 'quick-keys');
  await press(page, 'Escape');
}

/** The line „Suchen“ in the menu on the PC. @param {any} page */
async function menuLine(page) {
  await screenSize(page.edge, 1280, 800);
  await page.open('#purchase', "document.querySelector('#view > *')");
  await page.inPage("(deviceSet('pc'), true)");
  const seen = "document.querySelector('.side-search')?.checkVisibility()";
  ok(await page.inPage(`${seen} && document.querySelector('.side-search kbd').textContent === 'Strg+K'`), 'PC: the menu offers the search');
  await shotOf(page.edge, 'quick-menu-1280');
  await page.inPage("(document.querySelector('.side-search').click(), true)");
  ok(await openWindow(page) === 'quick-dlg', 'a click on it opens the window');
  await shotOf(page.edge, 'quick-window-1280');
  await press(page, 'Escape');
  await page.inPage("(deviceSet('phone'), true)");
  ok(!await page.inPage(seen), 'the menu line is not on a phone');
}

/** Hint on the PC, a page that is off, the switch of the feature. @param {any} page */
async function offAndHint(page) {
  await screenSize(page.edge, 1280, 800);
  await page.open('#help', "document.querySelector('#help-q')");
  await page.inPage("(deviceSet('pc'), true)");
  ok(await page.inPage("document.querySelector('.quick-hint')?.checkVisibility()"), 'PC: the search field names Strg+K');
  await shotOf(page.edge, 'quick-hint-1280');
  await page.inPage("(deviceSet('phone'), true)");
  ok(!await page.inPage("document.querySelector('.quick-hint').checkVisibility()"), 'not on a phone');
  await call('PUT', 'settings', { ui: { features: { projects: false } } });
  await page.open('#purchase', "document.querySelector('#view > *')");
  await human(page, ['g', 'p']);
  ok(await page.inPage("location.hash === '#purchase'"), 'no shortcut to a page that is switched off');
  await human(page, ['/']);
  ok(!(await titles(page)).includes('Projekte') && await search(page, 'Rot', 'Rot 0') && !(await groups(page)).includes('Projekte'), 'and it is not listed');
  await press(page, 'Escape');
  await call('PUT', 'settings', { ui: { features: { quick_search: false } } });
  await page.open('#purchase', "document.querySelector('#view > *')");
  await press(page, 'k', 2);
  await human(page, ['/', '?', 'g', 'l']);
  ok(await openWindow(page) === '' && await page.inPage("location.hash === '#purchase'"), 'switched off: no key does anything');
  ok(await page.inPage("!document.querySelector('.side-search')"), 'and the menu has no line for it');
}

await edgeSession('edge-quick-', S, call, async (page, edge) => {
  page.edge = edge;
  await screenSize(edge, 375, 800);
  await runParts([() => quiet(page), () => searchWindow(page), () => openHits(page), () => shortcuts(page), () => menuLine(page), () => offAndHint(page)]);
});
