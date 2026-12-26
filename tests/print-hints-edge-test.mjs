// Hints in the queue in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: button "Hinweise", dialog with rows, saved hints
// show under the name, feature off = no button and no line. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startFakeMoonraker, addFakePrinter, waitQueueFit, queueTestFile } from './fake-moonraker.mjs';

requireEdge();
const fake = await startFakeMoonraker('A');
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, entry;
const QUEUE = '#printer?t=queue';
const FILL = "[['pct0', '40'], ['text0', 'Magnete einlegen'], ['pct1', '75'], ['text1', 'Pause: Mutter einlegen']]" +
  ".forEach(([n, v]) => { document.querySelector('#modal [name=' + n + ']').value = v; })";
const HAS_BUTTON = "!!document.querySelector('[data-qhints]')";

/** Open the dialog, fill the first two rows and save. @param {string} tag @param {number} width @returns {Promise<void>} */
async function fillDialog({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  await call('PUT', `planned/${entry}`, { hints: [] });
  ok(await page.open(QUEUE, HAS_BUTTON), `${tag}: Knopf „Hinweise“ steht`);
  ok(await page.inPage("!document.body.innerText.includes('bei 40 %')"), `${tag}: ohne Hinweise keine Zeile`);
  await page.inPage("document.querySelector('[data-qhints]').click()");
  ok(await page.waitFor("!!document.querySelector('#modal [name=pct0]')"), `${tag}: Dialog hat die Eingabezeilen`);
  await page.inPage(FILL);
  await page.check(tag, 'Dialog Hinweise', width);
  await page.shot(`hinweise-dialog-${file}`);
  await page.inPage("document.querySelector('#modal form').requestSubmit()");
  ok(await page.waitFor("document.body.innerText.includes('bei 40 %: Magnete einlegen')"), `${tag}: Hinweise stehen unter dem Eintrag`);
  const saved = await call('GET', 'planned');
  ok(saved.items[0].hints.length === 2 && saved.items[0].hints[1].pct === 75, `${tag}: Hinweise gespeichert`);
  await page.check(tag, 'Warteschlange mit Hinweisen', width);
  await page.shot(`hinweise-warteschlange-${file}`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { direct_send: true, queue: true });
  await addFakePrinter(call, 'Voron A', fake);
  entry = (await queueTestFile(call, 0.4)).ids[0];
  await waitQueueFit(call, 1);
  await edgeSession('edge-hints-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, fillDialog);
    await setFeatures(call, { print_hints: false });
    ok(await page.open(QUEUE, "!!document.querySelector('.q-printers')"), 'Funktion aus: Warteschlange steht');
    ok(await page.inPage("!document.querySelector('[data-qhints]') && !document.body.innerText.includes('bei 40 %')"), 'Funktion aus: kein Knopf, keine Zeile');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
} finally { fake.srv.close(); }
