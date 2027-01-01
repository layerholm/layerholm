// Views of a large workshop in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: timeline labels that never cover each
// other and bar numbers that are whole or not there, the printers left out of "Mehrere starten" by reason, compact tablet tiles with
// trouble first, and a queue entry whose buttons stay above the long list of printers. All printers are stand-ins on loopback addresses.
// EDGE_SHOTS=<folder> writes pictures. Without Edge: SKIPPED. Run: node tests/crowded-views-edge-test.mjs
import { ok, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession, screenSize } from './edge-page.mjs';
import { startPrinterFarm } from './helpers-workshop.mjs';
import { testGcode, openEntryFolds } from './fake-moonraker.mjs';

requireEdge();
const HEIGHT = 900;
const SCREENS = ['light', 'dark'].flatMap((look) => [375, 1280].map((width) => ({ look, width })));
/** Run the checks on every screen. @param {any} page @param {any} edge @param {(tag: string, width: number, look: string) => Promise<void>} body */
async function everyScreen(page, edge, body) {
  for (const { look, width } of SCREENS) {
    await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: look }] });
    await screenSize(edge, width, HEIGHT);
    await body(`${width} px ${look}`, width, `${width}-${look}`);
  }
}

/** Page code: a timeline of `hours` with twelve short prints, then the overlapping axis labels and the cut bar numbers. */
const TIMELINE = (hours) => `(() => {
  const now = Date.now(), at = (h) => new Date(now + h * 3600000).toISOString();
  const items = Array.from({ length: 12 }, (_, n) => ({ entry_id: n + 1, name: 'Halter ' + (n + 1), start: at(n * 0.9), end: at(n * 0.9 + (n % 2 ? 0.8 : 0.3)) }));
  items.push({ entry_id: 13, name: 'Lang', start: at(11), end: at(${hours}) });
  const box = document.querySelector('[data-crowd]') || document.querySelector('main').appendChild(document.createElement('div'));
  box.dataset.crowd = '1';
  box.innerHTML = timelineHtml({ enabled: true, unplanned: [], printers: [{ id: 1, name: 'Probe', items, free_at: at(${hours}) }] });
  return true;
})()`;
const LABEL_OVERLAPS = `(() => {
  const r = [...document.querySelectorAll('[data-crowd] .tl-tick')].map((e) => { const g = document.createRange(); g.selectNodeContents(e);
    return { t: e.textContent, box: g.getBoundingClientRect() }; });
  const axis = (document.querySelector('[data-crowd] .tl-plot') || document.querySelector('[data-crowd] .tl-axis')).getBoundingClientRect();
  return r.flatMap((a, i) => [...(a.box.right > axis.right + 0.5 ? [a.t + ' cut off'] : []),
    ...r.slice(i + 1).filter((b) => a.box.left < b.box.right && b.box.left < a.box.right
      && a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1).map((b) => a.t + ' / ' + b.t)]).join('; ');
})()`;
const CUT_NUMBERS = `[...document.querySelectorAll('[data-crowd] .tl-seg')].filter((s) => { const m = s.querySelector('.tl-mark');
  if (!m) return true; if (getComputedStyle(m).display === 'none') return false;
  return m.getBoundingClientRect().right > s.getBoundingClientRect().right - 1; }).map((s) => s.textContent + ' ' + s.style.width).join('; ')`;

/** Timeline labels and bars at several spans. @param {any} page @param {any} edge */
async function timeline(page, edge) {
  await everyScreen(page, edge, async (tag, width, name) => {
    ok(await page.open('#printer?t=queue', "typeof timelineHtml === 'function' && !!document.querySelector('.q-card')"), `${tag}: queue`);
    for (const hours of [14, 30, 47, 60, 200]) {
      await page.inPage(TIMELINE(hours));
      await page.settled();
      const over = await page.inPage(LABEL_OVERLAPS), cut = await page.inPage(CUT_NUMBERS);
      ok(over === '', `${tag}, ${hours} h: no label over another (${over})`);
      ok(cut === '', `${tag}, ${hours} h: every bar number is whole or hidden (${cut.slice(0, 200)})`);
    }
    ok(await page.inPage("[...document.querySelectorAll('[data-crowd] .tl-seg')][9].title === '10 Halter 10'"), `${tag}: number and name as title`);
    await page.inPage(TIMELINE(30));
    await page.inPage("document.querySelector('[data-crowd]').scrollIntoView()");
    await page.shot(`timeline-${name}`);
  });
}
/** "Mehrere starten": the printers left out, by reason and folded. @param {any} page @param {any} edge */
async function batch(page, edge) {
  await everyScreen(page, edge, async (tag, width, name) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('[data-batch-open]')"), `${tag}: button`);
    await page.inPage("document.querySelector('[data-batch-open]').click()");
    ok(await page.waitFor("!!document.querySelector('.batch-left')"), `${tag}: the long list is folded`);
    ok(await page.inPage("!document.querySelector('.batch-left').open && /Nicht dabei: \\d+ Drucker/.test(document.querySelector('.batch-left summary').innerText)"),
      `${tag}: closed, with the number`);
    await page.inPage("document.querySelector('.batch-left').open = true");
    const reasons = await page.inPage("[...document.querySelectorAll('.batch-why b')].map((b) => b.textContent)");
    ok(reasons.length > 0 && new Set(reasons).size === reasons.length, `${tag}: every reason once (${reasons.join(' | ')})`);
    await page.inPage("document.querySelector('.batch-left').scrollIntoView()");
    await page.check(tag, 'batch window', width);
    await page.shot(`batch-left-${name}`);
    await page.inPage('formModal.close()');
  });
}
/** Tablet: compact tiles, trouble first, a tap shows the full view. @param {any} page @param {any} edge */
async function tablet(page, edge) {
  await everyScreen(page, edge, async (tag, width, name) => {
    ok(await page.open('#tablet?t=printer', "document.querySelectorAll('.tab-mini').length === 12"), `${tag}: twelve compact tiles`);
    const bad = await page.inPage("[...document.querySelectorAll('.tab-mini')].map((e) => Number(e.classList.contains('tab-bad'))).join('')");
    ok(/^1+0+$/.test(bad), `${tag}: trouble first (${bad})`);
    ok(await page.inPage("!document.querySelector('.tab-pgrid .lv-gfx') && /noch /.test(document.querySelector('.tab-pgrid').innerText)"),
      `${tag}: no drawings, time left shown`);
    ok(!await page.inPage("[...document.querySelectorAll('.tab-mini')].every((e) => e.innerText.includes('Hinweis'))"), `${tag}: a note only where one is`);
    await page.check(tag, 'tablet tiles', width);
    await page.shot(`tablet-${name}`);
    await page.inPage("[...document.querySelectorAll('.tab-mini')].find((e) => e.innerText.includes('H2D Werkstatt')).click()");
    ok(await page.waitFor("formModal.open && !!formModal.querySelector('.lv-gfx') && !!formModal.querySelector('a[href^=\"#tablet?p=\"]')"),
      `${tag}: the full view with drawing and operator view`);
    ok(await page.inPage("!!formModal.querySelector('[data-pnote-edit]')"), `${tag}: and the sticky note`);
    await page.shot(`tablet-open-${name}`);
    await page.inPage('formModal.close()');
  });
}
/** A queue entry with twelve printers: file, material and hints first, few rows open. @param {any} page @param {any} edge */
async function queue(page, edge) {
  await everyScreen(page, edge, async (tag, width, name) => {
    ok(await page.open('#printer?t=queue', "!!document.querySelector('.q-card')"), `${tag}: queue`);
    await openEntryFolds(page);
    const card = "document.querySelector('.q-card')";
    ok(await page.inPage(`!!(${card}.querySelector('.q-rare').compareDocumentPosition(${card}.querySelector('.q-printers')) & 4)`), `${tag}: buttons above the printers`);
    const open = await page.inPage(`(() => { const c = ${card}, rest = c.querySelector('[data-fold^="queue-rest-"]');
      return { rest: !!rest && !rest.open, buttons: [...c.querySelectorAll('[data-qpin], [data-qsend]')].filter((b) => b.checkVisibility()).length,
        all: c.querySelectorAll('[data-qpin]').length }; })()`);
    ok(open.rest && open.buttons <= 12 && open.all >= 10, `${tag}: the rest is folded, nothing is gone (${JSON.stringify(open)})`);
    await page.check(tag, 'queue', width);
    await page.inPage(`${card}.scrollIntoView()`);
    await page.shot(`queue-${name}`);
  });
}

const w = await startPrinterFarm('big');
const server = { H: w.s.H, stop: w.stop, log: w.s.log };
await setFeatures(w.call, { queue: true, direct_send: true, bambu_send: true, live_control: true, batch_start: true, operator_view: true, tablet: true,
  printer_timeline: true });
await w.call('POST', 'planned/upload?name=Probe.gcode', testGcode(0.4).replace(/^; filament.*\n/gm, ''), 'a', 'application/octet-stream');
await edgeSession('edge-crowd-', server, w.call, async (page, edge) => {
  await timeline(page, edge);
  await batch(page, edge);
  await tablet(page, edge);
  await queue(page, edge);
});
