// Window „Update verfügbar“ in the browser (Edge headless), end to end with a stand-in for GitHub: every button with its effect and
// after a reload, all roles, never over another window or while typing, never on wall display and tablet, release text as plain
// text, 375 and 1280 px in light and dark. Pictures: LAYERHOLM_SHOTS=<folder>. Without Edge the test is skipped.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ok, skip, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { EDGE, edgeStart, edgeConnect, edgeStop, edgeCookie, edgeOpen, edgeShot, eachScreen, edgeClean, ERROR_CATCHER, settled, wait } from './edge-cdp.mjs';
import { fakeGithub, programCopy, release, REPO, accounts } from './update-fake.mjs';
import { linuxCommand } from '../layerholm/lib/core/update-prompt.js';

if (!EDGE) { skip('Edge fehlt: Fenster „Update verfügbar“ im Browser'); process.exit(0); }

const SHOTS = process.env.LAYERHOLM_SHOTS || '';
const EVIL = ['## Kurz gesagt', '- **Proben** bis 50 g zählen jetzt mit', '- <script>window.hacked=1</script> <img src=x onerror="window.hacked=2">Sicher',
  '- [Ein Link](javascript:window.hacked=3) und https://evil.example/' + 'x'.repeat(300), `- ${'Sehr langer Punkt '.repeat(40)}`,
  `- ${'Ohneleerzeichen'.repeat(30)}`, '- Sechs', '- Sieben'].join('\n');
const fake = await fakeGithub(release('v2026.12.24', EVIL));
const S = await startServer({ dir: programCopy('2026-12-10 (abc1234)'), env: { LAYERHOLM_UPDATE_URL: fake.url } });
const call = client(S.H);
const { cookie, account } = accounts(call);

const start = await edgeStart('edge-update-');
const edge = await edgeConnect(start.socketUrl);
/** Evaluate in the page. */
const js = (code) => edge.evalInPage(code);
/** Sign the browser in as an account and open a page; the app is ready when its menu bar is there. */
async function open(name, hash = '#stock') {
  await edge.dispatch('Network.clearBrowserCookies');
  for (const pair of cookie[name].split('; ')) await edgeCookie(edge, pair, S.H);
  return edgeOpen(edge, `${S.H}/${hash}`, "typeof updStart === 'function' && document.querySelector('.tabbar a') && typeof me !== 'undefined' && me");
}
const TITLE = "document.querySelector('#modal[open] h2')?.textContent";
/** Wait for a window with this title ('' = no window open). */
const titleIs = (title, ms = 12000) => waitUntil(async () => (await js(`${TITLE} || ''`)) === title, ms, 200);
/** Is „Update verfügbar“ kept away for some seconds (longer than the start delay)? */
async function staysAway(ms = 6500) {
  await wait(ms);
  return (await js(`${TITLE} || ''`)) !== 'Update verfügbar';
}
/** Click an element. @param {string} selector */
const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
/** Click a button of the window by its label. @param {string} words */
const button = (words) => js(`[...document.querySelectorAll('#modal button')].find((b) => b.textContent.trim() === ${JSON.stringify(words)}).click()`);
/** Forget what the accounts have answered (as on a later day). */
function forget() {
  const db = new DatabaseSync(path.join(S.data, 'layerholm.db'));
  db.prepare("DELETE FROM settings WHERE key = 'update_marks'").run();
  db.close();
}
/** Due again, and the page asks now: what stands in the way of the window is already there. */
async function dueNow() {
  forget();
  await js('updWaiting = false; updTick()');
}
/** A page whose own start timer finds nothing due: however late the test goes on, no window of its own can be in the way. */
async function openNotDue() {
  await call('POST', 'update/later', undefined, 'chef');
  await open('chef');
  await waitUntil(() => js('updStarted')); // only then does the page note what is typed
}
/** Wait until the server reports this for an account. */
const serverShows = (name, value) => waitUntil(async () => (await call('GET', 'update', undefined, name)).body.show === value, 8000, 200);

try {
  await account('chef', 'admin');
  await account('bench', 'workshop');
  await account('viewer', 'view');
  await edge.dispatch('Page.enable');
  await edge.dispatch('Network.enable');
  // only the other start windows are held back; the window under test starts as in the app
  await edge.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: `${ERROR_CATCHER}
    document.addEventListener('DOMContentLoaded', () => { deviceMaybeAsk = () => {}; statusMaybeWhatsNew = async () => {}; });` });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- an open page gets it without reloading ----
  ok(await open('chef'), 'App geladen');
  ok(await staysAway(), 'ohne neues Release kein Fenster');
  await call('POST', 'update/check', undefined, 'chef');
  await js("document.dispatchEvent(new Event('visibilitychange'))");
  ok(await titleIs('Update verfügbar'), 'offene Seite bekommt das Fenster ohne Neuladen');

  // ---- content: plain text, six points, bold ----
  const shown = JSON.parse(await js(`JSON.stringify({ items: [...document.querySelectorAll('#upd-notes li')].map((l) => l.textContent),
    bold: document.querySelector('#upd-notes b')?.textContent, bad: document.querySelectorAll('#modal script, #modal img, #upd-notes a').length,
    hacked: window.hacked || 0, text: document.querySelector('#modal .m-body').textContent,
    all: document.querySelector('#upd-all').href, target: document.querySelector('#upd-all').target,
    buttons: [...document.querySelectorAll('#modal button')].map((b) => b.textContent.trim()).filter(Boolean) })`));
  ok(shown.items.length === 6 && shown.bold === 'Proben' && shown.items[0] === 'Proben bis 50 g zählen jetzt mit', `sechs Punkte, Fettschrift (${shown.items.length})`);
  ok(shown.bad === 0 && shown.hacked === 0 && !/evil\.example|javascript:|<|>/.test(shown.items.join(' ')),
    `kein HTML, keine Bilder, keine fremden Links: ${shown.items.join(' | ').slice(0, 200)}`);
  ok(/v2026\.12\.24/.test(shown.text) && /24\.12\.2026/.test(shown.text) && /2026-12-10 \(abc1234\)/.test(shown.text), 'neue und laufende Version, Datum');
  ok(shown.all === 'https://github.com/layerholm/layerholm/releases/tag/v2026.12.24' && shown.target === '_blank', '„Alle Änderungen ansehen“ führt zur Projektseite');
  ok(['So installierst du', 'Später', 'Diese Version überspringen'].every((b) => shown.buttons.includes(b)), `Knöpfe: ${shown.buttons.join(', ')}`);
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `Fenster ${tag}`, width);
    const fits = await js("(() => { const b = document.querySelector('#modal .m-body'); return b.scrollWidth <= b.clientWidth + 1; })()");
    ok(fits, `Fenster ${tag}: nichts ragt seitlich aus dem Fenster`);
    await edgeShot(edge, SHOTS, `window-${tag.replaceAll(' ', '-')}`);
  });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- „Später“, Escape ----
  await button('Später');
  ok(await titleIs('') && await serverShows('chef', false), '„Später“ schließt und merkt sich das auf dem Server');
  await open('chef');
  ok(await staysAway(), 'nach dem Neuladen am selben Tag kein Fenster');
  forget();
  await open('chef');
  ok(await titleIs('Update verfügbar'), 'an einem späteren Tag wieder');
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await edge.dispatch('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  ok(await titleIs('') && await serverShows('chef', false), 'Escape zählt wie „Später“');

  // ---- „Diese Version überspringen“ ----
  forget();
  await open('chef');
  await titleIs('Update verfügbar');
  await click('#upd-skip');
  ok(await titleIs('') && await serverShows('chef', false), '„Überspringen“ schließt und wird gemerkt');
  await open('chef');
  ok(await staysAway(), 'übersprungen: nach dem Neuladen kein Fenster');
  fake.answer = release('v2026.12.24-2', '- Nachschlag');
  await call('POST', 'update/check', undefined, 'chef');
  await open('chef');
  ok(await titleIs('Update verfügbar') && /v2026\.12\.24-2/.test(await js("document.querySelector('#upd-tag').textContent")), 'die nächste Version meldet sich wieder');

  // ---- „Jetzt installieren“ ----
  await js("window.copied = ''; navigator.clipboard.writeText = async (t) => { window.copied = t; };");
  await js("UPD_INSTALL_MODES.probe = (d) => { window.way = d.install.mode + ' ' + d.tag; }");
  await js("window.realApi = api; api = async (m, p, b) => { const r = await realApi(m, p, b); if (p === 'update/later') r.install.mode = 'probe'; return r; }");
  await button('So installierst du');
  ok(await waitUntil(async () => (await js("window.way || ''")) === 'probe v2026.12.24-2'),
    '„So installierst du“ nimmt den Weg, den der Server jetzt nennt (Anschluss für einen Helfer)');
  await open('chef');
  forget();
  await open('chef');
  await titleIs('Update verfügbar');
  await js("window.copied = ''; navigator.clipboard.writeText = async (t) => { window.copied = t; };");
  await button('So installierst du');
  ok(await titleIs('v2026.12.24-2 installieren'), '„So installierst du“ zeigt den Weg');
  const kind = (await call('GET', 'update', undefined, 'chef')).body.install.kind;
  ok((await js("document.querySelector('#modal .m-body').textContent.length")) > 80, `Anleitung für diese Installation (${kind})`);
  await button('Fertig');
  ok(await titleIs('') && await serverShows('chef', false), 'danach heute kein neues Fenster');

  const data = (await call('GET', 'update', undefined, 'chef')).body;
  /** The command the server would build. @param {string} host */
  const commandFor = (host) => linuxCommand({ repo: REPO, host, release: /** @type {any} */ ({ tag: 'v2026.12.24-2', package: true, sha256: 'c3'.repeat(32) }) });
  const kinds = [['linux', 'lxc', '&& bash layerholm/install.sh'], ['linux', 'pi', '&& sudo bash layerholm/install.sh'], ['docker', '',
    'docker compose pull && docker compose up -d'], ['ha', '', 'Nach Updates suchen'],
    ['windows', '', 'Layerholm-Setup.exe'], ['windows-folder', '', 'start-windows.cmd'], ['linux-manual', '', 'von Hand gestartet']];
  for (const [which, host, expected] of kinds) {
    const install = { ...data.install, kind: which, host, command: which === 'linux' ? commandFor(host) : '',
      setup_url: which === 'windows' ? 'https://github.com/layerholm/layerholm/releases/download/v1/Layerholm-Setup.exe' : '' };
    await js(`formModal.close(); updInstall(${JSON.stringify({ ...data, printing: which === 'docker', install })})`);
    const text = await js("document.querySelector('#modal .m-body').textContent");
    ok(text.includes(expected), `${which} ${host}: ${expected.slice(0, 40)}`);
    ok(which !== 'docker' || /Gerade läuft ein Druck/.test(text), `${which}: ${which === 'docker' ? 'Hinweis bei laufendem Druck' : 'ohne Hinweis'}`);
    ok(which !== 'windows' || await js("!!document.querySelector('#upd-setup[href$=\"Layerholm-Setup.exe\"]')"), `${which}: Setup-Link`);
    const copies = await js("document.querySelectorAll('[data-upd-copy]').length");
    for (let n = 1; n <= copies; n++) {
      await js('window.copied = ""');
      await click(`[data-upd-copy="${n}"]`);
      ok(await waitUntil(async () => (await js('window.copied')) === await js(`document.querySelector('#upd-cmd-${n}').textContent`)), `${which}: Kopierknopf ${n}`);
    }
    if (which === 'linux' || which === 'docker') {
      await eachScreen(edge, async ({ tag, width }) => {
        await edgeClean(edge, ok, `Weg ${which} ${host} ${tag}`, width);
        await edgeShot(edge, SHOTS, `install-${which}-${host || 'x'}-${tag.replaceAll(' ', '-')}`);
      });
      await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    }
  }
  await js('formModal.close()');

  // ---- never over another window, never while typing ----
  await openNotDue();
  await js("formOpenModal({ title: 'Etwas anderes', body: '<input name=\"x\">', submitLabel: 'OK', onSubmit() {} })");
  await dueNow();
  ok(await staysAway(), 'nie über einem offenen Fenster');
  ok((await js(`${TITLE}`)) === 'Etwas anderes', 'das andere Fenster bleibt');
  await js('formModal.close()');
  ok(await titleIs('Update verfügbar'), 'nach dem Schließen kommt es');
  await js('formModal.close()');
  await openNotDue();
  await js("document.body.insertAdjacentHTML('beforeend', '<input id=\"typing\">'); document.querySelector('#typing').focus()");
  await edge.dispatch('Input.insertText', { text: 'abc' });
  await dueNow();
  ok(await staysAway(), 'nie während jemand tippt');
  await js("document.querySelector('#typing').blur(); updWaiting = false; updTick()");
  ok(await staysAway(1500), 'auch kurz nach dem Tippen noch nicht');
  await js('updTyped = 0; updWaiting = false; updTick()');
  ok(await titleIs('Update verfügbar'), 'eine Minute später kommt es');

  // ---- wall display, workshop tablet, other roles ----
  await setFeatures(call, { wall_display: true, workshop_tablet: true }, 'chef');
  for (const hash of ['#wall', '#tablet']) {
    forget();
    await open('chef', hash);
    ok(await staysAway(), `${hash}: kein Fenster`);
  }
  await js("location.hash = '#stock'");
  ok(await titleIs('Update verfügbar'), 'zurück in der App kommt es');
  forget();
  for (const name of ['bench', 'viewer']) {
    await open(name);
    ok(await staysAway(), `${name}: kein Fenster`);
    await js("location.hash = '#status'");
    await settled(edge); // the status page has asked for its data and drawn it, so buttons would be there
    ok(await js("!document.querySelector('#st-update-show') && !document.querySelector('#st-update-check') && !document.querySelector('#st-update-toggle')"),
      `${name}: keine Knöpfe unter Status`);
  }

  // ---- More › Status ----
  await call('POST', 'update/skip', { tag: 'v2026.12.24-2' }, 'chef');
  await open('chef', '#status');
  ok(await waitUntil(() => js("!!document.querySelector('#st-update-check')")), 'Status: „Jetzt prüfen“ da');
  const before = fake.requests.length;
  await js("document.querySelector('#st-update-check').dataset.old = '1'");
  await click('#st-update-check');
  ok(await waitUntil(() => fake.requests.length === before + 1), '„Jetzt prüfen“ fragt die Attrappe');
  // the page is drawn anew with the answer: the buttons of before go, clicking while it draws finds none
  await waitUntil(() => js("!!document.querySelector('#st-update-check:not([data-old])') && !!document.querySelector('#st-update-show')"));
  await click('#st-update-show');
  ok(await titleIs('Update verfügbar'), '„Update ansehen“ öffnet das Fenster auch nach „Überspringen“');
  await js('formModal.close()');
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `Status ${tag}`, width);
    await js("document.querySelector('#st-update-check').scrollIntoView({ block: 'center' })");
    await edgeShot(edge, SHOTS, `status-${tag.replaceAll(' ', '-')}`);
  });
  await edge.dispatch('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await edge.dispatch('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: true });
  await click('#st-update-toggle');
  ok(await waitUntil(async () => (await call('GET', 'status', undefined, 'chef')).body.updates.an === false), '„Suche ausschalten“ wirkt');

  // ---- setup wizard: ticked in advance, unticking switches off ----
  await setFeatures(call, { update_check: true }, 'chef');
  await open('chef');
  await js('formModal.close(); authWizardStep(5)');
  ok(await waitUntil(() => js("!!document.querySelector('#modal input[name=update_check]')")), 'Einrichtung Schritt 5 offen');
  ok(await js("document.querySelector('#modal input[name=update_check]').checked"), 'vorausgewählt');
  await eachScreen(edge, async ({ tag, width }) => {
    await edgeClean(edge, ok, `Einrichtung ${tag}`, width);
    await js("document.querySelector('#modal input[name=update_check]').scrollIntoView({ block: 'center' })");
    await edgeShot(edge, SHOTS, `setup-${tag.replaceAll(' ', '-')}`);
  });
  await js("document.querySelector('#modal input[name=update_check]').checked = false; document.querySelector('#modal button[type=submit]').click()");
  ok(await waitUntil(async () => (await call('GET', 'status', undefined, 'chef')).body.updates.an === false), 'Haken entfernt: Suche aus');
} finally {
  await edgeStop(start);
  await S.stop();
  fake.close();
}
