// Photo per spool in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: add a photo in the spool card (a canvas picture of 2000 × 1500 points
// stands in for the camera), it is shrunk to 1024 points, shown, replaced and deleted; the view-only role sees no buttons. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { ok, startServer, client } from './helpers.mjs';
import { requireEdge, edgeSession } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, spoolId;
/** Route of the spool card. @returns {string} */
function card() {
  return `#spool?id=${spoolId}`;
}
const FAKE_CAMERA = `scanPickPhoto = async () => {
  const c = document.createElement('canvas'); c.width = 2000; c.height = 1500;
  const x = c.getContext('2d'); x.fillStyle = '#c0392b'; x.fillRect(0, 0, 2000, 1500); x.fillStyle = '#f1c40f'; x.fillRect(300, 300, 1400, 900);
  return new Promise((done) => c.toBlob((b) => done(new File([b], 'rolle.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.95));
}`;

/** Add, replace and delete a photo at one screen size. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  await call('DELETE', `spoolphoto/remove?id=${spoolId}`);
  ok(await page.open(card(), "!!document.querySelector('#card-photo [data-sphoto=add]')"), `${tag}: Knopf „Foto hinzufügen“ steht`);
  await page.inPage(FAKE_CAMERA);
  await page.inPage("document.querySelector('#card-photo [data-sphoto=add]').click()");
  ok(await page.waitFor("!!document.querySelector('#card-photo img') && document.querySelector('#card-photo img').naturalWidth > 0"), `${tag}: Foto erscheint in der Karte`);
  const size = await page.inPage("(() => { const i = document.querySelector('#card-photo img'); return i.naturalWidth + 'x' + i.naturalHeight; })()");
  ok(size === '1024x768', `${tag}: auf 1024 × 768 verkleinert (${size})`);
  ok(await page.inPage("document.querySelector('#card-photo [data-sphoto=add]').textContent.includes('ersetzen')"), `${tag}: Knopf heißt jetzt „Foto ersetzen“`);
  await page.check(tag, 'Rollenkarte mit Foto', width);
  await page.shot(`rollenfoto-${file}`);
  await page.inPage('confirm = () => true');
  await page.inPage("document.querySelector('#card-photo [data-sphoto=del]').click()");
  ok(await page.waitFor("!document.querySelector('#card-photo img')"), `${tag}: Foto gelöscht`);
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  spoolId = (await call('POST', 'spools', { manufacturer: 'Prusa', material: 'PLA', color: 'Rot', color_hex: '#c0392b', weight_g: 1000, price: 20 })).id;
  await edgeSession('edge-foto-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
    await page.open(card(), "!!document.querySelector('#card-photo [data-sphoto=add]')");
    await page.inPage("me = { ...me, role: 'view' }; sphotoLoad({ id: " + spoolId + " })");
    ok(await page.waitFor("!document.querySelector('#card-photo [data-sphoto]')"), 'Nur ansehen: keine Knöpfe');
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
