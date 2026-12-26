// 'Settings > System > Zeitzone' (time zone) in Edge (headless, DevTools protocol, 127.0.0.1 only), light and dark, 375 and 1280 px:
// the group stands, the list has the common zones on top, the form saves, the confirmation sentence follows at once, nothing runs over the width.
// With ZONE_SHOTS=<folder> the test also writes one PNG per case. Counter-check: without the group (settingsZoneHtml) the test turns red.
// Without Edge the test is skipped and says so. Run: node tests/zone-setting-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil, ok, skip, startServer, client } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }
const SHOTS = process.env.ZONE_SHOTS || '';
const s = await startServer({ env: { TZ_DISPLAY: '' } });
const api = client(s.H);
await api('POST', 'auth/setup', { name: 'chef', password: 'Konto-Passwort-fuer-Test-9' });
await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true, time_zone: '' });
/** @type {any} */ let edge, start;
/** @param {string} code @returns {Promise<any>} */
const evaluate = (code) => edge.evalInPage(code);
/** @param {string} m @param {object} [p] @returns {Promise<any>} */
const send = (m, p) => edge.dispatch(m, p);

/** Wait until a condition in the page holds. @param {string} cond @returns {Promise<boolean>} */
async function until(cond) {
  return waitUntil(() => evaluate(`(() => { try { return !!(${cond}); } catch { return false; } })()`), 30000, 200);
}
try {
  ({ start, edge } = await edgeBegin('edge-zone-'));
  await edgeCookie(edge, api.jar['a'] || Object.values(api.jar)[0], s.H);
  for (const [dark, width] of [[false, 375], [false, 1280], [true, 375], [true, 1280]]) {
    {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      const tag = `${width} px ${dark ? 'dark' : 'light'}`;
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 375 });
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${s.H}/#settings?g=time` });
      ok(await until("document.querySelector('#zone-form select')"), `${tag}: the zone form stands`);
      await evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Später')?.click()"); // the question for the device kind
      const state = await evaluate(`(() => { const sel = document.querySelector('#zone-form select'), g = sel.querySelectorAll('optgroup');
        return { first: sel.options[0].text, common: g[0] && g[0].label, firstCommon: g[0] && g[0].children[0].value, all: g[1] ? g[1].children.length : 0,
          text: document.querySelector('#zone-form').innerText }; })()`);
      ok(/^Automatisch \(Europe\/Berlin\)/.test(state.first) && state.common === 'Häufig' && state.firstCommon === 'Europe/Berlin' && state.all > 100,
        `${tag}: automatic first, common zones on top, then all (${state.all} more)`);
      ok(/Gilt jetzt: Europe\/Berlin/.test(state.text), `${tag}: says what applies now`);
      const wide = await evaluate('Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)');
      ok(wide <= width, `${tag}: no sideways overflow (${wide} px)`);
      const zone = dark ? 'Asia/Tokyo' : 'America/New_York';
      await evaluate(`(() => { const sel = document.querySelector('#zone-form select'); sel.value = '${zone}'; document.querySelector('#zone-form').requestSubmit(); })()`);
      const says = `document.querySelector('#zone-form') && document.querySelector('#zone-form').textContent.includes('Gilt jetzt: ${zone}')`;
      ok(await until(says), `${tag}: saved, ${zone} applies at once`);
      ok((await api('GET', 'settings')).body.time_zone === zone, `${tag}: stored on the server`);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await evaluate("document.querySelector('#zone-form').scrollIntoView({ block: 'center' })");
        await settled(edge);
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(SHOTS, `zeitzone-${width}-${dark ? 'dark' : 'light'}.png`), Buffer.from(data, 'base64'));
      }
      await api('PUT', 'settings', { time_zone: '' });
    }
  }
} finally {
  if (edge) edge.closeEdge();
  if (start) await edgeStop(start);
  await s.stop();
}
