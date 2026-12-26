// N1-5: the wish dialog has the field "Wunschtermin (optional)" (name wanted_by) when the function "wish_dates" is on, and not otherwise.
// In Edge (headless, DevTools protocol, 127.0.0.1 only), 375 and 1280 px, light and dark:
//  - the field is there, inside the dialog, no sideways overflow against the SET width,
//  - the value goes along: with a guest chosen the dialog sends it to gateway/guests/<id>/wish (api stubbed in the page),
//    for an own wish the app stores it (POST wishes),
//  - function off: no field.
// With N1_SHOTS=<folder> the test writes one PNG of the dialog per case. Without Edge: skipped. Run: node tests/n1-wish-date-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { waitUntil, ok, skip, startServer, client, setFeatures } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }
const PW = crypto.randomBytes(9).toString('hex');
const SHOTS = process.env.N1_SHOTS || '';
const DAY_MS = 86400000, DAYS_AHEAD = 30, ISO_DATE_LENGTH = 10;
const WANTED = new Date(Date.now() + DAYS_AHEAD * DAY_MS).toISOString().slice(0, ISO_DATE_LENGTH);
const S = await startServer();
const api = client(S.H);
/** @type {any} */ let edge;
/** @type {any} */ let start;
/**
 * DevTools command.
 * @param {string} method
 * @param {object} [params]
 * @returns {Promise<any>}
 */
const send = (method, params) => edge.dispatch(method, params);
/**
 * JavaScript in the page.
 * @param {string} script
 * @returns {Promise<any>}
 */
const evaluate = (script) => edge['evalInPage'](script);

/**
 * Load the app and open the wish dialog.
 * @returns {Promise<boolean>} dialog is open
 */
async function openDialog() {
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `${S.H}/#models` });
  const READY = "typeof wishDialog === 'function' && typeof state === 'object' && !!state.settings && !!((state.settings.ui || {}).features || {}).wishes";
  await waitUntil(() => evaluate(READY), 20000, 250);
  await evaluate('wishDialog()');
  return waitUntil(() => evaluate("!!document.querySelector('#modal[open] form')"), 20000, 100);
}
/** @param {number} width @returns {Promise<string>} empty when the page is not wider than the set width */
const overflow = (width) => evaluate(`(() => { const d = document, m = d.querySelector('#modal'), r = m.getBoundingClientRect();
  const w = Math.max(d.documentElement.scrollWidth, d.body.scrollWidth, m.scrollWidth);
  return w <= ${width} && r.left >= 0 && r.right <= ${width} ? '' : 'page ' + w + ' px, dialog ' + Math.round(r.left) + '..' + Math.round(r.right); })()`);

try {
  await api('POST', 'auth/setup', { name: 'chef', password: PW });
  await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
  ({ start, edge } = await edgeBegin('edge-n1-'));
  await edgeCookie(edge, api.jar['a'] || Object.values(api.jar)[0], S.H);

  await setFeatures(api, { wishes: true, wish_dates: false });
  ok(await openDialog(), 'function wish_dates off: dialog open');
  ok(await evaluate("!document.querySelector('#modal input[name=wanted_by]')"), 'function wish_dates off: no field Wunschtermin');

  await setFeatures(api, { wishes: true, delivery_date: true, wish_dates: true });
  for (const [dark, width] of [[false, 375], [false, 1280], [true, 375], [true, 1280]]) {
    {
      const tag = `${width} px ${dark ? 'dark' : 'light'}`;
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      ok(await openDialog(), `${tag}: dialog open`);
      const field = await evaluate(`(() => { const i = document.querySelector('#modal input[name=wanted_by]'); if (!i) return null;
        const r = i.getBoundingClientRect(), l = i.closest('label');
        return { type: i.type, label: l.innerText.replace(/\\s+/g, ' ').trim(), width: Math.round(r.width), inside: r.right <= ${width} && r.left >= 0 }; })()`);
      const good = field && field.type === 'date' && field.label === 'Wunschtermin (optional)' && field.inside;
      ok(good, `${tag}: field "${field && field.label}" (${field && field.width} px) inside the dialog`);
      ok((await overflow(width)) === '', `${tag}: no sideways overflow`);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(SHOTS, `wish-date-${width}-${dark ? 'dark' : 'light'}.png`), Buffer.from(data, 'base64'));
      }
    }
  }

  // the value goes along with a guest chosen: api stubbed in the page, the call must carry wanted_by
  const sent = await evaluate(`(async () => { const calls = [], real = window.api;
    window.api = async (m, p, b) => { calls.push({ m, p, b }); return { guest: { name: 'Anna' } }; };
    try { await wishForGuestSend({ for_guest: '2', title: 'Vase', wanted_by: '${WANTED}' }, '', null); } finally { window.api = real; }
    return calls; })()`);
  ok(sent.length === 1 && sent[0].p === 'gateway/guests/2/wish' && sent[0].b.wanted_by === WANTED && !('for_guest' in sent[0].b),
    `with a guest: the call carries wanted_by (${JSON.stringify(sent[0] && sent[0].b)})`);

  // own wish through the dialog: the field is submitted and the app stores the date
  ok(await openDialog(), 'dialog open for the own wish');
  await evaluate(`(() => { const f = document.querySelector('#modal form'); f.querySelector('[name=title]').value = 'Handyhalter';
    f.querySelector('[name=wanted_by]').value = '${WANTED}'; f.requestSubmit(); })()`);
  let stored = null;
  await waitUntil(async () => (stored = ((await api('GET', 'wishes')).body.items || []).find((w) => w.title === 'Handyhalter') || null), 20000, 150);
  ok(stored && stored.wanted_by === WANTED, `own wish: the app stores the date (${stored && stored.wanted_by})`);
} finally {
  if (edge) edge['closeEdge']();
  if (start) await edgeStop(start);
  S.stop();
}
