// AGPL-3.0 section 13: whoever uses the app over the network finds the source code. „Layerholm · Quellcode“ on the sign-in screens, the workshop tablet, the
// wall display, the customer's status page and every guest gateway page; settings and help name the license. Links only, nothing is fetched.
// With EDGE_SHOTS=<folder> a PNG per state. Without Edge: skipped.
import { ok, setFeatures } from './helpers.mjs';
import { startWithApp } from './gateway-helpers.mjs';
import { requireEdge, shotOf, checkPage, pageHelpers, APP_STARTED } from './edge-page.mjs';
import { edgeBegin, edgeStop, edgeCookie, eachScreen, ERROR_CATCHER } from './edge-cdp.mjs';

requireEdge();
const SOURCE = 'https://github.com/layerholm/layerholm';
const { gateway, app, call, stopServers } = await startWithApp('lh-source-');
const { start, edge } = await edgeBegin('edge-source-');
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
const A = pageHelpers(edge, app.H), G = pageHelpers(edge, gateway.G);

/** The footer inside a place: its text, where its links lead, and that nothing was loaded from the other host. @param {any} page @param {string} where */
async function footer(page, where) {
  const got = await page.inPage(`(() => { const f = document.querySelector('${where} .source-foot'); if (!f) return null;
    f.scrollIntoView({ block: 'nearest' });
    return { text: f.textContent.replace(/\\s+/g, ' ').trim(), links: [...f.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.rel]),
      seen: f.getBoundingClientRect().height > 0,
      fetched: performance.getEntriesByType('resource').filter((r) => r.name.includes('github.com')).length }; })()`);
  ok(got && got.seen && /Layerholm ?· ?Quellcode/.test(got.text), `${where}: „Layerholm · Quellcode“ (${got && got.text})`);
  ok(got && JSON.stringify(got.links) === JSON.stringify([['/notice', 'noopener'], [SOURCE, 'noopener']]), `${where}: links ${JSON.stringify(got && got.links)}`);
  ok(got && got.fetched === 0, `${where}: nothing fetched from GitHub`);
}

/** Open a page in both widths, light and dark, and look at its footer. @param {any} page @param {string} route @param {string} ready @param {string} where @param {string} name */
async function look(page, route, ready, where, name) {
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await page.open(route, ready), `${name} ${tag}`);
    await footer(page, where);
    await checkPage(edge, tag, name, width);
    await shotOf(edge, `${name}-${tag.replace(/ /g, '-')}`);
  });
}

/** The version line of settings and help: license, source and copyright notice. @param {string} route */
async function versionLine(route) {
  await eachScreen(edge, async ({ tag, width }) => {
    ok(await A.open(route, `${APP_STARTED} && !!document.querySelector('#view .foot-links a[href="/license"]')`), `${route} ${tag}`);
    const line = await A.inPage(`(() => { const p = document.querySelector('#view .foot-links a[href="/license"]').closest('p');
      p.scrollIntoView({ block: 'center' });
      return { text: p.textContent.replace(/\\s+/g, ' '), source: p.querySelector('a[href="${SOURCE}"]')?.rel, notice: !!p.querySelector('a[href="/notice"]') }; })()`);
    ok(/Lizenz \(AGPL-3\.0, ohne Gewähr\)/.test(line.text) && !/MIT/.test(line.text), `${route}: ${line.text.trim()}`);
    ok(line.source === 'noopener' && line.notice && /Copyright 2026 Die Layerholm-Autoren/.test(line.text), `${route}: source and copyright link`);
    await checkPage(edge, tag, route, width);
    await shotOf(edge, `${route.slice(1)}-${tag.replace(/ /g, '-')}`);
  });
}

try {
  await look(A, '', "!!document.querySelector('#auth-screen form')", '#auth-screen', 'setup');
  await call('POST', 'auth/setup', { name: 'chef', password: 'admin-password-1234' });
  await look(A, '', "!!document.querySelector('#auth-form #auth-name')", '#auth-screen', 'login');
  await setFeatures(call, { guest_gateway: true, guest_link: true, tablet: true, printer_link: true, wall_display: true });
  const project = (await call('POST', 'projects', { name: 'Halter' })).body;
  const { token } = (await call('POST', `sales/link/${project.id}`)).body;
  await look(A, `a/${token}`, "!!document.querySelector('#box h1')", 'main', 'status-page');
  await edgeCookie(edge, call.jar.a, app.H);
  await look(A, '#tablet', `${APP_STARTED} && !!document.querySelector('#view .tab-top')`, '#view', 'tablet');
  await look(A, '#wall', `${APP_STARTED} && !!document.querySelector('#view .wall-grid')`, '#view', 'wall');
  await versionLine('#settings');
  await versionLine('#help');
  await look(G, 'guest', "!!document.querySelector('#app .card')", 'body', 'guest');
  for (const [route, name] of [['privacy', 'guest-privacy'], ['nothing-here', 'guest-not-found']]) {
    ok(await G.open(route, "!!document.querySelector('.source-foot')"), name);
    await footer(G, 'body');
    await checkPage(edge, '1280 px dark', name, 1280);
  }
} catch (e) {
  ok(false, `Fehler: ${e.stack}`);
} finally {
  edge.closeEdge();
  await edgeStop(start);
  await stopServers();
}
