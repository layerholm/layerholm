// Status light card in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: the card shows the warning, saves the address and
// sends the test colour to a fake lamp. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client, setFeatures, waitUntil } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';
import { startFakeWled } from './fake-wled.mjs';

requireEdge();
const lamp = await startFakeWled();
const S = await startServer({ env: { LAYERHOLM_SCAN_PORTS: String(lamp.port) } });
const call = client(S.H, { strictMode: true });
let page;

/** Save the address in the card and send the test colour. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#settings?g=printer', "!!document.querySelector('#slight-form')"), `${tag}: Karte Statuslicht steht`);
  ok(await page.inPage("document.querySelector('#slight-form').textContent.includes('Heimnetz')"), `${tag}: Warnung steht in der Karte`);
  await page.inPage(`(() => { const f = document.querySelector('#slight-form'); f.host.value = '127.0.0.1:${lamp.port}'; f.requestSubmit(); })()`);
  ok(await waitUntil(async () => (await call('GET', 'statuslight/config')).host === `127.0.0.1:${lamp.port}`, 8000, 200), `${tag}: Adresse gespeichert`);
  const before = lamp.got.length;
  await page.inPage("document.querySelector('#slight-test').click()");
  ok(await waitUntil(() => lamp.got.length > before, 8000, 200), `${tag}: Testfarbe kam an der Lampe an`);
  await page.inPage("document.querySelector('#slight-form').scrollIntoView()");
  await page.check(tag, 'Karte Statuslicht', width);
  await page.shot(`statuslicht-${file}`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  await setFeatures(call, { status_light: true });
  await edgeSession('edge-statuslicht-', S, call, async (p, edge) => { page = p; await eachScreen(edge, checkScreen); });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
lamp.srv.close();
