// Select fields and small buttons show their whole text on a phone, a tablet and a PC (p15c, low 9), also with the large type of the
// styles "Werkstatt" and "Hoher Kontrast": measured in headless Edge on the pages that cut them (without Edge: skipped).
// Run: node tests/select-fit-edge-test.mjs
import { client, ok, setFeatures, startServer } from './helpers.mjs';
import { edgeSession, requireEdge } from './edge-page.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

requireEdge();

const WIDTHS = [375, 640, 1100, 1280];
const STYLES = ['standard', 'workshop', 'contrast'];
const ROUTES = ['stock', 'settings', 'labels', 'print-statistics', 'prints', 'status', 'glance'];

/** Runs in the page: selects whose chosen option does not fit, buttons with cut text, sideways scrolling. */
const MEASURE = `(() => {
  const out = [];
  for (const s of document.querySelectorAll('select')) {
    const have = s.getBoundingClientRect().width, option = s.selectedOptions[0];
    if (!have || !option) continue;
    const copy = s.cloneNode(false);
    copy.append(option.cloneNode(true));
    copy.style.cssText += ';width:max-content;min-width:0;max-width:none;flex:none;position:absolute;visibility:hidden';
    s.after(copy);
    const need = copy.getBoundingClientRect().width;
    copy.remove();
    if (need > have + 2) out.push('select "' + option.textContent + '" ' + Math.round(need) + '>' + Math.round(have));
  }
  for (const b of document.querySelectorAll('.btn')) if (b.clientWidth && b.scrollWidth > b.clientWidth + 2) out.push('button "' + b.textContent.trim() + '"');
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page scrolls sideways ' + document.documentElement.scrollWidth);
  return out;
})()`;

const server = await startServer();
const call = client(server.H);
await call('POST', 'auth/setup', { name: 'chef', password: 'select-fit-test-123' });
await call('POST', 'demo/seed', {});
await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));

/** Every route in every style at one width. @returns {Promise<string[]>} what does not fit */
async function measureWidth(page, edge, width) {
  const found = [];
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const route of ROUTES) {
    await page.inPage(`location.hash = '#${route}'`);
    await page.settled();
    await page.inPage("document.querySelectorAll('details').forEach((d) => { d.open = true; })");
    await page.settled();
    for (const style of STYLES) {
      await page.inPage(`document.documentElement.dataset.style = '${style}'`);
      found.push(...(await page.inPage(MEASURE)).map((hit) => `#${route} ${style}: ${hit}`));
    }
  }
  return found;
}

await edgeSession('edge-select-', server, call, async (page, edge) => {
  await page.open('#stock', "document.querySelector('#f-sort')");
  for (const width of WIDTHS) {
    const found = await measureWidth(page, edge, width);
    ok(!found.length, `${width} px: every chosen option and button text is whole ${found.slice(0, 6).join(' | ')}`);
  }
});
