// Links and buttons to a switched-off function go away and come back with it (public/view-gate.js). Every page is opened with all functions on;
// then each switch is turned off and on again in the page: nothing visible may lead to an unavailable page, and afterwards every link is back.
// A second round opens every page with all functions off on the server. Without Edge: SKIPPED.
import './offline.mjs';
import { ok, setFeatures, APP_URL } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { startFakeMoonraker } from './fake-moonraker.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { allRoutes } from './edge-cdp.mjs';
import { seed } from './every-button.mjs';

const { FEATURES } = await import(`${APP_URL}/lib/core/features.js`);
requireEdge();

/** Page script: the visible links and marks, and those among them that lead to an unavailable page. */
const LINKS = `(() => { const shown = [...document.querySelectorAll('a[href^="#"], [data-route]')].filter((e) => e.checkVisibility() && !e.closest('[hidden]'));
  /** Address a link or mark leads to. */
  const target = (e) => e.dataset.route ? '#' + e.dataset.route : e.getAttribute('href');
  return JSON.stringify({ n: shown.length, bad: shown.filter((e) => gateRouteOff(target(e))).map((e) => target(e) + ' „' + e.textContent.trim().slice(0, 30) + '“') }); })()`;
/**
 * Page script: every switch off and on again, all in one go (one call per switch and page was too slow). More links afterwards are fine: tiles of
 * the tablet view may still arrive.
 * @param {string} route
 * @param {string[]} keys
 * @returns {string}
 */
const eachSwitch = (route, keys) => `(() => { const faults = [], count = () => JSON.parse(${LINKS}); let hidden = 0;
  const before = count();
  for (const key of ${JSON.stringify(keys)}) {
    state.settings.ui.features[key] = false; gateApply();
    const off = count();
    if (off.bad.length) faults.push('#${route} ohne ' + key + ': ' + off.bad.join(', '));
    hidden += before.n - off.n;
    state.settings.ui.features[key] = true; gateApply();
    const back = count();
    if (back.n < before.n) faults.push('#${route} ' + key + ' wieder an: ' + back.n + ' statt ' + before.n + ' Links');
  }
  return JSON.stringify({ hidden, faults }); })()`;

const S = await startWithApp('lh-links-');
const printer = await startFakeMoonraker('links');
const call = S.call;
const routes = ['', ...allRoutes()];
/** Every function on or off; the network search stays off. @param {boolean} on @returns {Record<string, boolean>} */
const all = (on) => Object.fromEntries(FEATURES.map((f) => [f.key, on && f.key !== 'network_search']));

/** Open a page and wait until it has drawn. @param {any} page @param {string} route @returns {Promise<void>} */
async function open(page, route) {
  await page.open(`#${route}`, "document.readyState === 'complete' && !!document.querySelector('#view')?.children.length");
  await page.waitFor("!document.querySelector('.loading, .spinner')");
}
/** The visible links of the page now. @param {any} edge @returns {Promise<{n: number, bad: string[]}>} */
const links = async (edge) => JSON.parse(await edge.evalInPage(LINKS));

try {
  await seed(S, printer);
  await setFeatures(call, all(true));
  await edgeSession('edge-links-', { ...S.app, stop: S.stopServers }, call, async (page, edge) => {
    await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    const faults = [];
    let hidden = 0;
    const keys = FEATURES.map((f) => f.key).filter((k) => k !== 'network_search');
    for (const route of routes) {
      await open(page, route);
      const r = JSON.parse(await edge.evalInPage(eachSwitch(route, keys)));
      faults.push(...r.faults);
      hidden += r.hidden;
    }
    ok(hidden > 0, `die Schalter nehmen wirklich Links weg (${hidden})`);
    ok(!faults.length, `${routes.length} Seiten, jeder Schalter aus und wieder an${faults.length ? `\n  ${faults.join('\n  ')}` : ''}`);
    await setFeatures(call, all(false));
    const left = [];
    for (const route of routes) {
      await open(page, route);
      const { bad } = await links(edge);
      if (bad.length) left.push(`#${route}: ${bad.join(', ')}`);
    }
    ok(!left.length, `alles aus: kein Link auf eine ausgeschaltete Seite${left.length ? `\n  ${left.join('\n  ')}` : ''}`);
  });
} catch (err) {
  ok(false, `Fehler: ${err.stack || err.message}`);
  await S.stopServers();
}
printer.srv.close();
