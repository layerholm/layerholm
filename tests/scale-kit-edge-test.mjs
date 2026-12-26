// Build the scale yourself in Edge (headless, DevTools protocol, 127.0.0.1 only), light and dark, 375 and 1280 px, scale feature OFF:
//  - scale-kit page: introduction with an honest status, buttons for all four print parts (3MF and STL), soldering plan, firmware, parts list and build steps as text,
//  - tile under More and group under Settings (although the scale is off), button there leads to the page,
//  - the Markdown reader does not render HTML from the file (control: <img onerror> and javascript: link stay text),
//  - no overflow to the page, no errors in the console.
// With SCALE_KIT_SHOTS=<folder> the test writes a PNG per case there (for viewing).
// Without Edge: the test prints a skip notice. Usage: node tests/scale-kit-edge-test.mjs
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil, ok, skip, startServer, client } from './helpers.mjs';
import { EDGE, edgeBegin, edgeCookie, edgeStop, eachScreen, overflowOn, ERROR_CATCHER, settled } from './edge-cdp.mjs';

if (!EDGE) { skip('Edge nicht gefunden (EDGE_PATH setzen)'); process.exit(0); }
const SHOTS = process.env.SCALE_KIT_SHOTS || '';
const PART_BUTTONS = ['body-3mf', 'body-stl', 'bezel-3mf', 'bezel-stl', 'plate-3mf', 'plate-stl', 'ring-3mf', 'ring-stl', 'soldering-plan', 'firmware', 'secrets-template'];
const server = await startServer();
const account = client(server.H);
await account('POST', 'auth/setup', { name: 'chef', password: 'Edge-Konto-Passwort-4' });
await account('PUT', 'settings', { usage_type: 'selling', liability_confirmed: true }); // the "before you sell" notice would cover the page
/** @type {any} */ let browser;
/** @type {any} */ let session;
/**
 * Run JavaScript in the open page.
 * @param {string} code Expression
 * @returns {Promise<any>}
 */
function inPage(code) { return session.evalInPage(code); }

/**
 * Open a page and wait until the condition in the page holds.
 * @param {string} hash Address after #
 * @param {string} until JavaScript expression
 * @returns {Promise<boolean>}
 */
async function visit(hash, until) {
  await session.dispatch('Page.navigate', { url: 'about:blank' });
  await session.dispatch('Page.navigate', { url: `${server.H}/#${hash}` });
  const stands = await waitUntil(() => inPage(`(() => { try { return !!(${until}); } catch { return false; } })()`), 30000, 200);
  await settled(session);
  return stands;
}
/**
 * Image of the whole page if SCALE_KIT_SHOTS is set.
 * @param {string} name File name without extension
 * @returns {Promise<void>}
 */
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data } = await session.dispatch('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}
/**
 * The scale-kit page: texts, buttons, build steps, links.
 * @param {string} tag Case
 * @returns {Promise<void>}
 */
async function checkPage(tag) {
  ok(await visit('scale-kit', "document.querySelectorAll('[data-skget]').length >= 10 && document.querySelector('.sk-sec')"), `${tag}: Seite steht (Waage aus)`);
  const text = await inPage('document.getElementById("view").innerText');
  ok(/Stand: Die Waage läuft beim Entwickler/.test(text) && /nicht an einem echten Gerät geprüft/.test(text), `${tag}: ehrlicher Stand aus der README`);
  const buttons = await inPage("[...document.querySelectorAll('[data-skget]')].map((b) => b.dataset.skget)");
  ok(PART_BUTTONS.every((id) => buttons.includes(id)), `${tag}: Knöpfe für Druckteile, Lötplan und Firmware`);
  const wanted = [/Stückliste: Elektronik/, /Stückliste: Schrauben/, /Bauschritte/, /secrets\.yaml/];
  ok(wanted.every((re) => re.test(text)), `${tag}: Stückliste, Schritte, secrets.yaml`);
  await inPage("document.querySelectorAll('.sk-sec').forEach((d) => { d.open = true; })");
  const steps = await inPage("document.querySelectorAll('.sk-sec ol.sk-list li').length");
  const rows = await inPage("document.querySelectorAll('.sk-sec table.sk-tbl tbody tr').length");
  const links = await inPage("[...document.querySelectorAll('.sk-sec a')].map((a) => `${a.href}|${a.rel}`)");
  ok(steps >= 11 && rows >= 10, `${tag}: Schritte (${steps}) und Tabellenzeilen (${rows}) gerendert`);
  ok(links.length > 3 && links.every((l) => /^https:\/\/.*\|noopener noreferrer$/.test(l)), `${tag}: Links nur https mit rel noopener (${links.length})`);
  ok((await inPage('(window.__errors || []).length')) === 0, `${tag}: keine Fehler in der Konsole`);
}
/**
 * Settings (group present although the scale is off) and More (tile).
 * @param {string} tag Case
 * @returns {Promise<void>}
 */
async function checkEntries(tag) {
  ok(await visit('settings?g=scale-kit', "document.querySelector('[data-grp=scale-kit]')"), `${tag}: Einstellungen laden`);
  ok(await inPage("(() => { const g = document.querySelector('[data-grp=scale-kit]'); return !g.hidden && !g.dataset.need; })()"), `${tag}: Gruppe sichtbar ohne Funktion`);
  ok(await inPage("document.querySelector('[data-grp=scale]').hidden === true"), `${tag}: die Gruppe Waage bleibt verborgen`);
  await inPage("document.querySelector('[data-grp=scale-kit]').open = true");
  ok(await inPage("document.querySelector('[data-grp=scale-kit] a[href=\"#scale-kit\"]') !== null"), `${tag}: Knopf zur Seite`);
  ok(await visit('more', "document.querySelector('.menu-tile')"), `${tag}: Mehr lädt`);
  ok(await inPage("[...document.querySelectorAll('.menu-tile')].some((a) => a.getAttribute('href') === '#scale-kit')"), `${tag}: Kachel unter Mehr`);
}
/**
 * Control for the reader: foreign Markdown becomes text, never elements.
 * @returns {Promise<void>}
 */
async function checkReader() {
  await visit('scale-kit', "typeof scaleKitMarkdown === 'function'");
  const md = '<img src=x onerror=alert(1)> <script>alert(2)</script> [klick](javascript:alert(3)) [ok](https://example.org/a) **fett**'
    + '\\n\\n| a | b |\\n|---|---|\\n| <b>x</b> | y |';
  const result = JSON.parse(await inPage(`(() => { const box = document.createElement('div'); box.innerHTML = scaleKitMarkdown('${md}');
    const hrefs = [...box.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    return JSON.stringify({ img: box.querySelectorAll('img').length, script: box.querySelectorAll('script').length, hrefs,
      bold: box.querySelectorAll('b').length, text: box.innerText.includes('<img src=x onerror=alert(1)>') }); })()`));
  const safe = result.img === 0 && result.script === 0 && result.bold === 1 && result.text && result.hrefs.join() === 'https://example.org/a';
  ok(safe, `Leser: kein HTML aus der Datei (${JSON.stringify(result)})`);
}

try {
  ({ start: browser, edge: session } = await edgeBegin('edge-scalekit-'));
  await edgeCookie(session, Object.values(account.jar)[0], server.H);
  await session.dispatch('Page.addScriptToEvaluateOnNewDocument', { source: ERROR_CATCHER });
  await eachScreen(session, async ({ tag, width, dark }) => {
    await checkPage(tag);
    ok((await overflowOn(session, width)) === '', `${tag}: kein Überlauf zur Seite`);
    await shot(`seite-${width}-${dark ? 'dark' : 'light'}`);
    await checkEntries(tag);
    ok((await overflowOn(session, width)) === '', `${tag}: Mehr ohne Überlauf`);
  });
  await checkReader();
} finally {
  if (session) session.closeEdge();
  if (browser) await edgeStop(browser);
  await server.stop();
}
