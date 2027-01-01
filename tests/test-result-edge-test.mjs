// The result of a test button stays below the button, good or bad, and notices stay long enough to read (Edge, headless, 127.0.0.1 only), at 375
// and 1280 px, light and dark. Shown at the copy to a NAS, with folders on this computer. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, startServer, client, tempDir } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const dir = tempDir('lh-test-result-');
fs.writeFileSync(path.join(dir, 'file'), 'x');
fs.mkdirSync(path.join(dir, 'copy'));
const S = await startServer();
const call = client(S.H, { strictMode: true });
const LINE = "(document.querySelector('#offsite-settings .test-result') || {}).textContent || ''";
let page;

/** Enter the target and press „Verbindung testen“. @param {string} target @returns {Promise<void>} */
const test = (target) => page.inPage(`(() => { const f = document.querySelector('#off-form'); f.target.value = ${JSON.stringify(target)};
  document.querySelector('#off-test').click(); })()`);

/** Test a good and a bad target. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#settings?g=backup&f=offsite-settings', "!!document.querySelector('#off-form')?.offsetParent"), `${tag}: Kopie aufs NAS steht`);
  await test(path.join(dir, 'copy'));
  ok(await page.waitFor(`/^✓ Hat geklappt: Ordner .*beschreibbar.* Uhr\\)$/.test(${LINE})`), `${tag}: Erfolg steht unter dem Knopf: ${await page.inPage(LINE)}`);
  await page.inPage("document.querySelector('#off-test').scrollIntoView({ block: 'center' })");
  await page.check(tag, 'Ergebnis gut', width);
  await page.shot(`nas-test-gut-${file}`);
  await test(path.join(dir, 'file'));
  ok(await page.waitFor(`/^✗ Hat nicht geklappt: .+/.test(${LINE})`), `${tag}: Fehler steht unter dem Knopf: ${await page.inPage(LINE)}`);
  ok(await page.inPage("document.querySelectorAll('#offsite-settings .test-result').length") === 1, `${tag}: nur eine Zeile`);
  await page.check(tag, 'Ergebnis schlecht', width);
  await page.shot(`nas-test-schlecht-${file}`);
}

/** How long notices stay, what the mouse and a tap do. @returns {Promise<void>} */
async function checkNotices() {
  const times = await page.inPage("[toastTime('Gespeichert'), toastTime('Kaputt', TOAST_ERROR_MS), toastTime('x'.repeat(100)), toastTime('x'.repeat(999))]");
  ok(JSON.stringify(times) === '[6000,10000,8000,15000]', `Meldungen stehen 6 bis 15 Sekunden: ${times}`);
  const shown = () => page.inPage("document.querySelector('#toast').classList.contains('show')");
  await page.inPage("(toast('Bleib da'), document.querySelector('#toast').dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse' })))");
  await new Promise((r) => setTimeout(r, 6500)); // longer than the notice stays without the mouse
  ok(await shown(), 'unter der Maus bleibt die Meldung stehen');
  await page.inPage("document.querySelector('#toast').dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))");
  ok(await page.waitFor("!document.querySelector('#toast').classList.contains('show')"), 'danach geht sie weg');
  await page.inPage("toast('Tipp mich')");
  ok(await shown(), 'neue Meldung steht');
  await page.inPage("document.querySelector('#toast').click()");
  ok(!await shown(), 'ein Tipp schließt sie');
}

try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await edgeSession('edge-testergebnis-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
    await checkNotices();
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
