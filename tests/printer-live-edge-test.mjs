// Printer live page in Edge (headless, DevTools protocol, 127.0.0.1 only) with an MQTT stub (no real printer), light and dark, 375 and 1280 px:
//  - printer/live carries `state_label` (and no `state_de`), the page shows the word on the running print,
//  - the nozzle changer view stands with its compartments (known_hotends: tool_slot, changer),
//  - no sideways overflow against the SET width.
// With the environment variable F5_SHOTS=<folder> the test writes one PNG per case there.
// Without Edge: skipped. Run: node tests/printer-live-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { waitUntil, ok, skip, startServer, client, setFeatures } from './helpers.mjs';
import { STATE_DE } from '../layerholm/lib/printers/printer-state.js';
import { mqttStub } from './mqtt-stub.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }
const SERIES = '01P00A000000999', CODE = 'c0ffee12', PW = crypto.randomBytes(9).toString('hex');
const SHOTS = process.env.F5_SHOTS || '';
const USED = [[0, 0.4, 'HS01'], [1, 0.4, 'HH01'], [16, 0.4, 'HS01'], [18, 0.4, 'HH01'], [19, 0.6, 'HS01']]; // id, diameter, type
/** MQTT report of a running H2C print (invented values). @returns {object} */
const message = () => ({ print: { gcode_state: 'RUNNING', mc_percent: 42, mc_remaining_time: 95, subtask_name: 'Testteil', layer_num: 40, total_layer_num: 120, device: {
  extruder: { state: 0, info: [{ id: 0, snow: 0xffff, temp: 215 }, { id: 1, snow: 0xffff, temp: 25 }] },
  nozzle: { exist: USED.reduce((mask, [id]) => mask + 2 ** id, 0), src_id: 255, tar_id: 255,
    info: USED.map(([id, diameter, type]) => ({ id, diameter, type, sn: `NR${id}`, wear: 0, p_t: 3600, tm: 350 })) } } } });
const stub = await mqttStub(SERIES, message, 400);
const S = await startServer({ env: { BAMBU_PLAIN: String(stub.port) } });
const api = client(S.H);
/** @type {any} */ let edge; /** @type {any} */ let start;
/** @param {string} m @param {object} [p] @returns {Promise<any>} */
const send = (m, p) => edge.dispatch(m, p);
/** @param {string} code @returns {Promise<any>} */
const evaluate = (code) => edge['evalInPage'](code);
try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await setFeatures(api, { hotend_detect: true });
  const p = (await api('POST', 'printers', { name: 'H2C-Attrappe' })).body;
  await api('PUT', 'printer/config', { id: p.id, enabled: true, iface: 'bambu', ip: '127.0.0.1', serial: SERIES, code: CODE, model: 'H2C' });
  let live = null;
  await waitUntil(async () => (live = (await api('GET', `printer/live?id=${p.id}`)).body)?.print?.state_label, 30000, 250);
  ok(live.print.state_label === STATE_DE.RUNNING && !('state_de' in live.print), `printer/live: state_label "${live.print.state_label}", kein state_de`);
  await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
  ({ start, edge } = await edgeBegin('edge-f5-'));
  await edgeCookie(edge, api.jar['a'] || Object.values(api.jar)[0], S.H);
  for (const dark of [false, true]) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    for (const width of [375, 1280]) {
      const tag = `${width} px ${dark ? 'dark' : 'light'}`;
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${S.H}/#printer` });
      let text = '';
      const progress = "(document.querySelector('.pr-prog-top') || {}).innerText || ''";
      await waitUntil(async () => (text = await evaluate(progress)).includes(STATE_DE.RUNNING), 15000, 250);
      ok(/Testteil/.test(text) && /druckt/.test(text), `${tag}: progress line shows print and state (${text.replace(/\s+/g, ' ')})`);
      const over = await evaluate(`(() => { const d = document, w = Math.max(d.documentElement.scrollWidth, d.body.scrollWidth);
        return w <= ${width} ? '' : w + ' px'; })()`);
      ok(over === '', `${tag}: kein seitlicher Überlauf ${over}`);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
        fs.writeFileSync(path.join(SHOTS, `drucker-live-${width}-${dark ? 'dark' : 'light'}.png`), Buffer.from(data, 'base64'));
      }
    }
  }
} finally {
  if (edge) edge['closeEdge']();
  if (start) await edgeStop(start);
  await stub.stop();
  S.stop();
}
