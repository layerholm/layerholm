// Every button or file field that restores a backup or reads in a package sends one request on a double tap and is free again after a
// cancelled question: settings (move package, backup row, NAS window) and setup screen (move package, NAS window, Home Assistant copy).
// The requests are stubs in the page, nothing is restored and no network target is searched. Edge headless, 127.0.0.1 only.
// Without Edge the test reports SKIPPED. Run: node tests/restore-double-tap-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ok, skip, startServer, tempDir } from './helpers.mjs';
import { EDGE, settled } from './edge-cdp.mjs';
import { PASSWORD, adminServer, edgePage } from './restore-edge-page.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }

const { s, api } = await adminServer('lh-tap-edge-');
await api('POST', 'backup-plan/encryption-setup', { password: PASSWORD, confirmed: true });
await api('POST', 'backups', {});
const freshData = tempDir('lh-tap-fresh-');
fs.writeFileSync(path.join(freshData, 'ha-backup-restore.db'), 'stub'); // the setup screen offers it
const fresh = await startServer({ data: freshData });

const page = edgePage('edge-tap-'), { inPage, see } = page;

/** Stubs in the page: questions are counted and wait for __answer(), requests are counted and never touch the server. */
const STUBS = `window.__asks = []; window.__posts = 0; window.confirm = () => true; window.alert = (t) => sessionStorage.setItem('alert', t);
  window.backupPasswordQuestion = () => new Promise((r) => window.__asks.push(r));
  window.__answer = (v) => window.__asks.splice(0).forEach((r) => r(v));
  const realApi = window.api;
  window.api = (m, p, b) => m === 'POST' && /restore$/.test(p) ? (window.__posts++, new Promise(() => {})) : realApi(m, p, b);
  window.backupFetch = (m, p) => p === 'migration/nas/list' ? Promise.resolve([{ name: 'a.tar', kind: 'night', date: '2026-12-01', size: 1 }])
    : p === 'migration/nas/restore' ? (window.__posts++, new Promise(() => {})) : Promise.reject(new Error('stub'));
  window.authMigrationUpload = () => { window.__posts++; return new Promise(() => {}); };
  const realFetch = window.fetch;
  window.fetch = (url, o) => o && o.method === 'POST' && String(url).endsWith('migration/ha-copy') ? (window.__posts++, window.__ha(o))
    : realFetch(url, o);`;

/** Put the stubs into the page and reset the counters. */
const stub = async () => { await settled(page.window());await inPage(`(() => { ${STUBS} })()`); };
/** Two clicks in a row, like a double tap. @param {string} selector */
const tapTwice = (selector) => inPage(`(() => { const b = document.querySelector('${selector}'); b.click(); b.click(); })()`);
/** A user chooses a file twice; a locked field offers no second choice. @param {string} selector */
const chooseTwice = (selector) => inPage(`(() => { const f = document.querySelector('${selector}');
  for (let i = 0; i < 2; i++) { if (f.disabled) continue; const dt = new DataTransfer(); dt.items.add(new File(['x'], 'move.tar'));
    f.files = dt.files; f.dispatchEvent(new Event('change')); } })()`);
/** @returns {Promise<number>} requests sent so far */
const posts = () => inPage('window.__posts');

/** A button with a password question: cancel frees it, then a double tap asks once and sends once. @param {string} what @param {string} selector */
async function asked(what, selector) {
  await tapTwice(selector);
  ok(await see('window.__asks.length > 0') && await inPage('window.__asks.length') === 1, `${what}: double tap asks once`);
  await inPage('window.__answer(null)');
  ok(await see(`!document.querySelector('${selector}').disabled`), `${what}: cancelled, free again`);
  await tapTwice(selector);
  await see('window.__asks.length > 0');
  await inPage("window.__answer('pw')");
  await see('window.__posts > 0');
  ok(await posts() === 1, `${what}: one request (${await posts()})`);
}
/** A file field: a second choice while the first is read in does nothing. @param {string} what @param {string} selector */
async function field(what, selector) {
  await chooseTwice(selector);
  await see('window.__posts > 0');
  ok(await posts() === 1, `${what}: one request (${await posts()})`);
}
/** Open the settings, signed in. */
async function settings() {
  await page.signedIn(s.H, '#settings?g=backup');
  ok(await see("!!document.querySelector('#move-in') && !!document.querySelector('[data-backuprestore]')"), 'settings stand');
  await stub();
}
/** Open the setup screen of the fresh installation. */
async function setup() {
  await page.open(`${fresh.H}/`);
  ok(await see("!!document.querySelector('#auth-move') && !!document.querySelector('#auth-ha-copy')"), 'setup screen stands');
  await stub();
}
/** Show the NAS window with one stubbed backup in an element of the page. @param {string} out selector */
async function nasList(out) {
  await inPage(`backupNasShow(document.querySelector('${out}'), { target: '' }, () => {})`);
  ok(await see("!!document.querySelector('[data-backup-nas]')"), 'NAS list stands');
}

try {
  await page.begin();
  await settings();
  await field('settings, move package', '#move-in');
  await settings();
  await asked('settings, backup row', '[data-backupenc]');
  await settings();
  await nasList('#move-prog');
  await asked('settings, NAS window', '[data-backup-nas]');
  await setup();
  await field('setup, move package', '#auth-move');
  await setup();
  await nasList('#auth-move-prog');
  await asked('setup, NAS window', '[data-backup-nas]');
  await setup();
  await inPage("window.__ha = () => Promise.resolve(new Response(JSON.stringify({ package_note: 'Hinweis zum Paket.' })))");
  await tapTwice('#auth-ha-copy');
  ok(await see("sessionStorage.getItem('alert') === 'Eingespielt. Hinweis zum Paket.'"), 'HA copy: the note about the package is shown');
  // the page reloads itself after the note: wait for it before the next address is loaded
  await see("window.__posts === undefined && !!document.querySelector('#auth-ha-copy')");
  await settled(page.window());
  await setup();
  await inPage('window.__ha = () => new Promise(() => {})');
  await tapTwice('#auth-ha-copy');
  await see('window.__posts > 0');
  ok(await posts() === 1, `HA copy: one request (${await posts()})`);
} finally {
  await page.end();
  await s.stop();
  await fresh.stop();
}
