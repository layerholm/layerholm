// "Delete unencrypted packages" in Edge (headless, DevTools protocol, 127.0.0.1 only), 375 and 1280 px, light and dark:
//  - with plain packages left: the line with count, size, oldest date and the button, the NAS note, no sideways overflow, the button inside the screen,
//  - a click (the question answered with yes) deletes them, then the section says that none are left,
//  - without plain packages: only the "none" line.
// With PLAIN_SHOTS=<folder> the test also writes one PNG of the encryption section per case there (for looking at them).
// Without Edge the test reports SKIPPED. Run: node tests/plain-packages-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil, ok, skip, startServer, client, tempDir } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, settled } from './edge-cdp.mjs';
import { OLD_BEFORE_RESTORE } from './legacy/old-file-names.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const PASSWORD = 'Passwort fuer die Sicherung 1', ACCOUNT = 'Konto-Passwort-fuer-Test-9';
const SHOTS = process.env.PLAIN_SHOTS || '';
const data = tempDir('lh-plain-edge-'), backups = path.join(data, 'backups');
const SCREENS = [375, 1280].flatMap((width) => [false, true].map((dark) => ({ width, dark })));
const CARD = "document.querySelector('#backup-cr-plaintext')";
/** @type {any} */ let edge;
/** @type {any} */ let start;
/** Run JavaScript in the page. @param {string} code @returns {Promise<any>} */
const inPage = (code) => edge['evalInPage'](code);

/** Send a DevTools command. @param {string} method @param {object} params @returns {Promise<any>} */
const set = (method, params) => edge.dispatch(method, params);
/**
 * Show the page in one screen setting and wait until the encryption card shows the state of the plain packages.
 * @param {string} base address of the app
 * @param {{ width: number, dark: boolean }} screen width and colour scheme
 * @returns {Promise<boolean>} the card stands
 */
async function showCard(base, screen) {
  await set('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: screen.dark ? 'dark' : 'light' }] });
  await set('Emulation.setDeviceMetricsOverride', { width: screen.width, height: 900, deviceScaleFactor: 1, mobile: screen.width < 700 });
  await set('Page.navigate', { url: 'about:blank' });
  await set('Page.navigate', { url: `${base}/#settings?g=backup&f=backup-crypto` });
  const stands = await waitUntil(() => inPage(`!!${CARD}`), 30000, 200);
  await settled(edge);
  return stands;
}
/**
 * Check one state on all four screens, with a picture of each when PLAIN_SHOTS is set.
 * @param {string} base address of the app
 * @param {string} label name of the state
 * @param {(tag: string, width: number) => Promise<void>} check what to look at
 * @returns {Promise<void>}
 */
async function eachScreen(base, label, check) {
  for (const screen of SCREENS) {
    const tag = `${label}, ${screen.width} px ${screen.dark ? 'dark' : 'light'}`;
    ok(await showCard(base, screen), `${tag}: the page stands`);
    await check(tag, screen.width);
    const wide = await inPage('Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)');
    ok(wide <= screen.width, `${tag}: no sideways overflow (${wide} px)`);
    const place = await inPage("(() => { const b = document.querySelector('#backup-cr-plaintext-remove'); const r = b && b.getBoundingClientRect();"
      + ' return r ? [r.left, r.right] : null; })()');
    if (place) ok(place[0] >= 0 && place[1] <= screen.width, `${tag}: the button stands inside the screen`);
    if (!SHOTS) continue;
    fs.mkdirSync(SHOTS, { recursive: true });
    await inPage("document.querySelector('#backup-crypto').scrollIntoView({ block: 'start' })");
    await settled(edge);
    const png = await set('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, `${label}-${tag.split(', ')[1].replace(' px ', '-')}.png`), Buffer.from(png.data, 'base64'));
  }
}

const s = await startServer({ data, 'keepData': true });
const api = client(s.H);
await api('POST', 'auth/setup', { name: 'chef', password: ACCOUNT });
await api('POST', 'backups', {}); // plain package of today
await api('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true });
await api('POST', 'backup-plan/encryption-setup', { password: PASSWORD, confirmed: true });
await api('POST', 'backups', {});
const early = fs.readdirSync(backups).find((n) => /^layerholm-\d{4}-\d{2}-\d{2}-\d{4}\.tar$/.test(n)) || '';
fs.copyFileSync(path.join(backups, early), path.join(backups, 'layerholm-2026-11-01.tar')); // a plain old package, real head
const oldState = path.join(backups, OLD_BEFORE_RESTORE); // old state before a restore: goes with the rest, the question names it
fs.writeFileSync(oldState, Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(200)]));
fs.utimesSync(oldState, new Date(Date.now() - 30 * 86400000), new Date(Date.now() - 30 * 86400000));
try {
  ({ start, edge } = await edgeBegin('edge-plain-'));
  await edgeCookie(edge, api.jar['a'] || Object.values(api.jar)[0], s.H);
  await eachScreen(s.H, 'present', async (tag) => {
    const text = await inPage(`${CARD}.textContent`);
    ok(/3 unverschlüsselte Pakete \(.*, das älteste vom \d\d\.\d\d\.\d{4}\)/.test(text) && /NAS-Ziel/.test(text), `${tag}: count, size, oldest date and NAS note`);
    ok(await inPage("!!document.querySelector('#backup-cr-plaintext-remove')"), `${tag}: the button is there`);
  });
  ok(await showCard(s.H, SCREENS[1]), 'click: the page stands');
  await inPage('window.confirm = (q) => { window.__q = q; return true; }');
  await inPage("document.querySelector('#backup-cr-plaintext-remove').click()");
  await waitUntil(() => inPage(`${CARD} && !document.querySelector('#backup-cr-plaintext-remove')`), 30000, 200);
  ok(/nicht rückgängig/.test(await inPage('window.__q || ""')), 'click: the question says that it cannot be undone');
  const question = await inPage('window.__q || ""');
  ok(/3 unverschlüsselten Dateien/.test(question) && /2 Tagessicherungen/.test(question) && /1 Stand vorher/.test(question),
    `click: the question names count and kinds (${JSON.stringify(question.slice(0, 160))})`);
  ok(!fs.existsSync(oldState), 'click: the old state copy is gone too');
  ok(!fs.existsSync(path.join(backups, 'layerholm-2026-11-01.tar')) && !fs.existsSync(path.join(backups, early)), 'click: the plain packages are gone from the folder');
  ok(fs.readdirSync(backups).some((n) => /^layerholm-\d{4}-\d{2}-\d{2}\.tar$/.test(n)), 'click: the encrypted package of today stays');
  await eachScreen(s.H, 'none', async (tag) => {
    const text = await inPage(`${CARD}.textContent`);
    ok(/liegen keine unverschlüsselten Pakete/.test(text) && !(await inPage("!!document.querySelector('#backup-cr-plaintext-remove')")), `${tag}: "none left", no button`);
  });
} finally {
  if (edge) edge['closeEdge']();
  if (start) await edgeStop(start);
  await s.stop();
  fs.rmSync(data, { recursive: true, force: true });
}
