// Queue and "next print" name the colour behind the dot, and every colour dot has a ring: a black one stays visible in the dark design, a
// white one in the light design. Bambu stand-in with red and black in the AMS, real app, Edge.
import './offline.mjs';
import fs from 'node:fs';
import { ok, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { edgeClean, eachScreen } from './edge-cdp.mjs';
import { slotWorld, load, must, job } from './spool-slot-world.mjs';

requireEdge();
const w = await slotWorld();
/** G-code with slicer data: black, blue and white PLA. */
const GCODE = ['; filament used [g] = 40,30,20', '; filament_type = PLA;PLA;PLA', '; filament_colour = #000000;#0000FF;#FFFFFF',
  '; estimated printing time (normal mode) = 1h 0m 0s', 'G28', ''].join('\n');
const RING = { false: 'rgba(0, 0, 0, 0.45)', true: 'rgba(255, 255, 255, 0.6)' };

/** The queue page on one screen. @param {any} page @param {any} edge @param {{ tag: string, width: number, dark: boolean }} screen */
async function queuePage(page, edge, { tag, width, dark }) {
  await page.open('#queue', 'document.querySelectorAll(".q-fil").length > 3');
  const names = await page.inPage('[...document.querySelectorAll(".q-fil")].map((e) => e.textContent.trim()).join("|")');
  ok(['PLA Schwarz', 'PLA Blau', 'PLA Weiß'].every((n) => names.includes(n)), `${tag}: the queue names the colours (${names})`);
  const ring = await page.inPage('getComputedStyle(document.querySelector(".q-fil i")).borderTopColor');
  ok(ring === RING[String(dark)], `${tag}: ring of the dot (${ring})`);
  await edgeClean(edge, ok, `${tag}: queue`, width);
  await page.shot(`queue-${tag.replaceAll(' ', '-')}`);
}

/** The proposal above the queue. @param {any} page @param {{ tag: string }} screen */
async function nextPrint(page, { tag }) {
  await page.waitFor('document.querySelector("[data-np-box]")?.textContent.includes("Filament fehlt")');
  const text = await page.inPage('document.querySelector("[data-np-box]")?.textContent || ""');
  ok(/Filament fehlt \(PLA Blau, PLA Weiß\)/.test(text), `${tag}: the next print names the missing colours (${text.trim()})`);
}

/** One print from start to end, without a file: the proposal only comes after a print. */
async function earlierPrint() {
  Object.assign(w.printer, { state: 'RUNNING', task: 1, name: 'before' });
  ok(await waitUntil(() => job(w), 30000), 'the app sees the print');
  Object.assign(w.printer, { state: 'FINISH', percent: 100 });
  ok(await waitUntil(() => job(w).ended_at, 30000), 'and its end');
  w.printer.state = 'IDLE';
}

try {
  await load(w, [[{ rest: 800 }, { rest: 800, color: '#000000' }]]);
  await earlierPrint();
  await must(w, 'PUT', 'settings', { ui: { features: { next_print: true } } });
  const added = await w.call('POST', 'planned/upload?name=three.gcode', GCODE, 'a', 'application/octet-stream');
  ok(added.status < 300, `planned (${added.status})`);
  ok(await waitUntil(async () => (await w.call('GET', 'queue/fit')).body[0]?.printers[0]?.missing.length === 2, 30000, 300), 'blue and white are missing');
  await edgeSession('edge-color-names-', w.app, w.call, async (page, edge) => {
    await eachScreen(edge, async (screen) => {
      await queuePage(page, edge, screen);
      await nextPrint(page, screen);
    });
  });
} finally {
  clearInterval(w.timer);
  await w.fake.stop();
  fs.rmSync(w.app.data, { recursive: true, force: true, maxRetries: 5 });
}
