// AMS view in Edge (headless, DevTools protocol, 127.0.0.1 only) from invented setups, no printer and no app server:
// the drawing ("Grafik") and the plain view ("klassisch") of several setups (AMS 2 Pro, AMS HT, lite, Creality CFS, one and two nozzles,
// with and without switch), light and dark, 375 and 1280 px:
//  - no sideways overflow against the SET width,
//  - no text box lies over another (colour/material/rest labels, titles),
//  - no text lies outside the drawing,
//  - at 1280 px the units stand side by side (the drawing is wider than one unit and not taller than the window).
// With the environment variable AMS_SHOTS=<folder> the test writes one PNG per case there.
// Without Edge: skipped. Run: node tests/ams-view-edge-test.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitUntil, ok, skip } from './helpers.mjs';
import { colorRulesScript } from '../layerholm/lib/inventory/color-rules.js';
import { EDGE, edgeBegin, edgeStop, eachScreen, overflowOn } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'layerholm', 'public');
const SHOTS = process.env.AMS_SHOTS || '';
const SCENES = ['H2C: with switch, 4 AMS mixed + external', 'H2D: with switch, 2 AMS + 2 HT', '2 nozzles without switch, 3 AMS + HT', 'H2C: with switch, 3 AMS + 2 HT',
  'P1: 1 nozzle, 2 lite + external', 'H2C: with switch, AMS + 2 external', 'CFS: 1 nozzle, 4 units', 'X1: 1 nozzle, 3 AMS + 2 HT'];
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8' };

/**
 * Small static server: the scripts of the app, the colour rules, the test page and its invented setups.
 * @returns {Promise<http.Server>}
 */
function serve() {
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent((req.url || '/').split('?')[0]);
    if (name === '/gen/rules.js') { res.writeHead(200, { 'Content-Type': MIME['.js'] }); res.end(colorRulesScript()); return; }
    const file = name.startsWith('/ams-view/') ? path.join(HERE, name) : path.join(PUBLIC, name);
    if (!file.startsWith(HERE) && !file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

/** Measures the drawing in the open page: text boxes that overlap, that lie outside, size of the drawing. @returns {string} JavaScript for the page */
const MEASURE = `(() => {
  const svg = document.querySelector('svg'), box = svg.getBoundingClientRect(), scale = box.width / Number(svg.getAttribute('viewBox').split(' ')[2]);
  const texts = [...svg.querySelectorAll('text')].filter((t) => t.textContent.trim()).map((t) => ({ t: t.textContent.trim(), r: t.getBoundingClientRect() }));
  const overlap = [];
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i].r, b = texts[j].r;
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w > 2 * scale && h > 6 * scale) overlap.push(texts[i].t + ' / ' + texts[j].t);
  }
  const outside = texts.filter((x) => x.r.left < box.left - 1 || x.r.right > box.right + 1).map((x) => x.t);
  return JSON.stringify({ width: box.width, height: box.height, units: svg.querySelectorAll('.lv-title').length, overlap, outside });
})()`;

/**
 * Open one case, measure it and check it.
 * @param {Awaited<ReturnType<typeof edgeBegin>>['edge']} edge connection
 * @param {{ tag: string, width: number, dark: boolean }} screen light/dark and width
 * @param {{ origin: string, scene: string, plain: boolean, long: boolean }} what
 * @returns {Promise<void>}
 */
async function check(edge, screen, what) {
  const fit = screen.width >= 1024 ? screen.width - 100 : 0; // width of the box in the app: window minus side menu and margins
  const flags = `&fw=${fit}${what.long ? '&long=1' : ''}${what.plain ? '&mode=plain' : ''}${screen.dark ? '&dark=1' : ''}`;
  await edge.dispatch('Page.navigate', { url: `${what.origin}/ams-view/harness.html?s=${encodeURIComponent(what.scene)}${flags}` });
  /** Drawing done (1) or the error the page caught. @returns {Promise<string>} */
  const state = () => edge.evalInPage('document.body.dataset.ready || document.body.dataset.err || ""');
  await waitUntil(state, 30000, 100);
  const ready = await state();
  if (ready !== '1') { ok(false, `${what.scene}: page did not draw: ${ready || 'timeout'}`); return; }
  const m = JSON.parse(await edge.evalInPage(MEASURE));
  const label = `${what.scene}${what.long ? ' (long names)' : ''}${what.plain ? ' plain' : ''} · ${screen.tag}`;
  ok(m.overlap.length === 0, `${label}: no text over another${m.overlap.length ? ` – ${m.overlap.slice(0, 3).join('; ')}` : ''}`);
  ok(m.outside.length === 0, `${label}: no text outside the drawing${m.outside.length ? ` – ${m.outside.slice(0, 3).join('; ')}` : ''}`);
  const over = await overflowOn(edge, screen.width);
  ok(over === '', `${label}: no sideways overflow${over ? ` – ${over}` : ''}`);
  if (screen.width >= 1024 && m.units > 2) ok(m.width > 700, `${label}: units side by side (drawing ${Math.round(m.width)} px wide)`);
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    const { data } = await edge.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    const name = `${what.plain ? 'classic-' : ''}${what.scene.replace(/\W+/g, '_')}${what.long ? '-long' : ''}-${screen.width}-${screen.dark ? 'dark' : 'light'}.png`;
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(data, 'base64'));
  }
}

const server = await serve();
const origin = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
const { start, edge } = await edgeBegin('edge-ams-');
try {
  await eachScreen(edge, async (screen) => {
    for (const scene of SCENES) {
      for (const plain of [false, true]) await check(edge, screen, { origin, scene, plain, long: false });
      await check(edge, screen, { origin, scene, plain: false, long: true });
    }
  });
} finally {
  await edge.closeEdge();
  await edgeStop(start);
  server.close();
}
