// Product photos in the quote in Edge (headless, 127.0.0.1 only) at 375 and 1280 px, light and dark: the project window offers the button, the dialog adds a photo
// (a canvas picture stands in for the camera), changes the caption and deletes; the print view of the quote lists the photo as a position. Without Edge: SKIPPED.
import crypto from 'node:crypto';
import { waitUntil, ok, startServer, client } from './helpers.mjs';
import { setupQuoteProject } from './quote-fixture.mjs';
import { requireEdge, edgeSession, APP_STARTED } from './edge-page.mjs';
import { eachScreen } from './edge-cdp.mjs';

requireEdge();
const S = await startServer();
const call = client(S.H, { strictMode: true });
let page, pid;
const FAKE_CAMERA = `scanPickPhoto = async () => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
  const x = c.getContext('2d'); x.fillStyle = '#2c7a7b'; x.fillRect(0, 0, 1600, 1200); x.fillStyle = '#f6ad55'; x.fillRect(400, 300, 800, 600);
  return new Promise((done) => c.toBlob((b) => done(new File([b], 'halter.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9));
}`;

/**
 * Wait until the server holds the caption of the first photo.
 * @param {string} caption
 * @returns {Promise<boolean>}
 */
async function captionSaved(caption) {
  return waitUntil(async () => (await call('GET', `quotephoto/list?project=${pid}`)).photos[0]?.caption === caption, 20000, 100);
}

/** Add a photo, give it a caption, look at the print view, delete it. @param {{ tag: string, width: number }} screen @returns {Promise<void>} */
async function checkScreen({ tag, width }) {
  const file = tag.replace(/ /g, '-');
  const photos = (await call('GET', `quotephoto/list?project=${pid}`)).photos;
  for (const photo of photos) await call('DELETE', `quotephoto/remove?id=${photo.id}`);
  ok(await page.open('#stock', `${APP_STARTED} && typeof qphotoOpen === 'function'`), `${tag}: Seite steht`);
  const docs = `invoiceProjectDocsHtml({ id: ${pid}, name: 'Halter' }).then((h) => h.includes('id="pd-photos"'))`;
  const hasButton = await waitUntil(() => page.inPage(docs), 20000, 100);
  ok(hasButton, `${tag}: Knopf „Produktfotos“ im Projektfenster`);
  await page.inPage(FAKE_CAMERA);
  await page.inPage('window.confirm = () => true'); // a native dialog would block the headless page
  await page.inPage(`qphotoOpen({ id: ${pid}, name: 'Halter' })`);
  ok(await page.waitFor("!!document.querySelector('#qphoto-add')"), `${tag}: Fenster mit Knopf „Foto hinzufügen“`);
  await page.inPage("document.querySelector('#qphoto-add').click()");
  ok(await page.waitFor("!!document.querySelector('[data-qphoto-caption]')"), `${tag}: Foto erscheint in der Liste`);
  await page.inPage("(() => { const i = document.querySelector('[data-qphoto-caption]'); i.value = 'Halter in Petrol'; i.dispatchEvent(new Event('change')); })()");
  ok(await captionSaved('Halter in Petrol'), `${tag}: Beschriftung gespeichert`);
  await page.check(tag, 'Fenster Produktfotos', width);
  await page.shot(`angebotsfoto-${file}`);
  const html = await page.inPage(`api('POST', 'invoices/quote/${pid}', {}).then((d) => invoiceReceiptHtml(d))`);
  ok(/<tr class="qphoto">.*Halter in Petrol.*<img src="data:image\/jpeg;base64,/s.test(html), `${tag}: die Druckansicht führt das Foto als Position auf`);
  await page.inPage("document.querySelector('[data-qphoto-del]').click()");
}
try {
  await call('POST', 'auth/setup', { name: 'inhaber', password: crypto.randomBytes(9).toString('hex') });
  pid = await setupQuoteProject(call);
  await edgeSession('edge-quote-', S, call, async (p, edge) => {
    page = p;
    await eachScreen(edge, checkScreen);
  });
} catch (err) {
  ok(false, `Fehler: ${err.message}`);
  await S.stop();
}
