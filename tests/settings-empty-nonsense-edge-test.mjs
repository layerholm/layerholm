// Every text and number field of every settings form, emptied and then filled with nonsense, saved and reloaded, at 375 and 1280 px:
// the server never fails, a refusal is a German sentence, and afterwards no field or setting holds "NaN", "undefined" or "null",
// and the page does not run over the screen. The forms come from tests/settings-fields-forms.mjs. Without Edge: skipped.
import './offline.mjs';
import { ok, client, startServer, setFeatures, tempDir } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { overflowOn, settled } from './edge-cdp.mjs';
import { settingsForms } from './settings-fields-forms.mjs';
import { FEATURES } from '../layerholm/lib/core/features.js';

requireEdge();
const s = await startServer(), call = client(s.H);
const dir = tempDir('settings-nonsense-');
const NONSENSE = ['', 'x"<b>ü', '-999999999999', '1e99', ' '.repeat(3)];
const OPEN = `document.querySelectorAll('details').forEach((d) => { d.open = true; })`;
const READY = `document.querySelector('#set-form') && document.querySelector('#ki-form') && document.querySelector('#stor-form')
  && document.querySelector('#backup-form') && document.querySelector('#receiptarchive-form') && document.querySelector('#slight-form')`;
/** Keeps refused writes of the page. */
const REFUSALS = `window.__refused = []; window.__writes = 0;
  const __f = window.fetch.bind(window); window.fetch = async (u, o) => { if (o && o.method !== 'GET') window.__writes += 1; const r = await __f(u, o);
  if (o && o.method !== 'GET' && r.status >= 400) window.__refused.push({ what: o.method + ' ' + u, status: r.status, text: await r.clone().text() }); return r; };`;

/** Page script: put `value` into every typed field of the form and send it. @param {string} form @param {string} value @returns {string} */
const fill = (form, value) => `(() => { const f = document.querySelector(${JSON.stringify(form)}); if (!f) return false;
  for (const e of f.querySelectorAll('input[name], textarea[name]')) {
    if (['checkbox', 'radio', 'file', 'hidden'].includes(e.type)) continue;
    e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
  }
  f.noValidate = true; f.requestSubmit(); return true; })()`;
/** Page script: fields that show a broken value. */
const BROKEN = `JSON.stringify([...document.querySelectorAll('#view input[name], #view textarea[name]')]
  .filter((e) => /^(NaN|undefined|null|\\[object.*)$/.test(e.value)).map((e) => e.name + '=' + e.value))`;

/** Send every form filled with `value`; returns what was refused and what of it is no sentence for people.
 * @param {any} page
 * @param {any} edge
 * @param {string} value
 * @returns {Promise<{ failed: string[], odd: string[], refused: number }>} */
async function sendAll(page, edge, value) {
  const all = [];
  for (const spec of settingsForms(dir)) {
    await page.inPage(OPEN);
    await page.inPage(fill(spec.form, value));
    await settled(edge, 150);
    const answers = JSON.parse(await page.inPage('JSON.stringify(window.__refused.splice(0))'));
    all.push(...answers.map((r) => ({ ...r, line: `${spec.form}: ${r.what} ${r.status} ${r.text.slice(0, 150)}` })));
    await page.inPage(`document.querySelectorAll('dialog[open]').forEach((d) => d.close())`);
  }
  const failed = all.filter((r) => r.status >= 500).map((r) => r.line);
  const odd = all.filter((r) => r.status < 500 && /TypeError|SyntaxError|Cannot |undefined|NaN|\[object|is not|must /.test(r.text)).map((r) => r.line);
  return { failed, odd, refused: all.length };
}

/** After a reload: no field and no stored setting is broken, nothing runs over the screen.
 * @param {any} page
 * @param {any} edge
 * @param {string} tag
 * @param {number} width */
async function lookAfterwards(page, edge, tag, width) {
  await page.open('#settings', READY);
  await page.inPage(OPEN);
  const broken = JSON.parse(await page.inPage(BROKEN));
  ok(!broken.length, `${tag}: no field holds a broken value ${broken.join(' ')}`);
  const stored = (await call('GET', 'settings')).text.match(/"[a-z_]+":"(NaN|undefined|null|\[object[^"]*)"/g);
  ok(!stored, `${tag}: no broken setting stored ${stored}`);
  const wide = await overflowOn(edge, width);
  ok(!wide, `${tag}: nothing runs over the screen ${wide}`);
}

/** One round: every form with `value`, then reload and look. @param {any} page @param {any} edge @param {string} value @param {number} width */
async function round(page, edge, value, width) {
  const tag = `${width} px ${JSON.stringify(value)}`;
  await page.open('#settings', READY);
  const { failed, odd, refused } = await sendAll(page, edge, value);
  const writes = await page.inPage('window.__writes');
  // empty and nonsense are refused by some forms and saved as a default by others; either way most of them send something
  ok(writes >= 8, `${tag}: the forms were really sent (${writes} writes, ${refused} refused)`);
  ok(!failed.length, `${tag}: the server never fails ${failed.join(' | ')}`);
  ok(!odd.length, `${tag}: every refusal is a sentence for people ${odd.join(' | ')}`);
  await lookAfterwards(page, edge, tag, width);
}

/** Both widths, every value. @param {any} page @param {any} edge */
async function run(page, edge) {
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: REFUSALS });
  for (const [i, value] of NONSENSE.entries()) {
    const width = i % 2 ? 1280 : 375;
    for (const w of value === '' ? [375, 1280] : [width]) {
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 700 });
      await round(page, edge, value, w);
    }
  }
}

await call('POST', 'auth/setup', { name: 'Chef', password: 'Testpasswort-123' });
await setFeatures(call, Object.fromEntries(FEATURES.map((f) => [f.key, true])));
await call('POST', 'printers', { name: 'Zweiter' });
await edgeSession('edge-settings-nonsense-', s, call, run);
