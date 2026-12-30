// Installing on a click in the browser (Edge headless): the window with the helper, every button with its effect, progress across
// a restart of the app, success and failure, the hints without helper and with the function off, More › Status, the roles. The
// helper itself is played by the test (it reads the request and writes status.json); 375 and 1280 px, light and dark.
// Pictures: LAYERHOLM_SHOTS=<folder>. Without Edge the test is skipped.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, client, setFeatures, waitUntil, tempDir } from './helpers.mjs';
import { EDGE, edgeStart, edgeConnect, edgeStop, edgeCookie, edgeOpen, edgeShot, eachScreen, edgeClean, ERROR_CATCHER } from './edge-cdp.mjs';
import { HELPER_REASONS } from '../layerholm/lib/core/update-helper.js';
import { fakeGithub, programCopy, release, REPO, accounts } from './update-fake.mjs';

if (!EDGE) { skip('Edge fehlt: Update auf Klick im Browser'); process.exit(0); }

const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const TAG = 'v2026.12.24';
const signed = release(TAG, '- Neu');
for (const name of ['layerholm-release.txt', 'layerholm-release.txt.sig']) {
  signed.assets.push({ name, browser_download_url: `${REPO}/releases/download/${TAG}/${name}` });
}
const fake = await fakeGithub(signed);
const state = tempDir('lh-helper-state-');
const program = programCopy('2026-12-10 (abc1234)');
const env = { LAYERHOLM_UPDATE_URL: fake.url, LAYERHOLM_UPDATE_STATE_DIR: state };
let S = await startServer({ dir: program, env });
const call = client(S.H);
const { cookie, account } = accounts(call);
await account('chef', 'admin');
await account('bench', 'workshop');
await setFeatures(call, { self_update: true }, 'chef');
await call('POST', 'update/check', undefined, 'chef');

/** One file of the helper state. */
const put = (/** @type {string} */ name, /** @type {any} */ value) => fs.writeFileSync(path.join(state, name), JSON.stringify(value));
const requestFile = path.join(S.data, 'update-request');
/** The helper: take the request and write a status. @param {string} stateName @param {Record<string, any>} [over] */
const helperSays = (stateName, over = {}) => {
  fs.rmSync(requestFile, { force: true });
  put('status.json', { state: stateName, step: 'download', code: '', tag: TAG, from: '2026-12-10 (abc1234)', to: '2026-12-24 (def5678)',
    started: Math.floor(Date.now() / 1000), finished: stateName === 'running' ? 0 : Math.ceil(Date.now() / 1000), rolled_back: false, ...over });
};
/** Forget today's „Später“ and the last run. */
function forget() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.exec("DELETE FROM settings WHERE key IN ('update_marks', 'update_request')");
  db.close();
  fs.rmSync(path.join(state, 'status.json'), { force: true });
  fs.rmSync(requestFile, { force: true });
}

const browser = await edgeStart('edge-helper-');
const edge = await edgeConnect(browser.socketUrl);
await edge.dispatch('Page.enable');
await edge.dispatch('Network.enable');
// only the other start windows are held back
await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `${ERROR_CATCHER}
  document.addEventListener('DOMContentLoaded', () => { deviceMaybeAsk = () => {}; statusMaybeWhatsNew = async () => {}; });` });
/** Evaluate in the page. */
const js = (/** @type {string} */ code) => edge.evalInPage(code);
/** Click an element. */
const click = (/** @type {string} */ selector) => js(`document.querySelector('${selector}').click()`);
/** Click a window button by its words. */
const button = (/** @type {string} */ words) => js(`[...document.querySelectorAll('#modal button')].find((b) => b.textContent.trim() === '${words}').click()`);
const TITLE = "(document.querySelector('#modal[open] h2')?.textContent || '')";
/** Text of the open window. */
const bodyText = () => js("document.querySelector('#modal .m-body')?.textContent || ''");
/** Wait for a window with this title ('' = none). */
const titleIs = (/** @type {string} */ t) => waitUntil(async () => (await js(TITLE)) === t, 15000);
/** Wait for an element. */
const has = (/** @type {string} */ selector) => waitUntil(async () => js(`!!document.querySelector('${selector}')`), 15000);
/** Open the app as an account. @param {string} name @param {string} [hash] */
async function open(name, hash = '#stock') {
  await edge.dispatch('Network.clearBrowserCookies');
  for (const pair of cookie[name].split('; ')) await edgeCookie(edge, pair, S.H);
  await edgeOpen(edge, `${S.H}/${hash}`, "typeof updStart === 'function' && document.querySelector('.tabbar a') && typeof me !== 'undefined' && me");
}
/** Pictures and overflow in all four screens. @param {string} name */
async function screens(name) {
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `${name} ${tag}`, width);
    ok(await js("(() => { const b = document.querySelector('#modal .m-body'); return !b || b.scrollWidth <= b.clientWidth + 1; })()"),
      `${name} ${tag}: nichts ragt seitlich aus dem Fenster`);
    await edgeShot(edge, SHOTS, `${name}-${tag.replaceAll(' ', '-')}`);
  });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
}
/** From the window „Update verfügbar“ to the question of the helper. */
async function toQuestion() {
  forget();
  await open('chef');
  await titleIs('Update verfügbar');
  await button('Jetzt installieren');
  return titleIs(`${TAG} jetzt installieren?`);
}

try {
  // ---- without the helper: the command that sets it up ----
  forget();
  await open('chef');
  await titleIs('Update verfügbar');
  await js("window.copied = ''; navigator.clipboard.writeText = async (t) => { window.copied = t; };");
  await button('So installierst du');
  ok(await titleIs(`${TAG} installieren`) && await has('#upd-offer'), 'ohne Helfer: Weg von Hand mit Angebot');
  ok(/WITH_UPDATE_HELPER=1/.test(await bodyText()) || !(await js("document.querySelector('#upd-cmd-3')")), 'Befehl zum Einrichten');
  if (await js("!!document.querySelector('[data-upd-copy=\"3\"]')")) {
    await click('[data-upd-copy="3"]');
    ok(await waitUntil(async () => /WITH_UPDATE_HELPER=1 bash layerholm\/install\.sh$/.test(await js('window.copied'))), 'Befehl kopiert');
  } else ok(false, 'Kopierknopf zum Einrichten fehlt');
  await screens('no-helper');
  await button('Fertig');

  // ---- helper there, function off: say where to switch it on ----
  put('helper.json', { protocol: 1, key: true });
  await setFeatures(call, { self_update: false }, 'chef');
  forget();
  await open('chef');
  await titleIs('Update verfügbar');
  await button('So installierst du');
  ok(await titleIs(`${TAG} installieren`) && /Updates auf Klick einspielen/.test(await bodyText()), 'ausgeschaltet: Hinweis auf den Schalter');
  await button('Fertig');
  ok((await call('POST', 'update/install', { tag: TAG }, 'chef')).status === 409, 'ausgeschaltet: Server lehnt ab');
  await setFeatures(call, { self_update: true }, 'chef');

  // ---- roles ----
  ok((await call('POST', 'update/install', { tag: TAG }, 'bench')).status === 403 && !fs.existsSync(requestFile), 'Werkstatt darf nicht');
  ok((await call('GET', 'update/install', undefined, 'bench')).status === 403, 'Werkstatt sieht den Lauf nicht');

  // ---- the question: cancel, by hand, refusal ----
  ok(await toQuestion(), 'mit Helfer: eine klare Frage');
  const text = await bodyText();
  ok(['sichert die Datenbank', 'ein paar Minuten weg', 'wieder die alte', '2026-12-10 (abc1234)'].every((w) => text.includes(w)), 'Frage nennt Sicherung, Dauer, Rückweg');
  await screens('question');
  await button('Abbrechen');
  ok(await titleIs('') && !fs.existsSync(requestFile), '„Abbrechen“ startet nichts');
  ok(await toQuestion(), 'Frage erneut');
  await click('#upd-manual');
  ok(await titleIs(`${TAG} installieren`) && !fs.existsSync(requestFile), '„Lieber von Hand“ zeigt den Befehl, startet nichts');
  await button('Fertig');
  ok(await toQuestion(), 'Frage erneut');
  await setFeatures(call, { self_update: false }, 'chef');
  await button('Update starten');
  ok(await waitUntil(async () => /ausgeschaltet/.test(await js('document.body.innerText'))) && (await js(TITLE)).endsWith('?') && !fs.existsSync(requestFile),
    'Ablehnung: Meldung, Fenster bleibt, kein Auftrag');
  await setFeatures(call, { self_update: true }, 'chef');
  await js('window.__errors = []'); // the refusal is logged by the app on purpose

  // ---- start, progress, restart of the app, success ----
  await button('Update starten');
  ok(await has('#upd-step') && /startet/.test(await bodyText()), 'Fortschritt: wartet auf den Helfer');
  ok(fs.readFileSync(requestFile, 'utf8') === `${TAG}\n`, 'Auftrag enthält nur den Namen');
  helperSays('running', { step: 'verify' });
  ok(await waitUntil(async () => /Prüft/.test(await bodyText()), 10000), 'Schritt „prüfen“ erscheint');
  await screens('running');
  const port = S.port, data = S.data;
  S.srv.kill();
  ok(await waitUntil(async () => /startet gerade neu/.test(await bodyText()), 15000), 'während des Neustarts sagt das Fenster Bescheid');
  S = await startServer({ dir: program, env, port, data });
  helperSays('ok', { step: 'done' });
  ok(await has('#upd-done'), 'Erfolg nach dem Neustart');
  ok(/2026-12-24 \(def5678\)/.test(await bodyText()), 'neue Version genannt');
  await screens('done');
  const log = (await call('GET', 'log', undefined, 'chef')).body;
  const words = JSON.stringify(log);
  ok(words.includes(`Update auf ${TAG} angestoßen`) && words.includes(`Update auf ${TAG} eingespielt`) && words.includes('chef'), 'Protokoll: wer, was');
  await click('#upd-reload');
  ok(await waitUntil(async () => (await js('typeof updTick')) === 'function' && !(await js("document.querySelector('#upd-done')")), 15000),
    '„Seite neu laden“ lädt neu, das Ergebnis kommt nicht noch einmal');

  // ---- closing while it runs, coming back, failure with the way by hand ----
  await toQuestion();
  await button('Update starten');
  await has('#upd-step');
  await button('Schließen');
  ok(await titleIs(''), '„Schließen“ während des Laufs');
  // the window reports its closing a moment later (dialog event)
  ok(await waitUntil(async () => (await js('updHidden')) === TAG), 'gemerkt: auf dieser Seite weggelegt');
  await js('updTick()');
  ok((await js(TITLE)) === '', 'kommt auf dieser Seite nicht von selbst wieder');
  helperSays('failed', { code: 'signature', step: 'verify' });
  await open('chef');
  ok(await has('#upd-failed'), 'später: der Fehler wird gemeldet');
  const failed = await bodyText();
  ok(/Signatur/.test(failed) && /nichts geändert/.test(failed) && /install\.sh/.test(failed), 'Grund, Stand und Weg von Hand');
  // the command exists for Linux installations only; this machine may be another one
  if (await js("!!document.querySelector('#modal [data-upd-copy=\"1\"]')")) {
    await js("window.copied = ''; navigator.clipboard.writeText = async (t) => { window.copied = t; };");
    await click('#modal [data-upd-copy="1"]');
    ok(await waitUntil(async () => /bash layerholm\/install\.sh/.test(await js('window.copied'))), 'Befehl von Hand kopiert');
  } else skip('Knopf „Befehl kopieren“ im Fehlerfenster: den Befehl zeigt die App nur auf Linux-Installationen');
  await js(`window.failedLinux = updFailedHtml({ state: 'failed', code: 'download', reason: 'x', tag: '${TAG}', rolled_back: false },
    { install: { command: 'cmd && bash layerholm/install.sh' } })`);
  ok(/upd-cmd-1/.test(await js('window.failedLinux')), 'Linux: Fehlerfenster mit Befehl zum Kopieren');
  await screens('failed');

  // ---- the same windows on a Windows installation (the server under test runs elsewhere, so the page gets its data here) ----
  await button('Schließen');
  const page = `${REPO}/releases/tag/${TAG}`;
  const windows = { tag: TAG, current: '2026-12-10 (abc1234)', url: page, notes: [], printing: false,
    install: { kind: 'windows', mode: 'manual', helper: 'no_helper', helper_command: '', command: '', setup_url: `${REPO}/releases/download/${TAG}/Layerholm-Setup.exe` } };
  await js(`window.winData = ${JSON.stringify(windows)}; updInstallManual(winData)`);
  ok(/Kreuze im Setup Update-Helfer einrichten an/.test(await bodyText()) && !/WITH_UPDATE_HELPER/.test(await bodyText()), 'Windows ohne Helfer: Haken im Setup statt Befehl');
  await screens('windows-no-helper');
  await button('Fertig');
  await js('updInstallHelper(winData)');
  ok(/virtuellen Maschine mit Windows/.test(await bodyText()) && !/Proxmox/.test(await bodyText()), 'Windows: Frage nennt Windows, nicht Proxmox');
  await screens('windows-question');
  await button('Abbrechen');
  await js(`updProgress({ state: 'failed', code: 'blocked', system: 'windows', tag: '${TAG}', rolled_back: false, reason: ${JSON.stringify(HELPER_REASONS.blocked)} }, winData)`);
  const blocked = await bodyText();
  ok(/nichts geändert/.test(blocked) && /update-state\\update\.log/.test(blocked) && !/install\.sh|\/var\/log/.test(blocked), 'Windows: Fehlerfenster mit dem Weg über das Setup');
  ok((await js("document.querySelector('#upd-failed ~ p a')?.href || ''")).startsWith(page), 'Windows: Verweis auf die Projektseite');
  await screens('windows-failed');
  ok(/Update-Helfer einrichten/.test(await js("statusSelfHtml({ state: 'no_helper', command: '', system: 'windows' })")), 'Status unter Windows: Haken im Setup');
  await button('Schließen');
  await open('chef');
  ok(await waitUntil(async () => (await js(TITLE)) !== 'Update', 3000) && !(await js("document.querySelector('#upd-failed')")), 'gesehen: nicht noch einmal');

  // ---- More › Status ----
  forget();
  for (const [name, setup] of [['ready', () => put('helper.json', { protocol: 1, key: true })], ['no_key', () => put('helper.json', { protocol: 1, key: false })],
    ['no_helper', () => fs.rmSync(path.join(state, 'helper.json'))]]) {
    /** @type {() => void} */ (setup)();
    await open('chef', '#status');
    await js('formModal.close()');
    ok(await has('#st-update-self'), `Status ${name}: Hinweis`);
    const said = await js("document.querySelector('#st-update-self').textContent");
    ok(name === 'ready' ? /Jetzt installieren/.test(said) : name === 'no_key' ? /keinen Schlüssel/.test(said) : /WITH_UPDATE_HELPER=1/.test(said), `${name}: ${said.slice(0, 60)}`);
    if (name === 'no_helper') {
      await js("window.copied = ''; navigator.clipboard.writeText = async (t) => { window.copied = t; };");
      await click('#st-update-copy');
      ok(await waitUntil(async () => /WITH_UPDATE_HELPER=1/.test(await js('window.copied'))), 'Status: Befehl kopiert');
      await screens('status');
    }
  }
} finally {
  await edgeStop(browser);
  await S.stop();
  fake.close();
}
