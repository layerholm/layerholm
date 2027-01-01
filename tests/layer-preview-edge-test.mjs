// Layer preview in the browser: the button „Schichten“ in queue, library and print archive, the controls of the window and what they draw,
// at 375 and 1280 px, light and dark, also for the account that may only look. Screenshots: EDGE_SHOTS=<folder>.
import './offline.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, client } from './helpers.mjs';
import { ownerServer, requireEdge, edgeSession, screenShot, userActions, declineQuestions } from './edge-page.mjs';
import { edgeClean, eachScreen, edgeCookie } from './edge-cdp.mjs';
import { showpiece, sliced3mf, bambu } from './layer-files.mjs';

requireEdge();
const { S, call } = await ownerServer();
const RAW = 'application/octet-stream';
await call('PUT', 'settings', { ui: { features: { queue: true, library: true, archive: true } } });
const FILE = sliced3mf([showpiece(60), bambu(3)]);
await call('POST', 'planned/upload?name=ring.gcode.3mf', FILE, 'a', RAW);
await call('POST', 'library/upload?name=ring.gcode.3mf', FILE, 'a', RAW);
fs.mkdirSync(path.join(S.data, 'archive'), { recursive: true });
fs.writeFileSync(path.join(S.data, 'archive', 'ring.gcode'), showpiece(12));
const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
db.prepare("INSERT INTO prints (name, date, duration_s, success, grams, cost_total, file_name) VALUES ('Ring', '2026-12-01', 600, 1, 5, 1, 'ring.gcode')").run();
db.close();

const PLACES = [['queue', '#printer?t=queue', 60], ['library', '#library', 60], ['archive', '#archive', 12]];
let page;
const { run, click, type } = userActions(() => page);
/** Text below the drawing. */
const at = () => page.inPage(`document.querySelector('#layers-at').textContent`);
/** A fingerprint of the drawing: how many dots are painted and their colours. */
const drawing = () => page.inPage(`(() => { const c = document.querySelector('#layers-cv'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let painted = 0, red = 0, blue = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { painted++; red += d[i]; blue += d[i + 2]; } return [painted, red, blue].join(); })()`);
/** Wait until the drawing differs from `before`. @param {string} before @param {string} what */
async function changed(before, what) {
  ok(await page.waitFor(`true`), what);
  let now = await drawing();
  for (let n = 0; n < 100 && now === before; n++) { await page.settled(); now = await drawing(); }
  ok(now !== before, `${what}: the drawing changes`);
  return now;
}

/** Is the first element of a selector on screen? @param {string} selector */
const visible = (selector) => page.inPage(`document.querySelector('${selector}').getClientRects().length > 0`);

/** Open the page of a place and its preview. @param {string} route @param {number} count layers */
async function open(route, count) {
  const card = route === '#library';
  await page.open(route, `!!document.querySelector('${card ? '[data-lib]' : '[data-layers]'}')`);
  await page.settled();
  if (card) {
    await click('[data-lib]');
    ok(await page.waitFor(`!!document.querySelector('dialog [data-layers]')`), 'the model window has the button');
  }
  ok(await visible('[data-layers]'), `${route}: the button „Schichten“ can be seen`);
  await click('[data-layers]');
  ok(await page.waitFor(`document.querySelector('#layers-at')?.textContent.startsWith('Schicht 1 von ${count}, 0,20 mm')`), `${route}: first layer of ${count}`);
  await page.waitFor(`!!document.querySelector('#layers-legend span')`);
}

/** Every control once. @param {string} tag */
async function controls(tag) {
  const first = await drawing();
  ok(Number(first.split(',')[0]) > 2000, `${tag}: something is drawn (${first})`);
  await click('#layers-next');
  ok((await at()).startsWith('Schicht 2 von 60, 0,40 mm'), `${tag}: next (${await at()})`);
  let now = await changed(first, `${tag}: next layer`);
  await click('#layers-prev');
  ok((await at()).startsWith('Schicht 1 von 60') && await page.inPage(`document.querySelector('#layers-prev').disabled`), `${tag}: back, and no further`);
  await type('#layers-range', '30');
  ok((await at()).startsWith('Schicht 30 von 60, 6,00 mm'), `${tag}: slider (${await at()})`);
  now = await changed(first, `${tag}: slider`);
  await type('#layers-mode', 'kind');
  ok(/Wand.*Füllung.*Stütze.*Primetower/s.test(await page.inPage(`document.querySelector('#layers-legend').textContent`)), `${tag}: legend of the kinds`);
  now = await changed(now, `${tag}: colours by kind`);
  await click('#layers-travel');
  now = await changed(now, `${tag}: travel moves`);
  await run(`document.querySelector('#layers-cv').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 100, clientY: 300, cancelable: true }))`);
  now = await changed(now, `${tag}: zoom`);
  await click('#layers-fit');
  await changed(now, `${tag}: whole view again`);
  await run(`document.querySelector('#layers-next').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  ok((await at()).startsWith('Schicht 31 von 60'), `${tag}: arrow key (${await at()})`);
}

/** Drag and pinch with two fingers. @param {string} tag */
async function fingers(tag) {
  /** A finger: pointer event at a place of the drawing. */
  const send = (kind, id, x, y) => run(`(() => { const c = document.querySelector('#layers-cv'), r = c.getBoundingClientRect();
    c.setPointerCapture = () => {}; c.dispatchEvent(new PointerEvent('${kind}', { pointerId: ${id}, clientX: r.left + ${x}, clientY: r.top + ${y}, bubbles: true })); })()`);
  let now = await drawing();
  await send('pointerdown', 1, 100, 100);
  await send('pointermove', 1, 140, 130);
  now = await changed(now, `${tag}: drag`);
  await send('pointerdown', 2, 200, 130);
  await send('pointermove', 2, 290, 130);
  await changed(now, `${tag}: two fingers`);
  await send('pointerup', 1, 140, 130);
  await send('pointerup', 2, 290, 130);
}

/** The window on one screen size. @param {any} edge @param {{ tag: string, width: number }} screen */
async function screen(edge, { tag, width }) {
  const file = tag.replaceAll(' ', '-');
  const asked = await declineQuestions(page);
  for (const [name, route, count] of PLACES) {
    await open(route, /** @type {number} */ (count));
    await edgeClean(edge, ok, `${tag}: ${name}`, width);
    await screenShot(edge, `layers-${name}-${file}`);
    if (name === 'queue') {
      await controls(tag);
      await fingers(tag);
      await edgeClean(edge, ok, `${tag}: after the controls`, width);
      await screenShot(edge, `layers-kinds-${file}`);
      await type('#layers-plate', '2');
      ok(await page.waitFor(`document.querySelector('#layers-at').textContent.startsWith('Schicht 1 von 3')`), `${tag}: second plate`);
      await screenShot(edge, `layers-plate2-${file}`);
    }
    await declineQuestions(page);
    await click('#layers-win [data-close]');
    ok(await page.inPage(`!document.querySelector('#layers-win')`), `${tag}: ${name}: closed`);
    ok(!await page.inPage('window.asked[0] || ""'), `${tag}: ${name}: closing asks nothing`);
  }
  await asked();
}

/** „Nur ansehen“ may look, too. @param {any} edge */
async function viewOnly(edge) {
  const password = crypto.randomBytes(9).toString('hex');
  await call('POST', 'users', { name: 'seher', password, role: 'view' });
  const other = client(S.H);
  await other('POST', 'auth/login', { name: 'seher', password });
  await edgeCookie(edge, other.jar.a, S.H);
  await open('#printer?t=queue', 60);
  for (const control of ['#layers-prev', '#layers-next', '#layers-fit', '#layers-travel']) ok(await visible(control), `view only: ${control} can be seen`);
  await click('#layers-travel');
  await click('#layers-next');
  ok((await at()).startsWith('Schicht 2 von 60'), 'view only: the controls work');
  ok(await page.inPage(`![...document.querySelectorAll('#layers-win :is(button, input, select)')].some((e) => e.id !== 'layers-prev' && e.disabled)`), 'view only: nothing locked');
}

await edgeSession('edge-layers-', S, call, async (p, edge) => {
  page = p;
  await eachScreen(edge, (s) => screen(edge, s));
  await viewOnly(edge);
});
