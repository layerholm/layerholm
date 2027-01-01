// The quiet mark „Update da“ in headless Edge, with a stand-in for GitHub: menu on the PC, tab and page „Mehr“ on the phone, it leads to
// Status & Updates, stays after „Überspringen“, only for admins and only while the search is on. With EDGE_SHOTS=<folder> PNGs.
import { ok, skip, startServer, client, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeStop, edgeCookie, edgeOpen, edgeShot, eachScreen, edgeClean, ERROR_CATCHER } from './edge-cdp.mjs';
import { fakeGithub, programCopy, release, accounts } from './update-fake.mjs';

if (!EDGE) { skip('Edge fehlt: Markierung „Update da“'); process.exit(0); }

const SHOTS = process.env.EDGE_SHOTS || '';
const fake = await fakeGithub(release('v2026.12.24', '- Nachschlag'));
const S = await startServer({ dir: programCopy('2026-12-10 (abc1234)'), env: { LAYERHOLM_UPDATE_URL: fake.url } });
const call = client(S.H);
const { cookie, account } = accounts(call);
const { start, edge } = await edgeBegin('edge-updmark-');
/** Run in the page. @param {string} code */
const js = (code) => edge.evalInPage(code);
/** Wait until the page says yes. @param {string} code */
const until = (code, ms = 10000) => waitUntil(() => js(code), ms, 100);
/** Which marks are visible. */
const SEEN = `JSON.stringify(['.side-update', '.update-mark', '.update-line'].map((s) => !!document.querySelector(s)?.checkVisibility()))`;
/** What shows now. */
const seen = () => js(SEEN);
/** Wait for this set of marks. @param {boolean} side @param {boolean} tab @param {boolean} line */
const shows = (side, tab, line) => until(`${SEEN} === '${JSON.stringify([side, tab, line])}'`);
/** Sign in and open a page. */
async function open(name, hash, width) {
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 700 });
  await edge.dispatch('Network.clearBrowserCookies');
  for (const pair of cookie[name].split('; ')) await edgeCookie(edge, pair, S.H);
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  await edgeOpen(edge, `${S.H}/`, "typeof me !== 'undefined' && me && document.querySelector('.tabbar a')");
  await js(`localStorage.setItem('deviceView', '${width < 700 ? 'phone' : 'pc'}')`);
  await edge.dispatch('Page.navigate', { url: 'about:blank' });
  return edgeOpen(edge, `${S.H}/${hash}`, "typeof me !== 'undefined' && me && document.querySelector('#view > *')");
}

try {
  await account('chef', 'admin');
  await account('bench', 'workshop');
  await edge.dispatch('Page.enable');
  await edge.dispatch('Network.enable');
  // the start windows stay away; the watch for updates itself runs as in the app
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `${ERROR_CATCHER}
    document.addEventListener('DOMContentLoaded', () => { deviceMaybeAsk = () => {}; statusMaybeWhatsNew = async () => {}; updShow = () => {}; });` });

  await open('chef', '#stock', 1280);
  ok(await until("!!document.querySelector('.tabbar .side-brand')") && await seen() === '[false,false,false]', 'no newer release: no mark');
  await open('chef', '#status?t=updates&f=st-updates', 1280);
  ok(await until("!!document.querySelector('#st-update-check')"), 'status page');
  await js("document.querySelector('#st-update-check').click()");
  ok(await shows(true, false, false), 'after „Jetzt prüfen“ the menu says „Update da“ without reloading');
  await call('POST', 'update/skip', { tag: 'v2026.12.24' }, 'chef');
  await open('chef', '#stock', 1280);
  ok(await shows(true, false, false), 'stays after „Diese Version überspringen“');
  await js("document.querySelector('.side-update').click()");
  ok(await until("location.hash.startsWith('#status?t=updates') && !!document.querySelector('#st-update-check')"), 'PC: leads to Status & Updates');

  await open('chef', '#more', 375);
  ok(await shows(false, true, true), 'phone: tab „Mehr“ and the page „Mehr“ say it');
  await edgeShot(edge, SHOTS, 'update-more-375');
  await js("document.querySelector('.update-line').click()");
  ok(await until("location.hash.startsWith('#status?t=updates')"), 'phone: the line leads to Status & Updates');
  await open('chef', '#more', 1280);
  await eachScreen(edge, async ({ tag, width }) => {
    await js(`(deviceSet('${width < 700 ? 'phone' : 'pc'}'), true)`);
    await edgeClean(edge, ok, `mark ${tag}`, width);
    await edgeShot(edge, SHOTS, `update-mark-${tag.replaceAll(' ', '-')}`);
  });

  await open('bench', '#more', 375);
  ok(await until("!!document.querySelector('#more-menu')") && await seen() === '[false,false,false]', 'no mark for an account without admin rights');
  await call('PUT', 'settings', { ui: { features: { update_check: false } } }, 'chef');
  await open('chef', '#more', 375);
  ok(await until("!!document.querySelector('#more-menu')") && await seen() === '[false,false,false]', 'search for updates off: no mark');
  await call('PUT', 'settings', { ui: { features: { update_check: true } } }, 'chef');
  await open('chef', '#status?t=updates&f=st-updates', 1280);
  await until("!!document.querySelector('.side-update') && !!document.querySelector('#st-update-toggle')");
  await js("document.querySelector('#st-update-toggle').click()");
  ok(await until("!document.querySelector('.side-update')"), 'switching the search off takes the mark away at once');
} catch (e) {
  ok(false, `update mark: ${e.stack}`);
} finally {
  await edgeStop(start);
  await S.stop();
  fake.close();
}
