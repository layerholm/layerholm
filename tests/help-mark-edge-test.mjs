// The mark on the place the help leads to (jump-page.js, settings-jump.js): seen in light and dark and in every style, still without
// movement when asked for, focus on the place, no shift of the page, gone at a tap or a key, never under the sticky header or footer.
// EDGE_SHOTS=<folder> writes pictures of what is on the screen.
import fs from 'node:fs';
import path from 'node:path';
import { ok } from './helpers.mjs';
import { freshEdgeApp } from './edge-app.mjs';
import { edgeSession, screenSize } from './edge-page.mjs';

const PHONE = { width: 375, height: 700 }, DESK = { width: 1280, height: 800 };
const STYLES = ['', 'compact', 'contrast', 'glass', 'layerholm', 'mac', 'material', 'night', 'paper', 'win', 'workshop'];
/** Places low on their page or behind a folded area. */
const PLACES = ['#costs?f=add-exp', '#settings?g=account&f=acc-https', '#settings?g=backup&f=api-settings', '#maintenance?f=m-add', '#stock?f=page'];
/** How long the mark stays at least while it is looked at (it goes after 3 s). */
const LOOK_MS = 1200;

const MARKED = "document.querySelector('.jump-target')";

/** Where the marked place is, against the sticky header and footer, and where the focus is. */
const PLACE = `(() => { const el = ${MARKED}, box = el.getBoundingClientRect(), bar = document.querySelector('.tabbar').getBoundingClientRect();
  const foot = bar.top > innerHeight / 2 ? bar.top : innerHeight;
  return { top: box.top, bottom: box.bottom, height: box.height, head: Math.max(0, document.querySelector('.topbar').getBoundingClientRect().bottom), foot,
    focus: el === document.activeElement || el.contains(document.activeElement) || document.activeElement.contains(el) && document.activeElement !== document.body }; })()`;

/** Contrast of the outline against the page background, and its width, with the animation held still. */
const OUTLINE = `(() => { const el = ${MARKED}; el.style.animation = 'none';
  const style = getComputedStyle(el), rgb = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1);
    return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); }, light = (c) => rgb(c).map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const back = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || getComputedStyle(document.body).backgroundColor;
  const [a, b] = [light(style.outlineColor), light(back)].sort((x, y) => y - x), result = { width: style.outlineWidth, line: style.outlineStyle,
    ratio: (a + 0.05) / (b + 0.05) };
  el.style.animation = ''; return result; })()`;

/** Lead to an address from the start page and wait for the mark. */
async function lead(page, address) {
  await page.inPage(`document.querySelectorAll('.jump-target').forEach((e) => e.classList.remove('jump-target')); location.hash = '#more'; true`);
  await page.waitFor(`location.hash === '#more' && !!document.querySelector('#view .card')`);
  await page.inPage(`jumpGo(${JSON.stringify(address)}); true`);
  await page.waitFor(`!!${MARKED}`);
  await page.inPage(`new Promise((r) => setTimeout(r, ${LOOK_MS}))`);
}

/** A picture of what is on the screen only (not the whole page, as edgeShot takes it), when EDGE_SHOTS is set. */
const picture = async (edge, name, dir = process.env.EDGE_SHOTS) => dir && edge.dispatch('Page.captureScreenshot', { format: 'png' })
  .then((png) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${name}.png`), png.data, 'base64'); });

/** Switch the page to light or dark and to a style. */
const theme = (page, name, style) => page.inPage(`(() => { const r = document.documentElement; r.dataset.theme = '${name}';
  if ('${style}') r.dataset.style = '${style}'; else delete r.dataset.style; return true; })()`);

/** Pictures of the place in light and dark. */
async function pictures(page, edge, name) {
  for (const look of ['light', 'dark']) {
    await theme(page, look, '');
    await picture(edge, `${look}-${name}`);
  }
  await theme(page, 'light', '');
}

/** Each place at one screen size: clear of header and footer, with the focus. */
async function places(page, edge, size) {
  for (const [nr, address] of PLACES.entries()) {
    await lead(page, address);
    const at = await page.inPage(PLACE), tag = `${size.width} px ${address}`;
    ok(at.top >= at.head - 1 && at.bottom <= Math.max(at.foot + 1, at.head + at.height + 12), `${tag}: clear of header and footer ${JSON.stringify(at)}`);
    ok(at.focus, `${tag}: the focus is on the place`);
    if (nr < 3) await pictures(page, edge, `${size.width}-${nr}`);
  }
}

/** The frame in every look. */
async function looks(page) {
  await lead(page, '#costs?f=add-exp');
  for (const look of ['light', 'dark']) {
    for (const style of STYLES) {
      await theme(page, look, style);
      // a fresh mark for every look, measured in the same step: the old one goes after a moment
      const line = await page.inPage(`(document.querySelector('#add-exp').classList.add('jump-target'), ${OUTLINE})`);
      ok(line.line === 'solid' && line.width === '3px' && line.ratio >= 3, `${look} ${style || 'standard'}: frame 3 px, contrast ${line.ratio.toFixed(1)}`);
    }
  }
  await theme(page, 'light', '');
}

/** How the mark goes away, and without movement. */
async function goes(page, edge) {
  const box = `(() => { const r = document.querySelector('#add-exp').getBoundingClientRect(); return [r.x, r.y + scrollY, r.width, r.height].map(Math.round).join(); })()`;
  await lead(page, '#costs?f=add-exp');
  const before = await page.inPage(box);
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', text: 'a' });
  ok(await page.inPage(`!${MARKED}`), 'a key takes the mark away');
  ok(await page.inPage(box) === before, 'the place does not move when the mark goes');
  await lead(page, '#costs?f=add-exp');
  await page.inPage(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); true`);
  ok(await page.inPage(`!${MARKED}`), 'a tap takes the mark away');
  await lead(page, '#costs?f=add-exp');
  ok(await page.inPage(`getComputedStyle(${MARKED}).animationName`) !== 'none', 'with movement allowed the mark fades');
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  ok(await page.inPage(`getComputedStyle(${MARKED}).animationName`) === 'none', 'with reduced motion the mark stands still');
  ok(await page.inPage(`new Promise((r) => setTimeout(() => r(!${MARKED}), 3200))`), 'after 3 seconds the mark is gone'); // the time itself is tested
  ok(await page.inPage(`!document.querySelector('[data-jump-tab], #add-exp[tabindex]')`), 'the borrowed tabindex is given back');
  await lead(page, '#settings?g=power&f=power_price');
  ok(await page.waitFor('scrollY > 0'), 'the settings are scrolled to the place');
  await page.inPage('new Promise((r) => setTimeout(r, 1000))'); // the soft scroll and the first correction are over
  ok(await page.inPage("scrollTo({ top: 0, behavior: 'instant' }); new Promise((r) => setTimeout(() => r(scrollY === 0), 600))"), // 600 ms = four rounds of the correction
    'whoever moves on with the scroll bar is not pulled back');
}

const { app, call } = await freshEdgeApp();
await call('POST', 'demo/seed', { mixed: true });
await call('PUT', 'settings', { liability_confirmed: true }); // the demo sells: without this a question lies over the page
await edgeSession('edge-mark-', app, call, async (page, edge) => {
  await screenSize(edge, PHONE.width, PHONE.height);
  await page.open('#more', "typeof jumpGo === 'function' && !!document.querySelector('#view .card')");
  await places(page, edge, PHONE);
  await looks(page);
  await goes(page, edge);
  await screenSize(edge, DESK.width, DESK.height);
  await places(page, edge, DESK);
});
