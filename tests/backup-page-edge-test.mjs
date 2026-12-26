// K1c in Edge (headless, DevTools protocol, 127.0.0.1 only), light and dark, 375 and 1280 px:
//  - the backup list of "Datensicherung" (#backup-list): at 375 px the text gets the full row width and the buttons stand below it (it wrapped word by word
//    before, because the two buttons took the width), at 1280 px nothing changes (one line, buttons right of the text),
//  - the sentence about the receipt archive (encryption on and receipt archive on), once,
//  - with a broken key the long text stands once on the page (the warning at the top only refers to the section),
//  - no sideways overflow against the SET width (see console-edge-test.mjs: the layout viewport grows with the content at 375 px).
// With the environment variable K1C_SHOTS=<folder> the test also writes one PNG per case there (for looking at them).
// Counter-check: without the rule `.item.backup-row` in style.css the text column at 375 px is a few words wide and the test turns red.
// Without Edge: the test is skipped. Run: node tests/backup-page-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, client, tempDir, setFeatures, waitUntil } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';
import { DB_NAME } from '../layerholm/lib/db/database-name.js';
import { OLD_ENC } from './legacy/german-data.mjs';

if (!EDGE) { skip('Edge not found (set EDGE_PATH)'); process.exit(0); }

const PASSWORD = 'Password for the backup 1';
const ACCOUNT = 'Account-password-for-test-9';
const SHOTS = process.env.K1C_SHOTS || '';
const MIN_TEXT_PX = 250;
const archive = tempDir('lh-k1c-edge-archive-');
const data = tempDir('lh-k1c-edge-');
/** @type {any} */ let edge;
/** @type {any} */ let start;

/**
 * Send a DevTools command to the open page.
 * @param {string} method
 * @param {object} [params]
 * @returns {Promise<any>}
 */
function send(method, params) { return edge.dispatch(method, params); }
/**
 * Run JavaScript in the open page.
 * @param {string} code
 * @returns {Promise<any>}
 */
function evaluate(code) { return edge['evalInPage'](code); }
/**
 * Open the backup settings and wait until the list and the encryption section stand.
 * @param {string} base address of the app
 * @returns {Promise<boolean>}
 */
async function openBackup(base) {
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: `${base}/#settings?g=backup&f=backup-crypto` });
  const ready = "document.querySelector('#backup-list .item') && document.querySelector('#backup-crypto')";
  const stands = await waitUntil(() => evaluate(`(() => { try { return !!(${ready}); } catch { return false; } })()`), 30000);
  await settled(edge);
  return stands;
}
/**
 * Overflow against the set width (the only fixed value).
 * @param {number} width
 * @returns {Promise<string>} empty if it fits
 */
async function overflow(width) {
  return evaluate(`(() => { const wide = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    return wide <= ${width} ? '' : wide + ' px wide'; })()`);
}
/**
 * Measure the first row of the backup list.
 * @returns {Promise<{ text: number, row: number, wraps: boolean, buttonsIn: boolean, below: boolean }>}
 */
async function rowMeasure() {
  return evaluate(`(() => {
    const row = document.querySelector('#backup-list .item'), grow = row.querySelector('.grow'), r = row.getBoundingClientRect(), g = grow.getBoundingClientRect();
    const btns = [...row.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect());
    return { text: Math.round(g.width), row: Math.round(r.width), wraps: getComputedStyle(row).flexWrap === 'wrap',
      buttonsIn: btns.every((b) => b.left >= r.left - 1 && b.right <= r.right + 1), below: btns.every((b) => b.top >= g.bottom - 1) };
  })()`);
}
/**
 * Write a screenshot of the whole page when K1C_SHOTS is set.
 * @param {string} name file name without ending
 * @returns {Promise<void>}
 */
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data: png } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(png, 'base64'));
  for (const part of ['#backup-list .item', '#backup-crypto']) { // the two parts that changed, as the visible screen after scrolling to them
    await evaluate(`(() => { const e = document.querySelector('${part}'); document.body.prepend(e.closest('.card') || e); scrollTo(0, 0); })()`);
    await settled(edge);
    const { data: view } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, `${name}${part.replace('#', '-').replace(/ .*/, '')}.png`), Buffer.from(view, 'base64'));
  }
}
/**
 * All four cases (375 and 1280 px, light and dark) of one state.
 * @param {string} base address of the app
 * @param {string} label name of the state, for the messages and files
 * @param {(tag: string, width: number) => Promise<void>} check
 * @returns {Promise<void>}
 */
async function eachCase(base, label, check) {
  for (const dark of [false, true]) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    for (const width of [375, 1280]) {
      const tag = `${label}, ${width} px ${dark ? 'dark' : 'light'}`;
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 700 });
      ok(await openBackup(base), `${tag}: the page stands`);
      await check(tag, width);
      await shot(`${label}-${width}-${dark ? 'dark' : 'light'}`);
    }
  }
}

/** Close the Edge window and remove its profile. @returns {Promise<void>} */
async function closeBrowser() {
  if (edge) edge['closeEdge']();
  if (start) await edgeStop(start);
}

const s = await startServer({ data, 'keepData': true });
const api = client(s.H);
await api('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
await api('POST', 'backup-plan/encryption-setup', { password: PASSWORD, confirmed: true });
await api('POST', 'backups', {});
await api('POST', 'backups', {});
await setFeatures(api, { receipt_archive: true });
await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true }); // the hint "Bevor du verkaufst" would cover the page
await api('PUT', 'receipt-archive', { destination: 'own', target: archive });
try {
  ({ start, edge } = await edgeBegin('edge-k1c-'));
  await edgeCookie(edge, api.jar['a'] || Object.values(api.jar)[0], s.H);
  await eachCase(s.H, 'active', async (tag, width) => {
    // same as in the case 'broken' below: the sentence depends on the encryption state, which arrives with its own request
    await waitUntil(() => evaluate("!!document.querySelector('#backup-cr-receipts')"), 30000);
    const m = await rowMeasure();
    if (width === 375) {
      ok(m.text >= MIN_TEXT_PX && m.wraps && m.buttonsIn && m.below, `${tag}: backup list: text ${m.text} px of ${m.row} px, the buttons below it and inside the row`);
    } else {
      ok(!m.wraps && m.buttonsIn && !m.below && m.text > 300, `${tag}: backup list unchanged: one line, buttons beside the text (text ${m.text} px)`);
    }
    ok((await overflow(width)) === '', `${tag}: no sideways overflow`);
    const sentence = await evaluate("[...document.querySelectorAll('#backup-cr-receipts')].map((e) => e.innerText).join('|')");
    ok(sentence.split('|').length === 1 && /Belegarchiv \(Belege, Rechnungen, Kunden-CSV\) ist nicht verschlüsselt/.test(sentence) && sentence.includes(archive),
      `${tag}: one sentence about the receipt archive with its place (${sentence.slice(0, 60)}…)`);
  });
} catch (e) {
  await closeBrowser(); // the second part uses the same Edge, so it stays open unless this part fails
  throw e;
} finally {
  await s.stop();
}

// ---------- a broken key: the long text once ----------
{
  const d = new DatabaseSync(path.join(data, DB_NAME));
  const stored = JSON.parse(/** @type {any} */ (d.prepare("SELECT value FROM settings WHERE key = 'backup_encryption'").get()).value);
  const cut = { ...stored.key, pub: stored.key.pub.slice(0, 20) };
  d.prepare("UPDATE settings SET value = ? WHERE key = 'backup_encryption'").run(JSON.stringify({ ...stored, key: cut, [OLD_ENC.key]: cut }));
  d.close();
}
const s2 = await startServer({ data, 'keepData': true });
const api2 = client(s2.H);
await api2('POST', 'auth/login', { name: 'chef', password: ACCOUNT });
try {
  await edgeCookie(edge, api2.jar['a'] || Object.values(api2.jar)[0], s2.H);
  await eachCase(s2.H, 'broken', async (tag, width) => {
    // The encryption state arrives with its own request after list and section stand; under load that takes longer than the
    // wait in openBackup. Wait for the state text itself (the test failed with "0 times" when it read the page too early).
    await waitUntil(() => evaluate("document.body.innerText.includes('Du hast zwei Wege')"), 30000);
    const text = await evaluate('document.body.innerText');
    const times = text.split('Du hast zwei Wege').length - 1;
    ok(times === 1, `${tag}: the long text stands once on the page (${times} times)`);
    const warned = /Sicherungen werden NICHT mehr geschrieben/.test(text) && /Wie es weitergeht, steht unten unter/.test(text);
    ok(warned, `${tag}: the warning at the top is short and refers to the section`);
    ok((await overflow(width)) === '', `${tag}: no sideways overflow`);
    ok(!(await evaluate("!!document.querySelector('#backup-cr-receipts')")), `${tag}: no sentence about the receipt archive (the encryption is not active)`);
  });
} finally {
  await closeBrowser();
  await s2.stop();
}
fs.rmSync(archive, { recursive: true, force: true });
fs.rmSync(data, { recursive: true, force: true });
