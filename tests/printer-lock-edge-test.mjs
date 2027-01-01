// Printer lock in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: lock button and note under the printer card,
// lock shown in the printer switch and the queue, no send button for the locked printer, feature off = nothing shown.
// Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startFakeMoonraker, addFakePrinter, waitQueueFit, queueTestFile, openEntryFolds } from './fake-moonraker.mjs';

requireEdge();
const fakes = [await startFakeMoonraker('A'), await startFakeMoonraker('B')];
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page;
const LIVE = '#printer?t=live';
const QUEUE = '#printer?t=queue';

/** Printer page: lock button, then the note with reason and name. @param {string} tag @param {number} width @param {number} id @returns {Promise<void>} */
async function printerPage(tag, width, id) {
  const file = tag.replace(/ /g, '-');
  await call('DELETE', `printer/lock?id=${id}`);
  ok(await page.open(`${LIVE}&p=${id}`, "!!document.querySelector('[data-plock-on]')"), `${tag}: Knopf „Drucker sperren“ steht`);
  await page.check(tag, 'Drucker ohne Sperre', width);
  await page.shot(`sperre-drucker-frei-${file}`);
  await call('POST', 'printer/lock', { id, reason: 'Düse verstopft, Reinigung läuft' });
  ok(await page.open(`${LIVE}&p=${id}`, "!!document.querySelector('[data-plock-off]')"), `${tag}: Hinweis und „Sperre aufheben“ stehen`);
  const text = await page.inPage('document.body.innerText');
  ok(text.includes('Düse verstopft, Reinigung läuft') && text.includes('von inhaber'), `${tag}: Grund und Name stehen im Text`);
  ok(await page.inPage("!!document.querySelector('.pr-pick') && document.querySelector('.pr-pick').innerText.includes('gesperrt')"), `${tag}: Umschalter zeigt die Sperre`);
  await page.check(tag, 'Drucker gesperrt', width);
  await page.shot(`sperre-drucker-gesperrt-${file}`);
}
/** Queue: the locked printer shows the reason and has no send button. @param {string} tag @param {number} width @param {number} id @returns {Promise<void>} */
async function queuePage(tag, width, id) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open(QUEUE, "!!document.querySelector('.q-printers')"), `${tag}: Warteschlange steht`);
  await openEntryFolds(page);
  const text = await page.inPage("document.querySelector('.q-printers').innerText");
  ok(text.includes('gesperrt: Düse verstopft'), `${tag}: Warteschlange zeigt den Grund (${text.replace(/\n/g, ' | ')})`);
  ok(await page.inPage(`!document.querySelector('[data-qsend][data-p="${id}"]')`), `${tag}: kein Senden-Knopf für den gesperrten Drucker`);
  await page.check(tag, 'Warteschlange mit Sperre', width);
  await page.shot(`sperre-warteschlange-${file}`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { direct_send: true, queue: true });
  const first = await addFakePrinter(call, 'Voron A', fakes[0]);
  await addFakePrinter(call, 'Voron B', fakes[1]);
  await queueTestFile(call, 0.4);
  await waitQueueFit(call, 2);
  await edgeSession('edge-lock-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, async ({ tag, width }) => { await printerPage(tag, width, first.id); await queuePage(tag, width, first.id); });
    await setFeatures(call, { printer_lock: false });
    ok(await page.open(`${LIVE}&p=${first.id}`, "!!document.querySelector('.pr-pick')"), 'Funktion aus: Seite steht');
    ok(await page.inPage("!document.querySelector('[data-plock-on]') && !document.querySelector('[data-plock-off]')"), 'Funktion aus: kein Sperr-Knopf');
    ok(await page.inPage("!document.querySelector('.pr-pick').innerText.includes('gesperrt')"), 'Funktion aus: keine Sperre im Umschalter');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
} finally { fakes.forEach((f) => f.srv.close()); }
