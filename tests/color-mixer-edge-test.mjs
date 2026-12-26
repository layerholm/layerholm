// Filament mixer dialog in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page;

/** Open the dialog, ask for light blue and check the answer. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  ok(await page.open('#stock', "!!document.querySelector('#b-mix')"), `${tag}: Knopf Farbmischer steht`);
  await page.inPage("document.querySelector('#b-mix').click()");
  ok(await page.waitFor("!!document.querySelector('#cmix-go')"), `${tag}: Fenster offen`);
  await page.inPage("(() => { document.querySelector('#cmix-color').value = '#8080ff'; document.querySelector('#cmix-go').click(); })()");
  ok(await page.waitFor("document.querySelectorAll('#cmix-out .card').length === 3"), `${tag}: drei Vorschläge`);
  ok(await page.inPage("document.querySelector('#cmix-out').textContent.includes('Näherung')"), `${tag}: Hinweis Näherung steht da`);
  await page.check(tag, 'Farbmischer', width);
  await page.shot(`farbmischer-${file}`);
  await page.inPage("document.querySelector('#modal [data-close], #modal .modal-close, #modal-close')?.click()");
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  for (const [color, hex] of [['Blau', '#0000ff'], ['Weiß', '#ffffff'], ['Gelb', '#ffff00']]) {
    await call('POST', 'spools', { manufacturer: 'Sunlu', material: 'PLA', color, color_hex: hex, weight_g: 1000 });
  }
  await edgeSession('edge-mixer-', S, call, async (p, edge) => { page = p; await eachScreen(edge, checkScreen); });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
