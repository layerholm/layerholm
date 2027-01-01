// Night mode dims every colour towards black and red: beside the colour field stands the colour name where it was missing
// (spool drawing of the AMS page and the small spools of the printer page). Without night mode nothing changes.
import './offline.mjs';
import { ownerServer, requireEdge, edgeSession } from './edge-page.mjs';
import assert from 'node:assert/strict';

requireEdge();
const { S, call } = await ownerServer({ noPrinter: true });
await call('POST', 'demo/seed', { mixed: true });
const COLOUR = 'Fire Engine';
const PAGES = [['#ams', '#view svg text'], ['#printer', '.pr-mini-slot']];
const WIDTHS = [375, 1280];

/** Look at one page in one style: the colour name stands there in night mode only. @param {any} page @param {string} style @param {number} width @param {string[]} where */
async function look(page, style, width, [route, selector]) {
  if (route === '#printer') await page.inPage('(state.settings.ui.features.ams_overview = true)');
  await page.open(route, `document.querySelector('${selector}')`);
  const text = await page.inPage(`[...document.querySelectorAll('${selector}')].map((e) => e.textContent).join(' ')`);
  assert.equal(text.includes(COLOUR), style === 'night', `${route} ${width} px ${style}: ${text}`);
  await page.shot(`night-${route.slice(1)}-${style}-${width}`);
}

/** Set the width and the style, then look at both pages. @param {any} page @param {any} edge @param {number} width @param {string} style */
async function lookAll(page, edge, width, style) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
  await page.open('#home', `document.querySelector('#view > *')`);
  await page.inPage(`localStorage.setItem('uiPref', JSON.stringify({ style: '${style}' }))`);
  await edge.dispatch('Page.reload');
  for (const where of PAGES) await look(page, style, width, where);
}

await edgeSession('edge-night-', S, call, async (page, edge) => {
  for (const width of WIDTHS) for (const style of ['standard', 'night']) await lookAll(page, edge, width, style);
  console.log('OK colour names in night mode only, AMS page and printer page, 375 and 1280 px');
});
